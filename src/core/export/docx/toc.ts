import type { DocParagraph } from '../../document/ir'
import type { TocLeader } from '../../model/types'
import { escapeXml, NS } from '../../xml/dom'
import type { ExportContext } from './context'

const { w: W } = NS

export function tocEntryRuns(ctx: ExportContext, p: DocParagraph): string {
  const toc = p.tocEntry!
  const bm = escapeXml(toc.bookmarkName)
  const rPr = buildTocRunRPr(p.fontSizeHalfPt)
  const labelText = p.runs.map((r) => (r.kind === 'text' ? r.text : '')).join('')
  const pageNo = ctx.tocPageNumbers?.[toc.targetBlockId] ?? toc.pageNumber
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

export async function writeTocSectionParts(ctx: ExportContext): Promise<void> {
  ctx.zip.file(
    'word/header-toc.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr xmlns:w="${W}"><w:p/></w:hdr>`
  )
  ctx.zip.file(
    'word/footer-toc.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr xmlns:w="${W}"><w:p/></w:ftr>`
  )
  for (const p of Object.keys(ctx.zip.files)) {
    if (!/^word\/footer\d+\.xml$/.test(p)) continue
    const ftr = await ctx.zip.file(p)!.async('string')
    const patched = ftr.replace(/\bNUMPAGES\b/g, 'SECTIONPAGES')
    if (patched !== ftr) ctx.zip.file(p, patched)
  }
}

export function wordTocLeaderAttr(leader: TocLeader): string {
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

/** 在正文节（文档末尾的 sectPr）中写入页码从 1 重新开始 */
export function patchBodyFinalSectPrStart1(docXml: string): string {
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
