import { Worker } from 'node:worker_threads'
import { DocxReadError, openDocx, readDocxParts, type ReadResult } from '@core/import/docx-reader'

let workerPath: string | undefined
export function setWordWorkerPath(path: string): void {
  workerPath = path
}

// 按解压后的正文长度判断，避免图片很多、文字很少的文档承担线程启动成本。
const LARGE_DOCUMENT = 256 * 1024

export async function readWord(bytes: Uint8Array): Promise<ReadResult> {
  const { zip, docXml } = await openDocx(bytes)
  if (workerPath && docXml.length >= LARGE_DOCUMENT) {
    try {
      return await readInWorker(workerPath, bytes, docXml)
    } catch (err) {
      if (err instanceof DocxReadError) throw err
      // 线程启动失败时仍能导入。保留原始字节，损坏文档沿用原有报错类型和文案。
    }
  }
  return readDocxParts(zip, docXml)
}

// 同一批大文档串行使用一个线程。空闲时释放解析器和堆，不影响应用退出。
let worker: Worker | undefined
let workerFile: string | undefined
let idle: NodeJS.Timeout | undefined
let queue = Promise.resolve()
let generation = 0
let pending: { resolve: (read: ReadResult) => void; reject: (err: Error) => void } | undefined

type WorkerMessage = ReadResult | { __docxReadError: string } | null

function startWorker(path: string): Worker {
  const current = new Worker(path)
  current.on('message', (read: WorkerMessage) => {
    if (worker !== current) return
    if (read === null) pending?.reject(new Error('后台解析未完成'))
    else if ('__docxReadError' in read) pending?.reject(new DocxReadError(read.__docxReadError))
    else pending?.resolve(read)
  })
  function failed(error: Error) {
    if (worker !== current) return
    pending?.reject(error)
    worker = undefined
    workerFile = undefined
  }
  current.on('error', failed)
  current.on('exit', code => failed(new Error('Word 读取线程已退出 ' + code)))
  return current
}

export function readInWorker(path: string, bytes: Uint8Array, docXml: string): Promise<ReadResult> {
  const runGen = generation
  const result = queue.then(() => {
    if (runGen !== generation) return Promise.reject(new Error('Word 读取线程已关闭'))
    return new Promise<ReadResult>((resolve, reject) => {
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
    if (runGen !== generation) {
      resetWorker()
      return
    }
    idle = setTimeout(closeWordWorker, 15_000)
    idle.unref()
    worker?.unref()
  }, () => {
    pending = undefined
    if (worker !== undefined) resetWorker()
  })
  return result
}

function resetWorker(): void {
  clearTimeout(idle)
  pending?.reject(new Error('Word 读取线程已关闭'))
  pending = undefined
  void worker?.terminate()
  worker = undefined
  workerFile = undefined
}

export function closeWordWorker(): void {
  generation++
  resetWorker()
}
