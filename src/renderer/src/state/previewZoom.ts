/**
 * 默认预览窗格放缩倍数：本机设置，首页“设置…”修改后对打开或未手动缩放的预览即时生效。
 */
import { useSyncExternalStore } from 'react'
import { clampPreviewZoom } from '@shared/shortcuts'

let value = 1
let loaded = false
const listeners = new Set<() => void>()

function emit(): void {
  listeners.forEach((l) => l())
}

function load(): void {
  if (loaded) return
  loaded = true
  if (typeof window === 'undefined' || typeof window.api?.getDefaultPreviewZoom !== 'function') return
  void window.api.getDefaultPreviewZoom().then((factor) => {
    value = clampPreviewZoom(factor)
    emit()
  })
}

export function setDefaultPreviewZoom(factor: number): void {
  const next = clampPreviewZoom(factor)
  value = next
  emit()
  if (typeof window !== 'undefined' && typeof window.api?.setDefaultPreviewZoom === 'function') {
    void window.api.setDefaultPreviewZoom(next).then((saved) => {
      value = clampPreviewZoom(saved)
      emit()
    })
  }
}

export function useDefaultPreviewZoom(): number {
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
