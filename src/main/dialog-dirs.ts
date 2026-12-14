/**
 * 文件对话框默认打开的位置（仿照 Word、WPS 等常用软件）：每类对话框记住上次所在的文件夹，重启后仍有效。
 *
 * - 教学案（打开、另存为）：上次打开或保存教学案的文件夹；没有时为教学案库；
 * - Word 题目文档、图片：上次选文件的文件夹；两者没有记录时互相借用（老师常把同一套题的 Word 与截图放在一起），再没有时为“下载”；
 * - 模板：上次导入或导出模板的文件夹；没有时为桌面；
 * - 导出 Word：这份教学案上次导出到的文件夹；没有时为教学案所在文件夹（未保存的用上次导出的文件夹，再没有时为教学案库）。
 * 记住的文件夹已不存在（删除、U 盘拔出）时按上面的顺序往后退。记录保存在 settings.json 的 dialogDirs、exportDirs 中。
 */
import { app } from 'electron'
import { stat } from 'node:fs/promises'
import { dirname } from 'node:path'
import { getLibraryDir } from './library'
import { readSettingsField, updateSettings } from './storage/settings-store'

export type DialogKind = 'project' | 'word' | 'image' | 'template' | 'export'

/** 每份教学案记住的导出文件夹，最多保留这么多条 */
const MAX_EXPORT_DIRS = 200

const isDir = async (p: string | undefined): Promise<boolean> => {
  if (p === undefined || p === '') return false
  try {
    return (await stat(p)).isDirectory()
  } catch {
    return false
  }
}

function directories(value: unknown): Record<string, string> {
  return typeof value === 'object' && value !== null ? value as Record<string, string> : {}
}

async function firstExisting(candidates: Array<string | undefined | (() => Promise<string>)>): Promise<string> {
  for (const c of candidates) {
    const p = typeof c === 'function' ? await c() : c
    if (await isDir(p)) return p!
  }
  return app.getPath('documents')
}

/** 对话框默认打开的文件夹 */
export async function dialogDir(kind: DialogKind): Promise<string> {
  const dirs = directories(await readSettingsField('dialogDirs'))
  switch (kind) {
    case 'project':
      return firstExisting([dirs.project, getLibraryDir])
    case 'word':
      return firstExisting([dirs.word, dirs.image, app.getPath('downloads')])
    case 'image':
      return firstExisting([dirs.image, dirs.word, app.getPath('downloads')])
    case 'template':
      return firstExisting([dirs.template, app.getPath('desktop')])
    case 'export':
      return firstExisting([dirs.export, getLibraryDir])
  }
}

/** 记住这次选的位置（传文件路径时取其所在文件夹） */
export async function rememberDialogDir(kind: DialogKind, path: string, isFile = true): Promise<void> {
  if (path === '') return
  const dir = isFile ? dirname(path) : path
  await updateSettings(current => {
    const dirs = directories(current.dialogDirs)
    return dirs[kind] === dir ? current : { ...current, dialogDirs: { ...dirs, [kind]: dir } }
  })
}

/** 导出 Word 的默认文件夹 */
export async function defaultExportDir(projectPath: string | null): Promise<string> {
  if (projectPath === null) return dialogDir('export')
  const dirs = directories(await readSettingsField('exportDirs'))
  return firstExisting([dirs[projectPath], dirname(projectPath), () => dialogDir('export')])
}

/** 导出成功后记住：这份教学案导出到哪里，以及最近一次导出的文件夹 */
export async function rememberExportDir(projectPath: string | null, dir: string): Promise<void> {
  // 全局导出位置与工程专属位置一次写入，避免两个同时完成的导出互相覆盖。
  await updateSettings(current => {
    const dirs = directories(current.dialogDirs)
    const next = dir === '' || dirs.export === dir ? current : { ...current, dialogDirs: { ...dirs, export: dir } }
    if (projectPath === null) return next
    const map = directories(current.exportDirs)
    if (map[projectPath] === dir) return next
    const { [projectPath]: _old, ...rest } = map
    const entries = [...Object.entries(rest), [projectPath, dir] as const].slice(-MAX_EXPORT_DIRS)
    return { ...next, exportDirs: Object.fromEntries(entries) }
  })
}
