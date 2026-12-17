import { resolveLayout } from '../../model/variant-layout'
import { insertBeforeSpace } from './paragraphs'
import type { CompositeBlock, QuestionBlock, QuestionFields, Variant } from '../../model/types'
import type { DocParagraph, DocRun } from '../ir'
import { BODY_LINE_HEIGHT_TWIP } from '../styles'
import type { FormatPreset } from '../../presets'
import { formatProps, fontProp, fixedLabelPara } from './paragraphs'
import { toRuns } from './runs'
import { contentWithFigures, placeFigures } from './figures'
import { REVIEW_LABEL, ORIGIN_LABEL, IMPORTANT_LABEL } from './question'

// ---------------- 综合题 ----------------

export function buildComposite(
  c: CompositeBlock,
  variant: Variant,
  preset: FormatPreset,
  fields: Required<QuestionFields>,
  buildItem: (item: QuestionBlock) => DocParagraph[],
  tableSpacing = 1
): DocParagraph[] {
  const paras: DocParagraph[] = []
  const key = (suffix: string): string => `${c.id}:${suffix}`
  const importantMark: DocRun = { kind: 'text', text: IMPORTANT_LABEL, marks: { bold: true, color: preset.keyPoint.marks.color } }
  const showImportant = fields.important && c.important === true && variant === 'teacher'
  if (c.title.trim() !== '') {
    const titleRuns: DocRun[] = [{ kind: 'text', text: c.title }]
    if (showImportant) titleRuns.unshift(importantMark)
    paras.push({ key: key('title'), sourceBlockId: c.id, style: 'compositeTitle', runs: titleRuns, keepNext: true, editTarget: { field: 'title', paragraph: 0 } })
  }
  const background = contentWithFigures(c.id, 'background', c.background, c.figures, 'compositeBackground', tableSpacing, variant)
  if (c.title.trim() === '' && showImportant) {
    if (background.length > 0 && background[0]!.style === 'compositeBackground') {
      background[0] = { ...background[0]!, runs: [importantMark, ...background[0]!.runs] }
    } else {
      background.unshift({ key: key('important'), sourceBlockId: c.id, style: 'compositeBackground', runs: [importantMark], keepNext: true })
    }
  }
  // 背景与第一道小题保持在同一页
  background.forEach((p) => (p.keepNext = true))
  paras.push(...background)
  for (const item of c.items) paras.push(...buildItem(item))

  if (variant === 'teacher') {
    const start = paras.length
    const answerParas: DocParagraph[] = c.answer.map((p, i) => ({
      key: key(`ans${i}`),
      sourceBlockId: c.id,
      style: 'answer',
      ...(i === 0 ? { label: '【答案】' } : {}),
      ...fontProp(p),
      anchorIndex: i,
      anchorGroup: 'answer',
      editTarget: { field: 'answer', paragraph: i },
      runs: toRuns(p, { blockId: c.id, path: ['answer', i] }, undefined, tableSpacing)
    }))
    paras.push(...placeFigures(answerParas, c.answerFigures ?? [], c.id, 'answer', key('ansfig')))
    if ((c.knowledgePoints?.length ?? 0) > 0) {
      paras.push({ ...fixedLabelPara(key('kp'), 'knowledge', c.knowledgePoints!.join('；')), sourceBlockId: c.id, editTarget: { field: 'knowledgePoints', paragraph: 0 } })
    }
    if (c.keyPoint !== undefined && c.keyPoint !== '') {
      paras.push({ ...fixedLabelPara(key('key'), 'keyPoint', c.keyPoint), sourceBlockId: c.id, editTarget: { field: 'keyPoint', paragraph: 0 } })
    }
    if (c.difficultPoint !== undefined && c.difficultPoint !== '') {
      paras.push({ ...fixedLabelPara(key('diff'), 'difficultPoint', c.difficultPoint), sourceBlockId: c.id, editTarget: { field: 'difficultPoint', paragraph: 0 } })
    }
    if (fields.origin && c.origin !== undefined && c.origin.trim() !== '') {
      paras.push({
        key: key('origin'),
        sourceBlockId: c.id,
        style: 'analysis',
        editTarget: { field: 'origin', paragraph: 0 },
        runs: [{ kind: 'text', text: `${ORIGIN_LABEL}${c.origin.trim()}` }]
      })
    }
    if (fields.review && c.review !== undefined) {
      c.review.forEach((p, i) => {
        const runs = toRuns(p, { blockId: c.id, path: ['review', i] }, undefined, tableSpacing)
        if (i === 0) runs.unshift({ kind: 'text', text: REVIEW_LABEL })
        paras.push({ key: key(`rev${i}`), sourceBlockId: c.id, style: 'analysis', ...formatProps(p), editTarget: { field: 'review', paragraph: i }, runs })
      })
    }
    const analysisParas: DocParagraph[] = c.analysis.map((p, i) => ({
      key: key(`ana${i}`),
      sourceBlockId: c.id,
      style: 'analysis',
      ...formatProps(p),
      anchorIndex: i,
      anchorGroup: 'analysis',
      editTarget: { field: 'analysis', paragraph: i },
      runs: toRuns(p, { blockId: c.id, path: ['analysis', i] }, undefined, tableSpacing)
    }))
    paras.push(...placeFigures(analysisParas, c.analysisFigures ?? [], c.id, 'analysis', key('anafig')))
    for (let i = start; i < paras.length; i++) paras[i]!.shaded = true
    const hasFreeFloat =
      c.figures.some((f) => f.placement === 'free') ||
      c.items.some(
        (it) =>
          it.question.figures.some((f) => f.placement === 'free') ||
          it.question.subQuestions.some((sq) => (sq.figures ?? []).some((f) => f.placement === 'free'))
      )
    if (hasFreeFloat && paras.length > start) {
      paras[start]!.clearFloats = true
    }
  }

  const spaceLines = variant === 'student' ? c.layout.studentSpaceLines : c.layout.teacherSpaceLines
  if (spaceLines > 0) {
    paras.push({ key: key('space'), sourceBlockId: c.id, style: 'body', runs: [], spacerTwip: Math.round(spaceLines * BODY_LINE_HEIGHT_TWIP) })
    const prev = paras[paras.length - 2]
    if (prev !== undefined) prev.keepNext = true
  }
  // 综合题通常较长：只有设为“整题同页”时才整体保持在同一页
  if (c.layout.keepTogether === 'always') {
    paras.forEach((p, i) => {
      p.keepLines = true
      if (i < paras.length - 1) p.keepNext = true
    })
  }
  const first = paras[0]
  const layout = resolveLayout(c.layout, variant)
  if (layout.pageBreakBefore && first !== undefined) first.pageBreakBefore = true
  if (c.restartNumbering === true && first !== undefined && first.restartNumbering !== true) first.restartNumbering = true
  insertBeforeSpace(paras, 0, layout.spaceBeforeLines)
  return paras
}
