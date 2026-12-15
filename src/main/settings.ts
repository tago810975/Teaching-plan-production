import type { DocxCreateDirMode, HomeOrganization } from '@shared/ipc'
import { removePathFromOrganization, renamePathInOrganization, sanitizeHomeOrganization } from '@shared/home-groups'
import { getPreset, isBuiltinPreset, presetLayoutDefaultsSchema, type PresetLayoutDefaults } from '@core/presets'
import { sanitizeSchemes, type OptionStopScheme } from '@core/model/option-stop-schemes'
import { DEFAULT_THEME, isThemeId, sanitizeEffectsOff, type ThemeEffectsOff, type ThemeId } from '@shared/themes'
import { sanitizeShortcuts, type ShortcutMap, clampPreviewZoom } from '@shared/shortcuts'
import { readSettings, updateSettings, writeSettingsField } from './storage/settings-store'

// ---------- 默认格式预设 ----------

export async function getDefaultPresetId(): Promise<string> {
  const settings = await readSettings()
  // 设置中的预设已不存在（例如被移除）时回到默认预设
  return getPreset(settings.defaultPresetId).id
}

export async function setDefaultPresetId(presetId: string): Promise<void> {
  await writeSettingsField('defaultPresetId', getPreset(presetId).id)
}

/** 从 Word 文档新建教学案时的默认生成位置（默认保存到教学案库） */
export async function getDocxCreateDirMode(): Promise<DocxCreateDirMode> {
  const settings = await readSettings()
  return settings.docxCreateDirMode === 'same-dir' ? 'same-dir' : 'library'
}

export async function setDocxCreateDirMode(mode: unknown): Promise<void> {
  const clean: DocxCreateDirMode = mode === 'same-dir' ? 'same-dir' : 'library'
  await writeSettingsField('docxCreateDirMode', clean)
}

// ---------- 选项间距方案 ----------

export async function getOptionStopSchemes(): Promise<OptionStopScheme[]> {
  const settings = await readSettings()
  return sanitizeSchemes(settings.optionStopSchemes)
}

/** 保存并返回整理后的方案列表 */
export async function setOptionStopSchemes(schemes: unknown): Promise<OptionStopScheme[]> {
  const clean = sanitizeSchemes(schemes)
  await writeSettingsField('optionStopSchemes', clean)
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
  const settings = await readSettings()
  return sanitizeBuiltinOverrides(settings.builtinPresetOverrides)
}

export async function setBuiltinPresetOverride(presetId: string, layout: PresetLayoutDefaults): Promise<Record<string, PresetLayoutDefaults>> {
  if (!isBuiltinPreset(presetId)) throw new Error(`“${presetId}”不是内置预设`)
  const parsed = presetLayoutDefaultsSchema.parse(layout)
  const saved = await updateSettings(current => ({
    ...current,
    builtinPresetOverrides: { ...sanitizeBuiltinOverrides(current.builtinPresetOverrides), [presetId]: parsed }
  }))
  return sanitizeBuiltinOverrides(saved.builtinPresetOverrides)
}

export async function clearBuiltinPresetOverride(presetId: string): Promise<Record<string, PresetLayoutDefaults>> {
  const saved = await updateSettings(({ builtinPresetOverrides, ...rest }) => {
    const next = sanitizeBuiltinOverrides(builtinPresetOverrides)
    delete next[presetId]
    return Object.keys(next).length > 0 ? { ...rest, builtinPresetOverrides: next } : rest
  })
  return sanitizeBuiltinOverrides(saved.builtinPresetOverrides)
}

/** 导出 Word 时是否默认勾选“知识点重点难点汇总”（默认不勾） */
export async function getExportPointsDefault(): Promise<boolean> {
  const settings = await readSettings()
  return settings.exportPointsByDefault === true
}

export async function setExportPointsDefault(on: boolean): Promise<void> {
  await writeSettingsField('exportPointsByDefault', on)
}

/** 界面配色主题（未设置或已不存在时为默认主题） */
export async function getTheme(): Promise<ThemeId> {
  const settings = await readSettings()
  return isThemeId(settings.theme) ? settings.theme : DEFAULT_THEME
}

export async function setTheme(id: ThemeId): Promise<void> {
  if (!isThemeId(id)) return
  await writeSettingsField('theme', id)
}

/** 公式中的字母是否用正体（不倾斜）：预览与导出都按它；默认是 */
export async function getMathUpright(): Promise<boolean> {
  const settings = await readSettings()
  return settings.mathUpright !== false
}

export async function setMathUpright(on: boolean): Promise<void> {
  await writeSettingsField('mathUpright', on)
}

/** 风格主题中关掉的动效 */
export async function getThemeEffectsOff(): Promise<ThemeEffectsOff> {
  const settings = await readSettings()
  return sanitizeEffectsOff(settings.themeEffectsOff)
}

export async function setThemeEffectsOff(value: unknown): Promise<void> {
  await writeSettingsField('themeEffectsOff', sanitizeEffectsOff(value))
}

/** 自定义快捷键 */
export async function getShortcuts(): Promise<ShortcutMap> {
  const settings = await readSettings()
  return sanitizeShortcuts(settings.shortcuts)
}

export async function setShortcuts(raw: unknown): Promise<ShortcutMap> {
  const clean = sanitizeShortcuts(raw)
  await writeSettingsField('shortcuts', clean)
  return clean
}

/** 默认预览缩放倍数（1 = 100% 自适应窗口） */
export async function getDefaultPreviewZoom(): Promise<number> {
  const settings = await readSettings()
  return clampPreviewZoom(typeof settings.defaultPreviewZoom === 'number' ? settings.defaultPreviewZoom : 1)
}

export async function setDefaultPreviewZoom(factor: unknown): Promise<number> {
  const clean = clampPreviewZoom(typeof factor === 'number' ? factor : 1)
  await writeSettingsField('defaultPreviewZoom', clean)
  return clean
}

// ---------- 首页常用目录与文档分组 ----------

export async function getHomeOrganization(): Promise<HomeOrganization> {
  const settings = await readSettings()
  return sanitizeHomeOrganization(settings.homeOrganization)
}

export async function setHomeOrganization(raw: unknown): Promise<HomeOrganization> {
  const clean = sanitizeHomeOrganization(raw)
  await writeSettingsField('homeOrganization', clean)
  return clean
}

async function updateOrganization(change: (current: HomeOrganization) => { changed: boolean; org: HomeOrganization }): Promise<void> {
  await updateSettings(settings => {
    const { org, changed } = change(sanitizeHomeOrganization(settings.homeOrganization))
    return changed ? { ...settings, homeOrganization: sanitizeHomeOrganization(org) } : settings
  })
}

export function renameInHomeOrganization(from: string, to: string): Promise<void> {
  return updateOrganization(current => renamePathInOrganization(current, from, to))
}

export function removeFromHomeOrganization(filePath: string): Promise<void> {
  return updateOrganization(current => removePathFromOrganization(current, filePath))
}

// ---------- 外置题库 DLC ----------

export async function getKbDir(): Promise<string | null> {
  const settings = await readSettings()
  return typeof settings.kbDir === 'string' && settings.kbDir.trim() !== '' ? settings.kbDir.trim() : null
}

export async function setKbDir(dir: string | null): Promise<void> {
  await updateSettings(({ kbDir: _old, ...rest }) => {
    const clean = dir?.trim() ?? ''
    return clean === '' ? rest : { ...rest, kbDir: clean }
  })
}
