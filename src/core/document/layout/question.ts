import { resolveLayout } from '../../model/variant-layout'
import { insertBeforeSpace } from './paragraphs'
import type { OptionStops, DifficultyDisplay, Question, QuestionFields, RichText, Variant } from '../../model/types'
import type { DocParagraph, DocRun, FloatingTable } from '../ir'
import { BODY_LINE_HEIGHT_TWIP, STYLE_SPECS, UNNUMBERED_STEM_INDENT_TWIP } from '../styles'
import { DEFAULT_OPTION_STOPS } from '../../model/factory'
import { subQuestionStartNumber } from '../../model/sub-questions'
import { difficultyOf, getPreset, starText, type FormatPreset } from '../../presets'
import { A4_PAGE, contentWidthTwip } from '../units'
import { formatProps, fontProp, fixedLabelPara } from './paragraphs'
import { type RefBase, toRuns, toDocTable, tableWidthEmu } from './runs'
import {
  type FigItem,
  rightFloating,
  freeFloating,
  addFloating,
  hasRightAligned,
  imageParagraphs,
  placeFigures
} from './figures'
import { buildOptionParagraphs } from './options'

export const REVIEW_LABEL = '【审题】'
export const ORIGIN_LABEL = '【来源】'
export const IMPORTANT_LABEL = '【重点题】'

export function buildQuestion(
  blockId: string,
  q: Question,
  /** 题号文字，如“3.”“a.” */
  label: string,
  variant: Variant,
  keepTogetherByDefault: boolean,
  projectStops: OptionStops = DEFAULT_OPTION_STOPS,
  preset: FormatPreset = getPreset(undefined),
  difficultyDisplay: DifficultyDisplay = 'both',
  /** 题目可选项（审题、重点题、来源）是否使用 */
  fields: QuestionFields = { review: false, important: false, origin: false },
  tableSpacing = 1,
  allowTableSplit = false
): DocParagraph[] {
  const paras: DocParagraph[] = []
  const key = (suffix: string): string => `${blockId}:${suffix}`
  /** 题目中某段富文本的位置，供公式回写 */
  const at = (...path: Array<string | number>): RefBase => ({ blockId, path: ['question', ...path] })
  const push = (p: Omit<DocParagraph, 'sourceBlockId'>): void => {
    paras.push({ ...p, sourceBlockId: blockId })
  }

  // 题干：第一段带题号，难度标记写作【B】前缀
  const numbered = preset.numberQuestions !== false
  const stemIndent = numbered ? STYLE_SPECS.question.indentLeftTwip : 0
  const stemTableWidth = contentWidthTwip(A4_PAGE) - stemIndent
  const stem: RichText = q.stem.length > 0 ? q.stem : [{ inlines: [] }]
  stem.forEach((p, i) => {
    const runs = toRuns(p, q.stem.length > 0 ? at('stem', i) : undefined, stemTableWidth, tableSpacing)
    // 难度：等级写作【B】，其后是对应的星级，如【B】★★（等级与星级的对应见格式预设）
    // 显示哪些由版式设置决定（等级和星级 / 只显示等级 / 只显示星级 / 不显示）
    const d = difficultyOf(q, preset)
    const showGrade = difficultyDisplay === 'both' || difficultyDisplay === 'grade'
    const showStars = difficultyDisplay === 'both' || difficultyDisplay === 'stars'
    const prefix = (showGrade && d.grade !== undefined ? `【${d.grade}】` : '') + (showStars ? starText(d.stars) : '')
    if (i === 0 && prefix !== '') runs.unshift({ kind: 'text', text: prefix })
    // 重点题：教师版题干前加【重点题】（与“重点”格式同色、加粗）
    if (i === 0 && fields.important && q.important === true && variant === 'teacher') {
      runs.unshift({ kind: 'text', text: IMPORTANT_LABEL, marks: { bold: true, color: preset.keyPoint.marks.color } })
    }
    // 不编号（题型整理）：题干不显示题号，取消悬挂缩进，各段首行缩进两个字
    push({
      key: key(`stem${i}`),
      anchorIndex: i,
      editTarget: { field: 'stem', paragraph: i },
      style: i === 0 ? 'question' : 'questionContinued',
      ...(i === 0 && numbered ? { label, ...(/^\d/.test(label) ? {} : { manualLabel: true }), ...(q.restartNumbering === true ? { restartNumbering: true } : {}) } : {}),
      ...(numbered ? {} : { ...(i === 0 ? { unnumbered: true } : {}), indentLeftTwip: 0, firstLineIndentTwip: UNNUMBERED_STEM_INDENT_TWIP }),
      ...fontProp(p),
      runs
    })
  })

  // ---- 题图 ----
  const stemParas = paras.slice()
  const figs = q.figures.map((fig, index) => ({ fig, index }))
  const hasItems = q.options.length > 0 || q.subQuestions.length > 0
  /** 按位置分组；放不下的（如同一段已有右侧图）退回题干下方 */
  const below: FigItem[] = []
  const belowCenter: FigItem[] = []
  const rightItems: FigItem[] = []
  const belowItem = new Map<number, FigItem[]>()
  const belowAll: FigItem[] = []
  let rightSideFigWidthEmu = 0
  for (const item of figs) {
    const { fig } = item
    const host = stemParas[Math.min(fig.anchorParagraph ?? 0, stemParas.length - 1)]
    if (fig.placement === 'right' && host !== undefined && !hasRightAligned(host)) {
      addFloating(host, rightFloating(fig, blockId, item.index, 'vertical'))
      rightSideFigWidthEmu = Math.max(rightSideFigWidthEmu, fig.widthEmu)
    } else if (fig.placement === 'free' && host !== undefined) {
      addFloating(host, freeFloating(fig, blockId, item.index))
    } else if (fig.placement === 'right-items' && hasItems) {
      rightItems.push(item)
      if (rightItems.length === 1) rightSideFigWidthEmu = Math.max(rightSideFigWidthEmu, fig.widthEmu)
    } else if (fig.placement === 'below-item' && fig.anchorItem !== undefined && fig.anchorItem < q.subQuestions.length) {
      const list = belowItem.get(fig.anchorItem) ?? []
      list.push(item)
      belowItem.set(fig.anchorItem, list)
    } else if (fig.placement === 'below-all' || fig.placement === 'below-item') {
      belowAll.push(item)
    } else if (fig.placement === 'center') {
      belowCenter.push(item)
    } else {
      below.push(item)
    }
  }
  // ---- 题干表格：位置与题图相同（没有自由位置）。题干右侧的表格环绕锚定段落，每段只环绕一个（图或表），多出的退回下方 ----
  const tables = q.tables ?? []
  const tableRun = (k: number): DocRun => {
    const ref = { blockId, path: ['question', 'tables', k, 'table'] }
    return { kind: 'table', table: toDocTable(tables[k]!.table, ref, stemTableWidth, tableSpacing), ref }
  }
  const floatingTable = (k: number): FloatingTable => {
    const ref = { blockId, path: ['question', 'tables', k, 'table'] }
    return { table: toDocTable(tables[k]!.table, ref, stemTableWidth, tableSpacing), ref, tableIndex: k }
  }
  const tablePara = (k: number, suffix: string, center: boolean): Omit<DocParagraph, 'sourceBlockId'> => ({
    key: key(`${suffix}${k}`),
    style: 'questionContinued',
    ...(numbered ? {} : { indentLeftTwip: 0 }),
    ...(center ? { align: 'center' as const } : {}),
    editTarget: { field: 'tables', paragraph: k },
    runs: [tableRun(k)]
  })
  const lastStem = stemParas.length - 1
  /** 排在题干第 N 段之后的表格 */
  const tablesAfter = new Map<number, Array<{ k: number; center: boolean }>>()
  const addAfter = (n: number, k: number, center: boolean): void => {
    const list = tablesAfter.get(n) ?? []
    list.push({ k, center })
    tablesAfter.set(n, list)
  }
  const rightItemTables: number[] = []
  const belowItemTables = new Map<number, number[]>()
  const belowAllTables: number[] = []
  tables.forEach((t, k) => {
    const anchor = Math.min(t.anchorParagraph ?? lastStem, lastStem)
    if (t.placement === 'right') {
      const host = stemParas[Math.min(t.anchorParagraph ?? 0, lastStem)]
      if (host !== undefined && !hasRightAligned(host)) {
        ;(host.floatingTables ??= []).push(floatingTable(k))
        rightSideFigWidthEmu = Math.max(rightSideFigWidthEmu, tableWidthEmu(t.table, stemTableWidth))
      } else addAfter(lastStem, k, false)
    } else if (t.placement === 'right-items' && hasItems) {
      rightItemTables.push(k)
    } else if (t.placement === 'below-item' && t.anchorItem !== undefined && t.anchorItem < q.subQuestions.length) {
      belowItemTables.set(t.anchorItem, [...(belowItemTables.get(t.anchorItem) ?? []), k])
    } else if (t.placement === 'below-all' || t.placement === 'below-item') {
      belowAllTables.push(k)
    } else {
      addAfter(anchor, k, t.placement === 'center')
    }
  })
  if (rightItems.length === 0 && rightItemTables.length > 0) {
    rightSideFigWidthEmu = Math.max(rightSideFigWidthEmu, tableWidthEmu(tables[rightItemTables[0]!]!.table, stemTableWidth))
  }
  if (tablesAfter.size > 0) {
    // 题干各段之后插入表格段落（此时 paras 中只有题干段落）
    paras.length = 0
    stemParas.forEach((sp, i) => {
      paras.push(sp)
      for (const { k, center } of tablesAfter.get(i) ?? []) push(tablePara(k, center ? 'tbl-c' : 'tbl', center))
    })
  }

  if (below.length > 0) for (const ip of imageParagraphs(key('fig-below'), below, blockId)) push(ip)
  if (belowCenter.length > 0) for (const ip of imageParagraphs(key('fig-center'), belowCenter, blockId, undefined, 'center')) push(ip)

  /** 选项或小问的第一段：挂“位于选项/小问右侧”的图（多张时其余排在全部文字之后） */
  let itemsHostKey: string | null = null
  const attachRightItems = (p: DocParagraph): void => {
    if (itemsHostKey !== null || (rightItems.length === 0 && rightItemTables.length === 0)) return
    itemsHostKey = p.key
    if (rightItems.length > 0) {
      const [firstFig, ...rest] = rightItems
      addFloating(p, rightFloating(firstFig!.fig, blockId, firstFig!.index, 'vertical'))
      belowAll.unshift(...rest)
      // 图片优先：选项右侧已有图片时，表格排在全部文字之后
      belowAllTables.unshift(...rightItemTables)
    } else {
      const [first, ...rest] = rightItemTables
      ;(p.floatingTables ??= []).push(floatingTable(first!))
      belowAllTables.unshift(...rest)
    }
  }

  // 选项：右侧有图时根据图片宽度自适应缩小选项间距，使 2 列/4 列选项与右侧图同行排列
  if (q.options.length > 0) {
    const optParas = buildOptionParagraphs(blockId, tableSpacing, {
      options: q.options,
      setting: q.layout.optionColumns,
      rawStops: q.layout.optionStops ?? projectStops,
      hasRightFloat: rightItems.length > 0 || rightItemTables.length > 0,
      rightWidthEmu: rightSideFigWidthEmu,
      pathBase: ['question', 'options'],
      keyPrefix: 'opt',
      sourceBlockId: blockId
    })
    for (const op of optParas) {
      paras.push(op)
      attachRightItems(op)
    }
  }

  // 小问（附属小题）：依次排布小问正文、小问插图、小问选项（及兼容旧数据的 below-item 图表）
  const subStart = subQuestionStartNumber(q)
  q.subQuestions.forEach((sq, i) => {
    const subContent: RichText = sq.content.length > 0 ? sq.content : [{ inlines: [] }]
    const sqParas: DocParagraph[] = subContent.map((p, j) => ({
      key: key(`sub${i}-${j}`),
      sourceBlockId: sq.id,
      style: j === 0 ? 'subQuestion' : 'questionContinued',
      ...(j === 0 ? { label: `(${subStart + i})`, ...(subStart > 1 ? { manualLabel: true } : {}) } : {}),
      ...fontProp(p),
      anchorIndex: j,
      editTarget: { field: 'content', paragraph: j },
      runs: toRuns(
        p,
        sq.content.length > 0 ? at('subQuestions', i, 'content', j) : undefined,
        contentWidthTwip(A4_PAGE) - STYLE_SPECS.subQuestion.indentLeftTwip,
        tableSpacing
      )
    }))

    const sqBelowAfter = new Map<number, FigItem[]>()
    const sqCenterAfter = new Map<number, FigItem[]>()
    const sqRightItems: FigItem[] = []
    const sqBelowAll: FigItem[] = []
    let sqRightWidthEmu = 0
    const sqHasOptions = (sq.options?.length ?? 0) > 0
    const sqLastIdx = Math.max(0, sqParas.length - 1)

    ;(sq.figures ?? []).forEach((fig, fIdx) => {
      const item: FigItem = { fig, index: fIdx }
      const host = sqParas[Math.min(fig.anchorParagraph ?? 0, sqLastIdx)]
      if (fig.placement === 'right' && host !== undefined && !hasRightAligned(host)) {
        addFloating(host, rightFloating(fig, blockId, fIdx, 'vertical', undefined, sq.id))
        sqRightWidthEmu = Math.max(sqRightWidthEmu, fig.widthEmu)
      } else if (fig.placement === 'free' && host !== undefined) {
        addFloating(host, freeFloating(fig, blockId, fIdx, undefined, sq.id))
      } else if (fig.placement === 'right-items' && sqHasOptions) {
        sqRightItems.push(item)
        if (sqRightItems.length === 1) sqRightWidthEmu = Math.max(sqRightWidthEmu, fig.widthEmu)
      } else if (fig.placement === 'below-all') {
        sqBelowAll.push(item)
      } else {
        const anchor = Math.min(fig.anchorParagraph ?? sqLastIdx, sqLastIdx)
        const targetMap = fig.placement === 'center' ? sqCenterAfter : sqBelowAfter
        targetMap.set(anchor, [...(targetMap.get(anchor) ?? []), item])
      }
    })

    sqParas.forEach((sp, pIdx) => {
      paras.push(sp)
      if (pIdx === 0) {
        const subLayout = resolveLayout(sq, variant)
        if (subLayout.pageBreakBefore) sp.pageBreakBefore = true
        insertBeforeSpace(paras, paras.length - 1, subLayout.spaceBeforeLines)
      }
      attachRightItems(sp)
      const belowList = sqBelowAfter.get(pIdx)
      if (belowList !== undefined) paras.push(...imageParagraphs(key(`sub${i}-fig${pIdx}`), belowList, blockId, undefined, undefined, sq.id))
      const centerList = sqCenterAfter.get(pIdx)
      if (centerList !== undefined) paras.push(...imageParagraphs(key(`sub${i}-figc${pIdx}`), centerList, blockId, undefined, 'center', sq.id))
    })

    if (sq.options !== undefined && sq.options.length > 0) {
      const sqOptParas = buildOptionParagraphs(blockId, tableSpacing, {
        options: sq.options,
        setting: sq.optionColumns ?? 'auto',
        rawStops: sq.optionStops ?? q.layout.optionStops ?? projectStops,
        hasRightFloat: sqRightItems.length > 0,
        rightWidthEmu: sqRightWidthEmu,
        pathBase: ['question', 'subQuestions', i, 'options'],
        keyPrefix: `sub${i}-opt`,
        sourceBlockId: sq.id,
        subQuestionId: sq.id
      })
      sqOptParas.forEach((op, rowIdx) => {
        if (rowIdx === 0 && sqRightItems.length > 0) {
          const [firstFig, ...rest] = sqRightItems
          addFloating(op, rightFloating(firstFig!.fig, blockId, firstFig!.index, 'vertical', undefined, sq.id))
          sqBelowAll.unshift(...rest)
        }
        paras.push(op)
      })
    }

    if (sqBelowAll.length > 0) paras.push(...imageParagraphs(key(`sub${i}-fig-all`), sqBelowAll, blockId, undefined, undefined, sq.id))

    const list = belowItem.get(i)
    if (list !== undefined) for (const ip of imageParagraphs(key(`fig-sub${i}`), list, blockId)) push(ip)
    for (const k of belowItemTables.get(i) ?? []) push(tablePara(k, `tbl-sub${i}-`, false))

    const sqSpaceLines = variant === 'student' ? (sq.studentSpaceLines ?? 0) : (sq.teacherSpaceLines ?? 0)
    if (sqSpaceLines > 0) {
      paras.push({
        key: key(`sub${i}-space`),
        sourceBlockId: sq.id,
        style: 'body',
        runs: [],
        spacerTwip: Math.round(sqSpaceLines * BODY_LINE_HEIGHT_TWIP)
      })
    }
  })

  if (belowAll.length > 0) for (const ip of imageParagraphs(key('fig-all'), belowAll, blockId)) push(ip)
  for (const k of belowAllTables) push(tablePara(k, 'tbl-all', false))

  /** 题目主体（题干、题图、选项、小问）的段落数，主体始终保持在同一页 */
  const bodyCount = paras.length

  // 教师版内容
  if (variant === 'teacher') {
    const teacherStart = paras.length
    const answerParas = q.answer.map((p, i): DocParagraph => ({
      key: key(`ans${i}`),
      sourceBlockId: blockId,
      style: 'answer',
      ...(i === 0 ? { label: '【答案】' } : {}),
      ...fontProp(p),
      anchorIndex: i,
      anchorGroup: 'answer',
      editTarget: { field: 'answer', paragraph: i },
      runs: toRuns(p, at('answer', i), undefined, tableSpacing)
    }))
    paras.push(...placeFigures(answerParas, q.answerFigures ?? [], blockId, 'answer', key('ansfig')))
    if (q.knowledgePoints.length > 0) {
      push({ ...fixedLabelPara(key('kp'), 'knowledge', q.knowledgePoints.join('；')), editTarget: { field: 'knowledgePoints', paragraph: 0 } })
    }
    if (q.keyPoint !== undefined && q.keyPoint !== '') {
      push({ ...fixedLabelPara(key('key'), 'keyPoint', q.keyPoint), editTarget: { field: 'keyPoint', paragraph: 0 } })
    }
    if (q.difficultPoint !== undefined && q.difficultPoint !== '') {
      push({ ...fixedLabelPara(key('diff'), 'difficultPoint', q.difficultPoint), editTarget: { field: 'difficultPoint', paragraph: 0 } })
    }
    // 来源：排在解析与审题之前，教师版显示【来源】（可在“题目可选项”中开关）
    if (fields.origin && q.origin !== undefined && q.origin.trim() !== '') {
      push({
        key: key('origin'),
        style: 'analysis',
        editTarget: { field: 'origin', paragraph: 0 },
        runs: [{ kind: 'text', text: `${ORIGIN_LABEL}${q.origin.trim()}` }]
      })
    }
    // 审题：排在解析之前，第一段前加【审题】
    if (fields.review && q.review !== undefined) {
      q.review.forEach((p, i) => {
        const runs = toRuns(p, at('review', i), undefined, tableSpacing)
        if (i === 0) runs.unshift({ kind: 'text', text: REVIEW_LABEL })
        push({ key: key(`rev${i}`), style: 'analysis', ...formatProps(p), editTarget: { field: 'review', paragraph: i }, runs })
      })
    }
    const analysisParas = q.analysis.map((p, i): DocParagraph => ({
      key: key(`ana${i}`),
      sourceBlockId: blockId,
      style: 'analysis',
      ...formatProps(p),
      anchorIndex: i,
      anchorGroup: 'analysis',
      editTarget: { field: 'analysis', paragraph: i },
      runs: toRuns(p, at('analysis', i), undefined, tableSpacing)
    }))
    paras.push(...placeFigures(analysisParas, q.analysisFigures ?? [], blockId, 'analysis', key('anafig')))
    for (let i = teacherStart; i < paras.length; i++) paras[i]!.shaded = true
    // 题目存在自由位置插图时，教案中的答案与解析统一从图片最下方起排，不与插图左右环绕
    const hasFreeFloat =
      q.figures.some((f) => f.placement === 'free') ||
      q.subQuestions.some((sq) => (sq.figures ?? []).some((f) => f.placement === 'free'))
    if (hasFreeFloat && paras.length > teacherStart) {
      paras[teacherStart]!.clearFloats = true
    }
  }

  // 作答留白：在题目末尾追加一个固定高度的空段落。
  // 不用段后间距实现，因为 Word 会在页底截掉段后间距，作答空间会凭空消失。
  const spaceLines = variant === 'student' ? q.layout.studentSpaceLines : q.layout.teacherSpaceLines
  if (spaceLines > 0) {
    push({
      key: key('space'),
      style: 'body',
      runs: [],
      spacerTwip: Math.round(spaceLines * BODY_LINE_HEIGHT_TWIP)
    })
  }

  // 防跨页。整题同页：除最后一段外都“与下段同页”，所有段“段中不分页”。
  // 允许跨页：题干（及题干下方配图）与第一个选项行保持同页，避免题干孤零零留在页底；
  // 多个选项行之间，以及答案与详解均可跨页。作答留白无论哪种设置都与前一段同页。
  const keepAll = q.layout.keepTogether === 'always' || (q.layout.keepTogether === 'auto' && keepTogetherByDefault)
  const keptCount = keepAll ? paras.length : bodyCount
  paras.forEach((p, i) => {
    const nextIsSpacer = paras[i + 1]?.spacerTwip !== undefined && !paras[i + 1]!.leadingSpace
    const isSplittableTable =
      allowTableSplit && !keepAll && p.runs.length === 1 && p.runs[0]!.kind === 'table' && p.label === undefined
    if (i < keptCount) {
      if (!isSplittableTable) p.keepLines = true
      if (i < keptCount - 1 && (keepAll || (p.style !== 'option' && !isSplittableTable && p.spacerTwip === undefined))) p.keepNext = true
    }
    if (nextIsSpacer) p.keepNext = true
  })
  const firstPara = paras[0]
  const layout = resolveLayout(q.layout, variant)
  if (layout.pageBreakBefore && firstPara !== undefined) firstPara.pageBreakBefore = true

  insertBeforeSpace(paras, 0, layout.spaceBeforeLines)
  return paras
}
