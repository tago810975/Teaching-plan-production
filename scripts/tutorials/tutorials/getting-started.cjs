/** 快速上手：新建教学案 → 导入 Word 题目 → 三栏界面 → 学生版 → 导出 */
module.exports = {
  title: '快速上手：新建教学案、导入题目、导出教案与学案',
  description: '从新建一份教学案开始，导入 Word 题目，认识三栏编辑界面，最后一次导出教师版与学生版两份 Word。',
  async run(t) {
    const { win } = t
    const newBtn = win.locator('button.home-new')
    await t.shot({
      title: '从首页开始',
      text: '左侧是“新建教学案”“从 Word 文档新建”“从墨案导入”“打开”，下面是最近文件、教学案库、常用目录、文档分组和本机文件夹。点“新建教学案”。',
      highlight: newBtn,
      zoom: 1.7
    })
    await newBtn.click()
    await win.locator('#new-project-name').fill('动态圆专题')
    await t.shot({
      title: '输入名称，选择格式预设',
      text: '名称同时是文件名，以后可以改。格式预设决定标题、栏目与页眉的样式：“教学案”或“题型整理”。文件默认保存在教学案库。',
      highlight: win.locator('#new-project-preset'),
      zoom: 1.5
    })
    await win.getByRole('button', { name: '创建', exact: true }).click()
    await t.wait(2500)
    const importBtn = win.getByRole('button', { name: '导入题目 ▾' })
    await t.shot({
      title: '新的教学案已打开',
      text: '每份教学案占一个标签页，可以同时打开多份。空白的教学案已经带好了页眉，接下来导入题目。',
      highlight: importBtn,
      zoom: 1.6
    })
    await importBtn.click()
    const wordItem = win.getByText('Word 文档…', { exact: true })
    await t.shot({
      title: '从 Word 文档导入题目',
      text: '点“导入题目 ▾ → Word 文档…”，选择题库文档或组卷网下载的 docx。也可以选“图片”，交给 AI 识别。',
      highlight: wordItem,
      zoom: 1.9
    })
    await t.mockOpen(t.sample('2026秋季高二物理敏思_动态圆专题', '教案_T_动态圆专题.docx'))
    await wordItem.first().click()
    await t.wait(6000)
    await t.shot({
      title: '自动识别完成',
      text: '题号、选项、答案、解析、公式和插图都识别好了。右下角提示导入了多少道题，以及需要核对的地方。',
      highlight: win.locator('.export-toast'),
      zoom: 1.6,
      cursor: false
    })
    await win.locator('.export-toast-close').first().click()
    await t.wait(600)
    await t.shot({
      title: '左栏：大纲',
      text: '按栏目、知识点、题型分组列出全部内容，题目后面显示难度。点一项即可定位；按住约 0.3 秒可以拖动排序。',
      highlight: win.locator('nav.outline'),
      zoom: 1.7,
      cursor: false
    })
    await t.shot({
      reuse: true,
      title: '中栏：分页预览',
      text: '按 A4 纸张实时分页，看到的就是导出的 Word 效果。点击预览中的任意一行，右侧会跳到对应的输入框。',
      highlight: win.locator('.preview'),
      zoom: 1.35,
      cursor: false
    })
    await t.shot({
      reuse: true,
      title: '右栏：属性面板',
      text: '选中内容后在这里修改：文字格式、难度、题干、选项、插图位置与大小等。左右两栏的宽度都可以拖动调整。',
      highlight: win.locator('aside.inspector'),
      zoom: 1.7,
      cursor: false
    })
    const q = win.locator('.outline-item--question').first()
    await q.scrollIntoViewIfNeeded()
    await q.click()
    await t.wait(1500)
    await t.shot({
      title: '点大纲中的一道题',
      text: '预览自动滚到这道题，右侧显示它的难度、题干、选项和题图设置；“仅教师版”页里是答案、解析、知识点等。',
      highlight: q,
      zoom: 1.5
    })
    const pages = async () => (await win.locator('.page-count').textContent()).replace(/\D/g, '')
    const teacherPages = await pages()
    const student = win.getByRole('radio', { name: '学生版（学案）' })
    await student.click()
    await t.wait(2500)
    await t.shot({
      title: '切换到学生版预览',
      text: `顶部切到“学生版（学案）”，答案、解析等教师内容自动隐藏。这份教学案从教案的 ${teacherPages} 页变成学案的 ${await pages()} 页。`,
      highlight: student,
      zoom: 1.4
    })
    await win.getByRole('radio', { name: '教师版（教案）' }).click()
    await t.wait(1500)
    await win.getByRole('button', { name: '导出…' }).click()
    await t.wait(800)
    await t.shot({
      title: '导出 Word / PDF',
      text: '点顶栏“导出…”（Ctrl+E），勾选“教案”和“学案”，可同时或分别导出 Word（.docx）与矢量 PDF（.pdf），也可另外导出“知识点重点难点汇总”。',
      highlight: win.locator('dialog[open] .field').first(),
      zoom: 1.5
    })
    await win.locator('dialog[open] .dialog-actions button.primary').click()
    await win.locator('.export-toast').waitFor({ timeout: 30000 })
    await t.shot({
      title: '完成：教案与学案两份 Word',
      text: '得到 (T) 教师版与 (S) 学生版两个文档，公式、表格、题号都是 Word 原生格式，其他老师可以直接编辑。点文件名即可用 Word 打开。',
      highlight: win.locator('.export-toast'),
      zoom: 1.6,
      cursor: false
    })
  }
}
