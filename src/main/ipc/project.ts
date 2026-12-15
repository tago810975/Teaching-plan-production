import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { basename, join } from 'node:path'
import { PROJECT_FILE_EXTENSION } from '@core/project-file/format'
import {
  IPC,
  type OpenedProject,
  type Result,
  type SaveRequest,
  type CompileBookRequest,
  type SaveExtractedProjectRequest
} from '@shared/ipc'
import type { ProjectBundle } from '@core/model/types'
import { dialogDir, rememberDialogDir } from '../dialog-dirs'
import { ensureProjectExtension, readProjectFile, sanitizeFileName, writeProjectFile } from '../project-io'
import { addRecent, compileBookProjects, createProject, getKbDir, saveExtractedBundle } from '../library'
import { extractKbPaperId, isKbFile, refreshKbPaper } from '../kb-dlc'
import { describeError } from './describe-error'

const PROJECT_FILTER = { name: '教学案工程', extensions: [PROJECT_FILE_EXTENSION] }

export function registerProjectIpc(): void {
  ipcMain.handle(IPC.openProject, async (event): Promise<Result<OpenedProject | null>> => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const options = {
      title: '打开教学案',
      defaultPath: await dialogDir('project'),
      filters: [PROJECT_FILTER],
      properties: ['openFile' as const]
    }
    const picked = win !== null ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    const filePath = picked.filePaths[0]
    if (picked.canceled || filePath === undefined) return { ok: true, value: null }
    await rememberDialogDir('project', filePath)
    return openAt(filePath)
  })

  ipcMain.handle(IPC.openProjectAt, (_event, filePath: string) => openAt(filePath))

  ipcMain.handle(
    IPC.createProject,
    async (_event, req: { title: string; dir: string | null; templateId: string; presetId: string }) => {
      try {
        return { ok: true, value: await createProject(req.title, req.dir, req.templateId, undefined, req.presetId) }
      } catch (err) {
        return { ok: false, error: `新建教学案失败：${describeError(err)}` }
      }
    }
  )

  ipcMain.handle(IPC.compileBook, async (_event, req: CompileBookRequest) => {
    try {
      return { ok: true, value: await compileBookProjects(req) }
    } catch (err) {
      return { ok: false, error: `合订成册失败：${describeError(err)}` }
    }
  })

  ipcMain.handle(IPC.saveExtractedProject, async (_event, req: SaveExtractedProjectRequest) => {
    try {
      return { ok: true, value: await saveExtractedBundle(req) }
    } catch (err) {
      return { ok: false, error: `保存提取文档失败：${describeError(err)}` }
    }
  })

  ipcMain.handle(IPC.readProject, async (_event, filePath: string): Promise<Result<ProjectBundle>> => {
    try {
      return { ok: true, value: await readProjectFile(filePath) }
    } catch (err) {
      return { ok: false, error: `无法读取教学案：${describeError(err)}` }
    }
  })

  ipcMain.handle(IPC.saveProject, async (event, req: SaveRequest): Promise<Result<string | null>> => {
    let target = req.filePath
    if (target === null || req.saveAs) {
      const win = BrowserWindow.fromWebContents(event.sender)
      const options = {
        title: '保存教学案',
        defaultPath:
          req.filePath ??
          join(await dialogDir('project'), `${sanitizeFileName(req.suggestedName)}.${PROJECT_FILE_EXTENSION}`),
        filters: [PROJECT_FILTER]
      }
      const picked = win !== null ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
      if (picked.canceled || picked.filePath === undefined || picked.filePath === '') {
        return { ok: true, value: null }
      }
      target = ensureProjectExtension(picked.filePath)
      await rememberDialogDir('project', target)
    }
    try {
      await writeProjectFile(target, req.bundle, app.getVersion())
      const kbDir = await getKbDir()
      if (isKbFile(target, kbDir)) {
        void refreshKbPaper(extractKbPaperId(target, kbDir) ?? undefined)
      } else {
        await addRecent(target)
      }
      return { ok: true, value: target }
    } catch (err) {
      return { ok: false, error: `保存失败：${describeError(err)}` }
    }
  })
}

async function openAt(filePath: string): Promise<Result<OpenedProject>> {
  try {
    const bundle = await readProjectFile(filePath)
    const isKbPaper = isKbFile(filePath, await getKbDir())
    if (!isKbPaper) await addRecent(filePath)
    return { ok: true, value: { filePath, bundle, ...(isKbPaper ? { isKbPaper: true } : {}) } }
  } catch (err) {
    return { ok: false, error: `无法打开“${basename(filePath)}”：${describeError(err)}` }
  }
}
