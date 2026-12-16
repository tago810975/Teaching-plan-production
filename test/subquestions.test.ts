import { readFileSync } from 'node:fs'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { buildDocument } from '@core/document/build'
import { BODY_LINE_HEIGHT_TWIP } from '@core/document/styles'
import { writeDocx } from '@core/export/docx-writer'
import { formatQuestionForPrompt } from '@core/import/ai-analysis'
import { importDocx } from '@core/import/import-docx'
import { convertMoanPlan, type MoanPlanShow } from '@core/import/moan/convert'
import type { ReadParagraph } from '@core/import/docx-reader'
import { recognize, type RecognizeOptions } from '@core/import/recognize'
import { importText } from '@core/import/text-import'
import { createEmptyProject, createQuestion, para, plainText } from '@core/model/factory'
import { listFigureTargets, moveFigure, moveImage } from '@core/model/figure-lists'
import { listFigures, replaceFigureAssets } from '@core/model/figure-refs'
import {
  deleteSubQuestion,
  findSubQuestion,
  moveSubQuestion,
  stemIsFirstSubQuestion,
  subQuestionNumber,
  subQuestionStartNumber
} from '@core/model/sub-questions'
import type { Block, QuestionBlock } from '@core/model/types'
import { createAsset, decodeBundle, encodeBundle } from '@core/project-file/codec'
import { CURRENT_FORMAT_VERSION } from '@core/project-file/format'

const TEMPLATE = new Uint8Array(readFileSync('resources/templates/physics-default/template.docx'))

const rp = (text: string, extra: Partial<ReadParagraph> = {}): ReadParagraph => ({
  numbered: false,
  inlines: text ? [{ type: 'text', text }] : [],
  floating: [],
  ...extra
})

describe('Word / 文字识别：小问附属选项与插图', () => {
  it.each([true, false])('兼容旧参数 optionsFollowSubQuestion=%s，选项仍属于小问', value => {
    const options: RecognizeOptions = { optionsFollowSubQuestion: value }
    const { blocks } = recognize([rp('1．题干'), rp('（1）选择'), rp('A．甲\tB．乙')], options)
    const block = blocks.find((b): b is QuestionBlock => b.type === 'question')!
    expect(block.question.options).toEqual([])
    expect(block.question.subQuestions[0]?.options?.map(o => o.label)).toEqual(['A', 'B'])
  })

  it('Q22 风格：小问 (3) 后的选项与插图归属小问 (3)，不再污染题干选项', () => {
    const paragraphs: ReadParagraph[] = [
      rp('22．风力发电可简化为叶片带动线框 abcd 在水平的匀强磁场中顺时针匀速转动。'),
      rp('（1）角速度为 ω，则产生的正弦式交流电的频率为______；'),
      rp('（2）该交流电的有效值为 E，已知线框面积 S 和匝数 N，则磁感应强度大小 B＝______；'),
      rp('（3）如图，线框平面与磁场平行，则此时（多选）______'),
      rp('A．线框处于中性面位置\tB．线框的磁通量最小'),
      rp('C．线框中电流方向发生改变\tD．线框 ab 边受力竖直向下'),
      {
        numbered: false,
        inlines: [{ type: 'image', assetId: 'fig-3', widthEmu: 1800000, heightEmu: 1200000 }],
        floating: []
      }
    ]

    const { blocks } = recognize(paragraphs)
    const qb = blocks.find((b): b is QuestionBlock => b.type === 'question')!
    const q = qb.question

    expect(q.options).toEqual([])
    expect(q.figures).toEqual([])
    expect(q.subQuestions).toHaveLength(3)
    expect(q.subQuestions[0]!.options).toBeUndefined()
    expect(q.subQuestions[1]!.options).toBeUndefined()

    const sq3 = q.subQuestions[2]!
    expect(sq3.multiChoice).toBe(true)
    expect(sq3.options?.map((o) => `${o.label}:${plainText([o.content])}`)).toEqual([
      'A:线框处于中性面位置',
      'B:线框的磁通量最小',
      'C:线框中电流方向发生改变',
      'D:线框 ab 边受力竖直向下'
    ])
    expect(sq3.figures).toHaveLength(1)
    expect(sq3.figures?.[0]).toMatchObject({ assetId: 'fig-3', placement: 'below-all' })
  })

  it('Word 自动编号选项与图片选项也会归属到当前小问', () => {
    const paragraphs: ReadParagraph[] = [
      rp('1．回答下列问题：'),
      rp('（1）选出正确的图像：'),
      rp('选项一\tB．选项二', { numbered: true }),
      rp('（2）带图选项：'),
      {
        numbered: false,
        inlines: [
          { type: 'text', text: 'A．' },
          { type: 'image', assetId: 'opt-a', widthEmu: 600000, heightEmu: 400000 },
          { type: 'text', text: '\tB．' },
          { type: 'image', assetId: 'opt-b', widthEmu: 600000, heightEmu: 400000 }
        ],
        floating: []
      }
    ]

    const { blocks } = recognize(paragraphs)
    const q = (blocks[0] as QuestionBlock).question
    expect(q.options).toEqual([])
    expect(q.subQuestions[0]!.options?.map((o) => `${o.label}:${plainText([o.content])}`)).toEqual([
      'A:选项一',
      'B:选项二'
    ])
    expect(q.subQuestions[1]!.options?.map((o) => o.label)).toEqual(['A', 'B'])
    expect(q.subQuestions[1]!.options?.every((o) => o.content.inlines.some((i) => i.type === 'image'))).toBe(true)
  })

  it('同时存在题干选项与小问独立选项时互不干扰', async () => {
    const png1 = await createAsset(new Uint8Array([1, 2, 3]), 'image/png')
    const png2 = await createAsset(new Uint8Array([4, 5, 6]), 'image/png')
    const figures = new Map([
      [1, { asset: png1, widthEmu: 900000, heightEmu: 600000 }],
      [2, { asset: png2, widthEmu: 900000, heightEmu: 600000 }]
    ])
    const text = [
      '1．题干主干部分：',
      'A．题干选项甲　　B．题干选项乙',
      '（1）第一小问：',
      'A．小问选项一　　B．小问选项二',
      '[图1]',
      '（2）第二小问：',
      '[图2]'
    ].join('\n')

    const r = importText(text, { figures })
    const q = (r.blocks[0] as QuestionBlock).question
    expect(q.options.map((o) => plainText([o.content]))).toEqual(['题干选项甲', '题干选项乙'])
    expect(q.subQuestions[0]!.options?.map((o) => plainText([o.content]))).toEqual(['小问选项一', '小问选项二'])
    expect(q.subQuestions[0]!.figures).toHaveLength(1)
    expect(q.subQuestions[1]!.figures).toHaveLength(1)
  })
})

describe('墨案导入：小问附属选项表格与插图', () => {
  it('第 (2) 小问下的选项表格与独立插图分别进入该小问的 options 与 figures', () => {
    const show = {
      teachingPlan: { id: 1, name: '力学综合' },
      mainTeachingPlanExtra: [
        {
          id: 1,
          type_id: 1,
          sort_id: 1,
          name:
            '<p>1. 如图所示：</p>' +
            '<p>（1）求初速度。</p>' +
            '<p>（2）下列说法正确的是（ ）</p>' +
            '<table><tr><td>A. 动能不变</td><td>B. 机械能守恒</td></tr><tr><td>C. 动量守恒</td><td>D. 合外力做功为零</td></tr></table>' +
            '<p><img src="https://x/sub2.png"></p>'
        }
      ],
      childTeachingPlanExtra: {}
    } as unknown as MoanPlanShow

    const images = new Map([['https://x/sub2.png', { assetId: 'SUB2', width: 200, height: 120 }]])
    const res = convertMoanPlan(show, images, [])
    const q = (res.blocks.find((b) => b.type === 'question') as QuestionBlock).question
    expect(q.options).toEqual([])
    expect(q.subQuestions).toHaveLength(2)
    expect(q.subQuestions[1]!.options?.map((o) => o.label)).toEqual(['A', 'B', 'C', 'D'])
    expect(q.subQuestions[1]!.optionColumns).toBe(2)
    expect(q.subQuestions[1]!.figures?.map((f) => [f.assetId, f.placement])).toEqual([['SUB2', 'below-all']])
  })
})

describe('排版、导出、.tplan 往返与模型辅助函数', () => {
  it('buildDocument 按 题干 -> 小问 -> 小问选项 -> 小问插图 顺序排版，保留 sourceBlockId 与 subQuestionId', async () => {
    const png = await createAsset(readFileSync('test/fixtures/figure-enhance/第16题.png'), 'image/png')
    const q = createQuestion({
      id: 'q1',
      stem: [para('主干描述')],
      subQuestions: [
        { id: 'sq1', content: [para('第一小问')] },
        { id: 'sq2', content: [para('第二小问')] },
        {
          id: 'sq3',
          content: [para('第三小问（多选）')],
          multiChoice: true,
          optionColumns: 2,
          options: [
            { label: 'A', content: para('甲') },
            { label: 'B', content: para('乙') },
            { label: 'C', content: { inlines: [{ type: 'image', assetId: png.id, widthEmu: 400000, heightEmu: 300000 }] } },
            { label: 'D', content: para('丁') }
          ],
          figures: [{ assetId: png.id, widthEmu: 900000, heightEmu: 600000, placement: 'below-all' }]
        }
      ]
    })
    const project = {
      ...createEmptyProject(),
      blocks: [{ id: 'q1', type: 'question' as const, question: q }]
    }
    const assets = { [png.id]: png }

    const ir = buildDocument(project, 'student')
    const summary = ir.paragraphs.map((p) => {
      const imgs = p.runs.filter((r) => r.kind === 'image').map((r) => (r.kind === 'image' ? r.assetId : ''))
      return `${p.style}:${p.sourceBlockId}:${imgs.length}`
    })
    expect(summary).toEqual([
      'question:q1:0',
      'subQuestion:sq1:0',
      'subQuestion:sq2:0',
      'subQuestion:sq3:0',
      'option:sq3:0',
      'option:sq3:1',
      'body:sq3:1'
    ])

    const optImgPara = ir.paragraphs[5]!
    const optImgRun = optImgPara.runs.find((r) => r.kind === 'image')
    expect(optImgRun && optImgRun.kind === 'image' && optImgRun.optionRef).toMatchObject({
      blockId: 'q1',
      subQuestionId: 'sq3',
      option: 2,
      inline: 0
    })

    const figRun = ir.paragraphs[6]!.runs.find((r) => r.kind === 'image')
    expect(figRun && figRun.kind === 'image' && figRun.ref).toEqual({
      blockId: 'q1',
      subQuestionId: 'sq3',
      figureIndex: 0
    })

    // 确认小问插图也能在 Word 中正常导出并生成有效文档
    const docxBytes = await writeDocx({ ir, assets, title: '小问测试', template: TEMPLATE })
    const zip = await JSZip.loadAsync(docxBytes)
    const xml = await zip.file('word/document.xml')!.async('string')
    expect(xml).toContain('第三小问（多选）')
    expect(xml).toContain('甲')

    // .tplan v27 编解码往返保留小问 options/figures/multiChoice
    const encoded = await encodeBundle({ project, assets }, { appVersion: 'test' })
    const manifest = JSON.parse(await (await JSZip.loadAsync(encoded)).file('manifest.json')!.async('string'))
    expect(manifest.formatVersion).toBe(CURRENT_FORMAT_VERSION)
    const decoded = await decodeBundle(encoded)
    const decodedQ = (decoded.project.blocks[0] as QuestionBlock).question
    expect(decodedQ.subQuestions[2]).toMatchObject({
      id: 'sq3',
      multiChoice: true,
      optionColumns: 2,
      options: q.subQuestions[2]!.options,
      figures: q.subQuestions[2]!.figures
    })
  })

  it('sub-questions、figure-lists 与 figure-refs 辅助函数支持附属小问的增删改移与插图转移', () => {
    const blocks: Block[] = [
      {
        id: 'q1',
        type: 'question',
        question: createQuestion({
          id: 'q1',
          stem: [para('母题')],
          subQuestions: [
            {
              id: 'sq1',
              content: [para('小问一')],
              figures: [{ assetId: 'img-a', widthEmu: 100, heightEmu: 80, placement: 'below' }],
              options: [{ label: 'A', content: { inlines: [{ type: 'image', assetId: 'opt-img', widthEmu: 50, heightEmu: 40 }] } }]
            },
            { id: 'sq2', content: [para('小问二')], figures: [] }
          ]
        })
      }
    ]

    const located = findSubQuestion(blocks, 'sq1')
    expect(located?.index).toBe(0)
    expect(located?.parent.id).toBe('q1')

    // 列出目标包含小问目标
    const targets = listFigureTargets(blocks)
    expect(targets.some((t) => t.blockId === 'q1' && t.subQuestionId === 'sq2')).toBe(true)

    // 插图从 sq1 移到 sq2
    const movedFig = moveFigure(
      blocks,
      { blockId: 'q1', subQuestionId: 'sq1', figureIndex: 0 },
      { blockId: 'q1', subQuestionId: 'sq2' }
    )
    expect((movedFig.blocks[0] as QuestionBlock).question.subQuestions[0]!.figures).toEqual([])
    expect((movedFig.blocks[0] as QuestionBlock).question.subQuestions[1]!.figures).toHaveLength(1)
    expect(movedFig.movedRef).toMatchObject({ blockId: 'q1', subQuestionId: 'sq2', figureIndex: 0 })

    // 选项图片转出为独立插图到 sq2
    const movedImg = moveImage(
      movedFig.blocks,
      { kind: 'option', ref: { blockId: 'q1', subQuestionId: 'sq1', option: 0, inline: 0 } },
      { kind: 'figure', blockId: 'q1', subQuestionId: 'sq2' }
    )
    expect((movedImg.blocks[0] as QuestionBlock).question.subQuestions[0]!.options?.[0]!.content.inlines).toEqual([])
    expect((movedImg.blocks[0] as QuestionBlock).question.subQuestions[1]!.figures?.map((f) => f.assetId)).toEqual(['img-a', 'opt-img'])

    // figure-refs 可列出并替换小问内插图资源
    const refs = listFigures(movedImg.blocks)
    expect(refs).toHaveLength(2)
    expect(refs[0]!.ref.subQuestionId).toBe('sq2')
    const replaced = replaceFigureAssets(movedImg.blocks, [{ ref: refs[0]!.ref, assetId: 'img-a-2' }])
    expect((replaced[0] as QuestionBlock).question.subQuestions[1]!.figures?.[0]!.assetId).toBe('img-a-2')

    // 小问上下移动与删除
    const reordered = moveSubQuestion(replaced, 'sq1', 1)
    expect((reordered[0] as QuestionBlock).question.subQuestions.map((s) => s.id)).toEqual(['sq2', 'sq1'])
    const deleted = deleteSubQuestion(reordered, 'sq2')!
    expect(deleted.nextSelectedId).toBe('sq1')
    expect((deleted.blocks[0] as QuestionBlock).question.subQuestions.map((s) => s.id)).toEqual(['sq1'])
  })

  it('stemIsFirstSubQuestion / subQuestionStartNumber / subQuestionNumber 识别题干本身即第 (1) 小问', () => {
    expect(stemIsFirstSubQuestion({ stem: [para('（1）在研究空间站围绕地球运动过程中…')] })).toBe(true)
    expect(stemIsFirstSubQuestion({ stem: [para('(1) 求初速度')] })).toBe(true)
    expect(stemIsFirstSubQuestion({ stem: [para('⑴ 求速度')] })).toBe(true)
    expect(stemIsFirstSubQuestion({ stem: [para('（5分）（1）如图所示')] })).toBe(true)

    expect(stemIsFirstSubQuestion({ stem: [para('(10分) 如图所示')] })).toBe(false)
    expect(stemIsFirstSubQuestion({ stem: [para('(1, 2) 坐标处的粒子')] })).toBe(false)
    expect(stemIsFirstSubQuestion({ stem: [para('如图所示，已知：'), para('（1）小车速度为 v')] })).toBe(false)
    expect(stemIsFirstSubQuestion({ stem: [] })).toBe(false)

    const qStemSub = { stem: [para('（1）第一小问')] }
    const qNormal = { stem: [para('如图所示，求：')] }
    expect(subQuestionStartNumber(qStemSub)).toBe(2)
    expect(subQuestionNumber(qStemSub, 0)).toBe(2)
    expect(subQuestionNumber(qStemSub, 1)).toBe(3)
    expect(subQuestionStartNumber(qNormal)).toBe(1)
    expect(subQuestionNumber(qNormal, 0)).toBe(1)
  })

  it('题干自身为第 (1) 小问时：预览、Word 导出、重新导入与辅助展示均从 (2) 顺延编号且不重复前缀', async () => {
    const paragraphs: ReadParagraph[] = [
      rp('6． （1）在研究空间站围绕地球运动过程中，空间站能否看成质点？'),
      rp('（2）若地球表面重力加速度为 9.8 m/s²，地球半径为 6 400 km，则空间站运动的周期为______。')
    ]
    const imported = recognize(paragraphs)
    const qb = imported.blocks[0] as QuestionBlock
    expect(plainText(qb.question.stem)).toBe('（1）在研究空间站围绕地球运动过程中，空间站能否看成质点？')
    expect(qb.question.subQuestions).toHaveLength(1)

    const project = { ...createEmptyProject(), blocks: [qb] }
    const ir = buildDocument(project, 'student')
    const subPara = ir.paragraphs.find((p) => p.sourceBlockId === qb.question.subQuestions[0]!.id)!
    expect(subPara.label).toBe('(2)')
    expect(subPara.manualLabel).toBe(true)

    // 导出 Word 时取消自动编号，保留次级题目悬挂缩进并写入 (2)
    const docxBytes = await writeDocx({ ir, assets: {}, title: '顺延编号测试', template: TEMPLATE })
    const zip = await JSZip.loadAsync(docxBytes)
    const xml = await zip.file('word/document.xml')!.async('string')
    expect(xml).toContain('<w:numId w:val="0"/>')
    expect(xml).toContain('w:hanging="317"')
    expect(xml).toContain('(2)')

    // 重新导入刚刚导出的 Word：不会产生重复的 (2) (2)，且继续从 (2) 顺延编号
    const reimported = await importDocx(docxBytes)
    const reQb = reimported.blocks.find((b): b is QuestionBlock => b.type === 'question')!
    expect(reQb.question.subQuestions).toHaveLength(1)
    expect(plainText(reQb.question.subQuestions[0]!.content)).toBe('若地球表面重力加速度为 9.8 m/s²，地球半径为 6 400 km，则空间站运动的周期为______。')
    const reIr = buildDocument({ ...createEmptyProject(), blocks: [reQb] }, 'student')
    const reSubPara = reIr.paragraphs.find((p) => p.sourceBlockId === reQb.question.subQuestions[0]!.id)!
    expect(reSubPara.label).toBe('(2)')

    // 插图目标与 AI 提示词同样显示 (2)
    const targets = listFigureTargets([qb], new Map([[qb.id, '6.']]))
    const subTarget = targets.find((t) => t.subQuestionId === qb.question.subQuestions[0]!.id)
    expect(subTarget?.label).toContain('(2)')

    const promptText = formatQuestionForPrompt({
      blockId: qb.id,
      label: '第 6 题',
      numberText: '6',
      question: qb.question,
      hasAnalysis: false,
      hasAnswer: false,
      stemPreview: '',
      answerPreview: ''
    })
    expect(promptText).toContain('（2）若地球表面重力加速度')
  })

  it('自由位置插图时，教案答案与解析首段标记 clearFloats 并写入 Word 清除环绕换行', async () => {
    const png = await createAsset(readFileSync('test/fixtures/figure-enhance/第16题.png'), 'image/png')
    const makeFreeQ = (placement: 'free' | 'right') => ({
      ...createEmptyProject(),
      blocks: [
        {
          id: 'q1',
          type: 'question' as const,
          question: createQuestion({
            id: 'q1',
            stem: [para('题目题干')],
            figures: [{ assetId: png.id, widthEmu: 900000, heightEmu: 600000, placement, offsetXEmu: 100000, offsetYEmu: 100000 }],
            answer: [para('A')],
            analysis: [para('【解析】过程')]
          })
        }
      ]
    })

    const freeIr = buildDocument(makeFreeQ('free'), 'teacher')
    const ansPara = freeIr.paragraphs.find((p) => p.key === 'q1:ans0')!
    expect(ansPara.clearFloats).toBe(true)

    const rightIr = buildDocument(makeFreeQ('right'), 'teacher')
    expect(rightIr.paragraphs.find((p) => p.key === 'q1:ans0')!.clearFloats).toBeUndefined()

    const docxBytes = await writeDocx({ ir: freeIr, assets: { [png.id]: png }, title: '自由图教案', template: TEMPLATE })
    const xml = await (await JSZip.loadAsync(docxBytes)).file('word/document.xml')!.async('string')
    expect(xml).toContain('<w:br w:type="textWrapping" w:clear="all"/>')
  })

  it('小问单独设置 studentSpaceLines / teacherSpaceLines：排版、Word 导出与 .tplan v28 往返保留', async () => {
    const q = createQuestion({
      id: 'q1',
      stem: [para('主干：')],
      subQuestions: [
        { id: 'sq1', content: [para('第一小问')], studentSpaceLines: 4, teacherSpaceLines: 2 },
        { id: 'sq2', content: [para('第二小问')] }
      ],
      layout: { studentSpaceLines: 1, teacherSpaceLines: 0 }
    })
    const project = { ...createEmptyProject(), blocks: [{ id: 'q1', type: 'question' as const, question: q }] }

    const stuIr = buildDocument(project, 'student')
    const stuSpacer = stuIr.paragraphs.find((p) => p.key === 'q1:sub0-space')!
    expect(stuSpacer.sourceBlockId).toBe('sq1')
    expect(stuSpacer.spacerTwip).toBe(4 * BODY_LINE_HEIGHT_TWIP)
    expect(stuIr.paragraphs.find((p) => p.key === 'q1:sub1-space')).toBeUndefined()

    const teaIr = buildDocument(project, 'teacher')
    const teaSpacer = teaIr.paragraphs.find((p) => p.key === 'q1:sub0-space')!
    expect(teaSpacer.spacerTwip).toBe(2 * BODY_LINE_HEIGHT_TWIP)

    const docxBytes = await writeDocx({ ir: stuIr, assets: {}, title: '小问留白', template: TEMPLATE })
    const xml = await (await JSZip.loadAsync(docxBytes)).file('word/document.xml')!.async('string')
    expect(xml).toContain(`w:line="${4 * BODY_LINE_HEIGHT_TWIP}"`)

    const encoded = await encodeBundle({ project, assets: {} }, { appVersion: 'test' })
    const decoded = await decodeBundle(encoded)
    const decodedQ = (decoded.project.blocks[0] as QuestionBlock).question
    expect(decodedQ.subQuestions[0]).toMatchObject({ studentSpaceLines: 4, teacherSpaceLines: 2 })
  })
})
