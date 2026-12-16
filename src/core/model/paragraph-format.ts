import type { ParagraphBlock, ParagraphFormat, RichText } from './types'

/** 新建的空正文也可以预设格式，第一次设置时才创建首段。 */
export function setParagraphFormat(content: RichText, index: number, patch: ParagraphFormat): RichText {
  const current = content[index]
  if (!current && (index !== 0 || content.length !== 0)) return content
  const format = { ...current?.format, ...patch }
  if (format.firstLineChars === 0) delete format.firstLineChars
  if (format.spaceAfterLines === 0) delete format.spaceAfterLines
  if (format.pageBreakBefore === false) delete format.pageBreakBefore
  const keys = Object.keys(patch) as (keyof ParagraphFormat)[]
  if (keys.every(key => format[key] === current?.format?.[key])) return content
  const next = content.slice()
  const inlines = current?.inlines ?? []
  next[index] = Object.keys(format).length ? { inlines, format } : { inlines }
  return next
}

/** 预览指向具体段落。大纲指向整块，换页作用于首段，空行加在末段。 */
export function paragraphLayout(block: ParagraphBlock, index?: number) {
  const first = index ?? 0
  const last = index ?? Math.max(0, block.content.length - 1)
  return {
    first,
    last,
    pageBreakBefore: block.content[first]?.format?.pageBreakBefore === true,
    spaceAfterLines: block.content[last]?.format?.spaceAfterLines ?? 0
  }
}

export function setParagraphLayout(
  block: ParagraphBlock,
  patch: Pick<ParagraphFormat, 'pageBreakBefore' | 'spaceAfterLines'>,
  index?: number
): ParagraphBlock {
  const { first, last } = paragraphLayout(block, index)
  let content = block.content
  if (patch.pageBreakBefore !== undefined) content = setParagraphFormat(content, first, { pageBreakBefore: patch.pageBreakBefore })
  if (patch.spaceAfterLines !== undefined) content = setParagraphFormat(content, last, { spaceAfterLines: patch.spaceAfterLines })
  return content === block.content ? block : { ...block, content }
}
