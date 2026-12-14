/**
 * 工程文件的磁盘读写。
 *
 * 保存采用“先写临时文件，再改名替换”的方式：写入中途断电或崩溃时，
 * 原文件保持完好，不会出现写了一半的损坏文件。
 */
import type { BigIntStats } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { extname, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { setImmediate } from 'node:timers/promises'
import { createProjectZip, decodeBundle, decodeSummary, PROJECT_ZIP_OPTIONS, type ProjectSummary } from '@core/project-file/codec'
import { PROJECT_FILE_EXTENSION } from '@core/project-file/format'
import type { ProjectBundle } from '@core/model/types'
import { sanitizeFileName } from '@shared/export-name'
import { pathKey } from './file-io'
import { writeAtomic } from './storage/atomic-file'

async function readProjectBytes(filePath: string): Promise<Uint8Array> {
  const bytes = await readFile(filePath)
  return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

export async function readProjectFile(filePath: string): Promise<ProjectBundle> {
  return decodeBundle(await readProjectBytes(filePath))
}

// 三种列表共用，按最近使用顺序淘汰。只保留摘要，不持有工程、ZIP 或图片。
const MAX_SUMMARIES = 2048
const summaries = new Map<string, { version: string; summary: Promise<ProjectSummary> }>()

export async function readProjectSummary(filePath: string, info?: BigIntStats): Promise<ProjectSummary> {
  const path = resolve(filePath)
  const key = pathKey(filePath)
  const file = info ?? await stat(path, { bigint: true })
  const version = [file.dev, file.ino, file.size, file.mtimeNs, file.ctimeNs, file.birthtimeNs].join(':')
  let entry = summaries.get(key)
  summaries.delete(key)
  if (entry?.version !== version) {
    entry = { version, summary: readProjectBytes(path).then(decodeSummary) }
  }
  summaries.set(key, entry)
  if (summaries.size > MAX_SUMMARIES) summaries.delete(summaries.keys().next().value!)
  try {
    return { ...await entry.summary }
  } catch (err) {
    // 失败可重试。旧读取晚于新版本失败时，不能清掉新版本。
    if (summaries.get(key) === entry) summaries.delete(key)
    throw err
  }
}

// JSZip 默认每 16 KiB 调度一次。大图改用 1 MiB 的视图，块间让出主线程。
function assetView(data: Uint8Array): Buffer | Readable {
  const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength)
  const chunk = 1024 * 1024
  if (bytes.length <= chunk) return bytes
  async function* parts() {
    for (let offset = 0; offset < bytes.length; offset += chunk) {
      yield bytes.subarray(offset, offset + chunk)
      await setImmediate()
    }
  }
  return Readable.from(parts())
}

export async function writeProjectFile(
  filePath: string,
  bundle: ProjectBundle,
  appVersion: string
): Promise<void> {
  // 让 JSZip 的 Node 输出直接复用图片的字节区间，不再拼出整份工程的副本。
  const zip = createProjectZip(bundle, { appVersion }, assetView)
  await writeAtomic(filePath, zip.generateNodeStream({ ...PROJECT_ZIP_OPTIONS }))
  summaries.delete(pathKey(filePath))
}

/** 补全工程文件扩展名 */
export function ensureProjectExtension(filePath: string): string {
  return extname(filePath).toLowerCase() === `.${PROJECT_FILE_EXTENSION}`
    ? filePath
    : `${filePath}.${PROJECT_FILE_EXTENSION}`
}

export function isProjectFilePath(arg: string): boolean {
  return extname(arg).toLowerCase() === `.${PROJECT_FILE_EXTENSION}`
}

/** 去掉 Windows / macOS 文件名中不允许的字符 */
export { sanitizeFileName }
