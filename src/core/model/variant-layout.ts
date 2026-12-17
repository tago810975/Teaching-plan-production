import type { Variant, VariantLayout } from './types'

export const layoutKeys = {
  teacher: { before: 'teacherBeforeLines', after: 'teacherSpaceLines', page: 'teacherPageBreakBefore' },
  student: { before: 'studentBeforeLines', after: 'studentSpaceLines', page: 'studentPageBreakBefore' }
} as const

export type LayoutSource = VariantLayout & {
  pageBreakBefore?: boolean
  spaceBeforeLines?: number
  spaceAfterLines?: number
}

/** 旧工程共用的设置作为默认值。显式的 false 和 0 都能覆盖旧值。 */
export function resolveLayout(source: LayoutSource = {}, variant: Variant) {
  const keys = layoutKeys[variant]
  return {
    pageBreakBefore: source[keys.page] ?? source.pageBreakBefore ?? false,
    spaceBeforeLines: source[keys.before] ?? source.spaceBeforeLines ?? 0,
    spaceAfterLines: source[keys.after] ?? source.spaceAfterLines ?? 0
  }
}
