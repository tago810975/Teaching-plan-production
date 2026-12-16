import type { RichText, TableCell, TableInline, TableRow } from '../../model/types'
import { layoutTable } from '../../model/table'
import { attr, child, children, NS, type Element } from '../../xml/dom'
import type { ReadComment } from './context'

const { w: W } = NS

/**
 * 读取表格：横向合并（gridSpan）记为 colSpan；纵向合并（vMerge）的续行单元格不单独记录，
 * 而是加到上方起始单元格的 rowSpan 上。单元格内容按段落读取（公式、图片、格式都保留，表格可嵌套）。
 */
export async function readTable(
  tbl: Element,
  parseCell: (tc: Element) => Promise<{ content: RichText; comments: ReadComment[] }>
): Promise<{ table: TableInline; comments: ReadComment[] }> {
  const grid = child(tbl, W, 'tblGrid')
  const colWidthsTwip = grid !== undefined ? children(grid, W, 'gridCol').map((g) => Number(attr(g, W, 'w') ?? 0)) : []
  const rows: TableRow[] = []
  const tableComments: ReadComment[] = []
  const seenComments = new Set<string>()
  // 每一列上正在向下合并的单元格
  const merging = new Map<number, TableCell>()
  for (const tr of children(tbl, W, 'tr')) {
    const cells: TableCell[] = []
    const trPr = child(tr, W, 'trPr')
    let col = trPr !== undefined ? Number(attr(child(trPr, W, 'gridBefore'), W, 'val') ?? 0) : 0
    for (const tc of children(tr, W, 'tc')) {
      const tcPr = child(tc, W, 'tcPr')
      const span = Math.max(1, Number((tcPr !== undefined ? attr(child(tcPr, W, 'gridSpan'), W, 'val') : undefined) ?? 1))
      const vMerge = tcPr !== undefined ? child(tcPr, W, 'vMerge') : undefined
      const vMergeVal = vMerge !== undefined ? (attr(vMerge, W, 'val') ?? 'continue') : undefined
      if (vMergeVal === 'continue') {
        const top = merging.get(col)
        if (top !== undefined) {
          top.rowSpan = (top.rowSpan ?? 1) + 1
          col += span
          continue
        }
      }
      const fill = tcPr !== undefined ? attr(child(tcPr, W, 'shd'), W, 'fill') : undefined
      const readCell = await parseCell(tc)
      for (const cm of readCell.comments) {
        if (!seenComments.has(cm.id)) {
          seenComments.add(cm.id)
          tableComments.push(cm)
        }
      }
      const cell: TableCell = {
        content: readCell.content,
        ...(span > 1 ? { colSpan: span } : {}),
        ...(fill !== undefined && /^[0-9A-Fa-f]{6}$/.test(fill) && fill.toUpperCase() !== 'FFFFFF' ? { shading: fill.toUpperCase() } : {})
      }
      if (vMergeVal === 'restart') merging.set(col, cell)
      else merging.delete(col)
      cells.push(cell)
      col += span
    }
    // 与导出一致，仅读取显式最小行高，不将自动或固定行高误判为最小高度。
    const height = trPr && child(trPr, W, 'trHeight')
    const twip = Number(attr(height, W, 'val'))
    const hasHeight = attr(height, W, 'hRule') === 'atLeast' && Number.isSafeInteger(twip) && twip > 0
    rows.push({ cells, ...(hasHeight ? { minHeightTwip: twip } : {}) })
  }
  const cols = layoutTable(rows).cols
  const widthsOk = colWidthsTwip.length === cols && colWidthsTwip.every((w) => w > 0)
  return { table: { type: 'table', rows, ...(widthsOk ? { colWidthsTwip } : {}) }, comments: tableComments }
}
