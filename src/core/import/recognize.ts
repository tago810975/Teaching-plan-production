/**
 * 题目识别：把 docx-reader 读出的段落组织成教学案的内容块。
 *
 * 两层规则：
 * 1. 样式：文档使用“物理排版”样式体系时，按样式名精确识别（题目、解答、知识点、重点、难点……）。
 * 2. 文字：其他文档按“1.”题号、“A．”选项、“【答案】”“【详解】”等标记识别。
 * 样式规则优先；某段没有可用样式时才看文字。
 */
import { createComposite, createKnowledge, newId } from '../model/factory'
import { countQuestions } from '../model/stats'
import type { Block, CompositeBlock, KnowledgeBlock, ParagraphBlock } from '../model/types'
import type { ReadComment, ReadParagraph } from './docx-reader'
import { applyQuestionComments, knowledgeCommentsBlock } from './comments'
import { GROUP_START_STYLE } from './zujuan'
import {
  styleRole,
  createClassifier,
  TRIAL_GUIDE_SECTION,
  TOC_STYLE,
  KNOWLEDGE_SECTION,
  KNOWLEDGE_HEADING,
  BRACKET_KNOWLEDGE_HEADING,
  KNOWLEDGE_HEADING_MAX_CHARS,
  ANALYSIS_LABEL,
  KNOWLEDGE_LABEL,
  KEY_LABEL,
  DIFFICULT_LABEL,
  ORIGIN_LABEL
} from './recognition/rules'
import { withFormat, textOf, isBlank, isImageOnly, imageInline, clean } from './recognition/text'
import { type QuestionState, startQuestion, readQuestionBody, finalizeQuestion } from './recognition/question'
import { readTeacherContent } from './recognition/answers'

export { KNOWLEDGE_HEADING, styleRole } from './recognition/rules'
export { splitOptions } from './recognition/options'
export { withFormat, textOf, isBlank, isImageOnly, clean } from './recognition/text'

export interface RecognizeResult {
  blocks: Block[]
  questionCount: number
  /** 文档中第一个大标题，可作为新教学案的名称 */
  firstTitle?: string
}

export interface RecognizeOptions {
  /**
   * 小问之后的选项作为这个小问的内容（保持原来的顺序）。题目的数据结构中小问还没有自己的选项，
   * 导入 Word 时仍把选项归到整道题上（保留图片选项的统一大小、分列等功能）；从文字导入时打开。
   */
  optionsFollowSubQuestion?: boolean
}

export function recognize(paragraphs: ReadParagraph[], options: RecognizeOptions = {}): RecognizeResult {
  const { questionStart, effectiveHeadingRole, isHeading } = createClassifier(paragraphs)
  const blocks: Block[] = []
  let current: QuestionState | null = null
  let firstTitle: string | undefined
  /** 正在收集内容的知识点 */
  let knowledge: KnowledgeBlock | null = null
  /** 正在收集的知识点或正文段落上的 Word 批注 */
  let pendingNoteComments: ReadComment[] = []
  /** 可以继续合并普通段落的正文块（中间出现其他内容时清空） */
  let openParagraph: ParagraphBlock | null = null
  let inKnowledgeSection = false
  /** “若本节课有新试听学生……”栏目下的段落自动标记为仅教案显示 */
  let inTeacherOnlySection = false
  /** 正在收集小题的综合题；sharedAnswer 为 true 时答案与详解归综合题共用 */
  let composite: CompositeBlock | null = null
  let sharedAnswer = false
  const flushNoteComments = (): void => {
    if (pendingNoteComments.length === 0) return
    const cb = knowledgeCommentsBlock(pendingNoteComments)
    pendingNoteComments = []
    if (cb !== null) blocks.push(cb)
  }
  const closeOpen = (): void => {
    flushNoteComments()
    knowledge = null
    openParagraph = null
    composite = null
    sharedAnswer = false
  }

  /** 第 index 段之后的第一个非空段落 */
  const nextContent = (index: number): ReadParagraph | undefined => {
    for (let j = index + 1; j < paragraphs.length; j++) if (!isBlank(paragraphs[j]!)) return paragraphs[j]
    return undefined
  }
  const startsQuestion = (p: ReadParagraph): boolean =>
    questionStart(p, inKnowledgeSection, textOf(p), styleRole(p.styleName)) !== undefined

  const finishQuestion = (): void => {
    if (current === null) return
    finalizeQuestion(current.q)
    applyQuestionComments(current.q, current.comments)
    const block: Block = { id: newId(), type: 'question', question: current.q }
    const c: CompositeBlock | null = composite
    if (c !== null) c.items.push(block)
    else blocks.push(block)
    current = null
  }

  /** 从 index 之后到下一道题/标题之前，是否还有【来源】或【分析】/【详解】等标签 */
  function hasLaterAnswerStop(fromIndex: number): boolean {
    for (let j = fromIndex + 1; j < paragraphs.length; j++) {
      const p = paragraphs[j]!
      if (isBlank(p)) continue
      if (isHeading(p) || startsQuestion(p)) return false
      const t = textOf(p)
      if (ORIGIN_LABEL.test(t) || ANALYSIS_LABEL.test(t) || KNOWLEDGE_LABEL.test(t) || KEY_LABEL.test(t) || DIFFICULT_LABEL.test(t)) return true
    }
    return false
  }

  for (let index = 0; index < paragraphs.length; index++) {
    const para = paragraphs[index]!
    if (para.styleName !== undefined && TOC_STYLE.test(para.styleName.trim())) continue
    const text = textOf(para)
    if (text.trim() === '目录' && para.format?.align === 'center') continue
    // 组卷网题组的开始（见 zujuan.ts）：新建综合题，文字为短标题（可为空）
    if (para.styleName === GROUP_START_STYLE) {
      finishQuestion()
      closeOpen()
      const c = createComposite({ title: text.trim() })
      composite = c
      blocks.push(c)
      continue
    }
    if (isBlank(para)) {
      if ((para.comments?.length ?? 0) > 0) {
        if (current !== null) current.comments.push(...para.comments!)
        else pendingNoteComments.push(...para.comments!)
      }
      continue
    }
    const role = styleRole(para.styleName)

    // ---------- 综合题标题 ----------
    if (role === 'compositeTitle') {
      finishQuestion()
      closeOpen()
      const c = createComposite({ title: text.trim() })
      composite = c
      blocks.push(c)
      continue
    }

    // ---------- 标题类 ----------
    const headingKind = effectiveHeadingRole(para)
    if (headingKind !== undefined) {
      finishQuestion()
      closeOpen()
      if (headingKind === 'title') {
        inKnowledgeSection = false
        inTeacherOnlySection = false
        if (firstTitle === undefined) firstTitle = text.trim()
        blocks.push({
          id: newId(),
          type: 'title',
          text: text.trim(),
          ...(blocks.some((b) => b.type === 'title') ? { restartNumbering: true } : {})
        })
        if ((para.comments?.length ?? 0) > 0) pendingNoteComments.push(...para.comments!)
      } else if (headingKind === 'topic') {
        inTeacherOnlySection = false
        // 标题后面跟的是题目：题型分组；跟的是正文：知识点
        const next = nextContent(index)
        if (next !== undefined && !startsQuestion(next) && !isHeading(next)) {
          knowledge = createKnowledge({ title: text.trim() })
          blocks.push(knowledge)
          if ((para.comments?.length ?? 0) > 0) pendingNoteComments.push(...para.comments!)
        } else {
          blocks.push({ id: newId(), type: 'topic', text: text.trim() })
          if ((para.comments?.length ?? 0) > 0) {
            const cb = knowledgeCommentsBlock(para.comments!)
            if (cb !== null) blocks.push(cb)
          }
        }
      } else {
        const trimmed = text.trim()
        inTeacherOnlySection = TRIAL_GUIDE_SECTION.test(trimmed)
        inKnowledgeSection = KNOWLEDGE_SECTION.test(trimmed)
        const icon = para.listFormat?.picBullet
        blocks.push({
          id: newId(),
          type: 'section',
          text: trimmed,
          ...(inTeacherOnlySection ? { onlyIn: 'teacher' as const } : {}),
          ...(icon !== undefined ? { icon } : {})
        })
        if ((para.comments?.length ?? 0) > 0) {
          const cb = knowledgeCommentsBlock(para.comments!)
          if (cb !== null) blocks.push(cb)
        }
      }
      continue
    }

    // ---------- 新题目 ----------
    const start = questionStart(para, inKnowledgeSection, text, role)
    if (start !== undefined) {
      finishQuestion()
      // 综合题仍在收集小题时继续收集；共用答案出现后，下一题已在综合题之外
      const c: CompositeBlock | null = composite
      if (c === null || sharedAnswer) closeOpen()
      else {
        flushNoteComments()
        knowledge = null
        openParagraph = null
      }
      current = startQuestion(para, text, start.startsByNumber)
      continue
    }

    // ---------- 综合题背景：标题与第一道小题之间的内容 ----------
    {
      const c: CompositeBlock | null = composite
      if (c !== null && current === null && c.items.length === 0) {
        if (isImageOnly(para)) {
          for (const i of para.inlines) {
            if (i.type !== 'image') continue
            c.figures.push({ assetId: i.assetId, widthEmu: i.widthEmu, heightEmu: i.heightEmu, placement: 'below', anchorParagraph: Math.max(0, c.background.length - 1) })
          }
        } else {
          const rp = withFormat(clean(para.inlines), para)
          if (rp.inlines.length > 0) c.background.push(rp)
        }
        for (const img of para.floating) {
          c.figures.push({ assetId: img.assetId, widthEmu: img.widthEmu, heightEmu: img.heightEmu, placement: 'right', anchorParagraph: Math.max(0, c.background.length - 1) })
        }
        continue
      }
    }

    // ---------- 不在题目中：未使用样式的知识标题（“一、……”或“【知识点一】……”） ----------
    if (
      current === null &&
      role === undefined &&
      (KNOWLEDGE_HEADING.test(text) || BRACKET_KNOWLEDGE_HEADING.test(text)) &&
      [...text.trim()].length <= KNOWLEDGE_HEADING_MAX_CHARS
    ) {
      const next = nextContent(index)
      if (next !== undefined && !startsQuestion(next) && !isHeading(next)) {
        closeOpen()
        knowledge = createKnowledge({ title: text.trim() })
        blocks.push(knowledge)
        continue
      }
    }

    // ---------- 不在题目中：知识点内容或正文 ----------
    if (current === null) {
      const rp = withFormat(clean(para.inlines), para)
      const k: KnowledgeBlock | null = knowledge
      if (k !== null) {
        if (isImageOnly(para)) {
          // 单独成段的图片 → 知识点插图，排在前一段之后（同一段中的多张图并排）
          for (const i of para.inlines) {
            if (i.type !== 'image') continue
            k.figures.push({
              assetId: i.assetId,
              widthEmu: i.widthEmu,
              heightEmu: i.heightEmu,
              placement: 'below',
              anchorParagraph: Math.max(0, k.content.length - 1)
            })
          }
        } else if (rp.inlines.length > 0) {
          k.content.push(rp)
        }
        // 浮在文字旁的图：作为知识点的右侧环绕图，锚定在当前段落
        for (const img of para.floating) {
          k.figures.push({
            assetId: img.assetId,
            widthEmu: img.widthEmu,
            heightEmu: img.heightEmu,
            placement: 'right',
            anchorParagraph: Math.max(0, k.content.length - 1)
          })
        }
        if ((para.comments?.length ?? 0) > 0) pendingNoteComments.push(...para.comments!)
        continue
      }
      // 连续的普通段落合并为一个正文块
      let target: ParagraphBlock | null = openParagraph
      if (target === null) {
        flushNoteComments()
        target = { id: newId(), type: 'paragraph', content: [], ...(inTeacherOnlySection ? { onlyIn: 'teacher' as const } : {}) }
        blocks.push(target)
        openParagraph = target
      }
      if (rp.inlines.length > 0) target.content.push(rp)
      for (const img of para.floating) target.content.push({ inlines: [imageInline(img)] })
      if ((para.comments?.length ?? 0) > 0) pendingNoteComments.push(...para.comments!)
      continue
    }

    // ---------- 题目内部 ----------
    if ((para.comments?.length ?? 0) > 0) current.comments.push(...para.comments!)
    const action = readTeacherContent(current, para, role, text, composite, sharedAnswer, () => hasLaterAnswerStop(index))
    if (action === 'shared') sharedAnswer = true
    if (action === 'body') readQuestionBody(current, para, role, text)
  }
  finishQuestion()
  flushNoteComments()

  return {
    blocks,
    questionCount: countQuestions(blocks),
    ...(firstTitle !== undefined ? { firstTitle } : {})
  }
}
