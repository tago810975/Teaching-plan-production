import type { DocParagraph } from '../../document/ir'
import { STYLE_SPECS, TEACHER_SHADING, TEMPLATE_OPTION_TAB_STOPS, type StyleKey } from '../../document/styles'
import { WORD_FONT_NAMES } from '../../document/fonts'
import type { FontFamily } from '../../model/types'
import { escapeXml } from '../../xml/dom'
import type { ExportContext } from './context'
import { newRestartNum, numPrFor } from './numbering'
import { renderTable } from './tables'
import { tocEntryRuns, wordTocLeaderAttr } from './toc'
import { renderRun, textRun } from './runs'
import { drawing } from './images'

export function renderParagraph(ctx: ExportContext, p: DocParagraph): string {
  // 需要位于前面浮动插图最下方时，先写一段仅含清除环绕换行符的极小正文段，再输出当前段落（保证灰底与满栏宽从图底以下开始）
  if (p.clearFloats === true) {
    const { clearFloats: _cf, ...rest } = p
    const bodyStyleId = ctx.styleIds.get(STYLE_SPECS.body.wordStyleName)
    const pStyle = bodyStyleId !== undefined ? `<w:pStyle w:val="${bodyStyleId}"/>` : ''
    const keepNext = p.keepNext === true || p.shaded === true ? '<w:keepNext/>' : ''
    const clearPara = `<w:p><w:pPr>${pStyle}${keepNext}<w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr><w:r><w:br w:type="textWrapping" w:clear="all"/></w:r></w:p>`
    return clearPara + renderParagraph(ctx, rest)
  }
  // 右侧环绕的表格：Word 的浮动表格写在锚定段落之前（垂直位置相对其后的段落）
  if ((p.floatingTables ?? []).length > 0) {
    const { floatingTables, ...rest } = p
    return floatingTables!.map((ft) => renderTable(ctx, ft.table, 0, true)).join('') + renderParagraph(ctx, { ...rest, keepLines: false })
  }
  // 表格不能放在段落里：先写其余内容（如题号）组成的段落，再写表格
  if (p.runs.some((r) => r.kind === 'table')) {
    const rest = p.runs.filter((r) => r.kind !== 'table')
    const hasOther = rest.some((r) => !(r.kind === 'text' && r.text.trim() === ''))
    let out = hasOther || p.label !== undefined ? renderParagraph(ctx, { ...p, runs: rest }) : ''
    // 纯表格没有可承载段前分页的正文。用极小的空段落与表格同页，避免换页设置在导出时丢失。
    if (!out && p.pageBreakBefore && !p.restartPageNumber) {
      out = renderParagraph(ctx, { ...p, runs: [], keepNext: true, spacerTwip: 1 })
    }
    const indentLeft = p.indentLeftTwip ?? STYLE_SPECS[p.style].indentLeftTwip
    // 居中的表格段落：表格居中（与预览一致）；否则与段落左缩进对齐
    for (const r of p.runs) if (r.kind === 'table') out += renderTable(ctx, r.table, p.align === 'center' ? 0 : indentLeft)
    return out
  }
  const spec = STYLE_SPECS[p.style]
  if (p.restartNumbering === true && ctx.numbering !== null) {
    ctx.currentNumId = newRestartNum(ctx)
  }

  let pPr = `<w:pStyle w:val="${ctx.styleIds.get(spec.wordStyleName)!}"/>`
  if (p.keepNext === true) pPr += '<w:keepNext/>'
  // 含浮动图片的段落不写“段中不分页”：WPS 遇到这种段落会把图片排在段落上方、文字不环绕
  // （用户用 WPS 对照测试确认：只有“与下段同页”或都不设时正常）。“与下段同页”保留，整题仍连在一起
  if (p.keepLines === true && (p.floatingImages ?? []).length === 0) pPr += '<w:keepLines/>'
  // 目录独立成节之后的正文首段，已由前一段末尾的分节符换到下一页，不再重复写段前分页以免多出空白页
  if (p.pageBreakBefore === true && p.restartPageNumber !== true) pPr += '<w:pageBreakBefore/>'
  // 不编号的题干：numId 0 取消“题目”样式自带的编号
  const numPr = p.unnumbered === true || p.manualLabel === true ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="0"/></w:numPr>' : numPrFor(ctx, p.style)
  if (numPr !== '') pPr += numPr
  if (p.shaded === true) pPr += `<w:shd w:val="clear" w:color="auto" w:fill="${TEACHER_SHADING}"/>`
  if (p.tocEntry !== undefined) {
    const leaderAttr = wordTocLeaderAttr(p.tocEntry.leader)
    pPr += `<w:tabs><w:tab w:val="right"${leaderAttr} w:pos="${ctx.contentWidthTwip}"/></w:tabs>`
  } else if (p.tabStopsTwip !== undefined) {
    pPr += tabsXml(p.style, p.tabStopsTwip)
  }
  if (p.spacerTwip !== undefined) {
    pPr += `<w:spacing w:before="0" w:after="0" w:line="${p.spacerTwip}" w:lineRule="exact"/>`
  } else if (p.lineAuto !== undefined || p.spaceBeforeTwip !== undefined || p.spaceAfterTwip !== undefined) {
    // 版式设置行距或图片段上下间距：只输出实际设置的项，其余仍随样式
    const attrs: string[] = []
    if (p.spaceBeforeTwip !== undefined) attrs.push(`w:before="${p.spaceBeforeTwip}"`)
    if (p.spaceAfterTwip !== undefined) attrs.push(`w:after="${p.spaceAfterTwip}"`)
    if (p.lineAuto !== undefined) attrs.push(`w:line="${p.lineAuto}" w:lineRule="auto"`)
    pPr += `<w:spacing ${attrs.join(' ')}/>`
  }
  if (p.manualLabel === true && p.indentLeftTwip === undefined) {
    // 取消了自动编号：悬挂缩进照样式（题号与题干之间的制表符落在左缩进处）
    pPr += `<w:ind w:left="${spec.indentLeftTwip ?? 0}" w:hanging="${spec.hangingTwip ?? 0}"/>`
  } else if (spec.directIndentTwip !== undefined || p.firstLineIndentTwip !== undefined || p.indentLeftTwip !== undefined) {
    const leftTwip = p.indentLeftTwip ?? spec.directIndentTwip
    const left = leftTwip !== undefined ? ` w:left="${leftTwip}"` : ''
    pPr += `<w:ind${left} w:firstLine="${p.firstLineIndentTwip ?? 0}"/>`
  }
  if (p.align !== undefined) pPr += `<w:jc w:val="${p.align}"/>`

  const paraRPr = buildParaRPr(p.font, p.fontSizeHalfPt, p.bold)
  if (paraRPr !== '') pPr += paraRPr
  if (p.tocSectionEnd === true) {
    ctx.hasTocSectionBreak = true
    pPr += `<w:sectPr><w:headerReference r:id="rIdTpTocH" w:type="default"/><w:footerReference r:id="rIdTpTocF" w:type="default"/>${ctx.sectGeometryXml}</w:sectPr>`
  }

  let runs = ''
  if (p.tocEntry !== undefined) {
    ctx.hasToc = true
    runs = tocEntryRuns(ctx, p)
  } else {
    for (const f of p.floatingImages ?? []) runs += drawing(ctx, f, 'anchor', f)
    if (p.label !== undefined && p.manualLabel === true) runs += textRun(p.label, undefined) + '<w:r><w:tab/></w:r>'
    else if (p.label !== undefined && spec.autoNumbered !== true) runs += textRun(p.label, undefined)
    if (p.leadingIcon !== undefined) {
      runs += drawing(ctx, p.leadingIcon, 'inline') + '<w:r><w:rPr><w:u w:val="none"/></w:rPr><w:t xml:space="preserve"> </w:t></w:r>'
    }
    for (const run of p.runs) runs += renderRun(ctx, run, p.font, p.fontSizeHalfPt, p.bold)
  }
  if (p.tocBookmark !== undefined) {
    const bmId = ++ctx.bookmarkCounter
    const bmName = escapeXml(p.tocBookmark)
    runs = `<w:bookmarkStart w:id="${bmId}" w:name="${bmName}"/>${runs}<w:bookmarkEnd w:id="${bmId}"/>`
  }
  return `<w:p><w:pPr>${pPr}</w:pPr>${runs}</w:p>`
}

/**
 * 段落制表位。Word 中段落的制表位叠加在样式的制表位之上，所以选项段落要先清除
 * 模板“题目 选项”样式自带、但这次没用到的制表位，否则 Tab 会先停在旧位置。
 */
function tabsXml(style: StyleKey, stops: readonly number[]): string {
  const entries = stops.map((pos) => ({ pos, val: 'left' }))
  if (style === 'option') {
    for (const pos of TEMPLATE_OPTION_TAB_STOPS) if (!stops.includes(pos)) entries.push({ pos, val: 'clear' })
  }
  entries.sort((a, b) => a.pos - b.pos)
  return `<w:tabs>${entries.map((e) => `<w:tab w:val="${e.val}" w:pos="${e.pos}"/>`).join('')}</w:tabs>`
}

function buildParaRPr(font: FontFamily | undefined, sizeHalfPt: number | undefined, bold: boolean | undefined): string {
  if (font === undefined && sizeHalfPt === undefined && bold !== true) return ''
  let inner = ''
  if (font !== undefined) {
    inner += `<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="${WORD_FONT_NAMES[font]}" w:cs="Times New Roman"/>`
  }
  if (bold === true) inner += '<w:b/><w:bCs/>'
  if (sizeHalfPt !== undefined) inner += `<w:sz w:val="${sizeHalfPt}"/><w:szCs w:val="${sizeHalfPt}"/>`
  return `<w:rPr>${inner}</w:rPr>`
}
