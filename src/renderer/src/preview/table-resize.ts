import { createContext, type PointerEvent as ReactPointerEvent } from 'react'
import type { EditorAction } from '../state/store'
import { previewZoom } from './FigureImage'

export type TableResizeHandler = (change: Extract<EditorAction, { type: 'set-table-widths' | 'set-table-row-height' }>) => void
export const TableResizeContext = createContext<TableResizeHandler | null>(null)

// CSS 96 px = 72 pt = 1440 twip。预览页另有 transform 缩放。
export const pixelsToTwip = (px: number, zoom: number): number => Math.round((px * 15) / zoom)

/** 拖动只改局部预览，松手才写回一次；取消或窗口失焦时丢弃草稿。 */
export function trackTableDrag(
  e: ReactPointerEvent<HTMLSpanElement>,
  axis: 'row' | 'col',
  move: (deltaTwip: number) => void,
  finish: (commit: boolean) => void
): void {
  if (e.button !== 0 || !e.isPrimary) return
  e.preventDefault()
  e.stopPropagation()
  const handle = e.currentTarget
  const zoom = previewZoom(handle)
  const coord = axis === 'row' ? 'clientY' : 'clientX'
  const origin = e[coord]
  const pointerId = e.pointerId
  const controller = new AbortController()
  const options = { signal: controller.signal }
  const className = axis === 'row' ? 'is-resizing-row' : 'is-resizing'
  const end = (commit: boolean): void => {
    controller.abort()
    document.body.classList.remove(className)
    finish(commit)
  }
  handle.setPointerCapture(pointerId)
  document.body.classList.add(className)
  window.addEventListener('pointermove', (ev) => {
    if (ev.pointerId === pointerId) move(pixelsToTwip(ev[coord] - origin, zoom))
  }, options)
  window.addEventListener('pointerup', (ev) => {
    if (ev.pointerId === pointerId) end(true)
  }, options)
  window.addEventListener('pointercancel', (ev) => {
    if (ev.pointerId === pointerId) end(false)
  }, options)
  window.addEventListener('blur', () => end(false), options)
}
