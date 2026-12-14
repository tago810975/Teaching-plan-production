/** 教学案库、文件夹和分组共用读取名额，避免多份含图工程同时驻留内存。 */
const MAX_READS = 4
let available = MAX_READS
const waiting: Array<() => void> = []

async function readEntry<T>(read: () => Promise<T>): Promise<T> {
  if (available > 0) available--
  else await new Promise<void>(resolve => waiting.push(resolve))

  try {
    return await read()
  } finally {
    // 有等待者时直接移交名额，防止新请求抢占。
    const next = waiting.shift()
    if (next) next()
    else available++
  }
}

/** 每份列表最多启动 MAX_READS 个任务。按输入下标写回，分组顺序不受读取速度影响。 */
export async function mapFileList<T, R>(items: readonly T[], read: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  async function worker(): Promise<void> {
    while (next < items.length) {
      const index = next++
      results[index] = await readEntry(() => read(items[index]!))
    }
  }
  await Promise.all(Array.from({ length: Math.min(MAX_READS, items.length) }, worker))
  return results
}
