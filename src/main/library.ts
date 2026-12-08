/**
 * 教学案库：首页列出的所有教学案。
 *
 * - 库目录：默认“文档/教学案”，新建的教学案保存在这里；首页自动扫描其中的 .tplan 文件。
 * - 最近打开：库目录之外打开过的教学案也会记录下来，一并显示在首页。
 *
 * 设置与记录保存在用户数据目录（Windows 下为 %APPDATA%/<应用名>）。
 */
import { app } from 'electron'
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, parse, relative, resolve } from 'node:path'
import { compileBookBundles } from '@core/model/compile-book'
import { createEmptyBundle } from '@core/model/factory'
import { decodeSummary } from '@core/project-file/codec'
import { PROJECT_FILE_EXTENSION } from '@core/project-file/format'
import { withTemplateDefaults } from '@core/template/defaults'
import type { ProjectBundle, Asset, Block } from '@core/model/types'
import type { CompileBookRequest, GroupFileItem, HomeOrganization, LibraryListing, OpenedProject, ProjectListItem, SaveExtractedProjectRequest } from '@shared/ipc'
import {
  removePathFromOrganization,
  renamePathInOrganization,
  sanitizeHomeOrganization
} from '@shared/home-groups'
import { describeGroupFiles } from './files'
import { isProjectFilePath, readProjectFile, sanitizeFileName, writeProjectFile } from './project-io'
import { readTemplateDefaults } from './template-io'
import { getPreset, isBuiltinPreset, layoutFromPreset, presetLayoutDefaultsSchema, type PresetLayoutDefaults } from '@core/presets'
import { sanitizeSchemes, type OptionStopScheme } from '@core/model/option-stop-schemes'
import { DEFAULT_THEME, isThemeId, sanitizeEffectsOff, type ThemeEffectsOff, type ThemeId } from '@shared/themes'
import { sanitizeShortcuts, type ShortcutMap } from '@shared/shortcuts'
import { clampPreviewZoom } from '@shared/shortcuts'

const MAX_RECENT = 30
/** 扫描库目录时的最大子目录深度（库目录本身为 0） */
const MAX_SCAN_DEPTH = 2

interface Settings {
  libraryDir?: string
  /** 安装程序写入的教学案库路径（用于区分“在软件设置中修改”与“重新安装时改选”） */
  installedLibraryDir?: string
  /** 导入（从 Word 新建）时默认使用的格式预设 */
  defaultPresetId?: string
  /** 导出 Word 时是否默认勾选“知识点重点难点汇总” */
  exportPointsByDefault?: boolean
  /** 公式中的字母用正体（不倾斜）；不设时为是 */
  mathUpright?: boolean
  /** 用户保存的选项间距方案 */
  optionStopSchemes?: unknown
  /** 界面配色主题 */
  theme?: string
  /** 风格主题中关掉的动效 */
  themeEffectsOff?: unknown
  /** 内置格式预设的自定义版式覆盖（用户从学案“版式设置”保存到内置预设时记录） */
  builtinPresetOverrides?: unknown
  /** 首页左侧栏：常用目录（挂载）与文档分组（虚拟分组） */
  homeOrganization?: unknown
  /** 自定义快捷键 */
  shortcuts?: unknown
  /** 默认预览缩放倍数 */
  defaultPreviewZoom?: number
}

interface RecentEntry {
  filePath: string
  openedAt: string
}

const settingsPath = (): string => join(app.getPath('userData'), 'settings.json')
const recentPath = (): string => join(app.getPath('userData'), 'recent.json')

async function readJsonFile<T>(path: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T
  } catch {
    return fallback
  }
}

/** 读取设置中的一项（供其他模块记录各自的设置，如文件对话框的位置） */
export async function readSettingsField(key: string): Promise<unknown> {
  const settings = await readJsonFile<Record<string, unknown>>(settingsPath(), {})
  return settings[key]
}

/** 写入设置中的一项，其他设置不变 */
export async function writeSettingsField(key: string, value: unknown): Promise<void> {
  const settings = await readJsonFile<Record<string, unknown>>(settingsPath(), {})
  await mkdir(app.getPath('userData'), { recursive: true })
  await writeFile(settingsPath(), JSON.stringify({ ...settings, [key]: value }, null, 2))
}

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
  const settings = await readJsonFile<Settings>(settingsPath(), {})
  const installed = await readInstallerLibraryDir()
  let dir = settings.libraryDir
  if (installed !== null && (dir === undefined || settings.installedLibraryDir !== installed)) {
    dir = installed
    await mkdir(app.getPath('userData'), { recursive: true })
    await writeFile(settingsPath(), JSON.stringify({ ...settings, libraryDir: dir, installedLibraryDir: installed }, null, 2))
  }
  const resolved = dir ?? join(app.getPath('documents'), '教学案')
  await mkdir(resolved, { recursive: true })
  return resolved
}

export async function setLibraryDir(dir: string): Promise<void> {
  const settings = await readJsonFile<Settings>(settingsPath(), {})
  await writeFile(settingsPath(), JSON.stringify({ ...settings, libraryDir: dir }, null, 2))
}

// ---------- 默认格式预设 ----------

export async function getDefaultPresetId(): Promise<string> {
  const settings = await readJsonFile<Settings>(settingsPath(), {})
  // 设置中的预设已不存在（例如被移除）时回到默认预设
  return getPreset(settings.defaultPresetId).id
}

export async function setDefaultPresetId(presetId: string): Promise<void> {
  const settings = await readJsonFile<Settings>(settingsPath(), {})
  await writeFile(settingsPath(), JSON.stringify({ ...settings, defaultPresetId: getPreset(presetId).id }, null, 2))
}

// ---------- 选项间距方案 ----------

export async function getOptionStopSchemes(): Promise<OptionStopScheme[]> {
  const settings = await readJsonFile<Settings>(settingsPath(), {})
  return sanitizeSchemes(settings.optionStopSchemes)
}

/** 保存并返回整理后的方案列表 */
export async function setOptionStopSchemes(schemes: unknown): Promise<OptionStopScheme[]> {
  const clean = sanitizeSchemes(schemes)
  const settings = await readJsonFile<Settings>(settingsPath(), {})
  await writeFile(settingsPath(), JSON.stringify({ ...settings, optionStopSchemes: clean }, null, 2))
  return clean
}

// ---------- 内置预设的版式覆盖 ----------

function sanitizeBuiltinOverrides(raw: unknown): Record<string, PresetLayoutDefaults> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {}
  const out: Record<string, PresetLayoutDefaults> = {}
  for (const [id, v] of Object.entries(raw)) {
    if (!isBuiltinPreset(id)) continue
    const parsed = presetLayoutDefaultsSchema.safeParse(v)
    if (parsed.success) out[id] = parsed.data
  }
  return out
}

export async function getBuiltinPresetOverrides(): Promise<Record<string, PresetLayoutDefaults>> {
  const settings = await readJsonFile<Settings>(settingsPath(), {})
  return sanitizeBuiltinOverrides(settings.builtinPresetOverrides)
}

export async function setBuiltinPresetOverride(presetId: string, layout: PresetLayoutDefaults): Promise<Record<string, PresetLayoutDefaults>> {
  if (!isBuiltinPreset(presetId)) throw new Error(`“${presetId}”不是内置预设`)
  const parsed = presetLayoutDefaultsSchema.parse(layout)
  const settings = await readJsonFile<Settings>(settingsPath(), {})
  const next = { ...sanitizeBuiltinOverrides(settings.builtinPresetOverrides), [presetId]: parsed }
  await mkdir(app.getPath('userData'), { recursive: true })
  await writeFile(settingsPath(), JSON.stringify({ ...settings, builtinPresetOverrides: next }, null, 2))
  return next
}

export async function clearBuiltinPresetOverride(presetId: string): Promise<Record<string, PresetLayoutDefaults>> {
  const settings = await readJsonFile<Settings>(settingsPath(), {})
  const next = { ...sanitizeBuiltinOverrides(settings.builtinPresetOverrides) }
  delete next[presetId]
  await mkdir(app.getPath('userData'), { recursive: true })
  const { builtinPresetOverrides: _old, ...rest } = settings
  const updated = Object.keys(next).length > 0 ? { ...rest, builtinPresetOverrides: next } : rest
  await writeFile(settingsPath(), JSON.stringify(updated, null, 2))
  return next
}

// ---------- 最近打开 ----------

export async function addRecent(filePath: string): Promise<void> {
  const list = await readJsonFile<RecentEntry[]>(recentPath(), [])
  const key = normalize(filePath)
  const next = [
    { filePath, openedAt: new Date().toISOString() },
    ...list.filter((e) => normalize(e.filePath) !== key)
  ].slice(0, MAX_RECENT)
  await writeFile(recentPath(), JSON.stringify(next, null, 2))
  app.addRecentDocument(filePath)
}

export async function removeRecent(filePath: string): Promise<void> {
  const list = await readJsonFile<RecentEntry[]>(recentPath(), [])
  const key = normalize(filePath)
  await writeFile(recentPath(), JSON.stringify(list.filter((e) => normalize(e.filePath) !== key), null, 2))
}

/** 文件改名后，最近打开中的记录跟着改 */
export async function renameRecent(from: string, to: string): Promise<void> {
  const list = await readJsonFile<RecentEntry[]>(recentPath(), [])
  const key = normalize(from)
  await writeFile(recentPath(), JSON.stringify(list.map((e) => (normalize(e.filePath) === key ? { ...e, filePath: to } : e)), null, 2))
}

// ---------- 列表 ----------

export async function listProjects(): Promise<LibraryListing> {
  const libraryDir = await getLibraryDir()
  const recent = await readJsonFile<RecentEntry[]>(recentPath(), [])
  const openedAt = new Map(recent.map((e) => [normalize(e.filePath), e.openedAt]))

  const paths = new Map<string, string>()
  for (const p of await scanDir(libraryDir, 0)) paths.set(normalize(p), p)
  for (const e of recent) if (!paths.has(normalize(e.filePath))) paths.set(normalize(e.filePath), e.filePath)

  const items = await Promise.all(
    [...paths.entries()].map(([key, filePath]) => describe(filePath, libraryDir, openedAt.get(key)))
  )
  return { libraryDir, items }
}

async function describe(filePath: string, libraryDir: string, openedAt?: string): Promise<ProjectListItem> {
  const inLibrary = isInside(filePath, libraryDir)
  const base = { filePath, inLibrary, ...(openedAt !== undefined ? { openedAt } : {}) }
  let info
  try {
    info = await stat(filePath)
  } catch {
    return { ...base, status: 'missing' }
  }
  try {
    const bytes = await readFile(filePath)
    const summary = await decodeSummary(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength))
    return { ...base, status: 'ok', summary, modifiedAt: info.mtime.toISOString(), sizeBytes: info.size }
  } catch (err) {
    return {
      ...base,
      status: 'error',
      error: err instanceof Error ? err.message : String(err),
      modifiedAt: info.mtime.toISOString()
    }
  }
}

async function scanDir(dir: string, depth: number): Promise<string[]> {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const found: string[] = []
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue // 跳过隐藏文件与保存时的临时文件
    if (depth === 0 && entry.isDirectory() && entry.name === '模板') continue // 用户模板文件夹（user-templates.ts），不是教学案
    const full = join(dir, entry.name)
    if (entry.isFile() && isProjectFilePath(entry.name)) found.push(full)
    else if (entry.isDirectory() && depth < MAX_SCAN_DEPTH) found.push(...(await scanDir(full, depth + 1)))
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

// ---------- 工具 ----------

/** Windows 路径不区分大小写 */
function normalize(p: string): string {
  const r = resolve(p)
  return process.platform === 'win32' ? r.toLowerCase() : r
}

function isInside(filePath: string, dir: string): boolean {
  const rel = relative(normalize(dir), normalize(filePath))
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
}

/** 导出 Word 时是否默认勾选“知识点重点难点汇总”（默认不勾） */
export async function getExportPointsDefault(): Promise<boolean> {
  const settings = await readJsonFile<Settings>(settingsPath(), {})
  return settings.exportPointsByDefault === true
}

export async function setExportPointsDefault(on: boolean): Promise<void> {
  const settings = await readJsonFile<Settings>(settingsPath(), {})
  await writeFile(settingsPath(), JSON.stringify({ ...settings, exportPointsByDefault: on }, null, 2))
}

/** 界面配色主题（未设置或已不存在时为默认主题） */
export async function getTheme(): Promise<ThemeId> {
  const settings = await readJsonFile<Settings>(settingsPath(), {})
  return isThemeId(settings.theme) ? settings.theme : DEFAULT_THEME
}

export async function setTheme(id: ThemeId): Promise<void> {
  if (!isThemeId(id)) return
  const settings = await readJsonFile<Settings>(settingsPath(), {})
  await writeFile(settingsPath(), JSON.stringify({ ...settings, theme: id }, null, 2))
}

/** 公式中的字母是否用正体（不倾斜）：预览与导出都按它；默认是 */
export async function getMathUpright(): Promise<boolean> {
  const settings = await readJsonFile<Settings>(settingsPath(), {})
  return settings.mathUpright !== false
}

export async function setMathUpright(on: boolean): Promise<void> {
  const settings = await readJsonFile<Settings>(settingsPath(), {})
  await writeFile(settingsPath(), JSON.stringify({ ...settings, mathUpright: on }, null, 2))
}

/** 风格主题中关掉的动效 */
export async function getThemeEffectsOff(): Promise<ThemeEffectsOff> {
  const settings = await readJsonFile<Settings>(settingsPath(), {})
  return sanitizeEffectsOff(settings.themeEffectsOff)
}

export async function setThemeEffectsOff(value: unknown): Promise<void> {
  const settings = await readJsonFile<Settings>(settingsPath(), {})
  await writeFile(settingsPath(), JSON.stringify({ ...settings, themeEffectsOff: sanitizeEffectsOff(value) }, null, 2))
}

/** 自定义快捷键 */
export async function getShortcuts(): Promise<ShortcutMap> {
  const settings = await readJsonFile<Settings>(settingsPath(), {})
  return sanitizeShortcuts(settings.shortcuts)
}

export async function setShortcuts(raw: unknown): Promise<ShortcutMap> {
  const clean = sanitizeShortcuts(raw)
  const settings = await readJsonFile<Settings>(settingsPath(), {})
  await mkdir(app.getPath('userData'), { recursive: true })
  await writeFile(settingsPath(), JSON.stringify({ ...settings, shortcuts: clean }, null, 2))
  return clean
}

/** 默认预览缩放倍数（1 = 100% 自适应窗口） */
export async function getDefaultPreviewZoom(): Promise<number> {
  const settings = await readJsonFile<Settings>(settingsPath(), {})
  return clampPreviewZoom(typeof settings.defaultPreviewZoom === 'number' ? settings.defaultPreviewZoom : 1)
}

export async function setDefaultPreviewZoom(factor: unknown): Promise<number> {
  const clean = clampPreviewZoom(typeof factor === 'number' ? factor : 1)
  const settings = await readJsonFile<Settings>(settingsPath(), {})
  await mkdir(app.getPath('userData'), { recursive: true })
  await writeFile(settingsPath(), JSON.stringify({ ...settings, defaultPreviewZoom: clean }, null, 2))
  return clean
}

// ---------- 首页常用目录与文档分组 ----------

export async function getHomeOrganization(): Promise<HomeOrganization> {
  const settings = await readJsonFile<Settings>(settingsPath(), {})
  return sanitizeHomeOrganization(settings.homeOrganization)
}

export async function setHomeOrganization(raw: unknown): Promise<HomeOrganization> {
  const clean = sanitizeHomeOrganization(raw)
  const settings = await readJsonFile<Settings>(settingsPath(), {})
  await mkdir(app.getPath('userData'), { recursive: true })
  await writeFile(settingsPath(), JSON.stringify({ ...settings, homeOrganization: clean }, null, 2))
  return clean
}

export async function renameInHomeOrganization(from: string, to: string): Promise<void> {
  const current = await getHomeOrganization()
  const { org, changed } = renamePathInOrganization(current, from, to)
  if (changed) await setHomeOrganization(org)
}

export async function removeFromHomeOrganization(filePath: string): Promise<void> {
  const current = await getHomeOrganization()
  const { org, changed } = removePathFromOrganization(current, filePath)
  if (changed) await setHomeOrganization(org)
}

export async function listGroupFiles(filePaths: string[]): Promise<GroupFileItem[]> {
  return describeGroupFiles(filePaths, await getLibraryDir())
}
