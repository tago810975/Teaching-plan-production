import { createAsset } from '../../project-file/asset'
import { mimeForExt } from '../../project-file/format'
import { child, children, descendants, NS, type Element } from '../../xml/dom'
import { drawingToSvg, isPlainTextBox, isShapeDrawing, type ResolvedImage } from '../drawing-svg'
import type { DocxImage, ReadParagraph, ReadContext } from './context'
import { mathTypeLatex, readImage, resolveTarget } from './media'

const { w: W, r: R, wp: WP, a: A, mc: MC, v: V } = NS

export async function readDrawing(ctx: ReadContext, drawing: Element, para: ReadParagraph, textBoxes: Element[]): Promise<void> {
  const anchor = child(drawing, WP, 'anchor')
  const inline = child(drawing, WP, 'inline')
  const holder = anchor ?? inline
  if (holder === undefined) return

  // 用形状绘制的示意图（WPS / Word 的形状与组合）→ SVG 图片
  const graphicData = descendants(holder, A, 'graphicData')[0]
  if (graphicData !== undefined && isShapeDrawing(graphicData) && !isPlainTextBox(graphicData)) {
    const image = await shapeDrawing(ctx, holder, graphicData)
    if (image !== undefined) {
      ctx.counts.drawingsConverted += 1
      const wraps = anchor !== undefined && children(anchor).some((c) => c.namespaceURI === WP && /^wrap(Square|Tight|Through|TopAndBottom)$/.test(c.localName ?? ''))
      if (anchor !== undefined && anchor.getAttribute('behindDoc') !== '1' && wraps) para.floating.push(image)
      else para.inlines.push({ type: 'image', assetId: image.assetId, widthEmu: image.widthEmu, heightEmu: image.heightEmu })
      return
    }
  }

  const txbx = descendants(holder, W, 'txbxContent')
  if (txbx.length > 0 && descendants(holder, A, 'blip').length === 0) {
    ctx.counts.textBoxes += txbx.length
    textBoxes.push(...txbx)
    return
  }

  const blip = descendants(holder, A, 'blip')[0]
  const rid = blip?.getAttributeNS(R, 'embed') ?? blip?.getAttributeNS(R, 'link')
  if (rid === undefined || rid === null || rid === '') return
  const extent = child(holder, WP, 'extent')
  const docPr = child(holder, WP, 'docPr')
  const image = await readImage(ctx, rid, Number(extent?.getAttribute('cx') ?? 0), Number(extent?.getAttribute('cy') ?? 0), docPr?.getAttribute('descr') ?? undefined)
  if (image === undefined) return

  // 浮动图：衬于文字下方的（水印、背景）忽略
  if (anchor !== undefined) {
    if (anchor.getAttribute('behindDoc') === '1') return
    const wrapsText = children(anchor).some((c) => c.namespaceURI === WP && /^wrap(Square|Tight|Through)$/.test(c.localName ?? ''))
    if (wrapsText) {
      para.floating.push(image)
      return
    }
  }
  para.inlines.push({ type: 'image', assetId: image.assetId, widthEmu: image.widthEmu, heightEmu: image.heightEmu })
}

/** 形状绘制的示意图渲染为 SVG，作为图片资源 */
async function shapeDrawing(ctx: ReadContext, holder: Element, graphicData: Element): Promise<DocxImage | undefined> {
  const extent = child(holder, WP, 'extent')
  const cx = Number(extent?.getAttribute('cx') ?? 0)
  const cy = Number(extent?.getAttribute('cy') ?? 0)
  if (cx <= 0 || cy <= 0) return undefined
  // 先读出组合中用到的图片，渲染时以 data URI 嵌入
  const images = new Map<string, ResolvedImage>()
  for (const blip of descendants(graphicData, A, 'blip')) {
    const rid = blip.getAttributeNS(R, 'embed')
    const target = rid ? ctx.rels.get(rid) : undefined
    if (!rid || target === undefined || images.has(rid)) continue
    const path = resolveTarget(target)
    const data = await ctx.zip.file(path)?.async('uint8array')
    if (data === undefined) continue
    const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase()
    images.set(rid, { mime: mimeForExt(ext === 'jpeg' ? 'jpg' : ext), base64: toBase64(data) })
  }
  const rendered = drawingToSvg(graphicData, cx, cy, (rid) => images.get(rid), ctx.themeLines)
  if (rendered === null) return undefined
  const asset = await createAsset(new TextEncoder().encode(rendered.svg), 'image/svg+xml')
  ctx.assets[asset.id] = asset
  return { assetId: asset.id, widthEmu: rendered.widthEmu, heightEmu: rendered.heightEmu }
}

/** 旧式 VML 图片与 OLE 对象（如 MathType 公式），取其预览图 */
export async function readVml(ctx: ReadContext, el: Element, para: ReadParagraph, textBoxes: Element[], isObject: boolean): Promise<void> {
  const txbx = descendants(el, W, 'txbxContent')
  if (txbx.length > 0) {
    ctx.counts.textBoxes += txbx.length
    textBoxes.push(...txbx)
    return
  }
  if (isObject) {
    const latex = await mathTypeLatex(ctx, el)
    if (latex !== null) {
      ctx.counts.mathTypeConverted += 1
      para.inlines.push({ type: 'math', latex })
      return
    }
  }
  const imageData = descendants(el, V, 'imagedata')[0]
  const rid = imageData?.getAttributeNS(R, 'id')
  if (rid === undefined || rid === null || rid === '') return
  if (isObject) ctx.counts.oleObjects += 1
  const shape = descendants(el, V, 'shape')[0]
  const { widthEmu, heightEmu } = vmlSize(shape?.getAttribute('style') ?? '')
  const image = await readImage(ctx, rid, widthEmu, heightEmu)
  if (image !== undefined) {
    para.inlines.push({ type: 'image', assetId: image.assetId, widthEmu: image.widthEmu, heightEmu: image.heightEmu })
  }
}

/** VML 的 style="width:120pt;height:30pt" → EMU */
function vmlSize(style: string): { widthEmu: number; heightEmu: number } {
  const get = (key: string): number => {
    const m = new RegExp(`${key}:\\s*([\\d.]+)(pt|in|cm|mm|px)?`).exec(style)
    if (m === null) return 0
    const n = Number(m[1])
    const unit = m[2] ?? 'px'
    const perUnit: Record<string, number> = { pt: 12700, in: 914400, cm: 360000, mm: 36000, px: 9525 }
    return Math.round(n * (perUnit[unit] ?? 9525))
  }
  return { widthEmu: get('width'), heightEmu: get('height') }
}

/**
 * 兼容内容：优先选含图片的 Choice 分支（新格式），否则用 Fallback（旧格式 VML，
 * 文本框等在其中也能读到文字）。
 */
export function pickAlternate(node: Element): Element | undefined {
  const choice = child(node, MC, 'Choice')
  const fallback = child(node, MC, 'Fallback')
  if (choice !== undefined) {
    // 新格式中有图片，或有可以渲染的形状绘图时，用新格式
    if (descendants(choice, A, 'blip').length > 0) return choice
    const gd = descendants(choice, A, 'graphicData')[0]
    if (gd !== undefined && isShapeDrawing(gd) && !isPlainTextBox(gd)) return choice
  }
  return fallback ?? choice
}

/** Uint8Array → Base64（主进程与界面通用，不依赖 Buffer） */
function toBase64(data: Uint8Array): string {
  let s = ''
  const chunk = 0x8000
  for (let i = 0; i < data.length; i += chunk) s += String.fromCharCode(...data.subarray(i, i + chunk))
  return btoa(s)
}
