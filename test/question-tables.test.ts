import { readFileSync } from 'node:fs'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { buildDocument } from '@core/document/build'
import { writeDocx } from '@core/export/docx-writer'
import { createEmptyBundle, createEmptyProject, createQuestion, para } from '@core/model/factory'
import { createTable } from '@core/model/table'
import { liftStemTables } from '@core/model/question-tables'
import type { Project, Question, QuestionTable, RichParagraph } from '@core/model/types'
import { decodeBundle, encodeBundle } from '@core/project-file/codec'

const tablePara = (center = false): RichParagraph => ({ inlines: [createTable(2, 2)], ...(center ? { format: { align: 'center' as const } } : {}) })

function project(q: Partial<Question>): Project {
  const p = createEmptyProject()
  p.blocks = [{ id: 'q', type: 'question', question: createQuestion(q) }]
  return p
}

const outline = (p: Project, variant: 'teacher' | 'student' = 'student'): string[] =>
  buildDocument(p, variant).paragraphs.map(
    (d) =>
      `${d.style}${d.runs.some((r) => r.kind === 'table') ? `[表${d.editTarget?.paragraph}${d.align === 'center' ? '居中' : ''}]` : ''}${(d.floatingTables ?? []).map((t) => `⟶表${t.tableIndex}`).join('')}${(d.floatingImages ?? []).map(() => '⟶图').join('')}`
  )

const options = ['A', 'B', 'C', 'D'].map((label) => ({ label, content: para('选项') }))
const table = (placement: QuestionTable['placement'], extra: Partial<QuestionTable> = {}): QuestionTable => ({ table: createTable(2, 3), placement, ...extra })

describe('题干表格独立：旧数据迁移', () => {
  it('独占一段的表格移到 tables，设为居中，排在原来那一段之后；题图锚定的段落随之改正', () => {
    const q = createQuestion({
      stem: [para('第一段'), tablePara(), para('第二段'), tablePara(true)],
      figures: [{ assetId: 'a', widthEmu: 1, heightEmu: 1, placement: 'right', anchorParagraph: 2 }]
    })
    const out = liftStemTables(q)
    expect(out.stem.map((p) => (p.inlines[0]?.type === 'text' ? p.inlines[0].text : '?'))).toEqual(['第一段', '第二段'])
    expect(out.tables!.map((t) => [t.placement, t.anchorParagraph])).toEqual([
      ['center', 0],
      ['center', undefined]
    ])
    expect(out.figures[0]!.anchorParagraph).toBe(1)
    // 已移过的不变
    expect(liftStemTables(out)).toBe(out)
  })

  it('题干开头的表格（前面没有文字段落）留在题干中', () => {
    const q = createQuestion({ stem: [tablePara(), para('题干')] })
    expect(liftStemTables(q)).toBe(q)
  })

  it('排版不变：迁移前后段落顺序相同，表格居中', () => {
    const before = project({ stem: [para('第一段'), tablePara(), para('第二段')] })
    const after = project({ ...liftStemTables((before.blocks[0] as { question: Question }).question) })
    // 迁移前表格嵌在题干第 2 段（序号 1），迁移后是 tables 中的第 1 个（序号 0）
    expect(outline(before)).toEqual(['question', 'questionContinued[表1]', 'questionContinued'])
    expect(outline(after)).toEqual(['question', 'questionContinued[表0居中]', 'questionContinued'])
  })

  it('打开旧工程文件时自动迁移（综合题中的小题也是）', async () => {
    const bundle = createEmptyBundle()
    bundle.project.blocks = [
      { id: 'q', type: 'question', question: createQuestion({ stem: [para('题干'), tablePara()] }) },
      {
        id: 'c',
        type: 'composite',
        title: '材料',
        background: [],
        figures: [],
        items: [{ id: 'c1', type: 'question', question: createQuestion({ stem: [para('小题'), tablePara()] }) }],
        answer: [],
        analysis: [],
        layout: { studentSpaceLines: 0, teacherSpaceLines: 0, keepTogether: 'auto', pageBreakBefore: false }
      }
    ]
    const decoded = await decodeBundle(await encodeBundle(bundle, { appVersion: 't', now: new Date(0) }))
    const [q, c] = decoded.project.blocks
    expect(q?.type === 'question' && q.question.stem.length === 1 && q.question.tables?.length === 1).toBe(true)
    expect(c?.type === 'composite' && c.items[0]!.question.tables?.length === 1).toBe(true)
  })
})

describe('题干表格的位置', () => {
  it('题干下方：排在指定段落之后（不指定时在题干末尾），靠左；居中', () => {
    const p = project({ stem: [para('一'), para('二')], tables: [table('below', { anchorParagraph: 0 }), table('center')] })
    expect(outline(p)).toEqual(['question', 'questionContinued[表0]', 'questionContinued', 'questionContinued[表1居中]'])
  })

  it('题干右侧：环绕锚定段落；同一段已有右侧图时表格退回题干下方', () => {
    const p = project({ stem: [para('一'), para('二')], tables: [table('right', { anchorParagraph: 1 })] })
    expect(outline(p)).toEqual(['question', 'questionContinued⟶表0'])
    const withFig = project({
      stem: [para('一')],
      figures: [{ assetId: 'a', widthEmu: 900000, heightEmu: 600000, placement: 'right' }],
      tables: [table('right')]
    })
    expect(outline(withFig)).toEqual(['question⟶图', 'questionContinued[表0]'])
  })

  it('选项右侧：环绕第一行选项，自动排列时选项每行一项；与选项右侧图同时存在时表格排到最后', () => {
    const p = project({ stem: [para('题干')], options, tables: [table('right-items')] })
    expect(outline(p)).toEqual(['question', 'option⟶表0', 'option', 'option', 'option'])
    const both = project({
      stem: [para('题干')],
      options,
      figures: [{ assetId: 'a', widthEmu: 900000, heightEmu: 600000, placement: 'right-items' }],
      tables: [table('right-items')]
    })
    expect(outline(both)).toEqual(['question', 'option⟶图', 'option', 'option', 'option', 'questionContinued[表0]'])
  })

  it('某小问下方、全部文字下方', () => {
    const p = project({
      kind: 'solve',
      stem: [para('题干')],
      subQuestions: [
        { id: 's1', content: [para('小问一')] },
        { id: 's2', content: [para('小问二')] }
      ],
      tables: [table('below-all'), table('below-item', { anchorItem: 0 })]
    })
    expect(outline(p)).toEqual(['question', 'subQuestion', 'questionContinued[表1]', 'subQuestion', 'questionContinued[表0]'])
  })

  it('表格的引用指向 tables 中的位置（预览中拖动列宽写回）', () => {
    const p = project({ stem: [para('题干')], tables: [table('below'), table('right')] })
    const paras = buildDocument(p, 'teacher').paragraphs
    const run = paras.flatMap((d) => d.runs).find((r) => r.kind === 'table')
    expect(run?.kind === 'table' && run.ref?.path).toEqual(['question', 'tables', 0, 'table'])
    expect(paras[0]!.floatingTables?.[0]?.ref?.path).toEqual(['question', 'tables', 1, 'table'])
  })
})

describe('题干表格的导出', () => {
  const tpl = new Uint8Array(readFileSync('resources/templates/physics-default/template.docx'))
  const docXml = async (p: Project): Promise<string> =>
    (await JSZip.loadAsync(await writeDocx({ ir: buildDocument(p, 'teacher'), assets: {}, title: 't', template: tpl }))).file('word/document.xml')!.async('string')

  it('题干右侧：浮动表格（靠栏右边）写在锚定段落之前', async () => {
    const xml = await docXml(project({ stem: [para('题干文字')], tables: [table('right')] }))
    const tbl = xml.indexOf('<w:tbl>')
    expect(xml).toContain('w:tblpXSpec="right"')
    expect(xml).toContain('<w:tblOverlap w:val="never"/>')
    expect(tbl).toBeGreaterThan(-1)
    expect(tbl).toBeLessThan(xml.indexOf('题干文字'))
  })

  it('居中：表格居中；题干下方：与题干缩进对齐', async () => {
    const center = await docXml(project({ stem: [para('题干')], tables: [table('center')] }))
    expect(/<w:tbl><w:tblPr><w:tblW[^>]*\/><w:jc w:val="center"\/>/.test(center)).toBe(true)
    const below = await docXml(project({ stem: [para('题干')], tables: [table('below')] }))
    expect(below).toContain('<w:tblInd w:w=')
  })
})
