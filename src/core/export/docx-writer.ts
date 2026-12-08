/**
 * Word 导出：DocIR + 模板 → .docx。
 *
 * 与预览一样只读取 DocIR，排版规则全部来自 build.ts。模板提供样式、自动编号、
 * 页眉页脚；这里负责：
 * - 生成正文段落（样式、防跨页、制表位、底纹、作答留白）；
 * - 写入文字、公式（OMML 原样写回，或由 LaTeX 转换）、图片（嵌入与右侧环绕）；
 * - 页眉：替换文字占位符与图片，未设置的元素删除；
 * - 大标题处重新开始题号（如“作业单”）。
 */
import JSZip from 'jszip'
import type { DocCellParagraph, DocIR, DocParagraph, DocRun, DocTable, FloatingImage } from '../document/ir'
import { layoutTable } from '../model/table'
import { A4_PAGE, contentWidthTwip } from '../document/units'
import { FLOAT_GAP_EMU, ROOMY_CELL_TWIP, RULE_LINE_COLOR, RULE_LINE_TWIP, STYLE_SPECS, TEACHER_SHADING, TEMPLATE_OPTION_TAB_STOPS, type StyleKey } from '../document/styles'
import { WORD_FONT_NAMES } from '../document/fonts'
import { applyHeadingStyles } from './heading-styles'
import { applyMathMarks, uprightOmml } from './math-marks'
import { applyLatinFontStyles, latinFontOmml, splitEastAsianPunct } from './latin-font'
import { latexToOmml } from '../math/mathml-to-omml'
import { fixOmmlPrescripts } from '../math/omml-prescripts'
import type { Asset, FontFamily, HeaderImage, TextMarks, TocLeader } from '../model/types'
import { extForMime } from '../project-file/format'
import { attr, child, descendants, escapeXml, NS, parseXml, serializeXml, type Element } from '../xml/dom'

const { w: W, wp: WP, a: A, r: R } = NS
const IMAGE_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image'
const PIC_NS = 'http://schemas.openxmlformats.org/drawingml/2006/picture'

/** Word 能直接显示的图片格式；其他格式（SVG、WebP）需在调用前转成 PNG */
const WORD_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/bmp', 'image/x-emf', 'image/x-wmf'])

export interface ExportInput {
  ir: DocIR
  assets: Record<string, Asset>
  title: string
  /** 模板 .docx 的内容 */
  template: Uint8Array
  /** 公式中的字母用正体（不倾斜）；默认 false（保持 Word 的数学斜体），软件中由“设置”决定 */
  mathUpright?: boolean
  /** 目录条目对应的真实页码（targetBlockId → 正文页码），用于写入 Word PAGEREF 域的初始显示值 */
  tocPageNumbers?: Readonly<Record<string, number>>
}

export class DocxExportError extends Error {
  override name = 'DocxExportError'
}

export async function writeDocx({ ir, assets, title, template, mathUpright = false, tocPageNumbers }: ExportInput): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(template)
  // 标题格式来自格式预设：写进模板的同名样式
  let stylesXml = await readText(zip, 'word/styles.xml')
  if (ir.styles !== undefined) stylesXml = applyHeadingStyles(stylesXml, ir.styles)
  // 英文、数字统一用 Times New Roman（模板样式中多为宋体、Calibri；中文字体不变）
  zip.file('word/styles.xml', applyLatinFontStyles(stylesXml))
  const ctx = new ExportContext(zip, assets, tocPageNumbers)
  ctx.mathUpright = mathUpright
  await ctx.loadTemplate()

  // ---- 正文 ----
  let body = ir.paragraphs.map((p) => ctx.paragraph(p)).join('')
  // 正文不能以表格结尾（Word 要求最后是段落）
  if (body.endsWith('</w:tbl>')) body += '<w:p/>'
  const docPath = 'word/document.xml'
  let doc = await readText(zip, docPath)
  if (!doc.includes('{{body}}')) throw new DocxExportError('模板中缺少正文占位符 {{body}}。')
  doc = doc.replace('{{body}}', body)
  if (ctx.hasTocSectionBreak) {
    doc = patchBodyFinalSectPrStart1(doc)
    await ctx.writeTocSectionParts()
  }
  zip.file(docPath, doc)

  // ---- 页眉 ----
  await ctx.writeHeaders(ir)

  // ---- 关系、编号、类型、属性 ----
  await ctx.finish(title)

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } })
}

class ExportContext {
  /** 公式中的字母用正体 */
  mathUpright = false
  hasToc = false
  hasTocSectionBreak = false
  private styleIds = new Map<string, string>()
  private docRels: string[] = []
  private relCounter = 0
  private mediaByAsset = new Map<string, string>()
  private usedExtensions = new Set<string>()
  private drawingId = 1000
  private bookmarkCounter = 1000
  private contentWidthTwip = contentWidthTwip(A4_PAGE)
  private sectGeometryXml = '<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720" w:header="851" w:footer="992" w:gutter="0"/><w:cols w:space="425" w:num="1"/><w:docGrid w:type="lines" w:linePitch="312" w:charSpace="0"/>'
  /** 题号重新开始：每段新增一个编号实例 */
  private numbering: { questionStyleId: string; numId: string; abstractId: string; questionLevel: string; subLevel: string } | null = null
  private restartNumIds: string[] = []
  private currentNumId: string | null = null

  constructor(
    private zip: JSZip,
    private assets: Record<string, Asset>,
    private tocPageNumbers?: Readonly<Record<string, number>>
  ) {}

  async loadTemplate(): Promise<void> {
    const styles = parseXml(await readText(this.zip, 'word/styles.xml')).documentElement as Element
    for (const s of descendants(styles, W, 'style')) {
      const id = attr(s, W, 'styleId')
      const name = attr(child(s, W, 'name'), W, 'val')
      if (id !== undefined && name !== undefined) this.styleIds.set(name, id)
    }
    for (const spec of Object.values(STYLE_SPECS)) {
      if (!this.styleIds.has(spec.wordStyleName)) {
        throw new DocxExportError(`模板中缺少样式“${spec.wordStyleName}”。`)
      }
    }
    this.numbering = await this.findQuestionNumbering(styles)

    const docXml = await readText(this.zip, 'word/document.xml')
    const sectMatch = /<w:sectPr\b[^>]*>([\s\S]*?)<\/w:sectPr>(?![\s\S]*<w:sectPr\b)/.exec(docXml)
    if (sectMatch !== null) {
      const inner = sectMatch[1]!
      const pgSz = /<w:pgSz\b[^>]*\/>/.exec(inner)?.[0] ?? ''
      const pgMar = /<w:pgMar\b[^>]*\/>/.exec(inner)?.[0] ?? ''
      const cols = /<w:cols\b[^>]*\/>/.exec(inner)?.[0] ?? ''
      const docGrid = /<w:docGrid\b[^>]*\/>/.exec(inner)?.[0] ?? ''
      if (pgSz !== '' && pgMar !== '') {
        this.sectGeometryXml = `${pgSz}${pgMar}${cols}${docGrid}`
        const w = Number(/w:w="(\d+)"/.exec(pgSz)?.[1] ?? A4_PAGE.widthTwip)
        const l = Number(/w:left="(\d+)"/.exec(pgMar)?.[1] ?? A4_PAGE.marginLeftTwip)
        const r = Number(/w:right="(\d+)"/.exec(pgMar)?.[1] ?? A4_PAGE.marginRightTwip)
        if (Number.isFinite(w) && Number.isFinite(l) && Number.isFinite(r) && w - l - r > 1000) {
          this.contentWidthTwip = w - l - r
        }
      }
    }
  }

  /** 找到题目与小问所用的编号定义，用于在大标题处重新开始题号 */
  private async findQuestionNumbering(styles: Element): Promise<ExportContext['numbering']> {
    const qStyleId = this.styleIds.get(STYLE_SPECS.question.wordStyleName)!
    const subStyleId = this.styleIds.get(STYLE_SPECS.subQuestion.wordStyleName)!
    const qStyle = descendants(styles, W, 'style').find((s) => attr(s, W, 'styleId') === qStyleId)
    const numId = attr(qStyle && descendants(qStyle, W, 'numId')[0], W, 'val')
    const numberingXml = await this.zip.file('word/numbering.xml')?.async('string')
    if (numId === undefined || numberingXml === undefined) return null
    const numbering = parseXml(numberingXml).documentElement as Element
    const num = descendants(numbering, W, 'num').find((n) => attr(n, W, 'numId') === numId)
    const abstractId = attr(num && child(num, W, 'abstractNumId'), W, 'val')
    const abstract = descendants(numbering, W, 'abstractNum').find((a) => attr(a, W, 'abstractNumId') === abstractId)
    if (abstractId === undefined || abstract === undefined) return null
    const levelOf = (styleId: string): string | undefined =>
      descendants(abstract, W, 'lvl').find((l) => attr(child(l, W, 'pStyle'), W, 'val') === styleId)?.getAttributeNS(W, 'ilvl') ?? undefined
    const questionLevel = levelOf(qStyleId)
    const subLevel = levelOf(subStyleId)
    if (questionLevel === undefined || subLevel === undefined) return null
    return { questionStyleId: qStyleId, numId, abstractId, questionLevel, subLevel }
  }

  // ---------------- 段落 ----------------

  paragraph(p: DocParagraph): string {
    // 右侧环绕的表格：Word 的浮动表格写在锚定段落之前（垂直位置相对其后的段落）
    if ((p.floatingTables ?? []).length > 0) {
      const { floatingTables, ...rest } = p
      return floatingTables!.map((ft) => this.table(ft.table, 0, true)).join('') + this.paragraph({ ...rest, keepLines: false })
    }
    // 表格不能放在段落里：先写其余内容（如题号）组成的段落，再写表格
    if (p.runs.some((r) => r.kind === 'table')) {
      const rest = p.runs.filter((r) => r.kind !== 'table')
      const hasOther = rest.some((r) => !(r.kind === 'text' && r.text.trim() === ''))
      let out = hasOther || p.label !== undefined ? this.paragraph({ ...p, runs: rest }) : ''
      const indentLeft = p.indentLeftTwip ?? STYLE_SPECS[p.style].indentLeftTwip
      // 居中的表格段落：表格居中（与预览一致）；否则与段落左缩进对齐
      for (const r of p.runs) if (r.kind === 'table') out += this.table(r.table, p.align === 'center' ? 0 : indentLeft)
      return out
    }
    const spec = STYLE_SPECS[p.style]
    if (p.restartNumbering === true && this.numbering !== null) {
      this.currentNumId = this.newRestartNum()
    }

    let pPr = `<w:pStyle w:val="${this.styleIds.get(spec.wordStyleName)!}"/>`
    if (p.keepNext === true) pPr += '<w:keepNext/>'
    // 含浮动图片的段落不写“段中不分页”：WPS 遇到这种段落会把图片排在段落上方、文字不环绕
    // （用户用 WPS 对照测试确认：只有“与下段同页”或都不设时正常）。“与下段同页”保留，整题仍连在一起
    if (p.keepLines === true && (p.floatingImages ?? []).length === 0) pPr += '<w:keepLines/>'
    // 目录独立成节之后的正文首段，已由前一段末尾的分节符换到下一页，不再重复写段前分页以免多出空白页
    if (p.pageBreakBefore === true && p.restartPageNumber !== true) pPr += '<w:pageBreakBefore/>'
    // 不编号的题干：numId 0 取消“题目”样式自带的编号
    const numPr = p.unnumbered === true || p.manualLabel === true ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="0"/></w:numPr>' : this.numPrFor(p.style)
    if (numPr !== '') pPr += numPr
    if (p.shaded === true) pPr += `<w:shd w:val="clear" w:color="auto" w:fill="${TEACHER_SHADING}"/>`
    if (p.tocEntry !== undefined) {
      const leaderAttr = wordTocLeaderAttr(p.tocEntry.leader)
      pPr += `<w:tabs><w:tab w:val="right"${leaderAttr} w:pos="${this.contentWidthTwip}"/></w:tabs>`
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
      this.hasTocSectionBreak = true
      pPr += `<w:sectPr><w:headerReference r:id="rIdTpTocH" w:type="default"/><w:footerReference r:id="rIdTpTocF" w:type="default"/>${this.sectGeometryXml}</w:sectPr>`
    }

    let runs = ''
    if (p.tocEntry !== undefined) {
      this.hasToc = true
      runs = this.tocEntryRuns(p)
    } else {
      for (const f of p.floatingImages ?? []) runs += this.drawing(f, 'anchor', f)
      if (p.label !== undefined && p.manualLabel === true) runs += textRun(p.label, undefined) + '<w:r><w:tab/></w:r>'
      else if (p.label !== undefined && spec.autoNumbered !== true) runs += textRun(p.label, undefined)
      if (p.leadingIcon !== undefined) {
        runs += this.drawing(p.leadingIcon, 'inline') + '<w:r><w:rPr><w:u w:val="none"/></w:rPr><w:t xml:space="preserve"> </w:t></w:r>'
      }
      for (const run of p.runs) runs += this.run(run, p.font, p.fontSizeHalfPt, p.bold)
    }
    if (p.tocBookmark !== undefined) {
      const bmId = ++this.bookmarkCounter
      const bmName = escapeXml(p.tocBookmark)
      runs = `<w:bookmarkStart w:id="${bmId}" w:name="${bmName}"/>${runs}<w:bookmarkEnd w:id="${bmId}"/>`
    }
    return `<w:p><w:pPr>${pPr}</w:pPr>${runs}</w:p>`
  }

  private newRestartNum(): string {
    const id = String(9000 + this.restartNumIds.length)
    this.restartNumIds.push(id)
    return id
  }

  /** 重新开始编号后，题目与小问段落要显式指向新的编号实例 */
  private numPrFor(style: StyleKey): string {
    if (this.currentNumId === null || this.numbering === null) return ''
    if (style === 'question') return `<w:numPr><w:ilvl w:val="${this.numbering.questionLevel}"/><w:numId w:val="${this.currentNumId}"/></w:numPr>`
    if (style === 'subQuestion') return `<w:numPr><w:ilvl w:val="${this.numbering.subLevel}"/><w:numId w:val="${this.currentNumId}"/></w:numPr>`
    return ''
  }

  /**
   * 表格：细实线边框、固定列宽、居中；合并单元格写成 gridSpan / vMerge（被上方单元格覆盖的位置写续行单元格）。
   * 单元格中的段落用正文样式，但不缩进、段前段后为 0。
   */
  private table(t: DocTable, indentLeft = 0, floating = false): string {
    const grid = layoutTable(t.rows)
    const maxWidth = contentWidthTwip(A4_PAGE) - indentLeft
    const widths = t.colWidthsTwip.length === grid.cols ? t.colWidthsTwip : Array.from({ length: grid.cols }, () => Math.floor(maxWidth / Math.max(1, grid.cols)))
    const total = widths.reduce((a, b) => a + b, 0)
    const span = (c: number, n: number): number => widths.slice(c, c + n).reduce((a, b) => a + b, 0)
    const colored = t.borderColor !== undefined
    const keepWhole = t.allowSplit !== true && !floating
    const border = (name: string): string => `<w:${name} w:val="single" w:sz="${colored ? 6 : 4}" w:space="0" w:color="${t.borderColor ?? 'auto'}"/>`
    const bodyStyle = this.styleIds.get(STYLE_SPECS.body.wordStyleName)
    // 书写横线：固定行高的空段落，下方虚线（相邻的几行边框相同，Word 会合成一组，所以同时写 between）
    const ruleBorder = (name: string): string => `<w:${name} w:val="dotted" w:sz="6" w:space="1" w:color="${RULE_LINE_COLOR}"/>`
    const cellSpacing = t.lineAuto !== undefined ? `<w:spacing w:before="0" w:after="0" w:line="${t.lineAuto}" w:lineRule="auto"/>` : '<w:spacing w:before="0" w:after="0"/>'
    const cellPara = (cp: DocCellParagraph | undefined, keepNext = false): string =>
      cp?.ruleLine === true
        ? `<w:p><w:pPr>${bodyStyle !== undefined ? `<w:pStyle w:val="${bodyStyle}"/>` : ''}${keepNext ? '<w:keepNext/>' : ''}<w:pBdr>${ruleBorder('bottom')}${ruleBorder('between')}</w:pBdr><w:spacing w:before="0" w:after="0" w:line="${RULE_LINE_TWIP}" w:lineRule="exact"/><w:ind w:left="0" w:firstLine="0" w:firstLineChars="0"/></w:pPr></w:p>`
        : `<w:p><w:pPr>${bodyStyle !== undefined ? `<w:pStyle w:val="${bodyStyle}"/>` : ''}${keepNext ? '<w:keepNext/>' : ''}${cellSpacing}<w:ind w:left="0" w:firstLine="0" w:firstLineChars="0"/>${cp?.align !== undefined ? `<w:jc w:val="${cp.align}"/>` : ''}</w:pPr>${(cp?.runs ?? []).map((r) => this.run(r, cp?.font)).join('')}</w:p>`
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
      const trPr = (cantSplit ? '<w:cantSplit/>' : '') + (tblHeader ? '<w:tblHeader/>' : '')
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

  private tocEntryRuns(p: DocParagraph): string {
    const toc = p.tocEntry!
    const bm = escapeXml(toc.bookmarkName)
    const rPr = buildTocRunRPr(p.fontSizeHalfPt)
    const labelText = p.runs.map((r) => (r.kind === 'text' ? r.text : '')).join('')
    const pageNo = this.tocPageNumbers?.[toc.targetBlockId] ?? toc.pageNumber
    const pageText = pageNo !== undefined && Number.isFinite(pageNo) ? String(pageNo) : ''
    return (
      `<w:r><w:fldChar w:fldCharType="begin"/></w:r>` +
      `<w:r><w:instrText xml:space="preserve"> HYPERLINK \\l "${bm}" </w:instrText></w:r>` +
      `<w:r><w:fldChar w:fldCharType="separate"/></w:r>` +
      `<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(labelText)}</w:t></w:r>` +
      `<w:r>${rPr}<w:tab/></w:r>` +
      `<w:r>${rPr}<w:fldChar w:fldCharType="begin"/></w:r>` +
      `<w:r>${rPr}<w:instrText xml:space="preserve"> PAGEREF ${bm} \\h </w:instrText></w:r>` +
      `<w:r>${rPr}<w:fldChar w:fldCharType="separate"/></w:r>` +
      `<w:r>${rPr}<w:t>${escapeXml(pageText)}</w:t></w:r>` +
      `<w:r>${rPr}<w:fldChar w:fldCharType="end"/></w:r>` +
      `<w:r>${rPr}<w:fldChar w:fldCharType="end"/></w:r>`
    )
  }

  private run(run: DocRun, paraFont: FontFamily | undefined, sizeHalfPt?: number, bold?: boolean): string {
    switch (run.kind) {
      case 'text': {
        // 文字自身的字体优先，其次是整段字体；都没有时随样式
        const marks: TextMarks | undefined =
          paraFont !== undefined || bold === true || sizeHalfPt !== undefined
            ? {
                ...run.marks,
                ...(paraFont !== undefined && run.marks?.font === undefined ? { font: paraFont } : {}),
                ...(bold === true && run.marks?.bold === undefined ? { bold: true } : {})
              }
            : run.marks
        return textRun(run.text, marks, sizeHalfPt)
      }
      case 'tab':
        return '<w:r><w:tab/></w:r>'
      case 'blank':
        return `<w:r><w:rPr><w:u w:val="single"/></w:rPr><w:t xml:space="preserve">${'\u3000'.repeat(Math.max(1, Math.round(run.widthChars)))}</w:t></w:r>`
      case 'table':
        // 由 paragraph() 单独写成 <w:tbl>
        return ''
      case 'image':
        return this.drawing(run, 'inline')
      case 'math': {
        let omml = run.omml
        if (omml === undefined && run.latex !== undefined) {
          try {
            omml = latexToOmml(run.latex)
          } catch {
            // LaTeX 有误时按文字写出，老师在 Word 中能看到并修改
            return textRun(run.latex, { italic: true, color: 'C00000' })
          }
        }
        if (omml === undefined) return ''
        // 空底数的上下标 + 主体 → 左上下标（从 Word 原样保留的公式也要处理）
        omml = applyMathMarks(normalizeOmml(fixOmmlPrescripts(omml)), run)
        if (this.mathUpright) omml = uprightOmml(omml)
        // 公式中的字母、数字用 Times New Roman（按 m:sty 保留正体 / 斜体，故在正体处理之后）
        omml = latinFontOmml(omml)
        return run.display === true ? `<m:oMathPara>${omml}</m:oMathPara>` : omml
      }
    }
  }

  // ---------------- 图片 ----------------

  private mediaRel(assetId: string): string {
    const existing = this.mediaByAsset.get(assetId)
    if (existing !== undefined) return existing
    const asset = this.assets[assetId]
    if (asset === undefined) throw new DocxExportError(`缺少图片资源：${assetId}`)
    if (!WORD_IMAGE_MIMES.has(asset.mime)) {
      throw new DocxExportError(`图片格式 ${asset.mime} 需要先转换为 PNG。`)
    }
    const ext = extForMime(asset.mime)
    this.usedExtensions.add(ext)
    const rid = `rIdTp${++this.relCounter}`
    const target = `media/tp-${assetId.slice(0, 16)}.${ext}`
    this.zip.file(`word/${target}`, asset.data)
    this.docRels.push(`<Relationship Id="${rid}" Type="${IMAGE_REL}" Target="${target}"/>`)
    this.mediaByAsset.set(assetId, rid)
    return rid
  }

  private drawing(
    img: { assetId: string; widthEmu: number; heightEmu: number },
    mode: 'inline' | 'anchor',
    float?: FloatingImage
  ): string {
    const rid = this.mediaRel(img.assetId)
    const id = ++this.drawingId
    const cx = Math.round(img.widthEmu)
    const cy = Math.round(img.heightEmu)
    const graphic =
      `<wp:docPr id="${id}" name="图片 ${id}"/>` +
      `<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="${A}" noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
      `<a:graphic xmlns:a="${A}"><a:graphicData uri="${PIC_NS}"><pic:pic xmlns:pic="${PIC_NS}">` +
      `<pic:nvPicPr><pic:cNvPr id="${id}" name="图片 ${id}"/><pic:cNvPicPr/></pic:nvPicPr>` +
      `<pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
      `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
      `</pic:pic></a:graphicData></a:graphic>`
    if (mode === 'inline') {
      return (
        `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">` +
        `<wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>${graphic}</wp:inline></w:drawing></w:r>`
      )
    }
    // 浮动图：四周型环绕，垂直方向相对所在段落。写法与用户在 Word / WPS 中排好的文档完全一致——
    // 水平位置用距栏左侧的数值（不用 <wp:align>）、wrapText="bothSides"、allowOverlap="1"、左右间距 FLOAT_GAP_EMU。
    // 曾写成 wrapText="left"（文字只在左侧）+ 右对齐 + allowOverlap="0"：Word 正常，但 WPS 把图排到段落上方、
    // 文字不环绕。图片贴着栏的一侧，另一侧放不下文字，bothSides 与只在一侧环绕效果相同。
    const f = float!
    const columnEmu = contentWidthTwip(A4_PAGE) * 635
    const x = Math.max(0, Math.round(f.side === 'right' ? columnEmu - f.edgeEmu - cx : f.edgeEmu))
    return (
      `<w:r><w:drawing><wp:anchor distT="0" distB="45720" distL="${FLOAT_GAP_EMU}" distR="${FLOAT_GAP_EMU}" simplePos="0" relativeHeight="${251659264 + id}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">` +
      `<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>${x}</wp:posOffset></wp:positionH>` +
      `<wp:positionV relativeFrom="paragraph"><wp:posOffset>${Math.round(f.offsetYEmu)}</wp:posOffset></wp:positionV>` +
      `<wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>` +
      `<wp:wrapSquare wrapText="bothSides"/>${graphic}</wp:anchor></w:drawing></w:r>`
    )
  }

  // ---------------- 页眉 ----------------

  async writeHeaders(ir: DocIR): Promise<void> {
    const headerPaths = Object.keys(this.zip.files).filter((p) => /^word\/header\d+\.xml$/.test(p))
    for (const path of headerPaths) {
      const relsPath = path.replace('word/', 'word/_rels/') + '.rels'
      const headerDoc = parseXml(await readText(this.zip, path))
      const root = headerDoc.documentElement as Element
      const relsXml = (await this.zip.file(relsPath)?.async('string')) ?? `<Relationships xmlns="${NS.rel}"></Relationships>`
      const relsDoc = parseXml(relsXml)
      const relsRoot = relsDoc.documentElement as Element

      const images: Record<string, HeaderImage | undefined> = {
        'tp:logo': ir.header.logo,
        'tp:phone-icon': ir.header.phone === '' ? undefined : ir.header.phoneIcon,
        'tp:watermark': ir.header.watermark
      }
      for (const docPr of descendants(root, WP, 'docPr')) {
        const name = docPr.getAttribute('name') ?? ''
        if (!(name in images)) continue
        const holder = docPr.parentNode as Element // wp:inline 或 wp:anchor
        const img = images[name]
        if (img === undefined) {
          removeEnclosingRun(holder)
          continue
        }
        const asset = this.assets[img.assetId]
        if (asset === undefined || !WORD_IMAGE_MIMES.has(asset.mime)) {
          removeEnclosingRun(holder)
          continue
        }
        const ext = extForMime(asset.mime)
        this.usedExtensions.add(ext)
        const target = `media/tp-header-${name.slice(3)}.${ext}`
        this.zip.file(`word/${target}`, asset.data)
        const rid = `rIdTpH${++this.relCounter}`
        const rel = relsDoc.createElementNS(NS.rel, 'Relationship')
        rel.setAttribute('Id', rid)
        rel.setAttribute('Type', IMAGE_REL)
        rel.setAttribute('Target', target)
        relsRoot.appendChild(rel)
        for (const blip of descendants(holder, A, 'blip')) blip.setAttributeNS(R, 'r:embed', rid)
        for (const ext of [...descendants(holder, WP, 'extent'), ...descendants(holder, A, 'ext')]) {
          if (ext.hasAttribute('cx')) {
            ext.setAttribute('cx', String(Math.round(img.widthEmu)))
            ext.setAttribute('cy', String(Math.round(img.heightEmu)))
          }
        }
      }

      // 文字占位符
      const values: Record<string, string> = {
        '{{headerLeft}}': ir.header.left,
        '{{headerRight}}': ir.header.right,
        '{{phone}}': ir.header.phone
      }
      for (const t of descendants(root, W, 't')) {
        const text = t.textContent ?? ''
        if (!text.includes('{{')) continue
        let next = text
        for (const [k, v] of Object.entries(values)) next = next.split(k).join(v)
        if (next === '' && text === '{{phone}}') {
          removeEnclosingRun(t)
          continue
        }
        t.textContent = next
        t.setAttribute('xml:space', 'preserve')
      }

      // 删掉不再引用的图片关系与文件
      const xml = serializeXml(headerDoc)
      for (const rel of Array.from(descendants(relsRoot, NS.rel, 'Relationship'))) {
        const id = rel.getAttribute('Id') ?? ''
        const isImage = (rel.getAttribute('Type') ?? '').endsWith('/image')
        if (isImage && !xml.includes(`"${id}"`)) {
          const target = rel.getAttribute('Target') ?? ''
          rel.parentNode?.removeChild(rel)
          if (!(await this.isMediaReferencedElsewhere(target, relsPath))) this.zip.remove(`word/${target}`)
        }
      }

      this.zip.file(path, xml)
      this.zip.file(relsPath, serializeXml(relsDoc))
    }
  }

  private async isMediaReferencedElsewhere(target: string, exceptRels: string): Promise<boolean> {
    for (const p of Object.keys(this.zip.files)) {
      if (!p.endsWith('.rels') || p === exceptRels) continue
      if ((await this.zip.file(p)!.async('string')).includes(`"${target}"`)) return true
    }
    return false
  }

  async writeTocSectionParts(): Promise<void> {
    this.zip.file(
      'word/header-toc.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr xmlns:w="${W}"><w:p/></w:hdr>`
    )
    this.zip.file(
      'word/footer-toc.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr xmlns:w="${W}"><w:p/></w:ftr>`
    )
    for (const p of Object.keys(this.zip.files)) {
      if (!/^word\/footer\d+\.xml$/.test(p)) continue
      const ftr = await this.zip.file(p)!.async('string')
      const patched = ftr.replace(/\bNUMPAGES\b/g, 'SECTIONPAGES')
      if (patched !== ftr) this.zip.file(p, patched)
    }
  }

  // ---------------- 收尾 ----------------

  async finish(title: string): Promise<void> {
    // 正文图片关系及独立目录节的空页眉/页脚关系
    const relsPath = 'word/_rels/document.xml.rels'
    let rels = await readText(this.zip, relsPath)
    const extraRels = [...this.docRels]
    if (this.hasTocSectionBreak) {
      extraRels.push(
        `<Relationship Id="rIdTpTocH" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header-toc.xml"/>`,
        `<Relationship Id="rIdTpTocF" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer-toc.xml"/>`
      )
    }
    rels = rels.replace('</Relationships>', `${extraRels.join('')}</Relationships>`)
    this.zip.file(relsPath, rels)

    // 重新开始编号的实例
    if (this.restartNumIds.length > 0 && this.numbering !== null) {
      const { abstractId, questionLevel } = this.numbering
      let numbering = await readText(this.zip, 'word/numbering.xml')
      const nums = this.restartNumIds
        .map(
          (id) =>
            `<w:num w:numId="${id}"><w:abstractNumId w:val="${abstractId}"/><w:lvlOverride w:ilvl="${questionLevel}"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`
        )
        .join('')
      // w:num 必须位于全部 w:abstractNum 之后：追加到末尾即可
      numbering = numbering.replace('</w:numbering>', `${nums}</w:numbering>`)
      this.zip.file('word/numbering.xml', numbering)
    }

    // 内容类型
    let types = await readText(this.zip, '[Content_Types].xml')
    const contentTypes: Record<string, string> = {
      png: 'image/png',
      jpg: 'image/jpeg',
      gif: 'image/gif',
      bmp: 'image/bmp',
      emf: 'image/x-emf',
      wmf: 'image/x-wmf'
    }
    for (const ext of this.usedExtensions) {
      if (!new RegExp(`Extension="${ext}"`, 'i').test(types) && contentTypes[ext] !== undefined) {
        types = types.replace('<Default ', `<Default Extension="${ext}" ContentType="${contentTypes[ext]}"/><Default `)
      }
    }
    if (this.hasTocSectionBreak) {
      if (!types.includes('/word/header-toc.xml')) {
        types = types.replace(
          '</Types>',
          '<Override PartName="/word/header-toc.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/></Types>'
        )
      }
      if (!types.includes('/word/footer-toc.xml')) {
        types = types.replace(
          '</Types>',
          '<Override PartName="/word/footer-toc.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>'
        )
      }
    }
    this.zip.file('[Content_Types].xml', types)

    // 打开文档时自动更新域（含目录页码）
    if (this.hasToc) {
      const settingsPath = 'word/settings.xml'
      const settings = await this.zip.file(settingsPath)?.async('string')
      if (settings !== undefined && !/<w:updateFields\b/.test(settings)) {
        this.zip.file(settingsPath, settings.replace('</w:settings>', '<w:updateFields w:val="true"/></w:settings>'))
      }
    }

    // 文档属性：标题
    const corePath = 'docProps/core.xml'
    const core = await this.zip.file(corePath)?.async('string')
    if (core !== undefined) {
      const escaped = escapeXml(title)
      const next = /<dc:title>[^<]*<\/dc:title>/.test(core)
        ? core.replace(/<dc:title>[^<]*<\/dc:title>/, `<dc:title>${escaped}</dc:title>`)
        : core.replace('</cp:coreProperties>', `<dc:title>${escaped}</dc:title></cp:coreProperties>`)
      this.zip.file(corePath, next)
    }
  }
}

// ---------------- 工具函数 ----------------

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

function textRun(text: string, marks: TextMarks | undefined, sizeHalfPt?: number): string {
  if (text === '') return ''
  // 弯引号、省略号、破折号单独成段并标为东亚字符：西文字体是 Times New Roman，否则会显示成窄小的英文样式
  const parts = splitEastAsianPunct(text)
  if (parts.length > 1 || parts[0]?.eastAsia === true) return parts.map((p) => plainTextRun(p.text, marks, p.eastAsia, sizeHalfPt)).join('')
  return plainTextRun(text, marks, false, sizeHalfPt)
}

function plainTextRun(text: string, marks: TextMarks | undefined, eastAsianPunct: boolean, sizeHalfPt?: number): string {
  let rPr = ''
  if (eastAsianPunct && marks?.font === undefined) rPr += '<w:rFonts w:hint="eastAsia"/>'
  if (marks !== undefined) {
    // 只设东亚字体：字母、数字仍用样式中的西文字体
    if (marks.font !== undefined) rPr += `<w:rFonts w:eastAsia="${WORD_FONT_NAMES[marks.font]}" w:hint="eastAsia"/>`
    if (marks.bold === true) rPr += '<w:b/><w:bCs/>'
    if (marks.italic === true) rPr += '<w:i/><w:iCs/>'
    if (marks.color !== undefined) rPr += `<w:color w:val="${marks.color}"/>`
    if (marks.underline === true) rPr += '<w:u w:val="single"/>'
    if (marks.script !== undefined) rPr += `<w:vertAlign w:val="${marks.script === 'sup' ? 'superscript' : 'subscript'}"/>`
  }
  if (sizeHalfPt !== undefined) {
    rPr += `<w:sz w:val="${sizeHalfPt}"/><w:szCs w:val="${sizeHalfPt}"/>`
  }
  return `<w:r>${rPr === '' ? '' : `<w:rPr>${rPr}</w:rPr>`}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`
}

function wordTocLeaderAttr(leader: TocLeader): string {
  switch (leader) {
    case 'dot':
      return ' w:leader="dot"'
    case 'hyphen':
      return ' w:leader="hyphen"'
    case 'underscore':
      return ' w:leader="underscore"'
    case 'middleDot':
      return ' w:leader="middleDot"'
    case 'none':
      return ''
  }
}

function buildTocRunRPr(sizeHalfPt?: number): string {
  const sz = sizeHalfPt ?? 28
  return `<w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="宋体" w:cs="Times New Roman"/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr>`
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

/** 在正文节（文档末尾的 sectPr）中写入页码从 1 重新开始 */
function patchBodyFinalSectPrStart1(docXml: string): string {
  return docXml.replace(/<w:sectPr\b[^>]*>([\s\S]*?)<\/w:sectPr>(?![\s\S]*<w:sectPr\b)/, (whole, inner: string) => {
    if (/<w:pgNumType\b/.test(inner)) return whole
    const tag = '<w:pgNumType w:start="1"/>'
    const beforeCols = inner.indexOf('<w:cols')
    const beforeGrid = inner.indexOf('<w:docGrid')
    const insertAt = beforeCols !== -1 ? beforeCols : beforeGrid !== -1 ? beforeGrid : inner.length
    const nextInner = `${inner.slice(0, insertAt)}${tag}${inner.slice(insertAt)}`
    return whole.replace(inner, nextInner)
  })
}

/**
 * 整理公式 XML：
 * - 正文根元素已声明 m、w 命名空间，去掉公式自带的重复声明；
 * - WPS 会在同一段公式文字上同时写“普通文本”(m:nor) 与“正体”(m:sty)，规范只允许二者之一，
 *   普通文本本身就是正体，所以去掉 m:sty。
 */
function normalizeOmml(omml: string): string {
  return omml
    .replace(/ xmlns:(m|w)="[^"]*"/g, '')
    .replace(/<m:rPr>((?:(?!<\/m:rPr>).)*)<\/m:rPr>/g, (whole, inner: string) =>
      /<m:nor\b/.test(inner) ? `<m:rPr>${inner.replace(/<m:sty\b[^>]*\/>/g, '')}</m:rPr>` : whole
    )
}

function removeEnclosingRun(node: Element): void {
  let el: Element | null = node
  while (el !== null && !(el.namespaceURI === W && el.localName === 'r')) el = el.parentNode as Element | null
  const target = el ?? node
  target.parentNode?.removeChild(target)
}

async function readText(zip: JSZip, path: string): Promise<string> {
  const text = await zip.file(path)?.async('string')
  if (text === undefined) throw new DocxExportError(`模板中缺少 ${path}。`)
  return text
}
