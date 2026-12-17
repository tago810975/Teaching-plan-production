import { describe, expect, it } from 'vitest'
import { createComposite, createKnowledge, createQuestion, para } from '@core/model/factory'
import type { Block } from '@core/model/types'
import {
  computeOutlineFoldState,
  findAncestorFoldIds,
  outlineHeadingLevel,
  toggleFoldId
} from '../../src/renderer/src/panels/outline-folding'

function sampleBlocks(): Block[] {
  return [
    { id: 't1', type: 'title', text: '第一章 电磁感应' },
    { id: 's1', type: 'section', text: '知识梳理' },
    { id: 'k1', type: 'knowledge', title: '一、磁通量', content: [para('Φ = BS')], figures: [], layout: { studentSpaceLines: 0, teacherSpaceLines: 0, keepTogether: 'auto', pageBreakBefore: false } },
    { id: 's2', type: 'section', text: '例题精讲' },
    { id: 'tp1', type: 'topic', text: '感生电动势' },
    { id: 'q1', type: 'question', question: createQuestion({ kind: 'solve', stem: [para('题目1')] }) },
    {
      ...createComposite({
        title: '材料题',
        items: [
          { id: 'sub1', type: 'question', question: createQuestion({ kind: 'solve', stem: [para('小题1')] }) },
          { id: 'sub2', type: 'question', question: createQuestion({ kind: 'solve', stem: [para('小题2')] }) }
        ]
      }),
      id: 'c1'
    },
    { id: 'tp2', type: 'topic', text: '空分组' },
    { id: 'w1', type: 'worksheet', title: '作业单', fields: ['姓名'] },
    { id: 'q2', type: 'question', question: createQuestion({ kind: 'solve', stem: [para('作业题')] }) },
    { id: 't2', type: 'title', text: '第二章 交变电流' },
    { id: 'p2', type: 'paragraph', content: [para('导语')] }
  ]
}

describe('大纲标题收起 / 展开折叠逻辑', () => {
  it('缩进跟随实际的折叠层级，缺少栏目时不额外缩进，空分组与相邻分组对齐', () => {
    const blocks = sampleBlocks()
    for (const list of [blocks, blocks.filter((b) => b.type !== 'section')]) {
      const { headingDepth } = computeOutlineFoldState(list, new Set(['tp1']))
      for (const block of list) {
        expect(headingDepth.get(block.id)).toBe(findAncestorFoldIds(list, block.id).length)
      }
    }
  })

  it('各级标题层级判定准确', () => {
    const blocks = sampleBlocks()
    expect(outlineHeadingLevel(blocks[0]!)).toBe(1) // title
    expect(outlineHeadingLevel(blocks[1]!)).toBe(2) // section
    expect(outlineHeadingLevel(blocks[4]!)).toBe(3) // topic
    expect(outlineHeadingLevel(blocks[8]!)).toBe(1) // worksheet
    expect(outlineHeadingLevel(blocks[5]!)).toBeNull() // question
  })

  it('按标题层级计算可折叠项、子项数量与隐藏集合', () => {
    const blocks = sampleBlocks()

    // 收起题型分组 tp1：仅隐藏 q1 与 c1（及其小题），不隐藏同级的 tp2 及后续
    const fTopic = computeOutlineFoldState(blocks, new Set(['tp1']))
    expect([...fTopic.hiddenTopIds]).toEqual(['q1', 'c1'])
    expect(fTopic.hiddenCompositeItems.has('c1')).toBe(true)
    expect(fTopic.canFold.has('tp2')).toBe(false) // 空分组无子项不可折叠
    expect(fTopic.childCounts.get('tp1')).toBe(2)

    // 收起栏目标题 s2：隐藏 tp1、q1、c1、tp2，在 1 级标题 w1 处停止
    const fSec = computeOutlineFoldState(blocks, new Set(['s2']))
    expect([...fSec.hiddenTopIds]).toEqual(['tp1', 'q1', 'c1', 'tp2'])
    expect(fSec.hiddenTopIds.has('w1')).toBe(false)
    expect(fSec.hiddenTopIds.has('q2')).toBe(false)
    expect(fSec.childCounts.get('s2')).toBe(4)

    // 收起大标题 t1：隐藏直到下一个 1 级标题 w1 之前的全部子栏目与内容
    const fTitle = computeOutlineFoldState(blocks, new Set(['t1']))
    expect([...fTitle.hiddenTopIds]).toEqual(['s1', 'k1', 's2', 'tp1', 'q1', 'c1', 'tp2'])
    expect(fTitle.hiddenTopIds.has('w1')).toBe(false)
    expect(fTitle.childCounts.get('t1')).toBe(7)

    // 收起作业单 w1：隐藏直到下一大标题 t2
    const fWs = computeOutlineFoldState(blocks, new Set(['w1']))
    expect([...fWs.hiddenTopIds]).toEqual(['q2'])
    expect(fWs.hiddenTopIds.has('t2')).toBe(false)

    // 收起综合题 c1：仅隐藏其下的小题，不影响后续顶层块
    const fComp = computeOutlineFoldState(blocks, new Set(['c1']))
    expect(fComp.hiddenTopIds.size).toBe(0)
    expect([...fComp.hiddenCompositeItems]).toEqual(['c1'])
    expect(fComp.childCounts.get('c1')).toBe(2)
  })

  it('findAncestorFoldIds 能找到嵌套多级标题与综合题外层 ID，用于点击定位时自动展开', () => {
    const blocks = sampleBlocks()
    expect(findAncestorFoldIds(blocks, 'q1')).toEqual(['t1', 's2', 'tp1'])
    expect(findAncestorFoldIds(blocks, 'sub2')).toEqual(['t1', 's2', 'tp1', 'c1'])
    expect(findAncestorFoldIds(blocks, 'q2')).toEqual(['w1'])
    expect(findAncestorFoldIds(blocks, 't1')).toEqual([])
  })

  it('toggleFoldId 不可变切换折叠集合', () => {
    const a = new Set(['s1'])
    const b = toggleFoldId(a, 's2')
    expect(a.has('s2')).toBe(false)
    expect(b.has('s1') && b.has('s2')).toBe(true)
    const c = toggleFoldId(b, 's1')
    expect([...c]).toEqual(['s2'])
  })

  it('空知识块不会错误崩溃，无子项的标题 canFold 为 false', () => {
    const b: Block[] = [
      { id: 'only-t', type: 'title', text: '仅标题' },
      createKnowledge({ title: '孤立知识点', content: [] })
    ]
    const f = computeOutlineFoldState(b, new Set())
    expect(f.canFold.has('only-t')).toBe(true)
  })

  it('带附属小问的题目与综合题小题可折叠，findAncestorFoldIds 可自动展开到附属小问', () => {
    const b: Block[] = [
      { id: 't1', type: 'title', text: '电磁感应' },
      {
        id: 'q1',
        type: 'question',
        question: createQuestion({
          kind: 'solve',
          stem: [para('大题干')],
          subQuestions: [
            { id: 'sq1', content: [para('第一问')] },
            { id: 'sq2', content: [para('第二问')] }
          ]
        })
      },
      {
        ...createComposite({
          title: '材料题',
          items: [
            {
              id: 'cq1',
              type: 'question',
              question: createQuestion({
                kind: 'solve',
                stem: [para('综合小题')],
                subQuestions: [{ id: 'csq1', content: [para('子小问')] }]
              })
            }
          ]
        }),
        id: 'c1'
      }
    ]

    const open = computeOutlineFoldState(b, new Set())
    expect(open.canFold.has('q1')).toBe(true)
    expect(open.canFold.has('cq1')).toBe(true)
    expect(open.childCounts.get('q1')).toBe(2)
    expect(open.childCounts.get('cq1')).toBe(1)
    expect(open.hiddenSubQuestions.size).toBe(0)

    const collapsedQ = computeOutlineFoldState(b, new Set(['q1']))
    expect(collapsedQ.hiddenSubQuestions.has('sq1')).toBe(false) // hiddenSubQuestions 存所属大题 ID
    expect(collapsedQ.hiddenSubQuestions.has('q1')).toBe(true)
    expect(collapsedQ.hiddenSubQuestions.has('cq1')).toBe(false)

    const collapsedComp = computeOutlineFoldState(b, new Set(['c1']))
    expect(collapsedComp.hiddenSubQuestions.has('cq1')).toBe(true)

    expect(findAncestorFoldIds(b, 'sq2')).toEqual(['t1', 'q1'])
    expect(findAncestorFoldIds(b, 'csq1')).toEqual(['t1', 'c1', 'cq1'])
  })
})
