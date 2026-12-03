import { readFileSync } from 'node:fs'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { buildDocument } from '@core/document/build'
import { writeDocx } from '@core/export/docx-writer'
import { importDocx } from '@core/import/import-docx'
import { splitComposite } from '@core/model/composite-ops'
import { createComposite, createEmptyProject, createQuestion, newId, para, plainText } from '@core/model/factory'
import type { Project } from '@core/model/types'
import { summarizeProject } from '@core/project-file/codec'

const q = (stem: string) => ({ id: newId(), type: 'question' as const, question: createQuestion({ stem: [para(stem)], answer: [para('略')] }) })

function project(): Project {
  const p = createEmptyProject()
  p.blocks = [
    q('单独的第一题'),
    createComposite({
      title: '材料一',
      background: [para('艺术体操中的带操表演……')],
      items: [q('小题甲'), q('小题乙')],
      answer: [para('2.横波 3.向上')],
      analysis: [para('【详解】……')]
    }),
    q('综合题之后的题')
  ]
  return p
}

describe('综合题的排版', () => {
  it('标题、背景、小题（题号连续）、共用答案与详解', () => {
    const ir = buildDocument(project(), 'teacher')
    const rows = ir.paragraphs.map((x) => [x.style, x.label ?? '', x.runs.map((r) => (r.kind === 'text' ? r.text : '')).join('').slice(0, 6)])
    expect(rows.filter((r) => r[0] !== 'answer' || r[1] === '【答案】')).toEqual([
      ['question', '1.', '单独的第一题'],
      ['answer', '【答案】', '略'],
      ['compositeTitle', '', '材料一'],
      ['compositeBackground', '', '艺术体操中的'],
      ['question', '2.', '小题甲'],
      ['answer', '【答案】', '略'],
      ['question', '3.', '小题乙'],
      ['answer', '【答案】', '略'],
      ['answer', '【答案】', '2.横波 3'],
      ['analysis', '', '【详解】……'],
      ['question', '4.', '综合题之后的'],
      ['answer', '【答案】', '略']
    ])
  })

  it('学生版没有共用答案与详解；背景与第一道小题同页', () => {
    const ir = buildDocument(project(), 'student')
    expect(ir.paragraphs.map((x) => x.style)).toEqual(['question', 'compositeTitle', 'compositeBackground', 'question', 'question', 'question'])
    expect(ir.paragraphs[2]!.keepNext).toBe(true)
  })

  it('导出使用模板的“综合题题目”“综合题背景”样式', async () => {
    const bytes = await writeDocx({
      ir: buildDocument(project(), 'teacher'),
      assets: {},
      title: 't',
      template: new Uint8Array(readFileSync('resources/templates/physics-default/template.docx'))
    })
    const doc = await (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string')
    expect(doc).toContain('<w:pStyle w:val="19"/>') // 综合题题目
    expect(doc).toContain('<w:pStyle w:val="20"/>') // 综合题背景
  })
})

describe('题目总数按题号计（首页列表）', () => {
  it('综合题的每道小题各算一道，综合题本身不算', () => {
    const p = project()
    expect(summarizeProject(p).questionCount).toBe(4)
    const labels = buildDocument(p, 'teacher').paragraphs.filter((x) => x.style === 'question' && x.label !== undefined)
    expect(labels.map((x) => x.label)).toEqual(['1.', '2.', '3.', '4.'])
  })
})

describe('导入综合题（期中试卷分析）', async () => {
  const r = await importDocx(new Uint8Array(readFileSync('reference/samples/2026秋季高二物理东湖_期中试卷分析/教案_T_期中试卷分析.docx')))
  const comps = r.blocks.filter((b) => b.type === 'composite')

  it('4 道综合题，共 21 道小题', () => {
    expect(r.questionCount).toBe(21)
    // 导入后首页显示的题目总数与导入提示一致（此前首页只数独立题目，这份全是综合题，显示为 0）
    const p = createEmptyProject()
    p.blocks = r.blocks
    expect(summarizeProject(p).questionCount).toBe(21)
    expect(comps.map((c) => (c.type === 'composite' ? [c.title, c.items.length] : []))).toEqual([
      ['材料一', 5],
      ['材料二', 6],
      ['材料三', 7],
      ['材料四', 3]
    ])
  })

  it('背景与背景配图', () => {
    const c1 = comps[0]
    if (c1?.type !== 'composite') throw new Error()
    expect(plainText(c1.background)).toContain('艺术体操')
    expect(c1.figures).toHaveLength(1)
  })

  it('一段写出多道小题答案的，作为综合题的共用答案；小题本身没有答案', () => {
    for (const c of comps) {
      if (c.type !== 'composite') continue
      expect(c.answer.length).toBeGreaterThan(0)
      for (const item of c.items) expect(item.question.answer).toEqual([])
    }
    const c1 = comps[0]
    if (c1?.type === 'composite') expect(plainText(c1.answer)).toMatch(/^1\.横波/)
  })

  it('“A．”由自动编号生成的选项行也能识别', () => {
    const c1 = comps[0]
    if (c1?.type !== 'composite') throw new Error()
    expect(c1.items[2]!.question.options.map((o) => plainText(o.content))).toEqual(['增大', '减小', '保持不变'])
  })

  it('题号与全卷连续：材料二的小题从 6 开始', () => {
    const ir = buildDocument({ ...createEmptyProject(), blocks: r.blocks }, 'student')
    const labels = ir.paragraphs.filter((p) => p.style === 'question').map((p) => p.label)
    expect(labels.slice(4, 7)).toEqual(['5.', '6.', '7.'])
  })
})

describe('综合题仅教师版属性（重点题、知识点、重点、难点、审题、答案解析插图）', () => {
  it('教师版输出重点题标记、知识点、重点、难点、审题及答案/解析插图，学生版不显示', () => {
    const p = createEmptyProject()
    p.layout.questionFields = { review: true, important: true }
    const comp = createComposite({
      id: 'comp-extra',
      title: '材料特训',
      background: [para('背景材料')],
      items: [q('第一问')],
      important: true,
      knowledgePoints: ['机械波', '波速公式'],
      keyPoint: '理解波的传播特性',
      difficultPoint: '波长与质点振动关系',
      review: [para('抓住周期和波长的定义')],
      answer: [para('A')],
      answerFigures: [{ assetId: 'ans-img', widthEmu: 914400, heightEmu: 457200, placement: 'below' }],
      analysis: [para('详细解析')],
      analysisFigures: [{ assetId: 'ana-img', widthEmu: 914400, heightEmu: 457200, placement: 'below' }]
    })
    p.blocks = [comp]

    const teacher = buildDocument(p, 'teacher')
    const stylesAndText = teacher.paragraphs.map((paraItem) => ({
      style: paraItem.style,
      label: paraItem.label ?? '',
      shaded: paraItem.shaded === true,
      text: paraItem.runs.map((run) => (run.kind === 'text' ? run.text : run.kind === 'image' ? `[img:${run.assetId}]` : '')).join('')
    }))
    expect(stylesAndText.some((x) => x.style === 'compositeTitle' && x.text.includes('【重点题】') && x.text.includes('材料特训'))).toBe(true)
    expect(stylesAndText.some((x) => x.style === 'knowledge' && x.text === '机械波；波速公式' && x.shaded)).toBe(true)
    expect(stylesAndText.some((x) => x.style === 'keyPoint' && x.text === '理解波的传播特性' && x.shaded)).toBe(true)
    expect(stylesAndText.some((x) => x.style === 'difficultPoint' && x.text === '波长与质点振动关系' && x.shaded)).toBe(true)
    expect(stylesAndText.some((x) => x.style === 'analysis' && x.text === '【审题】抓住周期和波长的定义' && x.shaded)).toBe(true)
    expect(stylesAndText.some((x) => x.text === '[img:ans-img]' && x.shaded)).toBe(true)
    expect(stylesAndText.some((x) => x.text === '[img:ana-img]' && x.shaded)).toBe(true)

    const student = buildDocument(p, 'student')
    const studentText = student.paragraphs.map((paraItem) => paraItem.runs.map((run) => (run.kind === 'text' ? run.text : '')).join('')).join('\n')
    expect(studentText).not.toContain('【重点题】')
    expect(studentText).not.toContain('理解波的传播特性')
    expect(studentText).not.toContain('抓住周期和波长的定义')
    expect(student.paragraphs.every((paraItem) => paraItem.shaded !== true)).toBe(true)
  })

  it('来源字段：开关关闭时不输出且保留数据，开启后教师版输出【来源】并可导出再导入，拆分综合题时继承给小题', async () => {
    const p = createEmptyProject()
    const comp = createComposite({
      id: 'comp-origin',
      title: '材料来源测试',
      background: [para('背景')],
      items: [
        { id: 'q-a', type: 'question', question: createQuestion({ stem: [para('第一问')], origin: '2024·浙江·模拟' }) },
        { id: 'q-b', type: 'question', question: createQuestion({ stem: [para('第二问')] }) }
      ],
      origin: '2025·全国甲卷·物理真题',
      answer: [para('1.A 2.B')],
      analysis: [para('【解析】1.详解一。'), para('2.详解二。')]
    })
    p.blocks = [comp]

    // 默认关闭 origin 时，教师版和学生版都不输出【来源】
    const offTeacher = buildDocument(p, 'teacher').paragraphs.map((x) => x.runs.map((r) => (r.kind === 'text' ? r.text : '')).join('')).join('\n')
    expect(offTeacher).not.toContain('【来源】')

    // 打开 questionFields.origin 后，教师版在解析前输出【来源】（带底纹），学生版不输出
    p.layout.questionFields = { origin: true }
    const onTeacher = buildDocument(p, 'teacher')
    const onTexts = onTeacher.paragraphs.map((x) => ({
      shaded: x.shaded === true,
      text: x.runs.map((r) => (r.kind === 'text' ? r.text : '')).join('')
    }))
    expect(onTexts.some((x) => x.text === '【来源】2025·全国甲卷·物理真题' && x.shaded)).toBe(true)
    expect(onTexts.some((x) => x.text === '【来源】2024·浙江·模拟' && x.shaded)).toBe(true)

    const studentText = buildDocument(p, 'student').paragraphs.map((x) => x.runs.map((r) => (r.kind === 'text' ? r.text : '')).join('')).join('\n')
    expect(studentText).not.toContain('【来源】')

    // 导出 Word 后再导入，来源字段还原（不会混入解析）
    const bytes = await writeDocx({
      ir: onTeacher,
      assets: {},
      title: 't',
      template: new Uint8Array(readFileSync('resources/templates/physics-default/template.docx'))
    })
    const reimported = await importDocx(bytes)
    const reComp = reimported.blocks.find((b) => b.type === 'composite')!
    if (reComp.type !== 'composite') throw new Error()
    expect(reComp.origin).toBe('2025·全国甲卷·物理真题')
    expect(reComp.items[0]!.question.origin).toBe('2024·浙江·模拟')

    // 拆分综合题：原有来源的小题保留自己的，未设来源的小题继承综合题来源
    const split = splitComposite([comp], 'comp-origin')!
    const qs = split.blocks.filter((b) => b.type === 'question')
    expect(qs).toHaveLength(2)
    if (qs[0]!.type === 'question' && qs[1]!.type === 'question') {
      expect(qs[0]!.question.origin).toBe('2024·浙江·模拟')
      expect(qs[1]!.question.origin).toBe('2025·全国甲卷·物理真题')
    }
  })
})
