/**
 * 预览窗格中心放大与滚轮缩放/横向平移的纯函数计算。
 */

export interface ViewportZoomSnapshot {
  zoom: number
  zoomFactor: number
  scrollWidth: number
  scrollHeight: number
  scrollLeft: number
  scrollTop: number
  clientWidth: number
  clientHeight: number
  padTop: number
  padBottom: number
}

export function computeCenteredZoomScroll(
  prev: ViewportZoomSnapshot | null,
  next: ViewportZoomSnapshot,
  reset = false
): { scrollLeft: number; scrollTop: number } {
  const maxScrollLeft = Math.max(0, next.scrollWidth - next.clientWidth)
  // 打开文档时没有上一次缩放可供参照。只对齐纸张的水平中心，不改变阅读高度。
  if (prev === null || prev.clientWidth === 0 || prev.scrollHeight === 0) {
    return { scrollLeft: maxScrollLeft / 2, scrollTop: next.scrollTop }
  }
  if (prev.zoomFactor === next.zoomFactor) {
    const resize = prev.clientWidth !== next.clientWidth || prev.scrollWidth !== next.scrollWidth
    return { scrollLeft: reset || resize ? maxScrollLeft / 2 : next.scrollLeft, scrollTop: next.scrollTop }
  }

  const scaleRatio = prev.zoom > 0 && next.zoom > 0 ? next.zoom / prev.zoom : 1

  // 水平方向：页面列在 .preview-pages 中居中排布，中心始终位于 scrollWidth / 2
  const prevCenterOffsetX = prev.scrollLeft + prev.clientWidth / 2 - prev.scrollWidth / 2
  const rawScrollLeft = next.scrollWidth / 2 + prevCenterOffsetX * scaleRatio - next.clientWidth / 2
  const scrollLeft = reset ? maxScrollLeft / 2 : Math.min(maxScrollLeft, Math.max(0, rawScrollLeft))

  // 垂直方向：保持视口中心点在正文页面堆栈中的相对比例不变
  const prevContentHeight = Math.max(1, prev.scrollHeight - prev.padTop - prev.padBottom)
  const nextContentHeight = Math.max(1, next.scrollHeight - next.padTop - next.padBottom)
  const fracY = (prev.scrollTop + prev.clientHeight / 2 - prev.padTop) / prevContentHeight
  const rawScrollTop = next.padTop + fracY * nextContentHeight - next.clientHeight / 2
  const maxScrollTop = Math.max(0, next.scrollHeight - next.clientHeight)
  const scrollTop = Math.min(maxScrollTop, Math.max(0, rawScrollTop))

  return {
    scrollLeft: Number.isFinite(scrollLeft) ? scrollLeft : 0,
    scrollTop: Number.isFinite(scrollTop) ? scrollTop : 0
  }
}

export function normalizeWheelDelta(delta: number, deltaMode: number, pageSize: number): number {
  if (!Number.isFinite(delta)) return 0
  if (deltaMode === 1) return delta * 32
  if (deltaMode === 2) return delta * Math.max(100, pageSize)
  return delta
}

export const ALT_WHEEL_PAN_SCALE = 0.5

export function computeAltWheelPanDelta(
  e: { deltaX: number; deltaY: number; deltaMode: number },
  clientWidth: number
): number {
  const dominant = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX
  return normalizeWheelDelta(dominant, e.deltaMode, clientWidth) * ALT_WHEEL_PAN_SCALE
}
