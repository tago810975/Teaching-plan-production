/**
 * 工程中所有的插图：题目的题图、选项图片、答案插图、解析插图，知识点的插图，综合题的背景配图（含综合题中各小题的插图）。
 * 供“批量处理插图”（变清晰、WorkBuddy 重绘）、右键编辑、点击预览中的插图定位到属性栏使用。
 */
import type { FigureListName, FigureRef, OptionImageRef } from '../document/ir'
import type { Block, ImageInline, Question, QuestionFigure } from './types'

/** 插图所在的组：题图（以及知识点插图、背景配图）、选项图片、答案插图、解析插图 */
export type FigureListKey = 'figures' | FigureListName | 'option'
export type OptionFigureRef = { kind: 'option' } & OptionImageRef
export type EditableFigureRef = FigureRef | OptionFigureRef

export const isOptionFigureRef = (ref: EditableFigureRef): ref is OptionFigureRef =>
  'kind' in ref && ref.kind === 'option'

export const optionFigureRef = (ref: OptionImageRef): OptionFigureRef => ({ kind: 'option', ...ref })

export interface FigureEntry {
  ref: EditableFigureRef
  list: FigureListKey
  figure: Pick<QuestionFigure, 'assetId' | 'widthEmu' | 'heightEmu'>
  /** 所在内容：题目（含小题）、知识点、综合题背景 */
  owner: 'question' | 'knowledge' | 'composite'
  /** 知识点、综合题的标题 */
  title?: string
  /** 选项图片所属选项的标签与同选项内序号 */
  optionLabel?: string
  optionImageIndex?: number
  optionImageCount?: number
}

export const listKeyOf = (ref: EditableFigureRef): FigureListKey =>
  isOptionFigureRef(ref) ? 'option' : (ref.list ?? 'figures')

/** 预览中插图元素的标识（data-figure）：属性栏中单击插图时据此找到它 */
export function figureRefKey(ref: EditableFigureRef): string {
  const sub = ref.subQuestionId !== undefined ? `:sub:${ref.subQuestionId}` : ''
  if (isOptionFigureRef(ref)) return `${ref.blockId}${sub}|option:${ref.option}|${ref.inline}`
  return `${ref.blockId}${sub}|${listKeyOf(ref)}|${ref.figureIndex}`
}

/** 属性栏中插图行的标识（预览中点击插图时据此定位） */
export function figureFieldId(list: FigureListKey, index: number): string {
  return `figure:${list}:${index}`
}

/** 按文档顺序列出所有插图（含选择题选项图片） */
export function listFigures(blocks: readonly Block[]): FigureEntry[] {
  const out: FigureEntry[] = []
  const pushQuestion = (id: string, q: Question): void => {
    q.figures.forEach((figure, figureIndex) =>
      out.push({ ref: { blockId: id, figureIndex }, list: 'figures', figure, owner: 'question' })
    )
    q.options.forEach((opt, option) => {
      const imgs = opt.content.inlines
        .map((inline, inlineIndex) => ({ inline, inlineIndex }))
        .filter((x): x is { inline: ImageInline; inlineIndex: number } => x.inline.type === 'image')
      const label = opt.label.trim() !== '' ? opt.label.trim() : String.fromCharCode(65 + option)
      imgs.forEach((x, idx) => {
        out.push({
          ref: { kind: 'option', blockId: id, option, inline: x.inlineIndex },
          list: 'option',
          figure: x.inline,
          owner: 'question',
          optionLabel: label,
          optionImageIndex: idx,
          optionImageCount: imgs.length
        })
      })
    })
    for (const [list, figs] of [
      ['answer', q.answerFigures ?? []],
      ['analysis', q.analysisFigures ?? []]
    ] as const) {
      figs.forEach((figure, figureIndex) =>
        out.push({ ref: { blockId: id, figureIndex, list }, list, figure, owner: 'question' })
      )
    }
    for (const sq of q.subQuestions) {
      ;(sq.figures ?? []).forEach((figure, figureIndex) =>
        out.push({ ref: { blockId: id, subQuestionId: sq.id, figureIndex }, list: 'figures', figure, owner: 'question' })
      )
      ;(sq.options ?? []).forEach((opt, option) => {
        const imgs = opt.content.inlines
          .map((inline, inlineIndex) => ({ inline, inlineIndex }))
          .filter((x): x is { inline: ImageInline; inlineIndex: number } => x.inline.type === 'image')
        const label = opt.label.trim() !== '' ? opt.label.trim() : String.fromCharCode(65 + option)
        imgs.forEach((x, idx) => {
          out.push({
            ref: { kind: 'option', blockId: id, subQuestionId: sq.id, option, inline: x.inlineIndex },
            list: 'option',
            figure: x.inline,
            owner: 'question',
            optionLabel: label,
            optionImageIndex: idx,
            optionImageCount: imgs.length
          })
        })
      })
    }
  }
  for (const b of blocks) {
    if (b.type === 'question') pushQuestion(b.id, b.question)
    else if (b.type === 'knowledge') b.figures.forEach((figure, figureIndex) => out.push({ ref: { blockId: b.id, figureIndex }, list: 'figures', figure, owner: 'knowledge', title: b.title }))
    else if (b.type === 'composite') {
      b.figures.forEach((figure, figureIndex) => out.push({ ref: { blockId: b.id, figureIndex }, list: 'figures', figure, owner: 'composite', title: b.title }))
      ;(b.answerFigures ?? []).forEach((figure, figureIndex) =>
        out.push({ ref: { blockId: b.id, figureIndex, list: 'answer' }, list: 'answer', figure, owner: 'composite', title: b.title })
      )
      ;(b.analysisFigures ?? []).forEach((figure, figureIndex) =>
        out.push({ ref: { blockId: b.id, figureIndex, list: 'analysis' }, list: 'analysis', figure, owner: 'composite', title: b.title })
      )
      for (const it of b.items) pushQuestion(it.id, it.question)
    }
  }
  return out
}

export interface FigureAssetChange {
  ref: EditableFigureRef
  assetId: string
  /** 换成重绘的 SVG 时宽高比可能略有不同：给出时按它调整高度（宽度不变） */
  aspect?: number
}

/** 替换若干插图或选项图片的图片（宽度不变；给出宽高比时调整高度） */
export function replaceFigureAssets(blocks: Block[], changes: readonly FigureAssetChange[]): Block[] {
  const byBlock = new Map<string, FigureAssetChange[]>()
  for (const c of changes) byBlock.set(c.ref.blockId, [...(byBlock.get(c.ref.blockId) ?? []), c])
  const apply = (figs: QuestionFigure[], list: Exclude<FigureListKey, 'option'>, cs: FigureAssetChange[]): QuestionFigure[] =>
    figs.map((f, i) => {
      const c = cs.find((x) => !isOptionFigureRef(x.ref) && listKeyOf(x.ref) === list && x.ref.figureIndex === i)
      if (c === undefined) return f
      return { ...f, assetId: c.assetId, ...(c.aspect !== undefined && c.aspect > 0 ? { heightEmu: Math.round(f.widthEmu / c.aspect) } : {}) }
    })
  const applyOptions = (options: Question['options'], cs: FigureAssetChange[]): Question['options'] => {
    const optChanges = cs.filter((c): c is FigureAssetChange & { ref: OptionFigureRef } => isOptionFigureRef(c.ref))
    if (optChanges.length === 0) return options
    return options.map((opt, optionIndex) => {
      const relevant = optChanges.filter((c) => c.ref.option === optionIndex)
      if (relevant.length === 0) return opt
      let changed = false
      const inlines = opt.content.inlines.map((inline, inlineIndex) => {
        if (inline.type !== 'image') return inline
        const c = relevant.find((x) => x.ref.inline === inlineIndex)
        if (c === undefined) return inline
        changed = true
        return {
          ...inline,
          assetId: c.assetId,
          ...(c.aspect !== undefined && c.aspect > 0 ? { heightEmu: Math.round(inline.widthEmu / c.aspect) } : {})
        }
      })
      return changed ? { ...opt, content: { ...opt.content, inlines } } : opt
    })
  }
  const fixQuestion = (q: Question, cs: FigureAssetChange[]): Question => {
    const rootCs = cs.filter((c) => c.ref.subQuestionId === undefined)
    const subCs = cs.filter((c) => c.ref.subQuestionId !== undefined)
    return {
      ...q,
      figures: rootCs.length > 0 ? apply(q.figures, 'figures', rootCs) : q.figures,
      options: rootCs.length > 0 ? applyOptions(q.options, rootCs) : q.options,
      ...(q.answerFigures !== undefined ? { answerFigures: rootCs.length > 0 ? apply(q.answerFigures, 'answer', rootCs) : q.answerFigures } : {}),
      ...(q.analysisFigures !== undefined ? { analysisFigures: rootCs.length > 0 ? apply(q.analysisFigures, 'analysis', rootCs) : q.analysisFigures } : {}),
      subQuestions:
        subCs.length === 0
          ? q.subQuestions
          : q.subQuestions.map((sq) => {
              const sc = subCs.filter((c) => c.ref.subQuestionId === sq.id)
              if (sc.length === 0) return sq
              return {
                ...sq,
                ...(sq.figures !== undefined ? { figures: apply(sq.figures, 'figures', sc) } : {}),
                ...(sq.options !== undefined ? { options: applyOptions(sq.options, sc) } : {})
              }
            })
    }
  }
  return blocks.map((b) => {
    if (b.type === 'question') {
      const cs = byBlock.get(b.id)
      return cs === undefined ? b : { ...b, question: fixQuestion(b.question, cs) }
    }
    if (b.type === 'knowledge') {
      const cs = byBlock.get(b.id)
      return cs === undefined ? b : { ...b, figures: apply(b.figures, 'figures', cs) }
    }
    if (b.type === 'composite') {
      const cs = byBlock.get(b.id)
      const items = b.items.map((it) => {
        const ic = byBlock.get(it.id)
        return ic === undefined ? it : { ...it, question: fixQuestion(it.question, ic) }
      })
      return {
        ...b,
        ...(cs !== undefined
          ? {
              figures: apply(b.figures, 'figures', cs),
              ...(b.answerFigures !== undefined ? { answerFigures: apply(b.answerFigures, 'answer', cs) } : {}),
              ...(b.analysisFigures !== undefined ? { analysisFigures: apply(b.analysisFigures, 'analysis', cs) } : {})
            }
          : {}),
        items
      }
    }
    return b
  })
}
