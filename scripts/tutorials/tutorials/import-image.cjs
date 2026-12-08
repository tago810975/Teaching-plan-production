/** 从图片导入：自动框选插图、交给 AI 识别（复制粘贴或 MCP 自动回填）、后台等待 */
const fs = require('fs')
const path = require('path')

module.exports = {
  title: '从图片导入：AI 识别题目，自动框选插图',
  description: '把练习册的照片或截图交给 AI 识别成题目：软件自动框出插图并编号，识别结果可以复制粘贴，也可以连接 WorkBuddy / Antigravity 自动回填。',
  prepare({ home }) {
    // 模拟本机装有 WorkBuddy 与 Antigravity（反重力）：连接时只写入它们的 MCP 配置文件
    fs.mkdirSync(path.join(home, '.workbuddy'), { recursive: true })
    fs.mkdirSync(path.join(home, '.gemini', 'config'), { recursive: true })
  },
  async run(t) {
    const { win } = t
    const image = t.fixture('figure-detect', '练习册-查漏补缺.png')
    const answer = fs.readFileSync(t.fixture('image-import', '练习题-查漏补缺.txt'), 'utf8')
    await t.newProject('带电粒子在磁场中的运动')

    await win.getByRole('button', { name: '导入题目 ▾' }).click()
    const item = win.getByText('图片（交给 AI 识别）…', { exact: true })
    await t.shot({
      title: '入口：导入题目 ▾ → 图片',
      text: '在编辑界面点“导入题目 ▾ → 图片（交给 AI 识别）…”。题目插入到当前选中内容之后；“导入知识点 ▾”中也有同样的入口。',
      highlight: item,
      zoom: 1.9
    })
    await item.first().click()
    await win.locator('dialog[open] .image-import-left').waitFor()
    await t.wait(600)
    await t.shot({
      title: '放入题目图片',
      text: '点“添加图片…”选择照片，也可以直接 Ctrl+V 粘贴截图，或把图片拖进来。一次可以放多张。',
      highlight: win.locator('dialog[open] .image-import-left'),
      zoom: 1.4
    })

    await t.pickImages(win.locator('dialog[open] .image-import-left').getByRole('button', { name: '添加图片…' }), image)
    await win.locator('dialog[open] .image-import-left').getByText(/共框选 \d+ 张插图/).waitFor({ timeout: 30000 })
    await t.wait(1500)
    await t.shot({
      title: '插图自动框选并编号',
      text: '软件在本机自动框出图中的插图（支持单栏与左右双栏版式，可拖动调整截图顺序或删除），按顺序编号 1、2、3…… 与 [图1]、[图2] 对应。框可以拖动、改四角、删除；漏掉的在图上拖框会自动收紧。',
      highlight: win.locator('dialog[open] .image-import-left'),
      zoom: 1.35,
      cursor: false
    })

    const copy = win.getByRole('button', { name: '复制给 AI 的指令' })
    await t.shot({
      title: '方式一：复制指令给任意 AI',
      text: '点“复制给 AI 的指令”，连同图片一起发给 AI（WorkBuddy、豆包、Kimi 等都可以），它会按约定的格式写出题目、公式与 [图N]。',
      highlight: copy,
      zoom: 1.8
    })

    await win.locator('dialog[open] textarea.image-import-text').fill(answer)
    await t.wait(1500)
    await t.shot({
      title: '把 AI 的回复粘贴回来',
      text: '粘贴后下方立即检查：识别到几道题、哪些公式无法转换、哪些插图还没框选，有问题让 AI 改正后再粘贴。',
      highlight: win.locator('dialog[open] .image-import-check'),
      zoom: 1.6
    })

    const send = win.getByRole('button', { name: '交给 AI 识别' })
    await win.locator('dialog[open] textarea.image-import-text').fill('')
    await send.click()
    await t.wait(1200)
    await t.shot({
      title: '方式二：交给 AI 识别（不用复制粘贴）',
      text: '连接 WorkBuddy、Antigravity（反重力）、Claude 桌面版或 DeepSeek Harness 后，点“交给 AI 识别”，识别结果自动回到这里。第一次使用时在这里或首页“设置…”中点连接，只需一次。',
      highlight: win.locator('dialog[open] .image-import-right .image-import-wb').first(),
      zoom: 1.6
    })

    const connect = win.locator('dialog[open] .image-import-right').getByRole('button', { name: /连接.*WorkBuddy/ }).first()
    if (await connect.isVisible().catch(() => false)) {
      await connect.click()
      await t.wait(1500)
      await send.click().catch(() => {})
      await t.wait(1200)
    }
    await t.shot({
      title: '到 WorkBuddy 中说“导入题目”',
      text: '在 WorkBuddy 或 Antigravity 中说一句“导入题目”，它会取走图片、识别并自行检查后交回。等待期间可以点“收起到后台”，继续编辑别的内容。',
      highlight: win.locator('dialog[open] .image-import-right .image-import-wb').first(),
      zoom: 1.6
    })

    await win.locator('dialog[open]').getByRole('button', { name: /收起到后台|后台等待/ }).first().click()
    await t.wait(1500)
    await t.shot({
      title: '收起到后台继续工作',
      text: '窗口收起后，顶部标签栏显示等待状态，可以照常编辑、切换标签页或导出。',
      highlight: win.locator('.tabbar-wb-pill').first(),
      zoom: 1.7
    })

    const pending = await t.bridge('/pending', {})
    if (!pending || pending.ok === false) throw new Error('没有等待中的识别任务：' + JSON.stringify(pending))
    await t.bridge('/submit', { text: answer })
    await t.wait(2000)
    await t.shot({
      title: '识别结果回来了',
      text: 'AI 交回结果后，右下角弹出提示（软件不在前台时还有系统通知）。点“查看并导入”打开窗口核对。',
      highlight: win.locator('.wb-toast').first(),
      zoom: 1.6,
      cursor: false
    })

    await win.getByRole('button', { name: /查看并导入/ }).first().click()
    await t.wait(1500)
    const go = win.locator('dialog[open] .dialog-actions button.primary')
    await t.shot({
      title: '核对后导入',
      text: '识别结果已经填好，下方显示检查情况。确认无误后点“导入”。插图默认去灰底、变清晰后再放进题目。',
      highlight: go,
      zoom: 1.6
    })
    await go.click()
    await win.locator('.export-toast').first().waitFor({ timeout: 30000 })
    await t.wait(1500)
    await win.locator('.export-toast-close').first().click().catch(() => {})
    const q = win.locator('.outline-item--question').nth(1)
    await q.click()
    await t.wait(1500)
    await t.shot({
      title: '题目与插图都已导入',
      text: '题号、选项、公式和插图都在对应位置。AI 识别难免有错，请对照原图逐题核对；放错位置的插图可以用“转移…”移到别的题目。',
      highlight: win.locator('.preview-pages section').first(),
      zoom: 1.2,
      cursor: false
    })
  }
}
