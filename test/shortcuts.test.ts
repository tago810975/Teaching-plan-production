import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SHORTCUTS,
  PREVIEW_ZOOM_MAX,
  PREVIEW_ZOOM_MIN,
  clampPreviewZoom,
  eventToShortcutCombo,
  findShortcutConflict,
  formatShortcutLabel,
  isDefaultShortcuts,
  matchesShortcut,
  normalizeShortcutCombo,
  sanitizeShortcuts,
  stepPreviewZoom
} from '@shared/shortcuts'

describe('自定义快捷键规范化与按键匹配', () => {
  it('规范化各种常见写法并拒绝纯修饰键或无修饰字母', () => {
    expect(normalizeShortcutCombo('ctrl++')).toBe('Ctrl+=')
    expect(normalizeShortcutCombo('Ctrl + +')).toBe('Ctrl+=')
    expect(normalizeShortcutCombo('CmdOrCtrl+Equal')).toBe('Ctrl+=')
    expect(normalizeShortcutCombo('alt + -')).toBe('Alt+-')
    expect(normalizeShortcutCombo('Alt+NumpadAdd')).toBe('Alt+=')
    expect(normalizeShortcutCombo('ctrl+shift+z')).toBe('Ctrl+Shift+Z')
    expect(normalizeShortcutCombo('f5')).toBe('F5')

    expect(normalizeShortcutCombo('c')).toBeNull()
    expect(normalizeShortcutCombo('Control')).toBeNull()
    expect(normalizeShortcutCombo('Shift+A')).toBeNull()
  })

  it('兼容主键盘 = / + / - 与小键盘 + / - 的键盘事件匹配', () => {
    // Ctrl + '=' / Ctrl + Shift + '=' ('+') / Ctrl + NumpadAdd 均匹配 Ctrl+=
    expect(matchesShortcut({ key: '=', code: 'Equal', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false }, 'Ctrl+=')).toBe(true)
    expect(matchesShortcut({ key: '+', code: 'Equal', ctrlKey: true, metaKey: false, altKey: false, shiftKey: true }, 'Ctrl+=')).toBe(true)
    expect(matchesShortcut({ key: '+', code: 'NumpadAdd', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false }, 'Ctrl+=')).toBe(true)

    // Ctrl + '-' / Ctrl + NumpadSubtract 均匹配 Ctrl+-
    expect(matchesShortcut({ key: '-', code: 'Minus', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false }, 'Ctrl+-')).toBe(true)
    expect(matchesShortcut({ key: '-', code: 'NumpadSubtract', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false }, 'Ctrl+-')).toBe(true)

    // Ctrl + '0' / Ctrl + Numpad0 匹配 Ctrl+0
    expect(matchesShortcut({ key: '0', code: 'Digit0', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false }, 'Ctrl+0')).toBe(true)
    expect(matchesShortcut({ key: '0', code: 'Numpad0', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false }, 'Ctrl+0')).toBe(true)

    // Alt + '-' 与 Alt + '+' 左右移动
    expect(matchesShortcut({ key: '-', code: 'Minus', ctrlKey: false, metaKey: false, altKey: true, shiftKey: false }, 'Alt+-')).toBe(true)
    expect(matchesShortcut({ key: '+', code: 'Equal', ctrlKey: false, metaKey: false, altKey: true, shiftKey: true }, 'Alt+=')).toBe(true)
    expect(matchesShortcut({ key: '=', code: 'Equal', ctrlKey: false, metaKey: false, altKey: true, shiftKey: false }, 'Alt+=')).toBe(true)

    // 自定义修改后的快捷键
    const captured = eventToShortcutCombo({ key: 'c', code: 'KeyC', ctrlKey: false, metaKey: false, altKey: true, shiftKey: false })
    expect(captured).toBe('Alt+C')
    expect(matchesShortcut({ key: 'C', code: 'KeyC', ctrlKey: false, metaKey: false, altKey: true, shiftKey: false }, 'Alt+C')).toBe(true)
  })

  it('格式化显示文本、检测冲突并清洗持久化设置', () => {
    expect(formatShortcutLabel('Ctrl+=')).toBe('Ctrl + +')
    expect(formatShortcutLabel('Ctrl+-')).toBe('Ctrl + -')
    expect(formatShortcutLabel('Alt+=')).toBe('Alt + +')
    expect(formatShortcutLabel('Alt+-')).toBe('Alt + -')
    expect(formatShortcutLabel('Ctrl+C')).toBe('Ctrl + C')

    expect(findShortcutConflict(DEFAULT_SHORTCUTS, 'previewZoomIn', 'Ctrl+C')).toBe('blockCopy')
    expect(findShortcutConflict(DEFAULT_SHORTCUTS, 'blockCopy', 'Ctrl+C')).toBeNull()
    expect(isDefaultShortcuts(DEFAULT_SHORTCUTS)).toBe(true)

    const sanitized = sanitizeShortcuts({
      previewZoomIn: 'Ctrl+]',
      blockCopy: 'invalid-key',
      // 重复占用已被前面使用的键时丢弃后者并回到不冲突默认键
      undo: 'Ctrl+]'
    })
    expect(sanitized.previewZoomIn).toBe('Ctrl+]')
    expect(sanitized.blockCopy).toBe('Ctrl+C')
    expect(sanitized.undo).toBe('Ctrl+Z')
    expect(isDefaultShortcuts(sanitized)).toBe(false)
  })
})

describe('预览缩放比例钳制与步进', () => {
  it('步进缩放不产生浮点精度漂移并限制在最小/最大范围内', () => {
    let z = 1
    z = stepPreviewZoom(z, 1)
    expect(z).toBe(1.1)
    z = stepPreviewZoom(z, 1)
    expect(z).toBe(1.2)
    expect(stepPreviewZoom(1.2, 1)).toBe(1.3)
    expect(stepPreviewZoom(PREVIEW_ZOOM_MAX, 1)).toBe(PREVIEW_ZOOM_MAX)
    expect(stepPreviewZoom(PREVIEW_ZOOM_MIN, -1)).toBe(PREVIEW_ZOOM_MIN)
    expect(clampPreviewZoom(NaN)).toBe(1)
  })
})
