import { describe, expect, it } from 'vitest'
import { buildDocument } from '@core/document/build'
import {
  collectDocumentQuestions,
  formatAnalysisClipboardPrompt,
  formatQuestionForPrompt,
  parseAnalysisSubmission,
  richToPromptText
} from '@core/import/ai-analysis'
import { buildSearchKeywords, matchZujuanBackfill } from '@core/import/zujuan-search'
import { createComposite, createEmptyBundle, createQuestion, para } from '@core/model/factory'
import type { Asset } from '@core/model/types'

describe('组卷网搜题、Word 回填与 AI 补写解析', () => {
  it('buildSearchKeywords 提取高区分度检索关键词，去掉公式与泛化前缀', () => {
    const kw = buildSearchKeywords('1．（多选）如图所示，质量为 $m$ 的滑块沿光滑斜面下滑过程中机械能守恒，下列说法正确的是（　　）')
    expect(kw).not.toContain('如图所示')
    expect(kw).not.toContain('$m$')
    expect(kw).toContain('滑块沿光滑斜面下滑过程中机械能守恒')
  })

  it('matchZujuanBackfill 支持选择题选项乱序视作原题、相似选项替代、以及综合题小题拆分回填', () => {
    const figAsset: Asset = { id: 'ana-fig-1', mime: 'image/png', data: new Uint8Array([1, 2, 3, 4]) }

    // 1. 选择题（选项 A/B/C/D 顺序与组卷网不同）
    const qShuffled = createQuestion({
      kind: 'multi-choice',
      stem: [para('关于行星运动规律，下列说法正确的是')],
      options: [
        { label: 'A', content: para('所有行星围绕太阳运动的轨道都是椭圆') },
        { label: 'B', content: para('太阳位于椭圆的一个焦点上') },
        { label: 'C', content: para('面积速度是常量') },
        { label: 'D', content: para('轨道半长轴的三次方与周期平方成正比') }
      ],
      answer: [para('ABCD')]
    })
    // 2. 选择题（题干相同，只有 C/D 选项略微改写，搜不到一模一样的）
    const qSimilar = createQuestion({
      kind: 'multi-choice',
      stem: [para('一带电粒子在匀强磁场中做匀速圆周运动，不计重力，关于半径与周期的说法正确的是')],
      options: [
        { label: 'A', content: para('速率增大一倍时轨道半径增大一倍') },
        { label: 'B', content: para('磁感应强度增大时周期变小') },
        { label: 'C', content: para('粒子质量增大时角速度变大') },
        { label: 'D', content: para('周期与粒子运动速率无关') }
      ]
    })
    // 3. 单独的一道实验题，在组卷网中出现在综合题的第 2 小题里
    const qFromComp = createQuestion({
      kind: 'solve',
      stem: [para('利用电磁打点计时器测量当地重力加速度时，若电源频率略低于50Hz，则测量结果偏大还是偏小')]
    })

    const targetBlocks = [
      { id: 't1', type: 'question' as const, question: qShuffled },
      { id: 't2', type: 'question' as const, question: qSimilar },
      { id: 't3', type: 'question' as const, question: qFromComp }
    ]

    const candShuffled = createQuestion({
      kind: 'multi-choice',
      stem: [para('关于行星运动规律，下列说法正确的是（　　）')],
      options: [
        { label: 'A', content: para('轨道半长轴的三次方与周期平方成正比') },
        { label: 'B', content: para('面积速度是常量') },
        { label: 'C', content: para('太阳位于椭圆的一个焦点上') },
        { label: 'D', content: para('所有行星围绕太阳运动的轨道都是椭圆') }
      ],
      answer: [para('DCBA')],
      origin: '2025·浙江高一期末',
      knowledgePoints: ['开普勒定律'],
      analysis: [para('【详解】由开普勒三大定律直接判断，四项均正确。')]
    })

    const candSimilar = createQuestion({
      kind: 'multi-choice',
      stem: [para('一带电粒子在匀强磁场中做匀速圆周运动，不计重力，关于半径与周期的说法正确的是')],
      options: [
        { label: 'A', content: para('速率增大一倍时轨道半径增大一倍') },
        { label: 'B', content: para('磁感应强度增大时周期变小') },
        { label: 'C', content: para('动能增大时轨道半径保持不变') },
        { label: 'D', content: para('周期与粒子的比荷及磁场有关') }
      ],
      answer: [para('ABD')],
      origin: '2024·山东模拟',
      analysis: [para('【详解】由 $R=\\frac{mv}{qB}$ 与 $T=\\frac{2\\pi m}{qB}$ 可知。')]
    })

    const compImported = createComposite({
      title: '实验题组',
      background: [para('完成下列实验小题：')],
      origin: '2025·江苏实验专题',
      knowledgePoints: ['重力加速度测量'],
      items: [
        {
          id: 'imp-sub-1',
          type: 'question',
          question: createQuestion({
            kind: 'solve',
            stem: [para('安装纸带时应使纸带竖直减少摩擦')]
          })
        },
        {
          id: 'imp-sub-2',
          type: 'question',
          question: createQuestion({
            kind: 'solve',
            stem: [para('利用电磁打点计时器测量当地重力加速度时，若电源频率略低于50Hz，则测量结果偏大还是偏小')]
          })
        }
      ],
      answer: [para('1．减少限位孔摩擦　　2．偏大')],
      analysis: [
        para('【详解】1．应先接通电源再释放纸带。'),
        para('2．电源频率低于 $50\\,\\mathrm{Hz}$ 时实际周期变长，仍按 $0.02\\,\\mathrm{s}$ 代入计算导致测量值偏大。')
      ],
      analysisFigures: [{ assetId: figAsset.id, widthEmu: 360000, heightEmu: 240000, placement: 'below', anchorParagraph: 0 }]
    })
    compImported.id = 'imp-comp'

    const nums = new Map([
      ['t1', '1.'],
      ['t2', '2.'],
      ['t3', '3.']
    ])
    const matches = matchZujuanBackfill(
      targetBlocks,
      nums,
      [
        { id: 'imp-1', type: 'question', question: candShuffled },
        { id: 'imp-2', type: 'question', question: candSimilar },
        compImported
      ],
      { [figAsset.id]: figAsset }
    )

    expect(matches).toHaveLength(3)
    const m1 = matches.find((m) => m.targetBlockId === 't1')!
    const m2 = matches.find((m) => m.targetBlockId === 't2')!
    const m3 = matches.find((m) => m.targetBlockId === 't3')!

    expect(m1.matchKind).toBe('exact')
    expect(m1.origin).toBe('2025·浙江高一期末')
    expect(m1.answer).toBeUndefined()
    expect(richToPromptText(m1.analysis)).toContain('开普勒三大定律')

    expect(m2.matchKind).toBe('similar')
    expect(m2.note).toContain('选项略有区别')
    expect(richToPromptText(m2.answer)).toBe('ABD')

    expect(m3.matchKind).toBe('composite')
    expect(m3.origin).toBe('2025·江苏实验专题')
    expect(m3.knowledgePoints).toEqual(['重力加速度测量'])
    expect(richToPromptText(m3.analysis)).toContain('测量值偏大')
    expect(richToPromptText(m3.answer)).toBe('偏大')
  })

  it('parseAnalysisSubmission 自动校验 LaTeX、规范【解析】前缀并保留已有答案校验', () => {
    const ok = parseAnalysisSubmission('由牛顿第二定律 $F = ma$ 与 $v_0 = \\frac{qBR}{m}$ 可得结果。')
    expect(ok.ok).toBe(true)
    expect(ok.issues).toEqual([])
    expect(richToPromptText(ok.analysis)).toMatch(/^【解析】/)
    expect(ok.analysis[0]!.inlines.some((i) => i.type === 'math' && i.latex === 'F = ma')).toBe(true)

    const bad = parseAnalysisSubmission('【解析】代入 $\\unknowncmd{x}$ 可得。')
    expect(bad.ok).toBe(false)
    expect(bad.issues[0]).toContain('无法转换为 Word 公式')

    const withAns = parseAnalysisSubmission('【解析】选 A。', '【答案】A')
    expect(withAns.ok).toBe(true)
    expect(richToPromptText(withAns.answer)).toBe('A')
  })

  it('collectDocumentQuestions 能展开综合题小题并保留背景与【已有标准答案】提示', () => {
    const sub = createQuestion({
      kind: 'solve',
      stem: [para('求小球到达最低点时的速度 $v$')],
      answer: [para('$\\sqrt{2gR}$')]
    })
    const comp = createComposite({
      title: '圆周运动材料',
      background: [para('半径为 $R$ 的光滑半圆轨道竖直固定')],
      items: [{ id: 'sub-q', type: 'question', question: sub }]
    })
    const bundle = createEmptyBundle()
    bundle.project.blocks = [comp]
    const ir = buildDocument(bundle.project, 'teacher')
    const numMap = new Map<string, string>()
    for (const p of ir.paragraphs) {
      if (p.style === 'question' && p.label) numMap.set(p.sourceBlockId, p.label)
    }
    const list = collectDocumentQuestions(bundle.project.blocks, numMap)
    expect(list).toHaveLength(1)
    expect(list[0]!.parentCompositeId).toBe(comp.id)
    const prompt = formatQuestionForPrompt(list[0]!)
    expect(prompt).toContain('【材料背景】')
    expect(prompt).toContain('【已有标准答案】')
    expect(formatAnalysisClipboardPrompt([{ id: list[0]!.blockId, label: list[0]!.label, promptText: prompt }])).toContain('严禁篡改')
  })
})
