import { readFileSync } from 'node:fs'
import JSZip from 'jszip'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { blankKeyPoints, buildDocument } from '@core/document/build'
import { writeDocx } from '@core/export/docx-writer'
import { importDocx } from '@core/import/import-docx'
import { createEmptyBundle, createEmptyProject, createKnowledge, createQuestion, para } from '@core/model/factory'
import { fromEditable, toEditable } from '@core/model/markup'
import { projectSchema } from '@core/model/schema'
import { createTable, deleteColumn, deleteRow, hasMerges, insertColumn, insertRow, layoutTable, mergeCells, normalizeTable, setColumnWidths, setRowHeight, splitCell } from '@core/model/table'
import type { Inline, Project, RichText, TableInline } from '@core/model/types'
import { decodeBundle, encodeBundle } from '@core/project-file/codec'
import { getPreset, setUserPresets, type FormatPreset } from '@core/presets'

const TEMPLATE = new Uint8Array(readFileSync('resources/templates/physics-default/template.docx'))
const cell = (text: string, extra: object = {}) => ({ content: [para(text)], ...extra })

/** 3 列：表头底纹；第一列“光”跨两行；最后一行跨两列；单元格中有红色加粗与公式 */
function sampleTable(): TableInline {
  return {
    type: 'table',
    colWidthsTwip: [1500, 3000, 3000],
    rows: [
      { cells: [cell('类别', { shading: 'F2F2F2' }), cell('单缝衍射', { shading: 'F2F2F2' }), cell('双缝干涉', { shading: 'F2F2F2' })] },
      { cells: [cell('条纹', { rowSpan: 2 }), { content: [{ inlines: [{ type: 'text', text: '中央宽' }, { type: 'text', text: '亮', marks: { bold: true, color: 'C00000' } }] }] }, cell('等宽')] },
      { cells: [{ content: [{ inlines: [{ type: 'math', latex: '\\Delta x=\\frac{L}{d}\\lambda' }] }] }, cell('间距相等')] },
      { cells: [cell('相同点'), cell('都是波特有的现象', { colSpan: 2 })] }
    ]
  }
}

function projectWith(content: RichText, presetId = 'lesson-v1'): Project {
  const p = createEmptyProject()
  p.presetId = presetId
  p.blocks = [createKnowledge({ title: '一、光的衍射', content })]
  return p
}

const TEST_HANDBOOK: FormatPreset = {
  ...getPreset('lesson-v1'),
  id: 'test-handbook',
  name: '知识点手册（测试）',
  kind: 'handbook',
  header: { variantSuffix: false, left: '知识单' },
  sectionNames: [],
  import: { renameLabels: {}, analysisColor: 'keep' },
  dictation: { enabled: true, colors: ['C00000', 'FF0000'], bold: true, minChars: 4 }
}

describe('表格的网格', () => {
  it('合并单元格占据的格子', () => {
    const g = layoutTable(sampleTable().rows)
    expect([g.rows, g.cols]).toEqual([4, 3])
    expect(g.placed[2]!.map((p) => p.col)).toEqual([1, 2]) // 第 3 行第 1 列被“条纹”占据
    expect(g.owner[2]![0]!.row).toBe(1)
    expect(g.placed[3]![1]).toMatchObject({ col: 1, colSpan: 2 })
    expect(hasMerges(sampleTable())).toBe(true)
  })

  it('调整行高后，增删行列、合并和拆分保留原行的最小高度', () => {
    const initial = createTable(3, 2)
    let t = setRowHeight(initial, 1, 720.2)
    expect(initial.rows[1]).not.toHaveProperty('minHeightTwip')
    expect(setRowHeight(t, 1, 720)).toBe(t)
    expect(setRowHeight(t, 4, 900)).toBe(t)
    t = insertRow(normalizeTable(t), 1)
    expect(t.rows.map(row => row.minHeightTwip)).toEqual([undefined, undefined, 720, undefined])
    t = deleteRow(deleteColumn(insertColumn(t, 1), 0), 0)
    t = mergeCells(t, { r0: 0, r1: 1, c0: 0, c1: 0 })
    expect(t.rows[1]?.minHeightTwip).toBe(720)
    t = splitCell(t, 0, 0)
    expect(t.rows.map(row => row.minHeightTwip)).toEqual([undefined, 720, undefined])
    expect(setRowHeight(t, 1, undefined).rows[1]).not.toHaveProperty('minHeightTwip')
  })

  it('增删行列（没有合并单元格时）', () => {
    let t = createTable(2, 2)
    t = insertRow(t, 1)
    t = insertColumn(t, 0)
    expect([t.rows.length, t.rows[0]!.cells.length]).toEqual([3, 3])
    t = deleteRow(deleteColumn(t, 2), 0)
    expect([t.rows.length, t.rows[0]!.cells.length]).toEqual([2, 2])
    expect(deleteRow(createTable(1, 2), 0).rows).toHaveLength(1)
  })
})

describe('表格的数据与输入框', () => {
  it('工程文件保存、读取（含合并、底纹、公式）', async () => {
    const b = createEmptyBundle()
    b.project.blocks = projectWith([para('前'), { inlines: [sampleTable()] }, para('后')]).blocks
    expect(projectSchema.safeParse(b.project).success).toBe(true)
    const back = await decodeBundle(await encodeBundle(b, { appVersion: '0.1.0' } as never))
    expect(back.project.blocks).toEqual(b.project.blocks)
  })

  it('输入框中表格显示为 ⟦表格N⟧，改其他文字不影响表格', () => {
    const rich: RichText = [para('如表所示：'), { inlines: [sampleTable()] }]
    const e = toEditable(rich)
    expect(e.text).toBe('如表所示：\n⟦表格1⟧')
    expect(fromEditable(e.text.replace('如表', '如下表'), e.objects)[1]).toEqual({ inlines: [sampleTable()] })
  })
})

describe('表格的排版与导出', () => {
  beforeAll(() => setUserPresets([TEST_HANDBOOK]))
  afterAll(() => setUserPresets([]))

  it('行高在教案、学案、工程和 Word 往返中保留，恢复自动后仍兼容第 28 版', async () => {
    const table = setRowHeight(sampleTable(), 2, 960)
    const project = projectWith([{ inlines: [table] }], 'test-handbook')
    const encoded = await encodeBundle({ project, assets: {} }, { appVersion: 'test' })
    const version = async (bytes: Uint8Array) => JSON.parse(await (await JSZip.loadAsync(bytes)).file('manifest.json')!.async('string')).formatVersion
    expect(await version(encoded)).toBe(29)
    const back = await decodeBundle(encoded)
    expect(back.project.blocks).toEqual(project.blocks)
    for (const variant of ['teacher', 'student'] as const) {
      const ir = buildDocument(back.project, variant)
      const run = ir.paragraphs.flatMap(p => p.runs).find(r => r.kind === 'table')
      expect(run?.table.rows.map(r => r.minHeightTwip)).toEqual([undefined, undefined, 960, undefined])
    }
    const bytes = await writeDocx({ ir: buildDocument(project, 'teacher'), assets: {}, title: '行高', template: TEMPLATE })
    const xml = await (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string')
    expect(xml.match(/<w:trHeight[^>]+>/g)).toEqual(['<w:trHeight w:val="960" w:hRule="atLeast"/>'])
    const imported = await importDocx(bytes, { presetId: 'test-handbook' })
    expect(JSON.stringify(imported.blocks)).toContain('"minHeightTwip":960')
    const reset = projectWith([{ inlines: [setRowHeight(table, 2, undefined)] }])
    expect(await version(await encodeBundle({ project: reset, assets: {} }, { appVersion: 'test' }))).toBe(28)
  })

  it('预览数据：列宽不超过栏宽；学生版挖空单元格中的重点', () => {
    const p = projectWith([{ inlines: [sampleTable()] }], 'test-handbook')
    const run = (v: 'teacher' | 'student') => buildDocument(p, v).paragraphs.flatMap((x) => x.runs).find((r) => r.kind === 'table')!
    const t = run('teacher')
    expect(t.kind === 'table' && t.table.colWidthsTwip).toEqual([1500, 3000, 3000])
    const s = run('student')
    const cellRuns = s.kind === 'table' ? s.table.rows[1]!.cells[1]!.paragraphs[0]!.runs : []
    expect(cellRuns.map((r) => (r.kind === 'text' ? { kind: r.kind, text: r.text } : r))).toEqual([{ kind: 'text', text: '中央宽' }, { kind: 'blank', widthChars: 4 }])
    // 单元格中的文字记下来源：可在预览中选中改格式
    const t2 = run('teacher')
    expect(t2.kind === 'table' && t2.table.rows[1]!.cells[1]!.paragraphs[0]!.runs[0]).toMatchObject({ src: { path: ['content', 0, 'inlines', 0, 'rows', 1, 'cells', 1, 'content', 0], inline: 0 } })
    // 教学案预设不挖空
    expect(blankKeyPoints(buildDocument(projectWith([{ inlines: [sampleTable()] }]), 'student').paragraphs[1]!, { ...getPreset('lesson-v1').dictation, enabled: false })).toBeDefined()
  })

  it('导出为 Word 表格：gridSpan、vMerge（续行单元格）、底纹、列宽；正文不以表格结尾', async () => {
    const bytes = await writeDocx({ ir: buildDocument(projectWith([{ inlines: [sampleTable()] }]), 'teacher'), assets: {}, title: 't', template: TEMPLATE })
    const doc = await (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string')
    const tbl = /<w:tbl>[\s\S]*?<\/w:tbl>/.exec(doc)![0]
    expect(tbl).toContain('<w:tblGrid><w:gridCol w:w="1500"/><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/></w:tblGrid>')
    expect(tbl).toContain('<w:vMerge w:val="restart"/>')
    expect(tbl.match(/<w:vMerge\/>/g)).toHaveLength(1)
    expect(tbl).toContain('<w:gridSpan w:val="2"/>')
    expect(tbl.match(/w:fill="F2F2F2"/g)).toHaveLength(3)
    expect(tbl.match(/<w:tr>/g)).toHaveLength(4)
    expect(doc).not.toMatch(/<\/w:tbl><w:sectPr/)
  })

  it('导出后再导入，表格结构与内容不变', async () => {
    const bytes = await writeDocx({ ir: buildDocument(projectWith([para('前'), { inlines: [sampleTable()] }]), 'teacher'), assets: {}, title: 't', template: TEMPLATE })
    const r = await importDocx(bytes, { presetId: 'test-handbook' })
    const tables: TableInline[] = []
    const walk = (v: unknown): void => {
      if (Array.isArray(v)) v.forEach(walk)
      else if (v !== null && typeof v === 'object') {
        if ((v as Inline).type === 'table') tables.push(v as TableInline)
        Object.values(v).forEach(walk)
      }
    }
    walk(r.blocks)
    expect(tables).toHaveLength(1)
    const t = tables[0]!
    expect(t.colWidthsTwip).toEqual([1500, 3000, 3000])
    const shape = t.rows.map((row) => row.cells.map((c) => [c.colSpan ?? 1, c.rowSpan ?? 1, c.shading ?? '']))
    expect(shape).toEqual([
      [[1, 1, 'F2F2F2'], [1, 1, 'F2F2F2'], [1, 1, 'F2F2F2']],
      [[1, 2, ''], [1, 1, ''], [1, 1, '']],
      [[1, 1, ''], [1, 1, '']],
      [[1, 1, ''], [2, 1, '']]
    ])
    const marks = t.rows[1]!.cells[1]!.content[0]!.inlines
    expect(marks.some((i) => i.type === 'text' && i.text === '亮' && i.marks?.bold === true && i.marks?.color === 'C00000')).toBe(true)
    expect(t.rows[2]!.cells[0]!.content[0]!.inlines[0]!.type).toBe('math')
  })

  it('示例知识点手册：三个表格（含合并单元格与图片）', async () => {
    const r = await importDocx(new Uint8Array(readFileSync('reference/samples/物理知识点手册_光/教案_T_知识点清单-光.docx')), { presetId: 'test-handbook' })
    const tables: TableInline[] = []
    const walk = (v: unknown): void => {
      if (Array.isArray(v)) v.forEach(walk)
      else if (v !== null && typeof v === 'object') {
        if ((v as Inline).type === 'table') tables.push(v as TableInline)
        Object.values(v).forEach(walk)
      }
    }
    walk(r.blocks)
    expect(tables.map((t) => [t.rows.length, layoutTable(t.rows).cols])).toEqual([[7, 2], [5, 3], [4, 3]])
    expect(tables[1]!.rows[4]!.cells[1]!.colSpan).toBe(2)
    expect(tables[2]!.rows[1]!.cells.slice(1).every((c) => c.content[0]!.inlines.some((i) => i.type === 'image'))).toBe(true)
  })
})

describe('合并与拆分单元格', async () => {
  const { mergeCells, splitCell, expandRect } = await import('@core/model/table')
  const filled = (rows: number, cols: number): TableInline => ({
    type: 'table',
    rows: Array.from({ length: rows }, (_, r) => ({ cells: Array.from({ length: cols }, (_, c) => cell(`${r}${c}`)) }))
  })
  const text = (t: TableInline): string[][] => t.rows.map((r) => r.cells.map((c) => c.content.map((p) => p.inlines.map((i) => (i.type === 'text' ? i.text : '')).join('')).join('/') + (c.colSpan ? `c${c.colSpan}` : '') + (c.rowSpan ? `r${c.rowSpan}` : '')))

  it('合并 2×2：保留左上角，其余内容接在后面', () => {
    const m = mergeCells(filled(3, 3), { r0: 0, c0: 0, r1: 1, c1: 1 })
    expect(text(m)).toEqual([['00/01/10/11c2r2', '02'], ['12'], ['20', '21', '22']])
    expect(layoutTable(m.rows).cols).toBe(3)
  })

  it('范围碰到合并单元格时扩大到完整包住它', () => {
    const m = mergeCells(filled(3, 3), { r0: 0, c0: 0, r1: 1, c1: 1 })
    const g = layoutTable(m.rows)
    expect(expandRect(g, { r0: 1, c0: 1, r1: 1, c1: 2 })).toEqual({ r0: 0, c0: 0, r1: 1, c1: 2 })
  })

  it('拆分：还原为 1×1，被覆盖的位置补空单元格，网格不变', () => {
    const m = mergeCells(filled(3, 3), { r0: 1, c0: 1, r1: 2, c1: 2 })
    expect(text(m)).toEqual([['00', '01', '02'], ['10', '11/12/21/22c2r2'], ['20']])
    const s = splitCell(m, 2, 2)
    expect(text(s)).toEqual([['00', '01', '02'], ['10', '11/12/21/22', ''], ['20', '', '']])
    expect(layoutTable(s.rows)).toMatchObject({ rows: 3, cols: 3 })
    expect(hasMerges(s)).toBe(false)
  })

  it('横向合并后拆分；不是合并单元格时拆分不改动', () => {
    const t = filled(2, 3)
    const m = mergeCells(t, { r0: 0, c0: 1, r1: 0, c1: 2 })
    expect(text(m)[0]).toEqual(['00', '01/02c2'])
    expect(text(splitCell(m, 0, 2))[0]).toEqual(['00', '01/02', ''])
    expect(splitCell(t, 0, 0)).toBe(t)
  })

  it('合并后导出再导入，合并关系不变', async () => {
    const m = mergeCells(filled(3, 3), { r0: 0, c0: 1, r1: 2, c1: 1 })
    const bytes = await writeDocx({ ir: buildDocument(projectWith([{ inlines: [m] }]), 'teacher'), assets: {}, title: 't', template: TEMPLATE })
    const r = await importDocx(bytes, { presetId: 'test-handbook' })
    const k = r.blocks.find((b) => b.type === 'knowledge')
    const t = k?.type === 'knowledge' ? (k.content.flatMap((p) => p.inlines).find((i) => i.type === 'table') as TableInline) : undefined
    expect(text(t!)).toEqual(text(m))
  })
})

describe('在预览中选中文字改格式', async () => {
  const { formatParagraphRange } = await import('@core/model/markup')
  const p = { inlines: [{ type: 'text' as const, text: '折射率较小的介质' }, { type: 'math' as const, latex: 'n' }, { type: 'text' as const, text: '称为光疏介质' }] }

  it('选中一段文字的一部分：拆开后只改选中的部分', () => {
    const out = formatParagraphRange(p, { inline: 0, offset: 3 }, { inline: 0, offset: 4 }, { combo: { bold: true, underline: true, color: 'C00000' } })!
    expect(out.inlines.slice(0, 3)).toEqual([
      { type: 'text', text: '折射率' },
      { type: 'text', text: '较', marks: { bold: true, underline: true, color: 'C00000' } },
      { type: 'text', text: '小的介质' }
    ])
  })

  it('跨过公式：文字与公式都改；倾斜不作用于公式', () => {
    const out = formatParagraphRange(p, { inline: 0, offset: 6 }, { inline: 2, offset: 2 }, { mark: 'bold' })!
    expect(out.inlines).toEqual([
      { type: 'text', text: '折射率较小的' },
      { type: 'text', text: '介质', marks: { bold: true } },
      { type: 'math', latex: 'n', bold: true },
      { type: 'text', text: '称为', marks: { bold: true } },
      { type: 'text', text: '光疏介质' }
    ])
    const it2 = formatParagraphRange(p, { inline: 1, offset: 0 }, { inline: 1, offset: 1 }, { mark: 'italic' })
    expect(it2).toBeNull()
  })

  it('再选中同一处再点一次取消，相邻文字合并回去；反向选择也可以', () => {
    const once = formatParagraphRange(p, { inline: 0, offset: 3 }, { inline: 0, offset: 5 }, { mark: 'underline' })!
    const twice = formatParagraphRange(once, { inline: 1, offset: 2 }, { inline: 1, offset: 0 }, { mark: 'underline' })!
    expect(twice).toEqual(p)
  })
})

describe('导入表格时整理单元格中的字体', () => {
  it('与正文相同的字体不记录：示例表格的单元格中不再满是“字体”标记', async () => {
    const r = await importDocx(new Uint8Array(readFileSync('reference/samples/物理知识点手册_光/教案_T_知识点清单-光.docx')), { presetId: 'test-handbook' })
    const tables: TableInline[] = []
    const walk = (v: unknown): void => {
      if (Array.isArray(v)) v.forEach(walk)
      else if (v !== null && typeof v === 'object') {
        if ((v as Inline).type === 'table') tables.push(v as TableInline)
        Object.values(v).forEach(walk)
      }
    }
    walk(r.blocks)
    const text = toEditable(tables[1]!.rows[1]!.cells[0]!.content).text
    expect(text).toBe('产生条件')
    const all = JSON.stringify(tables)
    expect(all).not.toContain('"font":"song"')
  })
})

describe('有合并单元格时增删行列', async () => {
  const { mergeCells, setColumnWidths } = await import('@core/model/table')
  const filled = (rows: number, cols: number): TableInline => ({
    type: 'table',
    colWidthsTwip: Array.from({ length: cols }, (_, i) => 1000 + i * 100),
    rows: Array.from({ length: rows }, (_, r) => ({ cells: Array.from({ length: cols }, (_, c) => cell(`${r}${c}`)) }))
  })
  const text = (t: TableInline): string[][] =>
    t.rows.map((r) => r.cells.map((c) => c.content.map((p) => p.inlines.map((i) => (i.type === 'text' ? i.text : '')).join('')).join('/') + (c.colSpan ? `c${c.colSpan}` : '') + (c.rowSpan ? `r${c.rowSpan}` : '')))
  // 第 2 列（c=1）的前两行合并成跨两行；第 3 行的后两列合并成跨两列
  const base = (): TableInline => mergeCells(mergeCells(filled(3, 3), { r0: 0, c0: 1, r1: 1, c1: 1 }), { r0: 2, c0: 1, r1: 2, c1: 2 })

  it('基础表格', () => {
    expect(text(base())).toEqual([['00', '01/11r2', '02'], ['10', '12'], ['20', '21/22c2']])
  })

  it('插入行：穿过跨行单元格时把它拉长；在表格边缘插入时补满格子', () => {
    expect(text(insertRow(base(), 1))).toEqual([['00', '01/11r3', '02'], ['', ''], ['10', '12'], ['20', '21/22c2']])
    expect(text(insertRow(base(), 0))[0]).toEqual(['', '', ''])
    expect(text(insertRow(base(), 3))[3]).toEqual(['', '', ''])
  })

  it('删除行：删去跨行单元格的起始行时，内容移到下一行；从上方跨过来的缩短', () => {
    expect(text(deleteRow(base(), 0))).toEqual([['10', '01/11', '12'], ['20', '21/22c2']])
    expect(text(deleteRow(base(), 1))).toEqual([['00', '01/11', '02'], ['20', '21/22c2']])
  })

  it('插入列：穿过跨列单元格时把它拉宽；新列取相邻列的宽度', () => {
    const t = insertColumn(base(), 2)
    expect(text(t)).toEqual([['00', '01/11r2', '', '02'], ['10', '', '12'], ['20', '21/22c3']])
    expect(t.colWidthsTwip).toEqual([1000, 1100, 1100, 1200])
    expect(layoutTable(t.rows).cols).toBe(4)
  })

  it('删除列：跨过这一列的合并单元格变窄；列宽随之减少', () => {
    const t = deleteColumn(base(), 2)
    expect(text(t)).toEqual([['00', '01/11r2'], ['10'], ['20', '21/22']])
    expect(t.colWidthsTwip).toEqual([1000, 1100])
    expect(text(deleteColumn(base(), 1))).toEqual([['00', '02'], ['10', '12'], ['20', '21/22']])
  })

  it('增删后网格仍然完整（每格都有单元格）', () => {
    for (const t of [insertRow(base(), 1), deleteRow(base(), 0), insertColumn(base(), 1), deleteColumn(base(), 1)]) {
      const g = layoutTable(t.rows)
      expect(g.owner.every((row) => row.length === g.cols && row.every((o) => o !== undefined))).toBe(true)
    }
  })

  it('设置列宽；不设时平分栏宽', () => {
    const t = setColumnWidths(createTable(2, 3), [1000, 2000, 3000])
    expect(t.colWidthsTwip).toEqual([1000, 2000, 3000])
    expect(setColumnWidths(t, undefined).colWidthsTwip).toBeUndefined()
  })

  it('题干中的表格按题干缩进扣减宽度并导出 tblInd，与正文左右对齐', async () => {
    const tbl = createTable(2, 2)
    const p = createEmptyProject()
    p.blocks = [
      {
        id: 'q1',
        type: 'question',
        question: createQuestion({
          kind: 'solve',
          stem: [{ inlines: [{ type: 'text', text: '实验如下：' }] }, { inlines: [tbl] }]
        })
      }
    ]
    const ir = buildDocument(p, 'teacher')
    const tblPara = ir.paragraphs.find((dp) => dp.runs.some((r) => r.kind === 'table'))!
    const docTbl = tblPara.runs.find((r) => r.kind === 'table')!
    if (docTbl.kind !== 'table') throw new Error()
    // 2 列平分 10133 = 5066 * 2 = 10132（不超出 10466 - 333）
    expect(docTbl.table.colWidthsTwip.reduce((a, b) => a + b, 0)).toBe(10132)

    const bytes = await writeDocx({ ir, assets: {}, title: 't', template: TEMPLATE })
    const JSZip = (await import('jszip')).default
    const zip = await JSZip.loadAsync(bytes)
    const docXml = await zip.file('word/document.xml')!.async('string')
    expect(docXml).toContain('<w:tblW w:w="10132" w:type="dxa"/>')
    expect(docXml).toContain('<w:jc w:val="left"/>')
    expect(docXml).toContain('<w:tblInd w:w="333" w:type="dxa"/>')
  })

  it('单表行距设置：在增删行列、合并拆分与工程保存读取后保持不变', async () => {
    const t0: TableInline = { ...createTable(2, 2), lineSpacing: 1.6 }
    const t1 = splitCell(mergeCells(insertColumn(insertRow(t0, 1), 1), { r0: 0, c0: 0, r1: 0, c1: 1 }), 0, 0)
    expect(t1.lineSpacing).toBe(1.6)

    const b = createEmptyBundle()
    b.project.blocks = projectWith([{ inlines: [t1] }]).blocks
    expect(projectSchema.safeParse(b.project).success).toBe(true)
    const back = await decodeBundle(await encodeBundle(b, { appVersion: '0.1.0' } as never))
    const inline = (back.project.blocks[0] as Extract<Project['blocks'][number], { type: 'knowledge' }>).content[0]!.inlines[0]!
    expect(inline.type === 'table' && inline.lineSpacing).toBe(1.6)
  })
})
