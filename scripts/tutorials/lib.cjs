/**
 * 网站图文动画教程的截图框架：启动软件（开发版）、模拟文件对话框、按步骤截图并记录高亮框位置。
 * 每个教程写在 tutorials/<教程 ID>.cjs 中，由 capture.cjs 调用。
 */
const fs = require('fs')
const path = require('path')
const { _electron } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')

const W = 1440
const H = 900
/** 截图中显示的本机路径换成 Windows 下的样子（老师用的是 Windows） */
const WIN_HOME = 'C:\\Users\\老师'

async function launch(repo, home, shotDir, prepare) {
  const isWin = process.platform === 'win32'
  fs.rmSync(home, { recursive: true, force: true })
  fs.mkdirSync(home, { recursive: true })
  // 本地文件夹按 Windows 的习惯分开：桌面、文档（教学案库在其中）、下载
  for (const d of ['Desktop', 'Documents', 'Downloads']) fs.mkdirSync(path.join(home, d), { recursive: true })
  fs.mkdirSync(path.join(home, '.config'), { recursive: true })
  fs.writeFileSync(
    path.join(home, '.config', 'user-dirs.dirs'),
    'XDG_DESKTOP_DIR="$HOME/Desktop"\nXDG_DOCUMENTS_DIR="$HOME/Documents"\nXDG_DOWNLOAD_DIR="$HOME/Downloads"\n'
  )
  const userDataDir = path.join(home, 'userData')
  const libDir = path.join(home, 'Documents', '教学案')
  if (isWin) {
    fs.mkdirSync(userDataDir, { recursive: true })
    fs.mkdirSync(libDir, { recursive: true })
    fs.writeFileSync(path.join(userDataDir, 'settings.json'), JSON.stringify({ libraryDir: libDir, theme: 'slate' }, null, 2))
  }
  if (prepare) await prepare({ home, repo, sample: (...p) => path.join(repo, 'reference/samples', ...p), fixture: (...p) => path.join(repo, 'test/fixtures', ...p) })
  fs.rmSync(shotDir, { recursive: true, force: true })
  fs.mkdirSync(shotDir, { recursive: true })
  const exePath = isWin ? path.join(repo, 'node_modules/electron/dist/electron.exe') : path.join(repo, 'node_modules/electron/dist/electron')
  const launchArgs = isWin
    ? ['--force-device-scale-factor=1.5', `--user-data-dir=${userDataDir}`, repo]
    : ['--no-sandbox', '--force-device-scale-factor=1.5', repo]
  const app = await _electron.launch({
    executablePath: exePath,
    args: launchArgs,
    env: { ...process.env, HOME: home, USERPROFILE: home, APPDATA: path.join(home, '.config'), XDG_CONFIG_HOME: path.join(home, '.config') }
  })
  const win = await app.firstWindow()
  if (isWin) await app.evaluate(({ app: a }, d) => a.setPath('appData', d), path.join(home, '.config'))
  await app.evaluate(({ BrowserWindow }, [w, h]) => {
    const b = BrowserWindow.getAllWindows()[0]
    if (!b) return
    b.setMenuBarVisibility(false)
    if (b.isMaximized()) b.unmaximize()
    b.setContentSize(w, h)
    b.setPosition(0, 0)
  }, [W, H])
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false })
  })
  await win.waitForTimeout(2500)
  const [vw, vh] = await win.evaluate(() => [innerWidth, innerHeight])
  const steps = []
  let lastImage = null

  const t = {
    app,
    win,
    repo,
    home,
    sample: (...p) => path.join(repo, 'reference/samples', ...p),
    fixture: (...p) => path.join(repo, 'test/fixtures', ...p),
    wait: (ms) => win.waitForTimeout(ms),
    /** 下一次“打开文件”对话框返回这些文件 */
    async mockOpen(...files) {
      await app.evaluate(({ dialog }, f) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: f })
      }, files)
    },
    async mockSave(file) {
      await app.evaluate(({ dialog }, f) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath: f })
      }, file)
    },
    /** 界面中显示的沙箱路径（/tmp/…）改成 Windows 下的样子，只改显示，不改数据 */
    async windowsPaths() {
      await win.evaluate(([home, winHome]) => {
        const esc = home.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const re = new RegExp(esc + '[^\\s）)"，。；]*', 'g')
        const fix = (s) =>
          s.replace(re, (p) => p.replace(home, winHome).replace(/\//g, '\\'))
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
        for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.textContent.includes(home)) n.textContent = fix(n.textContent)
        document.querySelectorAll('input').forEach((el) => {
          if (el.value.includes(home)) el.value = fix(el.value)
        })
        // 首页文件夹位置：/ › tmp › … › <HOME> › X 显示为 C: › Users › 老师 › X
        const items = [...document.querySelectorAll('.breadcrumb .breadcrumb-item')]
        const n = 1 + home.split('/').filter(Boolean).length
        if (items.length >= n && items[0].textContent.trim() === '/') {
          const labels = ['C:', 'Users', winHome.split('\\').pop()]
          items.slice(0, n).forEach((el, i) => {
            const label = el.querySelector('button, [aria-current]')
            if (i < labels.length) label.textContent = labels[i]
            else el.style.display = 'none'
          })
        }
      }, [home, WIN_HOME])
    },
    /** 点“添加图片…”等按钮，在系统文件对话框中选这些图片（软件用系统对话框选图片，以便记住上次的文件夹） */
    async pickImages(button, ...files) {
      await this.mockOpen(...files)
      await button.click()
    },
    /** 往网页的文件选择框放入文件（按内容传入，文件名用英文，避免路径编码问题） */
    async setFile(input, file) {
      const ext = path.extname(file).toLowerCase()
      const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.zip': 'application/zip' }[ext] || 'application/octet-stream'
      await input.setInputFiles({ name: 'file' + ext, mimeType: mime, buffer: fs.readFileSync(file) })
    },
    /** 把元素滚到所在滚动区的中间 */
    async center(loc) {
      await loc.first().evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await win.waitForTimeout(400)
    },
    /** 展开左侧大纲顶部的“页眉与水印 / 版式设置 / 批量工具”面板（默认可能收纳） */
    async openOutlineSettings() {
      const btn = win.locator('button.outline-title-btn.is-collapsed').first()
      if (await btn.isVisible().catch(() => false)) {
        await btn.click()
        await win.waitForTimeout(300)
      }
    },
    /** 新建一份空白教学案并打开（不截图） */
    async newProject(name) {
      await win.locator('button.home-new').click()
      await win.locator('#new-project-name').fill(name)
      await win.getByRole('button', { name: '创建', exact: true }).click()
      await win.getByRole('button', { name: '导入题目 ▾' }).waitFor()
      await win.waitForTimeout(1200)
    },
    /** 用顶栏“导入题目 ▾ → Word 文档…”导入一份 Word（不截图），并关掉导入提示 */
    async importWord(file, menu = '导入题目 ▾') {
      await t.mockOpen(file)
      await win.getByRole('button', { name: menu }).click()
      await win.getByText('Word 文档…', { exact: true }).first().click()
      await win.locator('.export-toast').first().waitFor({ timeout: 30000 })
      await win.waitForTimeout(1500)
      await win.locator('.export-toast-close').first().click().catch(() => {})
      await win.waitForTimeout(500)
    },
    /** 模拟 MCP 客户端（WorkBuddy / Antigravity）调用软件的本机服务，与 resources/mcp/teaching-plan-mcp.cjs 的做法相同 */
    async bridge(route, body) {
      const http = require('http')
      const winBridge = path.join(home, 'userData', 'workbuddy-bridge.json')
      let bridgeFile = fs.existsSync(winBridge) ? winBridge : null
      if (!bridgeFile) {
        const cfg = path.join(home, '.config')
        const dir = fs.readdirSync(cfg).find((d) => fs.existsSync(path.join(cfg, d, 'workbuddy-bridge.json')))
        if (dir) bridgeFile = path.join(cfg, dir, 'workbuddy-bridge.json')
      }
      if (!bridgeFile) throw new Error('workbuddy-bridge.json not found')
      const info = JSON.parse(fs.readFileSync(bridgeFile, 'utf8'))
      const data = Buffer.from(JSON.stringify(body || {}), 'utf8')
      return new Promise((resolve, reject) => {
        const req = http.request(
          { host: '127.0.0.1', port: info.port, path: route, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': data.length, 'x-teaching-plan-token': info.token } },
          (res) => {
            const chunks = []
            res.on('data', (c) => chunks.push(c))
            res.on('end', () => resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))))
          }
        )
        req.on('error', reject)
        req.end(data)
      })
    },
    async box(loc) {
      const b = await loc.first().boundingBox()
      if (b === null) throw new Error('高亮的元素不可见')
      const r = (v) => Math.round(v * 10000) / 10000
      // 裁到画面以内（滚动区中的大块内容可能超出窗口）
      const x0 = Math.max(0, b.x), y0 = Math.max(0, b.y)
      const x1 = Math.min(vw, b.x + b.width), y1 = Math.min(vh, b.y + b.height)
      return { x: r(x0 / vw), y: r(y0 / vh), w: r((x1 - x0) / vw), h: r((y1 - y0) / vh) }
    },
    /**
     * 截一步。opts：title、text（字幕）、highlight（Playwright locator，或 {x,y,w,h} 比例坐标）、
     * zoom（镜头推近倍数）、cursor（false 不显示光标）、reuse（true 沿用上一步的截图，不重新截）
     */
    async shot(opts) {
      const step = { title: opts.title, text: opts.text }
      if (opts.reuse) {
        step.image = lastImage
      } else {
        await win.waitForTimeout(opts.settle ?? 800)
        await t.windowsPaths()
        if (opts.mouse !== false) await win.mouse.move(vw - 2, vh - 2)
        await win.waitForTimeout(250)
        const image = String(steps.length + 1).padStart(2, '0') + '.png'
        await win.screenshot({ path: path.join(shotDir, image) })
        step.image = image.replace(/\.png$/, '.webp')
        lastImage = step.image
      }
      if (opts.highlight) {
        step.highlight = typeof opts.highlight.first === 'function' ? await t.box(opts.highlight) : opts.highlight
      }
      if (opts.zoom !== undefined && opts.zoom !== 1) step.zoom = opts.zoom
      if (opts.cursor === false) step.cursor = false
      steps.push(step)
      console.log(`  ${String(steps.length).padStart(2)}. ${opts.title}`)
    },
    steps,
    aspect: vw / vh
  }
  return t
}

module.exports = { launch, W, H }
