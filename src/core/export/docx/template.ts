import { A4_PAGE } from '../../document/units'
import { STYLE_SPECS } from '../../document/styles'
import { attr, child, descendants, NS, parseXml, type Element } from '../../xml/dom'
import { DocxExportError, type ExportContext, readText } from './context'
import { findQuestionNumbering } from './numbering'

const { w: W } = NS

export async function loadTemplate(ctx: ExportContext): Promise<void> {
  const styles = parseXml(await readText(ctx.zip, 'word/styles.xml')).documentElement as Element
  for (const s of descendants(styles, W, 'style')) {
    const id = attr(s, W, 'styleId')
    const name = attr(child(s, W, 'name'), W, 'val')
    if (id !== undefined && name !== undefined) ctx.styleIds.set(name, id)
  }
  for (const spec of Object.values(STYLE_SPECS)) {
    if (!ctx.styleIds.has(spec.wordStyleName)) {
      throw new DocxExportError(`模板中缺少样式“${spec.wordStyleName}”。`)
    }
  }
  ctx.numbering = await findQuestionNumbering(ctx, styles)

  const docXml = await readText(ctx.zip, 'word/document.xml')
  const sectMatch = /<w:sectPr\b[^>]*>([\s\S]*?)<\/w:sectPr>(?![\s\S]*<w:sectPr\b)/.exec(docXml)
  if (sectMatch !== null) {
    const inner = sectMatch[1]!
    const pgSz = /<w:pgSz\b[^>]*\/>/.exec(inner)?.[0] ?? ''
    const pgMar = /<w:pgMar\b[^>]*\/>/.exec(inner)?.[0] ?? ''
    const cols = /<w:cols\b[^>]*\/>/.exec(inner)?.[0] ?? ''
    const docGrid = /<w:docGrid\b[^>]*\/>/.exec(inner)?.[0] ?? ''
    if (pgSz !== '' && pgMar !== '') {
      ctx.sectGeometryXml = `${pgSz}${pgMar}${cols}${docGrid}`
      const w = Number(/w:w="(\d+)"/.exec(pgSz)?.[1] ?? A4_PAGE.widthTwip)
      const l = Number(/w:left="(\d+)"/.exec(pgMar)?.[1] ?? A4_PAGE.marginLeftTwip)
      const r = Number(/w:right="(\d+)"/.exec(pgMar)?.[1] ?? A4_PAGE.marginRightTwip)
      if (Number.isFinite(w) && Number.isFinite(l) && Number.isFinite(r) && w - l - r > 1000) {
        ctx.contentWidthTwip = w - l - r
      }
    }
  }
}
