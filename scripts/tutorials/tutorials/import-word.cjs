/** 从 Word 文档与组卷网导入题目 */
const fs = require('fs')
const path = require('path')

const DOCX = '组卷网_2026年11月6日高中物理作业.docx'

module.exports = {
  title: '从 Word 文档与组卷网导入题目',
  description: '用组卷网下载的作业新建教学案：题组自动做成综合题，难度系数换算成难度等级，公式、配图、选项与小问都保留。',
  prepare({ home, sample }) {
    const downloads = path.join(home, 'Downloads')
    fs.mkdirSync(downloads, { recursive: true })
    fs.copyFileSync(sample('组卷网_高中物理作业', DOCX), path.join(downloads, DOCX))
  },
  async run(t) {
    const { win } = t
    const docx = DOCX

    const fromWord = win.getByRole('button', { name: /从 Word 文档新建/ })
    await t.shot({
      title: '入口：从 Word 文档新建',
      text: '首页左侧点“从 Word 文档新建…”。已经打开的教学案里，也可以用顶栏“导入题目 ▾ → Word 文档…”，题目插入到当前选中内容之后。',
      highlight: fromWord,
      zoom: 1.7
    })

    await win.locator('button.folder-name', { hasText: '下载' }).first().click()
    await t.wait(1200)
    const file = win.getByText(docx.replace(/\.docx$/, ''), { exact: false }).first()
    await t.shot({
      title: '也可以直接双击 Word 文档',
      text: '首页左侧的“本地”可以浏览桌面、文档、下载等文件夹，其中的 Word 文档双击即可用它新建教学案。',
      highlight: file,
      zoom: 1.5
    })

    await file.dblclick()
    await t.wait(1000)
    await t.shot({
      title: '选择格式预设',
      text: '导入时按预设整理：识别作业单、【详解】改为【解析】、解析统一为黑色。默认预设可以在首页“设置…”中修改。',
      highlight: win.locator('#from-docx-preset'),
      zoom: 1.6
    })

    await win.locator('dialog[open] .dialog-actions button.primary').click()
    await win.locator('.outline-item--composite').first().waitFor({ timeout: 30000 })
    await t.wait(2500)
    await t.shot({
      title: '导入完成，新的教学案已打开',
      text: '题组、短标题、背景材料、配图、选项和小问都识别好了，“学校：___ 姓名：___”与“系统分组”等行已自动去掉。文件保存在教学案库。',
      highlight: win.locator('.preview-pages section').first(),
      zoom: 1.25,
      cursor: false
    })

    const graded = win.locator('.outline-item--question', { hasText: '★' }).first()
    await graded.scrollIntoViewIfNeeded()
    await t.shot({
      title: '难度系数换成难度等级',
      text: '组卷网的难度系数自动换算：0.7 以上为 A（简单），0.5～0.7 为 B，低于 0.5 为 C。大纲中每道题后面显示等级和星级。',
      highlight: graded,
      zoom: 1.8
    })

    const composite = win.locator('.outline-item--composite').first()
    await composite.scrollIntoViewIfNeeded()
    await composite.click()
    await t.wait(1500)
    await t.shot({
      title: '题组做成综合题',
      text: '材料加几道小题的题组做成一道综合题：标题、背景材料与配图在前，小题题号与全卷连续，答案与解析共用。',
      highlight: composite,
      zoom: 1.3
    })

    await win.locator('aside.inspector').locator('.inspector-tabs').getByRole('radio', { name: '仅教师版' }).click()
    await t.wait(800)
    const placement = win.getByRole('radiogroup', { name: '答案与解析的位置' })
    await t.shot({
      title: '综合题的答案位置',
      text: '综合题属性面板的“仅教师版”页（或右键快捷窗口）中，答案与解析可以“集中在最后”或“分到各小题”，软件按题号拆开或合并，可撤销。',
      highlight: placement,
      zoom: 1.6
    })
  }
}
