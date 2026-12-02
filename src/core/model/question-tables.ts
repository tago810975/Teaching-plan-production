/**
 * 题干表格独立：旧数据（第 21 版之前）与导入结果中，表格嵌在题干里（独占一段的 TableInline）。
 * 打开工程、导入题目时把这些表格移到 question.tables，与题图一样单独设置位置。
 * 排版保持不变：设为“题干下方（居中）”（预览中题干表格一向居中显示），并排在原来那一段之后。
 */
import type { Block, Question, QuestionTable, RichParagraph, TableInline } from './types'

/** 只含表格（及空白文字）的段落 */
function tablesOf(p: RichParagraph): TableInline[] | null {
  const tables = p.inlines.filter((i): i is TableInline => i.type === 'table')
  if (tables.length === 0) return null
  const others = p.inlines.filter((i) => i.type !== 'table')
  return others.every((i) => i.type === 'text' && i.text.trim() === '') ? tables : null
}

/** 题干中独占一段的表格移到 question.tables；没有时原样返回 */
export function liftStemTables(q: Question): Question {
  if (!q.stem.some((p) => tablesOf(p) !== null)) return q
  const stem: RichParagraph[] = []
  const lifted: QuestionTable[] = []
  /** 原段落序号 → 新段落序号（表格段落去掉后，题图锚定的段落要随之改） */
  const indexMap: number[] = []
  const pending: Array<{ table: TableInline; after: number }> = []
  q.stem.forEach((p, i) => {
    const tables = tablesOf(p)
    // 题干开头的表格（前面没有文字段落）没有可以排在其后的段落，留在题干中
    if (tables === null || stem.length === 0) {
      indexMap[i] = stem.length
      stem.push(p)
      return
    }
    indexMap[i] = stem.length - 1
    for (const table of tables) pending.push({ table, after: stem.length - 1 })
  })
  if (pending.length === 0) return q
  for (const t of pending) {
    lifted.push({
      table: t.table,
      placement: 'center',
      // 排在题干末尾的不写段落（以后在题干末尾加段落时仍排在最后）
      ...(t.after < stem.length - 1 ? { anchorParagraph: t.after } : {})
    })
  }
  const remap = (n: number | undefined): number | undefined => (n === undefined ? undefined : (indexMap[Math.min(n, indexMap.length - 1)] ?? n))
  const figures = q.figures.map((f) => (f.anchorParagraph === undefined ? f : { ...f, anchorParagraph: remap(f.anchorParagraph)! }))
  // 表格原来位置的题图，上下偏移相对的是原段落；表格段落去掉后偏移不变，位置可能略有出入，可在预览中再拖动
  return { ...q, stem, figures, tables: [...(q.tables ?? []), ...lifted] }
}

/** 对题目块与综合题中的小题执行 liftStemTables；没有变化时返回原对象 */
export function liftBlockTables(block: Block): Block {
  if (block.type === 'question') {
    const question = liftStemTables(block.question)
    return question === block.question ? block : { ...block, question }
  }
  if (block.type === 'composite') {
    let changed = false
    const items = block.items.map((item) => {
      const question = liftStemTables(item.question)
      if (question === item.question) return item
      changed = true
      return { ...item, question }
    })
    return changed ? { ...block, items } : block
  }
  return block
}

export function liftAllTables(blocks: Block[]): Block[] {
  let changed = false
  const out = blocks.map((b) => {
    const n = liftBlockTables(b)
    if (n !== b) changed = true
    return n
  })
  return changed ? out : blocks
}
