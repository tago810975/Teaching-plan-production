import { BrowserWindow, ipcMain } from 'electron'
import { IPC } from '@shared/ipc'
import { isThemeId, themeInfo } from '@shared/themes'
import {
  getDefaultPresetId,
  getDocxCreateDirMode,
  getExportPointsDefault,
  getMathUpright,
  setMathUpright,
  setExportPointsDefault,
  getTheme,
  setTheme,
  getThemeEffectsOff,
  setThemeEffectsOff,
  getShortcuts,
  setShortcuts,
  getDefaultPreviewZoom,
  setDefaultPreviewZoom,
  getOptionStopSchemes,
  setDefaultPresetId,
  setDocxCreateDirMode,
  setOptionStopSchemes
} from '../library'

export function registerSettingsIpc(): void {
  ipcMain.handle(IPC.getDefaultPreset, () => getDefaultPresetId())
  ipcMain.handle(IPC.setDefaultPreset, (_event, presetId: string) => setDefaultPresetId(presetId))
  ipcMain.handle(IPC.getDocxCreateDirMode, () => getDocxCreateDirMode())
  ipcMain.handle(IPC.setDocxCreateDirMode, (_event, mode: unknown) => setDocxCreateDirMode(mode))
  ipcMain.handle(IPC.getOptionStopSchemes, () => getOptionStopSchemes())
  ipcMain.handle(IPC.setOptionStopSchemes, (_event, schemes: unknown) => setOptionStopSchemes(schemes))

  ipcMain.handle(IPC.getExportPointsDefault, () => getExportPointsDefault())
  ipcMain.handle(IPC.getMathUpright, () => getMathUpright())
  ipcMain.handle(IPC.setMathUpright, (_event, on: boolean) => setMathUpright(on === true))
  ipcMain.handle(IPC.setExportPointsDefault, (_event, on: boolean) => setExportPointsDefault(on === true))
  ipcMain.handle(IPC.getTheme, () => getTheme())
  ipcMain.handle(IPC.setTheme, async (event, id: unknown) => {
    if (!isThemeId(id)) return
    await setTheme(id)
    BrowserWindow.fromWebContents(event.sender)?.setBackgroundColor(themeInfo(id).windowBackground)
  })
  ipcMain.handle(IPC.getThemeEffectsOff, () => getThemeEffectsOff())
  ipcMain.handle(IPC.setThemeEffectsOff, (_event, value: unknown) => setThemeEffectsOff(value))
  ipcMain.handle(IPC.getShortcuts, () => getShortcuts())
  ipcMain.handle(IPC.setShortcuts, (_event, shortcuts: unknown) => setShortcuts(shortcuts))
  ipcMain.handle(IPC.getDefaultPreviewZoom, () => getDefaultPreviewZoom())
  ipcMain.handle(IPC.setDefaultPreviewZoom, (_event, factor: unknown) => setDefaultPreviewZoom(factor))
}
