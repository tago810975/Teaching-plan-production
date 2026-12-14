import { EventEmitter } from 'node:events'
import JSZip from 'jszip'
import { afterEach, expect, it, vi } from 'vitest'
import { DocxReadError, readDocx } from '@core/import/docx-reader'
import { closeWordWorker, readInWorker, readWord, setWordWorkerPath } from '../../src/main/word-reader'

const threads: SimulatedWorker[] = []
class SimulatedWorker extends EventEmitter {
  constructor() {
    super()
    threads.push(this)
  }
  postMessage = vi.fn()
  terminate = vi.fn()
  ref() {}
  unref() {}
}
vi.mock('node:worker_threads', () => ({ get Worker() { return SimulatedWorker } }))
afterEach(() => {
  closeWordWorker()
  threads.length = 0
  vi.useRealTimers()
})

it('连续读取复用线程且请求不交叉，空闲后回收', async () => {
  vi.useFakeTimers()
  const a = readInWorker('test', new Uint8Array(), 'a')
  const b = readInWorker('test', new Uint8Array(), 'b')
  await vi.advanceTimersByTimeAsync(0)
  const first = threads[0]!
  expect(first.postMessage).toHaveBeenCalledTimes(1)
  first.emit('message', { paragraphs: ['第一份'] })
  expect((await a).paragraphs).toEqual(['第一份'])
  await vi.advanceTimersByTimeAsync(0)
  expect(threads).toHaveLength(1)
  expect(first.postMessage).toHaveBeenCalledTimes(2)
  first.emit('message', { paragraphs: ['第二份'] })
  expect((await b).paragraphs).toEqual(['第二份'])
  await vi.advanceTimersByTimeAsync(15_000)
  expect(first.terminate).toHaveBeenCalledTimes(1)
})

it('小文档不启动线程，大文档线程异常后用原字节恢复', async () => {
  setWordWorkerPath('test')
  const zip = new JSZip()
  const fixture = (size: number) => {
    zip.file('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      ' '.repeat(size) + '<w:p><w:r><w:t>题干</w:t></w:r></w:p></w:body></w:document>')
    return zip.generateAsync({ type: 'uint8array' })
  }
  await readWord(await fixture(0))
  expect(threads).toHaveLength(0)
  const large = await fixture(300_000)
  const result = readWord(large)
  await vi.waitFor(() => expect(threads).toHaveLength(1))
  threads[0]!.emit('error', new Error('启动失败'))
  expect(await result).toEqual(await readDocx(large))
})

it('关闭线程时取消排队中的请求且不再拉起新线程，后续新请求仍可正常启动', async () => {
  const a = readInWorker('test', new Uint8Array(), 'a')
  const b = readInWorker('test', new Uint8Array(), 'b')
  await vi.waitFor(() => expect(threads).toHaveLength(1))
  closeWordWorker()
  await expect(a).rejects.toThrow('Word 读取线程已关闭')
  await expect(b).rejects.toThrow('Word 读取线程已关闭')
  expect(threads).toHaveLength(1)

  const c = readInWorker('test', new Uint8Array(), 'c')
  await vi.waitFor(() => expect(threads).toHaveLength(2))
  threads[1]!.emit('message', { paragraphs: ['第三份'] })
  expect((await c).paragraphs).toEqual(['第三份'])
})

it('大文档在线程中报 DocxReadError 时直接抛出，不再在主线程重复解析', async () => {
  setWordWorkerPath('test')
  const zip = new JSZip()
  zip.file('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    ' '.repeat(300_000) + '<w:p><w:r><w:t>题干</w:t></w:r></w:p></w:body></w:document>')
  const large = await zip.generateAsync({ type: 'uint8array' })
  const result = readWord(large)
  await vi.waitFor(() => expect(threads).toHaveLength(1))
  threads[0]!.emit('message', { __docxReadError: '损坏正文' })
  await expect(result).rejects.toBeInstanceOf(DocxReadError)
  await expect(result).rejects.toThrow('损坏正文')
})
