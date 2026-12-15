/**
 * 预加载脚本：在隔离环境中把有限的 API 暴露给渲染进程（window.api）。
 * 渲染进程无法直接使用 Node 或 Electron 的能力。
 */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC, type AnalysisResultEvent, type MenuCommand, type PdfLoadBundlePayload, type PdfRenderJob, type RendererApi, type SavePresetLayoutRequest, type SearchResultEvent } from '@shared/ipc'
import type { ProjectBundle } from '@core/model/types'

function subscribe<T extends unknown[]>(
  channel: string,
  handler: (...args: T) => void
): () => void {
  const listener = (_event: IpcRendererEvent, ...args: unknown[]): void => handler(...(args as T))
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.removeListener(channel, listener)
  }
}

const api: RendererApi = {
  getAppInfo: () => ipcRenderer.invoke(IPC.getAppInfo),
  openMoanImport: () => ipcRenderer.send(IPC.openMoanImport),
  getTemplateDefaults: (templateId, presetId) => ipcRenderer.invoke(IPC.getTemplateDefaults, templateId, presetId),
  listTemplates: () => ipcRenderer.invoke(IPC.listTemplates),
  reloadTemplates: () => ipcRenderer.invoke(IPC.reloadTemplates),
  importTemplate: () => ipcRenderer.invoke(IPC.importTemplate),
  exportTemplate: (presetId) => ipcRenderer.invoke(IPC.exportTemplate, presetId),
  duplicateTemplate: (presetId) => ipcRenderer.invoke(IPC.duplicateTemplate, presetId),
  deleteTemplate: (presetId) => ipcRenderer.invoke(IPC.deleteTemplate, presetId),
  savePresetLayout: (req: SavePresetLayoutRequest) => ipcRenderer.invoke(IPC.savePresetLayout, req),
  openProject: () => ipcRenderer.invoke(IPC.openProject),
  openProjectAt: (filePath) => ipcRenderer.invoke(IPC.openProjectAt, filePath),
  listProjects: () => ipcRenderer.invoke(IPC.listProjects),
  chooseLibraryDir: () => ipcRenderer.invoke(IPC.chooseLibraryDir),
  chooseFolder: (defaultPath, title) => ipcRenderer.invoke(IPC.chooseFolder, defaultPath, title),
  getHomeOrganization: () => ipcRenderer.invoke(IPC.getHomeOrganization),
  setHomeOrganization: (org) => ipcRenderer.invoke(IPC.setHomeOrganization, org),
  listGroupFiles: (filePaths) => ipcRenderer.invoke(IPC.listGroupFiles, filePaths),
  pickImages: (multiple, title) => ipcRenderer.invoke(IPC.pickImages, multiple, title),
  createProject: (request) => ipcRenderer.invoke(IPC.createProject, request),
  compileBook: (request) => ipcRenderer.invoke(IPC.compileBook, request),
  saveExtractedProject: (request) => ipcRenderer.invoke(IPC.saveExtractedProject, request),
  removeRecent: (filePath) => ipcRenderer.invoke(IPC.removeRecent, filePath),
  revealInFolder: (filePath) => ipcRenderer.send(IPC.revealInFolder, filePath),
  importDocx: (presetId, asKnowledge) => ipcRenderer.invoke(IPC.importDocx, presetId, asKnowledge === true),
  createFromDocx: (templateId, presetId, target) => ipcRenderer.invoke(IPC.createFromDocx, templateId, presetId, target),
  getDefaultPreset: () => ipcRenderer.invoke(IPC.getDefaultPreset),
  setDefaultPreset: (presetId) => ipcRenderer.invoke(IPC.setDefaultPreset, presetId),
  getDocxCreateDirMode: () => ipcRenderer.invoke(IPC.getDocxCreateDirMode),
  setDocxCreateDirMode: (mode) => ipcRenderer.invoke(IPC.setDocxCreateDirMode, mode),
  getOptionStopSchemes: () => ipcRenderer.invoke(IPC.getOptionStopSchemes),
  getLocalPlaces: () => ipcRenderer.invoke(IPC.getLocalPlaces),
  listFolder: (dir) => ipcRenderer.invoke(IPC.listFolder, dir),
  listSubfolders: (dir) => ipcRenderer.invoke(IPC.listSubfolders, dir),
  renameFile: (filePath, newStem) => ipcRenderer.invoke(IPC.renameFile, filePath, newStem),
  trashFile: (filePath) => ipcRenderer.invoke(IPC.trashFile, filePath),
  readProject: (filePath) => ipcRenderer.invoke(IPC.readProject, filePath),
  createFromDocxAt: (filePath, templateId, presetId, target) =>
    ipcRenderer.invoke(IPC.createFromDocxAt, filePath, templateId, presetId, target),
  setOptionStopSchemes: (schemes) => ipcRenderer.invoke(IPC.setOptionStopSchemes, schemes),
  defaultExportDir: (projectPath) => ipcRenderer.invoke(IPC.defaultExportDir, projectPath),
  exportCheck: (dir, baseName, variants, points, formats) => ipcRenderer.invoke(IPC.exportCheck, dir, baseName, variants, points, formats),
  getExportPointsDefault: () => ipcRenderer.invoke(IPC.getExportPointsDefault),
  getMathUpright: () => ipcRenderer.invoke(IPC.getMathUpright),
  workbuddyStatus: () => ipcRenderer.invoke(IPC.workbuddyStatus),
  workbuddyConnect: (client) => ipcRenderer.invoke(IPC.workbuddyConnect, client),
  workbuddyDisconnect: (client) => ipcRenderer.invoke(IPC.workbuddyDisconnect, client),
  workbuddyStart: (input) => ipcRenderer.invoke(IPC.workbuddyStart, input),
  workbuddyUpdate: (taskId, figureCount) => ipcRenderer.invoke(IPC.workbuddyUpdate, taskId, figureCount),
  workbuddyCancel: (taskId) => ipcRenderer.invoke(IPC.workbuddyCancel, taskId),
  onWorkbuddyResult: (handler) => subscribe<[{ taskId: string; text: string }]>(IPC.workbuddyResult, handler),
  workbuddyRedrawStart: (figures) => ipcRenderer.invoke(IPC.workbuddyRedrawStart, figures),
  workbuddyRedrawCancel: (taskId) => ipcRenderer.invoke(IPC.workbuddyRedrawCancel, taskId),
  onWorkbuddyRedrawResult: (handler) => subscribe<[{ taskId: string; figure: number; svg: string }]>(IPC.workbuddyRedrawResult, handler),
  workbuddySearchStart: (input) => ipcRenderer.invoke(IPC.workbuddySearchStart, input),
  workbuddySearchCancel: (taskId) => ipcRenderer.invoke(IPC.workbuddySearchCancel, taskId),
  onWorkbuddySearchResult: (handler) => subscribe<[SearchResultEvent]>(IPC.workbuddySearchResult, handler),
  workbuddyAnalysisStart: (input) => ipcRenderer.invoke(IPC.workbuddyAnalysisStart, input),
  workbuddyAnalysisCancel: (taskId) => ipcRenderer.invoke(IPC.workbuddyAnalysisCancel, taskId),
  onWorkbuddyAnalysisResult: (handler) => subscribe<[AnalysisResultEvent]>(IPC.workbuddyAnalysisResult, handler),
  setMathUpright: (on) => ipcRenderer.invoke(IPC.setMathUpright, on),
  setExportPointsDefault: (on) => ipcRenderer.invoke(IPC.setExportPointsDefault, on),
  getTheme: () => ipcRenderer.invoke(IPC.getTheme),
  setTheme: (id) => ipcRenderer.invoke(IPC.setTheme, id),
  getThemeEffectsOff: () => ipcRenderer.invoke(IPC.getThemeEffectsOff),
  setThemeEffectsOff: (value) => ipcRenderer.invoke(IPC.setThemeEffectsOff, value),
  getShortcuts: () => ipcRenderer.invoke(IPC.getShortcuts),
  setShortcuts: (shortcuts) => ipcRenderer.invoke(IPC.setShortcuts, shortcuts),
  getDefaultPreviewZoom: () => ipcRenderer.invoke(IPC.getDefaultPreviewZoom),
  setDefaultPreviewZoom: (factor) => ipcRenderer.invoke(IPC.setDefaultPreviewZoom, factor),
  exportWord: (request) => ipcRenderer.invoke(IPC.exportWord, request),
  exportPdf: (request) => ipcRenderer.invoke(IPC.exportPdf, request),
  warmPdfPrinter: () => ipcRenderer.send(IPC.warmPdfPrinter),
  notifyPdfPrintReady: () => ipcRenderer.send(IPC.pdfPrintReady),
  notifyPdfRenderDone: (jobId) => ipcRenderer.send(IPC.pdfRenderDone, jobId),
  notifyPdfRenderError: (jobId, error) => ipcRenderer.send(IPC.pdfRenderError, jobId, error),
  onPdfLoadBundle: (handler) => subscribe<[PdfLoadBundlePayload]>(IPC.pdfLoadBundle, handler),
  onPdfRenderJob: (handler) => subscribe<[PdfRenderJob]>(IPC.pdfRenderJob, handler),
  onPdfClearJob: (handler) => subscribe<[]>(IPC.pdfClearJob, handler),
  openPath: (path) => ipcRenderer.invoke(IPC.openPath, path),
  saveProject: (request) => ipcRenderer.invoke(IPC.saveProject, request),
  getStartupFile: () => ipcRenderer.invoke(IPC.getStartupFile),
  setWindowState: (state) => ipcRenderer.send(IPC.setWindowState, state),
  confirmClose: () => ipcRenderer.send(IPC.confirmClose),
  askSaveChanges: (title) => ipcRenderer.invoke(IPC.askSaveChanges, title),
  onMenuCommand: (handler) => subscribe<[MenuCommand]>(IPC.menuCommand, handler),
  onSaveBeforeClose: (handler) => subscribe<[]>(IPC.saveBeforeClose, handler),
  onOpenFileRequest: (handler) => subscribe<[string]>(IPC.openFileRequest, handler),
  kbGetStatus: () => ipcRenderer.invoke(IPC.kbGetStatus),
  kbChooseDir: () => ipcRenderer.invoke(IPC.kbChooseDir),
  kbClearDir: () => ipcRenderer.invoke(IPC.kbClearDir),
  kbEnsureStarted: () => ipcRenderer.invoke(IPC.kbEnsureStarted),
  kbGetOverview: (forceRefresh) => ipcRenderer.invoke(IPC.kbGetOverview, forceRefresh),
  kbPaperPath: (paperId) => ipcRenderer.invoke(IPC.kbPaperPath, paperId),
  kbRefreshPaper: (paperId) => ipcRenderer.invoke(IPC.kbRefreshPaper, paperId)
}

contextBridge.exposeInMainWorld('api', api)
