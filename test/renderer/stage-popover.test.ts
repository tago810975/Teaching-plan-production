import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { playTabWipe, watchStageActivity } from '../../src/renderer/src/TabTransition'
import { themeInfo, type ThemeId } from '@shared/themes'

afterEach(() => vi.unstubAllGlobals())

// 只替代浏览器的事件、节点和动画完成信号，使用生产代码构建、挂载和清理水幕。
function scene(theme: ThemeId = 'tide') {
  let finish!: () => void
  let cancel!: () => void
  const finished = new Promise<void>((resolve, reject) => {
    finish = resolve
    cancel = () => reject(new Error('cancelled'))
  })
  const layers = new Set<Layer>()
  class Layer {
    className = ''
    innerHTML = ''
    inert = false
    style = { cssText: '' }
    children: Layer[] = []
    get firstChild() { return this.children[0] }
    append(child: Layer) { this.children.push(child) }
    replaceChildren() { this.children.length = 0 }
    remove() { layers.delete(this) }
    setAttribute = vi.fn()
    getAnimations() { return [{ finished }] }
  }
  const media = Object.assign(new EventTarget(), { matches: false })
  const dataset = { theme, fxOff: '' }
  const doc = Object.assign(new EventTarget(), {
    hidden: false,
    focused: true,
    hasFocus: () => doc.focused,
    documentElement: { dataset, toggleAttribute: vi.fn(), removeAttribute: vi.fn() },
    createElement: () => new Layer(),
    querySelector: (s: string) => s === '.app-shell-body' ? { append: (el: Layer) => layers.add(el) } : null,
    querySelectorAll: (s: string) => [...layers].filter(el => s.includes('.' + el.className))
  })
  const win = Object.assign(new EventTarget(), { innerWidth: 1280, innerHeight: 720, matchMedia: () => media })
  vi.stubGlobal('window', win)
  vi.stubGlobal('document', doc)
  return { layers, doc, win, media, dataset, finish, cancel }
}

describe('月潮入水与转场回收', () => {
  it.each(['finish', 'cancel', 'unmount'] as const)('%s 释放耳机、气泡和整层，清理可以重复执行', async reason => {
    const env = scene()
    const release = playTabWipe('tide')
    const layer = [...env.layers][0]!
    expect(layer.inert).toBe(true)
    expect(layer.firstChild?.className).toBe('tide-water')
    const parts = layer.firstChild!.children
    expect(parts.find(p => p.className === 'tide-dive-headphones')?.innerHTML).toContain('<svg')
    expect(parts.map(p => p.className)).toEqual(expect.arrayContaining(['tide-dive-veil', 'tide-dive-foam', 'tide-dive-bubble']))
    if (reason === 'unmount') release!()
    else env[reason]()
    await Promise.resolve()
    await Promise.resolve()
    expect(env.layers.size).toBe(0)
    expect(layer.children).toHaveLength(0)
    release!()
  })

  it.each(['blur', 'hidden', 'reduce'] as const)('%s 立即清除正在播放的转场，并阻止重新挂载', reason => {
    const { layers, doc, win, media } = scene()
    const cleanup = watchStageActivity()
    playTabWipe('tide')
    expect(layers.size).toBe(1)
    if (reason === 'blur') {
      doc.focused = false
      win.dispatchEvent(new Event('blur'))
    } else if (reason === 'hidden') {
      doc.hidden = true
      doc.dispatchEvent(new Event('visibilitychange'))
    } else {
      media.matches = true
      media.dispatchEvent(new Event('change'))
    }
    expect(layers.size).toBe(0)
    expect(playTabWipe('tide')).toBeUndefined()
    cleanup()
    doc.focused = true
    doc.hidden = media.matches = false
    const release = playTabWipe('tide')
    doc.hidden = true
    doc.dispatchEvent(new Event('visibilitychange'))
    expect(layers.size).toBe(1)
    release!()
  })

  it('关闭 wipe 不创建水幕，赤黑仅挂载斜幕，常规主题不挂载任何一层', () => {
    const { dataset, layers } = scene()
    dataset.fxOff = 'ground wipe'
    expect(playTabWipe('tide')).toBeUndefined()
    expect(themeInfo('tide').effects?.find(x => x.id === 'wipe')?.name).toContain('耳机入水')
    dataset.fxOff = ''
    dataset.theme = 'noir'
    const release = playTabWipe('noir')
    expect([...layers][0]!.children).toHaveLength(0)
    release!()
    dataset.theme = 'slate'
    expect(playTabWipe('slate')).toBeUndefined()
    expect(layers.size).toBe(0)
  })
})

describe('快捷菜单的布局与入场约束', () => {
  const css = readFileSync('src/renderer/src/styles/app.css', 'utf8')
  it('只允许内容区纵向滚动，表头独立于滚动区，关闭按钮贴右上角', () => {
    expect(css).toMatch(/& \.quick-menu-body\s*\{[^}]*min-height:\s*0;[^}]*overflow:\s*hidden auto;/)
    expect(css).not.toMatch(/\.quick-menu--stage\s*\{[^}]*overflow:\s*auto;/)
    const close = css.match(/& \.quick-menu-head \.icon-button\s*\{([^}]+)\}/)?.[1] ?? ''
    expect(close).toContain('position: absolute')
    for (const key of ['right', 'top']) expect(Number(close.match(new RegExp(key + ': *([0-9]+)px'))?.[1])).toBeLessThanOrEqual(12)
    for (const key of ['width', 'height']) expect(Number(close.match(new RegExp(key + ': *([0-9]+)px'))?.[1])).toBeGreaterThanOrEqual(28)
  })
  it('普通与舞台菜单同时淡入，选项板不再各自弹出', () => {
    expect(css).toMatch(/:not\(\[data-fx-off~='popin'\]\)\s*\{\s*& :is\([^)]*\.quick-menu[,)]([^{}]*)\{\s*animation: stage-open/)
    expect(css).not.toMatch(/animation:\s*(noir|tide)-cmd-/)
    for (const name of ['stage-open', 'stage-enter', 'stage-dim']) {
      const start = css.indexOf('@keyframes ' + name)
      const frames = css.slice(start, css.indexOf('\n}', start))
      expect(frames).toContain('opacity: 0')
      expect(frames).not.toMatch(/skew|rotate|filter|clip-path|box-shadow/)
    }
  })
  it('水幕仅在合成属性上运动且不拦截输入', () => {
    for (const name of ['tide-dive-veil', 'tide-dive-foam', 'tide-headphones-move', 'tide-headphones-fade', 'tide-dive-bubble-rise']) {
      const start = css.indexOf('@keyframes ' + name)
      const frames = css.slice(start, css.indexOf('\n}', start))
      const keys = [...frames.matchAll(/([\w-]+):/g)].map(m => m[1])
      expect(keys.length).toBeGreaterThan(0)
      expect(keys.every(k => k === 'opacity' || k === 'transform')).toBe(true)
    }
    expect(css).toMatch(/\.tide-water\s*\{[^}]*pointer-events: none/)
  })
})
