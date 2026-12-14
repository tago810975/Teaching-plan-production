import { BrowserWindow, dialog, ipcMain } from 'electron'
import { join } from 'node:path'
import { IPC, type SavePresetLayoutRequest } from '@shared/ipc'
import { readTemplateDefaults } from '../template-io'
import {
  currentCatalog,
  deleteTemplateFolder,
  duplicateTemplate,
  exportTemplate,
  importTemplate,
  loadUserTemplates,
  savePresetLayout,
  userTemplateDir
} from '../user-templates'
import { dialogDir, rememberDialogDir } from '../dialog-dirs'
import { describeError } from './describe-error'

export function registerTemplatesIpc(): void {
  ipcMain.handle(IPC.getTemplateDefaults, async (_event, templateId: string, presetId?: string) => {
    try {
      return { ok: true, value: await readTemplateDefaults(templateId, presetId) }
    } catch (err) {
      return { ok: false, error: `读取模板“${templateId}”失败：${describeError(err)}` }
    }
  })

  ipcMain.handle(IPC.listTemplates, () => currentCatalog())
  ipcMain.handle(IPC.reloadTemplates, () => loadUserTemplates())
  ipcMain.handle(IPC.importTemplate, async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const options = {
      title: '导入模板',
      defaultPath: await dialogDir('template'),
      filters: [{ name: '模板压缩包', extensions: ['zip'] }],
      properties: ['openFile' as const]
    }
    const picked = win !== null ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    const zipPath = picked.filePaths[0]
    if (picked.canceled || zipPath === undefined) return { ok: true, value: null }
    await rememberDialogDir('template', zipPath)
    try {
      await importTemplate(zipPath)
      return { ok: true, value: await loadUserTemplates() }
    } catch (err) {
      return { ok: false, error: `导入模板失败：${describeError(err)}` }
    }
  })
  ipcMain.handle(IPC.exportTemplate, async (event, presetId: string) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const name = currentCatalog().user.find((u) => u.id === presetId)?.name ?? currentCatalog().builtin.find((b) => b.id === presetId)?.name ?? presetId
    const options = {
      title: '导出模板',
      defaultPath: join(await dialogDir('template'), `模板-${name.replace(/[\\/:*?"<>|]/g, '_')}.zip`),
      filters: [{ name: '模板压缩包', extensions: ['zip'] }]
    }
    const picked = win !== null ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
    if (picked.canceled || picked.filePath === undefined) return { ok: true, value: null }
    await rememberDialogDir('template', picked.filePath)
    try {
      await exportTemplate(presetId, picked.filePath)
      return { ok: true, value: picked.filePath }
    } catch (err) {
      return { ok: false, error: `导出模板失败：${describeError(err)}` }
    }
  })
  ipcMain.handle(IPC.duplicateTemplate, async (_event, presetId: string) => {
    try {
      await duplicateTemplate(presetId)
      return { ok: true, value: await loadUserTemplates() }
    } catch (err) {
      return { ok: false, error: `复制模板失败：${describeError(err)}` }
    }
  })
  ipcMain.handle(IPC.deleteTemplate, async (_event, presetId: string) => {
    try {
      await deleteTemplateFolder(userTemplateDir(presetId))
      return { ok: true, value: await loadUserTemplates() }
    } catch (err) {
      return { ok: false, error: `删除模板失败：${describeError(err)}` }
    }
  })
  ipcMain.handle(IPC.savePresetLayout, async (_event, req: SavePresetLayoutRequest) => {
    try {
      return { ok: true, value: await savePresetLayout(req) }
    } catch (err) {
      return { ok: false, error: `保存预设失败：${describeError(err)}` }
    }
  })
}
