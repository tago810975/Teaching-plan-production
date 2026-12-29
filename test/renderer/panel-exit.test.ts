import { setImmediate } from 'node:timers/promises'
import { DOMImplementation } from '@xmldom/xmldom'
import { StrictMode, createElement, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { panelExitRef, usePanelExit } from '../../src/renderer/src/theme/motion'

afterEach(async () => {
  // React 的调度器仍会在本轮提交后读取 window。
  await setImmediate()
  vi.unstubAllGlobals()
})

// 使用真实 React DOM 提交和 StrictMode 重挂载。xmldom 提供节点树，补齐布局和动画接口。
function browser() {
  const doc = new DOMImplementation().createDocument('http://www.w3.org/1999/xhtml', 'html', null)
  const body = doc.createElement('body')
  doc.documentElement!.appendChild(body)
  const exits: Array<Pick<CSSStyleDeclaration, 'left' | 'top' | 'width' | 'height'>> = []
  const dataset = { theme: 'noir', fxOff: '' }
  const create = doc.createElement.bind(doc)
  Object.assign(doc.documentElement!, { dataset })
  Object.assign(body, { append: (el: HTMLElement) => {
    if (el.className === 'panel-exit') exits.push({ ...el.style })
  } })
  Object.assign(doc, {
    body, hasFocus: () => true, addEventListener: vi.fn(),
    createElement(name: string) {
      const el = create(name)
      return Object.assign(el, {
        style: {}, addEventListener: vi.fn(), closest: () => null,
        getAnimations: () => [], remove: vi.fn(),
        getBoundingClientRect: () => el.getAttribute('data-placed') === 'yes'
          ? { x: 113.5, y: 64, width: 612, height: 282 }
          : { x: 435, y: 235, width: 600, height: 240 }
      })
    }
  })
  const container = doc.createElement('div')
  body.appendChild(container)
  vi.stubGlobal('document', doc)
  vi.stubGlobal('window', { document: doc, HTMLIFrameElement: class {}, matchMedia: () => ({ matches: false }) })
  return { container: container as unknown as HTMLElement, dataset, exits }
}

describe('面板真实卸载与 StrictMode', () => {
  it.each(['QuickPopover', 'AddMenu', 'dialog'])('%s 启动和重新定位没有离场板，卸载后只按最后位置播放一次', async kind => {
    const { container, exits } = browser()
    const root = createRoot(container)
    const setup = vi.fn()
    function HookPanel() {
      const ref = useRef<HTMLElement>(null)
      usePanelExit(ref)
      const [placed, setPlaced] = useState(false)
      useLayoutEffect(() => { setup(); setPlaced(true) }, [])
      return createElement(kind === 'dialog' ? 'dialog' : 'div', { ref, 'data-placed': placed ? 'yes' : 'no' })
    }
    const attach = (el: HTMLElement | null) => {
      if (el) setup()
      return panelExitRef(el)
    }
    const child = kind === 'AddMenu'
      ? createElement('div', { ref: attach, 'data-placed': 'yes' })
      : createElement(HookPanel)
    flushSync(() => root.render(createElement(StrictMode, null, child)))
    await Promise.resolve()
    expect(setup).toHaveBeenCalledTimes(2)
    const opened = exits.slice()
    root.unmount()
    await Promise.resolve()
    expect(opened).toEqual([])
    expect(exits).toEqual([{ left: '113.5px', top: '64px', width: '612px', height: '282px' }])
  })

  it('同一节点重绑并在本次提交卸载，只保留最后的快照', async () => {
    const { container, exits } = browser()
    panelExitRef(container)!()
    container.setAttribute('data-placed', 'yes')
    panelExitRef(container)!()
    container.parentNode!.removeChild(container)
    await Promise.resolve()
    expect(exits).toEqual([{ left: '113.5px', top: '64px', width: '612px', height: '282px' }])
  })

  it('提交结束前仍连接、关闭动效或换肤时丢弃快照', async () => {
    for (const mode of ['connected', 'off', 'theme']) {
      const { container, exits, dataset } = browser()
      panelExitRef(container)!()
      if (mode !== 'connected') container.parentNode!.removeChild(container)
      if (mode === 'off') dataset.fxOff = 'popin'
      if (mode === 'theme') dataset.theme = 'tide'
      await Promise.resolve()
      expect(exits).toEqual([])
    }
  })
})
