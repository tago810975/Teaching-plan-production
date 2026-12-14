import type { Asset } from '../../model/types'
import { createAsset } from '../../project-file/asset'
import { mimeForExt } from '../../project-file/format'
import { descendants, NS, type Element } from '../../xml/dom'
import { mathTypeToLatex } from '../mathtype'
import type { DocxImage, ReadContext } from './context'

const { r: R } = NS

/** 嵌入的 MathType 公式对象 → LaTeX；不是 MathType 或无法解析时返回 null */
export async function mathTypeLatex(ctx: ReadContext, object: Element): Promise<string | null> {
  const ole = descendants(object, NS.o, 'OLEObject')[0]
  const progId = ole?.getAttribute('ProgID') ?? ''
  if (ole === undefined || !/^Equation\.(DSMT|3)/i.test(progId)) return null
  const rid = ole.getAttributeNS(R, 'id')
  const target = rid === null ? undefined : ctx.rels.get(rid)
  if (target === undefined) return null
  const data = await ctx.zip.file(resolveTarget(target))?.async('uint8array')
  return data === undefined ? null : mathTypeToLatex(data)
}

async function loadImageAsset(ctx: ReadContext, target: string): Promise<Asset | undefined> {
  const path = resolveTarget(target)
  let asset = ctx.assetByTarget.get(path)
  if (asset === undefined) {
    const data = await ctx.zip.file(path)?.async('uint8array')
    if (data === undefined) return undefined
    const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase()
    if (ext === 'emf' || ext === 'wmf') ctx.counts.vectorImages += 1
    asset = await createAsset(data, mimeForExt(ext === 'jpeg' ? 'jpg' : ext))
    ctx.assetByTarget.set(path, asset)
    ctx.assets[asset.id] = asset
  }
  return asset
}

export async function loadBulletImage(ctx: ReadContext, target: string): Promise<DocxImage | undefined> {
  const asset = await loadImageAsset(ctx, target)
  if (asset === undefined) return undefined
  const { width, height } = imagePixelSize(asset.data) ?? { width: 1, height: 1 }
  const heightEmu = 228600 // 18 pt
  const widthEmu = Math.max(114300, Math.round((heightEmu * width) / Math.max(1, height)))
  return { assetId: asset.id, widthEmu, heightEmu }
}

export async function readImage(ctx: ReadContext, rid: string, widthEmu: number, heightEmu: number, description?: string): Promise<DocxImage | undefined> {
  const target = ctx.rels.get(rid)
  if (target === undefined) {
    ctx.counts.missingImages += 1
    return undefined
  }
  const asset = await loadImageAsset(ctx, target)
  if (asset === undefined) {
    ctx.counts.missingImages += 1
    return undefined
  }
  return {
    assetId: asset.id,
    widthEmu: widthEmu > 0 ? widthEmu : 1800000,
    heightEmu: heightEmu > 0 ? heightEmu : 1800000,
    ...(description !== undefined && description !== '' ? { description } : {})
  }
}

export function resolveTarget(target: string): string {
  if (target.startsWith('/')) return target.slice(1)
  const parts = `word/${target}`.split('/')
  const out: string[] = []
  for (const part of parts) {
    if (part === '..') out.pop()
    else if (part !== '.') out.push(part)
  }
  return out.join('/')
}

/** 读取 PNG / JPEG 的像素宽高，用于推算图片项目符号的宽高比 */
function imagePixelSize(data: Uint8Array): { width: number; height: number } | undefined {
  // PNG: 8-byte signature + IHDR chunk (width at 16..19, height at 20..23)
  if (data.length >= 24 && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
    const width = view.getUint32(16, false)
    const height = view.getUint32(20, false)
    if (width > 0 && height > 0) return { width, height }
  }
  // JPEG: scan SOF0..SOF3 markers
  if (data.length >= 4 && data[0] === 0xff && data[1] === 0xd8) {
    let i = 2
    while (i + 8 < data.length) {
      if (data[i] !== 0xff) break
      const marker = data[i + 1]!
      if (marker === 0xd9 || marker === 0xda) break
      const len = (data[i + 2]! << 8) | data[i + 3]!
      if (marker >= 0xc0 && marker <= 0xc3 && i + 9 <= data.length) {
        const height = (data[i + 5]! << 8) | data[i + 6]!
        const width = (data[i + 7]! << 8) | data[i + 8]!
        if (width > 0 && height > 0) return { width, height }
      }
      if (len < 2) break
      i += 2 + len
    }
  }
  return undefined
}
