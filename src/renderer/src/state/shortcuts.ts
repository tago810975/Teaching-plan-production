/**
 * 自定义快捷键状态管理：本机设置，首页“设置…”修改后立即在打开的编辑器标签页中生效。
 */
import { useSyncExternalStore } from 'react'
import { DEFAULT_SHORTCUTS, normalizeShortcutCombo, sanitizeShortcuts, type ShortcutActionId, type ShortcutMap } from '@shared/shortcuts'

let value: ShortcutMap = { ...DEFAULT_SHORTCUTS }
let loaded = false
const listeners = new Set<() => void>()

function emit(): void {
  listeners.forEach((l) => l())
}

function load(): void {
  if (loaded) return
  loaded = true
  if (typeof window === 'undefined' || typeof window.api?.getShortcuts !== 'function') return
  void window.api.getShortcuts().then((raw) => {
    value = sanitizeShortcuts(raw)
    emit()
  })
}

export function getShortcutsSnapshot(): ShortcutMap {
  return value
}

export function updateShortcut(action: ShortcutActionId, rawCombo: string): boolean {
  const normalized = normalizeShortcutCombo(rawCombo)
  if (normalized === null) return false
  const next = sanitizeShortcuts({ ...value, [action]: normalized })
  value = next
  emit()
  if (typeof window !== 'undefined' && typeof window.api?.setShortcuts === 'function') {
    void window.api.setShortcuts(next).then((saved) => {
      value = sanitizeShortcuts(saved)
      emit()
    })
  }
  return true
}

export function resetShortcuts(): void {
  const next: ShortcutMap = { ...DEFAULT_SHORTCUTS }
  value = next
  emit()
  if (typeof window !== 'undefined' && typeof window.api?.setShortcuts === 'function') {
    void window.api.setShortcuts(next).then((saved) => {
      value = sanitizeShortcuts(saved)
      emit()
    })
  }
}

export function useShortcuts(): ShortcutMap {
  load()
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => value,
    () => value
  )
}
