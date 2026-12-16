import { readFileSync } from 'node:fs'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { buildDocument } from '@core/document/build'
import { BODY_LINE_HEIGHT_TWIP } from '@core/document/styles'
import { writeDocx } from '@core/export/docx-writer'
import { createEmptyProject, para } from '@core/model/factory'
import { paragraphLayout, setParagraphLayout } from '@core/model/paragraph-format'
import { createTable } from '@core/model/table'
import type { ParagraphBlock } from '@core/model/types'
import { decodeBundle, encodeBundle } from '@core/project-file/codec'

const body = (): ParagraphBlock => ({
  id: 'body', type: 'paragraph', shaded: true,
  content: [para('第一段'), { ...para('第二段'), format: { firstLineChars: 2, align: 'center' } }, para('第三段')]
})

describe('正文段落的换页与段后空行', () => {
  it('预览只改指定段落，取消后保留原有的缩进与对齐', () => {
    const original = body()
    const changed = setParagraphLayout(original, { pageBreakBefore: true, spaceAfterLines: 3 }, 1)
    expect(changed.content[0]).toBe(original.content[0])
    expect(changed.content[2]).toBe(original.content[2])
    expect(paragraphLayout(changed, 1)).toMatchObject({ pageBreakBefore: true, spaceAfterLines: 3 })
    expect(setParagraphLayout(changed, { pageBreakBefore: false, spaceAfterLines: 0 }, 1)).toEqual(original)
    expect(setParagraphLayout(original, { spaceAfterLines: 0 })).toBe(original)
    expect(setParagraphLayout(original, { pageBreakBefore: true }, 9)).toBe(original)
  })

  it('大纲针对首段和末段，保留中间段落的格式，工程保存重开不丢失', async () => {
    const block = body()
    block.content[1]!.format!.spaceAfterLines = 1
    const changed = setParagraphLayout(block, { pageBreakBefore: true, spaceAfterLines: 4 })
    expect(changed.content.map(p => p.format)).toEqual([
      { pageBreakBefore: true }, block.content[1]!.format, { spaceAfterLines: 4 }
    ])
    const project = createEmptyProject()
    project.blocks = [changed]
    const saved = await encodeBundle({ project, assets: {} }, { appVersion: 'test' })
    expect((await decodeBundle(saved)).project.blocks).toEqual([changed])
  })

  it('空正文可预设格式，首个可见段落不会多出空白首页', () => {
    const empty = { ...body(), content: [] }
    const changed = setParagraphLayout(empty, { pageBreakBefore: true, spaceAfterLines: 2 })
    expect(changed.content).toEqual([{ inlines: [], format: { pageBreakBefore: true, spaceAfterLines: 2 } }])
    const project = createEmptyProject()
    project.blocks = [{ ...body(), id: 'intro', onlyIn: 'teacher' }, changed]
    expect(buildDocument(project, 'teacher').paragraphs.at(-2)?.pageBreakBefore).toBe(true)
    expect(buildDocument(project, 'student').paragraphs[0]?.pageBreakBefore).toBeUndefined()
  })

  it('正文文字与独立表格均可分页，教案、学案与 Word 保留空行和换页', async () => {
    const project = createEmptyProject()
    const block = body()
    block.content[2] = { inlines: [createTable(2, 2)] }
    const text = setParagraphLayout(block, { pageBreakBefore: true, spaceAfterLines: 2 }, 1)
    project.blocks = [setParagraphLayout(text, { pageBreakBefore: true, spaceAfterLines: 3 }, 2)]
    for (const variant of ['teacher', 'student'] as const) {
      const ir = buildDocument(project, variant)
      expect(ir.paragraphs.map(p => !!p.pageBreakBefore)).toEqual([false, true, false, true, false])
      expect(ir.paragraphs[2]).toMatchObject({ spacerTwip: 2 * BODY_LINE_HEIGHT_TWIP, editTarget: { field: 'content', paragraph: 1 } })
      expect(ir.paragraphs[4]).toMatchObject({ spacerTwip: 3 * BODY_LINE_HEIGHT_TWIP, editTarget: { field: 'content', paragraph: 2 } })
      const template = readFileSync('resources/templates/physics-default/template.docx')
      const bytes = await writeDocx({ ir, title: '分页', template, assets: {} })
      const xml = await (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string')
      expect(xml.match(/<w:pageBreakBefore\/>/g)).toHaveLength(2)
      expect(xml).toContain('w:line="624" w:lineRule="exact"')
      expect(xml).toContain('w:line="936" w:lineRule="exact"')
      expect(xml).toContain('<w:tbl>')
    }
  })
})
