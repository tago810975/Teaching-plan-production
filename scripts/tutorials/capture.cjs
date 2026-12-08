/**
 * 网站图文动画教程：驱动软件自动截图，生成网站用的截图与教程数据。
 *
 * 用法（Linux 沙箱，无显示器；需要 xvfb、playwright、python3 + Pillow）：
 *   NODE_ENV=development npx electron-vite build --mode development
 *   xvfb-run -a -s "-screen 0 2400x1600x24" node scripts/tutorials/capture.cjs              # 全部教程
 *   xvfb-run -a -s "-screen 0 2400x1600x24" node scripts/tutorials/capture.cjs import-word  # 指定教程
 *
 * 每个教程的步骤、字幕、高亮与镜头写在 tutorials/<教程 ID>.cjs。输出：
 *   website/public/tutorials/<教程 ID>/NN.webp          截图
 *   website/.vitepress/data/walkthroughs/<教程 ID>.json 教程数据（由 walkthroughs.ts 汇总）
 * 软件界面改版后重跑即可；每个教程用独立的临时 HOME，不影响本机的教学案库与设置。
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const { execFileSync } = require('child_process')
const { launch } = require('./lib.cjs')

const repo = path.resolve(__dirname, '../..')
const tmpBase = process.env.TUTORIAL_TMP_DIR || os.tmpdir()

function convertToWebp(srcDir, dstDir) {
  const ffmpegBin = process.env.FFMPEG_BIN
  if (!ffmpegBin) {
    execFileSync('python3', [path.join(__dirname, 'to-webp.py'), srcDir, dstDir], { stdio: 'inherit' })
    return
  }
  fs.mkdirSync(dstDir, { recursive: true })
  for (const name of fs.readdirSync(dstDir)) {
    if (name.endsWith('.webp')) fs.unlinkSync(path.join(dstDir, name))
  }
  let total = 0
  for (const name of fs.readdirSync(srcDir).sort()) {
    if (!name.endsWith('.png')) continue
    const out = path.join(dstDir, name.replace(/\.png$/, '.webp'))
    execFileSync(ffmpegBin, ['-y', '-i', path.join(srcDir, name), '-vf', 'scale=1800:-1:flags=lanczos', '-c:v', 'libwebp', '-quality', '82', out], { stdio: 'ignore' })
    total += fs.statSync(out).size
  }
  console.log(`  WebP 共 ${Math.floor(total / 1024)} KB`)
}
const ORDER = [
  'getting-started',
  'import-word',
  'import-image',
  'import-moan',
  'editing-question',
  'editing-formula-table',
  'compile-book',
  'images-layout',
  'images-enhance',
  'templates-custom',
  'themes-settings'
]
const ids = process.argv.slice(2).length > 0 ? process.argv.slice(2) : ORDER
// 截图所用的软件版本：版本号 + 截图日期（提交号在 git am 应用补丁后会变，不用）
const pkg = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8'))
const appVersion = `${pkg.version}（${new Date().toISOString().slice(0, 10)} 截图）`

;(async () => {
  let failed = 0
  for (const id of ids) {
    const tut = require(`./tutorials/${id}.cjs`)
    const shotDir = path.join(tmpBase, 'tp-tutorial-shots', id)
    console.log(`▶ ${id}：${tut.title}`)
    let t
    try {
      t = await launch(repo, path.join(tmpBase, 'tp-tutorial-home', id), shotDir, tut.prepare)
      await tut.run(t)
      convertToWebp(shotDir, path.join(repo, 'website/public/tutorials', id))
      const data = { title: tut.title, description: tut.description, aspect: t.aspect, appVersion, steps: t.steps }
      const out = path.join(repo, 'website/.vitepress/data/walkthroughs', `${id}.json`)
      fs.mkdirSync(path.dirname(out), { recursive: true })
      fs.writeFileSync(out, JSON.stringify(data, null, 2) + '\n')
    } catch (e) {
      failed++
      console.error(`✗ ${id} 失败：`, e)
      if (t) await t.win.screenshot({ path: path.join(shotDir, 'error.png') }).catch(() => {})
    } finally {
      if (t) {
        try { t.app.process().kill('SIGKILL') } catch {}
      }
    }
  }
  process.exit(failed > 0 ? 1 : 0)
})()
