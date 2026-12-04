import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { createEmptyBundle } from '@core/model/factory'
import {
  ExportDialog,
  ExportDoneNotice,
  exportDoneTitle,
  previewExportNames,
  resolveInitialFormats
} from '../../src/renderer/src/export/ExportDialog'

describe('导出 PDF UI 与文件名逻辑', () => {
  it('previewExportNames 同时支持 Word、PDF 与知识点汇总', () => {
    expect(previewExportNames('电磁感应', ['teacher', 'student'], true, ['pdf'])).toEqual([
      '(T)电磁感应.pdf',
      '(S)电磁感应.pdf',
      '(T)电磁感应(知识点重点难点).pdf'
    ])
    expect(previewExportNames('电磁感应', ['student'], false, ['docx', 'pdf'])).toEqual([
      '(S)电磁感应.docx',
      '(S)电磁感应.pdf'
    ])
  })

  it('resolveInitialFormats 优先采用显式格式，其次读取 localStorage', () => {
    expect(resolveInitialFormats(['pdf'])).toEqual(['pdf'])
    const desc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    try {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: {
          getItem: (k: string) => (k === 'editor.exportFormats' ? '["pdf"]' : null)
        }
      })
      expect(resolveInitialFormats(undefined)).toEqual(['pdf'])
    } finally {
      if (desc === undefined) delete (globalThis as { localStorage?: Storage }).localStorage
      else Object.defineProperty(globalThis, 'localStorage', desc)
    }
  })

  it('ExportDialog 渲染 Word 与 PDF 格式选项并展示 .pdf 预览名', () => {
    const bundle = createEmptyBundle()
    bundle.project.meta.title = '交变电流'
    const html = renderToStaticMarkup(
      createElement(ExportDialog, {
        bundle,
        projectPath: null,
        initialFormats: ['pdf'],
        onDone: () => {},
        onCancel: () => {}
      })
    )

    expect(html).toContain('导出格式')
    expect(html).toContain('Word 文档（.docx）')
    expect(html).toContain('PDF 文档（.pdf）')
    expect(html).toContain('(T)交变电流.pdf')
    expect(html).toContain('(S)交变电流.pdf')
  })

  it('ExportDoneNotice 根据文件后缀显示 PDF 标题与 file-icon--pdf', () => {
    expect(exportDoneTitle(['C:/out/(T)交变电流.pdf', 'C:/out/(S)交变电流.pdf'])).toBe('已导出 2 个 PDF 文档')
    expect(exportDoneTitle(['C:/out/(T)交变电流.docx'])).toBe('已导出 1 个 Word 文档')
    expect(exportDoneTitle(['C:/out/(T)交变电流.docx', 'C:/out/(T)交变电流.pdf'])).toBe('已导出 2 个文档')

    const pdfHtml = renderToStaticMarkup(
      createElement(ExportDoneNotice, {
        files: ['C:/out/(T)交变电流.pdf', 'C:/out/(S)交变电流.pdf'],
        onDismiss: () => {}
      })
    )
    expect(pdfHtml).toContain('已导出 2 个 PDF 文档')
    expect(pdfHtml).toContain('file-icon--pdf')
    expect(pdfHtml).not.toContain('file-icon--docx')

    const mixedHtml = renderToStaticMarkup(
      createElement(ExportDoneNotice, {
        files: ['C:/out/(S)交变电流.docx', 'C:/out/(S)交变电流.pdf'],
        onDismiss: () => {}
      })
    )
    expect(mixedHtml).toContain('已导出 2 个文档')
    expect(mixedHtml).toContain('file-icon--docx')
    expect(mixedHtml).toContain('file-icon--pdf')
  })
})
