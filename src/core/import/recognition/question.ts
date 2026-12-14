import { createQuestion, newId } from '../../model/factory'
import type { Question, QuestionFigure, SubQuestion } from '../../model/types'
import type { ReadComment, ReadParagraph } from '../docx-reader'
import {
  type Role,
  QUESTION_NUMBER,
  EXAMPLE_NUMBER,
  SUB_QUESTION,
  DIFFICULTY_TAG,
  isAutoExample,
  isAutoQuestion,
  isAutoSubQuestion
} from './rules'
import { textOf, isImageOnly, stripPrefix, clean } from './text'
import { type FigureWithDescription, addFloating, addFloatingTo } from './figures'
import { readOptions } from './options'

export interface QuestionState {
  q: Question
  stage: 'stem' | 'options' | 'sub' | 'sub-options' | 'answer' | 'teacher'
  comments: ReadComment[]
}

export function startQuestion(para: ReadParagraph, text: string, startsByNumber: boolean): QuestionState {
  const q = createQuestion({ kind: 'solve' })
  let inlines = para.inlines
  if (EXAMPLE_NUMBER.test(text)) inlines = stripPrefix(inlines, EXAMPLE_NUMBER)
  else if (startsByNumber && !isAutoQuestion(para) && !isAutoExample(para)) inlines = stripPrefix(inlines, QUESTION_NUMBER)
  const diff = DIFFICULTY_TAG.exec(textOf({ ...para, inlines }))
  if (diff !== null) {
    q.difficulty = diff[1]!
    inlines = stripPrefix(inlines, DIFFICULTY_TAG)
  }
  q.stem.push(clean(inlines))
  addFloating(q, para.floating)
  return { q, stage: 'stem', comments: [...(para.comments ?? [])] }
}

export function readQuestionBody(cur: QuestionState, para: ReadParagraph, role: Role | undefined, text: string): void {
  const { q } = cur
  // 小问之后的选项默认归属到当前小问的 options（支持纯文字、带图选项与 Word 自动编号），不再错误归到大题题干上
  if (q.subQuestions.length > 0) {
    const lastSub = q.subQuestions[q.subQuestions.length - 1]!
    const existingOpts = lastSub.options ?? []
    const subOpts = readOptions(para, text, existingOpts.length, cur.stage === 'sub-options')
    if (subOpts.length > 0) {
      lastSub.options = [...existingOpts, ...subOpts]
      if (para.floating.length > 0) {
        addFloatingTo((lastSub.figures ??= []), para.floating, 0, 'right-items')
      }
      cur.stage = 'sub-options'
      return
    }
  }

  const options = readOptions(para, text, q.options.length, cur.stage === 'options')
  if (options.length > 0) {
    q.options.push(...options)
    addFloating(q, para.floating, 0, 'right-items')
    cur.stage = 'options'
    return
  }

  // 小问（含 Word 自动编号为 (1) 的段落；若样式或正文同时带有“(2)”等手动前缀也一并剥除，避免与编号重复）
  if (role === 'subQuestion' || SUB_QUESTION.test(text) || isAutoSubQuestion(para)) {
    const inlines = SUB_QUESTION.test(text) ? stripPrefix(para.inlines, SUB_QUESTION) : para.inlines
    const sq: SubQuestion = { id: newId(), content: [clean(inlines)] }
    if (para.floating.length > 0) addFloatingTo((sq.figures ??= []), para.floating, 0, 'right')
    q.subQuestions.push(sq)
    cur.stage = 'sub'
    return
  }

  // 单独成段的图片 → 题图或小问插图
  if (isImageOnly(para)) {
    if (q.subQuestions.length > 0) {
      const lastSub = q.subQuestions[q.subQuestions.length - 1]!
      const figs = (lastSub.figures ??= [])
      const placement: QuestionFigure['placement'] = (lastSub.options?.length ?? 0) > 0 ? 'below-all' : 'below'
      const anchorParagraph = placement === 'below' && lastSub.content.length > 1 ? lastSub.content.length - 1 : undefined
      for (const i of para.inlines) {
        if (i.type !== 'image') continue
        figs.push({
          assetId: i.assetId,
          widthEmu: i.widthEmu,
          heightEmu: i.heightEmu,
          placement,
          ...(anchorParagraph !== undefined ? { anchorParagraph } : {})
        })
      }
      if (para.floating.length > 0) {
        addFloatingTo(figs, para.floating, Math.max(0, lastSub.content.length - 1), 'right')
      }
      return
    }
    // 题干之后：题干下方；选项之后：全部题目文字下方
    const placement: QuestionFigure['placement'] = cur.stage === 'options' ? 'below-all' : 'below'
    for (const i of para.inlines) {
      if (i.type !== 'image') continue
      q.figures.push({
        assetId: i.assetId,
        widthEmu: i.widthEmu,
        heightEmu: i.heightEmu,
        placement
      })
    }
    addFloating(q, para.floating)
    return
  }

  // 其余：题干续行（或当前小问续行）
  if (q.subQuestions.length > 0) {
    const lastSub = q.subQuestions[q.subQuestions.length - 1]!
    lastSub.content.push(clean(para.inlines))
    if (para.floating.length > 0) {
      addFloatingTo((lastSub.figures ??= []), para.floating, Math.max(0, lastSub.content.length - 1), 'right')
    }
  } else {
    q.stem.push(clean(para.inlines))
    addFloating(q, para.floating, q.stem.length - 1)
  }
}

export function finalizeQuestion(q: Question): void {
  const stemText = q.stem.map((p) => textOf({ inlines: p.inlines, numbered: false, floating: [] })).join('')
  if (q.options.length > 0) {
    q.kind = /多选|不定项/.test(stemText) ? 'multi-choice' : 'single-choice'
  } else if (/_{3,}|＿{2,}/.test(stemText) || q.stem.some((p) => p.inlines.some((i) => i.type === 'blank'))) {
    q.kind = 'fill-blank'
  } else {
    q.kind = 'solve'
  }
  for (const sq of q.subQuestions) {
    if ((sq.options?.length ?? 0) > 0) {
      const sqText = sq.content.map((p) => textOf({ inlines: p.inlines, numbered: false, floating: [] })).join('')
      if (/多选|不定项/.test(sqText)) sq.multiChoice = true
    }
  }
  // 题库导出的图片替代文字 @@@<uuid> 用作题目来源标识
  const figures: FigureWithDescription[] = [...(q.figures as FigureWithDescription[])]
  for (const sq of q.subQuestions) {
    if (sq.figures !== undefined) figures.push(...(sq.figures as FigureWithDescription[]))
  }
  const bankId = figures.map((f) => f.description).find((d) => d !== undefined && /^@@@/.test(d))
  if (bankId !== undefined) q.source = { bankId: bankId.replace(/^@@@/, '') }
  for (const f of figures) delete f.description
}
