export function getAt(obj: unknown, path: ReadonlyArray<string | number>): unknown {
  let cur = obj
  for (const k of path) {
    if (cur === null || typeof cur !== 'object') return undefined
    cur = (cur as Record<string | number, unknown>)[k]
  }
  return cur
}

/** 按路径不可变地替换值。路径末尾为数组下标时，null 表示删除该项。 */
export function replaceAt(obj: unknown, path: ReadonlyArray<string | number>, value: unknown): unknown {
  const [head, ...rest] = path
  if (head === undefined) return value
  if (Array.isArray(obj)) {
    const i = head as number
    if (rest.length === 0 && value === null) return obj.filter((_, j) => j !== i)
    return obj.map((item, j) => (j === i ? replaceAt(item, rest, value) : item))
  }
  const record = obj as Record<string, unknown>
  return { ...record, [head]: replaceAt(record[head as string], rest, value) }
}
