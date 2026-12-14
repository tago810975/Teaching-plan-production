import { app, ipcMain, shell } from 'electron'
import { IPC, type FolderListing, type LocalPlace, type Result } from '@shared/ipc'
import { listDrives, listFolder, listSubfolders, renameEntry } from '../files'
import { removeFromHomeOrganization, removeRecent, renameInHomeOrganization, renameRecent } from '../library'
import { describeError } from './describe-error'

export function registerFilesIpc(): void {
  ipcMain.on(IPC.revealInFolder, (_event, filePath: string) => shell.showItemInFolder(filePath))

  ipcMain.handle(IPC.openPath, async (_event, path: string) => {
    const error = await shell.openPath(path)
    return error === '' ? null : error
  })

  ipcMain.handle(IPC.getLocalPlaces, async (): Promise<LocalPlace[]> => {
    const places: LocalPlace[] = []
    for (const [label, name, kind] of [
      ['桌面', 'desktop', 'desktop'],
      ['文档', 'documents', 'documents'],
      ['下载', 'downloads', 'downloads']
    ] as const) {
      try {
        places.push({ label, path: app.getPath(name), kind })
      } catch {
        // 该位置不存在时跳过
      }
    }
    for (const d of await listDrives()) {
      places.push({ label: process.platform === 'win32' ? `本地磁盘 (${d.slice(0, 2)})` : '本机', path: d, kind: 'drive' })
    }
    return places
  })
  ipcMain.handle(IPC.listFolder, async (_event, dir: string): Promise<Result<FolderListing>> => {
    try {
      return { ok: true, value: await listFolder(dir) }
    } catch (err) {
      return { ok: false, error: `无法打开文件夹：${describeError(err)}` }
    }
  })
  ipcMain.handle(IPC.listSubfolders, (_event, dir: string) => listSubfolders(dir))
  ipcMain.handle(IPC.renameFile, async (_event, filePath: string, newStem: string): Promise<Result<string>> => {
    try {
      const target = await renameEntry(filePath, newStem, app.getVersion())
      await renameRecent(filePath, target)
      await renameInHomeOrganization(filePath, target)
      return { ok: true, value: target }
    } catch (err) {
      return { ok: false, error: `重命名失败：${describeError(err)}` }
    }
  })
  ipcMain.handle(IPC.trashFile, async (_event, filePath: string): Promise<Result<null>> => {
    try {
      await shell.trashItem(filePath)
      await removeRecent(filePath)
      await removeFromHomeOrganization(filePath)
      return { ok: true, value: null }
    } catch (err) {
      return { ok: false, error: `删除失败：${describeError(err)}` }
    }
  })
}
