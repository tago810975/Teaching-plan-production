import { parentPort } from 'node:worker_threads'
import JSZip from 'jszip'
import { readDocxParts } from '@core/import/docx-reader'
import { errorMessage } from './errors'
import type { WordWorkerReply } from './word-reader'

// 只解析 Word，预设选择、题目识别和多文件合并仍在主进程。
async function parse({ bytes, docXml }: { bytes: Uint8Array; docXml: string }) {
  let result
  try {
    result = await readDocxParts(await JSZip.loadAsync(bytes), docXml)
  } catch (err) {
    const reply: WordWorkerReply = {
      __docxReadError: errorMessage(err),
      name: err instanceof Error ? err.name : 'Error'
    }
    parentPort!.postMessage(reply)
    return
  }
  const buffers = new Set<ArrayBuffer>()
  for (const { data } of Object.values(result.assets)) {
    if (data.buffer instanceof ArrayBuffer) buffers.add(data.buffer)
  }
  parentPort!.postMessage(result, [...buffers])
}

parentPort!.on('message', input => {
  // 无法发送回复时关闭端口，主进程收到 exit 后按通信故障处理。
  void parse(input).catch(() => parentPort!.close())
})
