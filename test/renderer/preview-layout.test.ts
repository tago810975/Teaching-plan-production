import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { buildDocument } from '@core/document/build'
import { STYLE_SPECS } from '@core/document/styles'
import { A4_PAGE } from '@core/document/units'
import { createEmptyProject, createQuestion, newId, para } from '@core/model/factory'
import { DocParagraphView } from '../../src/renderer/src/preview/DocParagraphView'
import { PageHeaderView } from '../../src/renderer/src/preview/PageHeaderView'
import { StylesContext } from '../../src/renderer/src/preview/styles-context'

function renderPara(p: ReturnType<typeof buildDocument>['paragraphs'][number]): string {
  return renderToStaticMarkup(
    createElement(
      StylesContext.Provider,
      { value: STYLE_SPECS },
      createElement(DocParagraphView, {
        paragraph: p,
        assetUrls: new Map<string, string>(),
        selected: false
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
})
