import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { THEMES } from '@shared/themes'
import { initTheme, setTheme } from '../../src/renderer/src/theme/theme'

const css = readFileSync('src/renderer/src/styles/app.css', 'utf8')

afterEach(() => vi.unstubAllGlobals())

describe('切肤的全局颜色过渡', () => {
  it.each(THEMES)('从 $id 切到每套其他主题，只有常规主题互切才允许逐元素过渡', (from) => {
    for (const to of THEMES) {
      if (from.id === to.id) continue
      // 模拟上一次常规切肤的 300ms 窗口还没结束。
      const classes = new Set(['is-theme-switching'])
      const dataset = { theme: from.id }
      const classList = { add: (s: string) => classes.add(s), remove: (...names: string[]) => names.forEach(s => classes.delete(s)) }
      const sheets: unknown[] = []
      vi.stubGlobal('CSSStyleSheet', class { replaceSync = vi.fn() })
      vi.stubGlobal('document', { documentElement: { dataset, classList }, adoptedStyleSheets: sheets })
      vi.stubGlobal('window', { clearTimeout: vi.fn(), setTimeout: vi.fn(), api: { setTheme: async () => {} } })
      let laidOut: (() => void) | undefined
      vi.stubGlobal('IntersectionObserver', class {
        constructor(private notify: (entries: never[], observer: unknown) => void) {}
        observe() { laidOut = () => this.notify([], this) }
        disconnect() { laidOut = undefined }
      })
      setTheme(to.id)
      expect(classes.has('is-stage-switching')).toBe(Boolean(from.effects || to.effects))
      expect(sheets).toHaveLength(from.effects || to.effects ? 1 : 0)
      laidOut?.()
      expect(sheets).toHaveLength(to.effects ? 1 : 0)
      expect(laidOut).toBeUndefined()
      expect(classes.has('is-stage-switching')).toBe(false)
      expect(dataset.theme).toBe(to.id)
      expect(classes.has('is-theme-switching'), from.id + ' → ' + to.id).toBe(!from.effects && !to.effects)
    }
  })

  it.each(['noir', 'tide'])('%s 启动即有保护，快速切回常规主题不残留，也不移除其他样式表', (theme) => {
    const other = {}
    const sheets = [other]
    const classList = { add: vi.fn(), remove: vi.fn() }
    const dataset = { theme: '' }
    vi.stubGlobal('CSSStyleSheet', class { replaceSync = vi.fn() })
    vi.stubGlobal('document', { documentElement: { dataset, classList }, adoptedStyleSheets: sheets })
    vi.stubGlobal('window', {
      location: { search: '?theme=' + theme }, clearTimeout: vi.fn(), setTimeout: vi.fn(),
      api: { setTheme: async () => {}, getThemeEffectsOff: async () => ({}) }
    })
    const callbacks: Array<() => void> = []
    vi.stubGlobal('IntersectionObserver', class {
      constructor(notify: (entries: never[], observer: unknown) => void) {
        callbacks.push(() => notify([], this))
      }
      observe() {}
      disconnect() {}
    })
    initTheme()
    expect(sheets).toHaveLength(2)
    setTheme('slate')
    setTheme('paper')
    expect(sheets).toEqual([other])
    setTheme('tide')
    callbacks[0]!()
    expect(sheets).toHaveLength(2)
    callbacks[1]!()
    setTheme('slate')
    callbacks[2]!()
    expect(sheets).toEqual([other])
  })
})

describe('风格主题的样式保护', () => {
  it('全局样式不匹配舞台通配后代，独立样式表保留后台、失焦及两种减弱动态保护', () => {
    const stage = readFileSync('src/renderer/src/styles/stage-motion.css', 'utf8')
    expect(css).not.toMatch(/is-stage-switching|(?:&|\.app\.is-inactive)\s+\*/)
    expect(css.slice(css.indexOf('@keyframes stage-cut'))).not.toMatch(/\s\*(?=::|,|\s*\{)/)
    expect(stage).toMatch(/\.app\.is-inactive \*::after\s*\{\s*animation-play-state: paused !important/)
    for (const [guard, rule] of [
      ['[data-stage-paused]', 'animation-play-state: paused'],
      ["[data-reduce-motion='true']", 'animation: none'],
      ['(prefers-reduced-motion: reduce)', 'animation: none']
    ] as const) {
      const block = stage.split(guard)[1]?.split('\n  }')[0] ?? ''
      expect(block).toContain('& *, & *::before, & *::after, & *::backdrop')
      expect(block).toContain('transition: none !important')
      expect(block).toContain(rule + ' !important')
    }
  })

  it('动效开关不能用强制播放覆盖系统减弱动态', () => {
    const forced = css.match(/(?:animation(?:-name)?)\s*:[^;{}]+!important/g) ?? []
    expect(forced.filter(rule => !/:\s*none\s*!important/.test(rule))).toEqual([])
  })

  it('主按钮的初始倾角与悬停位移均受倾斜或推进开关控制', () => {
    const guarded = css.match(/:root:is\(\[data-theme='noir'\]:not\(\[data-fx-off~='tilt'\]\),\s*\[data-theme='tide'\]:not\(\[data-fx-off~='sheen'\]\)\)[^{]+\{([\s\S]*?)\n  \}/)?.[1] ?? ''
    expect(guarded).toMatch(/\.home-side-actions[^{}]+button\.primary\s*\{[^}]*transform:\s*rotate/)
    expect(guarded).toMatch(/\.home-side-actions button:hover[^{}]*\{[^}]*transform:/)
    expect(css.replace(guarded, '')).not.toMatch(/\.home-side-actions[^{}]*button\.primary\s*\{[^}]*transform:\s*rotate/)
  })

  it('赤黑纸面选区有独立前景色，与叠在白纸上的选区底色对比度至少 4.5', () => {
    const rule = css.match(/:root\[data-theme='noir'\] \.page ::selection\s*\{([^}]*)\}/)?.[1] ?? ''
    const fg = rule.match(/color:\s*#([\da-f]{6})\b/i)?.[1]
    const bg = rule.match(/background:\s*rgba\(([^)]+)\)/)?.[1]?.split(',').map(Number)
    expect(fg).toBeDefined()
    expect(bg).toHaveLength(4)
    const luminance = (rgb: number[]) => rgb.reduce((sum, channel, i) => {
      const s = channel / 255
      return sum + [0.2126, 0.7152, 0.0722][i]! * (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4)
    }, 0)
    const paper = bg!.slice(0, 3).map(c => 255 + (c - 255) * bg![3]!)
    const ink = fg!.match(/../g)!.map(c => parseInt(c, 16))
    expect((luminance(paper) + 0.05) / (luminance(ink) + 0.05)).toBeGreaterThanOrEqual(4.5)
  })
})
