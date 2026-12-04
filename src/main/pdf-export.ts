/**
 * 导出 PDF（主进程）：在隐藏的 Chromium 窗口中复用与预览相同的排版与分页逻辑，
 * 再调用 Electron 的 printToPDF 输出矢量 PDF。
 */
import { app, BrowserWindow, ipcMain } from 'electron'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Variant } from '@core/model/types'
import { exportFileName, pointsFileName } from '@shared/export-name'
import { IPC, type ExportPdfRequest, type ExportResult, type PdfRenderJob } from '@shared/ipc'
import { getMathUpright } from './library'

const PRINT_READY_TIMEOUT_MS = 30_000
const PRINT_JOB_TIMEOUT_MS = 60_000

export async function exportPdf(req: ExportPdfRequest): Promise<ExportResult> {
  const { project } = req.bundle
  const mathUpright = project.layout.mathUpright ?? (await getMathUpright())
  type JobSpec = { kind: 'variant'; variant: Variant } | { kind: 'points' }
  const jobs: Array<{ name: string; spec: JobSpec }> = [
    ...req.variants.map((variant) => ({
      name: exportFileName(req.baseName, variant, 'pdf'),
      spec: { kind: 'variant' as const, variant }
    })),
    ...(req.points === true
      ? [{ name: pointsFileName(req.baseName, 'pdf'), spec: { kind: 'points' as const } }]
      : [])
  ]
  if (jobs.length === 0) return { files: [] }

  const win = new BrowserWindow({
    show: false,
    width: 1000,
    height: 1400,
    backgroundColor: '#ffffff',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  })

  // 禁止打印窗口跳转或弹出外链
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  const senderId = win.webContents.id
  let closedUnexpectedly = false
  let readyTimer: NodeJS.Timeout | null = null
  let resolveReady!: () => void
  let rejectReady!: (err: Error) => void
  const readyPromise = new Promise<void>((res, rej) => {
    resolveReady = res
    rejectReady = rej
  })

  let pendingJob: { jobId: number; resolve: () => void; reject: (err: Error) => void } | null = null
  let jobTimer: NodeJS.Timeout | null = null

  const onReady = (event: Electron.IpcMainEvent): void => {
    if (event.sender.id !== senderId) return
    if (readyTimer !== null) {
      clearTimeout(readyTimer)
      readyTimer = null
    }
    resolveReady()
  }

  const onDone = (event: Electron.IpcMainEvent, jobId: number): void => {
    if (event.sender.id !== senderId || pendingJob === null || pendingJob.jobId !== jobId) return
    if (jobTimer !== null) {
      clearTimeout(jobTimer)
      jobTimer = null
    }
    const cur = pendingJob
    pendingJob = null
    cur.resolve()
  }

  const onError = (event: Electron.IpcMainEvent, jobId: number, message: string): void => {
    if (event.sender.id !== senderId || pendingJob === null || pendingJob.jobId !== jobId) return
    if (jobTimer !== null) {
      clearTimeout(jobTimer)
      jobTimer = null
    }
    const cur = pendingJob
    pendingJob = null
    cur.reject(new Error(message))
  }

  const failAll = (err: Error): void => {
    closedUnexpectedly = true
    if (readyTimer !== null) {
      clearTimeout(readyTimer)
      readyTimer = null
    }
    if (jobTimer !== null) {
      clearTimeout(jobTimer)
      jobTimer = null
    }
    rejectReady(err)
    if (pendingJob !== null) {
      const cur = pendingJob
      pendingJob = null
      cur.reject(err)
    }
  }

  ipcMain.on(IPC.pdfPrintReady, onReady)
  ipcMain.on(IPC.pdfRenderDone, onDone)
  ipcMain.on(IPC.pdfRenderError, onError)
  win.on('closed', () => failAll(new Error('PDF 打印窗口意外关闭')))
  win.webContents.on('render-process-gone', (_e, details) => failAll(new Error(`PDF 渲染进程异常退出（${details.reason}）`)))

  try {
    readyTimer = setTimeout(() => failAll(new Error('PDF 打印环境初始化超时')), PRINT_READY_TIMEOUT_MS)

    const devUrl = process.env['ELECTRON_RENDERER_URL']
    if (!app.isPackaged && devUrl !== undefined) {
      const url = new URL(devUrl)
      url.searchParams.set('mode', 'print')
      await win.loadURL(url.toString())
    } else {
      await win.loadFile(join(__dirname, '../renderer/index.html'), { query: { mode: 'print' } })
    }

    await readyPromise
    if (closedUnexpectedly || win.isDestroyed()) throw new Error('PDF 打印窗口已关闭')

    win.webContents.send(IPC.pdfLoadBundle, { bundle: req.bundle, mathUpright })

    const files: string[] = []
    for (let i = 0; i < jobs.length; i++) {
      const job = jobs[i]!
      const jobId = i + 1
      await new Promise<void>((res, rej) => {
        pendingJob = { jobId, resolve: res, reject: rej }
        jobTimer = setTimeout(() => {
          if (pendingJob !== null && pendingJob.jobId === jobId) {
            const cur = pendingJob
            pendingJob = null
            cur.reject(new Error(`生成 PDF“${job.name}”排版超时`))
          }
        }, PRINT_JOB_TIMEOUT_MS)
        win.webContents.send(IPC.pdfRenderJob, { jobId, ...job.spec } satisfies PdfRenderJob)
      })

      const pdfBytes = await win.webContents.printToPDF({
        pageSize: 'A4',
        preferCSSPageSize: true,
        printBackground: true,
        margins: { top: 0, bottom: 0, left: 0, right: 0 }
      })

      const outPath = join(req.dir, job.name)
      try {
        await writeFile(outPath, pdfBytes)
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code
        if (code === 'EBUSY' || code === 'EPERM') {
          throw new Error(`“${job.name}”正在其他程序中打开，请先关闭它再导出。`)
        }
        throw err
      }
      files.push(outPath)
    }
    return { files }
  } finally {
    if (readyTimer !== null) clearTimeout(readyTimer)
    if (jobTimer !== null) clearTimeout(jobTimer)
    ipcMain.removeListener(IPC.pdfPrintReady, onReady)
    ipcMain.removeListener(IPC.pdfRenderDone, onDone)
    ipcMain.removeListener(IPC.pdfRenderError, onError)
    if (!win.isDestroyed()) win.destroy()
  }
}
