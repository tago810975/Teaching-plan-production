import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { IPC } from '@shared/ipc'

/** 窗口生命周期由主入口持有，注册过程不创建窗口。 */
export interface WindowHooks {
  displayName: string
  takeStartupFile(): string | null
  openMoan(win: BrowserWindow): void
  setDirtyTitles(titles: string[]): void
  confirmClose(): void
}

export function registerWindowIpc(hooks: WindowHooks): void {
  ipcMain.handle(IPC.getAppInfo, () => ({ version: app.getVersion(), platform: process.platform }))

  ipcMain.on(IPC.openMoanImport, (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (win !== null) hooks.openMoan(win)
  })

  ipcMain.handle(IPC.getStartupFile, () => hooks.takeStartupFile())

  ipcMain.on(IPC.setWindowState, (event, state: { title: string; dirty: boolean; dirtyTitles: string[] }) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (win === null) return
    // 窗口关闭时要检查所有标签页；标题栏只显示当前标签页的“未保存”标记
    hooks.setDirtyTitles(state.dirtyTitles)
    win.setTitle(`${state.dirty ? '● ' : ''}${state.title} - ${hooks.displayName}`)
    if (process.platform === 'darwin') win.setDocumentEdited(state.dirty)
  })

  // 关闭某个有未保存修改的标签页时询问
  ipcMain.handle(IPC.askSaveChanges, async (event, title: string): Promise<'save' | 'discard' | 'cancel'> => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const options = {
      type: 'question' as const,
      buttons: ['保存', '不保存', '取消'],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
      message: `是否保存对“${title}”的修改？`,
      detail: '如果不保存，所做的修改将会丢失。'
    }
    const { response } = win !== null ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options)
    return response === 0 ? 'save' : response === 1 ? 'discard' : 'cancel'
  })

  ipcMain.on(IPC.confirmClose, (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    hooks.confirmClose()
    win?.close()
  })
}
