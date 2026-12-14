import { ProjectFileError } from '@core/project-file/codec'
import { DocxReadError } from '@core/import/docx-reader'
import { DocxExportError } from '@core/export/docx-writer'
import { errorMessage } from '../errors'

export function describeError(err: unknown): string {
  if (err instanceof ProjectFileError || err instanceof DocxReadError || err instanceof DocxExportError) return err.message
  const code = (err as NodeJS.ErrnoException | undefined)?.code
  switch (code) {
    case 'ENOENT':
      return '文件不存在，可能已被移动或删除。'
    case 'EACCES':
    case 'EPERM':
      return '没有访问该文件的权限，或文件正被其他程序占用。'
    case 'ENOSPC':
      return '磁盘空间不足。'
    default:
      return errorMessage(err)
  }
}
