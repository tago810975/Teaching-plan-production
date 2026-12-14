import type { Inline } from '../../model/types'
import type { ReadParagraph } from '../docx-reader'
import { IN_ANSWER_STYLE } from '../zujuan'
import { textOf } from './text'

export type Role =
  | 'title'
  | 'section'
  | 'topic'
  | 'question'
  | 'answer'
  | 'knowledge'
  | 'keyPoint'
  | 'difficultPoint'
  | 'analysis'
  | 'subQuestion'
  | 'compositeTitle'
  | 'compositeBackground'
  | 'body'

/** 样式名 → 角色。按“包含”匹配，兼容样式名的细微差别 */
const STYLE_ROLES: Array<[RegExp, Role]> = [
  [/物理排版\s*大标题/, 'title'],
  [/物理排版\s*标题2/, 'section'],
  [/物理排版\s*题目类型/, 'topic'],
  [/物理排版\s*题目\s*解答/, 'answer'],
  [/物理排版\s*题目\s*知识点/, 'knowledge'],
  [/物理排版\s*题目\s*重点/, 'keyPoint'],
  [/物理排版\s*题目\s*难点/, 'difficultPoint'],
  [/物理排版\s*题目\s*次级题目/, 'subQuestion'],
  [/物理排版\s*详解/, 'analysis'],
  [/物理排版\s*综合题题目/, 'compositeTitle'],
  [/物理排版\s*综合题背景/, 'compositeBackground'],
  [/物理排版\s*题目$/, 'question']
]

/** 常见的栏目标题，在没有样式的文档中按文字识别 */
const SECTION_TITLES =
  /^(知识梳理|知识点梳理|知识清单|知识必备|课时聚焦|课程意义|例题精讲|典型例题|典例精析|典例分析|课堂练习|随堂练习|课堂检测|同步精练|同步练习|课后练习|课后作业|回家作业|巩固练习|课后巩固|课堂总结|课堂小结|作业单|拓展提升|能力提升|课程标准)$/

/** 仅教案显示的试听指引栏目标题 */
export const TRIAL_GUIDE_SECTION = /^\s*若本节课有新试听学生/

/** 目录页段落样式，导入时自动跳过 */
export const TOC_STYLE = /^toc(?:\s*\d+|\s+heading)?$/i

/** 知识类栏目：其中按文字规则不识别题号（“1.适用条件”之类是知识要点而非题目） */
export const KNOWLEDGE_SECTION = /知识|梳理|清单|总结|要点|归纳|概念|方法|聚焦|课标|课程标准|实验报告|小结|课程意义|试听|导学|学习目标/

/** 未使用样式的知识标题：“一、”“二、”或“【知识点一】……”开头的短段落 */
export const KNOWLEDGE_HEADING = /^\s*[一二三四五六七八九十]{1,3}\s*[、．.]/
export const BRACKET_KNOWLEDGE_HEADING = /^\s*【\s*知识点[一二三四五六七八九十百\d]+\s*】/
export const KNOWLEDGE_HEADING_MAX_CHARS = 40

export const ANSWER_LABEL = /^\s*【\s*答案\s*】\s*/
export const ANALYSIS_LABEL = /^\s*【\s*(详解|解析|分析|点睛|点评|名师点睛|拓展|方法技巧)\s*】/
export const KNOWLEDGE_LABEL = /^\s*【\s*(知识点|考点)\s*】\s*/
export const KEY_LABEL = /^\s*【\s*重点\s*】\s*/
export const DIFFICULT_LABEL = /^\s*【\s*难点\s*】\s*/
export const ORIGIN_LABEL = /^\s*(?:【\s*(?:来源|出处|试题来源|题目来源)\s*】|\[\s*(?:来源|出处|试题来源|题目来源)\s*\])\s*(?:[:：]\s*)?/
export const QUESTION_NUMBER = /^\s*(\d{1,3})\s*(?:[．、]|\.(?!\d))\s*/
export const EXAMPLE_NUMBER = /^\s*【\s*例\s*\d+\s*】\s*/
export const SUB_QUESTION = /^\s*(?:[（(]\s*(\d{1,2})\s*[）)]|([\u2474-\u2487]))\s*/
export const DIFFICULTY_TAG = /^\s*【\s*([A-E])\s*】\s*/
export const OPTION_START = /^\s*(?:A\s*[．.、]|[（(]\s*A\s*[）)])/
export const OPTION_CONT = /^\s*(?:[B-H]\s*[．.、]|[（(]\s*[B-H]\s*[）)])/

export const isAutoExample = (p: ReadParagraph): boolean => p.listFormat?.numFmt === 'decimal' && /例/.test(p.listFormat.lvlText)
export const isAutoQuestion = (p: ReadParagraph): boolean =>
  p.listFormat !== undefined &&
  p.listFormat.ilvl === 0 &&
  p.listFormat.numFmt === 'decimal' &&
  !/^[（(]\s*%1\s*[）)]/.test(p.listFormat.lvlText)
export const isAutoSubQuestion = (p: ReadParagraph): boolean =>
  p.listFormat !== undefined && p.listFormat.numFmt === 'decimal' && /^[（(]\s*%1\s*[）)]/.test(p.listFormat.lvlText)

function isCenteredBoldTitle(p: ReadParagraph, trimmedText: string): boolean {
  if (p.format?.align !== 'center' || (p.fontSizeHalfPt ?? 0) < 28) return false
  if (trimmedText === '' || [...trimmedText].length > 40) return false
  if (QUESTION_NUMBER.test(trimmedText) || SUB_QUESTION.test(trimmedText) || /^(?:材料|表|图|注|【)/.test(trimmedText)) return false
  const textRuns = p.inlines.filter((i): i is Extract<Inline, { type: 'text' }> => i.type === 'text' && i.text.trim() !== '')
  return textRuns.length > 0 && textRuns.every((r) => r.marks?.bold === true)
}

export function styleRole(styleName: string | undefined): Role | undefined {
  if (styleName === undefined) return undefined
  for (const [re, role] of STYLE_ROLES) if (re.test(styleName)) return role
  return undefined
}

/** 未用“物理排版”样式的普通文档中的 Word 内置标题样式 */
function wordHeadingRole(styleName: string | undefined): 'title' | 'section' | 'topic' | undefined {
  if (styleName === undefined) return undefined
  const m = /^(?:heading|标题)\s*([1-6])$/i.exec(styleName.trim())
  if (m === null) return undefined
  const level = Number(m[1])
  return level <= 2 ? 'title' : level <= 4 ? 'section' : 'topic'
}

/** 预读段落和实际开始新题时使用同一套规则。知识区会在遍历中切换。 */
export function createClassifier(paragraphs: ReadParagraph[]) {
  const usesStyles = paragraphs.some((p) => p.styleName !== undefined && /物理排版\s*题目$/.test(p.styleName))
  function questionStart(para: ReadParagraph, inKnowledgeSection: boolean, text: string, role: Role | undefined) {
    const startsByStyle = role === 'question'
    // 组卷网的答案区中“N．”开头的是分题解析，不是新题（见 zujuan.ts）
    const startsByExample = !usesStyles && para.styleName !== IN_ANSWER_STYLE && (isAutoExample(para) || EXAMPLE_NUMBER.test(text))
    const startsByNumber =
      !usesStyles &&
      !inKnowledgeSection &&
      para.styleName !== IN_ANSWER_STYLE &&
      !OPTION_START.test(text) &&
      (isAutoQuestion(para) || QUESTION_NUMBER.test(text))
    return startsByStyle || startsByExample || startsByNumber ? { startsByNumber } : undefined
  }

  const effectiveHeadingRole = (p: ReadParagraph): 'title' | 'section' | 'topic' | undefined => {
    const r = styleRole(p.styleName)
    if (r === 'title' || r === 'section' || r === 'topic') return r
    if (usesStyles) return undefined
    const wr = wordHeadingRole(p.styleName)
    if (wr !== undefined) return wr
    const t = textOf(p).trim()
    if (SECTION_TITLES.test(t) || TRIAL_GUIDE_SECTION.test(t)) return 'section'
    if (isCenteredBoldTitle(p, t)) return 'title'
    return undefined
  }
  const isHeading = (p: ReadParagraph): boolean => effectiveHeadingRole(p) !== undefined
  return { questionStart, effectiveHeadingRole, isHeading }
}
