import { readFileSync } from 'node:fs'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { buildDocument } from '@core/document/build'
import { BODY_LINE_HEIGHT_TWIP } from '@core/document/styles'
import { writeDocx } from '@core/export/docx-writer'
import { createComposite, createEmptyProject, createKnowledge, createQuestion, createToc, para } from '@core/model/factory'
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
    const text = setParagraphLayout(block, { pageBreakBefore: true, spaceBeforeLines: 1, spaceAfterLines: 2 }, 1)
    project.blocks = [setParagraphLayout(text, { pageBreakBefore: true, spaceAfterLines: 3 }, 2)]
    for (const variant of ['teacher', 'student'] as const) {
      const ir = buildDocument(project, variant)
      expect(ir.paragraphs.map(p => !!p.pageBreakBefore)).toEqual([false, true, false, false, true, false])
      expect(ir.paragraphs[1]).toMatchObject({ spacerTwip: BODY_LINE_HEIGHT_TWIP, keepNext: true })
      expect(ir.paragraphs[3]).toMatchObject({ spacerTwip: 2 * BODY_LINE_HEIGHT_TWIP, editTarget: { field: 'content', paragraph: 1 } })
      expect(ir.paragraphs[5]).toMatchObject({ spacerTwip: 3 * BODY_LINE_HEIGHT_TWIP, editTarget: { field: 'content', paragraph: 2 } })
      const template = readFileSync('resources/templates/physics-default/template.docx')
      const bytes = await writeDocx({ ir, title: '分页', template, assets: {} })
      const xml = await (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string')
      expect(xml.match(/<w:pageBreakBefore\/>/g)).toHaveLength(2)
      expect(xml).toMatch(/<w:pageBreakBefore\/>[^<]*(?:(?!<\/w:p>).)*w:line="312" w:lineRule="exact"/)
      expect(xml).toContain('w:line="624" w:lineRule="exact"')
      expect(xml).toContain('w:line="936" w:lineRule="exact"')
      expect(xml).toContain('<w:tbl>')
    }
  })
})

it('所有模块保存重开后按版本保留前留白，前留白与内容同页', async () => {
  const project = createEmptyProject()
  const layout = { studentBeforeLines: 2, teacherBeforeLines: 3 }
  const question = createQuestion({ layout, stem: [para('题干')], subQuestions: [{ id: 'sub', content: [para('小问')], ...layout }] })
  project.blocks = [
    createToc({ spaceBeforeLines: 1 }),
    { type: 'title', id: 't', text: '标题', spaceBeforeLines: 1 },
    { type: 'section', id: 's', text: '栏目', spaceBeforeLines: 1 },
    { type: 'topic', id: 'g', text: '题型', spaceBeforeLines: 1 },
    { type: 'worksheet', id: 'w', title: '作业', fields: [], spaceBeforeLines: 1 },
    setParagraphLayout(body(), { spaceBeforeLines: 1, pageBreakBefore: true }),
    createKnowledge({ layout, title: '知识点', content: [{ ...para('内容'), format: { spaceBeforeLines: 1 } }] }),
    createComposite({ layout, title: '综合题' }),
    { type: 'question', id: 'q', question }
  ]
  const saved = await encodeBundle({ project, assets: {} }, { appVersion: 'test' })
  const reopened = (await decodeBundle(saved)).project
  for (const variant of ['teacher', 'student'] as const) {
    const { paragraphs } = buildDocument(reopened, variant)
    const n = variant === 'student' ? 2 : 3
    const gaps = paragraphs.filter(p => p.leadingSpace)
    expect(gaps.map(p => p.spacerTwip! / BODY_LINE_HEIGHT_TWIP)).toEqual([1, 1, 1, 1, 1, 1, n, 1, n, n, n])
    expect(gaps.every(p => p.keepNext)).toBe(true)
    expect(gaps[5]?.pageBreakBefore).toBe(true)
    expect(paragraphs[paragraphs.indexOf(gaps[5]!) + 1]?.pageBreakBefore).toBeUndefined()
  }
})

it('旧正文两版共用换页和空行，单独取消教案换页并清零留白后学案不变', async () => {
  const project = createEmptyProject()
  const old = setParagraphLayout(body(), { pageBreakBefore: true, spaceBeforeLines: 2, spaceAfterLines: 3 })
  project.blocks = [{ type: 'title', id: 't', text: '标题' }, setParagraphLayout(old, {
    teacherPageBreakBefore: false, teacherBeforeLines: 0, teacherSpaceLines: 0
  })]
  const { project: reopened } = await decodeBundle(await encodeBundle({ project, assets: {} }, { appVersion: 'test' }))
  for (const variant of ['teacher', 'student'] as const) {
    const ir = buildDocument(reopened, variant)
    const rows = ir.paragraphs.filter(p => p.sourceBlockId === old.id)
    expect(rows.filter(p => p.spacerTwip).map(p => p.spacerTwip)).toEqual(variant === 'teacher' ? [] : [624, 936])
    expect(!!rows[0]?.pageBreakBefore).toBe(variant === 'student')
    const template = readFileSync('resources/templates/physics-default/template.docx')
    const doc = await writeDocx({ ir, title: '版式', assets: {}, template })
    const xml = await (await JSZip.loadAsync(doc)).file('word/document.xml')!.async('string')
    expect(xml.includes('<w:pageBreakBefore/>')).toBe(variant === 'student')
  }
})

it('标题、知识点、综合题、题目及小问分别按版本换页', async () => {
  const project = createEmptyProject()
  const layout = { teacherPageBreakBefore: true, studentPageBreakBefore: false, teacherBeforeLines: 1, studentSpaceLines: 2 }
  const question = createQuestion({ layout, stem: [para('题干')], subQuestions: [{ id: 'sub', content: [para('小问')], ...layout }] })
  project.blocks = [
    body(),
    { id: 't', type: 'title', text: '大标题', ...layout },
    { id: 's', type: 'section', text: '栏目', ...layout },
    { id: 'g', type: 'topic', text: '题型', ...layout },
    createKnowledge({ id: 'k', title: '知识', layout, content: [{ ...para('内容'), format: { studentPageBreakBefore: true } }] }),
    createComposite({ id: 'c', title: '综合题', layout, items: [{ id: 'q', type: 'question', question }] })
  ]
  const { project: reopened } = await decodeBundle(await encodeBundle({ project, assets: {} }, { appVersion: 'test' }))
  const teacher = buildDocument(reopened, 'teacher').paragraphs
  const student = buildDocument(reopened, 'student').paragraphs
  const ids = ['t', 's', 'g', 'k', 'c', 'q', 'sub']
  expect(teacher.filter(p => p.pageBreakBefore).map(p => p.sourceBlockId)).toEqual(ids)
  expect(student.filter(p => p.pageBreakBefore).map(p => p.sourceBlockId)).toEqual(['k'])
  expect(student.filter(p => p.spacerTwip === 624).map(p => p.sourceBlockId)).toEqual(['t', 's', 'g', 'k', 'sub', 'q', 'c'])
})
