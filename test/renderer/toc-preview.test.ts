import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../src/renderer/src/formula/context', () => ({
  useOpenFormulaEditor: () => undefined
}))
vi.mock('../../src/renderer/src/state/mathUpright', () => ({
  useMathUpright: () => true
}))
vi.mock('../../src/renderer/src/state/optionStopSchemes', () => ({
  useOptionStopSchemes: () => [[], async () => {}]
}))
vi.mock('../../src/renderer/src/state/presetsStore', () => ({
  usePresetsVersion: () => 0,
  applyTemplateCatalog: () => {}
}))

import { buildDocument } from '@core/document/build'
import { STYLE_SPECS } from '@core/document/styles'
import { createEmptyProject, createToc } from '@core/model/factory'
import { Inspector } from '../../src/renderer/src/panels/Inspector'
import { DocParagraphView } from '../../src/renderer/src/preview/DocParagraphView'
import { StylesContext } from '../../src/renderer/src/preview/styles-context'

describe('目录预览与属性面板渲染', () => {
  it('DocParagraphView 渲染目录条目的自定义字号、引导符图样与实时页码', () => {
    const project = createEmptyProject()
    project.blocks = [
      createToc({ entrySizeHalfPt: 24, leader: 'middleDot' }),
      { id: 't1', type: 'title', text: '专题一 物质基础' }
    ]
    const ir = buildDocument(project, 'teacher')
    const entryPara = ir.paragraphs.find((p) => p.tocEntry !== undefined)!

    const html = renderToStaticMarkup(
      createElement(
        StylesContext.Provider,
        { value: STYLE_SPECS },
        createElement(DocParagraphView, {
          paragraph: entryPara,
          assetUrls: new Map<string, string>(),
          selected: false,
          tocPageNumber: 12
        })
      )
    )

    expect(html).toContain('font-size:12pt')
    expect(html).toContain('toc-entry-leader--middleDot')
    expect(html).toContain('专题一 物质基础')
    expect(html).toContain('>12<')
  })

  it('Inspector 选中目录块时展示字号、引导符选择与大标题页码清单', () => {
    const toc = createToc({ entrySizeHalfPt: 28, leader: 'dot' })
    const t1 = { id: 't1', type: 'title' as const, text: '第一讲：动态圆' }
    const t2 = { id: 't2', type: 'title' as const, text: '第二讲：电磁感应', includeInToc: false }
    const blocks = [toc, t1, t2]

    const html = renderToStaticMarkup(
      createElement(Inspector, {
        block: toc,
        blocks,
        blockPageNumbers: new Map([
          ['t1', 1],
          ['t2', 6]
        ]),
        header: null,
        layout: null,
        assetUrls: new Map<string, string>(),
        dispatch: () => {},
        revision: 0
      })
    )

    expect(html).toContain('目录条目字号')
    expect(html).toContain('中间引导符图样')
    expect(html).toContain('收录的大标题（已选 1/2）')
    expect(html).toContain('第一讲：动态圆')
    expect(html).toContain('第 1 页')
    expect(html).toContain('第二讲：电磁感应')
  })

  it('Inspector 中已勾选的大标题支持内联修改目录显示文字而不改原标题', () => {
    const toc = createToc()
    const t1 = { id: 't1', type: 'title' as const, text: '第一讲：牛顿定律完整版', tocLabel: '第一讲：牛顿定律' }
    const html = renderToStaticMarkup(
      createElement(Inspector, {
        block: toc,
        blocks: [toc, t1],
        header: null,
        layout: null,
        assetUrls: new Map<string, string>(),
        dispatch: () => {},
        revision: 0
      })
    )
    expect(html).toContain('目录显示')
    expect(html).toContain('value="第一讲：牛顿定律"')
    expect(html).toContain('第一讲：牛顿定律完整版')
    expect(html).toContain('恢复')
  })
})
