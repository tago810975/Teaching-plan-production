/**
 * 首页的本地文件浏览与文件操作：列出文件夹（子文件夹、教学案、Word 文档）、磁盘、重命名。
 * 不依赖 Electron，便于测试；删除（移到回收站）在 ipc/files.ts 中用 shell.trashItem 完成。
 */
import { access, readdir, rename, rm, stat } from 'node:fs/promises'
import { basename, dirname, extname, join, parse, resolve } from 'node:path'
import { isInsideDir } from './file-io'
import { errorMessage } from './errors'
import { mapFileList } from './storage/listing'
import type { FolderEntry, FolderListing, GroupFileItem, ProjectListItem } from '@shared/ipc'
import { readProjectFile, readProjectSummary, writeProjectFile } from './project-io'

/** 不显示的系统文件夹 */
const HIDDEN = new Set(['$recycle.bin', 'system volume information', '$windows.~bt', '$windows.~ws', 'recovery', 'config.msi', 'msocache', 'node_modules'])

export function kindOf(name: string): FolderEntry['kind'] | null {
  const ext = extname(name).toLowerCase()
  if (ext === '.tplan') return 'project'
  // ~$ 开头的是 Word 打开文件时的临时文件
  if (ext === '.docx' && !name.startsWith('~$')) return 'docx'
  return null
}

const collator = new Intl.Collator('zh-CN', { numeric: true })

async function visibleEntries(dir: string) {
  const entries = await readdir(dir, { withFileTypes: true })
  return entries.filter(d => !d.name.startsWith('.') && !HIDDEN.has(d.name.toLowerCase()))
}

export async function listFolder(dir: string): Promise<FolderListing> {
  const abs = resolve(dir)
  const dirents = await visibleEntries(abs)
  const rows = await mapFileList(dirents, async (d): Promise<FolderEntry | null> => {
    const name = d.name
    const path = join(abs, name)
    if (d.isDirectory()) return { name, path, kind: 'folder' }
    const kind = d.isFile() ? kindOf(name) : null
    if (kind === null) return null
    let info
    try {
      info = await stat(path, { bigint: true })
    } catch {
      return null
    }
    const base: FolderEntry = { name, path, kind, modifiedAt: info.mtime.toISOString(), sizeBytes: Number(info.size) }
    if (kind === 'project') {
      try {
        base.summary = await readProjectSummary(path, info)
      } catch (err) {
        base.error = errorMessage(err)
      }
    }
    return base
  })
  const entries = rows.filter(entry => entry !== null)
  // 文件夹在前，再按名称（中文按拼音）排序
  entries.sort((a, b) => (a.kind === 'folder') !== (b.kind === 'folder') ? (a.kind === 'folder' ? -1 : 1) : collator.compare(a.name, b.name))
  const parent = dirname(abs)
  return { dir: abs, parent: parent === abs ? null : parent, entries }
}

/** 只列出子文件夹，避免展开目录树时读取工程文件。 */
export async function listSubfolders(dir: string): Promise<Array<{ name: string; path: string }>> {
  try {
    const abs = resolve(dir)
    const entries = await visibleEntries(abs)
    return entries.filter(d => d.isDirectory())
      .map(({ name }) => ({ name, path: join(abs, name) }))
      .sort((a, b) => collator.compare(a.name, b.name))
  } catch {
    return []
  }
}

/** 本机磁盘：Windows 下为存在的盘符（C:\ D:\ …），其他系统为根目录 */
export async function listDrives(platform: string = process.platform): Promise<string[]> {
  if (platform !== 'win32') return ['/']
  const letters = 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('')
  const found = await Promise.all(
    letters.map(async (l) => {
      try {
        await access(`${l}:\\`)
        return `${l}:\\`
      } catch {
        return null
      }
    })
  )
  return found.filter((d): d is string => d !== null)
}

/** 新文件名（不含扩展名）的问题；没有问题时返回 null */
export function fileNameProblem(stem: string): string | null {
  const s = stem.trim()
  if (s === '') return '请输入名称'
  if (/[\\/:*?"<>|]/.test(s)) return '名称中不能有 \\ / : * ? " < > | 这些符号'
  if (/[. ]$/.test(s)) return '名称不能以句点或空格结尾'
  if (s.length > 120) return '名称太长'
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(s)) return '这个名称是系统保留的，请换一个'
  return null
}

/**
 * 重命名文件，返回新路径。教学案（.tplan）同时把文件中的名称改成新名称（首页、编辑页显示的名称），
 * 读不出内容时只改文件名。目标已存在（不只是大小写不同）时报错。
 */
export async function renameEntry(filePath: string, newStem: string, appVersion: string): Promise<string> {
  const problem = fileNameProblem(newStem)
  if (problem !== null) throw new Error(problem)
  const stem = newStem.trim()
  const { dir, ext } = parse(filePath)
  const target = join(dir, stem + ext)
  const sameFile = target.toLowerCase() === filePath.toLowerCase()
  if (!sameFile && (await exists(target))) throw new Error(`同一文件夹中已有“${basename(target)}”`)
  if (ext.toLowerCase() === '.tplan') {
    let bundle
    try {
      bundle = await readProjectFile(filePath)
    } catch {
      bundle = null
    }
    if (bundle !== null) {
      bundle.project.meta = { ...bundle.project.meta, title: stem, updatedAt: new Date().toISOString() }
      if (sameFile) {
        // 只改大小写或只改名称：先写回原文件，再改名
        await writeProjectFile(filePath, bundle, appVersion)
        if (target !== filePath) await rename(filePath, target)
      } else {
        await writeProjectFile(target, bundle, appVersion)
        await rm(filePath)
      }
      return target
    }
  }
  if (target !== filePath) await rename(filePath, target)
  return target
}

async function exists(p: string): Promise<boolean> {
  try {
    await access(p)
    return true
  } catch {
    return false
  }
}

/** 教学案库与虚拟分组均保留缺失记录。本地目录浏览则跳过 stat 失败的条目。 */
export async function describeProjectFile(filePath: string, libraryDir: string): Promise<ProjectListItem> {
  const base = { filePath, inLibrary: isInsideDir(filePath, libraryDir) }
  let info
  try {
    info = await stat(filePath, { bigint: true })
  } catch {
    return { ...base, status: 'missing' }
  }
  const modifiedAt = info.mtime.toISOString()
  try {
    const summary = await readProjectSummary(filePath, info)
    return { ...base, status: 'ok', summary, modifiedAt, sizeBytes: Number(info.size) }
  } catch (err) {
    return { ...base, status: 'error', error: errorMessage(err), modifiedAt }
  }
}

/** 按分组原顺序返回。Word 只读取文件属性。 */
export async function describeGroupFiles(filePaths: string[], libraryDir: string): Promise<GroupFileItem[]> {
  return mapFileList(filePaths, async (filePath): Promise<GroupFileItem> => {
    if (kindOf(basename(filePath)) !== 'docx') {
      const item = await describeProjectFile(filePath, libraryDir)
      return { ...item, kind: 'project' }
    }
    const base = { filePath, kind: 'docx' as const, inLibrary: isInsideDir(filePath, libraryDir) }
    try {
      const info = await stat(filePath)
      return { ...base, status: 'ok', modifiedAt: info.mtime.toISOString(), sizeBytes: info.size }
    } catch {
      return { ...base, status: 'missing' }
    }
  })
}
