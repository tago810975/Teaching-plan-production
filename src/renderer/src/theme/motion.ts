import { useLayoutEffect, type RefObject } from 'react'
import type { ThemeId } from '@shared/themes'

export function isStage(theme: string | undefined): theme is Extract<ThemeId, 'noir' | 'tide'> {
  return theme === 'noir' || theme === 'tide'
}

export function canAnimate(effect: 'wipe' | 'popin'): boolean {
  const { theme, fxOff, reduceMotion } = document.documentElement.dataset
  return isStage(theme) && !fxOff?.split(' ').includes(effect) && reduceMotion !== 'true' &&
    !document.hidden && document.hasFocus() && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

// 只挂载独立装饰层，不克隆文档。子动画完成或取消时一起回收。
export function playLayer(
  parent: Pick<HTMLElement, 'append'>,
  className: 'tab-wipe' | 'panel-exit',
  { content, rect }: { content?: HTMLElement; rect?: DOMRect } = {}
): () => void {
  const layer = document.createElement('div')
  layer.className = className
  layer.setAttribute('aria-hidden', 'true')
  layer.inert = true
  if (rect) {
    Object.assign(layer.style, {
      left: rect.x + 'px', top: rect.y + 'px', width: rect.width + 'px', height: rect.height + 'px'
    })
  }
  if (content) layer.append(content)
  parent.append(layer)
  const remove = () => {
    layer.remove()
    // React 的 effect 会保留清理函数直到下一次切页，及时释放 SVG 和气泡。
    if (layer.firstChild) layer.replaceChildren()
  }
  const animations = layer.getAnimations({ subtree: true })
  if (animations.length === 0) remove()
  else void Promise.all(animations.map((a) => a.finished)).then(remove, remove)
  return remove
}

// 关闭立即交还焦点，只留下短暂的斜切色板，不保留表单、文档或事件处理器。
export function usePanelExit(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => panelExitRef(ref.current), [ref])
}

// StrictMode 会在同一次提交里清理并重新绑定同一节点。重新绑定时作废上次的快照。
const pendingExits = new WeakMap<HTMLElement, DOMRect>()

export function panelExitRef(el: HTMLElement | null): (() => void) | undefined {
  if (!el) return
  pendingExits.delete(el)
  return () => {
    if (!el.isConnected || !canAnimate('popin') || el.closest('.is-inactive')) return
    const theme = document.documentElement.dataset.theme
    const rect = el.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    pendingExits.set(el, rect)
    // 移除前才能读到当前动画帧的外框，等 React 提交结束后才能确认节点确实离开了 DOM。
    queueMicrotask(() => {
      if (pendingExits.get(el) !== rect) return
      pendingExits.delete(el)
      if (el.isConnected || document.documentElement.dataset.theme !== theme || !canAnimate('popin')) return
      playLayer(document.body, 'panel-exit', { rect })
    })
  }
}
