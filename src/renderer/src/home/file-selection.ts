/**
 * 首页文档列表多选纯函数：Ctrl/Cmd 切换、Shift 区间连选、列表变更后剪裁同步。
 */

export function togglePathSelection(selected: string[], orderedPaths: string[], target: string): string[] {
  const orderIndex = new Map(orderedPaths.map((p, i) => [p, i]))
  if (!orderIndex.has(target)) return selected
  const next = new Set(selected)
  if (next.has(target)) next.delete(target)
  else next.add(target)
  return orderedPaths.filter((p) => next.has(p))
}

export function selectPathRange(orderedPaths: string[], anchor: string | null, target: string): string[] {
  const toIdx = orderedPaths.indexOf(target)
  if (toIdx === -1) return []
  if (anchor === null) return [target]
  const fromIdx = orderedPaths.indexOf(anchor)
  if (fromIdx === -1) return [target]
  const start = Math.min(fromIdx, toIdx)
  const end = Math.max(fromIdx, toIdx)
  return orderedPaths.slice(start, end + 1)
}

export function prunePathSelection(selected: string[], orderedPaths: string[]): string[] {
  if (selected.length === 0) return []
  const allowed = new Set(orderedPaths)
  return orderedPaths.filter((p) => allowed.has(p) && selected.includes(p))
}
