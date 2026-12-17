/**
 * Word / WPS 中用形状画的示意图（DrawingML 的 wps:wsp 形状与 wpg:wgp 组合）→ SVG 图片。
 *
 * 物理题里的磁场、轨迹、受力分析图常常是用直线、圆、圆弧、箭头、“×”符号和文本框拼成的，
 * 没有对应的图片文件。这里把它们逐个转成 SVG 元素，得到一张矢量图：
 * 预览中直接显示，导出 Word 时由界面转成高清 PNG。
 *
 * 坐标单位保持 EMU（SVG 的 viewBox 即 EMU），避免换算误差。
 */
import { attr, child, children, descendants, escapeXml, NS, type Element } from '../xml/dom'

const { a: A, w: W, m: M } = NS
const WPS = 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape'
const WPG = 'http://schemas.microsoft.com/office/word/2010/wordprocessingGroup'
const PIC = 'http://schemas.openxmlformats.org/drawingml/2006/picture'
const R_NS = NS.r

/** 文本默认字号（半磅）：五号 */
const DEFAULT_SIZE_HALF_PT = 21
const EMU_PER_PT = 12700

export interface ResolvedImage {
  mime: string
  base64: string
}

export interface DrawingSvg {
  svg: string
  widthEmu: number
  heightEmu: number
}

/** 判断 graphicData 中是否为可渲染的形状或组合 */
export function isShapeDrawing(graphicData: Element): boolean {
  return children(graphicData).some(
    (c) => (c.namespaceURI === WPS && c.localName === 'wsp') || (c.namespaceURI === WPG && c.localName === 'wgp')
  )
}

/** 文字达到这个长度的单个形状视为“文字框”，按文字导入以便编辑 */
const TEXT_FRAME_MIN_CHARS = 10

/**
 * 单个形状是否应当作为“文字框”按文字导入，而不是渲染成图片：
 * - 无边框无填充，只为了放文字；或
 * - 框里是成段的文字（如知识梳理中带边框的知识点框）。转成图片会无法编辑。
 * 组合图形（示意图）中的文字是简短标注，始终随图形渲染。
 */
export function isPlainTextBox(graphicData: Element): boolean {
  const wsp = children(graphicData).find((c) => c.namespaceURI === WPS && c.localName === 'wsp')
  if (wsp === undefined) return false
  const content = descendants(wsp, W, 'txbxContent')[0]
  if (content === undefined) return false
  const spPr = child(wsp, WPS, 'spPr')
  if (spPr !== undefined && !hasVisibleFill(spPr) && !hasVisibleLine(wsp, spPr)) return true
  const text = descendants(content, W, 't')
    .map((t) => t.textContent ?? '')
    .join('')
    .replace(/\s/g, '')
  return [...text].length >= TEXT_FRAME_MIN_CHARS || descendants(content, NS.m, 'oMath').length > 0
}

/**
 * 渲染 graphicData 中的形状或组合。
 * widthEmu / heightEmu 为外层 wp:extent 给出的显示尺寸；resolveImage 根据关系 ID 取图片数据。
 */
export function drawingToSvg(
  graphicData: Element,
  widthEmu: number,
  heightEmu: number,
  resolveImage: (rid: string) => ResolvedImage | undefined,
  themeLines: readonly Element[] = []
): DrawingSvg | null {
  const ctx: Ctx = { defs: new Map(), resolveImage, themeLines, idCounter: 0 }
  const rootMap: CoordMap = { chOffX: 0, chOffY: 0, scaleX: 1, scaleY: 1 }
  let body = ''
  for (const c of children(graphicData)) {
    if (c.namespaceURI === WPG && c.localName === 'wgp') body += group(c, ctx, true, rootMap)
    else if (c.namespaceURI === WPS && c.localName === 'wsp') body += shape(c, ctx, rootMap, { x: 0, y: 0, cx: widthEmu, cy: heightEmu })
  }
  if (body === '') return null
  const defs = ctx.defs.size > 0 ? `<defs>${[...ctx.defs.values()].join('')}</defs>` : ''
  const w = Math.max(1, Math.round(widthEmu))
  const h = Math.max(1, Math.round(heightEmu))
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
    `width="${(w / EMU_PER_PT).toFixed(2)}pt" height="${(h / EMU_PER_PT).toFixed(2)}pt" viewBox="0 0 ${w} ${h}" overflow="visible">` +
    `${defs}${body}</svg>`
  return { svg, widthEmu: w, heightEmu: h }
}

interface Ctx {
  defs: Map<string, string>
  themeLines: readonly Element[]
  resolveImage: (rid: string) => ResolvedImage | undefined
  idCounter: number
}

interface Box {
  x: number
  y: number
  cx: number
  cy: number
}

/**
 * 组合子坐标系 → 1:1 EMU 空间的线性映射。
 *
 * DrawingML 中，子组合可能以 twips / VML 坐标（chExt 只有几百，而 ext 是几万 EMU，
 * 缩放比约 635）存储几何坐标，但线条宽度（a:ln/@w）、虚线、箭头尺寸与文本框字号（w:sz）
 * 始终以最终 EMU / 磅书写。因此必须把子图形的坐标和尺寸换算到 1:1 EMU 再绘制，
 * 绝不能在外层 <g> 上套 scale(635 635) 放大描边、箭头与文字。
 */
interface CoordMap {
  chOffX: number
  chOffY: number
  scaleX: number
  scaleY: number
  groupFill?: string | undefined
}

// ---------------- 组合 ----------------

function group(g: Element, ctx: Ctx, isRoot: boolean, map: CoordMap): string {
  const grpSpPr = child(g, WPG, 'grpSpPr')
  const xfrm = grpSpPr && child(grpSpPr, A, 'xfrm')
  const off = point(xfrm && child(xfrm, A, 'off'))
  const ext = size(xfrm && child(xfrm, A, 'ext'))
  const chOff = point(xfrm && child(xfrm, A, 'chOff'))
  const chExt = size(xfrm && child(xfrm, A, 'chExt'))
  const emuX = isRoot ? 0 : (off.x - map.chOffX) * map.scaleX
  const emuY = isRoot ? 0 : (off.y - map.chOffY) * map.scaleY
  const emuW = ext.cx * map.scaleX
  const emuH = ext.cy * map.scaleY
  const outer = shapeTransform(xfrm, { x: emuX, y: emuY, cx: emuW, cy: emuH })
  const childMap: CoordMap = {
    chOffX: chOff.x,
    chOffY: chOff.y,
    scaleX: chExt.cx > 0 ? emuW / chExt.cx : map.scaleX,
    scaleY: chExt.cy > 0 ? emuH / chExt.cy : map.scaleY,
    groupFill: resolveGroupFill(grpSpPr, map.groupFill)
  }
  let inner = ''
  for (const c of children(g)) {
    if (c.localName === 'wsp') inner += shape(c, ctx, childMap)
    else if (c.localName === 'grpSp') inner += group(c, ctx, false, childMap)
    else if (c.localName === 'pic') inner += picture(c, ctx, childMap)
  }
  return `<g transform="${outer}">${inner}</g>`
}

function resolveGroupFill(grpSpPr: Element | undefined, parentFill: string | undefined): string | undefined {
  if (grpSpPr === undefined) return parentFill
  if (child(grpSpPr, A, 'noFill') !== undefined) return 'none'
  if (child(grpSpPr, A, 'solidFill') !== undefined) return colorOf(grpSpPr, 'solidFill') ?? '#000000'
  if (child(grpSpPr, A, 'gradFill') !== undefined) return colorFromFill(descendants(child(grpSpPr, A, 'gradFill')!, A, 'gs')[0]) ?? '#cccccc'
  if (child(grpSpPr, A, 'grpFill') !== undefined) return parentFill
  return parentFill
}

// ---------------- 形状 ----------------

function shape(wsp: Element, ctx: Ctx, map: CoordMap, fallbackBox?: Box): string {
  const spPr = child(wsp, WPS, 'spPr')
  if (spPr === undefined) return ''
  const xfrm = child(spPr, A, 'xfrm')
  const rawOff = xfrm !== undefined ? point(child(xfrm, A, 'off')) : undefined
  const rawExt = xfrm !== undefined ? size(child(xfrm, A, 'ext')) : undefined
  const box: Box =
    rawOff !== undefined && rawExt !== undefined
      ? {
          x: (rawOff.x - map.chOffX) * map.scaleX,
          y: (rawOff.y - map.chOffY) * map.scaleY,
          cx: rawExt.cx * map.scaleX,
          cy: rawExt.cy * map.scaleY
        }
      : (fallbackBox ?? { x: 0, y: 0, cx: 0, cy: 0 })
  const transform = shapeTransform(xfrm, box)

  const stroke = lineStyle(wsp, spPr, ctx)
  const fill = fillColor(wsp, spPr, map.groupFill)
  const geometry = shapeGeometry(spPr, box.cx, box.cy)
  const style = `fill="${fill}" ${stroke.attrs}`
  let out = ''
  if (geometry !== null) {
    if (geometry.kind === 'path') {
      // 开放路径（直线、圆弧）不填充，并可带线端箭头
      out += geometry.open
        ? `<path d="${geometry.d}" fill="none" ${stroke.attrs}${stroke.markers}/>`
        : `<path d="${geometry.d}" ${style}/>`
    } else if (geometry.kind === 'multi') {
      out += geometry.render(fill, stroke.attrs)
    } else {
      out += geometry.svg.replace('/>', ` ${style}/>`)
    }
  }
  // 文本框中的文字不随形状翻转
  const text = textBox(wsp, box.cx, box.cy)
  return `<g transform="${transform}">${out}</g>${text === '' ? '' : `<g transform="translate(${box.x} ${box.y})">${text}</g>`}`
}

function shapeTransform(xfrm: Element | undefined, box: Box): string {
  const rot = Number(xfrm?.getAttribute('rot') ?? 0) / 60000
  const flipH = xfrm?.getAttribute('flipH') === '1'
  const flipV = xfrm?.getAttribute('flipV') === '1'
  const cx = box.cx / 2
  const cy = box.cy / 2
  let t = `translate(${box.x} ${box.y})`
  if (rot !== 0) t += ` rotate(${rot} ${cx} ${cy})`
  if (flipH || flipV) t += ` translate(${cx} ${cy}) scale(${flipH ? -1 : 1} ${flipV ? -1 : 1}) translate(${-cx} ${-cy})`
  return t
}

type Geometry =
  | { kind: 'path'; d: string; open: boolean }
  | { kind: 'svg'; svg: string }
  | { kind: 'multi'; render: (fill: string, strokeAttrs: string) => string }

function shapeGeometry(spPr: Element, w: number, h: number): Geometry | null {
  const cust = child(spPr, A, 'custGeom')
  if (cust !== undefined) return customPath(cust, w, h)
  const prst = child(spPr, A, 'prstGeom')
  const name = prst?.getAttribute('prst') ?? 'rect'
  const adj = adjustValues(prst)
  const path = (d: string, open = false): Geometry => ({ kind: 'path', d, open })
  switch (name) {
    case 'rect':
    case 'flowChartProcess':
      return { kind: 'svg', svg: `<rect x="0" y="0" width="${w}" height="${h}"/>` }
    case 'roundRect': {
      const r = (Math.min(w, h) * (adj.adj ?? 16667)) / 100000
      return { kind: 'svg', svg: `<rect x="0" y="0" width="${w}" height="${h}" rx="${r}" ry="${r}"/>` }
    }
    case 'round2SameRect': {
      const r1 = (Math.min(w, h) * (adj.adj1 ?? 16667)) / 100000
      const r2 = (Math.min(w, h) * (adj.adj2 ?? 0)) / 100000
      return path(
        `M${r1} 0H${w - r1}Q${w} 0 ${w} ${r1}V${h - r2}Q${w} ${h} ${w - r2} ${h}H${r2}Q0 ${h} 0 ${h - r2}V${r1}Q0 0 ${r1} 0Z`
      )
    }
    case 'ellipse':
    case 'flowChartConnector':
      return { kind: 'svg', svg: `<ellipse cx="${w / 2}" cy="${h / 2}" rx="${w / 2}" ry="${h / 2}"/>` }
    case 'flowChartSummingJunction': {
      const rx = w / 2
      const ry = h / 2
      const dx = rx * Math.SQRT1_2
      const dy = ry * Math.SQRT1_2
      return {
        kind: 'multi',
        render: (fill, strokeAttrs) =>
          `<ellipse cx="${rx}" cy="${ry}" rx="${rx}" ry="${ry}" fill="${fill}" ${strokeAttrs}/>` +
          `<path d="M${rx - dx} ${ry - dy}L${rx + dx} ${ry + dy}M${rx + dx} ${ry - dy}L${rx - dx} ${ry + dy}" fill="none" ${strokeAttrs}/>`
      }
    }
    case 'donut': {
      const t = (Math.min(w, h) * (adj.adj ?? 25000)) / 100000
      const rx1 = w / 2
      const ry1 = h / 2
      const rx2 = Math.max(0, rx1 - t)
      const ry2 = Math.max(0, ry1 - t)
      const outer = `M${rx1} 0A${rx1} ${ry1} 0 1 0 ${rx1} ${h}A${rx1} ${ry1} 0 1 0 ${rx1} 0Z`
      const inner =
        rx2 > 0 && ry2 > 0
          ? `M${rx1} ${ry1 - ry2}A${rx2} ${ry2} 0 1 1 ${rx1} ${ry1 + ry2}A${rx2} ${ry2} 0 1 1 ${rx1} ${ry1 - ry2}Z`
          : ''
      return {
        kind: 'multi',
        render: (fill, strokeAttrs) => `<path d="${outer}${inner}" fill="${fill}" fill-rule="evenodd" ${strokeAttrs}/>`
      }
    }
    case 'frame': {
      const t = (Math.min(w, h) * (adj.adj1 ?? 12500)) / 100000
      const inner = t < w / 2 && t < h / 2 ? `M${t} ${t}H${w - t}V${h - t}H${t}Z` : ''
      return {
        kind: 'multi',
        render: (fill, strokeAttrs) =>
          `<path d="M0 0H${w}V${h}H0Z${inner}" fill="${fill}" fill-rule="evenodd" ${strokeAttrs}/>`
      }
    }
    case 'can': {
      const rx = w / 2
      const ry = Math.min(h / 2, (Math.min(w, h) * (adj.adj ?? 25000)) / 200000)
      if (ry <= 0 || rx <= 0) return { kind: 'svg', svg: `<rect x="0" y="0" width="${w}" height="${h}"/>` }
      return {
        kind: 'multi',
        render: (fill, strokeAttrs) =>
          `<path d="M0 ${ry}A${rx} ${ry} 0 0 1 ${w} ${ry}L${w} ${h - ry}A${rx} ${ry} 0 0 1 0 ${h - ry}Z" fill="${fill}" ${strokeAttrs}/>` +
          `<path d="M0 ${ry}A${rx} ${ry} 0 0 0 ${w} ${ry}" fill="none" ${strokeAttrs}/>`
      }
    }
    case 'cube': {
      const d = Math.min(w, h) * ((adj.adj ?? 25000) / 100000)
      return {
        kind: 'multi',
        render: (fill, strokeAttrs) =>
          `<rect x="0" y="${d}" width="${w - d}" height="${h - d}" fill="${fill}" ${strokeAttrs}/>` +
          `<path d="M0 ${d}L${d} 0L${w} 0L${w - d} ${d}Z" fill="${fill}" ${strokeAttrs}/>` +
          `<path d="M${w - d} ${d}L${w} 0L${w} ${h - d}L${w - d} ${h}Z" fill="${fill}" ${strokeAttrs}/>`
      }
    }
    case 'line':
    case 'straightConnector1':
    case 'bentConnector2':
    case 'curvedConnector3':
      return path(`M0 0L${w} ${h}`, true)
    case 'bentConnector3': {
      const mid = (w * (adj.adj1 ?? 50000)) / 100000
      return path(`M0 0L${mid} 0L${mid} ${h}L${w} ${h}`, true)
    }
    case 'triangle': {
      const top = (w * (adj.adj ?? 50000)) / 100000
      return path(`M${top} 0L${w} ${h}L0 ${h}Z`)
    }
    case 'rtTriangle':
      return path(`M0 0L${w} ${h}L0 ${h}Z`)
    case 'diamond':
      return path(`M${w / 2} 0L${w} ${h / 2}L${w / 2} ${h}L0 ${h / 2}Z`)
    case 'parallelogram': {
      const o = (Math.min(w, h) * (adj.adj ?? 25000)) / 100000
      return path(`M${o} 0L${w} 0L${w - o} ${h}L0 ${h}Z`)
    }
    case 'trapezoid': {
      const o = (Math.min(w, h) * (adj.adj ?? 25000)) / 100000
      return path(`M${o} 0L${w - o} 0L${w} ${h}L0 ${h}Z`)
    }
    case 'mathMultiply': {
      // “×”：用两条对角线表示（与磁场符号的观感一致）
      const i = Math.min(w, h) * 0.2
      return path(`M${i} ${i}L${w - i} ${h - i}M${w - i} ${i}L${i} ${h - i}`, true)
    }
    case 'mathPlus': {
      const i = Math.min(w, h) * 0.15
      return path(`M${w / 2} ${i}L${w / 2} ${h - i}M${i} ${h / 2}L${w - i} ${h / 2}`, true)
    }
    case 'mathMinus':
      return path(`M${w * 0.15} ${h / 2}L${w * 0.85} ${h / 2}`, true)
    case 'arc': {
      // 椭圆弧：adj1 起始角、adj2 终止角（单位 1/60000 度，顺时针）
      const st = ((adj.adj1 ?? 16200000) / 60000) * (Math.PI / 180)
      const en = ((adj.adj2 ?? 0) / 60000) * (Math.PI / 180)
      return path(ellipseArc(w / 2, h / 2, w / 2, h / 2, st, en), true)
    }
    case 'rightArrow':
    case 'leftArrow':
    case 'upArrow':
    case 'downArrow':
    case 'leftRightArrow':
      return path(blockArrow(name, w, h))
    default:
      return { kind: 'svg', svg: `<rect x="0" y="0" width="${w}" height="${h}"/>` }
  }
}

function adjustValues(prst: Element | undefined): Record<string, number> {
  const out: Record<string, number> = {}
  const av = prst && child(prst, A, 'avLst')
  for (const gd of av ? children(av, A, 'gd') : []) {
    const m = /val\s+(-?\d+)/.exec(gd.getAttribute('fmla') ?? '')
    if (m !== null) out[gd.getAttribute('name') ?? ''] = Number(m[1])
  }
  return out
}

function ellipseArc(cx: number, cy: number, rx: number, ry: number, st: number, en: number): string {
  let sweep = en - st
  if (sweep <= 0) sweep += Math.PI * 2
  const x1 = cx + rx * Math.cos(st)
  const y1 = cy + ry * Math.sin(st)
  const x2 = cx + rx * Math.cos(st + sweep)
  const y2 = cy + ry * Math.sin(st + sweep)
  return `M${x1} ${y1}A${rx} ${ry} 0 ${sweep > Math.PI ? 1 : 0} 1 ${x2} ${y2}`
}

function blockArrow(name: string, w: number, h: number): string {
  const right = `M0 ${h * 0.25}L${w * 0.6} ${h * 0.25}L${w * 0.6} 0L${w} ${h / 2}L${w * 0.6} ${h}L${w * 0.6} ${h * 0.75}L0 ${h * 0.75}Z`
  if (name === 'rightArrow') return right
  if (name === 'leftArrow') return `M${w} ${h * 0.25}L${w * 0.4} ${h * 0.25}L${w * 0.4} 0L0 ${h / 2}L${w * 0.4} ${h}L${w * 0.4} ${h * 0.75}L${w} ${h * 0.75}Z`
  if (name === 'leftRightArrow') {
    const head = Math.min(w * 0.25, h * 0.5)
    return `M0 ${h / 2}L${head} 0L${head} ${h * 0.25}L${w - head} ${h * 0.25}L${w - head} 0L${w} ${h / 2}L${w - head} ${h}L${w - head} ${h * 0.75}L${head} ${h * 0.75}L${head} ${h}Z`
  }
  if (name === 'upArrow') return `M${w * 0.25} ${h}L${w * 0.25} ${h * 0.4}L0 ${h * 0.4}L${w / 2} 0L${w} ${h * 0.4}L${w * 0.75} ${h * 0.4}L${w * 0.75} ${h}Z`
  return `M${w * 0.25} 0L${w * 0.25} ${h * 0.6}L0 ${h * 0.6}L${w / 2} ${h}L${w} ${h * 0.6}L${w * 0.75} ${h * 0.6}L${w * 0.75} 0Z`
}

/** 自定义几何：路径坐标在 path 的 w/h 空间中，按形状尺寸缩放 */
function customPath(cust: Element, w: number, h: number): Geometry | null {
  const pathLst = child(cust, A, 'pathLst')
  if (pathLst === undefined) return null
  let d = ''
  let open = true
  for (const p of children(pathLst, A, 'path')) {
    const pwAttr = p.getAttribute('w')
    const phAttr = p.getAttribute('h')
    const pw = pwAttr !== null && pwAttr !== '' ? Number(pwAttr) : w
    const ph = phAttr !== null && phAttr !== '' ? Number(phAttr) : h
    // 水平或竖直自定义线段的一维尺寸为 0 时避免 0 / 0 = NaN 导致路径失效
    const sx = pw > 0 ? w / pw : 1
    const sy = ph > 0 ? h / ph : 1
    const pt = (e: Element): string => `${Number(e.getAttribute('x')) * sx} ${Number(e.getAttribute('y')) * sy}`
    let cur = { x: 0, y: 0 }
    for (const cmd of children(p)) {
      const pts = children(cmd, A, 'pt')
      switch (cmd.localName) {
        case 'moveTo':
          d += `M${pt(pts[0]!)}`
          cur = { x: Number(pts[0]!.getAttribute('x')) * sx, y: Number(pts[0]!.getAttribute('y')) * sy }
          break
        case 'lnTo':
          d += `L${pt(pts[0]!)}`
          cur = { x: Number(pts[0]!.getAttribute('x')) * sx, y: Number(pts[0]!.getAttribute('y')) * sy }
          break
        case 'cubicBezTo':
          d += `C${pts.map(pt).join(' ')}`
          cur = { x: Number(pts[2]!.getAttribute('x')) * sx, y: Number(pts[2]!.getAttribute('y')) * sy }
          break
        case 'quadBezTo':
          d += `Q${pts.map(pt).join(' ')}`
          cur = { x: Number(pts[1]!.getAttribute('x')) * sx, y: Number(pts[1]!.getAttribute('y')) * sy }
          break
        case 'arcTo': {
          // 当前点位于椭圆上 stAng 处，沿 swAng 转动
          const wR = Number(cmd.getAttribute('wR')) * sx
          const hR = Number(cmd.getAttribute('hR')) * sy
          const st = (Number(cmd.getAttribute('stAng')) / 60000) * (Math.PI / 180)
          const sw = (Number(cmd.getAttribute('swAng')) / 60000) * (Math.PI / 180)
          const cx = cur.x - wR * Math.cos(st)
          const cy = cur.y - hR * Math.sin(st)
          const x2 = cx + wR * Math.cos(st + sw)
          const y2 = cy + hR * Math.sin(st + sw)
          d += `A${wR} ${hR} 0 ${Math.abs(sw) > Math.PI ? 1 : 0} ${sw > 0 ? 1 : 0} ${x2} ${y2}`
          cur = { x: x2, y: y2 }
          break
        }
        case 'close':
          d += 'Z'
          open = false
          break
      }
    }
  }
  return d === '' ? null : { kind: 'path', d, open }
}

// ---------------- 线条与填充 ----------------

function lineStyle(wsp: Element, spPr: Element, ctx: Ctx): { attrs: string; markers: string } {
  const ln = child(spPr, A, 'ln')
  if (!hasVisibleLine(wsp, spPr)) return { attrs: 'stroke="none"', markers: '' }
  // 同一匝的弯头常显式设宽，直线只指定颜色，线宽和端点由主题的 lnRef（从 1 开始）补齐。
  const ref = descendants(wsp, A, 'lnRef')[0]
  const color = colorOf(ln) ?? colorFromFill(ref) ?? '#000000'
  const themeLine = ctx.themeLines[Number(ref?.getAttribute('idx')) - 1]
  const themeWidth = Number(themeLine?.getAttribute('w'))
  const width = Number(ln?.getAttribute('w') ?? (Number.isFinite(themeWidth) && themeWidth > 0 ? themeWidth : 9525))
  const cap = ln?.getAttribute('cap') ?? themeLine?.getAttribute('cap')
  const lineCap = cap === 'flat' ? 'butt' : cap === 'sq' ? 'square' : 'round'
  const dash = attr(ln && child(ln, A, 'prstDash'), A, 'val') ?? (ln && child(ln, A, 'prstDash')?.getAttribute('val')) ?? 'solid'
  const dashArray = DASHES[dash]
  let attrs = `stroke="${color}" stroke-width="${width}" stroke-linecap="${lineCap}" stroke-linejoin="round"`
  if (dashArray !== undefined) attrs += ` stroke-dasharray="${dashArray.map((d) => d * width).join(' ')}"`
  let markers = ''
  const head = ln && child(ln, A, 'headEnd')
  const tail = ln && child(ln, A, 'tailEnd')
  const headId = marker(head, color, ctx, width, true)
  const tailId = marker(tail, color, ctx, width, false)
  if (headId !== null) markers += ` marker-start="url(#${headId})"`
  if (tailId !== null) markers += ` marker-end="url(#${tailId})"`
  return { attrs, markers }
}

const DASHES: Record<string, number[]> = {
  dash: [4, 3],
  sysDash: [3, 1],
  dot: [1, 1],
  sysDot: [1, 1],
  dashDot: [4, 3, 1, 3],
  lgDash: [8, 3],
  lgDashDot: [8, 3, 1, 3],
  sysDashDot: [3, 1, 1, 1]
}

/**
 * 线端箭头：尺寸按线宽计算，但不小于下限——细线（0.5 磅）上的箭头在 Word 中也清晰可见。
 * 尺寸单位为 EMU（与 viewBox 一致）。
 */
function marker(end: Element | undefined, color: string, ctx: Ctx, lineWidth: number, atStart: boolean): string | null {
  const type = end?.getAttribute('type') ?? 'none'
  if (type === 'none') return null
  const factor = (v: string | null): number => (v === 'sm' ? 2 : v === 'lg' ? 5 : 3)
  const unit = Math.max(lineWidth, 9525) * 1.6
  const w = Math.round(factor(end?.getAttribute('w') ?? null) * unit)
  const len = Math.round(factor(end?.getAttribute('len') ?? null) * unit)
  const id = `m-${type}-${w}-${len}-${color.slice(1)}-${atStart ? 's' : 'e'}`
  if (!ctx.defs.has(id)) {
    const shapeSvg =
      type === 'oval'
        ? `<ellipse cx="${len / 2}" cy="${w / 2}" rx="${len / 2}" ry="${w / 2}" fill="${color}"/>`
        : type === 'arrow'
          ? `<path d="M0 0L${len} ${w / 2}L0 ${w}" fill="none" stroke="${color}" stroke-width="${lineWidth}"/>`
          : type === 'stealth'
            ? `<path d="M0 0L${len} ${w / 2}L0 ${w}L${len * 0.3} ${w / 2}Z" fill="${color}"/>`
            : `<path d="M0 0L${len} ${w / 2}L0 ${w}Z" fill="${color}"/>`
    // 箭头尖端对准线的端点
    const refX = type === 'oval' ? len / 2 : len
    ctx.defs.set(
      id,
      `<marker id="${id}" viewBox="0 0 ${len} ${w}" refX="${refX}" refY="${w / 2}" markerWidth="${len}" markerHeight="${w}" markerUnits="userSpaceOnUse" orient="${atStart ? 'auto-start-reverse' : 'auto'}" overflow="visible">${shapeSvg}</marker>`
    )
  }
  return id
}

function hasVisibleLine(wsp: Element, spPr: Element): boolean {
  const ln = child(spPr, A, 'ln')
  if (ln !== undefined) return child(ln, A, 'noFill') === undefined
  // 未设置线条时看样式引用：lnRef idx 为 0 表示无线条
  const lnRef = descendants(wsp, A, 'lnRef')[0]
  return lnRef !== undefined && lnRef.getAttribute('idx') !== '0'
}

function hasVisibleFill(spPr: Element): boolean {
  return child(spPr, A, 'solidFill') !== undefined || child(spPr, A, 'gradFill') !== undefined
}

function fillColor(wsp: Element, spPr: Element, groupFill?: string): string {
  if (child(spPr, A, 'noFill') !== undefined) return 'none'
  const solid = child(spPr, A, 'solidFill')
  if (solid !== undefined) return colorOf(spPr, 'solidFill') ?? '#000000'
  const grad = child(spPr, A, 'gradFill')
  if (grad !== undefined) return colorFromFill(descendants(grad, A, 'gs')[0]) ?? '#cccccc'
  if (child(spPr, A, 'grpFill') !== undefined) return groupFill ?? 'none'
  const patt = child(spPr, A, 'pattFill')
  if (patt !== undefined) return colorFromFill(child(patt, A, 'bgClr')) ?? '#ececec'
  // 未设置填充时看样式引用
  const fillRef = descendants(wsp, A, 'fillRef')[0]
  return fillRef !== undefined && fillRef.getAttribute('idx') !== '0' ? (colorFromFill(fillRef) ?? '#ffffff') : 'none'
}

function colorOf(parent: Element | undefined, fillName = 'solidFill'): string | undefined {
  const solid = parent && child(parent, A, fillName)
  return colorFromFill(solid)
}

/** 从包含 srgbClr / schemeClr / prstClr / sysClr 的元素取颜色 */
function colorFromFill(el: Element | undefined): string | undefined {
  if (el === undefined) return undefined
  const srgb = child(el, A, 'srgbClr')
  if (srgb !== undefined) return `#${srgb.getAttribute('val') ?? '000000'}`
  const scheme = child(el, A, 'schemeClr')
  if (scheme !== undefined) {
    const base = SCHEME[scheme.getAttribute('val') ?? ''] ?? '#000000'
    // 铁芯等灰色填充常由黑白主题色调整亮度得到，例如 bg1 + 95% 亮度。
    if (base !== '#ffffff' && base !== '#000000') return base
    let lightness = base === '#ffffff' ? 1 : 0
    for (const mod of children(scheme, A)) {
      const amount = Number(mod.getAttribute('val')) / 100000
      if (!Number.isFinite(amount)) continue
      if (mod.localName === 'lumMod') lightness *= amount
      if (mod.localName === 'lumOff') lightness += amount
    }
    const gray = Math.round(Math.min(1, Math.max(0, lightness)) * 255)
    return '#' + gray.toString(16).padStart(2, '0').repeat(3)
  }
  const prst = child(el, A, 'prstClr')
  if (prst !== undefined) return PRESET[prst.getAttribute('val') ?? ''] ?? '#000000'
  const sys = child(el, A, 'sysClr')
  if (sys !== undefined) {
    const last = sys.getAttribute('lastClr')
    if (last !== null && last !== '') return `#${last}`
    return sys.getAttribute('val') === 'window' ? '#ffffff' : '#000000'
  }
  return undefined
}

/** Office 默认主题色 */
const SCHEME: Record<string, string> = {
  tx1: '#000000',
  dk1: '#000000',
  bg1: '#ffffff',
  lt1: '#ffffff',
  tx2: '#44546a',
  dk2: '#44546a',
  bg2: '#e7e6e6',
  lt2: '#e7e6e6',
  accent1: '#4472c4',
  accent2: '#ed7d31',
  accent3: '#a5a5a5',
  accent4: '#ffc000',
  accent5: '#5b9bd5',
  accent6: '#70ad47'
}

const PRESET: Record<string, string> = { black: '#000000', white: '#ffffff', red: '#ff0000', blue: '#0000ff', green: '#008000' }

// ---------------- 文本框 ----------------

function textBox(wsp: Element, w: number, h: number): string {
  const content = descendants(wsp, W, 'txbxContent')[0]
  if (content === undefined) return ''
  const bodyPr = child(wsp, WPS, 'bodyPr')
  const lIns = Number(bodyPr?.getAttribute('lIns') ?? 91440)
  const tIns = Number(bodyPr?.getAttribute('tIns') ?? 45720)
  const rIns = Number(bodyPr?.getAttribute('rIns') ?? 91440)
  const bIns = Number(bodyPr?.getAttribute('bIns') ?? 45720)
  const anchor = bodyPr?.getAttribute('anchor') ?? 't'
  // 竖排文字（eaVert：汉字直立；vert / vert270 等：整体旋转）：按竖排显示，列宽为文本框的高度
  const vert = bodyPr?.getAttribute('vert') ?? 'horz'
  const vertical = vert !== 'horz'
  // 文字按文本框宽度自动折行（与 Word 相同）；wrap="none" 时不折行
  const wrap = bodyPr?.getAttribute('wrap') !== 'none'

  const paragraphs: Array<{ runs: TextRun[]; size: number; align: string }> = []
  for (const p of descendants(content, W, 'p')) {
    const pPr = child(p, W, 'pPr')
    const align = attr(pPr && child(pPr, W, 'jc'), W, 'val') ?? 'left'
    const defaultSize = sizeOf(pPr && child(pPr, W, 'rPr'))
    const runs: TextRun[] = []
    let maxSize = 0
    for (const node of allDescendants(p)) {
      if (node.namespaceURI === W && node.localName === 'r' && !isInsideMath(node)) {
        const rPr = child(node, W, 'rPr')
        const text = children(node, W, 't').map((t) => t.textContent ?? '').join('')
        if (text === '') continue
        const size = sizeOf(rPr) ?? defaultSize ?? DEFAULT_SIZE_HALF_PT
        maxSize = Math.max(maxSize, size)
        runs.push({
          text,
          size,
          o: {
            italic: attr(rPr && child(rPr, W, 'i'), W, 'val') !== '0' && rPr !== undefined && child(rPr, W, 'i') !== undefined,
            bold: rPr !== undefined && child(rPr, W, 'b') !== undefined && attr(child(rPr, W, 'b'), W, 'val') !== '0',
            script: attr(rPr && child(rPr, W, 'vertAlign'), W, 'val'),
            color: attr(rPr && child(rPr, W, 'color'), W, 'val')
          }
        })
      } else if (node.namespaceURI === M && node.localName === 'oMath') {
        // 文本框中的公式：按文字显示，字母用斜体
        const size = defaultSize ?? DEFAULT_SIZE_HALF_PT
        maxSize = Math.max(maxSize, size)
        for (const r of descendants(node, M, 'r')) {
          const text = descendants(r, M, 't').map((t) => t.textContent ?? '').join('')
          const inSub = r.parentNode !== null && (r.parentNode as Element).localName === 'sub'
          const inSup = r.parentNode !== null && (r.parentNode as Element).localName === 'sup'
          runs.push({ text, size, o: { italic: /[A-Za-z]/.test(text), script: inSub ? 'subscript' : inSup ? 'superscript' : undefined } })
        }
      }
    }
    paragraphs.push({ runs, size: maxSize || defaultSize || DEFAULT_SIZE_HALF_PT, align })
  }
  if (paragraphs.every((p) => p.runs.length === 0)) return ''

  // 竖排时“行”沿竖直方向排，可用长度为文本框的高度
  const lineLength = vertical ? h - tIns - bIns : w - lIns - rIns
  const lines: Array<{ runs: TextRun[]; size: number; align: string }> = []
  for (const p of paragraphs) {
    const wrapped = wrap && lineLength > 0 ? wrapRuns(p.runs, lineLength / EMU_PER_PT) : [p.runs]
    for (const runs of wrapped) lines.push({ runs, size: p.size, align: p.align })
  }

  const lineHeights = lines.map((l) => (l.size / 2) * EMU_PER_PT * 1.25)
  const total = lineHeights.reduce((a, b) => a + b, 0)
  let out = ''
  if (!vertical) {
    const avail = h - tIns - bIns
    let y = tIns + (anchor === 'ctr' ? (avail - total) / 2 : anchor === 'b' ? avail - total : 0)
    lines.forEach((line, i) => {
      const lh = lineHeights[i]!
      y += lh
      if (line.runs.length === 0) return
      const x = line.align === 'center' ? w / 2 : line.align === 'right' ? w - rIns : lIns
      const anchorAttr = line.align === 'center' ? 'middle' : line.align === 'right' ? 'end' : 'start'
      out += `<text x="${pt(x)}" y="${pt(y - lh * 0.22)}" text-anchor="${anchorAttr}" font-family="'Times New Roman', SimSun, serif">${line.runs.map((r) => tspan(r.text, r.size, r.o)).join('')}</text>`
    })
  } else {
    // 竖排：列从右往左排；anchor 的 t / ctr / b 对应列在水平方向靠右 / 居中 / 靠左
    const avail = w - lIns - rIns
    let x = w - rIns - (anchor === 'ctr' ? (avail - total) / 2 : anchor === 'b' ? avail - total : 0)
    lines.forEach((line, i) => {
      const lh = lineHeights[i]!
      const cx = x - lh / 2
      x -= lh
      if (line.runs.length === 0) return
      const y = line.align === 'center' ? h / 2 : line.align === 'right' ? h - bIns : tIns
      const anchorAttr = line.align === 'center' ? 'middle' : line.align === 'right' ? 'end' : 'start'
      out += `<text x="${pt(cx)}" y="${pt(y)}" writing-mode="vertical-rl" text-anchor="${anchorAttr}" font-family="'Times New Roman', SimSun, serif">${line.runs.map((r) => tspan(r.text, r.size, r.o)).join('')}</text>`
    })
  }
  // 文字以“磅”为单位书写再整体放大：浏览器对字号有上限，直接用 EMU（9 磅 = 114300）会被截断成小点
  return out === '' ? '' : `<g transform="scale(${EMU_PER_PT})">${out}</g>`
}

interface TextRun {
  text: string
  /** 半磅 */
  size: number
  o: { italic?: boolean; bold?: boolean; script?: string | undefined; color?: string | undefined }
}

/** 估算字符宽度（磅）：汉字、全角符号为一个字号，英文按 Times New Roman 的大致字宽 */
function charWidth(ch: string, sizePt: number): number {
  const c = ch.codePointAt(0)!
  if (c >= 0x2e80 || (c >= 0x2010 && c <= 0x206f && c !== 0x2013 && c !== 0x2014)) return sizePt
  if (ch === ' ') return sizePt * 0.25
  if (/[il.,;:'!|ijt]/.test(ch)) return sizePt * 0.28
  if (/[mwMW]/.test(ch)) return sizePt * 0.85
  if (/[A-Z]/.test(ch)) return sizePt * 0.68
  return sizePt * 0.5
}

/** 不能出现在行首的标点（放回上一行末尾，与 Word 的中文换行规则相同） */
const NO_LINE_START = /^[，。、；：！？）》」』】〕’”%,.;:!?)\]}]$/

/**
 * 按可用宽度（磅）把一段文字折成多行：汉字之间都可以断开，英文单词、数字不拆开；
 * 单个单词比整行还宽时才拆开。
 */
export function wrapRuns(runs: TextRun[], widthPt: number): TextRun[][] {
  // 拆成不可再分的片段：一个汉字或标点，或一个英文单词（含其后的空格）
  const pieces: Array<{ run: number; text: string; width: number }> = []
  runs.forEach((r, ri) => {
    const sizePt = (r.size / 2) * (r.o.script === 'subscript' || r.o.script === 'superscript' ? 0.65 : 1)
    for (const m of r.text.matchAll(/[A-Za-z0-9\u0370-\u03ff′'.\-+=/]+ *|./gsu)) {
      const text = m[0]
      pieces.push({ run: ri, text, width: [...text].reduce((a, ch) => a + charWidth(ch, sizePt), 0) })
    }
  })
  const lines: Array<typeof pieces> = [[]]
  let used = 0
  for (const piece of pieces) {
    const line = lines[lines.length - 1]!
    const fits = used + piece.width <= widthPt + 0.01
    if (fits || line.length === 0 || NO_LINE_START.test(piece.text)) {
      line.push(piece)
      used += piece.width
    } else {
      lines.push([piece])
      used = piece.width
    }
  }
  // 片段按原来的格式合并回 tspan
  return lines.map((line) => {
    const out: TextRun[] = []
    for (const piece of line) {
      const last = out[out.length - 1]
      if (last !== undefined && (last as TextRun & { _i?: number })._i === piece.run) last.text += piece.text
      else out.push(Object.assign({ ...runs[piece.run]!, text: piece.text }, { _i: piece.run }))
    }
    // 行末空格不显示
    if (out.length > 0) out[out.length - 1]!.text = out[out.length - 1]!.text.replace(/ +$/, '')
    return out.map(({ text, size, o }) => ({ text, size, o }))
  })
}

function tspan(
  text: string,
  sizeHalfPt: number,
  o: { italic?: boolean; bold?: boolean; script?: string | undefined; color?: string | undefined }
): string {
  const size = sizeHalfPt / 2 // 磅，见 textBox 中的说明
  const script = o.script === 'subscript' || o.script === 'superscript'
  const r2 = (n: number): number => Math.round(n * 100) / 100
  const attrs = [
    `font-size="${r2(script ? size * 0.65 : size)}"`,
    o.italic === true ? 'font-style="italic"' : '',
    o.bold === true ? 'font-weight="bold"' : '',
    o.color !== undefined && o.color !== 'auto' ? `fill="#${o.color}"` : '',
    o.script === 'subscript' ? `baseline-shift="${r2(-size * 0.2)}"` : o.script === 'superscript' ? `baseline-shift="${r2(size * 0.35)}"` : ''
  ]
    .filter(Boolean)
    .join(' ')
  return `<tspan ${attrs}>${escapeXml(text)}</tspan>`
}

/** EMU → 磅，保留两位小数 */
function pt(emu: number): number {
  return Math.round((emu / EMU_PER_PT) * 100) / 100
}

function sizeOf(rPr: Element | undefined): number | undefined {
  const v = attr(rPr && child(rPr, W, 'sz'), W, 'val')
  return v === undefined ? undefined : Number(v)
}

/** 文档顺序的全部后代元素（xmldom 的 getElementsByTagNameNS 不支持通配符） */
function allDescendants(el: Element): Element[] {
  const out: Element[] = []
  const walk = (e: Element): void => {
    for (const c of children(e)) {
      out.push(c)
      walk(c)
    }
  }
  walk(el)
  return out
}

function isInsideMath(el: Element): boolean {
  for (let p = el.parentNode as Element | null; p !== null; p = p.parentNode as Element | null) {
    if (p.namespaceURI === M) return true
  }
  return false
}

// ---------------- 图片 ----------------

/** 组合中的图片，支持 srcRect 裁剪 */
function picture(pic: Element, ctx: Ctx, map: CoordMap): string {
  const blip = descendants(pic, A, 'blip')[0]
  const rid = blip?.getAttributeNS(R_NS, 'embed')
  const img = rid ? ctx.resolveImage(rid) : undefined
  const spPr = child(pic, PIC, 'spPr')
  const xfrm = spPr && child(spPr, A, 'xfrm')
  if (img === undefined || xfrm === undefined) return ''
  const rawOff = point(child(xfrm, A, 'off'))
  const rawExt = size(child(xfrm, A, 'ext'))
  const box = {
    x: (rawOff.x - map.chOffX) * map.scaleX,
    y: (rawOff.y - map.chOffY) * map.scaleY,
    cx: rawExt.cx * map.scaleX,
    cy: rawExt.cy * map.scaleY
  }
  const src = descendants(pic, A, 'srcRect')[0]
  const crop = (k: string): number => Number(src?.getAttribute(k) ?? 0) / 100000
  const l = crop('l')
  const t = crop('t')
  const r = crop('r')
  const b = crop('b')
  // 用嵌套 SVG 的 viewBox 实现裁剪：图片按 1×1 拉伸，viewBox 只取保留的部分
  const href = `data:${img.mime};base64,${img.base64}`
  const hasTransform =
    Number(xfrm.getAttribute('rot') ?? 0) !== 0 || xfrm.getAttribute('flipH') === '1' || xfrm.getAttribute('flipV') === '1'
  const viewBox = `${l} ${t} ${Math.max(0.0001, 1 - l - r)} ${Math.max(0.0001, 1 - t - b)}`
  const imgTag = `<image x="0" y="0" width="1" height="1" preserveAspectRatio="none" href="${href}" xlink:href="${href}"/>`
  if (hasTransform) {
    return (
      `<g transform="${shapeTransform(xfrm, box)}">` +
      `<svg x="0" y="0" width="${box.cx}" height="${box.cy}" viewBox="${viewBox}" preserveAspectRatio="none">${imgTag}</svg>` +
      `</g>`
    )
  }
  return `<svg x="${box.x}" y="${box.y}" width="${box.cx}" height="${box.cy}" viewBox="${viewBox}" preserveAspectRatio="none">${imgTag}</svg>`
}

// ---------------- 工具 ----------------

function point(el: Element | undefined): { x: number; y: number } {
  return { x: Number(el?.getAttribute('x') ?? 0), y: Number(el?.getAttribute('y') ?? 0) }
}

function size(el: Element | undefined): { cx: number; cy: number } {
  return { cx: Number(el?.getAttribute('cx') ?? 0), cy: Number(el?.getAttribute('cy') ?? 0) }
}
