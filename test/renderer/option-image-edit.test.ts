import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { createQuestion, newId } from '@core/model/factory'
import { FigureActionsContext, type FigureActions } from '../../src/renderer/src/figures/figure-actions'
import { OptionImageControls } from '../../src/renderer/src/panels/OptionImageControls'
import { OptionImageQuickMenu } from '../../src/renderer/src/ImageQuickMenu'

const noopActions: FigureActions = {
  sharpen: async () => ({ done: 0, skipped: 0 }),
  openAdjust: () => {},
  openTransfer: () => {},
  reveal: () => {},
  openBatch: () => {}
}

describe('选项图片编辑与 AI 重绘界面', () => {
  const q = createQuestion({
    kind: 'single-choice',
    options: [
      { label: 'A', content: { inlines: [{ type: 'image', assetId: 'png-1', widthEmu: 360000, heightEmu: 360000 }] } },
      { label: 'B', content: { inlines: [{ type: 'image', assetId: 'svg-1', widthEmu: 360000, heightEmu: 360000 }] } }
    ]
  })
  const urls = new Map([
    ['png-1', 'blob:png-1'],
    ['svg-1', 'blob:svg-1']
  ])

  it('属性面板“选项图片”渲染变清晰、去白底、一键加深、手动调色、AI 重绘、转移与删除按钮', () => {
    const html = renderToStaticMarkup(
      createElement(
        FigureActionsContext.Provider,
        { value: noopActions },
        createElement(OptionImageControls, {
          blockId: 'q1',
          question: q,
          assetUrls: urls,
          onUpdate: () => {},
          linked: false,
          onLinkedChange: () => {}
        })
      )
    )

    expect(html).toContain('变清晰')
    expect(html).toContain('去白底')
    expect(html).toContain('一键加深')
    expect(html).toContain('手动调色…')
    expect(html).toContain('AI 重绘')
    expect(html).toContain('转移…')
    expect(html).toContain('删除')
  })

  it('预览右键快捷菜单“选项图片”渲染编辑按钮与删除图片按钮', () => {
    const blockId = newId()
    const html = renderToStaticMarkup(
      createElement(
        FigureActionsContext.Provider,
        { value: noopActions },
        createElement(OptionImageQuickMenu, {
          block: { id: blockId, type: 'question', question: q },
          optionRef: { blockId, option: 0, inline: 0 },
          x: 10,
          y: 20,
          dispatch: () => {},
          onClose: () => {}
        })
      )
    )

    expect(html).toContain('选项 A 的图片')
    expect(html).toContain('变清晰')
    expect(html).toContain('去白底')
    expect(html).toContain('一键加深')
    expect(html).toContain('手动调色…')
    expect(html).toContain('AI 重绘')
    expect(html).toContain('转移到…')
    expect(html).toContain('删除图片')
  })
})
