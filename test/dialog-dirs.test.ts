import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const root = mkdtempSync(join(tmpdir(), 'tp-dialog-'))
const paths: Record<string, string> = {}
for (const name of ['userData', 'documents', 'downloads', 'desktop']) {
  paths[name] = join(root, name)
  mkdirSync(paths[name]!, { recursive: true })
}
vi.mock('electron', () => ({ app: { getPath: (name: string) => paths[name], isPackaged: false } }))

const { defaultExportDir, dialogDir, rememberDialogDir, rememberExportDir } = await import('../src/main/dialog-dirs')

const dir = (name: string): string => {
  const d = join(root, name)
  mkdirSync(d, { recursive: true })
  return d
}

describe('文件对话框默认位置', () => {
  beforeEach(() => {
    rmSync(join(paths['userData']!, 'settings.json'), { force: true })
  })
  afterAll(() => rmSync(root, { recursive: true, force: true }))

  it('没有记录时：教学案为教学案库，Word 与图片为“下载”，模板为桌面', async () => {
    expect(await dialogDir('project')).toBe(join(paths['documents']!, '教学案'))
    expect(await dialogDir('word')).toBe(paths['downloads'])
    expect(await dialogDir('image')).toBe(paths['downloads'])
    expect(await dialogDir('template')).toBe(paths['desktop'])
  })

  it('记住上次的文件夹（各类分开）；Word 与图片没有记录时互相借用', async () => {
    const qs = dir('题目')
    await rememberDialogDir('word', join(qs, '第一章.docx'))
    expect(await dialogDir('word')).toBe(qs)
    expect(await dialogDir('image')).toBe(qs)
    const shots = dir('截图')
    await rememberDialogDir('image', join(shots, 'a.png'))
    expect(await dialogDir('image')).toBe(shots)
    expect(await dialogDir('word')).toBe(qs)
    expect(await dialogDir('project')).toBe(join(paths['documents']!, '教学案'))
  })

  it('记住的文件夹已不存在时往后退', async () => {
    const gone = dir('U盘')
    await rememberDialogDir('template', join(gone, 't.zip'))
    rmSync(gone, { recursive: true })
    expect(await dialogDir('template')).toBe(paths['desktop'])
  })

  it('导出 Word：这份教学案上次导出的文件夹，没有时为教学案所在文件夹；未保存的用上次导出的文件夹', async () => {
    const projDir = dir('工程')
    const proj = join(projDir, '动态圆.tplan')
    expect(await defaultExportDir(proj)).toBe(projDir)
    const out = dir('打印')
    await rememberExportDir(proj, out)
    expect(await defaultExportDir(proj)).toBe(out)
    expect(await defaultExportDir(join(projDir, '其他.tplan'))).toBe(projDir)
    expect(await defaultExportDir(null)).toBe(out)
  })
})
