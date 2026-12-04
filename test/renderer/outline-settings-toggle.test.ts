import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_PRESET_ID, getPreset } from '@core/presets'
import { Outline } from '../../src/renderer/src/panels/Outline'

const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')

function mockStorage(entries: Record<string, string>): void {
  const store = new Map(Object.entries(entries))
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value)
      }
    }
  })
}

afterEach(() => {
  if (originalDescriptor === undefined) delete (globalThis as { localStorage?: Storage }).localStorage
  else Object.defineProperty(globalThis, 'localStorage', originalDescriptor)
})

function renderOutline(): string {
  return renderToStaticMarkup(
    createElement(Outline, {
      blocks: [],
      questionNumbers: new Map(),
      selectedBlockId: null,
      dispatch: () => {},
      preset: getPreset(DEFAULT_PRESET_ID),
      onOpenFigureBatch: () => {},
      onOpenZujuanSearch: () => {},
      onOpenAnalysisAssist: () => {}
    })
  )
}

describe('大纲顶部设置选项收纳按钮', () => {
  it('默认将五个设置选项收纳，“大纲”按钮呈折叠状态', () => {
    mockStorage({})
    const html = renderOutline()

    expect(html).toContain('class="outline-title-btn is-collapsed"')
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain('大纲')
    expect(html).not.toContain('页眉与水印')
    expect(html).not.toContain('版式设置')
    expect(html).not.toContain('批量处理插图…')
    expect(html).not.toContain('组卷网搜题 / 回填…')
    expect(html).not.toContain('AI 补写解析…')
  })

  it('记忆为展开状态时渲染全部五个设置选项', () => {
    mockStorage({ 'editor.outlineSettingsCollapsed': '0' })
    const html = renderOutline()

    expect(html).toContain('class="outline-title-btn"')
    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain('页眉与水印')
    expect(html).toContain('版式设置')
    expect(html).toContain('批量处理插图…')
    expect(html).toContain('组卷网搜题 / 回填…')
    expect(html).toContain('AI 补写解析…')
  })
})
