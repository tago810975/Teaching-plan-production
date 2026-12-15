import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { extractPresetLayout, getPreset, layoutFromPreset } from '@core/presets'

let root: string
vi.mock('electron', () => ({
  app: { getPath: () => root, isPackaged: false, addRecentDocument: vi.fn() }
}))
vi.mock('node:fs/promises', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs/promises')>()
  return { ...fs, rename: vi.fn(fs.rename), readFile: vi.fn(fs.readFile) }
})
const lib = await import('../../src/main/library')
const { rememberDialogDir, rememberExportDir, defaultExportDir } = await import('../../src/main/dialog-dirs')
const settingsPath = () => join(root, 'settings.json')
beforeEach(async () => { root = await mkdtemp(join(tmpdir(), 'tp-storage-')) })
afterEach(async () => {
  vi.clearAllMocks()
  await rm(root, { recursive: true, force: true })
})

it('同时保存多个字段、预设和对话框位置，保留未知字段', async () => {
  await writeFile(settingsPath(), '{"extra":42}')
  const a = join(root, 'a')
  const b = join(root, 'b')
  await mkdir(a)
  await mkdir(b)
  const layout = (id: string) => {
    const preset = getPreset(id)
    return extractPresetLayout(layoutFromPreset(preset), preset)
  }
  await Promise.all([
    lib.setExportPointsDefault(true), lib.setMathUpright(false), lib.setLibraryDir(a),
    lib.setBuiltinPresetOverride('lesson-v1', layout('lesson-v1')),
    lib.setBuiltinPresetOverride('typesummary-v1', layout('typesummary-v1')),
    rememberDialogDir('word', a, false), rememberDialogDir('image', b, false),
    rememberExportDir('a.tplan', a), rememberExportDir('b.tplan', b)
  ])
  expect(JSON.parse(await readFile(settingsPath(), 'utf8'))).toMatchObject({
    extra: 42, mathUpright: false, exportPointsByDefault: true, libraryDir: a,
    dialogDirs: { word: a, image: b, export: b }, exportDirs: { 'a.tplan': a, 'b.tplan': b }
  })
  expect(await defaultExportDir('a.tplan')).toBe(a)
  expect(Object.keys(await lib.getBuiltinPresetOverrides()).sort()).toEqual(['lesson-v1', 'typesummary-v1'])
  await Promise.all([lib.clearBuiltinPresetOverride('lesson-v1'), lib.clearBuiltinPresetOverride('typesummary-v1')])
  expect(await lib.readSettingsField('builtinPresetOverrides')).toBeUndefined()
})

it('分组改名和移除基于前一项的结果，不覆盖彼此', async () => {
  const files = ['a.tplan', 'b.tplan'].map(f => join(root, f))
  const renamed = join(root, 'new.tplan')
  await lib.setHomeOrganization({ docGroups: [{ id: 'g', name: '组', files }] })
  await Promise.all([lib.renameInHomeOrganization(files[0]!, renamed), lib.removeFromHomeOrganization(files[1]!)])
  expect((await lib.getHomeOrganization()).docGroups[0]?.files).toEqual([renamed])
})

it('最近记录按请求顺序去重、截断、改名和删除', async () => {
  const paths = Array.from({ length: 32 }, (_, i) => join(root, i + '.tplan'))
  await Promise.all(paths.map(path => lib.addRecent(path)))
  const recent = async () => (JSON.parse(await readFile(join(root, 'recent.json'), 'utf8')) as {filePath: string}[]).map(e => e.filePath)
  expect(await recent()).toEqual(paths.slice(2).reverse())
  await Promise.all([lib.renameRecent(paths[31]!, 'new.tplan'), lib.removeRecent(paths[30]!), lib.addRecent(paths[3]!)])
  expect(await recent()).toEqual([paths[3], 'new.tplan', ...paths.slice(4, 30).reverse(), paths[2]])
})

it('替换失败保留原文件，清理临时文件，队列中的下一次写入仍可成功', async () => {
  await writeFile(settingsPath(), '{"extra":42}')
  vi.mocked(rename).mockRejectedValueOnce(Object.assign(new Error('写入失败'), { code: 'ENOSPC' }))
  const failed = lib.setMathUpright(false)
  const next = lib.setExportPointsDefault(true)
  await expect(failed).rejects.toThrow('写入失败')
  await next
  expect(JSON.parse(await readFile(settingsPath(), 'utf8'))).toEqual({ extra: 42, exportPointsByDefault: true })
  expect(await readdir(root)).toEqual(['settings.json'])
})

it('临时读失败不能把已有配置覆盖为空配置', async () => {
  await writeFile(settingsPath(), '{"extra":42}')
  vi.mocked(readFile).mockRejectedValueOnce(Object.assign(new Error('暂不可读'), { code: 'EACCES' }))
  await expect(lib.setMathUpright(false)).rejects.toThrow('暂不可读')
  expect(await readFile(settingsPath(), 'utf8')).toBe('{"extra":42}')
})

it('Word 新建默认生成位置默认为教学案库，可切换为同目录并拒绝非法值', async () => {
  expect(await lib.getDocxCreateDirMode()).toBe('library')
  await lib.setDocxCreateDirMode('same-dir')
  expect(await lib.getDocxCreateDirMode()).toBe('same-dir')
  await lib.setDocxCreateDirMode('invalid' as unknown as 'library')
  expect(await lib.getDocxCreateDirMode()).toBe('library')
})
