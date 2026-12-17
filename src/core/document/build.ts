import { resolveLayout } from '../model/variant-layout'
/**
 * 排版规则：工程数据 + 导出版本 → DocIR。
 *
 * 本入口与 layout/ 内的模块统一处理排版（题号、选项分列、教师/学生版取舍、
 * 题后留白、防跨页），预览和 Word 导出不得各自另写规则。
 */
import type { Block, QuestionBlock, Project, Variant } from '../model/types'
import { bodyTopTwip } from './header'
import type { DocIR, DocParagraph } from './ir'
import { isBlockIncludedInToc, tocDisplayText } from '../model/factory'
import { getPreset, presetStyles, resolveKeepTableTogether, resolveLineSpacing, resolveQuestionFields } from '../presets'
import { A4_PAGE } from './units'
import { createNumbering } from './layout/numbering'
import { applyStudentLines, blankKeyPoints } from './layout/student'
import { buildWorksheet } from './layout/worksheet'
import { formatProps, insertBeforeSpace, spacerAfter, textPara } from './layout/paragraphs'
import { toRuns } from './layout/runs'
import { buildKnowledge } from './layout/knowledge'
import { buildComposite } from './layout/composite'
import { buildQuestion } from './layout/question'

export { variantLetters } from './layout/numbering'
export { applyStudentLines, blankKeyPoints } from './layout/student'
export { REVIEW_LABEL, ORIGIN_LABEL, IMPORTANT_LABEL } from './layout/question'
export { resolveOptionColumns, estimateWidthTwip } from './layout/options'

const VARIANT_SUFFIX: Record<Variant, string> = { teacher: '(教案)', student: '(学案)' }

export function buildDocument(project: Project, variant: Variant): DocIR {
  const out: DocParagraph[] = []
  const numbering = createNumbering()
  const preset = getPreset(project.presetId)
  const spacing = resolveLineSpacing(project.layout, preset)
  const fields = resolveQuestionFields(project.layout, preset)
  const allowTableSplit = !resolveKeepTableTogether(project.layout, preset)[variant]

  function renderQuestion(item: QuestionBlock): DocParagraph[] {
    return buildQuestion(
      item.id, item.question, numbering.nextLabel(item.question), variant,
      project.layout.keepQuestionTogether[variant], project.layout.optionStops, preset,
      project.layout.difficultyDisplay, fields, spacing.table, allowTableSplit
    )
  }

  /** 各类块用哪一项行距 */
  const spacingOf = (type: Block['type']): number =>
    type === 'title' || type === 'section' || type === 'topic' || type === 'worksheet'
      ? spacing.heading
      : type === 'question' || type === 'composite'
        ? spacing.question
        : type === 'knowledge'
          ? spacing.knowledge
          : spacing.body

  const hasToc = project.blocks.some((b) => b.type === 'toc')
  const tocEntries: Array<{ blockId: string; text: string; bookmarkName: string }> = []
  const bookmarkByBlockId = new Map<string, string>()
  if (hasToc) {
    let bmIndex = 1
    for (const b of project.blocks) {
      if (!isBlockIncludedInToc(b)) continue
      const text = (tocDisplayText(b) ?? '').trim() || (b.type === 'worksheet' ? '作业单' : '未命名大标题')
      const bookmarkName = `_Toc${bmIndex++}`
      bookmarkByBlockId.set(b.id, bookmarkName)
      tocEntries.push({ blockId: b.id, text, bookmarkName })
    }
  }
  let pendingAfterToc: 'section' | 'page' | null = null

  for (const block of project.blocks) {
    const start = out.length
    buildBlock(block)
    if (block.type === 'title' || block.type === 'section' || block.type === 'topic') {
      if (out.length > start) {
        const layout = resolveLayout(block, variant)
        insertBeforeSpace(out, start, layout.spaceBeforeLines)
        const gap = spacerAfter(layout.spaceAfterLines, block.id + ':after', block.id)
        if (gap) out.push({ ...gap, keepNext: true })
      }
    } else if ('spaceBeforeLines' in block) {
      insertBeforeSpace(out, start, block.spaceBeforeLines)
    }
    if (pendingAfterToc !== null && out.length > start && block.type !== 'toc') {
      const first = out[start]!
      first.pageBreakBefore = true
      if (pendingAfterToc === 'section') first.restartPageNumber = true
      pendingAfterToc = null
    }
    // 行距：这一块的段落（作答留白等固定高度的空段落及自带行距的目录块除外）
    if (block.type !== 'toc') {
      const factor = spacingOf(block.type)
      if (factor !== 1) {
        const lineAuto = Math.round(240 * factor)
        for (let i = start; i < out.length; i++) if (out[i]!.spacerTwip === undefined) out[i]!.lineAuto = lineAuto
      }
    }
  }

  if (allowTableSplit) {
    for (const p of out) {
      if (p.keepLines === true) continue
      for (const r of p.runs) {
        if (r.kind === 'table') r.table.allowSplit = true
      }
    }
  }

  function buildBlock(block: Block): void {
    switch (block.type) {
      case 'toc': {
        const isFrontSeparate =
          block === project.blocks[0] && block.separateSection !== false && project.blocks.length > 1
        const tocStart = out.length
        out.push({
          key: `${block.id}:title`,
          sourceBlockId: block.id,
          style: 'body',
          align: 'center',
          font: 'song',
          bold: true,
          fontSizeHalfPt: block.titleSizeHalfPt ?? 44,
          spaceBeforeTwip: 0,
          spaceAfterTwip: 240,
          keepNext: true,
          ...(tocStart > 0 ? { pageBreakBefore: true } : {}),
          runs: [{ kind: 'text', text: block.title.trim() || '目录' }]
        })
        const entryLineAuto = Math.round(240 * (block.lineSpacing ?? 1.25))
        if (tocEntries.length === 0) {
          out.push({
            key: `${block.id}:empty`,
            sourceBlockId: block.id,
            style: 'body',
            align: 'center',
            font: 'song',
            fontSizeHalfPt: block.entrySizeHalfPt,
            lineAuto: entryLineAuto,
            spaceBeforeTwip: 0,
            spaceAfterTwip: 60,
            runs: [{ kind: 'text', text: '（暂无已加入目录的大标题，可在右侧属性面板勾选）', marks: { color: '888888' } }]
          })
        } else {
          tocEntries.forEach((entry, i) => {
            out.push({
              key: `${block.id}:entry:${i}`,
              sourceBlockId: block.id,
              style: 'body',
              align: 'left',
              font: 'song',
              fontSizeHalfPt: block.entrySizeHalfPt,
              lineAuto: entryLineAuto,
              spaceBeforeTwip: 0,
              spaceAfterTwip: 60,
              keepLines: true,
              indentLeftTwip: 0,
              firstLineIndentTwip: 0,
              tocEntry: {
                targetBlockId: entry.blockId,
                bookmarkName: entry.bookmarkName,
                leader: block.leader
              },
              runs: [{ kind: 'text', text: entry.text }]
            })
          })
        }
        if (isFrontSeparate && out.length > tocStart) {
          out[out.length - 1]!.tocSectionEnd = true
          pendingAfterToc = 'section'
        } else if (project.blocks.length > 1) {
          pendingAfterToc = 'page'
        }
        break
      }
      case 'title':
      case 'section':
      case 'topic': {
        if (block.type === 'section' && block.onlyIn !== undefined && block.onlyIn !== variant) break
        // 大标题、栏目标题、题型分组：可从新的一页开始（文档开头的不另起一页，免得出现空白页）、题号重新开始
        if (block.restartNumbering === true) {
          numbering.reset()
        }
        const bm = block.type === 'title' ? bookmarkByBlockId.get(block.id) : undefined
        out.push({
          ...textPara(block.id, block.type, block.text),
          ...(block.type === 'section' && block.icon !== undefined ? { leadingIcon: block.icon } : {}),
          ...(block.restartNumbering === true ? { restartNumbering: true } : {}),
          ...(resolveLayout(block, variant).pageBreakBefore && out.length > 0 ? { pageBreakBefore: true } : {}),
          ...(bm !== undefined ? { tocBookmark: bm } : {})
        })
        break
      }
      case 'worksheet': {
        numbering.reset()
        const wsParas = buildWorksheet(block, preset)
        const wsBm = bookmarkByBlockId.get(block.id)
        if (wsBm !== undefined && wsParas.length > 0) {
          wsParas[0]!.tocBookmark = wsBm
        }
        out.push(...wsParas)
        break
      }
      case 'paragraph':
        if (block.onlyIn !== undefined && block.onlyIn !== variant) break
        block.content.forEach((p, i) => {
          const layout = resolveLayout(p.format, variant)
          const format = formatProps(p, layout.pageBreakBefore)
          // 首个可见段落已在页首，两版分别判断，避免 Word 额外生成空白首页。
          if (out.length === 0) delete format.pageBreakBefore
          out.push({
            key: `${block.id}:${i}`,
            sourceBlockId: block.id,
            style: 'body',
            ...format,
            // 整块底纹（题型整理的审题注释框）
            ...(block.shaded === true ? { shaded: true } : {}),
            editTarget: { field: 'content', paragraph: i },
            runs: toRuns(p, { blockId: block.id, path: ['content', i] }, undefined, spacing.table)
          })
          insertBeforeSpace(out, out.length - 1, layout.spaceBeforeLines)
          const spacer = spacerAfter(layout.spaceAfterLines, `${block.id}:gap${i}`, block.id)
          if (spacer !== null) out.push({ ...spacer, editTarget: { field: 'content', paragraph: i } })
        })
        break
      case 'knowledge':
        out.push(...buildKnowledge(block, variant, project.layout.keepKnowledgeTogether[variant], spacing.table))
        break
      case 'composite': {
        if (block.restartNumbering === true) {
          numbering.reset()
        }
        out.push(...buildComposite(block, variant, preset, fields, renderQuestion, spacing.table))
        break
      }
      case 'question':
        out.push(...renderQuestion(block))
        break
    }
  }

  const { header } = project
  return {
    variant,
    page: A4_PAGE,
    header: { ...header, right: header.right === '' || !preset.header.variantSuffix ? header.right : header.right + VARIANT_SUFFIX[variant] },
    bodyTopTwip: bodyTopTwip(header, A4_PAGE),
    // 学生版：设了“书写横线”的表格单元格换成横线（题型整理的书写栏）；
    // 知识点手册的学生版：红色加粗的重点挖空成横线，用于默写
    paragraphs:
      variant === 'student'
        ? out.map((p) => {
            const lined = applyStudentLines(p)
            return preset.dictation.enabled ? blankKeyPoints(lined, preset.dictation) : lined
          })
        : out,
    styles: presetStyles(preset)
  }
}
