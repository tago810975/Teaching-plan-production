import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createEmptyBundle } from '@core/model/factory'
import { writeProjectFile } from '../../src/main/project-io'
import { listFolder } from '../../src/main/files'

let root: string
vi.mock('electron', () => ({
  app: { getPath: () => root, isPackaged: false, addRecentDocument: vi.fn(), getAppPath: () => process.cwd(), getVersion: () => 'test' }
}))
const lib = await import('../../src/main/library')
const { loadUserTemplates } = await import('../../src/main/user-templates')
beforeEach(async () => { root = await mkdtemp(join(tmpdir(), 'tp-library-')) })
afterEach(async () => { await rm(root, { recursive: true, force: true }) })

it('教学案库只扫描两层子目录，跳过模板和隐藏项，合并最近记录并标明缺失与损坏', async () => {
  const dir = await lib.getLibraryDir()
  const nested = join(dir, '班级', '第一章')
  const sibling = join(root, '教学案副本')
  for (const folder of [join(nested, '更深'), join(dir, '模板'), join(dir, '.忽略'), sibling]) {
    await mkdir(folder, { recursive: true })
    await writeFile(join(folder, '不应扫描.tplan'), '')
  }
  const good = join(nested, '题目2.tplan')
  const bad = join(nested, '题目10.tplan')
  const missing = join(sibling, '丢失.tplan')
  const bundle = createEmptyBundle()
  bundle.project.meta.title = '专题'
  await writeProjectFile(good, bundle, 'test')
  await writeFile(bad, 'broken')
  await lib.addRecent(missing)
  await lib.addRecent(good)
  await lib.addRecent(good)
  const { items } = await lib.listProjects()
  expect(items).toHaveLength(3)
  const find = (path: string) => items.find(i => i.filePath === path)!
  expect(find(good)).toMatchObject({ status: 'ok', inLibrary: true, openedAt: expect.any(String), summary: { title: '专题', questionCount: 0 } })
  expect(find(missing)).toMatchObject({ status: 'missing', inLibrary: false })
  expect(find(bad)).toMatchObject({ status: 'error', error: '文件已损坏，或不是教学案工程文件。' })
  const group = await lib.listGroupFiles([missing, bad, good])
  expect(group.map(i => i.status)).toEqual(['missing', 'error', 'ok'])
  const { entries } = await listFolder(nested)
  expect(entries.map(i => i.name)).toEqual(['更深', '题目2.tplan', '题目10.tplan'])
  expect(entries[1]!.summary).toEqual(find(good).summary)
  expect(entries[2]!.error).toEqual(find(bad).error)
  expect(group[2]!.summary).toEqual(find(good).summary)
  expect(group[1]!.error).toEqual(find(bad).error)
})

it('损坏的设置回退默认值，更新单项保留未知字段，最近记录去重', async () => {
  const path = join(root, 'settings.json')
  await writeFile(path, '{')
  expect(await lib.getMathUpright()).toBe(true)
  expect(await lib.getExportPointsDefault()).toBe(false)
  await lib.writeSettingsField('extra', { value: 1 })
  await lib.setMathUpright(false)
  await lib.setExportPointsDefault(true)
  expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({ extra: { value: 1 }, mathUpright: false, exportPointsByDefault: true })
  const file = join(root, 'File.tplan')
  await lib.addRecent(file)
  await lib.addRecent(file)
  await lib.addRecent(join(root, 'file.tplan'))
  expect(JSON.parse(await readFile(join(root, 'recent.json'), 'utf8'))).toHaveLength(process.platform === 'win32' ? 1 : 2)
})

it('用户模板区分缺失和损坏的 JSON，内置模板仍可新建并读取摘要', async () => {
  const dir = await lib.getLibraryDir()
  for (const name of ['empty', 'invalid']) await mkdir(join(dir, '模板', name), { recursive: true })
  await writeFile(join(dir, '模板', 'invalid', 'preset.json'), '{')
  const catalog = await loadUserTemplates()
  expect(catalog.problems).toMatchObject([{ message: '缺少 preset.json' }, { message: expect.stringContaining('不是有效的 JSON') }])
  const created = await lib.createProject('样例', null, 'physics-default')
  expect((await lib.listProjects()).items).toMatchObject([{ filePath: created.filePath, summary: { title: '样例' } }])
})
