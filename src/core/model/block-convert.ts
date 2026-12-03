/**
 * 正文段落（ParagraphBlock）与知识点（KnowledgeBlock）的双向无损转换：
 * - 正文段落 → 知识点：保留块 ID 与段落格式 / 表格 / 公式 / 行内图，将独立图片段提取为知识点插图；
 * - 知识点 → 正文段落：保留块 ID 与段落内容，将非空标题转为加粗首段、插图按原锚定段落插回为独立图片段。
 */
import { createKnowledge } from './factory'
import { imageParagraphsToFigures } from './figure-lists'
import type { Block, KnowledgeBlock, ParagraphBlock, QuestionFigure, RichParagraph } from './types'

/** 正文段落 → 知识点 */
export function paragraphToKnowledge(block: ParagraphBlock): KnowledgeBlock {
  const { content, figures } = imageParagraphsToFigures(block.content)
  return createKnowledge({
    id: block.id,
    title: '',
    content,
    figures
  })
}

function figureParagraph(fig: QuestionFigure): RichParagraph {
  return {
    inlines: [{ type: 'image', assetId: fig.assetId, widthEmu: fig.widthEmu, heightEmu: fig.heightEmu }]
  }
}

/** 知识点 → 正文段落（保留标题文字与插图） */
export function knowledgeToParagraph(block: KnowledgeBlock): ParagraphBlock {
  const content: RichParagraph[] = []
  if (block.title.trim() !== '') {
    content.push({
      inlines: [{ type: 'text', text: block.title, marks: { bold: true } }]
    })
  }

  if (block.content.length === 0) {
    for (const fig of block.figures) content.push(figureParagraph(fig))
  } else {
    const lastIdx = block.content.length - 1
    const byAnchor = new Map<number, QuestionFigure[]>()
    for (const fig of block.figures) {
      const idx = Math.max(0, Math.min(lastIdx, fig.anchorParagraph ?? lastIdx))
      const bucket = byAnchor.get(idx)
      if (bucket !== undefined) bucket.push(fig)
      else byAnchor.set(idx, [fig])
    }
    block.content.forEach((para, idx) => {
      content.push(para)
      const attached = byAnchor.get(idx)
      if (attached !== undefined) {
        for (const fig of attached) content.push(figureParagraph(fig))
      }
    })
  }

  return {
    id: block.id,
    type: 'paragraph',
    content
  }
}

/** 单个内容块转换为指定类型（不匹配原类型时原样返回） */
export function convertBlockKind(block: Block, target: 'paragraph' | 'knowledge'): Block {
  if (target === 'knowledge' && block.type === 'paragraph') return paragraphToKnowledge(block)
  if (target === 'paragraph' && block.type === 'knowledge') return knowledgeToParagraph(block)
  return block
}

/** 批量转换指定 ID 列表的内容块类型；无任何变化时返回原数组引用 */
export function convertBlocksKind(
  blocks: Block[],
  blockIds: readonly string[],
  target: 'paragraph' | 'knowledge'
): Block[] {
  const idSet = new Set(blockIds)
  if (idSet.size === 0) return blocks
  let changed = false
  const next = blocks.map((b) => {
    if (!idSet.has(b.id)) return b
    const converted = convertBlockKind(b, target)
    if (converted !== b) changed = true
    return converted
  })
  return changed ? next : blocks
}
