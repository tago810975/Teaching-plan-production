import { resolveLayout } from '../../model/variant-layout'
import type { Variant } from '../../model/types'
import type { QuestionFigure, RichText } from '../../model/types'
import type { DocParagraph, DocRun, FigureListName, FloatingImage } from '../ir'
import type { StyleKey } from '../styles'
import { A4_PAGE, contentWidthTwip } from '../units'
import { formatProps, insertBeforeSpace, spacerAfter, CHAR_TWIP } from './paragraphs'
import { toRuns } from './runs'

export interface FigItem {
  fig: QuestionFigure
  index: number
}

/** 栏宽（EMU）：自由位置的图片据此判断靠哪一侧 */
const COLUMN_EMU = contentWidthTwip(A4_PAGE) * 635

/** 靠右的图（题干右侧、选项/小问右侧）：贴栏右边，可上下移动 */
export function rightFloating(
  fig: QuestionFigure,
  blockId: string,
  figureIndex: number,
  movable: FloatingImage['movable'],
  list?: FigureListName,
  subQuestionId?: string
): FloatingImage {
  return {
    assetId: fig.assetId,
    widthEmu: fig.widthEmu,
    heightEmu: fig.heightEmu,
    side: 'right',
    edgeEmu: 0,
    offsetYEmu: Math.max(0, fig.offsetYEmu ?? 0),
    movable,
    ref: { blockId, figureIndex, ...(list !== undefined ? { list } : {}), ...(subQuestionId !== undefined ? { subQuestionId } : {}) }
  }
}

/**
 * 自由位置的图：文字绕开图片。图片中心在栏的右半边时靠右（文字在左），否则靠左（文字在右），
 * 与 Word“四周型环绕、文字只在较宽一侧”的效果一致。
 */
export function freeFloating(
  fig: QuestionFigure,
  blockId: string,
  figureIndex: number,
  list?: FigureListName,
  subQuestionId?: string
): FloatingImage {
  const x = Math.max(0, Math.min(fig.offsetXEmu ?? 0, COLUMN_EMU - fig.widthEmu))
  const right = x + fig.widthEmu / 2 > COLUMN_EMU / 2
  return {
    assetId: fig.assetId,
    widthEmu: fig.widthEmu,
    heightEmu: fig.heightEmu,
    side: right ? 'right' : 'left',
    edgeEmu: Math.round(right ? Math.max(0, COLUMN_EMU - x - fig.widthEmu) : x),
    offsetYEmu: Math.max(0, fig.offsetYEmu ?? 0),
    movable: 'free',
    ref: { blockId, figureIndex, ...(list !== undefined ? { list } : {}), ...(subQuestionId !== undefined ? { subQuestionId } : {}) }
  }
}

export function addFloating(p: DocParagraph, f: FloatingImage): void {
  ;(p.floatingImages ??= []).push(f)
}

/** 每段只放一张“贴右边”的图，多出的退回下方 */
export function hasRightAligned(p: DocParagraph): boolean {
  return (p.floatingImages ?? []).some((f) => f.movable === 'vertical') || (p.floatingTables ?? []).length > 0
}

/** 非环绕图片段的默认段前/段后间距（twip，与题目段后、选项段前段后一致 = 6pt） */
const FIGURE_SPACE_TWIP = 120
/** 同段并排图片之间的空白宽度（\u3000 约一个五号汉字宽） */
const FIGURE_GAP_EMU = CHAR_TWIP * 635

/**
 * 同一位置的一张或多张非环绕图：能并排放在一行（总宽不超过栏宽）的图放在同一段；
 * 放不下时自动拆成多段，并赋予统一的段前/段后间距，使图与文字、上下图之间不会紧贴。
 */
export function imageParagraphs(
  key: string,
  items: FigItem[],
  blockId: string,
  list?: FigureListName,
  align?: 'center',
  subQuestionId?: string
): Array<Omit<DocParagraph, 'sourceBlockId'> & { sourceBlockId: string }> {
  const rows: FigItem[][] = []
  let row: FigItem[] = []
  let width = 0
  for (const item of items) {
    const w = item.fig.widthEmu
    const nextWidth = row.length === 0 ? w : width + FIGURE_GAP_EMU + w
    if (row.length > 0 && nextWidth > COLUMN_EMU) {
      rows.push(row)
      row = [item]
      width = w
    } else {
      row.push(item)
      width = nextWidth
    }
  }
  if (row.length > 0) rows.push(row)

  return rows.map((r, rowIndex) => {
    const runs: DocRun[] = []
    r.forEach(({ fig, index }, j) => {
      if (j > 0) runs.push({ kind: 'text', text: '\u3000' })
      runs.push({
        kind: 'image',
        assetId: fig.assetId,
        widthEmu: fig.widthEmu,
        heightEmu: fig.heightEmu,
        ref: {
          blockId,
          figureIndex: index,
          ...(list !== undefined ? { list } : {}),
          ...(subQuestionId !== undefined ? { subQuestionId } : {})
        }
      })
    })
    return {
      key: rowIndex === 0 ? key : `${key}-r${rowIndex}`,
      sourceBlockId: subQuestionId ?? blockId,
      style: 'body',
      ...(align !== undefined ? { align } : {}),
      // 首行上下各 120 twip；后续换行图片段紧接其后，只留段后 120 twip，保证图与图间距也是 120 twip
      spaceBeforeTwip: rowIndex === 0 ? FIGURE_SPACE_TWIP : 0,
      spaceAfterTwip: FIGURE_SPACE_TWIP,
      runs
    }
  })
}

/**
 * 正文段落与锚定在其上的图（知识点正文、综合题背景共用）：
 * 右侧环绕与自由位置的图挂在锚定段落上；“第 N 段之后”的图紧跟该段（同一位置的多张并排）；段后空行。
 */
export function contentWithFigures(
  blockId: string,
  field: string,
  content: RichText,
  figures: QuestionFigure[],
  style: StyleKey,
  tableSpacing = 1,
  variant: Variant = 'teacher'
): DocParagraph[] {
  const out: DocParagraph[] = []
  const last = Math.max(0, content.length - 1)
  const key = (suffix: string): string => `${blockId}:${field}:${suffix}`
  const layouts = content.map(p => resolveLayout(p.format, variant))
  const paras: DocParagraph[] = content.map((p, i) => ({
    key: key(`c${i}`),
    anchorIndex: i,
    editTarget: { field, paragraph: i },
    sourceBlockId: blockId,
    style,
    ...formatProps(p, layouts[i]!.pageBreakBefore),
    runs: toRuns(p, { blockId, path: [field, i] }, undefined, tableSpacing)
  }))
  const after = new Map<number, FigItem[]>()
  for (const [index, fig] of figures.entries()) {
    const anchor = Math.min(fig.anchorParagraph ?? last, last)
    const host = paras[anchor]
    if (fig.placement === 'right' && host !== undefined && !hasRightAligned(host)) {
      addFloating(host, rightFloating(fig, blockId, index, 'vertical'))
    } else if (fig.placement === 'free' && host !== undefined) {
      addFloating(host, freeFloating(fig, blockId, index))
    } else {
      const list = after.get(anchor) ?? []
      list.push({ fig, index })
      after.set(anchor, list)
    }
  }
  paras.forEach((p, i) => {
    out.push(p)
    insertBeforeSpace(out, out.length - 1, layouts[i]!.spaceBeforeLines)
    const figsAfter = after.get(i)
    if (figsAfter !== undefined) out.push(...imageParagraphs(key(`fig${i}`), figsAfter, blockId))
    const spacer = spacerAfter(layouts[i]!.spaceAfterLines, key(`gap${i}`), blockId)
    if (spacer !== null) out.push(spacer)
  })
  if (paras.length === 0) {
    const figsAfter = after.get(0)
    if (figsAfter !== undefined) out.push(...imageParagraphs(key('fig0'), figsAfter, blockId))
  }
  return out
}

/**
 * 答案 / 解析中的插图：与知识点插图相同的规则——右侧环绕、自由位置挂在锚定段落上，
 * “某段之后”的图紧跟该段（同一位置的多张并排）。paras 与答案 / 解析的段落一一对应。
 * 答案 / 解析为空而有图时，图单独成段。
 */
export function placeFigures(paras: DocParagraph[], figures: QuestionFigure[], blockId: string, list: FigureListName, keyPrefix: string): DocParagraph[] {
  if (figures.length === 0) return paras
  const last = Math.max(0, paras.length - 1)
  const after = new Map<number, { left: FigItem[]; center: FigItem[] }>()
  for (const [index, fig] of figures.entries()) {
    const anchor = Math.min(fig.anchorParagraph ?? last, last)
    const host = paras[anchor]
    if (fig.placement === 'right' && host !== undefined && !hasRightAligned(host)) addFloating(host, rightFloating(fig, blockId, index, 'vertical', list))
    else if (fig.placement === 'free' && host !== undefined) addFloating(host, freeFloating(fig, blockId, index, list))
    else {
      const entry = after.get(anchor) ?? { left: [], center: [] }
      if (fig.placement === 'center') entry.center.push({ fig, index })
      else entry.left.push({ fig, index })
      after.set(anchor, entry)
    }
  }
  const pushAfter = (out: DocParagraph[], i: number): void => {
    const figs = after.get(i)
    if (figs === undefined) return
    if (figs.left.length > 0) out.push(...imageParagraphs(`${keyPrefix}${i}`, figs.left, blockId, list))
    if (figs.center.length > 0) out.push(...imageParagraphs(`${keyPrefix}c${i}`, figs.center, blockId, list, 'center'))
  }
  const out: DocParagraph[] = []
  paras.forEach((p, i) => {
    out.push(p)
    pushAfter(out, i)
  })
  if (paras.length === 0) pushAfter(out, 0)
  return out
}
