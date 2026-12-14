import { ipcMain } from 'electron'
import { IPC, type Result, type ExportPdfRequest, type ExportRequest, type ExportResult } from '@shared/ipc'
import type { ExportFormat } from '@shared/export-name'
import type { Variant } from '@core/model/types'
import { existingExportFiles, exportWord } from '../export-io'
import { exportPdf, warmPdfPrinter } from '../pdf-export'
import { defaultExportDir, rememberExportDir } from '../dialog-dirs'
import { describeError } from './describe-error'

export function registerExportIpc(): void {
  ipcMain.handle(IPC.defaultExportDir, (_event, projectPath: string | null) => defaultExportDir(projectPath))

  ipcMain.handle(IPC.exportCheck, (_event, dir: string, baseName: string, variants: Variant[], points?: boolean, formats?: ExportFormat[]) =>
    existingExportFiles(dir, baseName, variants, points === true, formats)
  )

  ipcMain.handle(IPC.exportWord, (_event, req: ExportRequest) => runExport(req, exportWord, '导出失败'))
  ipcMain.handle(IPC.exportPdf, (_event, req: ExportPdfRequest) => runExport(req, exportPdf, '导出 PDF 失败'))

  ipcMain.on(IPC.warmPdfPrinter, () => {
    warmPdfPrinter()
  })
}

async function runExport<T extends ExportRequest | ExportPdfRequest>(
  req: T,
  run: (request: T) => Promise<ExportResult>,
  failure: string
): Promise<Result<ExportResult>> {
  try {
    const value = await run(req)
    // 文件已导出，记忆目录失败不影响导出结果。
    await rememberExportDir(req.projectPath ?? null, req.dir).catch(() => undefined)
    return { ok: true, value }
  } catch (err) {
    return { ok: false, error: `${failure}：${describeError(err)}` }
  }
}
