import type { TableInline, RichParagraph } from '../../model/types'
import type { DocRun, DocTable } from '../ir'
import { columnWidths, layoutTable, tableImageSize } from '../../model/table'
import { ROOMY_CELL_TWIP } from '../styles'
import { A4_PAGE, contentWidthTwip } from '../units'

// 富文本与表格可以互相嵌套，转换时始终传递原工程中的编辑位置。
export interface RefBase {
  blockId: string
  path: Array<string | number>
}

/** 行内内容 → DocRun；提供 base 时为公式记下其在工程数据中的位置 */
export function toRuns(p: RichParagraph, base?: RefBase, maxTableWidthTwip = contentWidthTwip(A4_PAGE), tableSpacing = 1): DocRun[] {
  return p.inlines.map((i, index): DocRun => {
    switch (i.type) {
      case 'text':
        return {
          kind: 'text',
          text: i.text,
          ...(i.marks !== undefined ? { marks: i.marks } : {}),
          ...(base !== undefined ? { src: { blockId: base.blockId, path: base.path, inline: index } } : {})
        }
      case 'math': {
        const { type: _type, ...rest } = i
        const ref = base === undefined ? undefined : { blockId: base.blockId, path: [...base.path, 'inlines', index] }
        return { kind: 'math', ...rest, ...(ref !== undefined ? { ref } : {}) }
      }
      case 'image': {
        // 学案挖空会合并前面的文字，保留表格图片在原文中的位置。
        const cellRef = base?.path.includes('cells') ? { blockId: base.blockId, path: [...base.path, 'inlines', index] } : undefined
        const maxWidth = maxTableWidthTwip * 635
        const size = cellRef && i.widthEmu > maxWidth ? tableImageSize(i, maxWidth) : i
        return {
          kind: 'image', assetId: i.assetId, widthEmu: size.widthEmu, heightEmu: size.heightEmu,
          ...(cellRef ? { cellRef } : {})
        }
      }
      case 'blank':
        return { kind: 'blank', widthChars: i.widthChars }
      case 'table': {
        // 表格的位置：预览中拖动边框后写回列宽或行高
        const ref = base === undefined ? undefined : { blockId: base.blockId, path: [...base.path, 'inlines', index] }
        return { kind: 'table', table: toDocTable(i, ref, maxTableWidthTwip, tableSpacing), ...(ref !== undefined ? { ref } : {}) }
      }
    }
  })
}

/** 合并后的可用宽度扣除左右内边距和两侧各半条边框，单位 twip。 */
export function cellContentWidthTwip(widths: readonly number[], cell: { col: number; colSpan: number }, roomy: boolean): number {
  const span = widths.slice(cell.col, cell.col + cell.colSpan).reduce((a, b) => a + b, 0)
  return Math.max(1, span - (roomy ? 2 * ROOMY_CELL_TWIP.side + 15 : 2 * 80 + 10))
}

/** 表格 → DocTable：列宽不超过栏宽，单元格内容转为 DocRun */
export function toDocTable(t: TableInline, base?: RefBase, maxTableWidthTwip = contentWidthTwip(A4_PAGE), defaultTableSpacing = 1): DocTable {
  const factor = t.lineSpacing ?? defaultTableSpacing
  const lineAuto = factor !== 1 ? Math.round(240 * factor) : undefined
  const widths = columnWidths(t, maxTableWidthTwip)
  const { placed } = layoutTable(t.rows)
  return {
    colWidthsTwip: widths,
    rows: t.rows.map((r, ri) => ({
      ...(r.minHeightTwip !== undefined ? { minHeightTwip: r.minHeightTwip } : {}),
      cells: r.cells.map((c, ci) => ({
        // 单元格中的文字也记下来源（可在预览中选中改格式、点击编辑公式）
        paragraphs: (c.content.length > 0 ? c.content : [{ inlines: [] }]).map((p, k) => ({
          runs: toRuns(
            p,
            base === undefined || c.content.length === 0 ? undefined : { blockId: base.blockId, path: [...base.path, 'rows', ri, 'cells', ci, 'content', k] },
            cellContentWidthTwip(widths, placed[ri]![ci]!, t.borderColor !== undefined),
            defaultTableSpacing
          ),
          ...(p.format?.align !== undefined ? { align: p.format.align } : {}),
          ...(p.format?.font !== undefined ? { font: p.format.font } : {})
        })),
        ...(c.colSpan !== undefined && c.colSpan > 1 ? { colSpan: c.colSpan } : {}),
        ...(c.rowSpan !== undefined && c.rowSpan > 1 ? { rowSpan: c.rowSpan } : {}),
        ...(c.shading !== undefined ? { shading: c.shading } : {}),
        ...(c.studentLines !== undefined && c.studentLines > 0 ? { studentLines: c.studentLines } : {})
      }))
    })),
    ...(t.borderColor !== undefined ? { borderColor: t.borderColor.toUpperCase() } : {}),
    ...(t.valign !== undefined ? { valign: t.valign } : {}),
    ...(t.headerRow === true ? { headerRow: true } : {}),
    ...(t.studentUnruled === true ? { studentUnruled: true } : {}),
    ...(lineAuto !== undefined ? { lineAuto } : {})
  }
}

/** 表格宽度（EMU），右侧环绕时据此缩小选项间距 */
export function tableWidthEmu(t: TableInline, maxTwip: number): number {
  return columnWidths(t, maxTwip).reduce((a, b) => a + b, 0) * 635
}
