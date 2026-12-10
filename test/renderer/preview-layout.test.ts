import { readFileSync } from 'node:fs'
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
import type { DocTable } from '@core/document/ir'
import { STYLE_SPECS } from '@core/document/styles'
import { A4_PAGE } from '@core/document/units'
import { createEmptyProject, createQuestion, newId, para } from '@core/model/factory'
import { getPreset, layoutFromPreset } from '@core/presets'
import { findSubQuestion } from '@core/model/sub-questions'
import { Inspector } from '../../src/renderer/src/panels/Inspector'
import { Outline } from '../../src/renderer/src/panels/Outline'
import { DocParagraphView } from '../../src/renderer/src/preview/DocParagraphView'
import { validTableSplitRowIndices } from '../../src/renderer/src/preview/layout'
import { PageHeaderView } from '../../src/renderer/src/preview/PageHeaderView'
import { StylesContext } from '../../src/renderer/src/preview/styles-context'

function renderPara(
  p: ReturnType<typeof buildDocument>['paragraphs'][number],
  extra?: { tableRowRange?: { start: number; end: number } }
): string {
  return renderToStaticMarkup(
    createElement(
      StylesContext.Provider,
      { value: STYLE_SPECS },
      createElement(DocParagraphView, {
        paragraph: p,
        assetUrls: new Map<string, string>(),
        selected: false,
        ...extra
      })
    )
  )
}

describe('预览段落排版细节与导出一致', () => {
  it('作业单姓名栏外层段落与 .tab-row 均不折行（避免正确率掉到第二行）', () => {
    const project = createEmptyProject()
    project.blocks = [{ id: newId(), type: 'worksheet', title: '作业单-自感、涡流、交变电流', fields: ['姓名', '教室', '正确率'] }]
    const fieldsPara = buildDocument(project, 'student').paragraphs.find((x) => x.tabStopsTwip !== undefined)!
    const html = renderPara(fieldsPara)

    expect(html).toMatch(/<div[^>]*class="para para--body[^"]*"[^>]*white-space:nowrap/)
    expect(html).toMatch(/<span[^>]*class="tab-row"[^>]*white-space:nowrap/)
    expect(html).toContain('姓名：')
    expect(html).toContain('教室：')
    expect(html).toContain('正确率：')
  })

  it('次级题目（小问）使用 1.3 倍行距（line-height:1.69）、317 twip 悬挂缩进、左对齐及 min-width 标签', () => {
    const project = createEmptyProject()
    project.blocks = [
      {
        id: newId(),
        type: 'question',
        question: createQuestion({
          kind: 'solve',
          stem: [para('如图所示：')],
          subQuestions: [{ id: newId(), content: [para('求感应电动势。')] }]
        })
      }
    ]
    const subPara = buildDocument(project, 'student').paragraphs.find((x) => x.style === 'subQuestion')!
    const html = renderPara(subPara)

    expect(html).toContain('line-height:1.69')
    expect(html).toContain('padding-left:15.85pt')
    expect(html).toContain('text-indent:-15.85pt')
    expect(html).toContain('text-align:left')
    expect(html).toMatch(/<span class="para-label para-label--hanging" style="min-width:15\.85pt">\(1\)<\/span>/)
  })

  it('页眉预览与导出 PDF 共用与 Word 一致的电话及左右文字字体、字号与基线对齐', () => {
    const assetUrls = new Map<string, string>([['phone-icon-1', 'data:image/png;base64,AAAA']])
    const withPhone = renderToStaticMarkup(
      createElement(PageHeaderView, {
        header: {
          left: '墨帝教育秋季学期',
          phone: '134-8210-2204',
          phoneIcon: { assetId: 'phone-icon-1', widthEmu: 111125, heightEmu: 111125 },
          right: '高二物理勤敏(教案)'
        },
        page: A4_PAGE,
        assetUrls,
        selected: false
      })
    )

    expect(withPhone).toContain('font-size:9pt')
    expect(withPhone).toMatch(/<span class="page-header-left">墨帝教育秋季学期<\/span>/)
    expect(withPhone).toMatch(/<span class="page-header-right">高二物理勤敏\(教案\)<\/span>/)
    expect(withPhone).toMatch(
      /<span class="page-header-phone" style="font-size:14pt;font-weight:bold;color:#2E75B5"><img class="page-header-phone-icon"[^>]*\/> 134-8210-2204<\/span>/
    )

    const withoutPhone = renderToStaticMarkup(
      createElement(PageHeaderView, {
        header: {
          left: '墨帝教育秋季学期',
          phone: '',
          phoneIcon: { assetId: 'phone-icon-1', widthEmu: 111125, heightEmu: 111125 },
          right: '高二物理勤敏(教案)'
        },
        page: A4_PAGE,
        assetUrls,
        selected: false
      })
    )
    expect(withoutPhone).not.toContain('page-header-phone')
    expect(withoutPhone).toContain('page-header-left')
    expect(withoutPhone).toContain('page-header-right')

    const css = readFileSync('src/renderer/src/styles/page.css', 'utf8')
    const headerRule = /\.page-header\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    const lineRule = /\.page-header-line\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    const phoneRule = /\.page-header-phone\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''

    expect(headerRule).toContain('SimHei')
    expect(headerRule).not.toContain("'TP Latin'")
    expect(lineRule).toContain('display: grid')
    expect(lineRule).toContain('align-items: baseline')
    expect(phoneRule).toContain('SimSun')
    expect(phoneRule).not.toContain("'TP Latin'")
  })

  it('大纲栏二级栏目标题相对一级标题明显缩进，三级题型进一步缩进', () => {
    const css = readFileSync('src/renderer/src/styles/app.css', 'utf8')
    const px = (pattern: RegExp): number => {
      const m = pattern.exec(css)
      expect(m).not.toBeNull()
      return Number(m![1])
    }
    const foldable = px(/\.outline-item--foldable\s*\{[^}]*padding-left:\s*(\d+)px/)
    const sectionFoldable = px(/\.outline-item--section\.outline-item--foldable\s*\{[^}]*padding-left:\s*(\d+)px/)
    const topicFoldable = px(/\.outline-item--topic\.outline-item--foldable[^{]*\{[^}]*padding-left:\s*(\d+)px/)
    expect(sectionFoldable).toBeGreaterThanOrEqual(foldable + 10)
    expect(topicFoldable).toBeGreaterThan(sectionFoldable)
  })

  it('表格按行跨页：validTableSplitRowIndices 自动避开纵向合并单元格，DocParagraphView 按 tableRowRange 切片渲染', () => {
    const cell = (text: string, rowSpan?: number) => ({
      paragraphs: [{ runs: [{ kind: 'text' as const, text }] }],
      ...(rowSpan !== undefined ? { rowSpan } : {})
    })
    const plainRows: DocTable['rows'] = [
      { cells: [cell('R1A'), cell('R1B')] },
      { cells: [cell('R2A'), cell('R2B')] },
      { cells: [cell('R3A'), cell('R3B')] },
      { cells: [cell('R4A'), cell('R4B')] }
    ]
    expect(validTableSplitRowIndices(plainRows)).toEqual([1, 2, 3])

    const mergedRows: DocTable['rows'] = [
      { cells: [cell('表头左'), cell('表头右')] },
      { cells: [cell('跨两行', 2), cell('行2右')] },
      { cells: [cell('行3右')] },
      { cells: [cell('行4左'), cell('行4右')] }
    ]
    // 第 2 行被第 1 行 rowSpan=2 覆盖，不能在第 2 行前断开
    expect(validTableSplitRowIndices(mergedRows)).toEqual([1, 3])

    const project = createEmptyProject()
    project.layout = { ...project.layout, keepTableTogether: { teacher: false, student: false } }
    project.blocks = [
      {
        id: newId(),
        type: 'paragraph',
        content: [
          {
            inlines: [
              {
                type: 'table',
                colWidthsTwip: [3000, 3000],
                rows: [0, 1, 2, 3].map((r) => ({
                  cells: [
                    { content: [{ inlines: [{ type: 'text', text: `行${r + 1}列1` }] }] },
                    { content: [{ inlines: [{ type: 'text', text: `行${r + 1}列2` }] }] }
                  ]
                }))
              }
            ]
          }
        ]
      }
    ]
    const tablePara = buildDocument(project, 'student').paragraphs[0]!
    const headHtml = renderPara(tablePara, { tableRowRange: { start: 0, end: 2 } })
    const tailHtml = renderPara(tablePara, { tableRowRange: { start: 2, end: 4 } })
    expect(headHtml.match(/<tr>/g)).toHaveLength(2)
    expect(headHtml).toContain('行1列1')
    expect(headHtml).toContain('行2列1')
    expect(headHtml).not.toContain('行3列1')
    expect(headHtml).toContain('padding-bottom:0pt')

    expect(tailHtml.match(/<tr>/g)).toHaveLength(2)
    expect(tailHtml).toContain('行3列1')
    expect(tailHtml).toContain('行4列1')
    expect(tailHtml).not.toContain('行1列1')
    expect(tailHtml).toContain('padding-top:0pt')
  })

  it('版式设置面板渲染“表格”跨页分组并按预设回显默认值', () => {
    const project = createEmptyProject()
    const defaultPreset = getPreset(project.presetId)
    const html = renderToStaticMarkup(
      createElement(Inspector, {
        block: null,
        header: null,
        layout: project.layout,
        assetUrls: new Map<string, string>(),
        dispatch: () => {},
        revision: 0,
        preset: defaultPreset
      })
    )
    const tableGroup = /<fieldset class="group"><legend>表格<\/legend>[\s\S]*?<\/fieldset>/.exec(html)?.[0] ?? ''
    expect(tableGroup).toContain('<legend>表格</legend>')
    expect(tableGroup.match(/aria-checked="true"[^>]*>整表同页<\/button>/g)).toHaveLength(2)

    const splitPreset = { ...defaultPreset, keepTableTogether: { teacher: false, student: false } }
    const splitHtml = renderToStaticMarkup(
      createElement(Inspector, {
        block: null,
        header: null,
        layout: layoutFromPreset(splitPreset),
        assetUrls: new Map<string, string>(),
        dispatch: () => {},
        revision: 0,
        preset: splitPreset
      })
    )
    const splitTableGroup = /<fieldset class="group"><legend>表格<\/legend>[\s\S]*?<\/fieldset>/.exec(splitHtml)?.[0] ?? ''
    expect(splitTableGroup.match(/aria-checked="true"[^>]*>允许跨页（节省纸张）<\/button>/g)).toHaveLength(2)
  })

  it('大纲显示附属小问层级，选中附属小问时属性面板显示小问选项与插图编辑', () => {
    const project = createEmptyProject()
    project.blocks = [
      {
        id: 'q1',
        type: 'question',
        question: createQuestion({
          kind: 'solve',
          stem: [para('风力发电线框问题')],
          subQuestions: [
            { id: 'sq1', content: [para('求频率')] },
            {
              id: 'sq2',
              content: [para('此时（多选）')],
              multiChoice: true,
              options: [
                { label: 'A', content: para('磁通量最小') },
                { label: 'B', content: para('电流方向改变') }
              ],
              figures: [{ assetId: 'fig1', widthEmu: 360000, heightEmu: 240000, placement: 'below-all' }]
            }
          ]
        })
      }
    ]
    const preset = getPreset(project.presetId)
    const outlineHtml = renderToStaticMarkup(
      createElement(Outline, {
        blocks: project.blocks,
        questionNumbers: new Map([['q1', '22.']]),
        selectedBlockId: 'sq2',
        dispatch: () => {},
        preset
      })
    )
    expect(outlineHtml).toContain('outline-item--question outline-item--foldable')
    expect(outlineHtml).toContain('outline-item--subquestion is-selected')
    expect(outlineHtml).toContain('(2)')
    expect(outlineHtml).toContain('2选·1图')

    const located = findSubQuestion(project.blocks, 'sq2')!
    const inspHtml = renderToStaticMarkup(
      createElement(Inspector, {
        block: null,
        subQuestion: located,
        header: null,
        layout: null,
        assetUrls: new Map([['fig1', 'data:image/png;base64,AAAA']]),
        dispatch: () => {},
        revision: 0,
        preset
      })
    )
    expect(inspHtml).toContain('小问 (2)')
    expect(inspHtml).toContain('← 返回所属大题')
    expect(inspHtml).toContain('<legend>小问插图</legend>')
    expect(inspHtml).toContain('<legend>小问选项</legend>')
    expect(inspHtml).toContain('<legend>选项排列</legend>')
  })
})
