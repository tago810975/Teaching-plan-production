/** 独立 Electron 入口。运行方法见 docs/后端回归.md，不启动教学案主窗口或外部服务。 */
import { app } from 'electron'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { disposePdfWorkers, exportPdf } from '../../src/main/pdf-export'
import { createTypeSummarySample } from '../fixtures/type-summary-sample'
import { createEmptyBundle } from '@core/model/factory'
import { deepStrictEqual, rejects } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { openDocx, readDocxParts } from '@core/import/docx-reader'
import { closeWordWorker, readInWorker } from '../../src/main/word-reader'
import wordWorkerPath from '../../src/main/word-worker?modulePath'

const root = resolve('dist/pdf-regression')
mkdirSync(root, { recursive: true })
const dir = mkdtempSync(join(root, 'run-'))
app.setPath('userData', dir)
Reflect.deleteProperty(process.env, 'ELECTRON_RENDERER_URL')
app.whenReady().then(async () => {
  if (process.argv.includes('--word')) {
    // 使用真实线程核对 XML 错误回复，后续样例同时验证失败后仍可继续读取。
    const template = await readFile('resources/templates/physics-default/template.docx')
    await rejects(readInWorker(wordWorkerPath, template, '<document><p></document>'), { name: 'ParseError' })
    console.log('已验证标签不匹配的错误回传')
    for (const sample of [
      '2026秋季高二物理敏思_动态圆专题/教案_T_动态圆专题.docx',
      '2026秋季高二物理东湖_期中试卷分析/教案_T_期中试卷分析.docx',
      '物理知识点手册_光/教案_T_知识点清单-光.docx',
      '组卷网_高中物理作业/组卷网_2026年11月6日高中物理作业.docx'
    ]) {
      const bytes = await readFile(join('reference/samples', sample))
      const { zip, docXml } = await openDocx(bytes)
      const expected = await readDocxParts(zip, docXml)
      deepStrictEqual(await readInWorker(wordWorkerPath, bytes, docXml), expected)
      console.log('Word 线程结果一致', expected.paragraphs.length, '段')
    }
    closeWordWorker()
  }
  if (process.argv.includes('--scale')) {
    for (const pages of [10, 50, 100]) {
      const bundle = createEmptyBundle()
      bundle.project.layout.mathUpright = false
      for (let i = 0; i < pages; i++) {
        bundle.project.blocks.push({ id: 'p' + i, type: 'title', text: '测试页 ' + (i + 1), pageBreakBefore: i > 0 })
      }
      for (const pass of [1, 2]) {
        const start = performance.now()
        await exportPdf({ bundle, dir, baseName: 'pages-' + pages + '-' + pass, variants: ['teacher', 'student'] })
        console.log('PDF', pages, pass, Math.round(performance.now() - start), 'ms')
      }
    }
    console.log(dir)
    return
  }
  const bundle = await createTypeSummarySample()
  bundle.project.layout.mathUpright = true
  const result = await exportPdf({ bundle, dir, baseName: 'sample', variants: ['teacher', 'student'] })
  console.log(JSON.stringify(result.files))
}).then(() => finish(0), err => {
  console.error(err)
  finish(1)
})

function finish(code: number): void {
  closeWordWorker()
  disposePdfWorkers()
  app.exit(code)
}
