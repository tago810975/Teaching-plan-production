import { BrowserWindow, dialog, ipcMain } from 'electron'
import { basename, dirname, extname } from 'node:path'
import { readFile } from 'node:fs/promises'
import { IPC, type DocxCreateTarget, type OpenedProject, type Result, type ImportReport, type PickedFile } from '@shared/ipc'
import { importDocxFiles } from '../import-io'
import { dialogDir, rememberDialogDir } from '../dialog-dirs'
import { createProject } from '../library'
import { describeError } from './describe-error'

export function registerImportIpc(): void {
  ipcMain.handle(IPC.pickImages, (event, multiple: boolean, title: string) => pickImages(event.sender, multiple === true, title))

  ipcMain.handle(IPC.importDocx, async (event, presetId: string, asKnowledge?: boolean) => {
    const paths = await pickDocx(event.sender, true)
    if (paths.length === 0) return { ok: true, value: null }
    try {
      return { ok: true, value: await importDocxFiles(paths, presetId, asKnowledge === true) }
    } catch (err) {
      return { ok: false, error: describeError(err) }
    }
  })

  ipcMain.handle(IPC.createFromDocx, async (event, templateId: string, presetId: string, target?: DocxCreateTarget) => {
    const paths = await pickDocx(event.sender, false)
    if (paths.length === 0) return { ok: true, value: null }
    return createFromDocx(paths, templateId, presetId, target)
  })

  // 以首页中选中的 Word 文档新建（不弹出选择文件的对话框）
  ipcMain.handle(IPC.createFromDocxAt, (_event, filePath: string, templateId: string, presetId: string, target?: DocxCreateTarget) =>
    createFromDocx([filePath], templateId, presetId, target)
  )
}

function resolveDocxCreateDir(docxPath: string, target?: DocxCreateTarget | null): string | null {
  if (target === undefined || target === null || target.mode === 'library') return null
  if (target.mode === 'same-dir') {
    const dir = dirname(docxPath)
    return dir !== '' ? dir : null
  }
  if (target.mode === 'custom') {
    const dir = target.dir.trim()
    return dir !== '' ? dir : null
  }
  return null
}

async function createFromDocx(
  paths: string[], templateId: string, presetId: string, target?: DocxCreateTarget
): Promise<Result<{ opened: OpenedProject; report: ImportReport }>> {
  try {
    const imported = await importDocxFiles(paths, presetId)
    const title = imported.firstTitle ?? basename(paths[0]!).replace(/\.docx$/i, '')
    const targetDir = resolveDocxCreateDir(paths[0]!, target)
    const opened = await createProject(title, targetDir, templateId, imported, presetId)
    return { ok: true, value: { opened, report: imported.report } }
  } catch (err) {
    return { ok: false, error: describeError(err) }
  }
}

async function pickDocx(sender: Electron.WebContents, multiple: boolean): Promise<string[]> {
  const win = BrowserWindow.fromWebContents(sender)
  const options: Electron.OpenDialogOptions = {
    title: '选择 Word 题目文档',
    defaultPath: await dialogDir('word'),
    filters: [{ name: 'Word 文档', extensions: ['docx'] }],
    properties: multiple ? ['openFile', 'multiSelections'] : ['openFile']
  }
  const picked = win !== null ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
  if (picked.canceled) return []
  if (picked.filePaths[0] !== undefined) await rememberDialogDir('word', picked.filePaths[0])
  return picked.filePaths
}

const IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  svg: 'image/svg+xml'
}

/** 选图片（系统对话框，从上次的文件夹开始；浏览器自带的选择框记不住位置） */
async function pickImages(sender: Electron.WebContents, multiple: boolean, title: string): Promise<PickedFile[]> {
  const win = BrowserWindow.fromWebContents(sender)
  const options: Electron.OpenDialogOptions = {
    title,
    defaultPath: await dialogDir('image'),
    filters: [{ name: '图片', extensions: Object.keys(IMAGE_MIME) }],
    properties: multiple ? ['openFile', 'multiSelections'] : ['openFile']
  }
  const picked = win !== null ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
  if (picked.canceled || picked.filePaths.length === 0) return []
  await rememberDialogDir('image', picked.filePaths[0]!)
  return Promise.all(
    picked.filePaths.map(async (p) => ({
      name: basename(p),
      mime: IMAGE_MIME[extname(p).slice(1).toLowerCase()] ?? 'application/octet-stream',
      data: new Uint8Array(await readFile(p))
    }))
  )
}
