/**
 * 可自定义快捷键与预览放缩参数。
 *
 * 规范化组合键格式：`[Ctrl+][Alt+][Shift+]<Key>`，例如：
 * - `Ctrl+=`（UI 显示为 `Ctrl + +`，兼容 `+` / `=` / 小键盘 `+`）
 * - `Ctrl+-`（UI 显示为 `Ctrl + -`，兼容 `-` / `_` / 小键盘 `-`）
 * - `Alt+=` / `Alt+-`
 * - `Ctrl+C` / `Ctrl+Shift+Z` / `F5`
 */

export type ShortcutActionId =
  | 'previewZoomIn'
  | 'previewZoomOut'
  | 'previewZoomReset'
  | 'previewPanLeft'
  | 'previewPanRight'
  | 'blockCopy'
  | 'blockCut'
  | 'blockPaste'
  | 'undo'
  | 'redo'

export type ShortcutMap = Record<ShortcutActionId, string>

export interface ShortcutMeta {
  id: ShortcutActionId
  label: string
  group: 'preview' | 'edit' | 'history'
}

export const SHORTCUT_ITEMS: readonly ShortcutMeta[] = [
  { id: 'previewZoomIn', label: '预览放大', group: 'preview' },
  { id: 'previewZoomOut', label: '预览缩小', group: 'preview' },
  { id: 'previewZoomReset', label: '还原初始比例', group: 'preview' },
  { id: 'previewPanLeft', label: '预览左移', group: 'preview' },
  { id: 'previewPanRight', label: '预览右移', group: 'preview' },
  { id: 'blockCopy', label: '题目复制', group: 'edit' },
  { id: 'blockCut', label: '题目剪切', group: 'edit' },
  { id: 'blockPaste', label: '题目粘贴', group: 'edit' },
  { id: 'undo', label: '撤销', group: 'history' },
  { id: 'redo', label: '重做', group: 'history' }
] as const

export const DEFAULT_SHORTCUTS: Readonly<ShortcutMap> = {
  previewZoomIn: 'Ctrl+=',
  previewZoomOut: 'Ctrl+-',
  previewZoomReset: 'Ctrl+0',
  previewPanLeft: 'Alt+-',
  previewPanRight: 'Alt+=',
  blockCopy: 'Ctrl+C',
  blockCut: 'Ctrl+X',
  blockPaste: 'Ctrl+V',
  undo: 'Ctrl+Z',
  redo: 'Ctrl+Y'
}

export const PREVIEW_ZOOM_MIN = 0.5
export const PREVIEW_ZOOM_MAX = 2.5
export const PREVIEW_ZOOM_STEP = 0.1
export const PREVIEW_PAN_STEP = 60

export function clampPreviewZoom(factor: number): number {
  if (!Number.isFinite(factor)) return 1
  const clamped = Math.min(PREVIEW_ZOOM_MAX, Math.max(PREVIEW_ZOOM_MIN, factor))
  return Math.round(clamped * 100) / 100
}

export function stepPreviewZoom(current: number, direction: 1 | -1): number {
  return clampPreviewZoom(current + direction * PREVIEW_ZOOM_STEP)
}

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'NumLock', 'ScrollLock', 'Process', 'Dead', 'Unidentified'])

const NAMED_KEYS: Record<string, string> = {
  arrowleft: 'ArrowLeft',
  left: 'ArrowLeft',
  arrowright: 'ArrowRight',
  right: 'ArrowRight',
  arrowup: 'ArrowUp',
  up: 'ArrowUp',
  arrowdown: 'ArrowDown',
  down: 'ArrowDown',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  home: 'Home',
  end: 'End',
  space: 'Space',
  ' ': 'Space',
  spacebar: 'Space',
  tab: 'Tab',
  enter: 'Enter',
  return: 'Enter',
  backspace: 'Backspace',
  delete: 'Delete',
  del: 'Delete'
}

const PUNCTUATION_KEYS = new Set(['[', ']', ';', "'", ',', '.', '/', '\\', '`'])

function normalizeKeyToken(raw: string): string | null {
  const token = raw.trim()
  if (token === '') return null
  const lower = token.toLowerCase()
  if (token === '+' || token === '=' || lower === 'plus' || lower === 'equal' || lower === 'numpadadd') return '='
  if (token === '-' || token === '_' || lower === 'minus' || lower === 'numpadsubtract') return '-'
  if (/^[a-z]$/i.test(token)) return token.toUpperCase()
  if (/^[0-9]$/.test(token)) return token
  if (/^numpad[0-9]$/i.test(token)) return token.slice(-1)
  if (/^f([1-9]|1[0-2])$/i.test(token)) return token.toUpperCase()
  if (NAMED_KEYS[lower] !== undefined) return NAMED_KEYS[lower]
  if (PUNCTUATION_KEYS.has(token)) return token
  return null
}

function splitTokens(raw: string): string[] {
  const cleaned = raw.trim()
  if (cleaned === '') return []
  // 先替换尾部的 `+`（比如 "Ctrl++" 或 "Ctrl + +"）再按 `+` 分割修饰键
  const trailingPlus = /\+\s*\+$/.test(cleaned)
  const head = trailingPlus ? cleaned.replace(/\+\s*\+$/, '+__PLUS__') : cleaned
  return head
    .split('+')
    .map((part) => (part === '__PLUS__' ? '+' : part.trim()))
    .filter((part) => part !== '')
}

export function normalizeShortcutCombo(raw: string): string | null {
  const parts = splitTokens(raw)
  if (parts.length === 0) return null
  let ctrl = false
  let alt = false
  let shift = false
  let key: string | null = null

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!
    const lower = part.toLowerCase()
    const isLast = i === parts.length - 1
    if (!isLast || lower === 'ctrl' || lower === 'control' || lower === 'cmd' || lower === 'meta' || lower === 'cmdorctrl' || lower === 'alt' || lower === 'shift') {
      if (lower === 'ctrl' || lower === 'control' || lower === 'cmd' || lower === 'meta' || lower === 'cmdorctrl') {
        ctrl = true
        continue
      }
      if (lower === 'alt' || lower === 'option') {
        alt = true
        continue
      }
      if (lower === 'shift') {
        shift = true
        continue
      }
      return null
    }
    key = normalizeKeyToken(part)
  }

  if (key === null) return null
  const isFunctionKey = /^F([1-9]|1[0-2])$/.test(key)
  if (!ctrl && !alt && !isFunctionKey) return null

  const out: string[] = []
  if (ctrl) out.push('Ctrl')
  if (alt) out.push('Alt')
  if (shift) out.push('Shift')
  out.push(key)
  return out.join('+')
}

export type ShortcutKeyEventLike = {
  key: string
  code?: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  shiftKey: boolean
}

export function eventToShortcutCombo(e: ShortcutKeyEventLike): string | null {
  if (MODIFIER_KEYS.has(e.key)) return null
  const code = e.code ?? ''
  let keyToken: string | null = null
  let swallowShift = false

  if (code === 'Equal' || code === 'NumpadAdd' || e.key === '+' || e.key === '=') {
    keyToken = '='
    // 主键盘 '+' 与 '=' 同键位，允许 Shift+=/+ 统一归为 '='
    if (e.key === '+' || code === 'Equal') swallowShift = true
  } else if (code === 'Minus' || code === 'NumpadSubtract' || e.key === '-' || e.key === '_') {
    keyToken = '-'
    if (e.key === '_' || code === 'Minus') swallowShift = true
  } else if (/^Key[A-Z]$/.test(code)) {
    keyToken = code.slice(3)
  } else if (/^Digit[0-9]$/.test(code)) {
    keyToken = code.slice(5)
  } else if (/^Numpad[0-9]$/.test(code)) {
    keyToken = code.slice(6)
  } else if (/^F([1-9]|1[0-2])$/.test(code)) {
    keyToken = code
  } else if (code === 'BracketLeft') {
    keyToken = '['
  } else if (code === 'BracketRight') {
    keyToken = ']'
  } else if (code === 'Semicolon') {
    keyToken = ';'
  } else if (code === 'Quote') {
    keyToken = "'"
  } else if (code === 'Comma') {
    keyToken = ','
  } else if (code === 'Period') {
    keyToken = '.'
  } else if (code === 'Slash') {
    keyToken = '/'
  } else if (code === 'Backslash') {
    keyToken = '\\'
  } else if (code === 'Backquote') {
    keyToken = '`'
  } else {
    keyToken = normalizeKeyToken(e.key)
  }

  if (keyToken === null) return null

  const mods: string[] = []
  if (e.ctrlKey || e.metaKey) mods.push('Ctrl')
  if (e.altKey) mods.push('Alt')
  if (e.shiftKey && !swallowShift) mods.push('Shift')
  mods.push(keyToken)
  return normalizeShortcutCombo(mods.join('+'))
}

export function matchesShortcut(e: ShortcutKeyEventLike, combo: string): boolean {
  const expected = normalizeShortcutCombo(combo)
  if (expected === null) return false
  const actual = eventToShortcutCombo(e)
  return actual !== null && actual === expected
}

export function sanitizeShortcuts(raw: unknown): ShortcutMap {
  const next: ShortcutMap = { ...DEFAULT_SHORTCUTS }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return next
  const record = raw as Record<string, unknown>

  const overrides: Partial<ShortcutMap> = {}
  for (const { id } of SHORTCUT_ITEMS) {
    const val = record[id]
    if (typeof val !== 'string') continue
    const normalized = normalizeShortcutCombo(val)
    if (normalized !== null) overrides[id] = normalized
  }

  // 先按用户在配置中的覆盖优先占用按键，若与另一覆盖冲突则保留先出现的，其余保持不冲突默认值
  const used = new Set<string>()
  const assigned: Partial<ShortcutMap> = {}
  for (const { id } of SHORTCUT_ITEMS) {
    const custom = overrides[id]
    if (custom === undefined || used.has(custom)) continue
    used.add(custom)
    assigned[id] = custom
  }
  for (const { id } of SHORTCUT_ITEMS) {
    if (assigned[id] !== undefined) {
      next[id] = assigned[id]!
      continue
    }
    const def = DEFAULT_SHORTCUTS[id]
    if (!used.has(def)) {
      used.add(def)
      next[id] = def
    }
  }
  return next
}

const DISPLAY_KEY_NAMES: Record<string, string> = {
  '=': '+',
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  PageUp: 'PgUp',
  PageDown: 'PgDn',
  Delete: 'Del'
}

export function formatShortcutLabel(combo: string): string {
  const normalized = normalizeShortcutCombo(combo) ?? combo
  const parts = splitTokens(normalized)
  return parts.map((p) => DISPLAY_KEY_NAMES[p] ?? p).join(' + ')
}

export function findShortcutConflict(map: ShortcutMap, actionId: ShortcutActionId, combo: string): ShortcutActionId | null {
  const normalized = normalizeShortcutCombo(combo)
  if (normalized === null) return null
  for (const { id } of SHORTCUT_ITEMS) {
    if (id === actionId) continue
    if (normalizeShortcutCombo(map[id]) === normalized) return id
  }
  return null
}

export function isDefaultShortcuts(map: ShortcutMap): boolean {
  return SHORTCUT_ITEMS.every(({ id }) => map[id] === DEFAULT_SHORTCUTS[id])
}
