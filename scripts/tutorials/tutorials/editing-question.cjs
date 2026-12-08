/** 题目编辑：版式设置、难度、变式题、审题与重点题、右键快捷、多选合并、剪切粘贴、拖动、作业单 */
module.exports = {
  title: '题目编辑、综合题与快捷排版',
  description: '设置难度、变式题、审题与重点题；用右键快捷窗口排版；大纲中多选合并成综合题、剪切粘贴与拖动排序；插入作业单。',
  async run(t) {
    const { win } = t
    await t.newProject('动态圆专题')
    await t.importWord(t.sample('2026秋季高二物理敏思_动态圆专题', '教案_T_动态圆专题.docx'))
    const inspector = win.locator('aside.inspector')
    const field = (label) => inspector.locator('.field', { has: win.locator('.field-label', { hasText: new RegExp(`^${label}`) }) }).first()

    // 版式设置
    await t.openOutlineSettings()
    await win.locator('.outline-item--header', { hasText: '版式设置' }).click()
    await t.wait(1000)
    await t.shot({
      title: '版式设置：整题同页还是允许跨页',
      text: '大纲顶部“版式设置”中，教案、学案分别设置：教案默认允许跨页以节省纸张，学案默认整题同页。允许跨页时题干与第一行选项保持同页，其余选项、答案、解析可以跨页。',
      highlight: inspector.locator('fieldset').first(),
      zoom: 1.6
    })
    const optional = inspector.locator('fieldset', { hasText: '题目可选项' }).first()
    await t.center(optional)
    for (const name of ['审题', '重点题']) await optional.getByLabel(name).check()
    await t.wait(600)
    await t.shot({
      title: '打开“审题”和“重点题”',
      text: '“题目可选项”中可以为这份教学案打开审题与重点题（数学教学案默认打开）。关闭后编辑面板中不显示、不排版，已填写的内容保留。',
      highlight: optional,
      zoom: 1.7
    })

    // 难度
    const q1 = win.locator('.outline-item--question').first()
    await q1.scrollIntoViewIfNeeded()
    await q1.click()
    await t.wait(1200)
    await inspector.locator('button', { hasText: 'B ★★' }).first().click()
    await t.wait(1200)
    await t.shot({
      title: '设置难度',
      text: '选中题目，在属性面板设难度：A ★ 简单、B ★★ 中等、C ★★★ 难。题干开头显示【B】★★，大纲中也标出；显示等级、星级还是两者都显示，在版式设置中选。',
      highlight: field('难度'),
      zoom: 1.6
    })

    // 变式题
    const q2 = win.locator('.outline-item--question').nth(1)
    await q2.click()
    await t.wait(1000)
    await inspector.getByText('变式题（题号 a. b. c.）').click()
    await t.wait(1200)
    await t.shot({
      title: '变式题：题号 a. b. c.',
      text: '勾选“变式题”，这道题编为 a.，接在上一道题之后，不占用数字题号（1. a. b. 2. …）。导出 Word 时数字题号仍是自动编号。',
      highlight: q2,
      zoom: 1.6
    })

    // 仅教师版：重点题、审题
    await q1.click()
    await t.wait(1000)
    await win.locator('.inspector-tabs').getByRole('radio', { name: '仅教师版' }).click()
    await t.wait(800)
    await inspector.getByText('重点题', { exact: true }).first().click()
    const review = field('审题').locator('textarea').first()
    await t.center(review)
    await review.fill('粒子速度方向一定、大小不同：轨迹圆心都在过入射点、垂直于速度的直线上，用放缩圆找临界轨迹。')
    await t.wait(1500)
    await t.shot({
      title: '仅教师版：重点题与审题',
      text: '属性面板“仅教师版”页中是答案、知识点、重点、难点、审题、解析等，只出现在教案中。勾选“重点题”后题干前显示红色【重点题】；审题排在解析之前。',
      highlight: field('审题'),
      zoom: 1.5
    })

    // 右键快捷窗口
    const block = win.locator('.preview-pages [data-block-id]').filter({ hasText: '【B】' }).first()
    const target = (await block.count()) > 0 ? block : win.locator('.preview-pages .is-selected').first()
    await target.click({ button: 'right', position: { x: 120, y: 12 } })
    await t.wait(1000)
    await t.shot({
      title: '右键快捷窗口',
      text: '在预览或大纲中右键一道题：直接改难度、选项排布、整题同页、题后留白、从新的一页开始，还有上移、下移、删除、复制、剪切、粘贴。',
      highlight: win.locator('.quick-menu').first(),
      zoom: 1.5
    })
    await win.keyboard.press('Escape')
    await t.wait(500)

    // 多选合并成综合题
    const items = win.locator('.outline-item--question')
    await items.nth(3).scrollIntoViewIfNeeded()
    await items.nth(3).click()
    await items.nth(4).click({ modifiers: ['Shift'] })
    await t.wait(600)
    await items.nth(4).click({ button: 'right' })
    await t.wait(1000)
    await t.shot({
      title: '多选后批量操作',
      text: '大纲中按住 Shift 点击连选、按住 Ctrl 点选，再右键：统一改难度、选项排布、同页、留白，或批量复制、剪切、删除；选中的都是题目时还可以“合并成综合题”。',
      highlight: win.locator('.quick-menu').first(),
      zoom: 1.5
    })
    await win.locator('.quick-menu').getByRole('button', { name: '合并成综合题' }).click()
    await t.wait(1500)
    const comp = win.locator('.outline-item--composite').first()
    await comp.scrollIntoViewIfNeeded()
    await t.shot({
      title: '合并成综合题',
      text: '两道题合并成一道综合题，可以再加标题、背景材料与配图，答案可集中在最后或分到各小题。右键综合题点“拆成单题”可以拆回去，都能一步撤销。',
      highlight: comp,
      zoom: 1.6
    })

    // 剪切与粘贴
    const k = win.locator('.outline-item--knowledge').nth(2)
    await k.scrollIntoViewIfNeeded()
    await k.click()
    await t.wait(500)
    await win.keyboard.press('Control+X')
    await t.wait(1000)
    await t.shot({
      title: '复制、剪切、粘贴任意内容',
      text: '选中题目、综合题、知识点、标题、正文段落或作业单后按 Ctrl+C / Ctrl+X，再到要放的位置按 Ctrl+V，粘贴到所选内容下方。剪切的内容先变半透明，粘贴后才移走；也能跨标签页粘贴到另一份教学案。',
      highlight: k,
      zoom: 1.6
    })
    await win.keyboard.press('Escape')
    await t.wait(500)

    // 拖动排序
    const from = win.locator('.outline-item--question').nth(1)
    const to = win.locator('.outline-item--question').nth(3)
    await from.scrollIntoViewIfNeeded()
    const a = await from.boundingBox()
    const b = await to.boundingBox()
    await win.mouse.move(a.x + 60, a.y + a.height / 2)
    await win.mouse.down()
    await t.wait(500)
    for (let i = 1; i <= 8; i++) {
      await win.mouse.move(a.x + 60, a.y + a.height / 2 + ((b.y + b.height * 0.3 - a.y - a.height / 2) * i) / 8)
      await t.wait(40)
    }
    await t.wait(300)
    await t.shot({
      title: '按住拖动调整顺序',
      text: '在大纲中按住一项约 0.3 秒即可拖动，插入线指示放下的位置；拖动时可以滚动滚轮，按 Esc 取消。题目可以拖进、拖出综合题。',
      highlight: win.locator('nav.outline'),
      zoom: 1.6,
      cursor: false,
      mouse: false
    })
    await win.keyboard.press('Escape')
    await win.mouse.up()
    await t.wait(500)

    // 作业单
    await win.getByRole('button', { name: '添加 ▾' }).click()
    await t.wait(600)
    const ws = win.locator('.menu-popup [role=menuitem]', { hasText: '作业单' }).last()
    await t.shot({
      title: '插入作业单',
      text: '“添加 ▾”菜单中可以加题目、知识点、标题、正文段落；预制模块“作业单”从新的一页开始，带大标题和“姓名 / 教室 / 正确率”栏，其后的题号从 1 重新编排。',
      highlight: ws,
      zoom: 1.7
    })
  }
}
