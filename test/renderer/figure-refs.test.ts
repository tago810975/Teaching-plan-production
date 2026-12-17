import { describe, expect, it } from 'vitest'
import { createComposite, createEmptyBundle, createKnowledge, createQuestion, newId, para } from '@core/model/factory'
import { buildDocument } from '@core/document/build'
import { blankKeyPoints } from '@core/document/layout/student'
import { createAsset, decodeBundle, encodeBundle } from '@core/project-file/codec'
import { figureFieldId, figureRefKey, listFigures, optionFigureRef, replaceFigureAssets } from '@core/model/figure-refs'
import type { Block, ImageInline, QuestionFigure, TableInline } from '@core/model/types'
import { initEditorState, reduceAt } from '../../src/renderer/src/state/store'

const fig = (assetId: string): QuestionFigure => ({ assetId, widthEmu: 1000, heightEmu: 500, placement: 'below' })

function sample(): Block[] {
  const q = createQuestion()
  q.figures = [fig('q-0')]
  q.answerFigures = [fig('qa-0')]
  q.analysisFigures = [fig('qn-0'), fig('qn-1')]
  const item = createQuestion()
  item.figures = [fig('i-0')]
  return [
    { id: 'k', type: 'knowledge', title: '加速电场', paragraphs: [], figures: [fig('k-0')] } as unknown as Block,
    { id: 'q', type: 'question', question: q } as Block,
    { id: 'c', type: 'composite', title: '综合题', background: [], figures: [fig('c-0')], items: [{ id: 'ci', type: 'question', question: item }] } as unknown as Block
  ]
}

describe('工程中的插图', () => {
  it('学案挖空合并文字后，图片仍指向原来的单元格内容', () => {
    const { project } = createEmptyBundle()
    const image: ImageInline = { type: 'image', assetId: 'img', widthEmu: 360000, heightEmu: 180000 }
    const text = { type: 'text' as const, text: '重点', marks: { color: 'FF0000' } }
    const content = [{ inlines: [text, text, image] }]
    const table: TableInline = { type: 'table', rows: [{ cells: [{ content }] }] }
    project.blocks = [{ type: 'paragraph', id: 'p', content: [{ inlines: [table] }] }]
    const p = buildDocument(project, 'teacher').paragraphs[0]!
    const run = blankKeyPoints(p, { enabled: true, colors: ['FF0000'], bold: false, minChars: 2 }).runs[0]!
    if (run.kind !== 'table') throw new Error('预览缺少表格')
    const preview = run.table.rows[0]!.cells[0]!.paragraphs[0]!.runs[1]!
    if (preview.kind !== 'image') throw new Error('挖空后图片应紧跟空白')
    expect(listFigures(project.blocks)[0]!.ref).toEqual({ ...preview.cellRef, kind: 'table', assetId: 'img' })
  })

  it('跨行合并后用实际列号显示，右键与批量列表定位同一张图，重复用图可独立重绘、保存和撤销', async () => {
    const bundle = createEmptyBundle()
    const original = await createAsset(new Uint8Array([1, 2, 3]), 'image/png')
    const svg = await createAsset(new TextEncoder().encode('<svg width="40" height="10"/>'), 'image/svg+xml')
    bundle.assets[original.id] = original
    const image: ImageInline = { type: 'image', assetId: original.id, widthEmu: 360000, heightEmu: 180000 }
    const table: TableInline = {
      type: 'table',
      rows: [
        { cells: [{ rowSpan: 2, content: [para('合并')] }, { content: [{ inlines: [image] }] }] },
        { cells: [{ content: [para('说明'), { inlines: [image, { type: 'text', text: '图' }, image] }] }] }
      ]
    }
    bundle.project.blocks = [{ type: 'paragraph', id: 'p', content: [{ inlines: [table] }] }]
    const entries = listFigures(bundle.project.blocks)
    expect(new Set(entries.map((e) => figureRefKey(e.ref))).size).toBe(3)
    const target = entries[2]!
    expect(target.tablePosition).toEqual({ table: 1, row: 2, column: 2, image: 2 })
    const run = buildDocument(bundle.project, 'teacher').paragraphs[0]!.runs[0]!
    if (run.kind !== 'table') throw new Error('预览缺少表格')
    const preview = run.table.rows[1]!.cells[0]!.paragraphs[1]!.runs[2]!
    if (preview.kind !== 'image') throw new Error('预览缺少图片')
    expect(target.ref).toEqual({ ...preview.cellRef, kind: 'table', assetId: original.id })
    const state = reduceAt(initEditorState(bundle), {
      type: 'replace-figure-assets', assets: [svg], changes: [{ ref: target.ref, assetId: svg.id, aspect: 4 }]
    }, 1000)
    const reopened = await decodeBundle(await encodeBundle(state.bundle, { appVersion: '0.8.0' }))
    const after = listFigures(reopened.project.blocks)
    expect(after.map((e) => e.figure.assetId)).toEqual([original.id, original.id, svg.id])
    expect(after[2]!.figure).toMatchObject({ widthEmu: 360000, heightEmu: 90000 })
    expect(reopened.assets[svg.id]?.mime).toBe('image/svg+xml')
    const stale = replaceFigureAssets(reopened.project.blocks, [{ ref: target.ref, assetId: 'stale' }])
    expect(listFigures(stale)[2]!.figure.assetId).toBe(svg.id)
    expect(listFigures(reduceAt(state, { type: 'undo' }, 2000).bundle.project.blocks)).toEqual(entries)
  })

  it('批量处理知识点、独立题干表格、嵌套表格、综合题与小问中的图片', () => {
    const image: ImageInline = { type: 'image', assetId: 'old', widthEmu: 100, heightEmu: 80 }
    const table: TableInline = { type: 'table', rows: [{ cells: [{ content: [{ inlines: [image] }] }] }] }
    const content = [{ inlines: [table] }]
    const question = createQuestion({
      tables: [{ table, placement: 'right' }],
      subQuestions: [{ id: 'sub', content, options: [{ label: 'A', content: { inlines: [table] } }] }],
      answer: content, review: content, analysis: content, figures: [fig('stem')]
    })
    const blocks: Block[] = [
      createKnowledge({ content: [{ inlines: [{ type: 'table', rows: [{ cells: [{ content }] }] }] }] }),
      createComposite({ background: content, analysis: content, items: [{ id: 'q', type: 'question', question }] })
    ]
    const entries = listFigures(blocks)
    expect(entries.filter((e) => e.list === 'table')).toHaveLength(9)
    const updated = replaceFigureAssets(blocks, entries.map((e, i) => ({ ref: e.ref, assetId: String(i) })))
    expect(listFigures(updated).map((e) => e.figure.assetId)).toEqual(entries.map((_, i) => String(i)))
    expect(listFigures(blocks)).toEqual(entries)
  })

  it('按文档顺序列出全部 6 个位置的插图', () => {
    const list = listFigures(sample())
    expect(list.map((e) => `${e.owner}/${e.list}/${e.figure.assetId}`)).toEqual([
      'knowledge/figures/k-0',
      'question/figures/q-0',
      'question/answer/qa-0',
      'question/analysis/qn-0',
      'question/analysis/qn-1',
      'composite/figures/c-0',
      'question/figures/i-0'
    ])
    expect(list[4]!.ref).toEqual({ blockId: 'q', figureIndex: 1, list: 'analysis' })
    expect(list[6]!.ref).toEqual({ blockId: 'ci', figureIndex: 0 })
    expect(figureFieldId('answer', 2)).toBe('figure:answer:2')
  })

  it('批量替换只影响指定的插图；给出宽高比时按宽度调整高度', () => {
    const blocks = replaceFigureAssets(sample(), [
      { ref: { blockId: 'q', figureIndex: 1, list: 'analysis' }, assetId: 'new-1' },
      { ref: { blockId: 'ci', figureIndex: 0 }, assetId: 'new-2', aspect: 4 },
      { ref: { blockId: 'k', figureIndex: 0 }, assetId: 'new-3' }
    ])
    expect(listFigures(blocks).map((e) => e.figure.assetId)).toEqual(['new-3', 'q-0', 'qa-0', 'qn-0', 'new-1', 'c-0', 'new-2'])
    expect(listFigures(blocks)[6]!.figure.heightEmu).toBe(250)
  })

  it('编辑器中批量替换：图片资源一并加入，一步撤销', () => {
    const bundle = createEmptyBundle()
    bundle.project.blocks = sample()
    let s = initEditorState(bundle)
    const asset = { id: 'new-1', mime: 'image/png', data: new Uint8Array([1]) }
    s = reduceAt(s, { type: 'replace-figure-assets', assets: [asset], changes: [{ ref: { blockId: 'k', figureIndex: 0 }, assetId: 'new-1' }, { ref: { blockId: 'q', figureIndex: 0 }, assetId: 'new-1' }] }, 1000)
    expect(listFigures(s.bundle.project.blocks).slice(0, 2).map((e) => e.figure.assetId)).toEqual(['new-1', 'new-1'])
    expect(s.bundle.assets['new-1']).toBe(asset)
    s = reduceAt(s, { type: 'undo' }, 5000)
    expect(listFigures(s.bundle.project.blocks).slice(0, 2).map((e) => e.figure.assetId)).toEqual(['k-0', 'q-0'])
    void newId
  })

  it('转移插图（move-figure）：切换到目标块与插图组并一步撤销', () => {
    const bundle = createEmptyBundle()
    bundle.project.blocks = sample()
    let s = initEditorState(bundle)
    s = { ...s, selectedBlockId: 'q' }

    // 把第 1 道题的题图 q-0 移到综合题小题 ci 的解析插图组
    s = reduceAt(s, { type: 'move-figure', from: { blockId: 'q', figureIndex: 0 }, to: { blockId: 'ci', list: 'analysis' } }, 1000)
    expect(s.selectedBlockId).toBe('ci')
    expect(s.focusRequest).toEqual({
      blockId: 'ci',
      field: 'figure:analysis:0',
      paragraph: 0,
      before: '',
      after: '',
      nonce: s.revision
    })
    const movedList = listFigures(s.bundle.project.blocks)
    expect(movedList.find((e) => e.figure.assetId === 'q-0')?.ref).toEqual({ blockId: 'ci', figureIndex: 0, list: 'analysis' })
    expect(movedList.filter((e) => e.ref.blockId === 'q' && e.list === 'figures')).toHaveLength(0)

    // 一步撤销：插图回到原题原组，selectedBlockId 恢复为 q
    s = reduceAt(s, { type: 'undo' }, 5000)
    expect(s.selectedBlockId).toBe('q')
    expect(listFigures(s.bundle.project.blocks).find((e) => e.figure.assetId === 'q-0')?.ref).toEqual({ blockId: 'q', figureIndex: 0 })
  })

  it('广义转移（move-image）：题图 ↔ 选项互转，定位到对应字段并一步撤销', () => {
    const bundle = createEmptyBundle()
    const q = createQuestion({
      stem: [{ inlines: [{ type: 'text', text: '选择' }] }],
      figures: [fig('stem-0')],
      options: [
        { label: 'A', content: { inlines: [] } },
        { label: 'B', content: { inlines: [] } }
      ]
    })
    bundle.project.blocks = [{ id: 'q', type: 'question', question: q }]
    let s = initEditorState(bundle)

    // 1. 题图 → 选项 A
    s = reduceAt(
      s,
      { type: 'move-image', from: { kind: 'figure', ref: { blockId: 'q', figureIndex: 0 } }, to: { kind: 'option', blockId: 'q', optionIndex: 0 } },
      1000
    )
    expect(s.focusRequest?.field).toBe('option:0')
    const afterToOpt = s.bundle.project.blocks[0]!
    if (afterToOpt.type !== 'question') throw new Error('expected question')
    expect(afterToOpt.question.figures).toEqual([])
    expect(afterToOpt.question.options[0]!.content.inlines[0]).toMatchObject({ type: 'image', assetId: 'stem-0' })

    // 2. 选项 A 图片 → 解析插图
    s = reduceAt(
      s,
      { type: 'move-image', from: { kind: 'option', ref: { blockId: 'q', option: 0, inline: 0 } }, to: { kind: 'figure', blockId: 'q', list: 'analysis' } },
      3000
    )
    expect(s.focusRequest?.field).toBe('figure:analysis:0')
    expect(listFigures(s.bundle.project.blocks).find((e) => e.figure.assetId === 'stem-0')?.ref).toEqual({
      blockId: 'q',
      figureIndex: 0,
      list: 'analysis'
    })

    // 撤销第 2 步回到选项 A；再撤销第 1 步回到题图
    s = reduceAt(s, { type: 'undo' }, 5000)
    const afterUndo1 = s.bundle.project.blocks[0]!
    if (afterUndo1.type !== 'question') throw new Error('expected question')
    expect(afterUndo1.question.options[0]!.content.inlines[0]).toMatchObject({ type: 'image', assetId: 'stem-0' })
    s = reduceAt(s, { type: 'undo' }, 7000)
    expect(listFigures(s.bundle.project.blocks).find((e) => e.figure.assetId === 'stem-0')?.ref).toEqual({ blockId: 'q', figureIndex: 0 })
  })

  it('选项图片纳入 listFigures 与 replaceFigureAssets，替换后保持宽度按新宽高比更新高度并可一步撤销', () => {
    const bundle = createEmptyBundle()
    const optImg = { type: 'image' as const, assetId: 'opt-old', widthEmu: 1000, heightEmu: 500 }
    const q = createQuestion({
      stem: [{ inlines: [{ type: 'text', text: '选图' }] }],
      figures: [fig('stem-0')],
      options: [
        { label: 'A', content: { inlines: [optImg] } },
        { label: 'B', content: { inlines: [{ type: 'text', text: '文字' }] } }
      ]
    })
    const sub = createQuestion({
      options: [{ label: 'A', content: { inlines: [{ type: 'image', assetId: 'sub-opt-old', widthEmu: 800, heightEmu: 400 }] } }]
    })
    bundle.project.blocks = [
      { id: 'q1', type: 'question', question: q },
      { ...createComposite({ title: '材料', background: [], figures: [], items: [{ id: 'sq1', type: 'question', question: sub }], answer: [], analysis: [] }), id: 'comp' }
    ]

    const list = listFigures(bundle.project.blocks)
    expect(list.map((e) => `${e.ref.blockId}/${e.list}/${e.figure.assetId}`)).toEqual([
      'q1/figures/stem-0',
      'q1/option/opt-old',
      'sq1/option/sub-opt-old'
    ])
    const optRef = optionFigureRef({ blockId: 'q1', option: 0, inline: 0 })
    expect(figureRefKey(optRef)).toBe('q1|option:0|0')

    let s = initEditorState(bundle)
    const asset = { id: 'opt-svg', mime: 'image/svg+xml', data: new Uint8Array([60]) }
    const subRef = optionFigureRef({ blockId: 'sq1', option: 0, inline: 0 })
    s = reduceAt(
      s,
      {
        type: 'replace-figure-assets',
        assets: [asset],
        changes: [
          { ref: optRef, assetId: 'opt-svg', aspect: 4 },
          { ref: subRef, assetId: 'opt-svg', aspect: 2 }
        ]
      },
      1000
    )
    const afterList = listFigures(s.bundle.project.blocks)
    expect(afterList[1]!.figure).toMatchObject({ assetId: 'opt-svg', widthEmu: 1000, heightEmu: 250 })
    expect(afterList[2]!.figure).toMatchObject({ assetId: 'opt-svg', widthEmu: 800, heightEmu: 400 })
    expect(s.bundle.assets['opt-svg']).toBe(asset)

    s = reduceAt(s, { type: 'undo' }, 5000)
    expect(listFigures(s.bundle.project.blocks).map((e) => e.figure.assetId)).toEqual(['stem-0', 'opt-old', 'sub-opt-old'])
  })
})
