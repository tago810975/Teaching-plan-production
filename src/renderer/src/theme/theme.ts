/**
 * 界面配色主题：写在根元素的 data-theme 上，颜色由 app.css 按主题给出。
 * 启动时主进程把已保存的主题放在地址参数里，首帧即可用对的颜色；切换后保存到 settings.json。
 */
import { isStage } from './motion'
import { useSyncExternalStore } from 'react'
import { DEFAULT_THEME, isThemeId, type ThemeEffectsOff, type ThemeId } from '@shared/themes'
import stageMotionCss from '../styles/stage-motion.css?inline'

const listeners = new Set<() => void>()

// 暂停规则需要覆盖任意后代和伪元素。常规主题下让 Blink 完全跳过这张表。
let stageMotionSheet: CSSStyleSheet | undefined
function setStageMotionSheet(enabled: boolean): void {
  if (enabled && !stageMotionSheet) {
    stageMotionSheet = new CSSStyleSheet()
    stageMotionSheet.replaceSync(stageMotionCss)
  }
  if (!stageMotionSheet) return
  const sheets = document.adoptedStyleSheets
  const index = sheets.indexOf(stageMotionSheet)
  if (enabled && index < 0) sheets.push(stageMotionSheet)
  if (!enabled && index >= 0) sheets.splice(index, 1)
}

function read(): ThemeId {
  const v = document.documentElement.dataset['theme']
  return isThemeId(v) ? v : DEFAULT_THEME
}

/**
 * 风格主题中关掉的动效。当前主题的那份写在根元素的 data-fx-off 上（空格分隔），
 * app.css 用 [data-fx-off~='编号'] 把对应的效果换回常规主题的样子。
 */
let effectsOff: ThemeEffectsOff = {}

function applyEffects(): void {
  const list = effectsOff[read()] ?? []
  document.documentElement.dataset['fxOff'] = list.join(' ')
}

/** 启动时调用：按地址参数设好主题与当前主题关掉的动效，再读回全部主题的设置 */
export function initTheme(): void {
  const params = new URLSearchParams(window.location.search)
  const fromUrl = params.get('theme')
  document.documentElement.dataset['theme'] = isThemeId(fromUrl) ? fromUrl : DEFAULT_THEME
  setStageMotionSheet(isStage(read()))
  document.documentElement.dataset['fxOff'] = params.get('fxoff') ?? ''
  void window.api
    .getThemeEffectsOff()
    .then((v) => {
      effectsOff = v
      version++
      applyEffects()
      listeners.forEach((l) => l())
    })
    .catch((err: unknown) => console.error('读取主题动效设置失败', err))
}

/** 某个主题的某项动效是否开着 */
export function effectOn(theme: ThemeId, effect: string): boolean {
  return !(effectsOff[theme] ?? []).includes(effect)
}

export function setEffect(theme: ThemeId, effect: string, on: boolean): void {
  const list = new Set(effectsOff[theme] ?? [])
  if (on) list.delete(effect)
  else list.add(effect)
  effectsOff = { ...effectsOff, [theme]: [...list] }
  applyEffects()
  version++
  listeners.forEach((l) => l())
  void window.api.setThemeEffectsOff(effectsOff).catch((err: unknown) => console.error('保存主题动效设置失败', err))
}

let version = 0
/** 动效设置变了就重新渲染（返回一个随设置变化的版本号） */
export function useEffectsVersion(): number {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => version,
    () => version
  )
}

let switchTimer: number | undefined
let switchFrame: IntersectionObserver | undefined

export function setTheme(id: ThemeId): void {
  const previous = read()
  if (id === previous) return
  const root = document.documentElement
  window.clearTimeout(switchTimer)
  switchFrame?.disconnect()
  switchFrame = undefined
  root.classList.remove('is-theme-switching', 'is-stage-switching')
  // 仅常规主题互切时逐节点过渡。进入或离开舞台都要取消上次切肤的过渡。
  const stageChange = isStage(previous) || isStage(id)
  // 快速连切时上次观察器可能已取消，常规互切也要同步撤下保护。
  setStageMotionSheet(stageChange)
  if (stageChange) {
    root.classList.add('is-stage-switching')
    // 首次交叉通知在新配色渲染后异步送达，避免在同一帧内强制两次全树样式计算。
    switchFrame = new IntersectionObserver((_, observer) => {
      observer.disconnect()
      if (switchFrame !== observer) return
      switchFrame = undefined
      root.classList.remove('is-stage-switching')
      if (!isStage(id)) setStageMotionSheet(false)
    })
    switchFrame.observe(root)
  } else {
    root.classList.add('is-theme-switching')
    switchTimer = window.setTimeout(() => root.classList.remove('is-theme-switching'), 300)
  }
  root.dataset['theme'] = id
  applyEffects()
  listeners.forEach((l) => l())
  void window.api.setTheme(id).catch((err: unknown) => console.error('保存配色主题失败', err))
}

export function useTheme(): ThemeId {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    read,
    () => DEFAULT_THEME
  )
}
