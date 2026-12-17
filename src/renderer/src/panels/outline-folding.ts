/**
 * 大纲折叠（收起 / 展开）纯逻辑：
 * - 大标题（title）、作业单（worksheet）：1 级标题，收起后隐藏直到下一个 1 级标题之前的全部子栏目与内容；
 * - 栏目标题（section）：2 级标题，收起后隐藏直到下一个 ≤ 2 级标题之前的题型分组与内容；
 * - 题型分组（topic）：3 级标题，收起后隐藏直到下一个 ≤ 3 级标题之前的内容；
 * - 综合题（composite）：有小题时可收起 / 展开其下的嵌套小题。
 */
import type { Block } from '@core/model/types'

export type HeadingLevel = 1 | 2 | 3

export function outlineHeadingLevel(block: Block): HeadingLevel | null {
  switch (block.type) {
    case 'title':
    case 'worksheet':
      return 1
    case 'section':
      return 2
    case 'topic':
      return 3
    default:
      return null
  }
}

export function isOutlineFoldableType(block: Block): boolean {
  return (
    block.type === 'title' ||
    block.type === 'worksheet' ||
    block.type === 'section' ||
    block.type === 'topic' ||
    block.type === 'composite' ||
    (block.type === 'question' && block.question.subQuestions.length > 0)
  )
}

export interface OutlineFoldState {
  /** 顶层块实际所属的标题层数，跳过不存在的栏目层级 */
  headingDepth: Map<string, number>
  /** 下方有内容（或有小题）可以折叠的块 ID */
  canFold: Set<string>
  /** 因外层标题收起而被隐藏的顶层块 ID */
  hiddenTopIds: Set<string>
  /** 小题列表应被隐藏的综合题 ID（自身被收起，或外层标题被收起） */
  hiddenCompositeItems: Set<string>
  /** 附属小问列表应被隐藏的大题 ID（自身被收起，或外层标题/综合题被收起） */
  hiddenSubQuestions: Set<string>
  /** 每个可折叠标题 / 综合题 / 题目下包含的子项数量 */
  childCounts: Map<string, number>
}

export function computeOutlineFoldState(
  blocks: readonly Block[],
  collapsedIds: ReadonlySet<string>
): OutlineFoldState {
  const headingDepth = new Map<string, number>()
  const canFold = new Set<string>()
  const hiddenTopIds = new Set<string>()
  const hiddenCompositeItems = new Set<string>()
  const hiddenSubQuestions = new Set<string>()
  const childCounts = new Map<string, number>()

  const stack: Array<{ id: string; level: HeadingLevel; collapsed: boolean }> = []

  for (const b of blocks) {
    const lvl = outlineHeadingLevel(b)
    if (lvl !== null) {
      while (stack.length > 0 && stack[stack.length - 1]!.level >= lvl) {
        stack.pop()
      }
    }

    headingDepth.set(b.id, stack.length)
    if (stack.some((h) => h.collapsed)) {
      hiddenTopIds.add(b.id)
    }
    for (const h of stack) {
      canFold.add(h.id)
      childCounts.set(h.id, (childCounts.get(h.id) ?? 0) + 1)
    }

    if (lvl !== null) {
      stack.push({ id: b.id, level: lvl, collapsed: collapsedIds.has(b.id) })
    }

    if (b.type === 'question' && b.question.subQuestions.length > 0) {
      canFold.add(b.id)
      childCounts.set(b.id, b.question.subQuestions.length)
      if (collapsedIds.has(b.id) || hiddenTopIds.has(b.id)) {
        hiddenSubQuestions.add(b.id)
      }
    }

    if (b.type === 'composite') {
      if (b.items.length > 0) {
        canFold.add(b.id)
        childCounts.set(b.id, b.items.length)
      }
      const hideItems = collapsedIds.has(b.id) || hiddenTopIds.has(b.id)
      if (hideItems) {
        hiddenCompositeItems.add(b.id)
      }
      for (const it of b.items) {
        if (it.question.subQuestions.length > 0) {
          canFold.add(it.id)
          childCounts.set(it.id, it.question.subQuestions.length)
          if (hideItems || collapsedIds.has(it.id)) {
            hiddenSubQuestions.add(it.id)
          }
        }
      }
    }
  }

  return { headingDepth, canFold, hiddenTopIds, hiddenCompositeItems, hiddenSubQuestions, childCounts }
}

/** 查找包含目标块（顶层块、综合题小题或题目附属小问）的所有外层折叠 ID（用于从预览点击定位时自动展开） */
export function findAncestorFoldIds(blocks: readonly Block[], targetBlockId: string): string[] {
  const stack: Array<{ id: string; level: HeadingLevel }> = []
  for (const b of blocks) {
    const lvl = outlineHeadingLevel(b)
    if (lvl !== null) {
      while (stack.length > 0 && stack[stack.length - 1]!.level >= lvl) {
        stack.pop()
      }
    }
    if (b.id === targetBlockId) {
      return stack.map((h) => h.id)
    }
    if (b.type === 'question' && b.question.subQuestions.some((sq) => sq.id === targetBlockId)) {
      return [...stack.map((h) => h.id), b.id]
    }
    if (b.type === 'composite') {
      for (const it of b.items) {
        if (it.id === targetBlockId) return [...stack.map((h) => h.id), b.id]
        if (it.question.subQuestions.some((sq) => sq.id === targetBlockId)) {
          return [...stack.map((h) => h.id), b.id, it.id]
        }
      }
    }
    if (lvl !== null) {
      stack.push({ id: b.id, level: lvl })
    }
  }
  return []
}

export function toggleFoldId(collapsedIds: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(collapsedIds)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  return next
}
