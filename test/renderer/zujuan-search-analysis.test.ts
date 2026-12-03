import { describe, expect, it } from 'vitest'
import { createComposite, createEmptyBundle, createQuestion, para } from '@core/model/factory'
import type { Asset } from '@core/model/types'
import {
  cancelAnalysisAssistTask,
  createAnalysisAssistSession,
  describeAnalysisAssistPill,
  dismissAnalysisAssistArrival,
  minimizeAnalysisAssistSession,
  recordAnalysisAssistResult,
  restoreAnalysisAssistSession,
  startAnalysisAssistTask
} from '../../src/renderer/src/state/analysisAssistSession'
import { initEditorState, reduceAt } from '../../src/renderer/src/state/store'
import {
  cancelZujuanSearchTask,
  createZujuanSearchSession,
  describeZujuanSearchPill,
  dismissZujuanSearchArrival,
  minimizeZujuanSearchSession,
  recordZujuanSearchResult,
  restoreZujuanSearchSession,
  startZujuanSearchTask
} from '../../src/renderer/src/state/zujuanSearchSession'

describe('组卷网搜题与 AI 补写解析：仓库与后台会话', () => {
  it('store.ts patch-questions 支持顶层题与综合题小题及资源的一步撤销', () => {
    const q1 = createQuestion({ kind: 'single-choice', stem: [para('题目1')] })
    const sub = createQuestion({ kind: 'solve', stem: [para('小题1')] })
    const comp = createComposite({ title: '综合', items: [{ id: 'sub-1', type: 'question', question: sub }] })
    const bundle = createEmptyBundle()
    bundle.project.blocks = [{ id: 'q-1', type: 'question', question: q1 }, comp]
    const loaded = reduceAt(initEditorState(bundle), { type: 'load', bundle, filePath: null }, 1)

    const fig: Asset = { id: 'a1', mime: 'image/png', data: new Uint8Array([9, 8, 7]) }
    const patched = reduceAt(
      loaded,
      {
        type: 'patch-questions',
        patches: [
          { blockId: 'q-1', analysis: [para('【解析】新解析1')], origin: '2025真题' },
          { blockId: 'sub-1', analysis: [para('【解析】小题解析')], answer: [para('42')] }
        ],
        assets: { [fig.id]: fig }
      },
      2
    )
    expect((patched.bundle.project.blocks[0] as { type: 'question'; question: typeof q1 }).question.origin).toBe('2025真题')
    expect((patched.bundle.project.blocks[1] as typeof comp).items[0]!.question.analysis[0]!.inlines).toHaveLength(1)
    expect(patched.bundle.assets['a1']).toBeDefined()

    const undone = reduceAt(patched, { type: 'undo' }, 3)
    expect((undone.bundle.project.blocks[0] as { type: 'question'; question: typeof q1 }).question.analysis).toEqual([])
    expect((undone.bundle.project.blocks[1] as typeof comp).items[0]!.question.analysis).toEqual([])
    expect(undone.bundle.assets['a1']).toBeUndefined()
  })

  it('后台会话状态机：组卷网搜题与 AI 补写解析支持收起、进度胶囊与完成提醒', () => {
    let s = createZujuanSearchSession({ tabId: 'tab-1', targetTitle: '动态圆' })
    s = startZujuanSearchTask(s, { taskId: 'st-1', total: 2 })
    s = minimizeZujuanSearchSession(s)
    expect(describeZujuanSearchPill(s)).toEqual({ tone: 'waiting', label: '组卷网搜题 0/2' })

    s = recordZujuanSearchResult(s, { taskId: 'st-1', id: 'q1', status: 'exact' })
    expect(describeZujuanSearchPill(s)).toEqual({ tone: 'waiting', label: '组卷网搜题 1/2' })

    s = recordZujuanSearchResult(s, { taskId: 'st-1', id: 'q2', status: 'not-found' })
    expect(s.stage).toBe('done')
    expect(s.unseenArrival).toBe(true)
    expect(describeZujuanSearchPill(s)).toEqual({ tone: 'ready', label: '搜题完成（命中 1/2）' })

    s = dismissZujuanSearchArrival(s)
    expect(s.unseenArrival).toBe(false)
    s = restoreZujuanSearchSession(s)
    expect(s.minimized).toBe(false)
    s = cancelZujuanSearchTask(s)
    expect(s.stage).toBe('idle')

    let a = createAnalysisAssistSession({ tabId: 'tab-1', targetTitle: '动态圆' })
    a = startAnalysisAssistTask(a, { taskId: 'at-1', total: 1 })
    a = minimizeAnalysisAssistSession(a)
    expect(describeAnalysisAssistPill(a)).toEqual({ tone: 'waiting', label: 'AI 补写解析 0/1' })

    a = recordAnalysisAssistResult(a, {
      taskId: 'at-1',
      id: 'q1',
      analysis: [para('【解析】完成')],
      rawAnalysis: '【解析】完成'
    })
    expect(a.stage).toBe('done')
    expect(a.unseenArrival).toBe(true)
    expect(describeAnalysisAssistPill(a)).toEqual({ tone: 'ready', label: '解析已就绪（1 题）' })
    a = dismissAnalysisAssistArrival(restoreAnalysisAssistSession(a))
    a = cancelAnalysisAssistTask(a)
    expect(a.stage).toBe('idle')
  })
})
