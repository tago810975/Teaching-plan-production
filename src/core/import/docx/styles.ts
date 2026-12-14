import type { ParagraphFormat } from '../../model/types'
import { attr, child, descendants, NS, parseXml, type Element } from '../../xml/dom'
import type { ReadContext } from './context'

const { w: W } = NS

export async function loadStyles(ctx: ReadContext): Promise<void> {
  const stylesXml = await ctx.zip.file('word/styles.xml')?.async('string')
  if (stylesXml !== undefined) {
    for (const style of descendants(parseXml(stylesXml).documentElement as Element, W, 'style')) {
      const id = attr(style, W, 'styleId')
      const name = attr(child(style, W, 'name'), W, 'val')
      if (id !== undefined && name !== undefined) ctx.styles.set(id, name)
      if (id !== undefined && style.getAttributeNS(W, 'type') !== 'character') {
        const pPr = child(style, W, 'pPr')
        const basedOn = attr(child(style, W, 'basedOn'), W, 'val')
        const np = pPr !== undefined ? child(pPr, W, 'numPr') : undefined
        const numId = np !== undefined ? attr(child(np, W, 'numId'), W, 'val') : undefined
        const ilvlRaw = np !== undefined ? attr(child(np, W, 'ilvl'), W, 'val') : undefined
        const numPr = np !== undefined ? { ...(numId !== undefined ? { numId } : {}), ...(ilvlRaw !== undefined ? { ilvl: Number(ilvlRaw) } : {}) } : undefined
        ctx.styleFormats.set(id, { format: paragraphFormat(pPr), ...(numPr !== undefined ? { numPr } : {}), ...(basedOn !== undefined ? { basedOn } : {}) })
      }
    }
  }
}

/** 样式（含继承）中的段落格式；越靠近的样式优先 */
export function styleFormat(ctx: ReadContext, styleId: string | undefined, depth = 0): ParagraphFormat {
  if (styleId === undefined || depth > 10) return {}
  const entry = ctx.styleFormats.get(styleId)
  if (entry === undefined) return {}
  return { ...styleFormat(ctx, entry.basedOn, depth + 1), ...entry.format }
}

/** 样式（含继承）中的自动编号定义 */
export function styleNum(ctx: ReadContext, styleId: string | undefined, depth = 0): { numId?: string; ilvl?: number } | undefined {
  if (styleId === undefined || depth > 10) return undefined
  const entry = ctx.styleFormats.get(styleId)
  if (entry === undefined) return undefined
  const parent = styleNum(ctx, entry.basedOn, depth + 1)
  if (parent === undefined && entry.numPr === undefined) return undefined
  return { ...parent, ...entry.numPr }
}

/**
 * 段落属性中的首行缩进与对齐。首行缩进优先取“字符”单位（firstLineChars，单位 1/100 字符），
 * 否则由 twip 换算（五号字一个字约 210 twip）；悬挂缩进视为没有首行缩进。
 */
export function paragraphFormat(pPr: Element | undefined): ParagraphFormat {
  const out: ParagraphFormat = {}
  if (pPr === undefined) return out
  const ind = child(pPr, W, 'ind')
  if (ind !== undefined) {
    const chars = attr(ind, W, 'firstLineChars')
    const twip = attr(ind, W, 'firstLine')
    const hanging = attr(ind, W, 'hanging') ?? attr(ind, W, 'hangingChars')
    // 字符单位为 0 时 Word 改用 twip 数值（WPS 常写成 firstLine="420" firstLineChars="0"）
    if (hanging !== undefined && Number(hanging) > 0) out.firstLineChars = 0
    else if (chars !== undefined && Number(chars) > 0) out.firstLineChars = Math.round(Number(chars) / 50) / 2
    else if (twip !== undefined) out.firstLineChars = Math.round((Number(twip) / 210) * 2) / 2
    else if (chars !== undefined) out.firstLineChars = 0
  }
  const jc = attr(child(pPr, W, 'jc'), W, 'val')
  if (jc === 'center') out.align = 'center'
  else if (jc === 'right' || jc === 'end') out.align = 'right'
  return out
}
