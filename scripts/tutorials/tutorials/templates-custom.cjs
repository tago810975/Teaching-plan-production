/** 格式预设（教学案 / 题型整理）与自制模板 */
const fs = require('fs')
const path = require('path')

const SAMPLE = '示例_放缩圆母题01.tplan'

module.exports = {
  title: '格式预设与自制模板',
  description: '两套内置格式预设“教学案”与“题型整理”的区别；复制内置模板、修改后重新载入，导出 zip 分享给其他老师。',
  async prepare({ home, repo, sample }) {
    // 示例工程的页眉是机构专用的（Logo、电话、水印）：截图用的副本换成通用页眉，仓库中的文件不改
    const JSZip = require(path.join(repo, 'node_modules/jszip'))
    const zip = await JSZip.loadAsync(fs.readFileSync(sample('物理题型整理_放缩圆', SAMPLE)))
    const project = JSON.parse(await zip.file('project.json').async('string'))
    project.header = { left: '秋季学期', phone: '', right: project.header.right }
    zip.file('project.json', JSON.stringify(project))
    const out = new JSZip()
    for (const name of Object.keys(zip.files)) {
      if (zip.files[name].dir) continue
      out.file(name, await zip.file(name).async('uint8array'), { compression: name === 'mimetype' ? 'STORE' : 'DEFLATE' })
    }
    const dir = path.join(home, 'Documents', '教学案')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, SAMPLE), await out.generateAsync({ type: 'nodebuffer' }))
  },
  async run(t) {
    const { win } = t
    await win.locator('button.home-new').click()
    await t.wait(800)
    await t.shot({
      title: '新建时选择格式预设',
      text: '内置两套通用预设：“教学案”有大标题、栏目标题（知识梳理 / 例题精讲 / 课堂练习……）、题型分组与作业单；“题型整理”一份讲一道例题，题目不编号。首页“设置…”中可以设导入时的默认预设。',
      highlight: win.locator('#new-project-preset'),
      zoom: 1.6
    })
    await win.locator('dialog[open] .dialog-actions').getByRole('button', { name: '取消' }).click()
    await t.wait(500)

    // 打开题型整理示例
    await win.locator('.home-side button', { hasText: '教学案库' }).first().click()
    await t.wait(1000)
    await win.getByText(SAMPLE.replace('.tplan', ''), { exact: false }).last().dblclick()
    await win.getByRole('button', { name: '导出 Word…' }).waitFor()
    await t.wait(2500)
    await t.shot({
      title: '“题型整理”的样子',
      text: '例题之后是审题（灰底注释框，①②③ 条目）、解题（“思维过程 / 书写过程”对照表）、易错提醒与题后归纳；标题用黑体，默认 1.3 倍行距，页眉不加“(教案)”“(学案)”。',
      highlight: win.locator('.preview-pages section').first(),
      zoom: 1.15,
      cursor: false
    })

    const student = win.getByRole('radio', { name: '学生版（学案）' })
    await student.click()
    await t.wait(2000)
    const table = win.locator('.preview-pages table').first()
    await t.center(table)
    await t.shot({
      title: '学生版：书写栏换成虚线格',
      text: '学生版中，对照表右侧的“书写过程”换成虚线格，留给学生书写；行数在表格编辑器中设置（“当前单元格在学生版换成书写横线 N 行”）。',
      highlight: table,
      zoom: 1.4,
      cursor: false
    })
    await win.getByRole('radio', { name: '教师版（教案）' }).click()
    await t.wait(800)

    await win.getByRole('button', { name: '添加 ▾' }).click()
    await t.wait(600)
    await t.shot({
      title: '题型整理的预制模块',
      text: '“添加 ▾”中有题型整理专用的预制模块：整份骨架、审题注释框、思维过程 / 书写过程对照表与续表；正文段落可以勾选“灰色底纹（注释框）”。',
      highlight: win.locator('.menu-popup'),
      zoom: 1.4
    })
    await win.keyboard.press('Escape')
    await t.wait(400)

    // 模板
    await win.locator('.tab-bar, .tabbar').getByText('首页').first().click().catch(() => win.getByRole('button', { name: /首页/ }).first().click())
    await t.wait(1000)
    await win.getByRole('button', { name: /^模板/ }).first().click()
    const dlg = win.locator('dialog.templates-dialog')
    await dlg.waitFor()
    await t.wait(1200)
    await t.shot({
      title: '模板管理',
      text: '首页“模板…”列出内置模板与自制模板。内置模板不能修改：点“复制为新模板”，复制一份到模板文件夹（文档\\教学案\\模板，升级软件不会覆盖）。',
      highlight: dlg,
      zoom: 1.15,
      cursor: false
    })
    await dlg.getByRole('button', { name: /复制为新模板/ }).first().click()
    await t.wait(1500)
    await t.shot({
      title: '修改后重新载入',
      text: '打开模板文件夹，修改 preset.json（名称、标题格式、行距、栏目名、审题与重点题开关等）与 template.docx（Logo、页眉、水印），再点“重新载入”，新建教学案时就能选它。载入失败的模板会列出原因。',
      highlight: dlg.getByRole('button', { name: '重新载入' }),
      zoom: 1.5
    })
    await t.shot({
      reuse: true,
      title: '导出 zip，分享给其他老师',
      text: '点模板的“导出为 zip”发给其他老师，对方在“模板…”中点“导入模板…”即可装上。制作新预设的完整说明见仓库中的《模板制作指南》。',
      highlight: dlg.getByRole('button', { name: /导入模板/ }),
      zoom: 1.5
    })
  }
}
