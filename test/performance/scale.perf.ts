import { copyFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { afterAll, expect, it, vi } from 'vitest'
import { buildDocument } from '@core/document/build'
import { createEmptyBundle, createQuestion, para } from '@core/model/factory'
import { createAsset } from '@core/project-file/codec'
import { listFolder } from '../../src/main/files'
import { readProjectFile, writeProjectFile } from '../../src/main/project-io'
import { importDocxFiles } from '../../src/main/import-io'
import { closeWordWorker, setWordWorkerPath } from '../../src/main/word-reader'
import { exportWord } from '../../src/main/export-io'

vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => process.cwd() } }))

const root = await mkdtemp(join(tmpdir(), 'tp-scale-'))
afterAll(() => rm(root, { recursive: true, force: true }))
const MiB = 1024 * 1024
const worker = process.env.TP_BENCH_WORD_WORKER
if (worker) {
  setWordWorkerPath(worker)
  afterAll(closeWordWorker)
}

// 单次操作的采样峰值，包含事件循环恢复后的最后一次采样。同步计算期间无法采样 RSS。
async function measure<T>(name: string, run: () => Promise<T>): Promise<T> {
  global.gc?.()
  const initial = process.memoryUsage()
  const start = performance.now()
  let last = start, peak = initial.rss, buffers = initial.arrayBuffers, gap = 0
  function sample() {
    const now = performance.now()
    gap = Math.max(gap, now - last)
    last = now
    const memory = process.memoryUsage()
    peak = Math.max(peak, memory.rss)
    buffers = Math.max(buffers, memory.arrayBuffers)
  }
  const timer = setInterval(sample, 10)
  try {
    const value = await run()
    sample()
    console.info(name, 'ms', (last - start).toFixed(1), 'RSS增量MiB', ((peak - initial.rss) / MiB).toFixed(1),
      '缓冲区增量MiB', ((buffers - initial.arrayBuffers) / MiB).toFixed(1), '最大间隔ms', gap.toFixed(1))
    return value
  } finally {
    clearInterval(timer)
  }
}

function questions(n: number) {
  const bundle = createEmptyBundle()
  bundle.project.layout.mathUpright = false
  for (let i = 1; i <= n; i++) {
    const stem = para('计算第' + i + '组数据中的速度。')
    stem.inlines.push({ type: 'math', latex: 'v=\\frac{s}{t}' })
    const question = createQuestion({ stem: [stem], answer: [para('略')], analysis: [para('代入数据求解。')] })
    bundle.project.blocks.push({ id: 'q' + i, type: 'question', question })
  }
  return bundle
}

it.each([100, 500, 1000])('含图工程列表 %i', async n => {
  const source = 'reference/samples/2026秋季高二物理敏思_动态圆专题/教案_T_动态圆专题.docx'
  const { blocks, assets } = await importDocxFiles([source])
  const { project } = createEmptyBundle()
  project.blocks = blocks
  const dir = await mkdtemp(join(root, 'list-'))
  try {
    const file = join(dir, '0.tplan')
    await writeProjectFile(file, { project, assets }, 'benchmark')
    for (let i = 1; i < n; i++) await copyFile(file, join(dir, i + '.tplan'))
    for (const pass of ['首次', '刷新']) {
      const { entries } = await measure('列表' + n + pass, () => listFolder(dir))
      expect(entries.filter(e => e.summary?.questionCount === 20)).toHaveLength(n)
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

it.each([10, 50, 200])('工程保存 %i MiB', async size => {
  const bundle = createEmptyBundle()
  const file = join(root, size + '.tplan')
  const data = new Uint8Array(size * MiB).fill(42)
  const asset = await createAsset(data, 'image/png')
  bundle.assets[asset.id] = asset
  bundle.project.header.logo = { assetId: asset.id, widthEmu: 100, heightEmu: 100 }
  await measure('保存' + size, () => writeProjectFile(file, bundle, 'benchmark'))
  const restored = await readProjectFile(file)
  const saved = restored.assets[asset.id]!
  expect(saved.data.byteLength).toBe(data.byteLength)
  expect((await createAsset(saved.data, saved.mime)).id).toBe(asset.id)
})

it.each([50, 200, 500])('Word 双版导出与教师版导入 %i', async n => {
  const bundle = questions(n)
  const { files } = await measure('双版Word' + n, () => exportWord({
    bundle, variants: ['teacher', 'student'], dir: root, baseName: '试题' + n, replacementAssets: {}
  }))
  expect(files).toHaveLength(2)
  console.info('后台线程入口', worker ?? '未启用')
  const result = await measure('导入' + n, () => importDocxFiles([files[0]!]))
  expect(result.report.questionCount).toBe(n)
  if (n === 500) {
    for (let i = 1; i <= 3; i++) {
      const next = await measure('连续导入500-' + i, () => importDocxFiles([files[0]!]))
      expect(next.report).toEqual(result.report)
    }
    closeWordWorker()
  }
})

it.each([100, 500, 1000])('双版排版 %i', async n => {
  const { project } = questions(n)
  const render = () => [buildDocument(project, 'teacher'), buildDocument(project, 'student')]
  render()
  const times = []
  for (let i = 0; i < 11; i++) {
    const start = performance.now()
    const docs = render()
    times.push(performance.now() - start)
    expect(docs.every(d => d.paragraphs.length >= n)).toBe(true)
  }
  console.info('双版排版' + n, '中位数ms', times.sort((a, b) => a - b)[5]!.toFixed(2))
})

it('连续打开及双版导出 30 轮', async () => {
  const file = join(root, 'loop.tplan')
  await writeProjectFile(file, questions(50), 'benchmark')
  async function cycle() {
    const bundle = await readProjectFile(file)
    await exportWord({ bundle, variants: ['teacher', 'student'], dir: root, baseName: '连续操作', replacementAssets: {} })
  }
  for (let i = 1; i <= 30; i++) {
    await cycle()
    if (i % 10 === 0) {
      await setImmediate()
      global.gc?.()
      const { heapUsed, arrayBuffers } = process.memoryUsage()
      console.info('循环' + i, '回收后堆MiB', (heapUsed / MiB).toFixed(1), '缓冲区MiB', (arrayBuffers / MiB).toFixed(1))
    }
  }
})
