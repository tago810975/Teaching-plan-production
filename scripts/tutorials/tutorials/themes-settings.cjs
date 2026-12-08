/** 软件设置与配色主题 */
const fs = require('fs')
const path = require('path')

module.exports = {
  title: '软件设置与配色主题',
  description: '首页“设置…”：配色主题（含“赤黑”“月潮”两套风格主题）、教学案库位置、默认格式预设、公式字母、导出选项，以及 AI 自动识别的连接。',
  prepare({ home }) {
    fs.mkdirSync(path.join(home, '.workbuddy'), { recursive: true })
    fs.mkdirSync(path.join(home, '.gemini', 'config'), { recursive: true })
  },
  async run(t) {
    const { win } = t
    await t.newProject('动态圆专题')
    await t.importWord(t.sample('2026秋季高二物理敏思_动态圆专题', '教案_T_动态圆专题.docx'))
    await win.locator('.tabbar').getByText('首页').first().click()
    await t.wait(1000)

    const openSettings = async () => {
      await win.getByRole('button', { name: /^设置/ }).first().click()
      await win.locator('dialog.settings-dialog').waitFor()
      await t.wait(800)
    }
    const dlg = win.locator('dialog.settings-dialog')
    const group = (legend) => dlg.locator('fieldset', { has: win.locator('legend', { hasText: legend }) }).first()
    const closeSettings = async () => {
      await dlg.locator('.dialog-actions button').last().click()
      await t.wait(1200)
    }

    await t.shot({
      title: '打开“设置…”',
      text: '首页左侧栏点“设置…”。这里的设置对本机所有教学案生效，保存在本机。',
      highlight: win.getByRole('button', { name: /^设置/ }).first(),
      zoom: 1.7
    })
    await openSettings()
    await t.shot({
      title: '配色主题',
      text: '常规配色有青灰（默认）、暖纸、雾蓝、素白、深色，只换颜色；“赤黑”“月潮”是风格主题，带有动效。点一下立即生效。配色只改软件界面，预览页面与导出的 Word 不受影响。',
      highlight: group('配色'),
      zoom: 1.6
    })
    await t.shot({
      reuse: true,
      title: '教学案库、导入与导出',
      text: '可以更改教学案库的位置、导入时默认格式预设、公式字母默认正斜体、默认预览缩放比例、快捷键自定义，以及是否默认导出“知识点重点难点汇总”。',
      highlight: group('导入'),
      zoom: 1.3,
      cursor: false
    })
    const mcp = group('AI 自动识别')
    await t.shot({
      reuse: true,
      title: 'AI 自动识别（MCP 连接）',
      text: '连接 WorkBuddy、Antigravity（反重力）、Claude 桌面版或 DeepSeek Harness 后，从图片导入、AI 重绘或补写解析时无需复制粘贴，结果自动回到软件。',
      highlight: mcp,
      zoom: 1.6
    })

    // 赤黑
    await t.center(group('配色'))
    await group('配色').getByRole('radio', { name: /赤黑/ }).click()
    await t.wait(1500)
    const effects = dlg.locator('fieldset').filter({ hasText: '斜幕' }).first()
    await t.shot({
      title: '风格主题的动效可以逐项关闭',
      text: '选了风格主题后，下方可以逐项开关它的动效，关掉的改用常规主题的效果。系统开启“减弱动态效果”时，动画自动关闭。',
      highlight: (await effects.count()) > 0 ? effects : group('配色'),
      zoom: 1.4
    })
    await closeSettings()
    await win.locator('.tabbar').getByText('动态圆专题').first().click()
    await t.wait(2500)
    await t.shot({
      title: '风格主题“赤黑”',
      text: '红黑白高反差，直角与斜切色块，标题是剪报拼贴字；悬停条目下有游移的红白四边形，切换标签页时一道斜幕扫过。',
      cursor: false
    })

    // 月潮
    await win.locator('.tabbar').getByText('首页').first().click()
    await t.wait(1500)
    await openSettings()
    await group('配色').getByRole('radio', { name: /月潮/ }).click()
    await t.wait(1200)
    await closeSettings()
    await win.locator('.tabbar').getByText('动态圆专题').first().click()
    await t.wait(3500)
    await t.shot({
      title: '风格主题“月潮”',
      text: '深海蓝与青色辉光，标题逐字从水中浮起；切换标签页时旧页面向后仰倒下沉，海水从上往下灌入。中间的预览始终是白纸黑字。',
      cursor: false
    })
  }
}
