/**
 * AI 补写解析：从当前教学案提取题目（含已有答案与题图说明）、规范校验提交的【解析】与公式，
 * 供 WorkBuddy / Antigravity MCP 工具及渲染进程对话窗共用。
 */
import { ommlToLatex } from '../math/omml-to-latex'
import { subQuestionNumber } from '../model/sub-questions'
import type { Block, Question, QuestionFigure, RichParagraph, RichText, TableInline } from '../model/types'
import { parseRichTextWithMath } from './text-import'

export interface DocQuestionRef {
  /** 题目块 ID（包含顶层题目与综合题内的小题） */
  blockId: string
  /** 若属于综合题内的小题，记录所属综合题块 ID */
  parentCompositeId?: string
  /** 展示用题号标签，如“第 3 题”或“材料一 · 第 3 题” */
  label: string
  /** 原始编号文本（不含尾部标点） */
  numberText: string
  question: Question
  /** 所属综合题的背景材料与配图（若有） */
  compositeBackground?: RichText
  compositeFigures?: QuestionFigure[]
  hasAnalysis: boolean
  hasAnswer: boolean
  stemPreview: string
  answerPreview: string
  origin?: string
}

export const ANALYSIS_GUIDE = `请为教学案中的题目补写详细解析，并逐题调用 submit_question_analysis 提交结果（id 必须与 get_questions_for_analysis 返回的一致）。

【必须遵守】
1. 严禁篡改或推翻原题已给出的标准答案（【答案】）。你的所有分析与推导必须严密得出该标准答案（若经核验确实怀疑原标准答案存在笔误，只能在【解析】末尾用括号简短附注说明）。
2. 若原题显示“【答案】暂无（请一并给出标准答案）”，请在提交时同时填写 answer 字段（如 "AC"、"0.4"、"\\frac{mv_0}{qB}"），不要在 answer 中写“【答案】”三个字。
3. analysis 请以【解析】开头；所有数学/物理公式、物理量字母、单位与方程必须使用 $...$ 包裹的规范 LaTeX（例如 $v_0 = \\frac{qBR}{m}$、$\\mathrm{m/s^2}$）；独立成行的关键推导可写为 $$...$$。
4. 不要使用 Markdown 代码块（\`\`\`）或标题符号（#），也不要在公式中放 LaTeX 不认识的生僻宏。
5. 解析面向高中物理教学：选择题简要说明关键选项的正误理由；计算题与实验题请对应各小问（1）（2）分步列出规律与关键方程。
6. 如题目附带了图片，请结合图片中的电路结构、受力方向、图像斜率/面积或几何关系作答。`

export function isRichTextEmpty(rt: RichText | undefined): boolean {
  if (rt === undefined || rt.length === 0) return true
  return rt.every((p) =>
    p.inlines.every((i) => i.type === 'text' && i.text.trim() === '')
  )
}

function tableToPromptText(table: TableInline): string {
  return table.rows
    .map((row) => row.cells.map((cell) => richToPromptText(cell.content).replace(/\n+/g, ' ')).join(' | '))
    .join('\n')
}

/** 富文本 → 保留 $LaTeX$ 的纯文本（支持从 OMML 转回 LaTeX，供 AI 读题） */
export function richToPromptText(rt: RichText | RichParagraph | undefined): string {
  if (rt === undefined) return ''
  const paras = Array.isArray(rt) ? rt : [rt]
  if (paras.length === 0) return ''
  return paras
    .map((p) =>
      p.inlines
        .map((i) => {
          switch (i.type) {
            case 'text':
              return i.text
            case 'math': {
              let latex = i.latex
              if (latex === undefined && i.omml !== undefined) {
                try {
                  latex = ommlToLatex(i.omml).latex
                } catch {
                  latex = ''
                }
              }
              return latex !== undefined && latex !== '' ? `$${latex}$` : '[公式]'
            }
            case 'image':
              return '[图]'
            case 'blank':
              return '____'
            case 'table':
              return `\n[表格]\n${tableToPromptText(i)}\n`
          }
        })
        .join('')
    )
    .join('\n')
    .trim()
}

function previewLine(rt: RichText | undefined, maxChars = 64): string {
  const s = richToPromptText(rt).replace(/\s+/g, ' ').trim()
  const chars = [...s]
  return chars.length > maxChars ? `${chars.slice(0, maxChars).join('')}…` : s
}

/** 提取文档全部题目（按阅读顺序展开顶层题与综合题小题） */
export function collectDocumentQuestions(blocks: readonly Block[], questionNumbers: ReadonlyMap<string, string>): DocQuestionRef[] {
  const out: DocQuestionRef[] = []
  let seq = 0
  const pushItem = (
    q: Question,
    blockId: string,
    extra?: { parentCompositeId?: string; compositeTitle?: string; compositeBackground?: RichText; compositeFigures?: QuestionFigure[]; compositeAnalysis?: RichText }
  ): void => {
    seq += 1
    const rawNum = questionNumbers.get(blockId)?.replace(/[．.、\s]+$/, '') ?? ''
    const numText = rawNum !== '' ? rawNum : String(seq)
    const baseLabel = `第 ${numText} 题`
    const label = extra?.compositeTitle ? `${extra.compositeTitle} · ${baseLabel}` : baseLabel
    const hasAnalysis = !isRichTextEmpty(q.analysis) || !isRichTextEmpty(extra?.compositeAnalysis)
    const hasAnswer = !isRichTextEmpty(q.answer)
    out.push({
      blockId,
      ...(extra?.parentCompositeId !== undefined ? { parentCompositeId: extra.parentCompositeId } : {}),
      label,
      numberText: numText,
      question: q,
      ...(extra?.compositeBackground !== undefined && !isRichTextEmpty(extra.compositeBackground) ? { compositeBackground: extra.compositeBackground } : {}),
      ...(extra?.compositeFigures !== undefined && extra.compositeFigures.length > 0 ? { compositeFigures: extra.compositeFigures } : {}),
      hasAnalysis,
      hasAnswer,
      stemPreview: previewLine(q.stem) || (extra?.compositeBackground !== undefined ? previewLine(extra.compositeBackground) : '（空白题目）'),
      answerPreview: previewLine(q.answer, 40),
      ...(q.origin !== undefined && q.origin.trim() !== '' ? { origin: q.origin.trim() } : {})
    })
  }

  for (const b of blocks) {
    if (b.type === 'question') {
      pushItem(b.question, b.id)
    } else if (b.type === 'composite') {
      const compTitle = b.title.trim() !== '' ? b.title.trim() : '综合题'
      for (const item of b.items) {
        pushItem(item.question, item.id, {
          parentCompositeId: b.id,
          compositeTitle: compTitle,
          compositeBackground: b.background,
          compositeFigures: b.figures,
          compositeAnalysis: b.analysis
        })
      }
    }
  }
  return out
}

/** 把一道题整理为交给人或 AI 阅读的完整文本 */
export function formatQuestionForPrompt(ref: DocQuestionRef): string {
  const lines: string[] = [`【题号】${ref.label}`]
  if (ref.compositeBackground !== undefined) {
    const bg = richToPromptText(ref.compositeBackground)
    if (bg !== '') lines.push(`【材料背景】${bg}`)
  }
  const stem = richToPromptText(ref.question.stem)
  lines.push(`【题干】${stem !== '' ? stem : '（见附图）'}`)
  if (ref.question.options.length > 0) {
    for (const opt of ref.question.options) {
      const text = richToPromptText(opt.content)
      const hasImage = opt.content.inlines.some((i) => i.type === 'image')
      lines.push(`${opt.label}. ${text !== '' ? text : (hasImage ? '[选项图]' : '')}`)
    }
  }
  if (ref.question.subQuestions.length > 0) {
    ref.question.subQuestions.forEach((sq, i) => {
      lines.push(`（${subQuestionNumber(ref.question, i)}）${richToPromptText(sq.content)}`)
      for (const opt of sq.options ?? []) {
        const text = richToPromptText(opt.content)
        const hasImage = opt.content.inlines.some((item) => item.type === 'image')
        lines.push(`${opt.label}. ${text !== '' ? text : (hasImage ? '[选项图]' : '')}`)
      }
    })
  }
  const ans = richToPromptText(ref.question.answer)
  lines.push(ans !== '' ? `【已有标准答案】${ans}` : '【答案】暂无（请一并给出标准答案）')
  if (ref.origin !== undefined) lines.push(`【来源】${ref.origin}`)
  return lines.join('\n')
}

const CODE_FENCE = /^\s*```[a-zA-Z]*\s*\n([\s\S]*?)\n```\s*$/
const ANALYSIS_PREFIX = /^\s*【\s*(?:解析|详解|分析|点睛|点评)\s*】/
const PLAIN_ANALYSIS_PREFIX = /^\s*(?:解析|详解|分析)\s*[:：]\s*/
const ANSWER_PREFIX = /^\s*【\s*答案\s*】\s*(?:[:：]\s*)?/

function stripFences(raw: string): string {
  const m = CODE_FENCE.exec(raw.trim())
  return (m !== null ? m[1]! : raw).trim()
}

/** 校验并解析 AI 提交的单题解析（以及可选答案），与文字导入共用公式校验 */
export function parseAnalysisSubmission(
  rawAnalysis: string,
  rawAnswer?: string
): { ok: boolean; analysis: RichText; answer?: RichText; issues: string[] } {
  let text = stripFences(rawAnalysis)
  if (text === '') {
    return { ok: false, analysis: [], issues: ['解析内容不能为空'] }
  }
  if (!ANALYSIS_PREFIX.test(text)) {
    if (PLAIN_ANALYSIS_PREFIX.test(text)) text = text.replace(PLAIN_ANALYSIS_PREFIX, '【解析】')
    else text = `【解析】${text}`
  }

  const parsedAna = parseRichTextWithMath(text)
  const issues = [...parsedAna.issues]
  if (parsedAna.paragraphs.length === 0) issues.push('解析内容为空')

  let answer: RichText | undefined
  if (rawAnswer !== undefined) {
    const cleanAns = stripFences(rawAnswer).replace(ANSWER_PREFIX, '').trim()
    if (cleanAns !== '') {
      const parsedAns = parseRichTextWithMath(cleanAns)
      issues.push(...parsedAns.issues.map((i) => `答案中的${i}`))
      if (parsedAns.paragraphs.length > 0) answer = parsedAns.paragraphs
    }
  }

  return {
    ok: issues.length === 0,
    analysis: parsedAna.paragraphs,
    ...(answer !== undefined ? { answer } : {}),
    issues
  }
}

export function formatAnalysisClipboardPrompt(items: ReadonlyArray<{ id: string; label: string; promptText: string }>): string {
  const body = items.map((it, idx) => `--- 第 ${idx + 1} 题（${it.label}，id: ${it.id}） ---\n${it.promptText}`).join('\n\n')
  return `${ANALYSIS_GUIDE}\n\n共 ${items.length} 道题：\n\n${body}`
}
