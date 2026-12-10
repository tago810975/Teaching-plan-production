/**
 * 排版规则：工程数据 + 导出版本 → DocIR。
 *
 * 所有“怎么排”的决定都集中在这里（题号、选项分列、教师/学生版取舍、
 * 题后留白、防跨页），预览和 Word 导出不得各自另写规则。
 */
import type {
  Block,
  OptionStops,
  DifficultyDisplay,
  TableInline,
  WorksheetBlock,
  ChoiceOption,
  CompositeBlock,
  KnowledgeBlock,
  QuestionBlock,
  Inline,
  OptionColumns,
  Project,
  Question,
  QuestionFields,
  QuestionFigure,
  RichParagraph,
  RichText,
  Variant
} from '../model/types'
import { bodyTopTwip } from './header'
import type { DocIR, DocParagraph, DocRun, DocTable, FigureListName, FloatingImage, FloatingTable } from './ir'
import { columnWidths } from '../model/table'
import { BODY_LINE_HEIGHT_TWIP, FLOAT_GAP_EMU, STYLE_SPECS, UNNUMBERED_STEM_INDENT_TWIP, type StyleKey } from './styles'
import { DEFAULT_OPTION_STOPS, isBlockIncludedInToc, tocDisplayText } from '../model/factory'
import { subQuestionStartNumber } from '../model/sub-questions'
import { difficultyOf, getPreset, presetStyles, resolveKeepTableTogether, resolveLineSpacing, resolveQuestionFields, starText, type FormatPreset } from '../presets'
import { A4_PAGE, contentWidthTwip, emuToTwip } from './units'

const VARIANT_SUFFIX: Record<Variant, string> = { teacher: '(教案)', student: '(学案)' }

export function buildDocument(project: Project, variant: Variant): DocIR {
  const out: DocParagraph[] = []
  let questionNo = 0
  /** 当前编号题之后的第几道变式题（a、b、c……） */
  let variantNo = 0
  /** 下一道题的题号文字：普通题 1. 2. 3.，变式题 a. b. c.（文档开头就是变式题时按普通题编号） */
  const nextLabel = (q: Question): string => {
    if (q.restartNumbering === true) {
      questionNo = 0
      variantNo = 0
    }
    if (q.numberStyle === 'variant' && questionNo > 0) {
      variantNo += 1
      return `${variantLetters(variantNo)}.`
    }
    questionNo += 1
    variantNo = 0
    return `${questionNo}.`
  }
  const preset = getPreset(project.presetId)
  const spacing = resolveLineSpacing(project.layout, preset)
  const fields = resolveQuestionFields(project.layout, preset)
  const allowTableSplit = !resolveKeepTableTogether(project.layout, preset)[variant]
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
          questionNo = 0
          variantNo = 0
        }
        const bm = block.type === 'title' ? bookmarkByBlockId.get(block.id) : undefined
        out.push({
          ...textPara(block.id, block.type, block.text),
          ...(block.type === 'section' && block.icon !== undefined ? { leadingIcon: block.icon } : {}),
          ...(block.restartNumbering === true ? { restartNumbering: true } : {}),
          ...(block.pageBreakBefore === true && out.length > 0 ? { pageBreakBefore: true } : {}),
          ...(bm !== undefined ? { tocBookmark: bm } : {})
        })
        break
      }
      case 'worksheet': {
        questionNo = 0
        variantNo = 0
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
          out.push({
            key: `${block.id}:${i}`,
            sourceBlockId: block.id,
            style: 'body',
            ...formatProps(p),
            // 整块底纹（题型整理的审题注释框）
            ...(block.shaded === true ? { shaded: true } : {}),
            editTarget: { field: 'content', paragraph: i },
            runs: toRuns(p, { blockId: block.id, path: ['content', i] }, undefined, spacing.table)
          })
          const spacer = spacerAfter(p, `${block.id}:gap${i}`, block.id)
          if (spacer !== null) out.push(spacer)
        })
        break
      case 'knowledge':
        out.push(...buildKnowledge(block, variant, project.layout.keepKnowledgeTogether[variant], spacing.table))
        break
      case 'composite': {
        if (block.restartNumbering === true) {
          questionNo = 0
          variantNo = 0
        }
        const kt = project.layout.keepQuestionTogether[variant]
        out.push(
          ...buildComposite(
            block,
            variant,
            preset,
            fields,
            (item) => buildQuestion(item.id, item.question, nextLabel(item.question), variant, kt, project.layout.optionStops, preset, project.layout.difficultyDisplay, fields, spacing.table, allowTableSplit),
            spacing.table
          )
        )
        break
      }
      case 'question':
        out.push(...buildQuestion(block.id, block.question, nextLabel(block.question), variant, project.layout.keepQuestionTogether[variant], project.layout.optionStops, preset, project.layout.difficultyDisplay, fields, spacing.table, allowTableSplit))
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

// ---------------- 学生版书写横线 ----------------

/**
 * 学生版：表格中设了 studentLines 的单元格，内容换成同样行数的书写横线（教师版照常显示内容）。
 * 用于题型整理“思维过程 / 书写过程”对照表：教师版右栏是书写示范，学生版是空白的虚线格。
 */
export function applyStudentLines(p: DocParagraph): DocParagraph {
  const lined = (runs: DocRun[]): boolean =>
    runs.some((r) => r.kind === 'table' && r.table.rows.some((row) => row.cells.some((c) => (c.studentLines ?? 0) > 0 || c.paragraphs.some((cp) => lined(cp.runs)))))
  if (!lined(p.runs)) return p
  const mapRuns = (runs: DocRun[]): DocRun[] =>
    runs.map((r) =>
      r.kind !== 'table'
        ? r
        : {
            ...r,
            table: {
              ...r.table,
              rows: r.table.rows.map((row) => ({
                cells: row.cells.map((c) => {
                  const { studentLines, ...rest } = c
                  if (studentLines !== undefined && studentLines > 0) {
                    return { ...rest, paragraphs: Array.from({ length: studentLines }, () => ({ runs: [], ruleLine: true })) }
                  }
                  return { ...rest, paragraphs: c.paragraphs.map((cp) => ({ ...cp, runs: mapRuns(cp.runs) })) }
                })
              }))
            }
          }
    )
  return { ...p, runs: mapRuns(p.runs) }
}

// ---------------- 默写挖空 ----------------

const HEADING_STYLES = new Set(['title', 'section', 'topic'])

/**
 * 默写挖空：段落中加粗且为指定颜色的文字与公式换成横线（填空），相邻的合成一条。
 * 横线长度按内容估算：汉字、全角符号算一个字，字母数字算半个字，公式按 5 个字估计；
 * 至少 minChars 个字，并多留一个字的书写空间。标题不挖空。
 */
export function blankKeyPoints(p: DocParagraph, d: FormatPreset['dictation']): DocParagraph {
  if (HEADING_STYLES.has(p.style) || p.tocEntry !== undefined) return p
  const colors = new Set(d.colors.map((c) => c.toUpperCase()))
  const isKey = (r: DocRun): boolean => {
    if (r.kind === 'text') return r.text.trim() !== '' && (!d.bold || r.marks?.bold === true) && colors.has((r.marks?.color ?? '').toUpperCase())
    if (r.kind === 'math') return (!d.bold || r.bold === true) && colors.has((r.color ?? '').toUpperCase())
    return false
  }
  // 表格单元格中的重点同样挖空
  const blankRuns = (input: DocRun[]): DocRun[] => {
    const runs: DocRun[] = []
    let width = 0
    const flush = (): void => {
      if (width > 0) runs.push({ kind: 'blank', widthChars: Math.max(d.minChars, Math.ceil(width) + 1) })
      width = 0
    }
    for (const r of input) {
      if (isKey(r)) width += r.kind === 'text' ? textWidthChars(r.text) : 5
      else {
        flush()
        runs.push(
          r.kind === 'table'
            ? {
                ...r,
                table: {
                  ...r.table,
                  rows: r.table.rows.map((row) => ({ cells: row.cells.map((c) => ({ ...c, paragraphs: c.paragraphs.map((cp) => ({ ...cp, runs: blankRuns(cp.runs) })) })) }))
                }
              }
            : r
        )
      }
    }
    flush()
    return runs
  }
  const hasKey = (runs: DocRun[]): boolean => runs.some((r) => isKey(r) || (r.kind === 'table' && r.table.rows.some((row) => row.cells.some((c) => c.paragraphs.some((cp) => hasKey(cp.runs))))))
  if (!hasKey(p.runs)) return p
  return { ...p, runs: blankRuns(p.runs) }
}

/** 文字宽度（以字为单位）：汉字与全角符号 1，其余 0.5 */
function textWidthChars(s: string): number {
  let w = 0
  for (const ch of s) w += /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF\u3000-\u303F]/.test(ch) ? 1 : 0.5
  return w
}

// ---------------- 作业单 ----------------

/**
 * 作业单：与示例文档一致——（分页）大标题、空行、“姓名：____ 教室：____ 正确率：____”、空行。
 * 姓名栏各项之间用制表位对齐，填写处是带下划线的空白；之后的题目从 1 重新编号。
 */
function buildWorksheet(w: WorksheetBlock, preset: FormatPreset): DocParagraph[] {
  const cfg = preset.worksheet
  const line = (key: string): DocParagraph => ({ key: `${w.id}:${key}`, sourceBlockId: w.id, style: 'body', runs: [], spacerTwip: BODY_LINE_HEIGHT_TWIP, keepNext: true })
  const runs: DocRun[] = []
  w.fields.forEach((f, i) => {
    if (i > 0) runs.push({ kind: 'tab' })
    runs.push({ kind: 'text', text: `${f}：` }, { kind: 'blank', widthChars: cfg.blankChars })
  })
  const tabs = cfg.tabStopsTwip.slice(0, Math.max(0, w.fields.length - 1))
  return [
    {
      ...textPara(w.id, 'title', w.title),
      restartNumbering: true,
      ...(cfg.pageBreakBefore ? { pageBreakBefore: true } : {})
    },
    line('gap1'),
    {
      key: `${w.id}:fields`,
      sourceBlockId: w.id,
      style: 'body',
      keepNext: true,
      noWrap: true,
      ...(tabs.length > 0 ? { tabStopsTwip: tabs } : {}),
      runs
    },
    line('gap2')
  ]
}

// ---------------- 题目 ----------------

export const REVIEW_LABEL = '【审题】'
export const ORIGIN_LABEL = '【来源】'
export const IMPORTANT_LABEL = '【重点题】'

/** 变式题字母：1 → a，26 → z，27 → aa */
export function variantLetters(n: number): string {
  let out = ''
  for (let k = n; k > 0; k = Math.floor((k - 1) / 26)) out = String.fromCharCode(97 + ((k - 1) % 26)) + out
  return out
}

function buildQuestion(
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

  // 选项与小问共用的分列段落生成器：选项右侧有图时自适应缩小制表位间距
  const buildOptionParagraphs = (opts: {
    options: ChoiceOption[]
    setting: OptionColumns
    rawStops: OptionStops
    hasRightFloat: boolean
    rightWidthEmu: number
    pathBase: Array<string | number>
    keyPrefix: string
    sourceBlockId: string
    subQuestionId?: string
  }): DocParagraph[] => {
    const outParas: DocParagraph[] = []
    const effectiveSetting = opts.hasRightFloat && opts.setting === 'auto' ? 1 : opts.setting
    const rightEdgeTwip =
      opts.rightWidthEmu > 0
        ? Math.max(
            STYLE_SPECS.option.indentLeftTwip + 4 * CHAR_TWIP,
            contentWidthTwip(A4_PAGE) - Math.ceil(emuToTwip(opts.rightWidthEmu + FLOAT_GAP_EMU))
          )
        : contentWidthTwip(A4_PAGE)
    const stops = fitOptionStops(opts.rawStops, rightEdgeTwip)
    const columns = resolveOptionColumns(opts.options, effectiveSetting, stops, rightEdgeTwip)
    chunk(opts.options, columns).forEach((row, rowIndex) => {
      const runs: DocRun[] = []
      row.forEach((opt, j) => {
        if (j > 0) runs.push({ kind: 'tab' })
        const option = opts.options.indexOf(opt)
        const optFont = opt.content.format?.font
        const optRuns = toRuns(
          opt.content,
          { blockId, path: [...opts.pathBase, option, 'content'] },
          contentWidthTwip(A4_PAGE) - STYLE_SPECS.option.indentLeftTwip,
          tableSpacing
        ).map((r, inline): DocRun =>
          r.kind === 'image'
            ? {
                ...r,
                optionRef: {
                  blockId,
                  ...(opts.subQuestionId !== undefined ? { subQuestionId: opts.subQuestionId } : {}),
                  option,
                  inline
                }
              }
            : r.kind === 'text' && optFont !== undefined && r.marks?.font === undefined
              ? { ...r, marks: { ...r.marks, font: optFont } }
              : r
        )
        runs.push({ kind: 'text', text: `${opt.label}．` }, ...optRuns)
      })
      outParas.push({
        key: key(`${opts.keyPrefix}${rowIndex}`),
        sourceBlockId: opts.sourceBlockId,
        style: 'option',
        editTarget: { field: 'option', paragraph: opts.options.indexOf(row[0]!) },
        runs,
        ...(columns > 1 ? { tabStopsTwip: columns === 2 ? stops.two : stops.four } : {})
      })
    })
    return outParas
  }

  // 选项：右侧有图时根据图片宽度自适应缩小选项间距，使 2 列/4 列选项与右侧图同行排列
  if (q.options.length > 0) {
    const optParas = buildOptionParagraphs({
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
      attachRightItems(sp)
      const belowList = sqBelowAfter.get(pIdx)
      if (belowList !== undefined) paras.push(...imageParagraphs(key(`sub${i}-fig${pIdx}`), belowList, blockId, undefined, undefined, sq.id))
      const centerList = sqCenterAfter.get(pIdx)
      if (centerList !== undefined) paras.push(...imageParagraphs(key(`sub${i}-figc${pIdx}`), centerList, blockId, undefined, 'center', sq.id))
    })

    if (sq.options !== undefined && sq.options.length > 0) {
      const sqOptParas = buildOptionParagraphs({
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
    const nextIsSpacer = paras[i + 1]?.spacerTwip !== undefined
    const isSplittableTable =
      allowTableSplit && !keepAll && p.runs.length === 1 && p.runs[0]!.kind === 'table' && p.label === undefined
    if (i < keptCount) {
      if (!isSplittableTable) p.keepLines = true
      if (i < keptCount - 1 && (keepAll || (p.style !== 'option' && !isSplittableTable))) p.keepNext = true
    }
    if (nextIsSpacer) p.keepNext = true
  })
  const firstPara = paras[0]
  if (q.layout.pageBreakBefore && firstPara !== undefined) firstPara.pageBreakBefore = true

  return paras
}

// ---------------- 知识点 ----------------

function buildKnowledge(k: KnowledgeBlock, variant: Variant, keepTogetherByDefault: boolean, tableSpacing = 1): DocParagraph[] {
  const paras: DocParagraph[] = []
  const key = (suffix: string): string => `${k.id}:${suffix}`
  if (k.title.trim() !== '') {
    paras.push({ key: key('title'), sourceBlockId: k.id, style: 'topic', runs: [{ kind: 'text', text: k.title }], keepNext: true, editTarget: { field: 'title', paragraph: 0 } })
  }
  const content: RichText = k.content.length > 0 ? k.content : k.title.trim() === '' ? [{ inlines: [] }] : []
  paras.push(...contentWithFigures(k.id, 'content', content, k.figures, 'body', tableSpacing))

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
    if (paras[i + 1]?.spacerTwip !== undefined) p.keepNext = true
  })
  const first = paras[0]
  if (k.layout.pageBreakBefore && first !== undefined) first.pageBreakBefore = true
  return paras
}

/**
 * 正文段落与锚定在其上的图（知识点正文、综合题背景共用）：
 * 右侧环绕与自由位置的图挂在锚定段落上；“第 N 段之后”的图紧跟该段（同一位置的多张并排）；段后空行。
 */
function contentWithFigures(
  blockId: string,
  field: string,
  content: RichText,
  figures: QuestionFigure[],
  style: StyleKey,
  tableSpacing = 1
): DocParagraph[] {
  const out: DocParagraph[] = []
  const last = Math.max(0, content.length - 1)
  const key = (suffix: string): string => `${blockId}:${field}:${suffix}`
  const paras: DocParagraph[] = content.map((p, i) => ({
    key: key(`c${i}`),
    anchorIndex: i,
    editTarget: { field, paragraph: i },
    sourceBlockId: blockId,
    style,
    ...formatProps(p),
    runs: toRuns(p, { blockId, path: [field, i] }, undefined, tableSpacing)
  }))
  const after = new Map<number, FigItem[]>()
  for (const [index, fig] of figures.entries()) {
    const anchor = Math.min(fig.anchorParagraph ?? last, last)
    const host = paras[anchor]
    if (fig.placement === 'right' && host !== undefined && !hasRightAligned(host)) {
      addFloating(host, rightFloating(fig, blockId, index, 'vertical'))
    } else if (fig.placement === 'free' && host !== undefined) {
      addFloating(host, freeFloating(fig, blockId, index))
    } else {
      const list = after.get(anchor) ?? []
      list.push({ fig, index })
      after.set(anchor, list)
    }
  }
  paras.forEach((p, i) => {
    out.push(p)
    const figsAfter = after.get(i)
    if (figsAfter !== undefined) out.push(...imageParagraphs(key(`fig${i}`), figsAfter, blockId))
    const spacer = spacerAfter(content[i], key(`gap${i}`), blockId)
    if (spacer !== null) out.push(spacer)
  })
  if (paras.length === 0) {
    const figsAfter = after.get(0)
    if (figsAfter !== undefined) out.push(...imageParagraphs(key('fig0'), figsAfter, blockId))
  }
  return out
}

/**
 * 答案 / 解析中的插图：与知识点插图相同的规则——右侧环绕、自由位置挂在锚定段落上，
 * “某段之后”的图紧跟该段（同一位置的多张并排）。paras 与答案 / 解析的段落一一对应。
 * 答案 / 解析为空而有图时，图单独成段。
 */
function placeFigures(paras: DocParagraph[], figures: QuestionFigure[], blockId: string, list: FigureListName, keyPrefix: string): DocParagraph[] {
  if (figures.length === 0) return paras
  const last = Math.max(0, paras.length - 1)
  const after = new Map<number, { left: FigItem[]; center: FigItem[] }>()
  for (const [index, fig] of figures.entries()) {
    const anchor = Math.min(fig.anchorParagraph ?? last, last)
    const host = paras[anchor]
    if (fig.placement === 'right' && host !== undefined && !hasRightAligned(host)) addFloating(host, rightFloating(fig, blockId, index, 'vertical', list))
    else if (fig.placement === 'free' && host !== undefined) addFloating(host, freeFloating(fig, blockId, index, list))
    else {
      const entry = after.get(anchor) ?? { left: [], center: [] }
      if (fig.placement === 'center') entry.center.push({ fig, index })
      else entry.left.push({ fig, index })
      after.set(anchor, entry)
    }
  }
  const pushAfter = (out: DocParagraph[], i: number): void => {
    const figs = after.get(i)
    if (figs === undefined) return
    if (figs.left.length > 0) out.push(...imageParagraphs(`${keyPrefix}${i}`, figs.left, blockId, list))
    if (figs.center.length > 0) out.push(...imageParagraphs(`${keyPrefix}c${i}`, figs.center, blockId, list, 'center'))
  }
  const out: DocParagraph[] = []
  paras.forEach((p, i) => {
    out.push(p)
    pushAfter(out, i)
  })
  if (paras.length === 0) pushAfter(out, 0)
  return out
}

// ---------------- 综合题 ----------------

function buildComposite(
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
  const background = contentWithFigures(c.id, 'background', c.background, c.figures, 'compositeBackground', tableSpacing)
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
  if (c.layout.pageBreakBefore && first !== undefined) first.pageBreakBefore = true
  if (c.restartNumbering === true && first !== undefined && first.restartNumbering !== true) first.restartNumbering = true
  return paras
}

// ---------------- 选项分列 ----------------

/**
 * 决定选项每行几项。
 *
 * 自动模式下估算每个选项的宽度：能放进四分之一栏就排 4 列，
 * 能放进半栏就排 2 列，否则每行 1 项。列的位置由 OptionStops 决定（对应 Word 制表位）。
 */
/** 右侧有浮动图时，将选项制表位按比例缩进到 [indent, rightEdgeTwip] 之内 */
function fitOptionStops(stops: OptionStops, rightEdgeTwip: number): OptionStops {
  const indent = STYLE_SPECS.option.indentLeftTwip
  const full = contentWidthTwip(A4_PAGE)
  if (rightEdgeTwip >= full) return stops
  const scale = (rightEdgeTwip - indent) / (full - indent)
  const map = (x: number): number => Math.round(indent + (x - indent) * scale)
  return {
    two: [map(stops.two[0])],
    four: [map(stops.four[0]), map(stops.four[1]), map(stops.four[2])]
  }
}

export function resolveOptionColumns(
  options: ChoiceOption[],
  setting: OptionColumns,
  stops: OptionStops = DEFAULT_OPTION_STOPS,
  rightEdgeTwip = contentWidthTwip(A4_PAGE)
): 1 | 2 | 4 {
  if (setting !== 'auto') return setting
  const indent = STYLE_SPECS.option.indentLeftTwip
  const right = rightEdgeTwip
  /** 各列中最窄的一列，留一个字的间隙 */
  const narrowest = (edges: readonly number[]): number =>
    Math.min(...edges.slice(0, -1).map((e, i) => edges[i + 1]! - e)) - CHAR_TWIP
  const quarter = narrowest([indent, ...stops.four, right])
  const half = narrowest([indent, ...stops.two, right])
  const widest = Math.max(...options.map((o) => estimateWidthTwip(o.content) + LABEL_TWIP))
  if (options.length === 4 && widest <= quarter) return 4
  if (widest <= half) return 2
  return 1
}

/** 五号字一个汉字的宽度（twip） */
const CHAR_TWIP = 210
/** “A．”标签宽度 */
const LABEL_TWIP = CHAR_TWIP * 1.5

/** 粗略估算一段行内内容的排版宽度（twip） */
export function estimateWidthTwip(p: RichParagraph): number {
  let w = 0
  for (const inline of p.inlines) w += estimateInlineTwip(inline)
  return w
}

function estimateInlineTwip(i: Inline): number {
  switch (i.type) {
    case 'text':
      return textWidth(i.text)
    case 'math': {
      // 只是估算：取 LaTeX 去掉命令后的字符数，或 OMML 中 <m:t> 的文字
      const visible =
        i.latex !== undefined
          ? i.latex.replace(/\\[a-zA-Z]+|[{}^_]/g, '')
          : [...(i.omml ?? '').matchAll(/<m:t[^>]*>([^<]*)<\/m:t>/g)].map((m) => m[1]).join('')
      return textWidth(visible) * 1.1
    }
    case 'image':
      return emuToTwip(i.widthEmu)
    case 'blank':
      return i.widthChars * CHAR_TWIP
    case 'table':
      // 表格占满一行：含表格的选项只能每行一项
      return contentWidthTwip(A4_PAGE)
  }
}

function textWidth(text: string): number {
  let w = 0
  for (const ch of text) w += /[\u0000-\u00ff]/.test(ch) ? CHAR_TWIP / 2 : CHAR_TWIP
  return w
}

// ---------------- 工具函数 ----------------

interface RefBase {
  blockId: string
  path: Array<string | number>
}

/** 行内内容 → DocRun；提供 base 时为公式记下其在工程数据中的位置 */
function toRuns(p: RichParagraph, base?: RefBase, maxTableWidthTwip = contentWidthTwip(A4_PAGE), tableSpacing = 1): DocRun[] {
  return p.inlines.map((i, index): DocRun => {
    switch (i.type) {
      case 'text':
        return {
          kind: 'text',
          text: i.text,
          ...(i.marks !== undefined ? { marks: i.marks } : {}),
          ...(base !== undefined ? { src: { blockId: base.blockId, path: base.path, inline: index } } : {})
        }
      case 'math': {
        const { type: _type, ...rest } = i
        const ref = base === undefined ? undefined : { blockId: base.blockId, path: [...base.path, 'inlines', index] }
        return { kind: 'math', ...rest, ...(ref !== undefined ? { ref } : {}) }
      }
      case 'image':
        return { kind: 'image', assetId: i.assetId, widthEmu: i.widthEmu, heightEmu: i.heightEmu }
      case 'blank':
        return { kind: 'blank', widthChars: i.widthChars }
      case 'table': {
        // 表格的位置：预览中拖动列边框后写回列宽
        const ref = base === undefined ? undefined : { blockId: base.blockId, path: [...base.path, 'inlines', index] }
        return { kind: 'table', table: toDocTable(i, ref, maxTableWidthTwip, tableSpacing), ...(ref !== undefined ? { ref } : {}) }
      }
    }
  })
}

/** 表格 → DocTable：列宽不超过栏宽，单元格内容转为 DocRun */
function toDocTable(t: TableInline, base?: RefBase, maxTableWidthTwip = contentWidthTwip(A4_PAGE), defaultTableSpacing = 1): DocTable {
  const factor = t.lineSpacing ?? defaultTableSpacing
  const lineAuto = factor !== 1 ? Math.round(240 * factor) : undefined
  return {
    colWidthsTwip: columnWidths(t, maxTableWidthTwip),
    rows: t.rows.map((r, ri) => ({
      cells: r.cells.map((c, ci) => ({
        // 单元格中的文字也记下来源（可在预览中选中改格式、点击编辑公式）
        paragraphs: (c.content.length > 0 ? c.content : [{ inlines: [] }]).map((p, k) => ({
          runs: toRuns(
            p,
            base === undefined || c.content.length === 0 ? undefined : { blockId: base.blockId, path: [...base.path, 'rows', ri, 'cells', ci, 'content', k] },
            undefined,
            defaultTableSpacing
          ),
          ...(p.format?.align !== undefined ? { align: p.format.align } : {}),
          ...(p.format?.font !== undefined ? { font: p.format.font } : {})
        })),
        ...(c.colSpan !== undefined && c.colSpan > 1 ? { colSpan: c.colSpan } : {}),
        ...(c.rowSpan !== undefined && c.rowSpan > 1 ? { rowSpan: c.rowSpan } : {}),
        ...(c.shading !== undefined ? { shading: c.shading } : {}),
        ...(c.studentLines !== undefined && c.studentLines > 0 ? { studentLines: c.studentLines } : {})
      }))
    })),
    ...(t.borderColor !== undefined ? { borderColor: t.borderColor.toUpperCase() } : {}),
    ...(t.valign !== undefined ? { valign: t.valign } : {}),
    ...(t.headerRow === true ? { headerRow: true } : {}),
    ...(lineAuto !== undefined ? { lineAuto } : {})
  }
}

/** 标题类段落（大标题、栏目标题、题型分组）一律与下段同页，避免标题孤零零留在页底 */
/** 五号字一个汉字的宽度（twip），用于把“首行缩进 N 字符”换算为长度 */
const INDENT_CHAR_TWIP = 210

/** 段落格式 → DocIR 字段 */
function formatProps(p: RichParagraph): Pick<DocParagraph, 'firstLineIndentTwip' | 'align' | 'pageBreakBefore' | 'font'> {
  const f = p.format
  if (f === undefined) return {}
  return {
    ...fontProp(p),
    ...(f.pageBreakBefore === true ? { pageBreakBefore: true } : {}),
    ...(f.firstLineChars !== undefined && f.firstLineChars > 0 ? { firstLineIndentTwip: Math.round(f.firstLineChars * INDENT_CHAR_TWIP) } : {}),
    ...(f.align !== undefined ? { align: f.align } : {})
  }
}

/** 整段字体（不设则随样式） */
function fontProp(p: RichParagraph): Pick<DocParagraph, 'font'> {
  const font = p.format?.font
  return font !== undefined ? { font } : {}
}

/** 段后空行：一个固定高度的空段落，与前一段同页 */
function spacerAfter(p: RichParagraph | undefined, key: string, blockId: string): DocParagraph | null {
  const lines = p?.format?.spaceAfterLines ?? 0
  if (lines <= 0) return null
  return { key, sourceBlockId: blockId, style: 'body', runs: [], spacerTwip: Math.round(lines * BODY_LINE_HEIGHT_TWIP) }
}

interface FigItem {
  fig: QuestionFigure
  index: number
}

/** 栏宽（EMU）：自由位置的图片据此判断靠哪一侧 */
const COLUMN_EMU = contentWidthTwip(A4_PAGE) * 635

/** 靠右的图（题干右侧、选项/小问右侧）：贴栏右边，可上下移动 */
function rightFloating(
  fig: QuestionFigure,
  blockId: string,
  figureIndex: number,
  movable: FloatingImage['movable'],
  list?: FigureListName,
  subQuestionId?: string
): FloatingImage {
  return {
    assetId: fig.assetId,
    widthEmu: fig.widthEmu,
    heightEmu: fig.heightEmu,
    side: 'right',
    edgeEmu: 0,
    offsetYEmu: Math.max(0, fig.offsetYEmu ?? 0),
    movable,
    ref: { blockId, figureIndex, ...(list !== undefined ? { list } : {}), ...(subQuestionId !== undefined ? { subQuestionId } : {}) }
  }
}

/**
 * 自由位置的图：文字绕开图片。图片中心在栏的右半边时靠右（文字在左），否则靠左（文字在右），
 * 与 Word“四周型环绕、文字只在较宽一侧”的效果一致。
 */
function freeFloating(
  fig: QuestionFigure,
  blockId: string,
  figureIndex: number,
  list?: FigureListName,
  subQuestionId?: string
): FloatingImage {
  const x = Math.max(0, Math.min(fig.offsetXEmu ?? 0, COLUMN_EMU - fig.widthEmu))
  const right = x + fig.widthEmu / 2 > COLUMN_EMU / 2
  return {
    assetId: fig.assetId,
    widthEmu: fig.widthEmu,
    heightEmu: fig.heightEmu,
    side: right ? 'right' : 'left',
    edgeEmu: Math.round(right ? Math.max(0, COLUMN_EMU - x - fig.widthEmu) : x),
    offsetYEmu: Math.max(0, fig.offsetYEmu ?? 0),
    movable: 'free',
    ref: { blockId, figureIndex, ...(list !== undefined ? { list } : {}), ...(subQuestionId !== undefined ? { subQuestionId } : {}) }
  }
}

/** 表格宽度（EMU），右侧环绕时据此缩小选项间距 */
function tableWidthEmu(t: TableInline, maxTwip: number): number {
  return columnWidths(t, maxTwip).reduce((a, b) => a + b, 0) * 635
}

function addFloating(p: DocParagraph, f: FloatingImage): void {
  ;(p.floatingImages ??= []).push(f)
}

/** 每段只放一张“贴右边”的图，多出的退回下方 */
function hasRightAligned(p: DocParagraph): boolean {
  return (p.floatingImages ?? []).some((f) => f.movable === 'vertical') || (p.floatingTables ?? []).length > 0
}

/** 非环绕图片段的默认段前/段后间距（twip，与题目段后、选项段前段后一致 = 6pt） */
const FIGURE_SPACE_TWIP = 120
/** 同段并排图片之间的空白宽度（\u3000 约一个五号汉字宽） */
const FIGURE_GAP_EMU = CHAR_TWIP * 635

/**
 * 同一位置的一张或多张非环绕图：能并排放在一行（总宽不超过栏宽）的图放在同一段；
 * 放不下时自动拆成多段，并赋予统一的段前/段后间距，使图与文字、上下图之间不会紧贴。
 */
function imageParagraphs(
  key: string,
  items: FigItem[],
  blockId: string,
  list?: FigureListName,
  align?: 'center',
  subQuestionId?: string
): Array<Omit<DocParagraph, 'sourceBlockId'> & { sourceBlockId: string }> {
  const rows: FigItem[][] = []
  let row: FigItem[] = []
  let width = 0
  for (const item of items) {
    const w = item.fig.widthEmu
    const nextWidth = row.length === 0 ? w : width + FIGURE_GAP_EMU + w
    if (row.length > 0 && nextWidth > COLUMN_EMU) {
      rows.push(row)
      row = [item]
      width = w
    } else {
      row.push(item)
      width = nextWidth
    }
  }
  if (row.length > 0) rows.push(row)

  return rows.map((r, rowIndex) => {
    const runs: DocRun[] = []
    r.forEach(({ fig, index }, j) => {
      if (j > 0) runs.push({ kind: 'text', text: '\u3000' })
      runs.push({
        kind: 'image',
        assetId: fig.assetId,
        widthEmu: fig.widthEmu,
        heightEmu: fig.heightEmu,
        ref: {
          blockId,
          figureIndex: index,
          ...(list !== undefined ? { list } : {}),
          ...(subQuestionId !== undefined ? { subQuestionId } : {})
        }
      })
    })
    return {
      key: rowIndex === 0 ? key : `${key}-r${rowIndex}`,
      sourceBlockId: subQuestionId ?? blockId,
      style: 'body',
      ...(align !== undefined ? { align } : {}),
      // 首行上下各 120 twip；后续换行图片段紧接其后，只留段后 120 twip，保证图与图间距也是 120 twip
      spaceBeforeTwip: rowIndex === 0 ? FIGURE_SPACE_TWIP : 0,
      spaceAfterTwip: FIGURE_SPACE_TWIP,
      runs
    }
  })
}

function textPara(blockId: string, style: StyleKey, text: string): DocParagraph {
  return { key: blockId, sourceBlockId: blockId, style, runs: [{ kind: 'text', text }], keepNext: true, editTarget: { field: 'text', paragraph: 0 } }
}

function fixedLabelPara(
  key: string,
  style: StyleKey,
  text: string
): Omit<DocParagraph, 'sourceBlockId'> {
  const label = STYLE_SPECS[style].fixedLabel
  return { key, style, ...(label !== undefined ? { label } : {}), runs: [{ kind: 'text', text }] }
}

function chunk<T>(items: T[], size: number): T[][] {
  const rows: T[][] = []
  for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size))
  return rows
}
