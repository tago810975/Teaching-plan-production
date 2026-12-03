import { describe, expect, it } from 'vitest'
import { buildDocument } from '@core/document/build'
import { convertBlockKind, convertBlocksKind, knowledgeToParagraph, paragraphToKnowledge } from '@core/model/block-convert'
import { createEmptyProject, createKnowledge, createQuestion, para } from '@core/model/factory'
import { projectSchema } from '@core/model/schema'
import type { KnowledgeBlock, ParagraphBlock, QuestionBlock } from '@core/model/types'

describe('正文段落与知识点互相转换', () => {
  it('paragraphToKnowledge 保留 ID、格式、行内内容，并把独立图片段提取为插图', () => {
    const pBlock: ParagraphBlock = {
      id: 'p-1',
      type: 'paragraph',
      shaded: true,
      content: [
        {
          inlines: [
            { type: 'text', text: '楞次定律内容，行内公式 ' },
            { type: 'math', latex: '\\Phi = BS' },
            { type: 'text', text: ' 混合行内图 ' },
            { type: 'image', assetId: 'inline-img', widthEmu: 1000, heightEmu: 800 }
          ],
          format: { firstLineChars: 2, spaceAfterLines: 1 }
        },
        {
          inlines: [{ type: 'image', assetId: 'fig-1', widthEmu: 360000, heightEmu: 240000 }]
        },
        para('第二段说明')
      ]
    }

    const k = paragraphToKnowledge(pBlock)
    expect(k.id).toBe('p-1')
    expect(k.type).toBe('knowledge')
    expect(k.title).toBe('')
    expect(k.content).toHaveLength(2)
    expect(k.content[0]!.format).toEqual({ firstLineChars: 2, spaceAfterLines: 1 })
    // 混合在文字里的图片保留为行内元素
    expect(k.content[0]!.inlines.some((i) => i.type === 'image' && i.assetId === 'inline-img')).toBe(true)
    // 独立图片段被提取为锚定在第 0 段后的知识点插图
    expect(k.figures).toHaveLength(1)
    expect(k.figures[0]).toMatchObject({
      assetId: 'fig-1',
      placement: 'below',
      anchorParagraph: 0
    })
  })

  it('knowledgeToParagraph 保留非空加粗标题，并把插图还原在对应段落之后', () => {
    const kBlock = createKnowledge({
      title: '一、法拉第电磁感应定律',
      content: [para('第一段公式推导'), para('第二段结论')],
      figures: [
        { assetId: 'fig-a', widthEmu: 300000, heightEmu: 200000, placement: 'below', anchorParagraph: 0 },
        { assetId: 'fig-b', widthEmu: 400000, heightEmu: 250000, placement: 'right', anchorParagraph: 1 }
      ]
    })

    const p = knowledgeToParagraph(kBlock)
    expect(p.id).toBe(kBlock.id)
    expect(p.type).toBe('paragraph')
    expect(p.content).toHaveLength(5)
    expect(p.content[0]).toEqual({ inlines: [{ type: 'text', text: '一、法拉第电磁感应定律', marks: { bold: true } }] })
    expect(p.content[1]).toEqual(para('第一段公式推导'))
    expect(p.content[2]).toEqual({ inlines: [{ type: 'image', assetId: 'fig-a', widthEmu: 300000, heightEmu: 200000 }] })
    expect(p.content[3]).toEqual(para('第二段结论'))
    expect(p.content[4]).toEqual({ inlines: [{ type: 'image', assetId: 'fig-b', widthEmu: 400000, heightEmu: 250000 }] })
  })

  it('knowledgeToParagraph 在无标题且正文为空但有插图时不丢失插图，且转换结果通过 Schema 与排版检查', () => {
    const kOnlyFig = createKnowledge({
      title: '',
      content: [],
      figures: [{ assetId: 'fig-only', widthEmu: 360000, heightEmu: 240000, placement: 'below', anchorParagraph: 0 }]
    })
    const pOnlyFig = knowledgeToParagraph(kOnlyFig)
    expect(pOnlyFig.content).toHaveLength(1)
    expect(pOnlyFig.content[0]!.inlines[0]).toMatchObject({ type: 'image', assetId: 'fig-only' })

    // 往返转换：正文（含独立图片） → 知识点 → 正文
    const original: ParagraphBlock = {
      id: 'round-1',
      type: 'paragraph',
      content: [para('段落一'), { inlines: [{ type: 'image', assetId: 'img-1', widthEmu: 360000, heightEmu: 240000 }] }, para('段落二')]
    }
    const asK = paragraphToKnowledge(original)
    const backP = knowledgeToParagraph(asK)
    expect(backP.content).toEqual(original.content)

    const project = { ...createEmptyProject(), blocks: [asK, backP] }
    expect(() => projectSchema.parse(project)).not.toThrow()
    expect(buildDocument(project, 'teacher').paragraphs.length).toBeGreaterThan(0)
  })

  it('convertBlockKind 与 convertBlocksKind 仅转换目标类型并保持不变量与引用', () => {
    const p: ParagraphBlock = { id: 'p1', type: 'paragraph', content: [para('正文')] }
    const k: KnowledgeBlock = createKnowledge({ title: '标题', content: [para('要点')] })
    const q: QuestionBlock = { id: 'q1', type: 'question', question: createQuestion({ kind: 'solve', stem: [para('题干')] }) }

    expect(convertBlockKind(p, 'paragraph')).toBe(p)
    expect(convertBlockKind(q, 'knowledge')).toBe(q)

    const blocks = [p, q, k]
    // 目标 ID 中无匹配类型时返回原数组引用
    expect(convertBlocksKind(blocks, [q.id], 'knowledge')).toBe(blocks)
    // 批量转换所有正文段为知识点
    const next = convertBlocksKind(blocks, [p.id, q.id], 'knowledge')
    expect(next).not.toBe(blocks)
    expect(next[0]!.type).toBe('knowledge')
    expect(next[1]).toBe(q)
    expect(next[2]).toBe(k)
  })
})
