import { mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { readJsonFile, readJsonOrDefault } from '../file-io'
import { writeAtomic } from './atomic-file'

/** 每个文件一个队列。读取也等待先前排队的写入，不缓存磁盘内容。 */
export function createJsonStore<T>(path: () => string, defaults: () => T) {
  let tail = Promise.resolve()

  async function read(): Promise<T> {
    await tail
    return readJsonOrDefault(path(), defaults())
  }

  // 整个读改写过程串行执行。转换函数只根据最新值计算结果，返回原对象表示无需落盘。
  function update(change: (current: Readonly<T>) => T): Promise<T> {
    const file = path()
    const task = tail.then(async () => {
      let current: T
      try {
        current = await readJsonFile<T>(file)
      } catch (err) {
        // 缺失或损坏时沿用原来的默认值。暂时读不到文件时不能覆盖原数据。
        if (!(err instanceof SyntaxError) && (err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
        current = defaults()
      }
      const next = change(current)
      if (next !== current) {
        await mkdir(dirname(file), { recursive: true })
        await writeAtomic(file, JSON.stringify(next, null, 2))
      }
      return next
    })
    // 将错误交给发起写入的调用者，后续任务仍能执行。
    tail = task.then(() => undefined, () => undefined)
    return task
  }

  return { read, update }
}
