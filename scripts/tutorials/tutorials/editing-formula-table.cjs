/** 知识点重点、文字格式、表格编辑、可视化公式 */
module.exports = {
  title: '知识点重点、文字格式、表格与可视化公式',
  description: '给知识点标出“重点”，在预览中直接选字改格式，编辑表格（合并单元格、列宽），点击公式可视化修改。',
  async run(t) {
    const { win } = t
    await t.newProject('光')
    await t.importWord(t.sample('物理知识点手册_光', '教案_T_知识点清单-光.docx'), '导入知识点 ▾')
    const inspector = win.locator('aside.inspector')

    // 1. 重点
    const k = win.locator('.outline-item--knowledge').nth(1)
    await k.click()
    await t.wait(1200)
    const content = inspector.locator('textarea').first()
    const phrase = await content.evaluate((el) => {
      const m = /[一-龥]{4,6}/.exec(el.value.slice(20))
      if (!m) return null
      const start = 20 + m.index
      el.focus()
      el.setSelectionRange(start, start + m[0].length)
      return m[0]
    })
    const keyBtn = inspector.locator('.format-keypoint').first()
    await keyBtn.click()
    await t.wait(1200)
    await t.shot({
      title: '把关键内容设为“重点”',
      text: `在输入框中选中文字（这里是“${phrase}”），点格式工具栏最前面的“重点”，设为红色加粗下划线，再点一次取消。知识点手册的学生版会把重点挖空成横线，用于默写。`,
      highlight: keyBtn,
      zoom: 1.8
    })

    // 2. 预览中选字改格式
    const para = win.locator('.preview-pages [data-block-id]').filter({ hasText: /[一-龥]{20}/ }).nth(3)
    await t.center(para)
    const pb = await para.boundingBox()
    await win.mouse.move(pb.x + 40, pb.y + 8)
    await win.mouse.down()
    await win.mouse.move(pb.x + 220, pb.y + 8, { steps: 8 })
    await win.mouse.up()
    await t.wait(800)
    await t.shot({
      title: '在预览中直接选字改格式',
      text: '在预览中拖选文字或公式，上方出现工具条：加粗、倾斜、下划线、设为重点、改颜色，以及所在段的对齐。属性面板中也可以用 Ctrl+B / I / U。',
      highlight: win.locator('.selection-toolbar'),
      zoom: 1.8,
      mouse: false
    })
    await win.mouse.click(5, 300)
    await t.wait(400)

    // 3. 表格
    const ks = win.locator('.outline-item--knowledge')
    const n = await ks.count()
    let found = false
    for (let i = 0; i < n && !found; i++) {
      await ks.nth(i).click()
      await t.wait(500)
      found = await inspector.getByRole('button', { name: /^编辑表格/ }).first().isVisible().catch(() => false)
    }
    if (!found) throw new Error('没有找到带表格的知识点')
    await t.wait(800)
    const editTable = inspector.getByRole('button', { name: /^编辑表格/ }).first()
    await t.center(editTable)
    await t.shot({
      title: '表格：插入或编辑',
      text: '输入框中的表格显示为 ⟦表格N⟧。点下方“编辑表格”修改，“插入表格”新建；删掉 ⟦表格N⟧ 即删除表格。从 Word 导入的表格保留合并单元格、列宽与底纹。',
      highlight: editTable,
      zoom: 1.8
    })
    await editTable.click()
    await t.wait(1200)
    const dlg = win.locator('dialog.table-editor')
    const cells = dlg.locator('td, th, [contenteditable], textarea')
    await cells.nth(0).click().catch(() => {})
    await cells.nth(1).click({ modifiers: ['Shift'] }).catch(() => {})
    await t.wait(600)
    await t.shot({
      title: '表格编辑器',
      text: '插入、删除行列；按住 Shift 点另一个单元格选中一片后“合并单元格”，光标在合并单元格中时可“拆分单元格”；列宽按厘米设置，或“平均分布”“自动”。编辑器有自己的撤销与重做。',
      highlight: dlg,
      zoom: 1.1,
      cursor: false
    })
    await dlg.getByRole('button', { name: /取消|关闭/ }).first().click().catch(() => win.keyboard.press('Escape'))
    await t.wait(800)
    await t.shot({
      title: '在预览中拖动列宽',
      text: '也可以在预览中直接拖动表格的竖线调整列宽，预览与导出的 Word 一致。',
      highlight: win.locator('.preview-pages table').first(),
      zoom: 1.4,
      cursor: false
    })

    // 4. 公式
    const math = win.locator('.preview-pages .math--editable').nth(2)
    await t.center(math)
    await math.click()
    await t.wait(1500)
    await t.shot({
      title: '点击公式，可视化编辑',
      text: '在预览中点击任意公式，打开公式编辑器：直接输入、点模板按钮插入分数、根号、上下标，或打开数学键盘。从 Word 导入的公式如果没有改动，导出时原样保留。',
      highlight: win.locator('dialog.formula-dialog'),
      zoom: 1.2,
      cursor: false
    })
    await win.locator('dialog.formula-dialog').getByRole('button', { name: /取消/ }).first().click().catch(() => win.keyboard.press('Escape'))
    await t.wait(800)

    // 5. 插入公式、字体、填空
    await ks.nth(0).click()
    await t.wait(1000)
    const insertMath = inspector.getByText('插入公式…', { exact: true }).first()
    await t.center(insertMath)
    await t.shot({
      title: '插入公式、填空与字体',
      text: '“插入公式…”在光标处插入新公式。填空写成一串下划线（至少 3 个，每 2 个占 1 个字宽）。各输入框标题旁可以选字体：随样式、宋体、黑体、楷体、仿宋，预览与导出一致。',
      highlight: insertMath,
      zoom: 1.8
    })

    // 6. 公式字母正体 / 斜体
    await t.openOutlineSettings()
    await win.locator('.outline-item--header', { hasText: '版式设置' }).click()
    await t.wait(1000)
    const upright = inspector.locator('fieldset', { hasText: '公式字母' }).first()
    await t.center(upright)
    await t.shot({
      title: '公式字母用正体还是斜体',
      text: '公式中的字母默认用正体（不倾斜），预览与导出一致。“版式设置 → 公式字母”可以为这份教学案切换正体或斜体，首页“设置…”中可以设默认。',
      highlight: upright,
      zoom: 1.7
    })
  }
}
