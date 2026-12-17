import type { DocCellParagraph, DocTable } from '../../document/ir'
import { layoutTable } from '../../model/table'
import { A4_PAGE, contentWidthTwip } from '../../document/units'
import { FLOAT_GAP_EMU, ROOMY_CELL_TWIP, RULE_LINE_COLOR, RULE_LINE_TWIP, STYLE_SPECS } from '../../document/styles'
import type { ExportContext } from './context'
import { renderRun } from './runs'

/**
 * 表格：细实线边框、固定列宽、居中；合并单元格写成 gridSpan / vMerge（被上方单元格覆盖的位置写续行单元格）。
 * 单元格中的段落用正文样式，但不缩进、段前段后为 0。
 */
export function renderTable(ctx: ExportContext, t: DocTable, indentLeft = 0, floating = false): string {
  const grid = layoutTable(t.rows)
  const maxWidth = contentWidthTwip(A4_PAGE) - indentLeft
  const widths = t.colWidthsTwip.length === grid.cols ? t.colWidthsTwip : Array.from({ length: grid.cols }, () => Math.floor(maxWidth / Math.max(1, grid.cols)))
  const total = widths.reduce((a, b) => a + b, 0)
  const span = (c: number, n: number): number => widths.slice(c, c + n).reduce((a, b) => a + b, 0)
  const colored = t.borderColor !== undefined
  const keepWhole = t.allowSplit !== true && !floating
  const border = (name: string): string => `<w:${name} w:val="single" w:sz="${colored ? 6 : 4}" w:space="0" w:color="${t.borderColor ?? 'auto'}"/>`
  const bodyStyle = ctx.styleIds.get(STYLE_SPECS.body.wordStyleName)
  // 书写横线：固定行高的空段落，下方虚线（相邻的几行边框相同，Word 会合成一组，所以同时写 between）
  const ruleBorder = (name: string): string => `<w:${name} w:val="dotted" w:sz="6" w:space="1" w:color="${RULE_LINE_COLOR}"/>`
  const cellSpacing = t.lineAuto !== undefined ? `<w:spacing w:before="0" w:after="0" w:line="${t.lineAuto}" w:lineRule="auto"/>` : '<w:spacing w:before="0" w:after="0"/>'
  // 表格默认左对齐，显式写入以免继承 Word 正文样式的两端对齐。
  const cellPara = (cp: DocCellParagraph | undefined, keepNext = false): string =>
    cp?.ruleLine === true
      ? `<w:p><w:pPr>${bodyStyle !== undefined ? `<w:pStyle w:val="${bodyStyle}"/>` : ''}${keepNext ? '<w:keepNext/>' : ''}<w:pBdr>${ruleBorder('bottom')}${ruleBorder('between')}</w:pBdr><w:spacing w:before="0" w:after="0" w:line="${RULE_LINE_TWIP}" w:lineRule="exact"/><w:ind w:left="0" w:firstLine="0" w:firstLineChars="0"/></w:pPr></w:p>`
      : `<w:p><w:pPr>${bodyStyle !== undefined ? `<w:pStyle w:val="${bodyStyle}"/>` : ''}${keepNext ? '<w:keepNext/>' : ''}${cellSpacing}<w:ind w:left="0" w:firstLine="0" w:firstLineChars="0"/><w:jc w:val="${cp?.align ?? 'left'}"/></w:pPr>${(cp?.runs ?? []).map((r) => renderRun(ctx, r, cp?.font)).join('')}</w:p>`
  const alignXml = floating ? '' : indentLeft > 0 ? `<w:jc w:val="left"/><w:tblInd w:w="${indentLeft}" w:type="dxa"/>` : '<w:jc w:val="center"/>'
  // 浮动表格：贴栏右边，与其后段落的顶端对齐，左侧与文字留 9 磅（与右侧图相同）
  const floatXml = floating
    ? `<w:tblpPr w:leftFromText="${Math.round(FLOAT_GAP_EMU / 635)}" w:rightFromText="0" w:topFromText="0" w:bottomFromText="60" w:vertAnchor="text" w:horzAnchor="margin" w:tblpXSpec="right" w:tblpY="1"/><w:tblOverlap w:val="never"/>`
    : ''
  let xml =
    `<w:tbl><w:tblPr>${floatXml}<w:tblW w:w="${total}" w:type="dxa"/>${alignXml}` +
    `<w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('')}</w:tblBorders>` +
    `<w:tblLayout w:type="fixed"/>` +
    // 彩色边框的表格（题型整理对照表）单元格留白大一些，与样张一致；预览的 .doc-table--roomy 与此相同
    (colored
      ? `<w:tblCellMar><w:top w:w="${ROOMY_CELL_TWIP.top}" w:type="dxa"/><w:left w:w="${ROOMY_CELL_TWIP.side}" w:type="dxa"/><w:bottom w:w="${ROOMY_CELL_TWIP.top}" w:type="dxa"/><w:right w:w="${ROOMY_CELL_TWIP.side}" w:type="dxa"/></w:tblCellMar></w:tblPr>`
      : `<w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr>`) +
    `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`
  for (let r = 0; r < grid.rows; r++) {
    // 行不跨页（防止单行被从中间截断），表头行在续页重复；整表同页时除末行外附加 keepNext，确保整表不拆页
    const cantSplit = colored || keepWhole || t.allowSplit === true
    const tblHeader = r === 0 && t.headerRow === true
    const height = t.rows[r]!.minHeightTwip
    const trHeight = height === undefined ? '' : `<w:trHeight w:val="${height}" w:hRule="atLeast"/>`
    const trPr = (cantSplit ? '<w:cantSplit/>' : '') + trHeight + (tblHeader ? '<w:tblHeader/>' : '')
    xml += trPr !== '' ? `<w:tr><w:trPr>${trPr}</w:trPr>` : '<w:tr>'
    const rowKeepNext = keepWhole && r < grid.rows - 1
    for (let c = 0; c < grid.cols; ) {
      const owner = grid.owner[r]![c]
      if (owner === undefined) {
        // 行中缺的格子补空单元格
        xml += `<w:tc><w:tcPr><w:tcW w:w="${widths[c]}" w:type="dxa"/></w:tcPr>${cellPara(undefined, rowKeepNext)}</w:tc>`
        c += 1
        continue
      }
      const gridSpan = owner.colSpan > 1 ? `<w:gridSpan w:val="${owner.colSpan}"/>` : ''
      const w = `<w:tcW w:w="${span(c, owner.colSpan)}" w:type="dxa"/>`
      if (owner.row !== r) {
        // 被上方单元格覆盖：续行单元格
        xml += `<w:tc><w:tcPr>${w}${gridSpan}<w:vMerge/></w:tcPr>${cellPara(undefined, rowKeepNext)}</w:tc>`
      } else {
        const cell = owner.cell
        const vMerge = owner.rowSpan > 1 ? '<w:vMerge w:val="restart"/>' : ''
        const shd = cell.shading !== undefined ? `<w:shd w:val="clear" w:color="auto" w:fill="${cell.shading}"/>` : ''
        const paras =
          cell.paragraphs.length > 0
            ? cell.paragraphs.map((cp) => cellPara(cp, rowKeepNext)).join('')
            : cellPara(undefined, rowKeepNext)
        xml += `<w:tc><w:tcPr>${w}${gridSpan}${vMerge}${shd}<w:vAlign w:val="${t.valign ?? 'center'}"/></w:tcPr>${paras}</w:tc>`
      }
      c += owner.colSpan
    }
    xml += '</w:tr>'
  }
  return xml + '</w:tbl>'
}
