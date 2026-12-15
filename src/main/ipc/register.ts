import { registerWindowIpc, type WindowHooks } from './window'
import { registerProjectIpc } from './project'
import { registerLibraryIpc } from './library'
import { registerSettingsIpc } from './settings'
import { registerImportIpc } from './import'
import { registerExportIpc } from './export'
import { registerTemplatesIpc } from './templates'
import { registerFilesIpc } from './files'
import { registerKbIpc } from './kb'

/** 应用就绪后注册一次，重建窗口时复用。 */
export function registerIpc(hooks: WindowHooks): void {
  registerWindowIpc(hooks)
  registerProjectIpc()
  registerLibraryIpc()
  registerSettingsIpc()
  registerImportIpc()
  registerExportIpc()
  registerTemplatesIpc()
  registerFilesIpc()
  registerKbIpc()
}
