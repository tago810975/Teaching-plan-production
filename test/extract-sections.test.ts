import { describe, expect, it } from 'vitest'
import {
  buildExtractedBundle,
  DEFAULT_HOMEWORK_KEYWORDS,
  DEFAULT_KNOWLEDGE_KEYWORDS,
  matchSectionNamesByKeywords,
  matchUnitIdsByRule,
  parseSectionKeywords,
  scanExtractableSections
} from '@core/model/extract-sections'
import { createEmptyBundle, createKnowledge, createQuestion, para } from '@core/model/factory'
import { createAsset } from '@core/project-file/codec'

describe('按小标题规则提取独立作业册 / 知识梳理', () => {
  it('扫描小标题、作业单与直属知识点，按关键词提取作业册并只保留引用图片', async () => {
    const bundle = createEmptyBundle()
    const imgKnow = await createAsset(new Uint8Array([1, 2, 3]), 'image/png')
    const imgHw = await createAsset(new Uint8Array([4, 5, 6]), 'image/png')
    bundle.assets[imgKnow.id] = imgKnow
    bundle.assets[imgHw.id] = imgHw
    bundle.project.meta.title = '高二物理第1-2讲'
    bundle.project.blocks = [
      { id: 't1', type: 'title', text: '第1讲：动态圆', tocLabel: '第1讲' },
      { id: 's1', type: 'section', text: '知识梳理' },
      {
        id: 'k1',
        type: 'knowledge',
        title: '洛伦兹力',
        content: [para('方向用左手定则')],
        figures: [{ assetId: imgKnow.id, widthEmu: 100000, heightEmu: 100000, placement: 'below' }],
        layout: { studentSpaceLines: 0, teacherSpaceLines: 0, keepTogether: 'auto', pageBreakBefore: false }
      },
      { id: 's2', type: 'section', text: '例题精讲' },
      { id: 'q1', type: 'question', question: createQuestion({ stem: [para('例题1')] }) },
      { id: 's3', type: 'section', text: '课后练习' },
      {
        id: 'q2',
        type: 'question',
        question: createQuestion({
          stem: [para('课后练习1')],
          figures: [{ assetId: imgHw.id, widthEmu: 100000, heightEmu: 100000, placement: 'below' }]
        })
      },
      { id: 't2', type: 'title', text: '第2讲：电磁感应' },
      { id: 'w1', type: 'worksheet', title: '作业单-电磁感应', fields: ['姓名', '正确率'] },
      { id: 'q3', type: 'question', question: createQuestion({ stem: [para('作业单第1题')] }) }
    ]

    const scan = scanExtractableSections([{ title: bundle.project.meta.title, bundle }])
    expect(scan.units.map((u) => `${u.parentTitle}>${u.headingText}`)).toEqual([
      '第1讲：动态圆>知识梳理',
      '第1讲：动态圆>例题精讲',
      '第1讲：动态圆>课后练习',
      '第2讲：电磁感应>作业单-电磁感应'
    ])

    const hwNames = matchSectionNamesByKeywords(scan.sectionNames, DEFAULT_HOMEWORK_KEYWORDS, true, false)
    const hwUnitIds = matchUnitIdsByRule(scan.units, hwNames)
    expect(hwUnitIds.size).toBe(2)

    const hwBook = buildExtractedBundle(
      [{ title: bundle.project.meta.title, bundle }],
      hwUnitIds,
      {
        title: '高二物理作业册',
        mode: 'homework',
        includeToc: true,
        tocTitle: '目录',
        tocEntrySizeHalfPt: 28,
        tocLeader: 'dot',
        tocSeparateSection: true,
        keepParentTitle: true,
        keepSectionHeading: true,
        pageBreakPerChapter: true,
        restartNumberingPerChapter: true
      }
    )

    expect(hwBook.project.meta.title).toBe('高二物理作业册')
    expect(hwBook.project.blocks[0]!.type).toBe('toc')
    // 只保留作业册用到的图片，不携带知识梳理里的图片
    expect(Object.keys(hwBook.assets)).toEqual([imgHw.id])
    const titles = hwBook.project.blocks.filter((b) => b.type === 'title')
    expect(titles.map((t) => t.text)).toEqual(['第1讲：动态圆'])
    expect(titles[0]!.tocLabel).toBe('第1讲')
    const worksheets = hwBook.project.blocks.filter((b) => b.type === 'worksheet')
    expect(worksheets).toHaveLength(1)
    expect(worksheets[0]!.includeInToc).toBe(true)
    const sections = hwBook.project.blocks.filter((b) => b.type === 'section')
    expect(sections.map((s) => s.text)).toEqual(['课后练习'])
  })

  it('按知识梳理规则及自定义小标题关键词提取多份教学案中的知识点', () => {
    const b1 = createEmptyBundle()
    b1.project.meta.title = '专题一'
    b1.project.blocks = [
      { id: 't1', type: 'title', text: '专题一 物质基础' },
      { id: 's1', type: 'section', text: '知识梳理' },
      createKnowledge({ id: 'k1', title: '水与无机盐', content: [para('自由水')] }),
      { id: 's2', type: 'section', text: '课堂练习' },
      { id: 'q1', type: 'question', question: createQuestion({ stem: [para('练习1')] }) }
    ]

    const b2 = createEmptyBundle()
    b2.project.meta.title = '专题二'
    b2.project.blocks = [
      { id: 't2', type: 'title', text: '专题二 细胞结构' },
      createKnowledge({ id: 'k2', title: '细胞膜', content: [para('流动镶嵌模型')] }),
      { id: 's3', type: 'section', text: '考点归纳' },
      createKnowledge({ id: 'k3', title: '细胞器', content: [para('线粒体')] })
    ]

    const sources = [
      { title: '专题一', bundle: b1 },
      { title: '专题二', bundle: b2 }
    ]
    const scan = scanExtractableSections(sources)
    const kws = [...DEFAULT_KNOWLEDGE_KEYWORDS, ...parseSectionKeywords('考点归纳')]
    const names = matchSectionNamesByKeywords(scan.sectionNames, kws, false, true)
    const unitIds = matchUnitIdsByRule(scan.units, names)
    expect(unitIds.size).toBe(3)

    const knowBook = buildExtractedBundle(sources, unitIds, {
      title: '高三生物知识梳理合集',
      mode: 'knowledge',
      includeToc: true,
      tocTitle: '目录',
      tocEntrySizeHalfPt: 24,
      tocLeader: 'dot',
      tocSeparateSection: true,
      keepParentTitle: true,
      keepSectionHeading: true,
      pageBreakPerChapter: false,
      restartNumberingPerChapter: false
    })

    expect(knowBook.project.blocks.filter((b) => b.type === 'knowledge')).toHaveLength(3)
    expect(knowBook.project.blocks.filter((b) => b.type === 'question')).toHaveLength(0)
    expect(knowBook.project.blocks.filter((b) => b.type === 'title').map((t) => t.text)).toEqual([
      '专题一 物质基础',
      '专题二 细胞结构'
    ])
  })
})
