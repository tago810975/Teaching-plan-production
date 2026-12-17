import { readFileSync } from 'node:fs'
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { buildDocument } from '@core/document/build'
import { writeDocx } from '@core/export/docx-writer'
import { createEmptyBundle, para } from '@core/model/factory'
import { createTable, insertRow } from '@core/model/table'
import { createAsset, decodeBundle, encodeBundle } from '@core/project-file/codec'
import { listFigures } from '@core/model/figure-refs'
import { initEditorState, reduceAt } from '../../src/renderer/src/state/store'
import { toDraft, toTable } from '../../src/renderer/src/panels/table-draft'

it('仅缩放合并单元格的指定图片，支持撤销重做，工程与两版 Word 保持等比例尺寸', async () => {
  const bundle = createEmptyBundle()
  const asset = await createAsset(new Uint8Array([1, 2, 3]), 'image/png')
  bundle.assets[asset.id] = asset
  const image = { type: 'image' as const, assetId: asset.id, widthEmu: 3600000, heightEmu: 1800000 }
  const table = createTable(1, 1)
  table.colWidthsTwip = [1200, 1800]
  table.rows[0]!.cells = [{ colSpan: 2, content: [{ inlines: [image, image] }] }]
  bundle.project.blocks = [{ id: 'p', type: 'paragraph', content: [{ inlines: [table] }] }]
  const preview = buildDocument(bundle.project, 'teacher').paragraphs[0]!.runs[0]!
  if (preview.kind !== 'table') throw new Error('表格丢失')
  const run = preview.table.rows[0]!.cells[0]!.paragraphs[0]!.runs[1]!
  if (run.kind !== 'image' || !run.cellRef) throw new Error('图片缺少编辑位置')
  const max = (3000 - 170) * 635
  expect(run.widthEmu).toBe(max)
  expect(image.widthEmu).toBe(3600000)
  const action = { type: 'set-table-image-width' as const, ref: run.cellRef, assetId: asset.id, widthEmu: 846000 }
  const initial = initEditorState(bundle)
  expect(reduceAt(initial, { ...action, assetId: '已替换' }, 900)).toBe(initial)
  const edited = reduceAt(initial, action, 1000)
  expect(reduceAt(edited, action, 1100)).toBe(edited)
  const undone = reduceAt(edited, { type: 'undo' }, 2000)
  expect(undone.bundle.project.blocks).toEqual(bundle.project.blocks)
  const redone = reduceAt(undone, { type: 'redo' }, 3000)
  const { project, assets } = await decodeBundle(await encodeBundle(redone.bundle, { appVersion: 'test' }))
  expect(listFigures(project.blocks).map(e => e.figure.widthEmu)).toEqual([3600000, 846000])
  const template = new Uint8Array(readFileSync('resources/templates/physics-default/template.docx'))
  for (const variant of ['teacher', 'student'] as const) {
    const ir = buildDocument(project, variant)
    const bytes = await writeDocx({ ir, assets, title: 'test', template })
    const xml = await (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string')
    expect(xml).toContain(`<wp:extent cx="${max}" cy="${max / 2}"/>`)
    expect(xml).toContain('<wp:extent cx="846000" cy="423000"/>')
  }
})

it('编辑混合对齐的单元格保留原段落格式，左对齐只清除对齐属性', () => {
  const shape = createTable(1, 1)
  const cell = shape.rows[0]!.cells[0]!
  cell.content = [
    { ...para('标题'), format: { align: 'center', font: 'hei' } },
    { ...para('落款'), format: { align: 'right' } }
  ]
  const cells = toDraft(shape)
  const draft = cells[0]![0]!
  expect(draft.align).toBeNull()
  expect(toTable({ shape, cells })).toEqual(shape)
  draft.align = 'left'
  expect(toTable({ shape, cells }).rows[0]!.cells[0]!.content).toEqual([
    { ...para('标题'), format: { font: 'hei' } }, para('落款')
  ])
  expect(cell.content[0]!.format?.align).toBe('center')
})

it('空格预设和多段对齐经插行、工程读写、两版预览和 Word 导出后保留', async () => {
  const shape = createTable(1, 2)
  const cells = toDraft(shape)
  cells[0]![0]!.align = 'center'
  cells[0]![1]!.align = 'right'
  cells[0]![1]!.text = '第一行\n第二行'
  const inserted = insertRow(toTable({ shape, cells }), 0)
  const next = toDraft(inserted)
  expect(next[1]!.map(c => c.align)).toEqual(['center', 'right'])
  next[1]![0]!.text = '居中'
  const table = toTable({ shape: inserted, cells: next })
  const bundle = createEmptyBundle()
  bundle.project.blocks = [{ id: 't', type: 'paragraph', content: [{ inlines: [table] }] }]
  const { project } = await decodeBundle(await encodeBundle(bundle, { appVersion: 'test' }))
  const template = new Uint8Array(readFileSync('resources/templates/physics-default/template.docx'))
  for (const variant of ['teacher', 'student'] as const) {
    const ir = buildDocument(project, variant)
    const run = ir.paragraphs[0]!.runs[0]!
    if (run.kind !== 'table') throw new Error('表格丢失')
    expect(run.table.rows[1]!.cells.flatMap(c => c.paragraphs.map(p => p.align))).toEqual(['center', 'right', 'right'])
    const bytes = await writeDocx({ ir, assets: {}, title: 'test', template })
    const xml = await (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string')
    const rows = xml.split('<w:tr>')
    expect(rows[1]!.split('</w:tr>')[0]!.match(/<w:jc w:val="left"/g)).toHaveLength(2)
    const row = rows[2]!.split('</w:tr>')[0]!
    expect(row.match(/<w:jc w:val="center"/g)).toHaveLength(1)
    expect(row.match(/<w:jc w:val="right"/g)).toHaveLength(2)
  }
})
