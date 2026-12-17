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
vi.mock('../../src/renderer/src/state/blockClipboard', () => ({ useBlockClipboard: () => null }))
vi.mock('../../src/renderer/src/state/shortcuts', () => ({ useShortcuts: () => ({}) }))
vi.mock('../../src/renderer/src/state/presetsStore', () => ({
  usePresetsVersion: () => 0,
  applyTemplateCatalog: () => {}
}))
import { buildDocument } from '@core/document/build'
import type { DocTable } from '@core/document/ir'
import { STYLE_SPECS } from '@core/document/styles'
import { A4_PAGE } from '@core/document/units'
import { createComposite, createEmptyProject, createKnowledge, createQuestion, newId, para } from '@core/model/factory'
import { getPreset, layoutFromPreset } from '@core/presets'
import { findSubQuestion } from '@core/model/sub-questions'
import { BlockQuickMenu, SubQuestionQuickMenu } from '../../src/renderer/src/BlockQuickMenu'
import { Inspector } from '../../src/renderer/src/panels/Inspector'
import { Outline } from '../../src/renderer/src/panels/Outline'
import { DocParagraphView } from '../../src/renderer/src/preview/DocParagraphView'
import { groupMeasureParagraphs, measureAndPaginate, validTableSplitRowIndices } from '../../src/renderer/src/preview/layout'
import { PageHeaderView } from '../../src/renderer/src/preview/PageHeaderView'
import { StylesContext } from '../../src/renderer/src/preview/styles-context'
import { TableResizeContext } from '../../src/renderer/src/preview/table-resize'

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

  it('大纲按标题、栏目、分组、题目逐层缩进，分组编号和小问括号与题号框分开', () => {
    const project = createEmptyProject()
    project.blocks = [
      { id: 't', type: 'title', text: '理想变压器' },
      { id: 's', type: 'section', text: '例题精讲' },
      { id: 'tp', type: 'topic', text: '1.解题技巧' },
      { id: 'q', type: 'question', question: createQuestion({ stem: [para('例题')] }) },
      createComposite({
        items: [{
          id: 'cq', type: 'question',
          question: createQuestion({ stem: [para('计算题')], subQuestions: [{ id: 'sq', content: [para('求电压')] }] })
        }]
      })
    ]
    const html = renderToStaticMarkup(createElement(Outline, {
      blocks: project.blocks,
      questionNumbers: new Map([['q', '1.'], ['cq', '2.1．']]),
      selectedBlockId: null,
      dispatch: () => {},
      preset: getPreset(undefined)
    }))
    expect(html).toContain('>1.解题技巧</span>')
    expect(html).toContain('aria-label="题号 1">1</span>')
    expect(html).toContain('aria-label="题号 2.1">2.1</span>')
    expect(html).toContain('>(1)</span>')
    expect(html.match(/--outline-depth:\d/g)).toEqual([0, 1, 2, 3, 3, 4, 5].map((n) => `--outline-depth:${n}`))
    const css = readFileSync('src/renderer/src/styles/app.css', 'utf8')
    const step = /var\(--outline-depth\)\s*\*\s*(\d+)px/.exec(css)
    expect(Number(step?.[1])).toBeGreaterThanOrEqual(10)
  })

  it('表格只校正加粗的全角字宽，保留英文、数字、普通文字和整段选区来源', () => {
    const project = createEmptyProject()
    const bold = { type: 'text' as const, text: '每次只进一张纸 10 A（滑动）', marks: { bold: true } }
    const content = [{ inlines: [bold, { type: 'text' as const, text: '相对摩擦片不动）。' }] }]
    project.blocks = [
      { id: 'body', type: 'paragraph', content },
      { id: 'table', type: 'paragraph', content: [{ inlines: [{
        type: 'table', colWidthsTwip: [860, 9606], borderColor: 'BCC5E1',
        rows: [{ cells: [{ content: [para('①')] }, { content }] }]
      }] }] }
    ]
    const [body, table] = buildDocument(project, 'teacher').paragraphs
    expect(renderPara(body!)).not.toContain('doc-table-bold-cjk')
    const html = renderPara(table!)
    expect(html).toContain('<span class="doc-table-bold-cjk">每次只进一张纸</span> 10 A<span class="doc-table-bold-cjk">（滑动）</span>')
    expect(html).toContain('相对摩擦片不动）。')
    expect(html.match(/data-src-inline=/g)).toHaveLength(3)
    expect(html.match(/doc-table-bold-cjk/g)).toHaveLength(2)
    const css = readFileSync('src/renderer/src/styles/page.css', 'utf8')
    expect(css).toMatch(/\.doc-table-bold-cjk\s*\{[^}]*letter-spacing:\s*min\(0px, 1em - 1ic\)/)
  })

  it('合并表格只在实际单元格边缘提供拖动手柄，悬停表内不显示整张网格', () => {
    const project = createEmptyProject()
    const cell = { content: [para('内容')] }
    project.blocks = [{ id: 'merged', type: 'paragraph', content: [{ inlines: [{
      type: 'table', colWidthsTwip: [3000, 3000, 3000],
      rows: [
        { cells: [cell, { ...cell, colSpan: 2 }] },
        { cells: [{ ...cell, rowSpan: 2 }, cell, cell] },
        { cells: [{ ...cell, colSpan: 2 }] }
      ]
    }] }] }]
    const paragraph = buildDocument(project, 'teacher').paragraphs[0]!
    const render = (start: number) => renderToStaticMarkup(createElement(
      TableResizeContext.Provider, { value: () => {} },
      createElement(DocParagraphView, {
        paragraph, assetUrls: new Map(), selected: false, tableRowRange: { start, end: 3 }
      })
    ))
    for (const start of [0, 1]) {
      const html = render(start)
      const cells = html.match(/<td\b[^>]*>[\s\S]*?<\/td>/g)!
      expect(cells).toHaveLength(start === 0 ? 6 : 4)
      for (const handle of ['col-resize', 'row-resize']) {
        expect(html.split(handle).length - 1).toBe(cells.length)
        for (const td of cells) expect(td).toContain(`class="${handle}"`)
      }
    }
    expect(renderPara(paragraph)).not.toContain('-resize')
    const css = readFileSync('src/renderer/src/styles/page.css', 'utf8')
    expect(css).not.toMatch(/\.doc-table-box:hover\s+\.(col|row)-resize/)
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

  it('空正文和单段正文直接显示换页、段后空行和缩进，不重复显示逐段控件', () => {
    for (const content of [[], [para('正文')]]) {
      const html = renderToStaticMarkup(createElement(Inspector, {
        block: { id: 'body', type: 'paragraph', content },
        header: null, layout: null, assetUrls: new Map(), dispatch: () => {}, revision: 0
      }))
      expect(html).toContain('<legend>正文版式</legend>')
      expect(html.indexOf('正文版式')).toBeGreaterThan(html.indexOf('<textarea'))
      expect(html).toContain('aria-label="正文教案前留白（行）"')
      expect(html.match(/从新的一页开始/g)).toHaveLength(1)
      expect(html).toContain('aria-label="正文学案后留白（行）"')
      expect(html).toContain('aria-label="第 1 段首行缩进（格）"')
    }
  })

  it('多段正文收起时每段都能直接调缩进，分版本留白只显示摘要', () => {
    const html = renderToStaticMarkup(createElement(Inspector, {
      block: { id: 'body', type: 'paragraph', content: [
        { ...para('开头'), format: { pageBreakBefore: true, spaceAfterLines: 1 } },
        { ...para('结尾'), format: { spaceAfterLines: 4 } }
      ] },
      header: null, layout: null, assetUrls: new Map(), dispatch: () => {}, revision: 0
    }))
    const group = html.split('<legend>正文版式</legend>')[1]?.split('</fieldset>')[0]
    expect(group).toMatch(/type="checkbox"[^>]*checked/)
    expect(group).toMatch(/aria-label="正文学案后留白（行）"[^>]*value="4"/)
    expect(html.match(/aria-expanded="false"/g)).toHaveLength(2)
    expect(html.match(/首行缩进（格）/g)).toHaveLength(2)
    expect(html).toContain('第 2 段首行缩进增加 1 格')
    expect(html).toContain('换页 · 段后 1 行')
    expect(html).toContain('段后 4 行')
    expect(html).not.toContain('第 1 段教案后留白')
    expect(html).not.toContain('第 2 段教案后留白')
  })

  it('知识点多段摘要区分两版，显式取消的换页和空行不会当作旧值显示', () => {
    const html = renderToStaticMarkup(createElement(Inspector, {
      block: createKnowledge({ content: [
        { ...para('开头'), format: { pageBreakBefore: true, studentPageBreakBefore: false,
          firstLineChars: 2, spaceBeforeLines: 3, teacherBeforeLines: 0 } },
        para(''), para('结尾')
      ] }),
      header: null, layout: null, assetUrls: new Map(), dispatch: () => {}, revision: 0
    }))
    expect(html).toContain('教案换页 · 学案段前 3 行')
    expect(html).toContain('（空段）')
    expect(html.match(/首行缩进（格）/g)).toHaveLength(3)
    expect(html).toMatch(/aria-label="第 1 段首行缩进（格）"[^>]*value="2"/)
    expect(html).not.toContain('第 1 段教案前留白')
  })

  it('只有一段的知识点直接显示该段的缩进、两版留白和换页，无拆分操作', () => {
    const html = renderToStaticMarkup(createElement(Inspector, {
      block: createKnowledge({ content: [para('单段')] }),
      header: null, layout: null, assetUrls: new Map(), dispatch: () => {}, revision: 0
    }))
    expect(html).toContain('第 1 段首行缩进（格）')
    for (const variant of ['教案', '学案']) {
      for (const field of ['前留白（行）', '后留白（行）', '换页']) {
        expect(html).toContain(`aria-label="第 1 段${variant}${field}"`)
      }
    }
    expect(html).not.toContain('从此段拆分')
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

  it('测量区按内容块隔离浮动上下文（measureGroupKey / groupMeasureParagraphs / measureAndPaginate）', () => {
    const project = createEmptyProject()
    project.blocks = [
      {
        id: 'q1',
        type: 'question',
        question: createQuestion({
          id: 'q1',
          stem: [para('上一题题干')],
          figures: [{ assetId: 'f1', widthEmu: 360000, heightEmu: 240000, placement: 'free', offsetXEmu: 100000, offsetYEmu: 100000 }],
          subQuestions: [{ id: 'sq1', content: [para('第一小问')] }]
        })
      },
      {
        id: 'q2',
        type: 'question',
        question: createQuestion({
          id: 'q2',
          stem: [para('下一题题干')],
          figures: [{ assetId: 'f2', widthEmu: 360000, heightEmu: 240000, placement: 'below' }]
        })
      }
    ]
    const ir = buildDocument(project, 'student')
    const groups = groupMeasureParagraphs(ir.paragraphs)
    expect(groups).toHaveLength(2)
    expect(groups[0]!.paragraphs.map((p) => p.sourceBlockId)).toEqual(['q1', 'sq1'])
    expect(groups[1]!.paragraphs.map((p) => p.sourceBlockId)).toEqual(['q2', 'q2'])

    const makeEl = (offsetTop: number, offsetHeight: number, nextElementSibling: unknown = null) => ({
      offsetTop,
      offsetHeight,
      nextElementSibling,
      children: [] as unknown[],
      classList: { contains: () => false },
      getBoundingClientRect: () => ({ top: offsetTop, bottom: offsetTop + offsetHeight, height: offsetHeight, left: 0, right: 0, width: 0 }),
      querySelector: () => null
    })
    const q1p0Next = makeEl(50, 30, null)
    const q1p0 = makeEl(0, 50, q1p0Next)
    const g0 = {
      classList: { contains: (c: string) => c === 'measure-group' },
      children: [q1p0, q1p0Next],
      scrollHeight: 400 // 模拟自由浮动图溢出撑高了组容器，但不能影响末段高度
    }
    const q2p1 = makeEl(40, 60, null)
    const q2p0 = makeEl(0, 40, q2p1)
    const g1 = {
      classList: { contains: (c: string) => c === 'measure-group' },
      children: [q2p0, q2p1],
      scrollHeight: 100
    }
    const fakeRoot = { children: [g0, g1], scrollHeight: 500 } as unknown as HTMLElement
    const prevGCS = (globalThis as unknown as { getComputedStyle?: typeof getComputedStyle }).getComputedStyle
    ;(globalThis as unknown as { getComputedStyle?: typeof getComputedStyle }).getComputedStyle = (() =>
      ({ paddingTop: '0px', paddingBottom: '0px' }) as CSSStyleDeclaration) as typeof getComputedStyle
    try {
      const measured = measureAndPaginate(fakeRoot, ir, 14000)
      expect(measured.heights).toEqual([50, 30, 40, 60])
    } finally {
      if (prevGCS === undefined) delete (globalThis as unknown as { getComputedStyle?: typeof getComputedStyle }).getComputedStyle
      else (globalThis as unknown as { getComputedStyle?: typeof getComputedStyle }).getComputedStyle = prevGCS
    }

    const pageCss = readFileSync('src/renderer/src/styles/page.css', 'utf8')
    expect(pageCss).toMatch(/\.measure-group\s*\{[^}]*display:\s*flow-root/)
  })

  it('预览右键菜单将两版控件放在带底板的版式行内，大纲保留常规布局', () => {
    const blocks = [
      { id: 'topic', type: 'topic' as const, text: '理想变压器' },
      { id: 'q', type: 'question' as const, question: createQuestion() },
      { id: 'p', type: 'paragraph' as const, content: [para('正文')] },
      createKnowledge()
    ]
    for (const block of blocks) {
      const menu = (stage: boolean) => renderToStaticMarkup(createElement(BlockQuickMenu, {
        block, stage, x: 10, y: 20, preset: getPreset('lesson-v1'), dispatch: () => {}, onClose: () => {}
      }))
      const preview = menu(true)
      expect(preview).toMatch(/class="quick-menu-row"><span class="quick-menu-label">[^]*?版式[^]*?class="quick-menu-controls"><span class="variant-layout variant-layout--compact"/)
      expect(preview.match(/type="number"/g)).toHaveLength(4)
      expect(preview).toContain('aria-label="教案换页"')
      expect(preview).toContain('aria-label="学案换页"')
      expect(menu(false)).toContain('class="variant-layout"')
    }
  })

  it('clearFloats 渲染为 para--clear-floats 且样式明确清除浮动；小问属性面板与右键菜单展示留白设置', () => {
    const html = renderPara({
      key: 'q1:ans0',
      sourceBlockId: 'q1',
      style: 'answer',
      clearFloats: true,
      shaded: true,
      runs: [{ kind: 'text', text: '【答案】A' }]
    })
    expect(html).toContain('para--clear-floats')

    const pageCss = readFileSync('src/renderer/src/styles/page.css', 'utf8')
    expect(pageCss).toMatch(/\.para--clear-floats\s*\{[^}]*clear:\s*both/)

    const project = createEmptyProject()
    project.blocks = [
      {
        id: 'q1',
        type: 'question',
        question: createQuestion({
          id: 'q1',
          stem: [para('如图所示')],
          subQuestions: [{ id: 'sq1', content: [para('求速度')], studentSpaceLines: 3, teacherSpaceLines: 1 }]
        })
      }
    ]
    const located = findSubQuestion(project.blocks, 'sq1')!
    const inspHtml = renderToStaticMarkup(
      createElement(Inspector, {
        block: null,
        subQuestion: located,
        header: null,
        layout: null,
        assetUrls: new Map<string, string>(),
        dispatch: () => {},
        revision: 0,
        preset: getPreset(project.presetId)
      })
    )
    expect(inspHtml).toContain('<legend>小问留白</legend>')
    expect(inspHtml).toContain('学案前留白')
    expect(inspHtml).toContain('教案前留白')
    expect(inspHtml).toContain('学案后留白')
    expect(inspHtml).toContain('教案后留白')

    const menuHtml = renderToStaticMarkup(
      createElement(SubQuestionQuickMenu, {
        located,
        parentNumber: '13.',
        x: 100,
        y: 100,
        dispatch: () => {},
        onClose: () => {}
      })
    )
    expect(menuHtml).toContain('留白')
    expect(menuHtml).toContain('教案')
    expect(menuHtml).toContain('学案')
    const stageHtml = renderToStaticMarkup(createElement(SubQuestionQuickMenu, {
      located, stage: true, x: 100, y: 100, dispatch: () => {}, onClose: () => {}
    }))
    expect(stageHtml).toContain('class="quick-menu-controls"><span class="variant-layout variant-layout--compact"')
  })
})
