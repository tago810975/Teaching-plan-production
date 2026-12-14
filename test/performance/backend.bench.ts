import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, bench } from 'vitest'
import { buildDocument } from '@core/document/build'
import { createEmptyBundle } from '@core/model/factory'
import { encodeBundle } from '@core/project-file/codec'
import { listFolder } from '../../src/main/files'
import { importDocxFiles } from '../../src/main/import-io'

const sample = 'reference/samples/2026秋季高二物理敏思_动态圆专题/教案_T_动态圆专题.docx'
const { blocks, assets } = await importDocxFiles([sample])
const { project } = createEmptyBundle()
project.blocks = blocks
const bytes = await encodeBundle({ project, assets }, { appVersion: 'benchmark' })
const dir = await mkdtemp(join(tmpdir(), 'tp-bench-'))
afterAll(async () => {
  console.info('整个基准测试进程的峰值 RSS（含测试框架）', (process.resourceUsage().maxRSS / 1024).toFixed(1), 'MiB')
  await rm(dir, { recursive: true, force: true })
})
for (let i = 0; i < 100; i++) await writeFile(join(dir, i + '.tplan'), bytes)

// 多轮测试的峰值受垃圾回收时机影响，另记首次批量读取时的进程峰值。
await listFolder(dir)
console.info('首次读取 100 份工程后的峰值 RSS', (process.resourceUsage().maxRSS / 1024).toFixed(1), 'MiB')

const options = { time: 1000, iterations: 5, warmupIterations: 2, warmupTime: 200 }
bench('列出 100 份含图工程', async () => { await listFolder(dir) }, options)
bench('导入 20 道动态圆题目', async () => { await importDocxFiles([sample]) }, options)
bench('生成教师和学生版 DocIR', () => {
  buildDocument(project, 'teacher')
  buildDocument(project, 'student')
}, options)
