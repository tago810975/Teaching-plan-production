import { randomUUID } from 'node:crypto'
import { open, rename, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { isFileBusy } from '../errors'

/** 与目标同目录写入并同步，最后替换，避免读到半份文件。 */
export async function writeAtomic(filePath: string, data: Uint8Array | string | NodeJS.ReadableStream): Promise<void> {
  const tmpPath = join(dirname(filePath), `.tp-${randomUUID()}.tmp`)
  const handle = await open(tmpPath, 'wx')
  try {
    try {
      if (typeof data === 'string' || data instanceof Uint8Array) {
        await handle.writeFile(data)
        await handle.sync()
      } else {
        // flush 在流关闭前同步临时文件，pipeline 等待写完并传播读写错误。
        await pipeline(data, handle.createWriteStream({ flush: true, highWaterMark: 1024 * 1024 }))
      }
    } finally {
      await handle.close()
    }
    await renameWithRetry(tmpPath, filePath)
  } catch (err) {
    await rm(tmpPath, { force: true }).catch(() => undefined)
    throw err
  }
}

/**
 * Windows 上目标文件可能被杀毒软件或同步盘短暂占用，导致改名失败（EPERM / EBUSY），
 * 稍等后重试即可。
 */
async function renameWithRetry(from: string, to: string, attempts = 5): Promise<void> {
  for (let i = 1; ; i++) {
    try {
      await rename(from, to)
      return
    } catch (err) {
      if (i >= attempts || (!isFileBusy(err) && (err as NodeJS.ErrnoException).code !== 'EACCES')) throw err
      await new Promise((r) => setTimeout(r, 100 * i))
    }
  }
}
