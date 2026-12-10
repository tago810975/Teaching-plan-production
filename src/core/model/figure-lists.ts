/**
 * 内容块中的各组插图：题图（question.figures）、答案插图、解析插图（仅教师版），
 * 知识点插图与综合题背景配图（block.figures）。按 FigureRef.list 读写其中一组。
 *
 * 另有“单独成段的图片 → 插图”：从墨案、网页粘贴来的图片常常单独占一段、作为行内图片，
 * 插图栏认不出、也不能调大小。转成锚定在前一段之后的插图（位置“某段之后”），排版效果不变。
 */
import type { FigureListName, FigureRef, OptionImageRef } from '../document/ir'
import { plainText } from './factory'
import { fitWidth } from './option-images'
import { subQuestionNumber } from './sub-questions'
import type { Block, ChoiceOption, FigurePlacement, ImageInline, Inline, QuestionBlock, QuestionFigure, RichParagraph, RichText } from './types'

export function figuresOf(b: Block, list?: FigureListName, subQuestionId?: string): QuestionFigure[] {
  if (b.type === 'question') {
    if (subQuestionId !== undefined) {
      if (list !== undefined) return []
      return b.question.subQuestions.find((sq) => sq.id === subQuestionId)?.figures ?? []
    }
    if (list === 'answer') return b.question.answerFigures ?? []
    if (list === 'analysis') return b.question.analysisFigures ?? []
    return b.question.figures
  }
  if (b.type === 'composite') {
    if (list === 'answer') return b.answerFigures ?? []
    if (list === 'analysis') return b.analysisFigures ?? []
    return b.figures
  }
  if (b.type === 'knowledge') return list === undefined && subQuestionId === undefined ? b.figures : []
  return []
}

export function withFigures(
  b: Block,
  list: FigureListName | undefined,
  fn: (figs: QuestionFigure[]) => QuestionFigure[],
  subQuestionId?: string
): Block {
  if (b.type === 'question') {
    const q = b.question
    if (subQuestionId !== undefined) {
      if (list !== undefined) return b
      return {
        ...b,
        question: {
          ...q,
          subQuestions: q.subQuestions.map((sq) => (sq.id === subQuestionId ? { ...sq, figures: fn(sq.figures ?? []) } : sq))
        }
      }
    }
    if (list === 'answer') return { ...b, question: { ...q, answerFigures: fn(q.answerFigures ?? []) } }
    if (list === 'analysis') return { ...b, question: { ...q, analysisFigures: fn(q.analysisFigures ?? []) } }
    return { ...b, question: { ...q, figures: fn(q.figures) } }
  }
  if (b.type === 'composite') {
    if (list === 'answer') return { ...b, answerFigures: fn(b.answerFigures ?? []) }
    if (list === 'analysis') return { ...b, analysisFigures: fn(b.analysisFigures ?? []) }
    return { ...b, figures: fn(b.figures) }
  }
  if (b.type === 'knowledge' && list === undefined && subQuestionId === undefined) return { ...b, figures: fn(b.figures) } as Block
  return b
}

/** 只含图片（及空白）的段落中的图片；不是这样的段落返回 null */
function imagesOnly(p: RichParagraph): ImageInline[] | null {
  const images = p.inlines.filter((i): i is ImageInline => i.type === 'image')
  if (images.length === 0) return null
  return p.inlines.every((i) => i.type === 'image' || (i.type === 'text' && i.text.trim() === '')) ? images : null
}

/** 正文中是否有单独成段的图片 */
export function hasImageParagraphs(content: RichText): boolean {
  return content.some((p) => imagesOnly(p) !== null)
}

/**
 * 把单独成段的图片取出来作为插图（“某段之后”，锚定在前一段；在最前面时锚定第 1 段），其余段落不变。
 * 已有的插图（existing）锚定的段落序号随之调整。
 */
export function imageParagraphsToFigures(content: RichText, existing: QuestionFigure[] = []): { content: RichText; figures: QuestionFigure[] } {
  const kept: RichText = []
  const added: QuestionFigure[] = []
  /** 原段落序号 → 新段落序号 */
  const newIndex: number[] = []
  for (const p of content) {
    const images = imagesOnly(p)
    if (images === null) {
      newIndex.push(kept.length)
      kept.push(p)
      continue
    }
    newIndex.push(Math.max(0, kept.length - 1))
    for (const img of images) {
      added.push({ assetId: img.assetId, widthEmu: img.widthEmu, heightEmu: img.heightEmu, placement: 'below', anchorParagraph: Math.max(0, kept.length - 1) })
    }
  }
  if (added.length === 0) return { content, figures: existing }
  const moved = existing.map((f) => (f.anchorParagraph === undefined ? f : { ...f, anchorParagraph: newIndex[f.anchorParagraph] ?? Math.max(0, kept.length - 1) }))
  return { content: kept, figures: [...moved, ...added] }
}

/** 转移插图的目标位置（缺省 list = 题图 / 知识点插图 / 综合题背景配图；缺省 index = 追加到末尾） */
export interface MoveFigureTarget {
  blockId: string
  subQuestionId?: string
  list?: FigureListName
  index?: number
}

export interface MoveFigureResult {
  blocks: Block[]
  /** 转移后的新引用；源或目标无效时为 null */
  movedRef: FigureRef | null
}

/** 目标题目中可接收图片的选项摘要 */
export interface FigureTargetOption {
  optionIndex: number
  label: string
  hasImage: boolean
}

/** 可接收插图的内容块摘要，供“转移插图”对话框展示 */
export interface FigureTargetBlock {
  blockId: string
  subQuestionId?: string
  kind: 'question' | 'knowledge' | 'composite'
  label: string
  parentTitle?: string
  lists: Array<{ list: FigureListName | undefined; label: string }>
  options: FigureTargetOption[]
}

/** 广义图片转移的源位置：插图列表（题图/知识点/背景/答案/解析）或选择题选项中的行内图片 */
export type TransferImageSource =
  | { kind: 'figure'; ref: FigureRef }
  | { kind: 'option'; ref: OptionImageRef }

/** 广义图片转移的目标位置：插图列表或选择题的某个选项 */
export type TransferImageTarget =
  | ({ kind: 'figure' } & MoveFigureTarget)
  | { kind: 'option'; blockId: string; subQuestionId?: string; optionIndex: number }

export interface MoveImageResult {
  blocks: Block[]
  /** 转移后的新引用；源或目标无效时为 null */
  moved: TransferImageSource | null
}

export function findBlockRecursive(blocks: readonly Block[], id: string): Block | undefined {
  for (const b of blocks) {
    if (b.id === id) return b
    if (b.type === 'composite') {
      for (const item of b.items) {
        if (item.id === id) return item
      }
    }
  }
  return undefined
}

function mapBlockRecursive(blocks: readonly Block[], id: string, fn: (b: Block) => Block): Block[] {
  return blocks.map((b) => {
    if (b.id === id) return fn(b)
    if (b.type === 'composite' && b.items.some((item) => item.id === id)) {
      return { ...b, items: b.items.map((item) => (item.id === id ? (fn(item) as typeof item) : item)) }
    }
    return b
  })
}

function supportsTargetList(block: Block, list: FigureListName | undefined, subQuestionId?: string): boolean {
  if (subQuestionId !== undefined) {
    return block.type === 'question' && list === undefined && block.question.subQuestions.some((sq) => sq.id === subQuestionId)
  }
  if (block.type === 'question' || block.type === 'composite') return true
  if (block.type === 'knowledge') return list === undefined
  return false
}

/**
 * 规范化转移后的插图属性：
 * - 非题干插图（知识点、综合题背景、答案/解析）只支持 below / center / right / free
 * - 题干的 below-item（锚定原题小问）移出后降级为 below
 * - 清除已失效的 anchorParagraph / anchorItem / offsetYEmu
 */
export function normalizeFigureForTarget(
  fig: QuestionFigure,
  targetBlock: Block,
  targetList?: FigureListName
): QuestionFigure {
  const isQuestionStem = targetBlock.type === 'question' && targetList === undefined
  let placement: FigurePlacement = fig.placement
  if (!isQuestionStem) {
    if (placement === 'right-items') placement = 'right'
    else if (placement === 'below-item' || placement === 'below-all') placement = 'below'
  } else if (placement === 'below-item') {
    placement = 'below'
  }

  const base: QuestionFigure = {
    assetId: fig.assetId,
    widthEmu: fig.widthEmu,
    heightEmu: fig.heightEmu,
    placement
  }
  if (placement === 'free') {
    return { ...base, offsetXEmu: fig.offsetXEmu ?? 0, offsetYEmu: 0 }
  }
  return base
}

/**
 * 把一张插图从源位置转移到目标内容块 / 目标插图组。
 * 支持跨块转移、同块跨组（如题图 ↔ 答案插图 ↔ 解析插图）以及组内调整顺序。
 */
export function moveFigure(blocks: readonly Block[], from: FigureRef, to: MoveFigureTarget): MoveFigureResult {
  const sourceBlock = findBlockRecursive(blocks, from.blockId)
  const targetBlock = findBlockRecursive(blocks, to.blockId)
  if (sourceBlock === undefined || targetBlock === undefined) {
    return { blocks: [...blocks], movedRef: null }
  }
  if (!supportsTargetList(sourceBlock, from.list, from.subQuestionId) || !supportsTargetList(targetBlock, to.list, to.subQuestionId)) {
    return { blocks: [...blocks], movedRef: null }
  }

  const sourceFigs = figuresOf(sourceBlock, from.list, from.subQuestionId)
  const fig = sourceFigs[from.figureIndex]
  if (fig === undefined) {
    return { blocks: [...blocks], movedRef: null }
  }

  let insertAt = 0
  let nextBlocks: Block[]

  if (from.blockId === to.blockId && from.subQuestionId === to.subQuestionId && from.list === to.list) {
    const remaining = sourceFigs.filter((_, i) => i !== from.figureIndex)
    const rawIdx = to.index ?? remaining.length
    insertAt = Math.max(0, Math.min(rawIdx, remaining.length))
    const reordered = [...remaining.slice(0, insertAt), fig, ...remaining.slice(insertAt)]
    nextBlocks = mapBlockRecursive(blocks, to.blockId, (b) => withFigures(b, to.list, () => reordered, to.subQuestionId))
  } else {
    const normalized = normalizeFigureForTarget(fig, targetBlock, to.list)
    if (from.blockId === to.blockId) {
      const targetLen = figuresOf(targetBlock, to.list, to.subQuestionId).length
      const rawIdx = to.index ?? targetLen
      insertAt = Math.max(0, Math.min(rawIdx, targetLen))
      nextBlocks = mapBlockRecursive(blocks, to.blockId, (b) => {
        const withoutSource = withFigures(b, from.list, (figs) => figs.filter((_, i) => i !== from.figureIndex), from.subQuestionId)
        return withFigures(withoutSource, to.list, (figs) => [...figs.slice(0, insertAt), normalized, ...figs.slice(insertAt)], to.subQuestionId)
      })
    } else {
      const targetLen = figuresOf(targetBlock, to.list, to.subQuestionId).length
      const rawIdx = to.index ?? targetLen
      insertAt = Math.max(0, Math.min(rawIdx, targetLen))
      const afterRemove = mapBlockRecursive(blocks, from.blockId, (b) =>
        withFigures(b, from.list, (figs) => figs.filter((_, i) => i !== from.figureIndex), from.subQuestionId)
      )
      nextBlocks = mapBlockRecursive(afterRemove, to.blockId, (b) =>
        withFigures(b, to.list, (figs) => [...figs.slice(0, insertAt), normalized, ...figs.slice(insertAt)], to.subQuestionId)
      )
    }
  }

  const movedRef: FigureRef = {
    blockId: to.blockId,
    figureIndex: insertAt,
    ...(to.subQuestionId !== undefined ? { subQuestionId: to.subQuestionId } : {}),
    ...(to.list !== undefined ? { list: to.list } : {})
  }
  return { blocks: nextBlocks, movedRef }
}

function summarize(text: string, max = 22): string {
  const s = text.replace(/\s+/g, ' ').trim()
  if (s === '') return ''
  return s.length <= max ? s : `${s.slice(0, max - 1)}…`
}

function formatNumber(n: string | undefined): string | undefined {
  if (n === undefined) return undefined
  const clean = n.replace(/[．.、\s]+$/, '').trim()
  return clean === '' ? undefined : clean
}

const QUESTION_LISTS: Array<{ list: FigureListName | undefined; label: string }> = [
  { list: undefined, label: '题图' },
  { list: 'answer', label: '答案插图' },
  { list: 'analysis', label: '解析插图' }
]

const COMPOSITE_LISTS: Array<{ list: FigureListName | undefined; label: string }> = [
  { list: undefined, label: '背景配图' },
  { list: 'answer', label: '答案插图' },
  { list: 'analysis', label: '解析插图' }
]

const SUB_QUESTION_LISTS: Array<{ list: FigureListName | undefined; label: string }> = [
  { list: undefined, label: '小问插图' }
]

const KNOWLEDGE_LISTS: Array<{ list: FigureListName | undefined; label: string }> = [{ list: undefined, label: '插图' }]

function targetOptionsOf(q: { options?: readonly ChoiceOption[] }): FigureTargetOption[] {
  return (q.options ?? []).map((opt, optionIndex) => ({
    optionIndex,
    label: opt.label.trim() !== '' ? opt.label.trim() : String.fromCharCode(65 + optionIndex),
    hasImage: opt.content.inlines.some((x) => x.type === 'image')
  }))
}

function appendInlineImage(inlines: readonly Inline[], img: ImageInline): { inlines: Inline[]; index: number } {
  const onlyBlankText = inlines.every((x) => x.type === 'text' && x.text.trim() === '')
  if (onlyBlankText) return { inlines: [img], index: 0 }
  return { inlines: [...inlines, img], index: inlines.length }
}

function optionsOfQuestion(block: QuestionBlock, subQuestionId?: string): ChoiceOption[] | undefined {
  if (subQuestionId === undefined) return block.question.options
  return block.question.subQuestions.find((sq) => sq.id === subQuestionId)?.options
}

function mapOptionsOfQuestion(block: QuestionBlock, subQuestionId: string | undefined, fn: (opts: ChoiceOption[]) => ChoiceOption[]): QuestionBlock {
  if (subQuestionId === undefined) {
    return { ...block, question: { ...block.question, options: fn(block.question.options) } }
  }
  return {
    ...block,
    question: {
      ...block.question,
      subQuestions: block.question.subQuestions.map((sq) =>
        sq.id === subQuestionId ? { ...sq, options: fn(sq.options ?? []) } : sq
      )
    }
  }
}

function removeOptionInline(block: QuestionBlock, optionIndex: number, inlineIndex: number, subQuestionId?: string): QuestionBlock {
  return mapOptionsOfQuestion(block, subQuestionId, (opts) =>
    opts.map((opt, idx) =>
      idx === optionIndex
        ? { ...opt, content: { ...opt.content, inlines: opt.content.inlines.filter((_, j) => j !== inlineIndex) } }
        : opt
    )
  )
}

function insertOptionImage(
  block: QuestionBlock,
  optionIndex: number,
  img: ImageInline,
  subQuestionId?: string
): { block: QuestionBlock; inlineIndex: number } {
  let inlineIndex = 0
  const next = mapOptionsOfQuestion(block, subQuestionId, (opts) =>
    opts.map((opt, idx) => {
      if (idx !== optionIndex) return opt
      const res = appendInlineImage(opt.content.inlines, img)
      inlineIndex = res.index
      return { ...opt, content: { ...opt.content, inlines: res.inlines } }
    })
  )
  return { block: next, inlineIndex }
}

/**
 * 统一转移图片：支持
 * - 插图列表 ↔ 插图列表（题图 / 知识点 / 综合题背景 / 小问插图 / 答案 / 解析）
 * - 插图列表 → 选择题选项（如把误放成题图的图移到选项 A/B/C/D，原选项已有图时保留并追加）
 * - 选择题选项图片 → 插图列表 或 其他选项
 */
export function moveImage(blocks: readonly Block[], from: TransferImageSource, to: TransferImageTarget): MoveImageResult {
  if (from.kind === 'figure' && to.kind === 'figure') {
    const res = moveFigure(blocks, from.ref, to)
    return { blocks: res.blocks, moved: res.movedRef !== null ? { kind: 'figure', ref: res.movedRef } : null }
  }

  const fromBlockId = from.ref.blockId
  const sourceBlock = findBlockRecursive(blocks, fromBlockId)
  const targetBlock = findBlockRecursive(blocks, to.blockId)
  if (sourceBlock === undefined || targetBlock === undefined) {
    return { blocks: [...blocks], moved: null }
  }

  // 验证并取出源图片
  let image: { assetId: string; widthEmu: number; heightEmu: number } | undefined
  if (from.kind === 'figure') {
    if (!supportsTargetList(sourceBlock, from.ref.list, from.ref.subQuestionId)) return { blocks: [...blocks], moved: null }
    const fig = figuresOf(sourceBlock, from.ref.list, from.ref.subQuestionId)[from.ref.figureIndex]
    if (fig === undefined) return { blocks: [...blocks], moved: null }
    image = fig
  } else {
    if (sourceBlock.type !== 'question') return { blocks: [...blocks], moved: null }
    const opt = optionsOfQuestion(sourceBlock, from.ref.subQuestionId)?.[from.ref.option]
    const inline = opt?.content.inlines[from.ref.inline]
    if (inline?.type !== 'image') return { blocks: [...blocks], moved: null }
    image = inline
  }

  if (to.kind === 'option') {
    if (targetBlock.type !== 'question' || optionsOfQuestion(targetBlock, to.subQuestionId)?.[to.optionIndex] === undefined) {
      return { blocks: [...blocks], moved: null }
    }
    if (
      from.kind === 'option' &&
      from.ref.blockId === to.blockId &&
      from.ref.subQuestionId === to.subQuestionId &&
      from.ref.option === to.optionIndex
    ) {
      return { blocks: [...blocks], moved: null }
    }
    const inlineImg = fitWidth({ type: 'image', assetId: image.assetId, widthEmu: image.widthEmu, heightEmu: image.heightEmu }, image.widthEmu)
    let insertedInline = 0

    const removeSource = (b: Block): Block =>
      from.kind === 'figure'
        ? withFigures(b, from.ref.list, (figs) => figs.filter((_, i) => i !== from.ref.figureIndex), from.ref.subQuestionId)
        : removeOptionInline(b as QuestionBlock, from.ref.option, from.ref.inline, from.ref.subQuestionId)

    let nextBlocks: Block[]
    if (fromBlockId === to.blockId) {
      nextBlocks = mapBlockRecursive(blocks, to.blockId, (b) => {
        const cleaned = removeSource(b) as QuestionBlock
        const res = insertOptionImage(cleaned, to.optionIndex, inlineImg, to.subQuestionId)
        insertedInline = res.inlineIndex
        return res.block
      })
    } else {
      const afterRemove = mapBlockRecursive(blocks, fromBlockId, removeSource)
      nextBlocks = mapBlockRecursive(afterRemove, to.blockId, (b) => {
        const res = insertOptionImage(b as QuestionBlock, to.optionIndex, inlineImg, to.subQuestionId)
        insertedInline = res.inlineIndex
        return res.block
      })
    }
    return {
      blocks: nextBlocks,
      moved: {
        kind: 'option',
        ref: {
          blockId: to.blockId,
          ...(to.subQuestionId !== undefined ? { subQuestionId: to.subQuestionId } : {}),
          option: to.optionIndex,
          inline: insertedInline
        }
      }
    }
  }

  // from.kind === 'option' && to.kind === 'figure'
  if (from.kind !== 'option' || !supportsTargetList(targetBlock, to.list, to.subQuestionId)) {
    return { blocks: [...blocks], moved: null }
  }
  const normalized = normalizeFigureForTarget(
    { assetId: image.assetId, widthEmu: image.widthEmu, heightEmu: image.heightEmu, placement: 'below' },
    targetBlock,
    to.list
  )
  const targetLen = figuresOf(targetBlock, to.list, to.subQuestionId).length
  const insertAt = Math.max(0, Math.min(to.index ?? targetLen, targetLen))

  let nextBlocks: Block[]
  if (fromBlockId === to.blockId) {
    nextBlocks = mapBlockRecursive(blocks, to.blockId, (b) => {
      const cleaned = removeOptionInline(b as QuestionBlock, from.ref.option, from.ref.inline, from.ref.subQuestionId)
      return withFigures(cleaned, to.list, (figs) => [...figs.slice(0, insertAt), normalized, ...figs.slice(insertAt)], to.subQuestionId)
    })
  } else {
    const afterRemove = mapBlockRecursive(blocks, fromBlockId, (b) =>
      removeOptionInline(b as QuestionBlock, from.ref.option, from.ref.inline, from.ref.subQuestionId)
    )
    nextBlocks = mapBlockRecursive(afterRemove, to.blockId, (b) =>
      withFigures(b, to.list, (figs) => [...figs.slice(0, insertAt), normalized, ...figs.slice(insertAt)], to.subQuestionId)
    )
  }
  const movedRef: FigureRef = {
    blockId: to.blockId,
    figureIndex: insertAt,
    ...(to.subQuestionId !== undefined ? { subQuestionId: to.subQuestionId } : {}),
    ...(to.list !== undefined ? { list: to.list } : {})
  }
  return { blocks: nextBlocks, moved: { kind: 'figure', ref: movedRef } }
}

/** 按文档顺序列出所有可接收插图的内容块（含综合题小题与大题附属小问） */
export function listFigureTargets(blocks: readonly Block[], questionNumbers?: ReadonlyMap<string, string>): FigureTargetBlock[] {
  const targets: FigureTargetBlock[] = []
  const pushQuestionTargets = (b: QuestionBlock, parentTitle?: string): void => {
    const n = formatNumber(questionNumbers?.get(b.id))
    const stem = summarize(plainText(b.question.stem))
    const head = n !== undefined ? `第 ${n} 题` : parentTitle !== undefined ? '小题' : '题目'
    const baseLabel = stem !== '' ? `${head} · ${stem}` : head
    const fullLabel = parentTitle !== undefined ? `${parentTitle} / ${baseLabel}` : baseLabel
    targets.push({
      blockId: b.id,
      kind: 'question',
      label: fullLabel,
      ...(parentTitle !== undefined ? { parentTitle } : {}),
      lists: QUESTION_LISTS,
      options: targetOptionsOf(b.question)
    })
    b.question.subQuestions.forEach((sq, idx) => {
      const subText = summarize(plainText(sq.content))
      targets.push({
        blockId: b.id,
        subQuestionId: sq.id,
        kind: 'question',
        label: `${head} / (${subQuestionNumber(b.question, idx)})${subText !== '' ? ` · ${subText}` : ''}`,
        parentTitle: fullLabel,
        lists: SUB_QUESTION_LISTS,
        options: targetOptionsOf(sq)
      })
    })
  }
  for (const b of blocks) {
    if (b.type === 'question') {
      pushQuestionTargets(b)
    } else if (b.type === 'knowledge') {
      const title = summarize(b.title) || summarize(plainText(b.content)) || '未命名知识点'
      targets.push({
        blockId: b.id,
        kind: 'knowledge',
        label: `知识点 · ${title}`,
        lists: KNOWLEDGE_LISTS,
        options: []
      })
    } else if (b.type === 'composite') {
      const compTitle = summarize(b.title) || summarize(plainText(b.background)) || '未命名综合题'
      targets.push({
        blockId: b.id,
        kind: 'composite',
        label: `综合题 · ${compTitle}`,
        lists: COMPOSITE_LISTS,
        options: []
      })
      for (const item of b.items) pushQuestionTargets(item, compTitle)
    }
  }
  return targets
}
