/**
 * 工程文件的磁盘读写。
 *
 * 保存采用“先写临时文件，再改名替换”的方式：写入中途断电或崩溃时，
 * 原文件保持完好，不会出现写了一半的损坏文件。
 */
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { decodeBundle, decodeSummary, encodeBundle, type ProjectSummary } from '@core/project-file/codec'
import { PROJECT_FILE_EXTENSION } from '@core/project-file/format'
import type { ProjectBundle } from '@core/model/types'
import { sanitizeFileName } from '@shared/export-name'
import { writeAtomic } from './storage/atomic-file'

async function readProjectBytes(filePath: string): Promise<Uint8Array> {
  const bytes = await readFile(filePath)
  return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

export async function readProjectFile(filePath: string): Promise<ProjectBundle> {
  return decodeBundle(await readProjectBytes(filePath))
}

export async function readProjectSummary(filePath: string): Promise<ProjectSummary> {
  return decodeSummary(await readProjectBytes(filePath))
}

export async function writeProjectFile(
  filePath: string,
  bundle: ProjectBundle,
  appVersion: string
): Promise<void> {
  const bytes = await encodeBundle(bundle, { appVersion })
  await writeAtomic(filePath, bytes)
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
