import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { sanitizeEffectsOff, themeInfo } from '@shared/themes'
import { TideGround } from '../../src/renderer/src/theme/TideGround'
import { buildTideWater } from '../../src/renderer/src/theme/tideWater'

describe('月潮主题（tide）P3R 风格升级', () => {
  it('THEMES 中 tide 使用 P3R 高透对比色板并登记 ground 动效开关', () => {
    const tide = themeInfo('tide')
    expect(tide.swatch).toEqual({ desk: '#04104a', panel: '#f8fbfa', accent: '#34e1ff' })
    expect(tide.windowBackground).toBe('#04104a')
    const effectIds = tide.effects?.map((e) => e.id) ?? []
    expect(effectIds).toEqual(expect.arrayContaining(['wipe', 'ground', 'rise', 'invert', 'sheen', 'popin', 'stage']))

    expect(sanitizeEffectsOff({ tide: ['ground', 'invert', 'stage', 'unknown-fx'] })).toEqual({
      tide: ['ground', 'invert', 'stage']
    })
  })

  it('TideGround 仅在 tide 主题下渲染深海月光与光束舞台背景', () => {
    const tideHtml = renderToStaticMarkup(createElement(TideGround, { variant: 'home', theme: 'tide' }))
    expect(tideHtml).toContain('tide-ground tide-ground--home')
    expect(tideHtml).toContain('tide-ground-water')
    expect(tideHtml).toContain('tide-ground-rays')
    expect(tideHtml).toContain('tide-ground-surface')
    expect(tideHtml).toContain('tide-ground-moon')
    expect(tideHtml).toContain('tide-ground-bubbles')

    const slateHtml = renderToStaticMarkup(createElement(TideGround, { variant: 'workspace', theme: 'slate' }))
    const noirHtml = renderToStaticMarkup(createElement(TideGround, { variant: 'workspace', theme: 'noir' }))
    expect(slateHtml).toBe('')
    expect(noirHtml).toBe('')
  })

  it('app.css 将深海月光舞台背景、P3R 耳机入水转场、技能指令菜单与减弱动效严格限定在 tide 主题下', () => {
    const css = readFileSync('src/renderer/src/styles/app.css', 'utf8')
    expect(css).toContain(":root[data-theme='tide'] .tide-ground-moon")
    expect(css).toContain(":root[data-theme='tide'][data-fx-off~='ground'] .tide-ground")
    expect(css).toContain(":root[data-theme='tide'][data-reduce-motion='true'] .tide-ground-surface")
    expect(css).toContain(":root[data-theme='tide'] .tide-dive-veil")
    expect(css).toContain(":root[data-theme='tide'] .tide-dive-headphones")
    expect(css).toContain(":root[data-theme='tide'] .tide-dive-bubble")
    expect(css).not.toContain('tide-wipe-prism')
    expect(css).not.toContain('tide-wipe-sonar')
    expect(css).toContain(":root[data-theme='tide']:not([data-fx-off~='stage']) .quick-menu--stage")
    expect(css).toContain(":root[data-theme='tide'] .tab.is-active .tab-icon--doc")
    expect(css).not.toMatch(/:root\[data-theme='tide'\]\s+\.page\s+\*/)
  })

  it('buildTideWater 生成柔和水幕、水花、耳机矢量与按视口限量的镜面气泡', () => {
    const g = globalThis as unknown as Record<string, unknown>
    const prevDoc = g['document']
    interface MockEl {
      tag: string
      className: string
      innerHTML: string
      style: { cssText: string }
      children: MockEl[]
      append: (...nodes: MockEl[]) => void
    }
    const makeEl = (tag: string): MockEl => {
      const node: MockEl = {
        tag,
        className: '',
        innerHTML: '',
        style: { cssText: '' },
        children: [],
        append: (...nodes: MockEl[]) => {
          node.children.push(...nodes)
        }
      }
      return node
    }
    try {
      g['document'] = { createElement: makeEl }
      const root = buildTideWater(1280, 720) as unknown as MockEl
      expect(root.className).toBe('tide-water')
      const classes = root.children.map((c) => c.className)
      expect(classes).toContain('tide-dive-veil')
      expect(classes).toContain('tide-dive-foam')
      const headphones = root.children.find((c) => c.className === 'tide-dive-headphones')
      expect(headphones?.innerHTML).toContain('<svg')
      expect(classes.filter((c) => c === 'tide-dive-bubble')).toHaveLength(11)
      for (const [w, h, count] of [[800, 450, 8], [3840, 2160, 14]] as const) {
        const scene = buildTideWater(w, h) as unknown as MockEl
        expect(scene.children.filter(c => c.className === 'tide-dive-bubble')).toHaveLength(count)
      }
    } finally {
      if (prevDoc === undefined) delete g['document']
      else g['document'] = prevDoc
    }
  })
})
