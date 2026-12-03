/**
 * AI 补写解析后台会话状态：
 * 允许老师把补写解析任务交给 Antigravity / WorkBuddy 后收起到后台继续编辑其他题目；
 * 收齐解析后自动在右下角弹出提醒卡片并点亮标签栏胶囊，查看确认后一步撤销式应用到教学案。
 */
import type { RichText } from '@core/model/types'
import type { AnalysisResultEvent } from '@shared/ipc'

export interface AnalysisAssistResultItem {
  analysis: RichText
  answer?: RichText
  rawAnalysis: string
  rawAnswer?: string
}

export interface AnalysisAssistSession {
  open: boolean
  minimized: boolean
  tabId: string
  targetTitle: string
  taskId: string | null
  stage: 'idle' | 'generating' | 'done'
  total: number
  received: number
  results: Record<string, AnalysisAssistResultItem>
  unseenArrival: boolean
  reopenHint: string | null
}

export function createAnalysisAssistSession(req: { tabId: string; targetTitle: string }): AnalysisAssistSession {
  return {
    open: true,
    minimized: false,
    tabId: req.tabId,
    targetTitle: req.targetTitle,
    taskId: null,
    stage: 'idle',
    total: 0,
    received: 0,
    results: {},
    unseenArrival: false,
    reopenHint: null
  }
}

export function openAnalysisAssistSession(
  current: AnalysisAssistSession | null,
  req: { tabId: string; targetTitle: string }
): AnalysisAssistSession {
  if (current === null) return createAnalysisAssistSession(req)
  if (current.stage === 'generating' || current.received > 0) {
    const differentTab = current.tabId !== req.tabId
    return {
      ...current,
      open: true,
      minimized: false,
      unseenArrival: false,
      reopenHint: differentTab
        ? `当前已有进行中的 AI 补写解析任务（目标：《${current.targetTitle || '未命名教学案'}》），请先应用或关闭后再对新教学案发起。`
        : null
    }
  }
  return createAnalysisAssistSession(req)
}

export function minimizeAnalysisAssistSession(session: AnalysisAssistSession): AnalysisAssistSession {
  if (session.minimized && session.reopenHint === null) return session
  return { ...session, minimized: true, reopenHint: null }
}

export function restoreAnalysisAssistSession(session: AnalysisAssistSession): AnalysisAssistSession {
  return { ...session, open: true, minimized: false, unseenArrival: false, reopenHint: null }
}

export function dismissAnalysisAssistArrival(session: AnalysisAssistSession): AnalysisAssistSession {
  if (!session.unseenArrival) return session
  return { ...session, unseenArrival: false }
}

export function startAnalysisAssistTask(
  session: AnalysisAssistSession,
  req: { taskId: string; total: number }
): AnalysisAssistSession {
  return {
    ...session,
    taskId: req.taskId,
    stage: 'generating',
    total: req.total,
    received: 0,
    results: {},
    unseenArrival: false
  }
}

export function recordAnalysisAssistResult(
  session: AnalysisAssistSession,
  ev: AnalysisResultEvent
): AnalysisAssistSession {
  if (session.taskId !== ev.taskId) return session
  const results: Record<string, AnalysisAssistResultItem> = {
    ...session.results,
    [ev.id]: {
      analysis: ev.analysis,
      ...(ev.answer !== undefined ? { answer: ev.answer } : {}),
      rawAnalysis: ev.rawAnalysis,
      ...(ev.rawAnswer !== undefined ? { rawAnswer: ev.rawAnswer } : {})
    }
  }
  const received = Object.keys(results).length
  const finished = session.total > 0 && received >= session.total
  return {
    ...session,
    results,
    received,
    stage: finished ? 'done' : session.stage,
    unseenArrival: finished && session.minimized ? true : session.unseenArrival
  }
}

export function cancelAnalysisAssistTask(session: AnalysisAssistSession): AnalysisAssistSession {
  return {
    ...session,
    taskId: null,
    stage: 'idle',
    unseenArrival: false
  }
}

export function describeAnalysisAssistPill(
  session: AnalysisAssistSession
): { label: string; tone: 'waiting' | 'ready' | 'idle' } | null {
  if (!session.open || !session.minimized) return null
  if (session.stage === 'generating') {
    return { tone: 'waiting', label: `AI 补写解析 ${session.received}/${session.total}` }
  }
  if (session.stage === 'done') {
    return { tone: 'ready', label: `解析已就绪（${session.received} 题）` }
  }
  return { tone: 'idle', label: 'AI 补写解析（已收起）' }
}
