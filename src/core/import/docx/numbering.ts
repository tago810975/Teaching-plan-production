import { attr, child, children, descendants, NS, parseXml, type Element } from '../../xml/dom'
import type { DocxImage, ReadContext } from './context'
import { loadBulletImage } from './media'

const { w: W, r: R, a: A, v: V } = NS

export async function loadNumbering(ctx: ReadContext): Promise<void> {
  const numberingRels = new Map<string, string>()
  const numberingRelsXml = await ctx.zip.file('word/_rels/numbering.xml.rels')?.async('string')
  if (numberingRelsXml !== undefined) {
    for (const rel of descendants(parseXml(numberingRelsXml).documentElement as Element, NS.rel, 'Relationship')) {
      const id = rel.getAttribute('Id')
      const target = rel.getAttribute('Target')
      if (id !== null && target !== null) numberingRels.set(id, target)
    }
  }
  const numXml = await ctx.zip.file('word/numbering.xml')?.async('string')
  if (numXml !== undefined) {
    const numDoc = parseXml(numXml).documentElement as Element
    const picBullets = new Map<string, DocxImage>()
    for (const pb of children(numDoc, W, 'numPicBullet')) {
      const pbId = attr(pb, W, 'numPicBulletId')
      if (pbId === undefined) continue
      const imageData = descendants(pb, V, 'imagedata')[0]
      const blip = descendants(pb, A, 'blip')[0]
      const rid = imageData?.getAttributeNS(R, 'id') ?? blip?.getAttributeNS(R, 'embed') ?? blip?.getAttributeNS(R, 'link')
      const target = rid !== undefined && rid !== null ? numberingRels.get(rid) : undefined
      if (target === undefined) continue
      const bullet = await loadBulletImage(ctx, target)
      if (bullet !== undefined) picBullets.set(pbId, bullet)
    }
    const readLvl = (lvl: Element): { numFmt: string; lvlText: string; picBullet?: DocxImage } => {
      const numFmt = attr(child(lvl, W, 'numFmt'), W, 'val') ?? ''
      const lvlText = attr(child(lvl, W, 'lvlText'), W, 'val') ?? ''
      const pbId = attr(child(lvl, W, 'lvlPicBulletId'), W, 'val')
      const picBullet = pbId !== undefined ? picBullets.get(pbId) : undefined
      return { numFmt, lvlText, ...(picBullet !== undefined ? { picBullet } : {}) }
    }
    const abstracts = new Map<string, Map<number, { numFmt: string; lvlText: string; picBullet?: DocxImage }>>()
    for (const abs of children(numDoc, W, 'abstractNum')) {
      const absId = attr(abs, W, 'abstractNumId')
      if (absId === undefined) continue
      const levels = new Map<number, { numFmt: string; lvlText: string; picBullet?: DocxImage }>()
      for (const lvl of children(abs, W, 'lvl')) {
        const ilvl = Number(attr(lvl, W, 'ilvl') ?? 0)
        levels.set(ilvl, readLvl(lvl))
      }
      abstracts.set(absId, levels)
    }
    for (const num of children(numDoc, W, 'num')) {
      const numId = attr(num, W, 'numId')
      if (numId === undefined) continue
      const absId = attr(child(num, W, 'abstractNumId'), W, 'val')
      const base = absId !== undefined ? abstracts.get(absId) : undefined
      const levels = new Map<number, { numFmt: string; lvlText: string; picBullet?: DocxImage }>(base)
      for (const ov of children(num, W, 'lvlOverride')) {
        const lvl = child(ov, W, 'lvl')
        if (lvl === undefined) continue
        const ilvl = Number(attr(ov, W, 'ilvl') ?? attr(lvl, W, 'ilvl') ?? 0)
        levels.set(ilvl, readLvl(lvl))
      }
      ctx.numFormats.set(numId, levels)
    }
  }
}
