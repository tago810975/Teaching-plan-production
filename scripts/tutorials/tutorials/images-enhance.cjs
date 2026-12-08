/** 插图处理：变清晰、去白底、一键加深、手动调色、添加插图时自动框选、批量处理、AI 重绘为 SVG */
const fs = require('fs')
const path = require('path')

/** 第 1 题配图（正方形磁场区域 abcd）的 SVG，作为 AI 重绘交回的结果（取自 src/core/sample/demo-project.ts） */
function squareFieldSvg() {
  const crosses = [0, 1, 2, 3]
    .flatMap((r) => [0, 1, 2, 3].map((c) => `<text x="${52 + c * 36}" y="${50 + r * 36}" font-style="normal" font-size="16">×</text>`))
    .join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 190" font-family="Times New Roman" font-style="italic" font-size="15">
<rect x="30" y="20" width="150" height="150" fill="none" stroke="#000" stroke-width="1.5"/>${crosses}
<text x="18" y="18">c</text><text x="184" y="18">b</text><text x="18" y="184">d</text><text x="184" y="184">a</text>
<text x="10" y="100">O</text><circle cx="30" cy="95" r="2.5"/>
<line x1="30" y1="95" x2="68" y2="95" stroke="#2a7fd4" stroke-width="2"/><polygon points="68,90 78,95 68,100" fill="#2a7fd4"/>
</svg>`
}

module.exports = {
  title: '插图变清晰、去白底、调色与 AI 重绘',
  description: '在本机把发灰、模糊的扫描插图变清晰，去白底、一键加深、手动调色；添加插图时自动框选；批量处理全卷插图，或交给 AI 重绘为 SVG 后与原图对照选用。',
  prepare({ home }) {
    fs.mkdirSync(path.join(home, '.workbuddy'), { recursive: true })
  },
  async run(t) {
    const { win } = t
    await t.newProject('动态圆专题')
    await t.importWord(t.sample('2026秋季高二物理敏思_动态圆专题', '教案_T_动态圆专题.docx'))
    const inspector = win.locator('aside.inspector')
    const figGroup = inspector.locator('fieldset', { hasText: '题图' }).first()

    const q1 = win.locator('.outline-item--question').first()
    await q1.scrollIntoViewIfNeeded()
    await q1.click()
    await t.wait(1500)
    const sharpen = figGroup.getByRole('button', { name: '变清晰' }).first()
    await t.center(sharpen)
    await t.shot({
      title: '单张插图的处理按钮',
      text: '属性面板的插图下方（或右键预览中的插图）：变清晰（去灰底与杂点、放大 3 倍）、去白底（白色变透明）、一键加深（扫描件发灰时）、手动调色、AI 重绘。都在本机完成，可以撤销。',
      highlight: figGroup,
      zoom: 1.5
    })

    await figGroup.getByRole('button', { name: /手动调色/ }).first().click()
    await t.wait(1500)
    await t.shot({
      title: '手动调色',
      text: '并排对照处理前后，调节亮度、对比度、饱和度（饱和度拖到最左为黑白）。',
      highlight: win.locator('dialog.figure-adjust'),
      zoom: 1.3,
      cursor: false
    })
    await win.locator('dialog.figure-adjust').getByRole('button', { name: '取消' }).click().catch(() => win.keyboard.press('Escape'))
    await t.wait(600)

    // 添加题图：自动框选、变清晰对比
    const add = figGroup.getByRole('button', { name: /^添加题图/ }).first()
    await t.center(add)
    await add.click()
    await t.wait(1000)
    await t.pickImages(win.locator('dialog[open] .image-import-left').getByRole('button', { name: '添加图片…' }), t.fixture('figure-detect', '讲义-交流电案例.png'))
    await win.locator('dialog[open]').getByText(/共框选 \d+ 张插图/).waitFor({ timeout: 30000 })
    await t.wait(1200)
    await t.shot({
      title: '添加插图时自动框选',
      text: '“添加题图 / 答案插图 / 解析插图…”打开与“从图片导入”相同的窗口：选择、粘贴截图或拖入图片，软件自动框出插图，可调整、删除或补画；没有框时整张添加。',
      highlight: win.locator('dialog[open] .image-import-left'),
      zoom: 1.2,
      cursor: false
    })
    await win.locator('dialog[open] .image-box').first().click()
    await t.wait(2500)
    await t.shot({
      title: '点选插图，对比处理前后',
      text: '“插图变清晰”默认打开：点选一个框即可对比处理前后。扫描件发灰时再勾“一键加深”，需要透明底时勾“去白底”。',
      highlight: win.locator('dialog[open] .image-import-left'),
      zoom: 1.2,
      cursor: false
    })
    await win.locator('dialog[open] .dialog-actions').getByRole('button', { name: '取消' }).click()
    await t.wait(800)

    // 批量处理
    await t.openOutlineSettings()
    await win.locator('.outline-item--header', { hasText: '批量处理插图' }).click()
    const dlg = win.locator('dialog.figure-batch')
    await dlg.waitFor()
    await t.wait(1500)
    await t.shot({
      title: '批量处理插图',
      text: '大纲顶部“批量处理插图…”列出全卷的插图，勾选多张后一起变清晰、去白底、一键加深或交给 AI 重绘。矢量图本来就清晰，不需要处理。',
      highlight: dlg.locator('.dialog-actions'),
      zoom: 1.2
    })

    // AI 重绘
    await dlg.getByRole('button', { name: '全不选' }).click()
    const card = dlg.locator('.figure-card', { hasText: /第 ?1 ?题/ }).first()
    await card.locator('input[type=checkbox]').check()
    await t.wait(400)
    const redrawBtn = dlg.getByRole('button', { name: /^让 AI 重绘/ })
    await redrawBtn.click()
    await t.wait(1200)
    const connect = dlg.getByRole('button', { name: /WorkBuddy/ }).first()
    if (await connect.isVisible().catch(() => false)) {
      await connect.click()
      await t.wait(1500)
      await redrawBtn.click()
      await t.wait(1200)
    }
    await t.shot({
      title: '交给 AI 重绘为 SVG',
      text: '模糊的插图可以交给 WorkBuddy 或 Antigravity（反重力）重绘为矢量图：点“让 AI 重绘”，再到它们中说“重绘插图”。等待期间可以“后台等待”，收齐后软件自动提醒。',
      highlight: dlg.locator('.image-import-wb.is-waiting'),
      zoom: 1.5
    })

    const pending = await t.bridge('/redraw/pending', {})
    if (!pending.task) throw new Error('没有等待中的重绘任务')
    for (const f of pending.task.figures) await t.bridge('/redraw/submit', { figure: f.n, svg: squareFieldSvg() })
    await t.wait(2000)
    const compare = dlg.locator('.figure-card.has-svg').first()
    await compare.locator('input[type=radio]').nth(1).check()
    await t.wait(600)
    await t.shot({
      title: '原图与 SVG 对照后选用',
      text: '收到的 SVG 与原图并排显示，逐张选用“原图”或“重绘的 SVG”，再点“应用选用的 SVG”（可撤销）。AI 重绘不能保证与原图一致，请逐张核对。',
      highlight: compare,
      zoom: 1.6
    })
  }
}
