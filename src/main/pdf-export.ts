/**
 * 导出 PDF（主进程）：在隐藏的 Chromium 窗口中复用与预览相同的排版与分页逻辑，
 * 再调用 Electron 的 printToPDF 输出矢量 PDF。
 */
import { app, BrowserWindow, ipcMain } from 'electron'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isFileBusy } from './errors'
import type { Asset, Project, Variant } from '@core/model/types'
import { collectAssetRefs } from '@core/project-file/codec'
import { exportFileName, pointsFileName } from '@shared/export-name'
import { IPC, type ExportPdfRequest, type ExportResult, type PdfLoadBundlePayload, type PdfRenderJob, type TemplateCatalog } from '@shared/ipc'
import { getMathUpright } from './library'
import { currentCatalog } from './user-templates'

const PRINT_READY_TIMEOUT_MS = 30_000
const PRINT_JOB_TIMEOUT_MS = 60_000
const MAX_PRINT_WORKERS = 2
const IDLE_DESTROY_MS = 3 * 60_000

/** 仅筛选工程实际引用且尚未发送到对应打印窗口的图片资源，避免跨进程重复拷贝大图 */
export function pickDeltaAssets(
  project: Project,
  assets: Record<string, Asset>,
  loadedIds: ReadonlySet<string>
): Record<string, Asset> {
  const delta: Record<string, Asset> = {}
  for (const id of collectAssetRefs(project)) {
    if (loadedIds.has(id)) continue
    const asset = assets[id]
    if (asset !== undefined) delta[id] = asset
  }
  return delta
}

interface PendingJob {
  jobId: number
  resolve: () => void
  reject: (err: Error) => void
}

interface PrintWorker {
  win: BrowserWindow
  senderId: number
  busy: boolean
  destroyed: boolean
  readyPromise: Promise<void>
  loadedAssetIds: Set<string>
  nextJobId: number
  idleTimer: NodeJS.Timeout | null
  pendingJob: PendingJob | null
  cleanup: () => void
}

const workerPool: PrintWorker[] = []
const workerWaiters: Array<() => void> = []
let shuttingDown = false

function wakeWaiters(): void {
  while (workerWaiters.length > 0) {
    const notify = workerWaiters.shift()!
    notify()
  }
}

function clearIdleTimer(w: PrintWorker): void {
  if (w.idleTimer !== null) {
    clearTimeout(w.idleTimer)
    w.idleTimer = null
  }
}

function scheduleIdleDestroy(w: PrintWorker): void {
  clearIdleTimer(w)
  if (w.destroyed || w.busy || shuttingDown) return
  w.idleTimer = setTimeout(() => {
    destroyWorker(w, new Error('PDF 打印窗口空闲超时已回收'))
  }, IDLE_DESTROY_MS)
  w.idleTimer.unref?.()
}

function destroyWorker(w: PrintWorker, err = new Error('PDF 打印窗口已关闭')): void {
  if (w.destroyed) return
  w.destroyed = true
  clearIdleTimer(w)
  const idx = workerPool.indexOf(w)
  if (idx !== -1) workerPool.splice(idx, 1)
  w.cleanup()
  if (w.pendingJob !== null) {
    const cur = w.pendingJob
    w.pendingJob = null
    cur.reject(err)
  }
  if (!w.win.isDestroyed()) w.win.destroy()
  wakeWaiters()
}

function createPrintWorker(): PrintWorker {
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
      // 隐藏窗口复用时也要及时收到测量和打印前的动画帧。
      offscreen: true,
      backgroundThrottling: false
    }
  })

  // 禁止打印窗口跳转或弹出外链
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  const senderId = win.webContents.id
  let readySettled = false
  let readyTimer: NodeJS.Timeout | null = null
  let jobTimer: NodeJS.Timeout | null = null
  let resolveReady!: () => void
  let rejectReady!: (err: Error) => void
  const readyPromise = new Promise<void>((res, rej) => {
    resolveReady = () => {
      if (readySettled) return
      readySettled = true
      res()
    }
    rejectReady = (err) => {
      if (readySettled) return
      readySettled = true
      rej(err)
    }
  })

  const worker: PrintWorker = {
    win,
    senderId,
    busy: true,
    destroyed: false,
    readyPromise,
    loadedAssetIds: new Set<string>(),
    nextJobId: 0,
    idleTimer: null,
    pendingJob: null,
    cleanup: () => {}
  }

  const onReady = (event: Electron.IpcMainEvent): void => {
    if (event.sender.id !== senderId) return
    if (readyTimer !== null) {
      clearTimeout(readyTimer)
      readyTimer = null
    }
    resolveReady()
  }

  const onDone = (event: Electron.IpcMainEvent, jobId: number): void => {
    if (event.sender.id !== senderId || worker.pendingJob === null || worker.pendingJob.jobId !== jobId) return
    if (jobTimer !== null) {
      clearTimeout(jobTimer)
      jobTimer = null
    }
    const cur = worker.pendingJob
    worker.pendingJob = null
    cur.resolve()
  }

  const onError = (event: Electron.IpcMainEvent, jobId: number, message: string): void => {
    if (event.sender.id !== senderId || worker.pendingJob === null || worker.pendingJob.jobId !== jobId) return
    if (jobTimer !== null) {
      clearTimeout(jobTimer)
      jobTimer = null
    }
    const cur = worker.pendingJob
    worker.pendingJob = null
    cur.reject(new Error(message))
  }

  const onClosed = (): void => {
    destroyWorker(worker, new Error('PDF 打印窗口意外关闭'))
  }

  const onGone = (_e: Electron.Event, details: Electron.RenderProcessGoneDetails): void => {
    destroyWorker(worker, new Error(`PDF 渲染进程异常退出（${details.reason}）`))
  }

  worker.cleanup = () => {
    if (readyTimer !== null) {
      clearTimeout(readyTimer)
      readyTimer = null
    }
    if (jobTimer !== null) {
      clearTimeout(jobTimer)
      jobTimer = null
    }
    ipcMain.removeListener(IPC.pdfPrintReady, onReady)
    ipcMain.removeListener(IPC.pdfRenderDone, onDone)
    ipcMain.removeListener(IPC.pdfRenderError, onError)
    rejectReady(new Error('PDF 打印窗口已关闭'))
  }

  ipcMain.on(IPC.pdfPrintReady, onReady)
  ipcMain.on(IPC.pdfRenderDone, onDone)
  ipcMain.on(IPC.pdfRenderError, onError)
  win.on('closed', onClosed)
  win.webContents.on('render-process-gone', onGone)

  readyTimer = setTimeout(() => {
    destroyWorker(worker, new Error('PDF 打印环境初始化超时'))
  }, PRINT_READY_TIMEOUT_MS)

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  const loadPromise =
    !app.isPackaged && devUrl !== undefined
      ? (() => {
          const url = new URL(devUrl)
          url.searchParams.set('mode', 'print')
          return win.loadURL(url.toString())
        })()
      : win.loadFile(join(__dirname, '../renderer/index.html'), { query: { mode: 'print' } })
  void loadPromise.catch((err) => {
    destroyWorker(worker, err instanceof Error ? err : new Error(String(err)))
  })

  // 通过给 pendingJob 绑定计时器由 runPrintJob 设置；此处将创建后的 worker 加入暖池
  workerPool.push(worker)
  return worker
}

async function acquireWorker(): Promise<PrintWorker> {
  for (;;) {
    if (shuttingDown) throw new Error('应用正在退出，已取消导出')
    const idle = workerPool.find((w) => !w.busy && !w.destroyed && !w.win.isDestroyed())
    if (idle !== undefined) {
      clearIdleTimer(idle)
      idle.busy = true
      try {
        await idle.readyPromise
        if (idle.destroyed || idle.win.isDestroyed()) throw new Error('PDF 打印窗口已关闭')
        return idle
      } catch {
        destroyWorker(idle)
        continue
      }
    }
    if (workerPool.length < MAX_PRINT_WORKERS) {
      const worker = createPrintWorker()
      try {
        await worker.readyPromise
        if (worker.destroyed || worker.win.isDestroyed()) throw new Error('PDF 打印窗口已关闭')
        return worker
      } catch (err) {
        destroyWorker(worker, err instanceof Error ? err : new Error(String(err)))
        throw err
      }
    }
    await new Promise<void>((resolve) => {
      workerWaiters.push(resolve)
    })
  }
}

function releaseWorker(worker: PrintWorker): void {
  if (worker.destroyed || worker.win.isDestroyed()) {
    destroyWorker(worker)
    return
  }
  if (shuttingDown) {
    destroyWorker(worker)
    return
  }
  try {
    worker.win.webContents.send(IPC.pdfClearJob)
  } catch {
    // 忽略窗口关闭瞬间发送异常
  }
  worker.busy = false
  scheduleIdleDestroy(worker)
  wakeWaiters()
}

function sendBundleToWorker(
  worker: PrintWorker,
  project: Project,
  assets: Record<string, Asset>,
  mathUpright: boolean,
  catalog: TemplateCatalog
): void {
  const deltaAssets = pickDeltaAssets(project, assets, worker.loadedAssetIds)
  for (const id of Object.keys(deltaAssets)) worker.loadedAssetIds.add(id)
  const payload: PdfLoadBundlePayload = {
    project,
    assets: deltaAssets,
    mathUpright,
    catalog
  }
  worker.win.webContents.send(IPC.pdfLoadBundle, payload)
}

async function runPrintJob(
  worker: PrintWorker,
  jobName: string,
  spec: { kind: 'variant'; variant: Variant } | { kind: 'points' },
  outPath: string
): Promise<string> {
  const jobId = ++worker.nextJobId
  await new Promise<void>((res, rej) => {
    const timer = setTimeout(() => {
      if (worker.pendingJob !== null && worker.pendingJob.jobId === jobId) {
        const cur = worker.pendingJob
        worker.pendingJob = null
        cur.reject(new Error(`生成 PDF“${jobName}”排版超时`))
      }
    }, PRINT_JOB_TIMEOUT_MS)
    worker.pendingJob = {
      jobId,
      resolve: () => {
        clearTimeout(timer)
        res()
      },
      reject: (err) => {
        clearTimeout(timer)
        rej(err)
      }
    }
    worker.win.webContents.send(IPC.pdfRenderJob, { jobId, ...spec } satisfies PdfRenderJob)
  })

  const pdfBytes = await worker.win.webContents.printToPDF({
    pageSize: 'A4',
    preferCSSPageSize: true,
    printBackground: true,
    margins: { top: 0, bottom: 0, left: 0, right: 0 }
  })

  try {
    await writeFile(outPath, pdfBytes)
  } catch (err) {
    if (isFileBusy(err)) {
      throw new Error(`“${jobName}”正在其他程序中打开，请先关闭它再导出。`)
    }
    throw err
  }
  return outPath
}

/** 提前预热 1 个后台打印窗口（已有窗口时无操作） */
export function warmPdfPrinter(): void {
  if (shuttingDown || workerPool.length > 0) return
  void acquireWorker()
    .then((worker) => releaseWorker(worker))
    .catch(() => undefined)
}

/** 立即销毁全部缓存的打印窗口（在关闭主窗口或退出应用时调用） */
export function disposePdfWorkers(): void {
  shuttingDown = true
  for (const w of workerPool.slice()) {
    destroyWorker(w, new Error('应用正在关闭，PDF 打印窗口已释放'))
  }
  wakeWaiters()
}

export async function exportPdf(req: ExportPdfRequest): Promise<ExportResult> {
  shuttingDown = false
  const { project } = req.bundle
  const mathUpright = project.layout.mathUpright ?? (await getMathUpright())
  const catalog = currentCatalog()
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

  const results = new Array<string>(jobs.length)
  let nextIndex = 0
  let abortError: unknown = null

  const runWorkerLoop = async (): Promise<void> => {
    let worker: PrintWorker | null = null
    let bundleSent = false
    try {
      while (abortError === null) {
        const index = nextIndex
        if (index >= jobs.length) break
        nextIndex += 1
        const job = jobs[index]!
        if (worker === null) worker = await acquireWorker()
        if (!bundleSent) {
          sendBundleToWorker(worker, project, req.bundle.assets, mathUpright, catalog)
          bundleSent = true
        }
        results[index] = await runPrintJob(worker, job.name, job.spec, join(req.dir, job.name))
      }
    } catch (err) {
      if (abortError === null) abortError = err
      if (worker !== null && !worker.destroyed) {
        // 发生超时或渲染错误时丢弃该窗口，防止残留异常状态影响后续导出
        destroyWorker(worker, err instanceof Error ? err : new Error(String(err)))
        worker = null
      }
    } finally {
      if (worker !== null) releaseWorker(worker)
    }
  }

  const concurrency = Math.min(jobs.length, MAX_PRINT_WORKERS)
  await Promise.all(Array.from({ length: concurrency }, () => runWorkerLoop()))
  if (abortError !== null) throw abortError
  return { files: results }
}
