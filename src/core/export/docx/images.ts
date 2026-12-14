import type { FloatingImage } from '../../document/ir'
import { A4_PAGE, contentWidthTwip } from '../../document/units'
import { FLOAT_GAP_EMU } from '../../document/styles'
import { extForMime } from '../../project-file/format'
import { NS } from '../../xml/dom'
import { DocxExportError, type ExportContext } from './context'

const { a: A } = NS

export const IMAGE_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image'
const PIC_NS = 'http://schemas.openxmlformats.org/drawingml/2006/picture'

/** Word 能直接显示的图片格式；其他格式（SVG、WebP）需在调用前转成 PNG */
export const WORD_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/bmp', 'image/x-emf', 'image/x-wmf'])

function mediaRel(ctx: ExportContext, assetId: string): string {
  const existing = ctx.mediaByAsset.get(assetId)
  if (existing !== undefined) return existing
  const asset = ctx.assets[assetId]
  if (asset === undefined) throw new DocxExportError(`缺少图片资源：${assetId}`)
  if (!WORD_IMAGE_MIMES.has(asset.mime)) {
    throw new DocxExportError(`图片格式 ${asset.mime} 需要先转换为 PNG。`)
  }
  const ext = extForMime(asset.mime)
  ctx.usedExtensions.add(ext)
  const rid = `rIdTp${++ctx.relCounter}`
  const target = `media/tp-${assetId.slice(0, 16)}.${ext}`
  ctx.zip.file(`word/${target}`, asset.data)
  ctx.docRels.push(`<Relationship Id="${rid}" Type="${IMAGE_REL}" Target="${target}"/>`)
  ctx.mediaByAsset.set(assetId, rid)
  return rid
}

export function drawing(
  ctx: ExportContext,
  img: { assetId: string; widthEmu: number; heightEmu: number },
  mode: 'inline' | 'anchor',
  float?: FloatingImage
): string {
  const rid = mediaRel(ctx, img.assetId)
  const id = ++ctx.drawingId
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
