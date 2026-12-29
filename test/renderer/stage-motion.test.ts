import { afterEach, describe, expect, it, vi } from 'vitest'
import { THEMES } from '@shared/themes'
import { canAnimate, playLayer } from '../../src/renderer/src/theme/motion'

function environment(theme: string) {
  const dataset = { theme, fxOff: '', reduceMotion: 'false' }
  const state = { hidden: false, focused: true, reduced: false }
  vi.stubGlobal('document', { documentElement: { dataset }, get hidden() { return state.hidden }, hasFocus: () => state.focused })
  vi.stubGlobal('window', { matchMedia: () => ({ matches: state.reduced }) })
  return { state, dataset }
}

afterEach(() => vi.unstubAllGlobals())

describe('风格主题的瞬态动效', () => {
  it.each(THEMES)('$id 只为赤黑、月潮播放转场', ({ id }) => {
    environment(id)
    expect(canAnimate('wipe')).toBe(id === 'noir' || id === 'tide')
  })

  it.each(['noir', 'tide'])('%s 关闭单项不影响其他动效，后台、失焦或减弱动态时停止', (theme) => {
    const { state, dataset } = environment(theme)
    dataset.fxOff = 'ground wipe stage'
    expect(canAnimate('wipe')).toBe(false)
    expect(canAnimate('popin')).toBe(true)
    dataset.fxOff = 'popin'
    expect(canAnimate('wipe')).toBe(true)
    expect(canAnimate('popin')).toBe(false)
    state.hidden = true
    expect(canAnimate('wipe')).toBe(false)
    state.hidden = false
    state.focused = false
    expect(canAnimate('wipe')).toBe(false)
    state.focused = true
    state.reduced = true
    expect(canAnimate('wipe')).toBe(false)
    state.reduced = false
    dataset.reduceMotion = 'true'
    expect(canAnimate('wipe')).toBe(false)
    dataset.reduceMotion = 'false'
    expect(canAnimate('wipe')).toBe(true)
  })

  it.each(['finish', 'cancel', 'disabled'])('%s 后不遗留遮幕，也不等待定时器', async (mode) => {
    const elements = new Set<unknown>()
    const layer = {
      setAttribute: vi.fn(),
      remove: () => elements.delete(layer),
      getAnimations: () => mode === 'disabled' ? [] : [{ finished: mode === 'cancel' ? Promise.reject(new Error()) : Promise.resolve() }]
    }
    vi.stubGlobal('document', { createElement: () => layer })
    playLayer({ append: (el) => elements.add(el) }, 'tab-wipe')
    if (mode !== 'disabled') expect(elements.size).toBe(1)
    await Promise.resolve()
    await Promise.resolve()
    expect(elements.size).toBe(0)
  })
})
