import { mkdtemp, readFile, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import JSZip from 'jszip'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createEmptyBundle } from '@core/model/factory'
import { createAsset, decodeSummary, encodeBundle } from '@core/project-file/codec'
import { describeGroupFiles, listFolder } from '../../src/main/files'
import { readProjectFile, readProjectSummary, writeProjectFile } from '../../src/main/project-io'
import { writeAtomic } from '../../src/main/storage/atomic-file'

vi.mock('@core/project-file/codec', { spy: true })
let dir: string
let file: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'tp-project-'))
  file = join(dir, '工程.tplan')
})
afterEach(async () => {
  vi.clearAllMocks()
  await rm(dir, { recursive: true, force: true })
})

it('目录、分组与并发请求共用解析，调用者修改副本不影响缓存', async () => {
  const bundle = createEmptyBundle()
  await writeProjectFile(file, bundle, 'test')
  const [first] = await Promise.all([readProjectSummary(file), readProjectSummary(file)])
  first.title = '修改副本'
  expect((await listFolder(dir)).entries[0]?.summary?.title).toBe(bundle.project.meta.title)
  expect((await describeGroupFiles([file], dir))[0]).toMatchObject({ summary: { title: bundle.project.meta.title } })
  expect(decodeSummary).toHaveBeenCalledTimes(1)
  bundle.project.meta.title = '保存后'
  await writeProjectFile(file, bundle, 'test')
  expect((await readProjectSummary(file)).title).toBe('保存后')
  expect(decodeSummary).toHaveBeenCalledTimes(2)
})

it('外部修改、删除、损坏与恢复不会返回旧摘要，临时失败可以重试', async () => {
  const bundle = createEmptyBundle()
  await writeProjectFile(file, bundle, 'test')
  vi.mocked(decodeSummary).mockRejectedValueOnce(new Error('临时错误'))
  await expect(readProjectSummary(file)).rejects.toThrow('临时错误')
  await readProjectSummary(file)
  const old = await stat(file)
  bundle.project.meta.title = '外部保存的新标题'
  await writeFile(file, await encodeBundle(bundle, { appVersion: 'test' }))
  await utimes(file, old.atime, old.mtime)
  expect((await readProjectSummary(file)).title).toBe('外部保存的新标题')
  await writeFile(file, 'bad')
  await expect(readProjectSummary(file)).rejects.toThrow('文件已损坏')
  await rm(file)
  await expect(readProjectSummary(file)).rejects.toMatchObject({ code: 'ENOENT' })
  await writeProjectFile(file, bundle, 'test')
  expect((await readProjectSummary(file)).title).toBe('外部保存的新标题')
})

it('大图和非零偏移的图片按原区间保存，保留首项、压缩方式与工程内容', async () => {
  const bundle = createEmptyBundle()
  const data = new Uint8Array(3 * 1024 * 1024 + 20).fill(51)
  const image = await createAsset(data.subarray(3, data.length - 5), 'image/png')
  bundle.project.header.logo = { assetId: image.id, widthEmu: 10, heightEmu: 20 }
  bundle.assets[image.id] = image
  await writeProjectFile(file, bundle, 'test')
  const bytes = await readFile(file)
  expect(bytes.readUInt16LE(8)).toBe(0)
  expect(bytes.toString('utf8', 30, 38)).toBe('mimetype')
  const zip = await JSZip.loadAsync(bytes, { checkCRC32: true })
  expect(Object.keys(zip.files)).toEqual(['mimetype', 'manifest.json', 'project.json', 'assets/', 'assets/' + image.id + '.png'])
  const restored = await readProjectFile(file)
  expect(restored.project).toEqual(bundle.project)
  expect(Buffer.from(restored.assets[image.id]!.data).equals(image.data)).toBe(true)
  expect(await readdir(dir)).toEqual(['工程.tplan'])
})

it('流在写入中途失败时保留原文件，清理临时文件并允许再次写入', async () => {
  await writeFile(file, '原文件')
  async function* broken() {
    yield Buffer.from('未完成')
    throw new Error('中途失败')
  }
  await expect(writeAtomic(file, Readable.from(broken()))).rejects.toThrow('中途失败')
  expect(await readFile(file, 'utf8')).toBe('原文件')
  expect(await readdir(dir)).toEqual(['工程.tplan'])
  await writeAtomic(file, Readable.from([Buffer.from('新文件')]))
  expect(await readFile(file, 'utf8')).toBe('新文件')
})
