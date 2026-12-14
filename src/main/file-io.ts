/** 路径比较和 JSON 读取。模板错误需上报，只有设置与最近记录允许回退。 */
import { readFile } from 'node:fs/promises'
import { isAbsolute, relative, resolve } from 'node:path'

/** 仅用于路径比较，不改变真实文件名。 */
export function pathKey(path: string): string {
  const absolute = resolve(path)
  return process.platform === 'win32' ? absolute.toLowerCase() : absolute
}

export function isInsideDir(filePath: string, dir: string): boolean {
  const rel = relative(pathKey(dir), pathKey(filePath))
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
}

export async function readJsonFile<T = unknown>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, 'utf8')) as T
}

export async function readJsonOrDefault<T>(path: string, fallback: T): Promise<T> {
  try {
    return await readJsonFile<T>(path)
  } catch {
    return fallback
  }
}
