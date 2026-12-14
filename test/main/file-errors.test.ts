import { expect, it, vi } from 'vitest'
import { readFile, writeFile } from 'node:fs/promises'
import { createEmptyBundle } from '@core/model/factory'
import { importDocxFiles } from '../../src/main/import-io'
import { exportWord } from '../../src/main/export-io'

vi.mock('electron', () => ({ app: { getAppPath: () => process.cwd(), isPackaged: false } }))
vi.mock('node:fs/promises', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs/promises')>()
  return { ...fs, readFile: vi.fn(fs.readFile), writeFile: vi.fn() }
})

it.each(['EBUSY', 'EPERM', 'EACCES'])('%s 导入和导出分别保留占用文案或原异常', async code => {
  const failure = Object.assign(new Error('原异常'), { code })
  vi.mocked(readFile).mockRejectedValueOnce(failure)
  vi.mocked(writeFile).mockRejectedValueOnce(failure)
  const bundle = createEmptyBundle()
  bundle.project.layout.mathUpright = true
  const importing = expect(importDocxFiles(['题目.docx'])).rejects
  if (code === 'EACCES') await importing.toBe(failure)
  else await importing.toThrow('“题目.docx”正被其他程序占用，请在 Word 中关闭该文档后重试。')
  const exporting = expect(exportWord({ dir: '.', baseName: '题目', variants: ['teacher'], bundle, replacementAssets: {} })).rejects
  if (code === 'EACCES') await exporting.toBe(failure)
  else await exporting.toThrow('“(T)题目.docx”正在 Word 中打开，请先关闭它再导出。')
})
