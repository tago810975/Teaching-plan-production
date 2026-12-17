import { resolveLayout } from '../../model/variant-layout'
import { insertBeforeSpace } from './paragraphs'
import type { KnowledgeBlock, RichText, Variant } from '../../model/types'
import type { DocParagraph } from '../ir'
import { BODY_LINE_HEIGHT_TWIP } from '../styles'
import { contentWithFigures } from './figures'

// ---------------- 知识点 ----------------

export function buildKnowledge(k: KnowledgeBlock, variant: Variant, keepTogetherByDefault: boolean, tableSpacing = 1): DocParagraph[] {
  const paras: DocParagraph[] = []
  const key = (suffix: string): string => `${k.id}:${suffix}`
  if (k.title.trim() !== '') {
    paras.push({ key: key('title'), sourceBlockId: k.id, style: 'topic', runs: [{ kind: 'text', text: k.title }], keepNext: true, editTarget: { field: 'title', paragraph: 0 } })
  }
  const content: RichText = k.content.length > 0 ? k.content : k.title.trim() === '' ? [{ inlines: [] }] : []
  paras.push(...contentWithFigures(k.id, 'content', content, k.figures, 'body', tableSpacing, variant))

  const spaceLines = variant === 'student' ? k.layout.studentSpaceLines : k.layout.teacherSpaceLines
  if (spaceLines > 0) {
    paras.push({ key: key('space'), sourceBlockId: k.id, style: 'body', runs: [], spacerTwip: Math.round(spaceLines * BODY_LINE_HEIGHT_TWIP) })
  }

  const keepAll = k.layout.keepTogether === 'always' || (k.layout.keepTogether === 'auto' && keepTogetherByDefault)
  paras.forEach((p, i) => {
    const isLast = i === paras.length - 1
    if (keepAll) {
      p.keepLines = true
      if (!isLast) p.keepNext = true
    }
    if (paras[i + 1]?.spacerTwip !== undefined && !paras[i + 1]!.leadingSpace) p.keepNext = true
  })
  const first = paras[0]
  const layout = resolveLayout(k.layout, variant)
  if (layout.pageBreakBefore && first !== undefined) first.pageBreakBefore = true
  insertBeforeSpace(paras, 0, layout.spaceBeforeLines)
  return paras
}
