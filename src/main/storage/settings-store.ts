import { app } from 'electron'
import { join } from 'node:path'
import { createJsonStore } from './json-store'

interface Settings {
  libraryDir?: string
  /** 安装程序写入的教学案库路径（用于区分“在软件设置中修改”与“重新安装时改选”） */
  installedLibraryDir?: string
  /** 导入（从 Word 新建）时默认使用的格式预设 */
  defaultPresetId?: string
  /** 从 Word 文档新建教学案时的默认生成位置（教学案库 / Word 文档同目录） */
  docxCreateDirMode?: 'library' | 'same-dir'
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
  /** 对话框与工程导出位置，读取时由 dialog-dirs 校验。 */
  dialogDirs?: unknown
  exportDirs?: unknown
  /** 外置题库（DLC）目录 */
  kbDir?: string
}

const store = createJsonStore<Settings & Record<string, unknown>>(() => join(app.getPath('userData'), 'settings.json'), () => ({}))
export const readSettings = store.read
export const updateSettings = store.update

export async function readSettingsField(key: string): Promise<unknown> {
  return (await readSettings())[key]
}

export async function writeSettingsField<K extends string>(key: K, value: K extends keyof Settings ? Settings[K] : unknown): Promise<void> {
  await updateSettings(current => ({ ...current, [key]: value }))
}
