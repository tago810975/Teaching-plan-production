/**
 * 图片导入窗口中“截图列表”的排序与删除辅助函数。
 */

/** 把 key 为 draggedKey 的项移动到 insertIndex（按移动前的列表位置计数，0..items.length） */
export function reorderItems<T extends { key: string }>(
  items: readonly T[],
  draggedKey: string,
  insertIndex: number
): T[] {
  const from = items.findIndex((item) => item.key === draggedKey)
  if (from === -1) return [...items]
  const clamped = Math.max(0, Math.min(insertIndex, items.length))
  // 放在自身前方紧邻空隙或自身后方紧邻空隙，顺序不变
  if (clamped === from || clamped === from + 1) return [...items]
  const next = [...items]
  const [moved] = next.splice(from, 1)
  if (moved === undefined) return [...items]
  const dest = clamped > from ? clamped - 1 : clamped
  next.splice(dest, 0, moved)
  return next
}

/** 删除 removedKey 之后，计算应选中的下一张截图 key */
export function nextCurrentAfterRemove<T extends { key: string }>(
  items: readonly T[],
  currentKey: string | null,
  removedKey: string
): string | null {
  if (currentKey !== removedKey) return currentKey
  const idx = items.findIndex((item) => item.key === removedKey)
  if (idx === -1) return currentKey
  const remaining = items.filter((item) => item.key !== removedKey)
  if (remaining.length === 0) return null
  return remaining[Math.min(idx, remaining.length - 1)]!.key
}
