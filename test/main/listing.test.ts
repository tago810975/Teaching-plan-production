import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { describeGroupFiles, listFolder, listSubfolders } from '../../src/main/files'
import { readProjectSummary } from '../../src/main/project-io'
import { mapFileList } from '../../src/main/storage/listing'

let root: string
vi.mock('electron', () => ({ app: { getPath: () => root, isPackaged: false } }))
vi.mock('../../src/main/project-io', async importOriginal => ({
  ...await importOriginal<typeof import('../../src/main/project-io')>(),
  readProjectSummary: vi.fn()
}))
const { getLibraryDir, listProjects } = await import('../../src/main/library')
beforeEach(async () => { root = await mkdtemp(join(tmpdir(), 'tp-listing-')) })
afterEach(async () => {
  vi.resetAllMocks()
  await rm(root, { recursive: true, force: true })
})

it('展开目录树只读目录，保留隐藏规则和中文自然排序，无法读取的目录返回空列表', async () => {
  for (const name of ['第10课', '第2课', '.隐藏', 'node_modules']) await mkdir(join(root, name))
  await writeFile(join(root, '忽略.tplan'), '')
  expect(await listSubfolders(root)).toEqual(['第2课', '第10课'].map(name => ({ name, path: join(root, name) })))
  expect(await listSubfolders(join(root, '失效'))).toEqual([])
  expect(readProjectSummary).not.toHaveBeenCalled()
})

it('三个入口同时读取共用四个名额，保留分组顺序和损坏条目', async () => {
  const dir = await getLibraryDir()
  const files = Array.from({ length: 20 }, (_, i) => join(dir, i + '.tplan'))
  await Promise.all(files.map(path => writeFile(path, '')))
  let active = 0
  let peak = 0
  vi.mocked(readProjectSummary).mockImplementation(async path => {
    active++
    peak = Math.max(active, peak)
    await setImmediate()
    active--
    if (path === files[4]) throw new Error('损坏')
    return { title: path, questionCount: 1, createdAt: '', updatedAt: '' }
  })
  const paths = files.slice().reverse()
  const [library, folder, group] = await Promise.all([listProjects(), listFolder(dir), describeGroupFiles(paths, dir)])
  expect(peak).toBe(4)
  expect(active).toBe(0)
  expect(readProjectSummary).toHaveBeenCalledTimes(60)
  expect(group.map(item => item.filePath)).toEqual(paths)
  expect(group.find(item => item.filePath === files[4])).toMatchObject({ status: 'error', error: '损坏' })
  expect(folder.entries.find(entry => entry.path === files[4])?.error).toBe('损坏')
  expect(library.items.find(item => item.filePath === files[4])).toMatchObject({ status: 'error', error: '损坏' })
})

it('某批读取失败也释放名额，后续批次可继续', async () => {
  const ids = [1, 2, 3, 4]
  await expect(mapFileList(ids, async () => { throw new Error('失败') })).rejects.toThrow('失败')
  expect(await mapFileList(ids, async i => i)).toEqual(ids)
  expect(await mapFileList([], async () => 1)).toEqual([])
})
