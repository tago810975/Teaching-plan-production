/**
 * 工程中所有的插图：题图、选项、答案、解析、知识点、综合题背景配图及各处表格内的图片。
 * 供“批量处理插图”（变清晰、WorkBuddy 重绘）、右键编辑、点击预览中的插图定位到属性栏使用。
 */
import type { FigureListName, FigureRef, InlineRef, OptionImageRef } from '../document/ir'
import { getAt, replaceAt } from './inline-path'
import { layoutTable } from './table'
import type { Block, ImageInline, Question, QuestionFigure, RichParagraph, RichText, TableInline } from './types'

/** 插图所在的组：题图（以及知识点插图、背景配图）、选项图片、答案插图、解析插图 */
export type FigureListKey = 'figures' | FigureListName | 'option' | 'table'
export type OptionFigureRef = { kind: 'option' } & OptionImageRef
/** 表格位于小问内时，path 已包含小问在题目中的位置。 */
export type TableFigureRef = { kind: 'table'; assetId: string; subQuestionId?: never } & InlineRef
export type EditableFigureRef = FigureRef | OptionFigureRef | TableFigureRef

export const isTableFigureRef = (ref: EditableFigureRef): ref is TableFigureRef =>
  'kind' in ref && ref.kind === 'table'

export const isOptionFigureRef = (ref: EditableFigureRef): ref is OptionFigureRef =>
  'kind' in ref && ref.kind === 'option'

export const optionFigureRef = (ref: OptionImageRef): OptionFigureRef => ({ kind: 'option', ...ref })

export interface FigureEntry {
  ref: EditableFigureRef
  list: FigureListKey
  figure: Pick<QuestionFigure, 'assetId' | 'widthEmu' | 'heightEmu'>
  /** 所在内容：题目（含小题）、知识点、综合题背景 */
  owner: 'question' | 'knowledge' | 'composite' | 'paragraph'
  tablePosition?: { table: number; row: number; column: number; image: number }
  /** 知识点、综合题的标题 */
  title?: string
  /** 选项图片所属选项的标签与同选项内序号 */
  optionLabel?: string
  optionImageIndex?: number
  optionImageCount?: number
}

export const listKeyOf = (ref: EditableFigureRef): FigureListKey =>
  'kind' in ref ? ref.kind : (ref.list ?? 'figures')

/** 预览中插图元素的标识（data-figure）：属性栏中单击插图时据此找到它 */
export function figureRefKey(ref: EditableFigureRef): string {
  // 后台重绘期间若单元格换成别的图，迟到的 SVG 不能覆盖新图。
  if (isTableFigureRef(ref)) return `${ref.blockId}|table|${JSON.stringify(ref.path)}|${ref.assetId}`
  const sub = ref.subQuestionId !== undefined ? `:sub:${ref.subQuestionId}` : ''
  if (isOptionFigureRef(ref)) return `${ref.blockId}${sub}|option:${ref.option}|${ref.inline}`
  return `${ref.blockId}${sub}|${listKeyOf(ref)}|${ref.figureIndex}`
}

/** 属性栏中插图行的标识（预览中点击插图时据此定位） */
export function figureFieldId(list: FigureListKey, index: number): string {
  return `figure:${list}:${index}`
}

/** 按文档顺序列出所有插图（含选项与嵌套表格内的图片） */
export function listFigures(blocks: readonly Block[]): FigureEntry[] {
  const out: FigureEntry[] = []
  let tableNumber = 0
  const collectTables = (block: Extract<Block, { type: FigureEntry['owner'] }>): void => {
    type Path = InlineRef['path']
    const paragraph = (p: RichParagraph, path: Path): void => {
      p.inlines.forEach((run, i) => {
        if (run.type === 'table') table(run, [...path, 'inlines', i])
      })
    }
    const rich = (text: RichText | undefined, path: Path): void =>
      text?.forEach((p, i) => paragraph(p, [...path, i]))
    const table = (t: TableInline, path: Path): void => {
      const number = ++tableNumber
      const { placed } = layoutTable(t.rows)
      placed.forEach((row, r) => row.forEach(({ cell, col }, c) => {
        let image = 0
        cell.content.forEach((p, k) => p.inlines.forEach((run, i) => {
          if (run.type !== 'image' && run.type !== 'table') return
          // 用存储下标定位，合并单元格的实际列号只用于显示。
          const inlinePath = [...path, 'rows', r, 'cells', c, 'content', k, 'inlines', i]
          if (run.type === 'table') {
            table(run, inlinePath)
            return
          }
          out.push({
            ref: { blockId: block.id, path: inlinePath, kind: 'table', assetId: run.assetId },
            list: 'table', figure: run, owner: block.type,
            ...('title' in block ? { title: block.title } : {}),
            tablePosition: { table: number, row: r + 1, column: col + 1, image: ++image }
          })
        }))
      }))
    }
    if (block.type === 'paragraph' || block.type === 'knowledge') {
      rich(block.content, ['content'])
    } else if (block.type === 'composite') {
      rich(block.background, ['background'])
      for (const field of ['answer', 'review', 'analysis'] as const) rich(block[field], [field])
    } else {
      const q = block.question
      rich(q.stem, ['question', 'stem'])
      q.tables?.forEach((t, i) => table(t.table, ['question', 'tables', i, 'table']))
      q.options.forEach((o, i) => paragraph(o.content, ['question', 'options', i, 'content']))
      q.subQuestions.forEach((sq, i) => {
        const base = ['question', 'subQuestions', i]
        rich(sq.content, [...base, 'content'])
        sq.options?.forEach((o, j) => paragraph(o.content, [...base, 'options', j, 'content']))
      })
      for (const field of ['answer', 'review', 'analysis'] as const) rich(q[field], ['question', field])
    }
  }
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
    if (b.type === 'question' || b.type === 'paragraph' || b.type === 'knowledge' || b.type === 'composite') collectTables(b)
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
      for (const it of b.items) {
        collectTables(it)
        pushQuestion(it.id, it.question)
      }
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

/** 替换插图、选项图片或表格图片（宽度不变；给出宽高比时调整高度） */
export function replaceFigureAssets(blocks: Block[], changes: readonly FigureAssetChange[]): Block[] {
  const byBlock = new Map<string, FigureAssetChange[]>()
  for (const c of changes) {
    const group = byBlock.get(c.ref.blockId)
    if (group) group.push(c)
    else byBlock.set(c.ref.blockId, [c])
  }
  const replaceImage = <T extends ImageInline | QuestionFigure>(image: T, change: FigureAssetChange): T => ({
    ...image,
    assetId: change.assetId,
    ...(change.aspect !== undefined && change.aspect > 0 ? { heightEmu: Math.round(image.widthEmu / change.aspect) } : {})
  })
  const apply = (figs: QuestionFigure[], list: 'figures' | FigureListName, cs: FigureAssetChange[]): QuestionFigure[] =>
    figs.map((f, i) => {
      const c = cs.find((x) => 'figureIndex' in x.ref && listKeyOf(x.ref) === list && x.ref.figureIndex === i)
      return c === undefined ? f : replaceImage(f, c)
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
        return replaceImage(inline, c)
      })
      return changed ? { ...opt, content: { ...opt.content, inlines } } : opt
    })
  }
  const fixQuestion = (q: Question, cs: FigureAssetChange[]): Question => {
    const rootCs = cs.filter((c) => !isTableFigureRef(c.ref) && c.ref.subQuestionId === undefined)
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
  const applyTables = <T extends Block>(block: T): T => {
    for (const c of byBlock.get(block.id) ?? []) {
      if (!isTableFigureRef(c.ref)) continue
      const image = getAt(block, c.ref.path) as ImageInline | undefined
      if (image?.type !== 'image' || image.assetId !== c.ref.assetId) continue
      block = replaceAt(block, c.ref.path, replaceImage(image, c)) as T
    }
    return block
  }
  return blocks.map((original) => {
    const b = applyTables(original)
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
      const items = b.items.map((item) => {
        const it = applyTables(item)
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
