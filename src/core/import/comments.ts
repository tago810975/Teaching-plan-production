/**
 * Word 批注分类整理：把锚定在题目与知识点（课时聚焦）上的 Word 批注转换为教学案内容。
 *
 * - 题目批注（applyQuestionComments）：智能拆分为“答案（+ 答案插图） / 解析 / 来源”。
 *   已在正文中识别到【答案】或【解析】的题目不覆盖。
 * - 知识点 / 课时聚焦批注（knowledgeCommentsBlock）：生成仅教师版可见的浅灰底纹段落（【批注答案】）。
 */
import { newId } from '../model/factory'
import type { Inline, ParagraphBlock, Question, QuestionFigure, RichParagraph, RichText } from '../model/types'
import type { ReadComment, ReadParagraph } from './docx-reader'

const EXPLICIT_ORIGIN = /^\s*(?:【\s*(?:来源|出处|试题来源|题目来源)\s*】|\[\s*(?:来源|出处|试题来源|题目来源)\s*\])\s*(?:[:：]\s*)?/
const YEAR_EXAM_ORIGIN =
  /(?:19|20)\d{2}\s*(?:年|学年)?.*(?:高考|一模|二模|三模|模考|模拟|期中|期末|月考|联考|调研|学业水平|等级考|会考|真题|理综|物理|试卷|练习册|习题)/
const TEXTBOOK_ORIGIN =
  /(?:课本|教材|书后|练习册|导学案|沪科版|人教版|鲁科版|粤教版|浙科版|教科版).*(?:习题|例题|练习|原题|改编|简化|\d+\.\d+)|^(?:对应)?(?:课本|书后)(?:习题|例题)/
const SUB_LABEL = /^\s*[（(]\s*(\d{1,2})\s*[）)]/
const CALC_CONT = /^(?:则|故|因此|所以|由|解得|可得|即|联立|输电|降压|升压|原线圈|副线圈|T\s*=|f\s*=|I\d?|U\d?|P\d?|n\d)/
const NOTE_HINT =
  /^(?:注意|说明|提示|引导|此题|本题|涉及|选[A-H]|基本公式|从左至右|动态分析|用能量|严格地说|周期应在|书本上并)/
const ANALYSIS_PREFIX = /^\s*【\s*(?:解析|详解|分析|点睛|点评)\s*】/

/** 整理一个段落的行内内容（合并相邻同格式文字、去掉首尾空白、浮动图转行内图） */
function normalizeCommentParagraph(p: ReadParagraph): RichParagraph | null {
  const merged: Inline[] = []
  for (const i of p.inlines) {
    if (i.type !== 'text') {
      merged.push(i)
      continue
    }
    const text = i.text.replace(/\t+/g, ' ')
    const last = merged[merged.length - 1]
    if (last?.type === 'text' && JSON.stringify(last.marks ?? {}) === JSON.stringify(i.marks ?? {})) last.text += text
    else merged.push({ ...i, text })
  }
  for (const f of p.floating) {
    merged.push({ type: 'image', assetId: f.assetId, widthEmu: f.widthEmu, heightEmu: f.heightEmu })
  }
  const first = merged[0]
  if (first?.type === 'text') {
    first.text = first.text.replace(/^[\s\u3000]+/, '')
    if (first.text === '') merged.shift()
  }
  const last = merged[merged.length - 1]
  if (last?.type === 'text') {
    last.text = last.text.replace(/[\s\u3000]+$/, '')
    if (last.text === '') merged.pop()
  }
  if (merged.length === 0) return null
  return { inlines: merged }
}

function collectParagraphs(comments: readonly ReadComment[]): RichParagraph[] {
  const out: RichParagraph[] = []
  for (const c of comments) {
    for (const p of c.paragraphs) {
      const rp = normalizeCommentParagraph(p)
      if (rp !== null) out.push(rp)
    }
  }
  return out
}

const isImageOnlyPara = (p: RichParagraph): boolean =>
  p.inlines.some((i) => i.type === 'image') && p.inlines.every((i) => i.type === 'image' || (i.type === 'text' && i.text.trim() === ''))

const hasMathOrImage = (p: RichParagraph): boolean => p.inlines.some((i) => i.type === 'math' || i.type === 'image')

function plainOf(p: RichParagraph): string {
  return p.inlines.map((i) => (i.type === 'text' ? i.text : '')).join('').trim()
}

function isOriginParagraph(p: RichParagraph, index: number): boolean {
  const t = plainOf(p)
  if (t === '') return false
  if (EXPLICIT_ORIGIN.test(t)) return true
  if (index === 0) return false
  if (hasMathOrImage(p) || [...t].length > 45 || SUB_LABEL.test(t) || /^[A-H]+$/.test(t)) return false
  return YEAR_EXAM_ORIGIN.test(t) || TEXTBOOK_ORIGIN.test(t)
}

function isNoteOrExplain(p: RichParagraph): boolean {
  const t = plainOf(p)
  if (t === '') return false
  if (t.includes('。') || SUB_LABEL.test(t) || NOTE_HINT.test(t)) return true
  return false
}

/** 把独立图片段落抽为插图列表，其余文字/公式段落留作正文 */
function splitParagraphsAndFigures(paras: RichParagraph[]): { text: RichText; figures: QuestionFigure[] } {
  const text: RichText = []
  const figures: QuestionFigure[] = []
  for (const p of paras) {
    if (isImageOnlyPara(p)) {
      for (const i of p.inlines) {
        if (i.type !== 'image') continue
        figures.push({
          assetId: i.assetId,
          widthEmu: i.widthEmu,
          heightEmu: i.heightEmu,
          placement: 'below',
          anchorParagraph: Math.max(0, text.length - 1)
        })
      }
    } else {
      text.push(p)
    }
  }
  return { text, figures }
}

function prependPrefix(p: RichParagraph, prefix: string): RichParagraph {
  const first = p.inlines[0]
  if (first?.type === 'text') return { ...p, inlines: [{ ...first, text: prefix + first.text }, ...p.inlines.slice(1)] }
  return { ...p, inlines: [{ type: 'text', text: prefix }, ...p.inlines] }
}

/**
 * 把题目批注智能拆分进 answer / answerFigures / origin / analysis / analysisFigures。
 * 若正文中已有【答案】或【解析】，不覆盖正文结果。
 */
export function applyQuestionComments(q: Question, comments: readonly ReadComment[]): void {
  if (comments.length === 0 || q.answer.length > 0 || q.analysis.length > 0) return
  const all = collectParagraphs(comments)
  if (all.length === 0) return

  const origins: string[] = []
  const rest: RichParagraph[] = []
  all.forEach((p, i) => {
    if (isOriginParagraph(p, i)) {
      const cleaned = plainOf(p).replace(EXPLICIT_ORIGIN, '').trim()
      if (cleaned !== '') origins.push(cleaned)
    } else {
      rest.push(p)
    }
  })

  if (origins.length > 0) {
    const joined = origins.join('；')
    q.origin = q.origin !== undefined && q.origin.trim() !== '' ? `${q.origin}；${joined}` : joined
  }
  if (rest.length === 0) return

  let split = 1
  if (rest.length > 1) {
    const firstSub = SUB_LABEL.exec(plainOf(rest[0]!))
    if (firstSub !== null && firstSub[1] === '1') {
      // 多小问按（1）（2）…… 分条作答（可夹带计算过程与答案图），遇到纯文字说明或非连续小问前停下
      while (split < rest.length) {
        const cur = rest[split]!
        const t = plainOf(cur)
        if (
          isImageOnlyPara(cur) ||
          SUB_LABEL.test(t) ||
          cur.inlines.some((i) => i.type === 'math') ||
          /[=∶]/.test(t) ||
          CALC_CONT.test(t)
        ) {
          split += 1
        } else {
          break
        }
      }
    } else if (q.options.length > 0) {
      // 选择题：首行即为答案选项，其余批注归入解析
      split = 1
    } else if (q.subQuestions.length > 0) {
      // 含小问但首行没写（1）时：按小问数或逗号分段吸收后续简短答案行（如第 2 小问的填空答案）；
      // 遇到句号说明、（1）（2）分条讲解或教学备注则停下作为解析
      const firstParts = plainOf(rest[0]!).split(/[；;，,]/).filter((s) => s.trim() !== '').length
      if (firstParts < q.subQuestions.length || (rest.length > 1 && !isNoteOrExplain(rest[1]!))) {
        while (split < rest.length && (firstParts < q.subQuestions.length || split < q.subQuestions.length)) {
          const cur = rest[split]!
          if (isImageOnlyPara(cur) || !isNoteOrExplain(cur)) split += 1
          else break
        }
      }
    }
    // 紧跟在答案后的独立图片归入答案插图
    while (split < rest.length && isImageOnlyPara(rest[split]!)) split += 1
  }

  const ans = splitParagraphsAndFigures(rest.slice(0, split))
  const ana = splitParagraphsAndFigures(rest.slice(split))

  q.answer = ans.text
  if (ans.figures.length > 0) q.answerFigures = [...(q.answerFigures ?? []), ...ans.figures]

  if (ana.text.length > 0) {
    const firstText = plainOf(ana.text[0]!)
    if (!ANALYSIS_PREFIX.test(firstText)) ana.text[0] = prependPrefix(ana.text[0]!, '【解析】')
    q.analysis = ana.text
  }
  if (ana.figures.length > 0) q.analysisFigures = [...(q.analysisFigures ?? []), ...ana.figures]
}

/** 把知识点（课时聚焦）上的批注生成“仅教师版”浅灰底纹段落块 */
export function knowledgeCommentsBlock(comments: readonly ReadComment[]): ParagraphBlock | null {
  const paras = collectParagraphs(comments)
  if (paras.length === 0) return null
  paras[0] = prependPrefix(paras[0]!, '【批注答案】')
  return {
    id: newId(),
    type: 'paragraph',
    onlyIn: 'teacher',
    shaded: true,
    content: paras
  }
}
