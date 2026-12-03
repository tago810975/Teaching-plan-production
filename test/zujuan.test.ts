import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { importDocx } from '@core/import/import-docx'
import { gradeOfCoefficient, isZujuan, prepareZujuan } from '@core/import/zujuan'
import { readDocx, type ReadParagraph } from '@core/import/docx-reader'
import { recognize } from '@core/import/recognize'
import { plainText } from '@core/model/factory'
import type { Block, CompositeBlock, QuestionBlock } from '@core/model/types'

const FILE = 'reference/samples/组卷网_高中物理作业/组卷网_2026年11月6日高中物理作业.docx'

describe('组卷网下载的题目', async () => {
  const bytes = new Uint8Array(readFileSync(FILE))
  const r = await importDocx(bytes)
  const composites = r.blocks.filter((b): b is CompositeBlock => b.type === 'composite')
  const questions = (bs: Block[]): QuestionBlock[] => bs.flatMap((b) => (b.type === 'question' ? [b] : b.type === 'composite' ? b.items : []))

  it('识别为组卷网格式；我们自己排版的教学案不算', async () => {
    expect(isZujuan((await readDocx(bytes)).paragraphs)).toBe(true)
    const own = await readDocx(new Uint8Array(readFileSync('reference/samples/2026秋季高二物理东湖_期中试卷分析/教案_T_期中试卷分析.docx')))
    expect(isZujuan(own.paragraphs)).toBe(false)
  })

  it('47 道题，题号连续；解析中“N．”开头的分题解析不会变成题目', () => {
    expect(r.questionCount).toBe(47)
    expect(questions(r.blocks)).toHaveLength(47)
    expect(questions(r.blocks).some((q) => /^\s*(\[\d\]|故选|由图)/.test(plainText(q.question.stem)))).toBe(false)
  })

  it('大标题；去掉“学校: 姓名:”与“系统分组”', () => {
    expect(r.blocks[0]).toMatchObject({ type: 'title', text: '2026年11月6日高中物理作业' })
    const all = JSON.stringify(r.blocks)
    expect(all).not.toContain('学校:')
    expect(all).not.toContain('系统分组')
  })

  it('题组做成综合题：短标题、背景、配图、小题，共用答案与解析', () => {
    expect(composites.map((c) => [c.title, c.items.length])).toEqual([
      ['', 5],
      ['艺术体操', 6],
      ['', 4],
      ['', 6],
      ['摆动', 6],
      ['光的性质', 5],
      ['', 5],
      ['光的性质', 3],
      ['', 2],
      ['', 4]
    ])
    const first = composites[0]!
    expect(plainText(first.background)).toMatch(/^体操运动员在上下抖动一轻质丝带/)
    expect(first.figures).toHaveLength(1)
    expect(plainText(first.answer)).toMatch(/^1．/)
    expect(plainText(first.analysis)).toContain('故选A')
    // 背景从上一组解析之后正确分开
    expect(plainText(composites[4]!.background)).toMatch(/^物体的摆动是生活中常见的物理现象/)
    expect(plainText(composites[3]!.analysis)).not.toContain('物体的摆动')
    // 只有两道小题的组：答案仍为共用（“【答案】42．C 43．…”）
    expect(plainText(composites[8]!.answer)).toMatch(/^42．C/)
  })

  it('单独的一道题（无背景）保留自己的答案与解析', () => {
    const single = r.blocks.filter((b): b is QuestionBlock => b.type === 'question')
    expect(single).toHaveLength(1)
    expect(plainText(single[0]!.question.stem)).toMatch(/^某同学用图甲所示的装置研究单摆运动的规律/)
    expect(plainText(single[0]!.question.answer)).toMatch(/1\.570/)
    expect(single[0]!.question.knowledgePoints).toEqual(['用单摆测量重力加速度的大小'])
  })

  it('选择题的选项（含图片选项）与小问', () => {
    const qs = questions(r.blocks)
    expect(qs[3]!.question.options.map((o) => o.label)).toEqual(['A', 'B', 'C', 'D'])
    expect(qs[3]!.question.options.every((o) => o.content.inlines.some((i) => i.type === 'image'))).toBe(true)
    expect(qs[8]!.question.options.map((o) => plainText([o.content]))).toEqual(['增大', '减小', '保持不变'])
    expect(qs[16]!.question.subQuestions).toHaveLength(2)
  })

  it('难度按组卷网难度系数换算；整组共用的知识点在共用解析开头，只出现一次', () => {
    const qs = questions(r.blocks)
    expect(qs[0]!.question.difficulty).toBe('B') // 0.61
    expect(qs[15]!.question.difficulty).toBe('C') // 0.4
    expect(plainText([composites[0]!.analysis[0]!])).toBe('【知识点】简谐运动的定义及特征、波长、频率和波速的关系、波的图像')
    expect(qs.slice(0, 5).every((q) => q.question.knowledgePoints.length === 0)).toBe(true)
    expect([gradeOfCoefficient(0.85), gradeOfCoefficient(0.7), gradeOfCoefficient(0.65), gradeOfCoefficient(0.49)]).toEqual(['A', 'A', 'B', 'C'])
  })

  it('句子中的公式是行内公式（组卷网把每个公式都包在公式段落中）', () => {
    const qs = questions(r.blocks)
    const stem = qs[21]!.question.stem[0]!.inlines
    expect(stem.filter((i) => i.type === 'math')).not.toHaveLength(0)
    expect(stem.some((i) => i.type === 'math' && i.display === true)).toBe(false)
    expect(qs[21]!.question.stem).toHaveLength(1)
  })

  it('导入提示中说明识别为组卷网格式', () => {
    expect(r.warnings[0]).toMatch(/组卷网/)
  })

  it('预处理：题组数与难度系数', async () => {
    const prep = prepareZujuan((await readDocx(bytes)).paragraphs)
    expect(prep.groups).toBe(11)
    expect(prep.difficulty.get(1)).toBe(0.61)
    expect(prep.difficulty.get(47)).toBe(0.65)
  })

  it('自动识别并匹配组卷网文档中的【来源】（含单题、题组共用、半角方括号及与【难度】同行）', () => {
    const p = (text: string): ReadParagraph => ({ inlines: [{ type: 'text', text }], numbered: false, floating: [] })
    const raw: ReadParagraph[] = [
      p('1．单摆的周期与摆长有关吗？'),
      p('【答案】有关'),
      p('【难度】0.65 【来源】2024-2025学年浙江杭州高二期中'),
      p('【知识点】单摆的周期'),
      p('【详解】单摆周期公式确定。'),
      p('圆周运动材料'),
      p('2．第一问如图所示。'),
      p('3．第二问如图所示。'),
      p('【答案】2．A　3．B'),
      p('【难度】0.55'),
      p('【来源】2024·北京·高考真题'),
      p('【知识点】向心力'),
      p('【详解】2．解析甲。'),
      p('3．解析乙。'),
      p('4．独立题目。'),
      p('【答案】C'),
      p('【难度】0.75'),
      p('[来源]：2025年河北石家庄期末试卷'),
      p('【解析】由牛顿第二定律得。')
    ]
    expect(isZujuan(raw)).toBe(true)
    const prep = prepareZujuan(raw)
    const res = recognize(prep.paragraphs)
    expect(res.blocks).toHaveLength(3)

    const q1 = res.blocks[0] as QuestionBlock
    expect(q1.question.origin).toBe('2024-2025学年浙江杭州高二期中')
    expect(plainText(q1.question.analysis)).not.toContain('来源')
    expect(plainText(q1.question.analysis)).toContain('单摆周期公式')

    const comp = res.blocks[1] as CompositeBlock
    expect(comp.origin).toBe('2024·北京·高考真题')
    expect(plainText(comp.analysis)).not.toContain('2024·北京·高考真题')
    expect(plainText(comp.analysis)).toContain('解析甲')

    const q4 = res.blocks[2] as QuestionBlock
    expect(q4.question.origin).toBe('2025年河北石家庄期末试卷')
    expect(plainText(q4.question.analysis)).not.toContain('石家庄')
    expect(plainText(q4.question.analysis)).toContain('牛顿第二定律')
  })
})
