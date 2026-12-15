import { BrowserWindow, dialog, ipcMain } from 'electron'
import { IPC, type KbStatus, type Result } from '@shared/ipc'
import {
  ensureKbStarted,
  getKbOverview,
  getKbStatus,
  refreshKbPaper,
  resolveKbPaperPath,
  stopKbProcess,
  validateKbDir
} from '../kb-dlc'
import { getKbDir, setKbDir } from '../settings'
import { describeError } from './describe-error'

export function registerKbIpc(): void {
  ipcMain.handle(IPC.kbGetStatus, (): Promise<KbStatus> => getKbStatus())

  ipcMain.handle(IPC.kbChooseDir, async (event): Promise<Result<KbStatus | null>> => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const current = await getKbDir()
    const options = {
      title: '选择外置题库目录（shanghai-physics-kb）',
      ...(current !== null ? { defaultPath: current } : {}),
      properties: ['openDirectory' as const]
    }
    const picked = win !== null ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    const dir = picked.filePaths[0]
    if (picked.canceled || dir === undefined) return { ok: true, value: null }
    const problem = await validateKbDir(dir)
    if (problem !== null) return { ok: false, error: problem }
    stopKbProcess()
    await setKbDir(dir)
    return { ok: true, value: await getKbStatus() }
  })

  ipcMain.handle(IPC.kbClearDir, async (): Promise<KbStatus> => {
    stopKbProcess()
    await setKbDir(null)
    return getKbStatus()
  })

  ipcMain.handle(IPC.kbEnsureStarted, async (): Promise<Result<KbStatus>> => {
    try {
      return { ok: true, value: await ensureKbStarted() }
    } catch (err) {
      return { ok: false, error: `题库启动失败：${describeError(err)}` }
    }
  })

  ipcMain.handle(IPC.kbGetOverview, async (_event, forceRefresh?: boolean) => {
    try {
      return { ok: true, value: await getKbOverview(forceRefresh === true) }
    } catch (err) {
      return { ok: false, error: `读取题库目录失败：${describeError(err)}` }
    }
  })

  ipcMain.handle(IPC.kbPaperPath, async (_event, paperId: string): Promise<Result<string>> => {
    try {
      const dir = await getKbDir()
      if (dir === null) return { ok: false, error: '尚未配置外置题库目录。' }
      return { ok: true, value: await resolveKbPaperPath(dir, paperId) }
    } catch (err) {
      return { ok: false, error: describeError(err) }
    }
  })

  ipcMain.handle(IPC.kbRefreshPaper, (_event, paperId?: string) => refreshKbPaper(paperId))
}
