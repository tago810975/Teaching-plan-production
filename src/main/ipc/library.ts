import { BrowserWindow, dialog, ipcMain } from 'electron'
import { IPC } from '@shared/ipc'
import { loadUserTemplates } from '../user-templates'
import {
  getHomeOrganization,
  getLibraryDir,
  listGroupFiles,
  listProjects,
  removeRecent,
  setHomeOrganization,
  setLibraryDir
} from '../library'
import { describeError } from './describe-error'

export function registerLibraryIpc(): void {
  ipcMain.handle(IPC.listProjects, async () => {
    try {
      return { ok: true, value: await listProjects() }
    } catch (err) {
      return { ok: false, error: `读取教学案列表失败：${describeError(err)}` }
    }
  })

  ipcMain.handle(IPC.chooseLibraryDir, async (event) => {
    const dir = await pickFolder(event.sender, '选择教学案库文件夹', await getLibraryDir())
    if (dir === null) return { ok: true, value: null }
    try {
      await setLibraryDir(dir)
      // 用户模板跟着教学案库走
      await loadUserTemplates()
      return { ok: true, value: dir }
    } catch (err) {
      return { ok: false, error: `无法使用该文件夹：${describeError(err)}` }
    }
  })

  ipcMain.handle(IPC.chooseFolder, async (event, defaultPath: string, title?: string) => {
    const label = title !== undefined && title.trim() !== '' ? title.trim() : '选择保存位置'
    const baseDir = defaultPath !== undefined && defaultPath !== '' ? defaultPath : await getLibraryDir()
    return pickFolder(event.sender, label, baseDir)
  })
  ipcMain.handle(IPC.getHomeOrganization, () => getHomeOrganization())
  ipcMain.handle(IPC.setHomeOrganization, (_event, org: unknown) => setHomeOrganization(org))
  ipcMain.handle(IPC.listGroupFiles, async (_event, filePaths: string[]) => {
    try {
      return { ok: true, value: await listGroupFiles(Array.isArray(filePaths) ? filePaths : []) }
    } catch (err) {
      return { ok: false, error: `读取分组文档失败：${describeError(err)}` }
    }
  })

  ipcMain.handle(IPC.removeRecent, (_event, filePath: string) => removeRecent(filePath))
}

async function pickFolder(sender: Electron.WebContents, title: string, defaultPath: string): Promise<string | null> {
  const win = BrowserWindow.fromWebContents(sender)
  const options = { title, defaultPath, properties: ['openDirectory' as const, 'createDirectory' as const] }
  const picked = win !== null ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
  return picked.canceled ? null : (picked.filePaths[0] ?? null)
}
