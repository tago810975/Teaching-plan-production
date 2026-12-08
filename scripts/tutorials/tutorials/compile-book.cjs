/** 目录、合订成册与提取独立作业册 / 知识梳理 */
module.exports = {
  title: '目录、合订成册与提取作业册',
  description: '首页多选多份教学案一键合订成册，自动生成带动态页码的目录并自定义目录样式，以及按小标题提取独立作业册与知识梳理。',
  async run(t) {
    const { win } = t

    // 准备两份教学案（分别导入动态圆和组卷网作业）
    await t.newProject('第一讲 动态圆专题')
    await t.importWord(t.sample('2026秋季高二物理敏思_动态圆专题', '教案_T_动态圆专题.docx'))
    await win.getByRole('button', { name: '保存', exact: true }).click()
    await t.wait(600)

    await win.locator('.tabbar').getByText('首页').first().click()
    await t.wait(600)
    await t.newProject('第二讲 电磁场综合')
    await t.importWord(t.sample('组卷网_高中物理作业', '组卷网_2026年11月6日高中物理作业.docx'))
    await win.getByRole('button', { name: '保存', exact: true }).click()
    await t.wait(600)

    // 回到首页 → 教学案库，多选两份教学案
    await win.locator('.tabbar').getByText('首页').first().click()
    await t.wait(800)
    await win.locator('.home-side button', { hasText: '教学案库' }).first().click()
    await t.wait(1000)

    const rows = win.locator('.home-main tr.home-row').filter({ hasText: /第[一二]讲/ })
    await rows.nth(0).click()
    await rows.nth(1).click({ modifiers: ['Control'] })
    await t.wait(800)

    await t.shot({
      title: '多选教学案，一键合订成册',
      text: '在首页勾选（或按住 Ctrl / Shift 多选）至少 2 份教学案后，顶部批量栏出现“合订成册…”，也可以右键已选条目启动。',
      highlight: win.locator('.home-batch-bar').first(),
      zoom: 1.4
    })

    await win.locator('.home-batch-bar').getByRole('button', { name: '合订成册…' }).click()
    const dlg = win.locator('dialog.compile-book-dialog')
    await dlg.waitFor()
    await dlg.locator('#compile-book-name').fill('高二物理磁场专题合订本')
    await t.wait(600)

    await t.shot({
      title: '调整装订顺序与合订名称',
      text: '输入合订册名称，可以按名称一键排序，或点 ↑ ↓ 调整各份教学案的装订顺序。',
      highlight: dlg.locator('.compile-book-list').first(),
      zoom: 1.4
    })

    await t.shot({
      reuse: true,
      title: '设置分页、重编题号与自动目录',
      text: '勾选每份文档另起一页、开头题号从 1 重编、缺失时用文档名补齐大标题，以及开头自动生成目录（支持自定义目录标题、字号与引导符）。',
      highlight: dlg.locator('.compile-book-options').first(),
      zoom: 1.35,
      cursor: false
    })

    await dlg.locator('.dialog-actions button.primary').click()
    await win.getByRole('button', { name: '提取 ▾' }).waitFor({ timeout: 30000 })
    await t.wait(2000)

    await t.shot({
      title: '合订成册完成，自动生成动态目录',
      text: '合订后的教学案自动在开头插入目录，列出各份教学案的大标题与实时页码；正文增删或分页变化时页码自动更新，导出 Word 与 PDF 完全一致。',
      highlight: win.locator('.preview-pages section').first(),
      zoom: 1.2,
      cursor: false
    })

    const tocItem = win.locator('.outline-item', { hasText: '目录' }).first()
    await tocItem.click()
    await t.wait(1000)
    await t.shot({
      title: '自定义目录样式与独立目录节',
      text: '选中大纲中的“目录”（或用“添加 ▾ → 目录”插入），可在右侧调整标题、字号、引导符图样与行距；勾选“目录独立成节”可让目录页不显示页眉页脚、正文从第 1 页起编页。',
      highlight: win.locator('aside.inspector').first(),
      zoom: 1.4,
      cursor: false
    })

    const extractBtn = win.getByRole('button', { name: '提取 ▾' })
    await extractBtn.click()
    await t.wait(600)
    await t.shot({
      title: '按小标题提取独立作业册 / 知识梳理',
      text: '点击顶栏“提取 ▾”（或大纲设置区、首页右键），可按“课后练习 / 作业单 / 知识梳理 / 知识点”等小标题规则把专项内容提取成独立新教学案。',
      highlight: extractBtn,
      zoom: 1.6
    })

    await win.getByText('提取独立作业册…', { exact: true }).first().click()
    await win.locator('dialog[open]').waitFor()
    await t.wait(800)
    await t.shot({
      title: '提取设置：关键词、大标题与自动目录',
      text: '支持自定义匹配关键词、勾选保留所属大标题以及为提取出的作业册自动生成目录，确认后生成新教学案并直接打开。',
      highlight: win.locator('dialog[open]').first(),
      zoom: 1.35,
      cursor: false
    })
  }
}
