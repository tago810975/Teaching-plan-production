/**
 * 渲染进程的格式预设同步存储：
 * 启动、模板管理窗口修改、或从“版式设置”保存/覆盖预设后统一调用 applyTemplateCatalog，
 * 通知正在编辑的标签页（Editor / Inspector）即时重新读取 getPreset / allPresets。
 */
import { useSyncExternalStore } from 'react'
import { setBuiltinPresetOverrides, setUserPresets } from '@core/presets'
import type { TemplateCatalog } from '@shared/ipc'

let version = 0
const listeners = new Set<() => void>()

export function applyTemplateCatalog(catalog: TemplateCatalog): void {
  setUserPresets(catalog.presets)
  setBuiltinPresetOverrides(catalog.builtinOverrides ?? {})
  version += 1
  listeners.forEach((l) => l())
}

function subscribe(l: () => void): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function usePresetsVersion(): number {
  return useSyncExternalStore(subscribe, () => version)
}
