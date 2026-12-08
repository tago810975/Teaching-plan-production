import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { sanitizeEffectsOff, themeInfo } from '@shared/themes'
import { NoirGround } from '../../src/renderer/src/theme/NoirGround'

describe('赤黑主题（noir）预告信风格升级', () => {
  it('THEMES 中 noir 使用预告信高反差色板并登记 ground 动效开关', () => {
    const noir = themeInfo('noir')
    expect(noir.swatch).toEqual({ desk: '#080808', panel: '#f7f4ee', accent: '#e60012' })
    expect(noir.windowBackground).toBe('#080808')
    const effectIds = noir.effects?.map((e) => e.id) ?? []
    expect(effectIds).toEqual(expect.arrayContaining(['wipe', 'ground', 'collage', 'quad', 'tilt', 'popin', 'stage']))

    expect(sanitizeEffectsOff({ noir: ['ground', 'wipe', 'unknown-fx'] })).toEqual({
      noir: ['ground', 'wipe']
    })
  })

  it('NoirGround 仅在 noir 主题下渲染多层几何舞台背景', () => {
    const noirHtml = renderToStaticMarkup(createElement(NoirGround, { variant: 'home', theme: 'noir' }))
    expect(noirHtml).toContain('noir-ground noir-ground--home')
    expect(noirHtml).toContain('noir-ground-sky')
    expect(noirHtml).toContain('noir-ground-stars')
    expect(noirHtml).toContain('noir-ground-fault')
    expect(noirHtml).toContain('noir-ground-blade')

    const slateHtml = renderToStaticMarkup(createElement(NoirGround, { variant: 'workspace', theme: 'slate' }))
    expect(slateHtml).toBe('')
  })

  it('app.css 将几何舞台背景、ground 开关、多层预告信转场与减弱动效严格限定在 noir 主题下', () => {
    const css = readFileSync('src/renderer/src/styles/app.css', 'utf8')
    expect(css).toContain(":root[data-theme='noir'] .noir-ground-stars::before")
    expect(css).toContain(":root[data-theme='noir'][data-fx-off~='ground'] .noir-ground")
    expect(css).toContain(":root[data-theme='noir'][data-reduce-motion='true'] .noir-ground-stars::before")
    expect(css).toContain(":root[data-theme='noir'] .noir-wipe-cut")
    expect(css).toContain(":root[data-theme='noir'] .noir-wipe-cover")
    expect(css).toContain(":root[data-theme='noir'] .noir-wipe-band")
    expect(css).not.toContain('noir-wipe-stamp')
    expect(css).not.toMatch(/:root\[data-theme='noir'\]\s+\.page\s+\*/)
  })
})
