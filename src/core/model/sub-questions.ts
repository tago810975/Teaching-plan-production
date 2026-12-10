/**
 * 题目附属小问（Question.subQuestions）的查找、更新、移动与删除辅助函数。
 * 供状态管理（store）、大纲与属性面板共用，支持顶层题目与综合题内小题。
 */
import type { Block, CompositeBlock, QuestionBlock, SubQuestion } from './types'

export interface LocatedSubQuestion {
  parent: QuestionBlock
  sub: SubQuestion
  index: number
  composite?: CompositeBlock
}

/** 按小问 ID 查找所属大题、小问本体与在 subQuestions 中的序号 */
export function findSubQuestion(blocks: readonly Block[], subId: string | null): LocatedSubQuestion | null {
  if (subId === null) return null
  for (const b of blocks) {
    if (b.type === 'question') {
      const idx = b.question.subQuestions.findIndex((sq) => sq.id === subId)
      if (idx !== -1) return { parent: b, sub: b.question.subQuestions[idx]!, index: idx }
    } else if (b.type === 'composite') {
      for (const it of b.items) {
        const idx = it.question.subQuestions.findIndex((sq) => sq.id === subId)
        if (idx !== -1) return { parent: it, sub: it.question.subQuestions[idx]!, index: idx, composite: b }
      }
    }
  }
  return null
}

/** 按小问 ID 不可变地更新对应小问 */
export function mapSubQuestionById(
  blocks: Block[],
  subId: string,
  fn: (sq: SubQuestion, parent: QuestionBlock, index: number) => SubQuestion
): Block[] {
  const mapQuestion = (b: QuestionBlock): QuestionBlock => {
    const idx = b.question.subQuestions.findIndex((sq) => sq.id === subId)
    if (idx === -1) return b
    const prev = b.question.subQuestions[idx]!
    const next = fn(prev, b, idx)
    if (next === prev) return b
    return {
      ...b,
      question: {
        ...b.question,
        subQuestions: b.question.subQuestions.map((sq, i) => (i === idx ? next : sq))
      }
    }
  }
  return blocks.map((b) => {
    if (b.type === 'question') return mapQuestion(b)
    if (b.type === 'composite' && b.items.some((it) => it.question.subQuestions.some((sq) => sq.id === subId))) {
      return { ...b, items: b.items.map(mapQuestion) }
    }
    return b
  })
}

/** 在所属题目内部上下移动小问 */
export function moveSubQuestion(blocks: Block[], subId: string, delta: -1 | 1): Block[] {
  const loc = findSubQuestion(blocks, subId)
  if (loc === null) return blocks
  const subs = loc.parent.question.subQuestions
  const to = loc.index + delta
  if (to < 0 || to >= subs.length) return blocks
  const swapQuestion = (b: QuestionBlock): QuestionBlock => {
    if (b.id !== loc.parent.id) return b
    const next = b.question.subQuestions.slice()
    ;[next[loc.index], next[to]] = [next[to]!, next[loc.index]!]
    return { ...b, question: { ...b.question, subQuestions: next } }
  }
  return blocks.map((b) => {
    if (b.type === 'question') return swapQuestion(b)
    if (b.type === 'composite' && b.items.some((it) => it.id === loc.parent.id)) {
      return { ...b, items: b.items.map(swapQuestion) }
    }
    return b
  })
}

/** 删除指定小问，并给出删除后应当选中的 ID（同位下一小问 → 上一小问 → 所属大题） */
export function deleteSubQuestion(blocks: Block[], subId: string): { blocks: Block[]; nextSelectedId: string } | null {
  const loc = findSubQuestion(blocks, subId)
  if (loc === null) return null
  const remaining = loc.parent.question.subQuestions.filter((sq) => sq.id !== subId)
  const nextSelectedId = remaining[loc.index]?.id ?? remaining[loc.index - 1]?.id ?? loc.parent.id
  const stripQuestion = (b: QuestionBlock): QuestionBlock =>
    b.id === loc.parent.id ? { ...b, question: { ...b.question, subQuestions: remaining } } : b
  const nextBlocks = blocks.map((b) => {
    if (b.type === 'question') return stripQuestion(b)
    if (b.type === 'composite' && b.items.some((it) => it.id === loc.parent.id)) {
      return { ...b, items: b.items.map(stripQuestion) }
    }
    return b
  })
  return { blocks: nextBlocks, nextSelectedId }
}
