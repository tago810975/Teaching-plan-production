import type JSZip from 'jszip'
import { descendants, NS, parseXml, type Element } from '../../xml/dom'

/** 关系 ID 只在所属部件内有效，正文、编号、批注可以使用相同的 ID。 */
export async function readRelationships(zip: JSZip, part: 'document' | 'numbering' | 'comments') {
  const rels = new Map<string, string>()
  let themeTarget: string | undefined
  const xml = await zip.file(`word/_rels/${part}.xml.rels`)?.async('string')
  if (xml === undefined) return { rels, themeTarget }
  for (const rel of descendants(parseXml(xml).documentElement as Element, NS.rel, 'Relationship')) {
    const id = rel.getAttribute('Id')
    const target = rel.getAttribute('Target')
    if (id !== null && target !== null) rels.set(id, target)
    if (target && rel.getAttribute('Type') === `${NS.r}/theme` && rel.getAttribute('TargetMode') !== 'External') {
      themeTarget = target
    }
  }
  return { rels, themeTarget }
}
