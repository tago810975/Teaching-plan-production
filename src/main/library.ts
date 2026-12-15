/**
 * 教学案库：首页列出的所有教学案。
 *
 * - 库目录：默认“文档/教学案”，新建的教学案保存在这里；首页自动扫描其中的 .tplan 文件。
 * - 最近打开：库目录之外打开过的教学案也会记录下来，一并显示在首页。
 *
 * 设置与记录保存在用户数据目录（Windows 下为 %APPDATA%/<应用名>）。
 */
import { app } from 'electron'
import { mkdir, readdir, readFile, stat } from 'node:fs/promises'
import { dirname, join, parse } from 'node:path'
import { compileBookBundles } from '@core/model/compile-book'
import { createEmptyBundle } from '@core/model/factory'
import { PROJECT_FILE_EXTENSION } from '@core/project-file/format'
import { withTemplateDefaults } from '@core/template/defaults'
import type { ProjectBundle, Asset, Block } from '@core/model/types'
import type { CompileBookRequest, GroupFileItem, LibraryListing, OpenedProject, SaveExtractedProjectRequest } from '@shared/ipc'
import { getPreset, layoutFromPreset } from '@core/presets'
import { pathKey } from './file-io'
import { mapFileList } from './storage/listing'
import { describeGroupFiles, describeProjectFile } from './files'
import { isProjectFilePath, readProjectFile, sanitizeFileName, writeProjectFile } from './project-io'
import { readTemplateDefaults } from './template-io'
import { isKbFile } from './kb-dlc'
import { getKbDir } from './settings'
import { readSettings, updateSettings, writeSettingsField } from './storage/settings-store'
import { addRecent, readRecent } from './storage/recent-store'

// 保留原有调用入口，存储实现不依赖教学案库扫描和工程创建。
export { readSettingsField, writeSettingsField } from './storage/settings-store'
export { addRecent, removeRecent, renameRecent } from './storage/recent-store'
export * from './settings'

/** 扫描库目录时的最大子目录深度（库目录本身为 0） */
const MAX_SCAN_DEPTH = 2

// ---------- 库目录 ----------

async function readInstallerLibraryDir(): Promise<string | null> {
  if (!app.isPackaged) return null
  try {
    const raw = await readFile(join(process.resourcesPath, 'installer-library-dir.txt'), 'utf16le')
    const dir = raw.replace(/^\uFEFF/, '').trim()
    return dir !== '' ? dir : null
  } catch {
    return null
  }
}

export async function getLibraryDir(): Promise<string> {
  const installed = await readInstallerLibraryDir()
  // 判断安装目录是否变化和写回需基于同一份设置。
  const settings = installed === null ? await readSettings() : await updateSettings(current => {
    if (current.libraryDir !== undefined && current.installedLibraryDir === installed) return current
    return { ...current, libraryDir: installed, installedLibraryDir: installed }
  })
  const dir = settings.libraryDir ?? join(app.getPath('documents'), '教学案')
  await mkdir(dir, { recursive: true })
  return dir
}

export async function setLibraryDir(dir: string): Promise<void> {
  await writeSettingsField('libraryDir', dir)
}

// ---------- 列表 ----------

export async function listProjects(): Promise<LibraryListing> {
  const [libraryDir, kbDir, recent] = await Promise.all([getLibraryDir(), getKbDir(), readRecent()])
  const openedAt = new Map(recent.map((e) => [pathKey(e.filePath), e.openedAt]))

  const paths = new Map<string, string>()
  for (const p of await scanDir(libraryDir, 0, kbDir)) paths.set(pathKey(p), p)
  for (const e of recent) {
    if (isKbFile(e.filePath, kbDir)) continue
    const key = pathKey(e.filePath)
    if (!paths.has(key)) paths.set(key, e.filePath)
  }

  const items = await mapFileList([...paths], async ([key, filePath]) => {
    const item = await describeProjectFile(filePath, libraryDir)
    const lastOpened = openedAt.get(key)
    return lastOpened === undefined ? item : { ...item, openedAt: lastOpened }
  })
  return { libraryDir, items }
}

async function scanDir(dir: string, depth: number, kbDir: string | null = null): Promise<string[]> {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const found: string[] = []
  const kbKey = kbDir !== null ? pathKey(kbDir) : null
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue // 跳过隐藏文件与保存时的临时文件
    if (depth === 0 && entry.isDirectory() && entry.name === '模板') continue // 用户模板文件夹（user-templates.ts），不是教学案
    const full = join(dir, entry.name)
    if (kbKey !== null && pathKey(full) === kbKey) continue // 外置题库目录单独管理，不混入教学案库
    if (entry.isFile() && isProjectFilePath(entry.name)) found.push(full)
    else if (entry.isDirectory() && depth < MAX_SCAN_DEPTH) found.push(...(await scanDir(full, depth + 1, kbDir)))
  }
  return found
}

// ---------- 新建 ----------

export async function createProject(
  title: string,
  dir: string | null,
  templateId: string,
  content?: { blocks: Block[]; assets: Record<string, Asset> },
  presetId?: string,
  /** 写入前再调整（如从墨案导入时设置页眉右侧文字与难度显示） */
  adjust?: (bundle: ProjectBundle) => void
): Promise<OpenedProject> {
  const targetDir = dir ?? (await getLibraryDir())
  await mkdir(targetDir, { recursive: true })
  const filePath = await uniquePath(targetDir, sanitizeFileName(title))

  const defaults = await readTemplateDefaults(templateId, presetId)
  const bundle = withTemplateDefaults(createEmptyBundle(), defaults)
  bundle.project.meta.title = title.trim() === '' ? '未命名教学案' : title.trim()
  bundle.project.templateId = templateId
  const preset = getPreset(presetId)
  bundle.project.presetId = preset.id
  bundle.project.layout = layoutFromPreset(preset)
  // 预设规定的页眉左侧文字（如知识点手册为“物理知识单”）
  if (preset.header.left !== undefined) bundle.project.header = { ...bundle.project.header, left: preset.header.left }
  if (content !== undefined) {
    bundle.project.blocks = content.blocks
    bundle.assets = { ...bundle.assets, ...content.assets }
  }
  adjust?.(bundle)

  await writeProjectFile(filePath, bundle, app.getVersion())
  await addRecent(filePath)
  return { filePath, bundle }
}

/** 将多份教学案合订成册，保存为新工程文件并加入最近打开 */
export async function compileBookProjects(req: CompileBookRequest): Promise<OpenedProject> {
  if (!Array.isArray(req.filePaths) || req.filePaths.length === 0) {
    throw new Error('请至少选择一份教学案。')
  }
  const sources = await Promise.all(
    req.filePaths.map(async (fp) => {
      const bundle = await readProjectFile(fp)
      const fallbackTitle = parse(fp).name
      const title = bundle.project.meta.title.trim() || fallbackTitle
      return { title, bundle }
    })
  )
  const compiled = compileBookBundles(sources, req.options)
  const folder = req.dir !== undefined && req.dir !== null && req.dir.trim() !== '' ? req.dir : (dirname(req.filePaths[0]!) || (await getLibraryDir()))
  await mkdir(folder, { recursive: true })
  const filePath = await uniquePath(folder, sanitizeFileName(compiled.project.meta.title))
  await writeProjectFile(filePath, compiled, app.getVersion())
  await addRecent(filePath)
  return { filePath, bundle: compiled }
}

/** 保存提取出的独立作业册或知识梳理教学案并加入最近打开 */
export async function saveExtractedBundle(req: SaveExtractedProjectRequest): Promise<OpenedProject> {
  const folder = req.dir !== undefined && req.dir !== null && req.dir.trim() !== '' ? req.dir : await getLibraryDir()
  await mkdir(folder, { recursive: true })
  const title = req.bundle.project.meta.title.trim() || '提取教学案'
  const filePath = await uniquePath(folder, sanitizeFileName(title))
  await writeProjectFile(filePath, req.bundle, app.getVersion())
  await addRecent(filePath)
  return { filePath, bundle: req.bundle }
}

/** 同名文件已存在时依次尝试“名称 (2)”“名称 (3)”…… */
async function uniquePath(dir: string, name: string): Promise<string> {
  for (let i = 1; ; i++) {
    const candidate = join(dir, `${i === 1 ? name : `${name} (${i})`}.${PROJECT_FILE_EXTENSION}`)
    try {
      await stat(candidate)
    } catch {
      return candidate
    }
  }
}

export async function listGroupFiles(filePaths: string[]): Promise<GroupFileItem[]> {
  return describeGroupFiles(filePaths, await getLibraryDir())
}
