/** 独立 Electron 入口。运行方法见 docs/后端回归.md，不启动教学案主窗口或外部服务。 */
import { app } from 'electron'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { disposePdfWorkers, exportPdf } from '../../src/main/pdf-export'
import { createTypeSummarySample } from '../fixtures/type-summary-sample'
import { createEmptyBundle } from '@core/model/factory'

const root = resolve('dist/pdf-regression')
mkdirSync(root, { recursive: true })
const dir = mkdtempSync(join(root, 'run-'))
app.setPath('userData', dir)
delete process.env['ELECTRON_RENDERER_URL']
app.whenReady().then(async () => {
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
  disposePdfWorkers()
  app.exit(code)
}
