import { parentPort } from 'node:worker_threads'
import JSZip from 'jszip'
import { DocxReadError, readDocxParts } from '@core/import/docx-reader'

// 只解析 Word，预设选择、题目识别和多文件合并仍在主进程。
async function parse({ bytes, docXml }: { bytes: Uint8Array; docXml: string }) {
  const result = await readDocxParts(await JSZip.loadAsync(bytes), docXml)
  const buffers = new Set<ArrayBuffer>()
  for (const { data } of Object.values(result.assets)) {
    if (data.buffer instanceof ArrayBuffer) buffers.add(data.buffer)
  }
  parentPort!.postMessage(result, [...buffers])
}

parentPort!.on('message', input => {
  // 显式通知主进程，避免运行时仅记录异步异常而请求一直等待。
  void parse(input).catch((err) => {
    parentPort!.postMessage(err instanceof DocxReadError ? { __docxReadError: err.message } : null)
  })
})
