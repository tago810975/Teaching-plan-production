import { Worker } from 'node:worker_threads'
import { DocxReadError, openDocx, readDocxParts, type ReadResult } from '@core/import/docx-reader'

let workerPath: string | undefined
export function setWordWorkerPath(path: string): void {
  workerPath = path
}

// 显式关闭会取消这一批的磁盘读取、解压和线程任务。空闲回收只释放线程。
let lifetime = new AbortController()
export function wordReadSignal(): AbortSignal {
  return lifetime.signal
}

class WordWorkerFailure extends Error {}

// 按解压后的正文长度判断，避免图片很多、文字很少的文档承担线程启动成本。
const LARGE_DOCUMENT = 256 * 1024

export async function readWord(bytes: Uint8Array, signal = wordReadSignal()): Promise<ReadResult> {
  signal.throwIfAborted()
  const { zip, docXml } = await openDocx(bytes)
  signal.throwIfAborted()
  if (workerPath && docXml.length >= LARGE_DOCUMENT) {
    try {
      return await readInWorker(workerPath, bytes, docXml)
    } catch (err) {
      signal.throwIfAborted()
      // 只有线程无法运行或通信中断才在主进程重试。文档解析失败直接上报。
      if (!(err instanceof WordWorkerFailure)) throw err
    }
  }
  const result = await readDocxParts(zip, docXml)
  signal.throwIfAborted()
  return result
}

// 同一批大文档串行使用一个线程。空闲时释放解析器和堆，不影响应用退出。
let worker: Worker | undefined
let workerFile: string | undefined
let idle: NodeJS.Timeout | undefined
let queue = Promise.resolve()
export type WordWorkerReply = ReadResult | { __docxReadError: string; name?: string }
let pending: { resolve: (reply: WordWorkerReply) => void; reject: (err: Error) => void } | undefined

function startWorker(path: string): Worker {
  const current = new Worker(path)
  current.on('message', (reply: WordWorkerReply) => {
    if (worker === current) pending?.resolve(reply)
  })
  function failed(error: Error) {
    if (worker !== current) return
    pending?.reject(error)
    resetWorker()
  }
  current.on('error', failed)
  current.on('messageerror', failed)
  current.on('exit', code => failed(new Error('Word 读取线程已退出 ' + code)))
  return current
}

export async function readInWorker(path: string, bytes: Uint8Array, docXml: string): Promise<ReadResult> {
  const signal = wordReadSignal()
  const result = queue.then(() => {
    signal.throwIfAborted()
    return new Promise<WordWorkerReply>((resolve, reject) => {
      clearTimeout(idle)
      if (worker !== undefined && workerFile !== path) resetWorker()
      if (worker === undefined) {
        worker = startWorker(path)
        workerFile = path
      }
      worker.ref()
      pending = { resolve, reject }
      worker.postMessage({ bytes, docXml })
    })
  })
  queue = result.then(() => {
    pending = undefined
    if (signal.aborted) return
    idle = setTimeout(resetWorker, 15_000)
    idle.unref()
    worker?.unref()
  }, resetWorker)

  // 解析错误也是有效回复，不应作为线程故障重试或销毁可用的线程。
  const reply = await result.catch(cause => {
    signal.throwIfAborted()
    throw new WordWorkerFailure('Word 读取线程不可用', { cause })
  })
  signal.throwIfAborted()
  if ('__docxReadError' in reply) {
    if (!reply.name || reply.name === 'DocxReadError') throw new DocxReadError(reply.__docxReadError)
    throw Object.assign(new Error(reply.__docxReadError), { name: reply.name })
  }
  return reply
}

function resetWorker(): void {
  clearTimeout(idle)
  pending = undefined
  void worker?.terminate()
  worker = undefined
  workerFile = undefined
}

export function closeWordWorker(): void {
  const reason = new Error('Word 读取线程已关闭')
  lifetime.abort(reason)
  lifetime = new AbortController()
  pending?.reject(reason)
  resetWorker()
}
