import type { Asset } from '../model/types'

/** 计算资源 ID（内容的 SHA-256 十六进制） */
export async function computeAssetId(data: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data as Uint8Array<ArrayBuffer>)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

export async function createAsset(data: Uint8Array, mime: string): Promise<Asset> {
  return { id: await computeAssetId(data), mime, data }
}
