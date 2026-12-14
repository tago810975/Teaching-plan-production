import type { DocIR } from '../../document/ir'
import type { HeaderImage } from '../../model/types'
import { extForMime } from '../../project-file/format'
import { descendants, NS, parseXml, serializeXml, type Element } from '../../xml/dom'
import { type ExportContext, readText } from './context'
import { IMAGE_REL, WORD_IMAGE_MIMES } from './images'

const { w: W, wp: WP, a: A, r: R } = NS

export async function writeHeaders(ctx: ExportContext, ir: DocIR): Promise<void> {
  const headerPaths = Object.keys(ctx.zip.files).filter((p) => /^word\/header\d+\.xml$/.test(p))
  for (const path of headerPaths) {
    const relsPath = path.replace('word/', 'word/_rels/') + '.rels'
    const headerDoc = parseXml(await readText(ctx.zip, path))
    const root = headerDoc.documentElement as Element
    const relsXml = (await ctx.zip.file(relsPath)?.async('string')) ?? `<Relationships xmlns="${NS.rel}"></Relationships>`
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
      const asset = ctx.assets[img.assetId]
      if (asset === undefined || !WORD_IMAGE_MIMES.has(asset.mime)) {
        removeEnclosingRun(holder)
        continue
      }
      const ext = extForMime(asset.mime)
      ctx.usedExtensions.add(ext)
      const target = `media/tp-header-${name.slice(3)}.${ext}`
      ctx.zip.file(`word/${target}`, asset.data)
      const rid = `rIdTpH${++ctx.relCounter}`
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
        if (!(await isMediaReferencedElsewhere(ctx, target, relsPath))) ctx.zip.remove(`word/${target}`)
      }
    }

    ctx.zip.file(path, xml)
    ctx.zip.file(relsPath, serializeXml(relsDoc))
  }
}

async function isMediaReferencedElsewhere(ctx: ExportContext, target: string, exceptRels: string): Promise<boolean> {
  for (const p of Object.keys(ctx.zip.files)) {
    if (!p.endsWith('.rels') || p === exceptRels) continue
    if ((await ctx.zip.file(p)!.async('string')).includes(`"${target}"`)) return true
  }
  return false
}

function removeEnclosingRun(node: Element): void {
  let el: Element | null = node
  while (el !== null && !(el.namespaceURI === W && el.localName === 'r')) el = el.parentNode as Element | null
  const target = el ?? node
  target.parentNode?.removeChild(target)
}
