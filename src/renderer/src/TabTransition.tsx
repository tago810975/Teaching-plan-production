import type { ThemeId } from '@shared/themes'
import { useLayoutEffect, useRef } from 'react'
import { effectOn, useEffectsVersion, useTheme } from './theme/theme'
import { buildTideWater } from './theme/tideWater'
import { canAnimate, isStage, playLayer } from './theme/motion'

export function watchStageActivity(): () => void {
  const root = document.documentElement
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  const sync = () => {
    const paused = document.hidden || !document.hasFocus()
    root.toggleAttribute('data-stage-paused', paused)
    if (paused || reduced.matches) document.querySelectorAll('.tab-wipe, .panel-exit').forEach((el) => el.remove())
  }
  sync()
  reduced.addEventListener('change', sync)
  window.addEventListener('blur', sync)
  window.addEventListener('focus', sync)
  document.addEventListener('visibilitychange', sync)
  return () => {
    reduced.removeEventListener('change', sync)
    window.removeEventListener('blur', sync)
    window.removeEventListener('focus', sync)
    document.removeEventListener('visibilitychange', sync)
    root.removeAttribute('data-stage-paused')
    document.querySelectorAll('.tab-wipe, .panel-exit').forEach((el) => el.remove())
  }
}

export function playTabWipe(theme: ThemeId): (() => void) | undefined {
  if (!canAnimate('wipe')) return
  const body = document.querySelector<HTMLElement>('.app-shell-body')
  if (!body) return
  const content = theme === 'tide' ? buildTideWater(window.innerWidth, window.innerHeight) : undefined
  return playLayer(body, 'tab-wipe', { content })
}

export function TabTransition({ activeKey }: { activeKey: string }) {
  const theme = useTheme()
  useEffectsVersion()
  const wipe = effectOn(theme, 'wipe')
  const previous = useRef(activeKey)

  useLayoutEffect(() => {
    if (!isStage(theme)) return
    return watchStageActivity()
  }, [theme])

  useLayoutEffect(() => {
    if (previous.current === activeKey) return
    previous.current = activeKey
    if (wipe) return playTabWipe(theme)
  }, [activeKey, theme, wipe])

  return null
}
