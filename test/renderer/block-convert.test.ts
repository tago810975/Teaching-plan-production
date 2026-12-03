import { describe, expect, it } from 'vitest'
import { createEmptyBundle, createKnowledge, para } from '@core/model/factory'
import type { KnowledgeBlock, ParagraphBlock } from '@core/model/types'
import { initEditorState, MERGE_MS, reduceAt } from '../../src/renderer/src/state/store'

describe('store convert-blocks 与一步撤销', () => {
  it('支持单块与批量互转、递增 revision、不与前一次打字合并，并可 Ctrl+Z 一步撤销', () => {
    const p: ParagraphBlock = {
      id: 'p1',
      type: 'paragraph',
      shaded: true,
      content: [para('原始正文')]
    }
    const k: KnowledgeBlock = {
      ...createKnowledge({
        title: '知识标题',
        content: [para('原始要点')],
        figures: [{ assetId: 'fig1', widthEmu: 360000, heightEmu: 240000, placement: 'below', anchorParagraph: 0 }]
      }),
      id: 'k1'
    }
    const bundle = createEmptyBundle()
    bundle.project.blocks = [p, k]
    const loaded = reduceAt(initEditorState(bundle), { type: 'load', bundle, filePath: null }, 1000)

    // 先对 p1 做一次编辑
    const edited = reduceAt(
      loaded,
      {
        type: 'update-block',
        blockId: 'p1',
        update: (b) => (b.type === 'paragraph' ? { ...b, content: [para('编辑后的正文')] } : b)
      },
      1000 + Math.floor(MERGE_MS / 2)
    )

    // 紧接着在 MERGE_MS 窗口内转换成知识点：不得与上一步打字合并
    const converted = reduceAt(
      edited,
      { type: 'convert-blocks', blockIds: ['p1'], target: 'knowledge' },
      1000 + Math.floor(MERGE_MS / 2) + 50
    )
    expect(converted.revision).toBe(edited.revision + 1)
    expect(converted.bundle.project.blocks[0]!.type).toBe('knowledge')
    expect(converted.history.past).toHaveLength(2)

    // 批量把 k1 与 p1（现均为知识点）转为正文段落
    const batchConverted = reduceAt(
      converted,
      { type: 'convert-blocks', blockIds: ['p1', 'k1'], target: 'paragraph' },
      2000
    )
    expect(batchConverted.bundle.project.blocks.map((b) => b.type)).toEqual(['paragraph', 'paragraph'])
    const restoredP = batchConverted.bundle.project.blocks[1] as ParagraphBlock
    expect(restoredP.content).toHaveLength(3) // 加粗标题 + 正文 + 插图段

    // 一步撤销批量转换：k1 完整恢复（包含 title 与 figures），p1 恢复为知识点
    const undoneBatch = reduceAt(batchConverted, { type: 'undo' }, 3000)
    expect(undoneBatch.bundle.project.blocks[0]!.type).toBe('knowledge')
    expect(undoneBatch.bundle.project.blocks[1]).toEqual(k)

    // 再撤销一次：p1 恢复为带 shaded: true 与编辑后文字的 ParagraphBlock
    const undoneSingle = reduceAt(undoneBatch, { type: 'undo' }, 4000)
    expect(undoneSingle.bundle.project.blocks[0]).toEqual({
      id: 'p1',
      type: 'paragraph',
      shaded: true,
      content: [para('编辑后的正文')]
    })
  })
})
