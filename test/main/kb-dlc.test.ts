import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createEmptyBundle } from '@core/model/factory'
import { writeProjectFile } from '../../src/main/project-io'

let root: string
vi.mock('electron', () => ({
  app: { getPath: () => root, isPackaged: false, addRecentDocument: vi.fn(), getAppPath: () => process.cwd(), getVersion: () => 'test' },
  utilityProcess: { fork: vi.fn() }
}))

const { validateKbDir, isKbFile, extractKbPaperId, resolveKbPaperPath } = await import('../../src/main/kb-dlc')
const lib = await import('../../src/main/library')

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'tp-kb-dlc-'))
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

it('validateKbDir 校验 papers、taxonomy 与打包后的 DLC 运行文件', async () => {
  const kb = join(root, 'kb')
  await mkdir(kb, { recursive: true })
  expect(await validateKbDir(kb)).toContain('papers')
  await mkdir(join(kb, 'papers'), { recursive: true })
  expect(await validateKbDir(kb)).toContain('taxonomy.json')
  await mkdir(join(kb, 'data'), { recursive: true })
  await writeFile(join(kb, 'data', 'taxonomy.json'), '{}')
  expect(await validateKbDir(kb)).toContain('build:dlc')
  await mkdir(join(kb, 'dist', 'web'), { recursive: true })
  await writeFile(join(kb, 'dist', 'server.mjs'), '')
  await writeFile(join(kb, 'dist', 'web', 'index.html'), '')
  expect(await validateKbDir(kb)).toBeNull()
})

it('isKbFile / extractKbPaperId / resolveKbPaperPath 路径边界正确', async () => {
  const kb = join(root, 'kb')
  await mkdir(join(kb, 'papers'), { recursive: true })
  const paper = join(kb, 'papers', 'mock1_2025.tplan')
  await writeFile(paper, '')

  expect(isKbFile(paper, kb)).toBe(true)
  expect(isKbFile(join(root, 'other.tplan'), kb)).toBe(false)
  expect(extractKbPaperId(paper, kb)).toBe('mock1_2025')
  expect(extractKbPaperId(join(kb, 'exports', 'out.tplan'), kb)).toBeNull()
  expect(await resolveKbPaperPath(kb, 'mock1_2025')).toBe(paper)
  await expect(resolveKbPaperPath(kb, '../secret')).rejects.toThrow('无效的试卷编号')
})

it('教学案库列表自动跳过 kbDir 目录及来自 kbDir 的最近打开记录', async () => {
  const libDir = await lib.getLibraryDir()
  const kbDir = join(libDir, '试卷题库', 'shanghai-physics-kb')
  await mkdir(join(kbDir, 'papers'), { recursive: true })
  const kbPaper = join(kbDir, 'papers', 'exam.tplan')
  const normalPaper = join(libDir, '常规教案.tplan')
  const bundle = createEmptyBundle()
  await writeProjectFile(kbPaper, bundle, 'test')
  await writeProjectFile(normalPaper, bundle, 'test')
  await lib.addRecent(kbPaper)
  await lib.setKbDir(kbDir)

  const { items } = await lib.listProjects()
  expect(items.map((i) => i.filePath)).toEqual([normalPaper])
})
