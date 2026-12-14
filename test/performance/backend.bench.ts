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
afterAll(() => rm(dir, { recursive: true, force: true }))
for (let i = 0; i < 100; i++) await writeFile(join(dir, i + '.tplan'), bytes)

const options = { time: 1000, iterations: 5, warmupIterations: 2, warmupTime: 200 }
bench('列出 100 份含图工程', async () => { await listFolder(dir) }, options)
bench('导入 20 道动态圆题目', async () => { await importDocxFiles([sample]) }, options)
bench('生成教师和学生版 DocIR', () => {
  buildDocument(project, 'teacher')
  buildDocument(project, 'student')
}, options)
