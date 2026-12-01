/** 插图排版：位置、拖动缩放、双向定位、转移、答案与解析插图、选项图片 */
module.exports = {
  title: '插图位置、拖动缩放、转移与选项图片',
  description: '题图的 7 种位置与文字环绕，预览中拖动缩放；插图与属性栏双向定位；把放错的插图转移到别的题目；答案、解析插图与图片选项。',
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
    const place = figGroup.locator('select').first()
    await t.center(place)
    await t.shot({
      title: '选择插图位置',
      text: '选中题目，属性面板“题图”中选位置：题干下方、居中、题干右侧（文字环绕）、选项或小问右侧、某个小问下方、全部文字下方，或自由位置（可任意拖动）。',
      highlight: place,
      zoom: 1.8
    })

    await place.selectOption({ label: '题干右侧（文字环绕）' })
    await t.wait(1800)
    // 预览中这道题的插图：此时在页面右侧、可见区域内的那张
    const imgs = win.locator('.preview-pages img')
    let rightFig = null
    for (let i = 0; i < (await imgs.count()) && rightFig === null; i++) {
      const b = await imgs.nth(i).boundingBox()
      if (b && b.y > 120 && b.y < 800 && b.x > 700 && b.x < 1050) rightFig = imgs.nth(i)
    }
    if (rightFig === null) throw new Error('没有找到右侧的插图')
    const figBox = await t.box(rightFig)
    await t.shot({
      title: '题干右侧，文字环绕',
      text: '插图移到题干右侧，文字自动绕开；右侧有图时，每行 2 项或 4 项的选项会按图的宽度自动调整间距，与图同行排列。',
      highlight: figBox,
      zoom: 1.3,
      cursor: false
    })

    await t.shot({
      reuse: true,
      title: '拖动缩放、上下拖动',
      text: '选中题目后，在预览中拖动图片右下角即可等比缩放；右侧的图可以上下拖动，自由位置的图可以任意拖动。也可以在属性面板中按厘米输入宽度。',
      highlight: figBox,
      zoom: 1.7
    })

    // 转移
    const transfer = figGroup.getByRole('button', { name: /^转移/ }).first()
    await t.center(transfer)
    await transfer.click()
    await t.wait(1200)
    await t.shot({
      title: '把放错的插图转移到别处',
      text: '插图放错了题目（如识别错位）时点“转移…”：一键移到上一题、下一题，或选任意题目、知识点、综合题，以及题图、答案插图、解析插图之间互转，可以一步撤销。右键预览中的插图也有“转移到…”。',
      highlight: win.locator('dialog.figure-transfer'),
      zoom: 1.4,
      cursor: false
    })
    await win.locator('dialog.figure-transfer').getByRole('button', { name: '取消' }).click().catch(() => win.keyboard.press('Escape'))
    await t.wait(600)

    // 右键插图
    await rightFig.click({ button: 'right' })
    await t.wait(1000)
    await t.shot({
      title: '右键插图的快捷窗口',
      text: '右键预览中的插图：改位置、宽度，前移后移、删除，变清晰、去白底等。左键点预览中的插图，属性面板跳到这张图的设置；点属性面板中的缩略图，预览滚到这张图。',
      highlight: win.locator('.quick-menu').first(),
      zoom: 1.5
    })
    await win.keyboard.press('Escape')
    await t.wait(500)

    // 答案、解析插图
    await win.locator('.inspector-tabs').getByRole('radio', { name: '仅教师版' }).click()
    await t.wait(800)
    const addAnswer = inspector.getByText(/^添加答案插图/).first()
    await t.center(addAnswer)
    await t.shot({
      title: '答案插图与解析插图',
      text: '“仅教师版”页可以给答案、解析加插图，只出现在教案中，位置可选某段之后、居中、右侧或自由位置。知识点的插图也一样。',
      highlight: addAnswer,
      zoom: 1.7
    })
    await win.locator('.inspector-tabs').getByRole('radio', { name: '题目' }).click()
    await t.wait(500)

    // 图片选项
    const qs = win.locator('.outline-item--question')
    const n = await qs.count()
    let found = false
    for (let i = 0; i < n && !found; i++) {
      await qs.nth(i).click()
      await t.wait(400)
      found = await inspector.locator('fieldset.option-images').isVisible().catch(() => false)
    }
    if (!found) throw new Error('没有找到图片选项的题目')
    await t.wait(1200)
    const optImgs = inspector.locator('fieldset.option-images')
    await t.center(optImgs)
    await t.shot({
      title: '选项是图片的选择题',
      text: '拖动某个选项图片的右下角只缩放这一张，按住 Shift 全部一起缩放；“选项图片”中可以逐张设宽度、全部缩小或放大 10%、以某个选项为准统一大小。图片变小后，选项会自动改排为每行 2 项或 4 项。',
      highlight: optImgs,
      zoom: 1.5
    })
  }
}
