/** 从墨案迁移教案；导入知识点 */
const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')

const MOAN_FILE = '直线方程.tplan'

module.exports = {
  title: '从墨案迁移教案与导入知识点',
  description: '把墨案中的教案无损迁移成教学案（单份或整个文件夹），再用“导入知识点”把知识梳理文档做成知识点。',
  prepare({ home, repo }) {
    // 墨案网站在截图环境中无法访问：用仓库中的真实墨案教案样本，经软件自己的转换代码生成迁移结果
    const out = path.join(home, 'Documents', '教学案', '墨案导入', MOAN_FILE)
    execFileSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vitest', 'run', '--config', 'scripts/tutorials/moan-sample.vitest.mts'], {
      cwd: repo,
      shell: process.platform === 'win32',
      env: { ...process.env, MOAN_SAMPLE_OUT: out },
      stdio: 'ignore'
    })
    if (!fs.existsSync(out)) throw new Error('没有生成墨案示例')
  },
  async run(t) {
    const { win } = t
    const moan = win.getByRole('button', { name: /从墨案导入/ })
    await t.shot({
      title: '入口：从墨案导入',
      text: '首页点“从墨案导入…”（或菜单“文件 → 从墨案导入…”），打开墨案窗口并登录，登录状态会保留。打开要迁移的教案，软件会询问是否导入。',
      highlight: moan,
      zoom: 1.7
    })
    await t.shot({
      reuse: true,
      title: '整个文件夹一次导入',
      text: '在墨案窗口中进入教案所在的文件夹，用窗口菜单“导入 → 导入当前文件夹的全部教案”，一次迁移整个文件夹。',
      highlight: moan,
      zoom: 1.7
    })

    await win.locator('.home-side button', { hasText: '教学案库' }).first().click()
    await t.wait(1000)
    const folder = win.getByText('墨案导入', { exact: true }).last()
    await folder.dblclick()
    await t.wait(1200)
    const file = win.getByText(MOAN_FILE.replace('.tplan', ''), { exact: false }).last()
    await t.shot({
      title: '保存在“教学案库\\墨案导入”',
      text: '迁移好的教学案保存在教学案库的“墨案导入”文件夹中（整个文件夹导入时按墨案的文件夹名再分开），单份导入后自动在主窗口打开。',
      highlight: file,
      zoom: 1.5
    })

    await file.dblclick()
    await win.getByRole('button', { name: '导入知识点 ▾' }).waitFor()
    await t.wait(2500)
    await t.shot({
      title: '内容完整保留',
      text: '题目、变式题（a. b. c.）、答案、解析、公式、作答留白、换页都保留；页眉右侧是教案名“：”之前的部分。选项排在表格里的选择题会按格取出选项。',
      highlight: win.locator('.preview-pages section').first(),
      zoom: 1.2,
      cursor: false
    })

    const q = win.locator('.outline-item--question').first()
    await q.scrollIntoViewIfNeeded()
    await q.click()
    await t.wait(1000)
    await win.locator('.inspector-tabs').getByRole('radio', { name: '仅教师版' }).click()
    await t.wait(1000)
    await t.shot({
      title: '审题与重点题也带过来',
      text: '解析中的“审题：…”单独放进题目的“审题”，墨案中勾了“重点”的题目标为重点题；它们都在属性面板的“仅教师版”页。墨案的难度默认不显示，可在“版式设置”中打开。',
      highlight: win.locator('aside.inspector'),
      zoom: 1.6,
      cursor: false
    })

    // 导入知识点
    const kBtn = win.getByRole('button', { name: '导入知识点 ▾' })
    const first = win.locator('.outline-list .outline-item').first()
    await first.click()
    await t.wait(500)
    await kBtn.click()
    const kWord = win.getByText('Word 文档…', { exact: true })
    await t.shot({
      title: '导入知识点',
      text: '“导入知识点 ▾”可以从 Word 文档或图片导入知识梳理，插入到当前选中内容之后。“一、……”开头的标题做成一个个知识点，其下“1.”开头的条目不会被当成题目。',
      highlight: kWord,
      zoom: 1.9
    })
    await t.mockOpen(t.sample('物理知识点手册_光', '教案_T_知识点清单-光.docx'))
    await kWord.first().click()
    await win.locator('.export-toast').first().waitFor({ timeout: 30000 })
    await t.wait(1500)
    await win.locator('.export-toast-close').first().click().catch(() => {})
    await t.wait(600)
    const k = win.locator('.outline-item--knowledge').first()
    await k.scrollIntoViewIfNeeded()
    await k.click()
    await t.wait(1500)
    await t.shot({
      title: '知识点已导入',
      text: '每个知识点有标题、内容与插图，可以设置留白、跨页与换页；红色加粗等“重点”格式保留，在知识点手册的学生版中会挖空成横线用于默写。',
      highlight: k,
      zoom: 1.4
    })
  }
}
