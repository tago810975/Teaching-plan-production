/**
 * 组卷网搜题后台会话状态：
 * 允许老师在发起「交给 AI 组卷网搜题」后点击「收起到后台」，继续编辑教学案、切换标签页，
 * 等待期间在顶部标签栏展示进度胶囊；全部完成后弹出右下角提醒卡片，方便一键回到弹窗导出/回填。
 */
import type { SearchMatchStatus, SearchResultEvent } from '@shared/ipc'

export interface ZujuanSearchResultItem {
  status: SearchMatchStatus
  note?: string
  sourceTitle?: string
}

export interface ZujuanSearchSession {
  open: boolean
  minimized: boolean
  tabId: string
  targetTitle: string
  taskId: string | null
  stage: 'idle' | 'searching' | 'done'
  total: number
  reported: number
  foundCount: number
  results: Record<string, ZujuanSearchResultItem>
  unseenArrival: boolean
  reopenHint: string | null
}

export function createZujuanSearchSession(req: { tabId: string; targetTitle: string }): ZujuanSearchSession {
  return {
    open: true,
    minimized: false,
    tabId: req.tabId,
    targetTitle: req.targetTitle,
    taskId: null,
    stage: 'idle',
    total: 0,
    reported: 0,
    foundCount: 0,
    results: {},
    unseenArrival: false,
    reopenHint: null
  }
}

export function openZujuanSearchSession(
  current: ZujuanSearchSession | null,
  req: { tabId: string; targetTitle: string }
): ZujuanSearchSession {
  if (current === null) return createZujuanSearchSession(req)
  if (current.stage === 'searching' || current.reported > 0) {
    const differentTab = current.tabId !== req.tabId
    return {
      ...current,
      open: true,
      minimized: false,
      unseenArrival: false,
      reopenHint: differentTab
        ? `当前已有进行中的组卷网搜题任务（目标：《${current.targetTitle || '未命名教学案'}》），请先完成或关闭后再对新教学案发起。`
        : null
    }
  }
  return createZujuanSearchSession(req)
}

export function minimizeZujuanSearchSession(session: ZujuanSearchSession): ZujuanSearchSession {
  if (session.minimized && session.reopenHint === null) return session
  return { ...session, minimized: true, reopenHint: null }
}

export function restoreZujuanSearchSession(session: ZujuanSearchSession): ZujuanSearchSession {
  return { ...session, open: true, minimized: false, unseenArrival: false, reopenHint: null }
}

export function dismissZujuanSearchArrival(session: ZujuanSearchSession): ZujuanSearchSession {
  if (!session.unseenArrival) return session
  return { ...session, unseenArrival: false }
}

export function startZujuanSearchTask(
  session: ZujuanSearchSession,
  req: { taskId: string; total: number }
): ZujuanSearchSession {
  return {
    ...session,
    taskId: req.taskId,
    stage: 'searching',
    total: req.total,
    reported: 0,
    foundCount: 0,
    results: {},
    unseenArrival: false
  }
}

export function recordZujuanSearchResult(
  session: ZujuanSearchSession,
  ev: SearchResultEvent
): ZujuanSearchSession {
  if (session.taskId !== ev.taskId) return session
  const results: Record<string, ZujuanSearchResultItem> = {
    ...session.results,
    [ev.id]: {
      status: ev.status,
      ...(ev.note !== undefined ? { note: ev.note } : {}),
      ...(ev.sourceTitle !== undefined ? { sourceTitle: ev.sourceTitle } : {})
    }
  }
  const entries = Object.values(results)
  const reported = entries.length
  const foundCount = entries.filter((x) => x.status !== 'not-found').length
  const finished = session.total > 0 && reported >= session.total
  return {
    ...session,
    results,
    reported,
    foundCount,
    stage: finished ? 'done' : session.stage,
    unseenArrival: finished && session.minimized ? true : session.unseenArrival
  }
}

export function cancelZujuanSearchTask(session: ZujuanSearchSession): ZujuanSearchSession {
  return {
    ...session,
    taskId: null,
    stage: 'idle',
    unseenArrival: false
  }
}

export function describeZujuanSearchPill(
  session: ZujuanSearchSession
): { label: string; tone: 'waiting' | 'ready' | 'idle' } | null {
  if (!session.open || !session.minimized) return null
  if (session.stage === 'searching') {
    return { tone: 'waiting', label: `组卷网搜题 ${session.reported}/${session.total}` }
  }
  if (session.stage === 'done') {
    return { tone: 'ready', label: `搜题完成（命中 ${session.foundCount}/${session.total}）` }
  }
  return { tone: 'idle', label: '组卷网搜题（已收起）' }
}
