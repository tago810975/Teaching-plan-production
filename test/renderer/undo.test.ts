import { describe, expect, it } from 'vitest'
import { createEmptyBundle, createQuestion, newId, para } from '@core/model/factory'
import type { Block, QuestionBlock } from '@core/model/types'
import { setParagraphLayout } from '@core/model/paragraph-format'
import { HISTORY_LIMIT, initEditorState, MERGE_MS, reduceAt, type EditorAction, type EditorState } from '../../src/renderer/src/state/store'

function start(): EditorState {
  const bundle = createEmptyBundle()
  const q: QuestionBlock = { id: 'q1', type: 'question', question: createQuestion({ stem: [para('原题干')] }) }
  bundle.project.blocks = [q, { id: 's1', type: 'section', text: '课堂练习' }]
  return reduceAt(initEditorState(bundle), { type: 'load', bundle, filePath: '/a.tplan' }, 0)
}

/** 依次执行动作；t 为每个动作的时间 */
function run(state: EditorState, steps: Array<[EditorAction, number]>): EditorState {
  return steps.reduce((s, [a, t]) => reduceAt(s, a, t), state)
}

const typeStem = (text: string): EditorAction => ({
  type: 'update-block',
  blockId: 'q1',
  update: (b: Block) => (b.type === 'question' ? { ...b, question: { ...b.question, stem: [para(text)] } } : b)
})
const stemOf = (s: EditorState): string => {
  const b = s.bundle.project.blocks.find((x) => x.id === 'q1')
  return b?.type === 'question' ? (b.question.stem[0]!.inlines[0] as { text: string }).text : ''
}

describe('撤销 / 重做', () => {
  it('撤销、重做一步修改；打开后没有可撤销的内容', () => {
    let s = start()
    expect(s.history.past).toHaveLength(0)
    s = run(s, [[{ type: 'set-title', title: '新名称' }, 1000]])
    expect(s.bundle.project.meta.title).toBe('新名称')
    s = reduceAt(s, { type: 'undo' }, 2000)
    expect(s.bundle.project.meta.title).not.toBe('新名称')
    expect(s.history.future).toHaveLength(1)
    s = reduceAt(s, { type: 'redo' }, 3000)
    expect(s.bundle.project.meta.title).toBe('新名称')
  })

  it('在同一处连续输入合并为一步；停顿超过 1 秒后另算一步', () => {
    let s = start()
    s = run(s, [
      [typeStem('原题干甲'), 1000],
      [typeStem('原题干甲乙'), 1300],
      [typeStem('原题干甲乙丙'), 1600],
      [typeStem('原题干甲乙丙丁'), 1600 + MERGE_MS + 1]
    ])
    expect(s.history.past).toHaveLength(2)
    s = reduceAt(s, { type: 'undo' }, 9000)
    expect(stemOf(s)).toBe('原题干甲乙丙')
    s = reduceAt(s, { type: 'undo' }, 9100)
    expect(stemOf(s)).toBe('原题干')
  })

  it('不同的操作各算一步，即使挨得很近', () => {
    let s = start()
    s = run(s, [
      [typeStem('改了'), 1000],
      [{ type: 'move-block', blockId: 's1', delta: -1 }, 1100],
      [{ type: 'delete-block', blockId: 'q1' }, 1200]
    ])
    expect(s.history.past).toHaveLength(3)
    s = run(s, [[{ type: 'undo' }, 2000]])
    expect(s.bundle.project.blocks.map((b) => b.id)).toEqual(['s1', 'q1'])
    s = run(s, [[{ type: 'undo' }, 2100]])
    expect(s.bundle.project.blocks.map((b) => b.id)).toEqual(['q1', 's1'])
  })

  it('只改界面（选中、切换版本）不记入历史', () => {
    let s = start()
    s = run(s, [
      [{ type: 'select', blockId: 'q1' }, 1000],
      [{ type: 'set-variant', variant: 'student' }, 1100],
      [{ type: 'refresh-inspector' }, 1200]
    ])
    expect(s.history.past).toHaveLength(0)
  })

  it('撤销后做新的修改，重做记录清空', () => {
    let s = start()
    s = run(s, [
      [{ type: 'set-title', title: 'A' }, 1000],
      [{ type: 'undo' }, 2000],
      [{ type: 'set-title', title: 'B' }, 3000]
    ])
    expect(s.history.future).toHaveLength(0)
    expect(reduceAt(s, { type: 'redo' }, 4000)).toBe(s)
  })

  it('撤销到保存时的状态，标记为已保存；再重做又是未保存', () => {
    let s = start()
    expect(s.dirty).toBe(false)
    s = run(s, [[{ type: 'set-title', title: 'A' }, 1000]])
    expect(s.dirty).toBe(true)
    s = run(s, [[{ type: 'undo' }, 2000]])
    expect(s.dirty).toBe(false)
    s = run(s, [[{ type: 'redo' }, 3000]])
    expect(s.dirty).toBe(true)
    // 保存后，再撤销是未保存
    s = run(s, [[{ type: 'saved', filePath: '/a.tplan' }, 4000]])
    expect(s.dirty).toBe(false)
    s = run(s, [[{ type: 'undo' }, 5000]])
    expect(s.dirty).toBe(true)
  })

  it('撤销时选中改动所在的内容，属性面板重新读取；仍是同一内容时光标放回原处', () => {
    let s = start()
    s = run(s, [
      [{ type: 'select', blockId: 'q1' }, 500],
      [typeStem('改了'), 1000],
      [{ type: 'select', blockId: 's1' }, 1500]
    ])
    const rev = s.revision
    let u = reduceAt(s, { type: 'undo', focus: { field: 'stem', caret: 2 } }, 2000)
    expect(u.selectedBlockId).toBe('q1')
    expect(u.revision).toBe(rev + 1)
    // 撤销前选中的是别的内容：不移动光标
    expect(u.focusRequest).toBe(s.focusRequest)
    s = run(s, [[{ type: 'select', blockId: 'q1' }, 1600]])
    u = reduceAt(s, { type: 'undo', focus: { field: 'stem', caret: 2 } }, 2000)
    expect(u.focusRequest).toMatchObject({ blockId: 'q1', field: 'stem', caret: 2, quiet: true })
  })

  it('打开别的教学案、关闭后历史清空；最多保留 HISTORY_LIMIT 步', () => {
    let s = start()
    for (let i = 0; i < HISTORY_LIMIT + 20; i++) s = reduceAt(s, { type: 'set-title', title: String(i) }, i * 10_000)
    expect(s.history.past).toHaveLength(HISTORY_LIMIT)
    s = reduceAt(s, { type: 'close' }, 1e9)
    expect(s.history.past).toHaveLength(0)
  })

  it('没有可撤销的内容时撤销不改变状态', () => {
    const s = start()
    expect(reduceAt(s, { type: 'undo' }, 1000)).toBe(s)
  })

  it('添加图片资源也能撤销', () => {
    let s = start()
    const asset = { id: newId(), mime: 'image/png', data: new Uint8Array([1]) }
    s = run(s, [[{ type: 'add-asset', asset }, 1000]])
    expect(Object.keys(s.bundle.assets)).toContain(asset.id)
    s = run(s, [[{ type: 'undo' }, 2000]])
    expect(Object.keys(s.bundle.assets)).not.toContain(asset.id)
  })
})

describe('在预览中选中文字改格式', () => {
  it('按范围改格式，跨段落合为一步撤销；属性面板重新读取', () => {
    let s = start()
    s = run(s, [[typeStem('原题干'), 500]])
    const b0 = s.bundle.project.blocks.find((b) => b.id === 'q1')
    if (b0?.type !== 'question') throw new Error()
    // 题干改成两段
    s = run(s, [[{ type: 'update-block', blockId: 'q1', update: (b) => (b.type === 'question' ? { ...b, question: { ...b.question, stem: [para('原题干'), para('第二段')] } } : b) }, 5000]])
    const rev = s.revision
    s = reduceAt(
      s,
      {
        type: 'format-range',
        op: { mark: 'bold' },
        ranges: [
          { blockId: 'q1', path: ['question', 'stem', 0], start: { inline: 0, offset: 1 }, end: { inline: 0, offset: 3 } },
          { blockId: 'q1', path: ['question', 'stem', 1], start: { inline: 0, offset: 0 }, end: { inline: 0, offset: 1 } }
        ]
      },
      9000
    )
    const b = s.bundle.project.blocks.find((x) => x.id === 'q1')
    expect(b?.type === 'question' && b.question.stem.map((p) => p.inlines)).toEqual([
      [{ type: 'text', text: '原' }, { type: 'text', text: '题干', marks: { bold: true } }],
      [{ type: 'text', text: '第', marks: { bold: true } }, { type: 'text', text: '二段' }]
    ])
    expect(s.revision).toBe(rev + 1)
    s = reduceAt(s, { type: 'undo' }, 9100)
    const u = s.bundle.project.blocks.find((x) => x.id === 'q1')
    expect(u?.type === 'question' && u.question.stem).toEqual([para('原题干'), para('第二段')])
  })

  it('范围内没有可改的内容时不产生修改', () => {
    const s = start()
    const r = reduceAt(s, { type: 'format-range', op: { mark: 'bold' }, ranges: [{ blockId: 'q1', path: ['question', 'stem', 0], start: { inline: 0, offset: 1 }, end: { inline: 0, offset: 1 } }] }, 1000)
    expect(r).toBe(s)
  })
})

describe('在预览中拖动表格边框', () => {
  it('行高更改可单步撤销、重做和恢复自动，不改变其他行', () => {
    const table = { type: 'table' as const, rows: ['甲', '乙'].map(text => ({ cells: [{ content: [para(text)] }] })) }
    let s = reduceAt(start(), { type: 'update-block', blockId: 'q1', update: b =>
      b.type === 'question' ? { ...b, question: { ...b.question, stem: [{ inlines: [table] }] } } : b }, 1000)
    const ref = { blockId: 'q1', path: ['question', 'stem', 0, 'inlines', 0] }
    const action = { type: 'set-table-row-height' as const, ref, row: 1, heightTwip: 800 }
    const heights = () => {
      const block = s.bundle.project.blocks.find(b => b.id === 'q1')
      const t = block?.type === 'question' ? block.question.stem[0]?.inlines[0] : undefined
      return t?.type === 'table' ? t.rows.map(r => r.minHeightTwip) : []
    }
    const rev = s.revision
    s = reduceAt(s, action, 2000)
    expect(s.revision).toBe(rev + 1)
    expect(heights()).toEqual([undefined, 800])
    expect(reduceAt(s, action, 2100)).toBe(s)
    expect(reduceAt(s, { ...action, row: 4 }, 2200)).toBe(s)
    s = reduceAt(s, { type: 'undo' }, 3000)
    expect(heights()).toEqual([undefined, undefined])
    s = reduceAt(s, { type: 'redo' }, 4000)
    expect(heights()).toEqual([undefined, 800])
    s = reduceAt(s, { ...action, heightTwip: undefined }, 5000)
    expect(heights()).toEqual([undefined, undefined])
  })

  it('设置列宽为一步，可撤销；属性面板重新读取', () => {
    let s = start()
    const table = { type: 'table' as const, rows: [{ cells: [{ content: [para('甲')] }, { content: [para('乙')] }] }] }
    s = reduceAt(s, { type: 'update-block', blockId: 'q1', update: (b) => (b.type === 'question' ? { ...b, question: { ...b.question, stem: [{ inlines: [table] }] } } : b) }, 1000)
    const rev = s.revision
    s = reduceAt(s, { type: 'set-table-widths', ref: { blockId: 'q1', path: ['question', 'stem', 0, 'inlines', 0] }, widths: [3000, 5000] }, 5000)
    const t = (st: EditorState): unknown => {
      const b = st.bundle.project.blocks.find((x) => x.id === 'q1')
      return b?.type === 'question' ? b.question.stem[0]!.inlines[0] : undefined
    }
    expect(t(s)).toMatchObject({ colWidthsTwip: [3000, 5000] })
    expect(s.revision).toBe(rev + 1)
    s = reduceAt(s, { type: 'undo' }, 6000)
    expect((t(s) as { colWidthsTwip?: number[] }).colWidthsTwip).toBeUndefined()
    // 路径不是表格时不改
    expect(reduceAt(s, { type: 'set-table-widths', ref: { blockId: 'q1', path: ['question', 'stem', 9] }, widths: [1] }, 7000)).toBe(s)
  })
})

describe('批量设置正文版式', () => {
  it('一次撤销恢复各自原有的换页和空行，重做后只改变首末段', () => {
    const bundle = createEmptyBundle()
    bundle.project.blocks = [
      { type: 'paragraph', id: 'a', content: [para('一'), para('二')] },
      { type: 'paragraph', id: 'b', content: [{ ...para('三'), format: { spaceAfterLines: 1 } }] }
    ]
    const initial = initEditorState(bundle)
    const after = reduceAt(initial, {
      type: 'update-blocks', blockIds: ['a', 'b'],
      update: b => b.type === 'paragraph' ? setParagraphLayout(b, { pageBreakBefore: true, spaceAfterLines: 3 }) : b
    }, 1000)
    expect(after.bundle.project.blocks.map(b => b.type === 'paragraph' && b.content.map(p => p.format))).toEqual([
      [{ pageBreakBefore: true }, { spaceAfterLines: 3 }],
      [{ pageBreakBefore: true, spaceAfterLines: 3 }]
    ])
    const undone = reduceAt(after, { type: 'undo' }, 2000)
    expect(undone.bundle).toEqual(bundle)
    expect(reduceAt(undone, { type: 'redo' }, 3000).bundle).toEqual(after.bundle)
  })
})

describe('段落对齐', () => {
  it('居中 / 右对齐写入段落格式，左对齐清除；可撤销；对齐不变时不产生修改', () => {
    let s = start()
    s = run(s, [[{ type: 'update-block', blockId: 'q1', update: (b) => (b.type === 'question' ? { ...b, question: { ...b.question, stem: [para('第一段'), { ...para('第二段'), format: { firstLineChars: 2 } }] } } : b) }, 500]])
    const stem = (st: EditorState) => {
      const b = st.bundle.project.blocks.find((x) => x.id === 'q1')
      return b?.type === 'question' ? b.question.stem.map((p) => p.format ?? null) : []
    }
    const at = (i: number) => ({ blockId: 'q1', path: ['question', 'stem', i] as const })
    s = reduceAt(s, { type: 'set-align', align: 'center', paragraphs: [at(0), at(1)] }, 5000)
    expect(stem(s)).toEqual([{ align: 'center' }, { firstLineChars: 2, align: 'center' }])
    s = reduceAt(s, { type: 'set-align', align: 'right', paragraphs: [at(1)] }, 6000)
    expect(stem(s)[1]).toEqual({ firstLineChars: 2, align: 'right' })
    s = reduceAt(s, { type: 'set-align', align: 'left', paragraphs: [at(0), at(1)] }, 7000)
    expect(stem(s)).toEqual([null, { firstLineChars: 2 }])
    expect(reduceAt(s, { type: 'set-align', align: 'left', paragraphs: [at(0)] }, 8000)).toBe(s)
    s = reduceAt(s, { type: 'undo' }, 9000)
    expect(stem(s)[1]).toEqual({ firstLineChars: 2, align: 'right' })
  })
})

describe('切换 / 保存格式预设（set-preset）', () => {
  it('可更新预设与模板 ID，并按 clearOverrides 清除行距与题目可选项覆写（支持撤销）', () => {
    let s = start()
    s = reduceAt(
      s,
      {
        type: 'update-layout',
        layout: { ...s.bundle.project.layout, lineSpacing: { body: 1.5 }, questionFields: { review: true } }
      },
      1000
    )
    expect(s.bundle.project.layout.lineSpacing).toEqual({ body: 1.5 })
    s = reduceAt(
      s,
      { type: 'set-preset', presetId: 'lesson-v1-custom', templateId: 'user-lesson-v1-custom', clearOverrides: true },
      3000
    )
    expect(s.bundle.project.presetId).toBe('lesson-v1-custom')
    expect(s.bundle.project.templateId).toBe('user-lesson-v1-custom')
    expect(s.bundle.project.layout.lineSpacing).toBeUndefined()
    expect(s.bundle.project.layout.questionFields).toBeUndefined()

    s = reduceAt(s, { type: 'undo' }, 5000)
    expect(s.bundle.project.presetId).toBe('lesson-v1')
    expect(s.bundle.project.layout.lineSpacing).toEqual({ body: 1.5 })
  })
})
