import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import JSZip from 'jszip'
import { expect, it, vi } from 'vitest'
import { buildDocument } from '@core/document/build'
import { writeDocx } from '@core/export/docx-writer'
import { readDocx } from '@core/import/docx-reader'
import { createEmptyBundle, createQuestion, para } from '@core/model/factory'
import { createAsset, decodeBundle, encodeBundle } from '@core/project-file/codec'
import { importDocxFiles } from '../../src/main/import-io'
import { exportWord } from '../../src/main/export-io'
import { createTypeSummarySample } from '../fixtures/type-summary-sample'

vi.mock('electron', () => ({ app: { getAppPath: () => process.cwd(), isPackaged: false } }))

// 只替换随机 UUID，保留重复引用之间的关系，避免忽略段落、题图等关联变化。
function fingerprint(data: unknown): string {
  const ids = new Map<string, number>()
  const normalized = JSON.stringify(data).replace(/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}/gi, id => {
    if (!ids.has(id)) ids.set(id, ids.size)
    return '#' + ids.get(id)
  })
  return createHash('sha256').update(normalized).digest('hex')
}

it('动态圆专题通过主进程导入后保留题目、公式、图片引用、报告及双版排版', async () => {
  const path = 'reference/samples/2026秋季高二物理敏思_动态圆专题/教案_T_动态圆专题.docx'
  const { blocks, report, assets, firstTitle } = await importDocxFiles([path], 'lesson-v1')
  expect(firstTitle).toBe('动态圆专题')
  expect(report.questionCount).toBe(20)
  const { project } = createEmptyBundle()
  project.blocks = blocks
  expect({
    source: fingerprint({ blocks, report, assets: Object.keys(assets).sort() }),
    teacher: fingerprint(buildDocument(project, 'teacher')),
    student: fingerprint(buildDocument(project, 'student'))
  }).toMatchSnapshot()
})

it.each([
  '2026秋季高二物理东湖_期中试卷分析/教案_T_期中试卷分析.docx',
  '物理知识点手册_光/教案_T_知识点清单-光.docx',
  '组卷网_高中物理作业/组卷网_2026年11月6日高中物理作业.docx'
])('Word 分段与题目识别分别保持一致 %s', async sample => {
  const path = join('reference/samples', sample)
  const [raw, imported] = await Promise.all([
    readFile(path).then(bytes => readDocx(bytes)),
    importDocxFiles([path], 'lesson-v1')
  ])
  expect({
    paragraphs: fingerprint(raw.paragraphs),
    images: fingerprint(Object.keys(raw.assets).sort()),
    warnings: raw.warnings,
    title: imported.firstTitle,
    questionCount: imported.report.questionCount,
    blocks: fingerprint(imported.blocks)
  }).toMatchSnapshot()
})

it('并行读写不同 Word 时各自维护题号、图片关系与段落', async () => {
  const template = await readFile('resources/templates/physics-default/template.docx')
  const icon = await createAsset(await readFile('resources/templates/physics-default/header/phone-icon.png'), 'image/png')
  async function render(title: string, withImage: boolean) {
    const { project, assets } = createEmptyBundle()
    if (withImage) assets[icon.id] = icon
    project.blocks = []
    for (let i = 0; i < (withImage ? 2 : 1); i++) {
      const question = createQuestion({ stem: [para(title)] })
      if (withImage) question.figures.push({ assetId: icon.id, widthEmu: 100000, heightEmu: 100000, placement: 'below' })
      project.blocks.push(
        { id: 'title' + i, type: 'title', text: title, restartNumbering: true },
        { id: 'q' + i, type: 'question', question }
      )
    }
    return writeDocx({ template, title, assets, ir: buildDocument(project, 'teacher') })
  }
  const files = await Promise.all([render('图文试卷', true), render('纯文字试卷', false)])
  const [illustrated, plain] = await Promise.all(files.map(bytes => readDocx(bytes)))
  expect(Object.keys(illustrated!.assets)).toEqual([icon.id])
  expect(Object.keys(plain!.assets)).toEqual([])
  expect(illustrated!.paragraphs.filter(p => p.numbered)).toHaveLength(2)
  expect(plain!.paragraphs.filter(p => p.numbered)).toHaveLength(1)
  const [first, second] = await Promise.all(files.map(async bytes => {
    const zip = await JSZip.loadAsync(bytes)
    return zip.file('word/document.xml')!.async('string')
  }))
  expect(first).toContain('w:numId w:val="9001"')
  expect(second).toContain('w:numId w:val="9000"')
  expect(second).not.toContain('w:numId w:val="9001"')
})

it('放缩圆双版及知识点汇总逐项比较 Word 内容，排除 ZIP 时间戳与压缩差异', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tp-docx-'))
  try {
    const bundle = await createTypeSummarySample()
    bundle.project.layout.mathUpright = true
    const { files } = await exportWord({
      dir, bundle, variants: ['teacher', 'student'], points: true, baseName: '放缩圆', replacementAssets: {}
    })
    expect(files.map(p => basename(p))).toEqual(['(T)放缩圆.docx', '(S)放缩圆.docx', '(T)放缩圆(知识点重点难点).docx'])
    for (const file of files) {
      const zip = await JSZip.loadAsync(await readFile(file))
      const parts: Record<string, string> = {}
      for (const name of Object.keys(zip.files).sort()) {
        const entry = zip.files[name]!
        if (!entry.dir) parts[name] = createHash('sha256').update(await entry.async('uint8array')).digest('hex')
      }
      expect(parts, basename(file)).toMatchSnapshot()
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

it.each([26, 27, 28])('第 %i 版小问工程读取、保存为 28 版并重开', async version => {
  const bundle = createEmptyBundle()
  const question = createQuestion({
    subQuestions: [{
      id: 'sub', content: [para('选择')],
      ...(version >= 27 ? { multiChoice: true, options: [{ label: 'A', content: para('甲') }] } : {}),
      ...(version >= 28 ? { studentSpaceLines: 4, teacherSpaceLines: 2 } : {})
    }]
  })
  bundle.project.blocks = [{ type: 'question', id: 'q', question }]
  const zip = new JSZip()
  zip.file('mimetype', 'application/x-teaching-plan+zip')
  zip.file('manifest.json', JSON.stringify({ format: 'teaching-plan', formatVersion: version, appVersion: '0.7.0', savedAt: bundle.project.meta.createdAt }))
  zip.file('project.json', JSON.stringify(bundle.project))
  const opened = await decodeBundle(await zip.generateAsync({ type: 'uint8array' }))
  expect(opened).toEqual(bundle)
  const saved = await encodeBundle(opened, { appVersion: 'test' })
  const manifest = await (await JSZip.loadAsync(saved)).file('manifest.json')!.async('string')
  expect(JSON.parse(manifest).formatVersion).toBe(28)
  expect(await decodeBundle(saved)).toEqual(bundle)
})
