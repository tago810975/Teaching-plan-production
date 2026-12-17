import { resolveLayout } from './variant-layout'
import type { ParagraphBlock, ParagraphFormat, RichText, VariantLayout } from './types'

/** 新建的空正文也可以预设格式，第一次设置时才创建首段。 */
export function setParagraphFormat(content: RichText, index: number, patch: ParagraphFormat): RichText {
  const current = content[index]
  if (!current && (index !== 0 || content.length !== 0)) return content
  const format = { ...current?.format, ...patch }
  if (format.firstLineChars === 0) delete format.firstLineChars
  if (format.spaceBeforeLines === 0) delete format.spaceBeforeLines
  if (format.spaceAfterLines === 0) delete format.spaceAfterLines
  if (format.pageBreakBefore === false) delete format.pageBreakBefore
  const keys = Object.keys(patch) as (keyof ParagraphFormat)[]
  if (keys.every(key => format[key] === current?.format?.[key])) return content
  const next = content.slice()
  const inlines = current?.inlines ?? []
  next[index] = Object.keys(format).length ? { inlines, format } : { inlines }
  return next
}

/** 预览指向具体段落。大纲指向整块，换页作用于首段，前后空行分别作用于首末段。 */
export function paragraphLayout(block: ParagraphBlock, index?: number) {
  const first = index ?? 0
  const last = index ?? Math.max(0, block.content.length - 1)
  const head = block.content[first]?.format
  const tail = block.content[last]?.format
  const teacher = resolveLayout(head, 'teacher')
  const student = resolveLayout(head, 'student')
  return {
    first,
    last,
    teacherPageBreakBefore: teacher.pageBreakBefore,
    studentPageBreakBefore: student.pageBreakBefore,
    teacherBeforeLines: teacher.spaceBeforeLines,
    studentBeforeLines: student.spaceBeforeLines,
    teacherSpaceLines: resolveLayout(tail, 'teacher').spaceAfterLines,
    studentSpaceLines: resolveLayout(tail, 'student').spaceAfterLines,
    pageBreakBefore: block.content[first]?.format?.pageBreakBefore === true,
    spaceBeforeLines: block.content[first]?.format?.spaceBeforeLines ?? 0,
    spaceAfterLines: block.content[last]?.format?.spaceAfterLines ?? 0
  }
}

export function setParagraphLayout(
  block: ParagraphBlock,
  patch: VariantLayout & Pick<ParagraphFormat, 'pageBreakBefore' | 'spaceBeforeLines' | 'spaceAfterLines'>,
  index?: number
): ParagraphBlock {
  const { first, last } = paragraphLayout(block, index)
  let content = block.content
  const { teacherSpaceLines, studentSpaceLines, spaceAfterLines, ...start } = patch
  content = setParagraphFormat(content, first, start)
  content = setParagraphFormat(content, last, {
    ...(teacherSpaceLines !== undefined ? { teacherSpaceLines } : {}),
    ...(studentSpaceLines !== undefined ? { studentSpaceLines } : {}),
    ...(spaceAfterLines !== undefined ? { spaceAfterLines } : {})
  })
  return content === block.content ? block : { ...block, content }
}
