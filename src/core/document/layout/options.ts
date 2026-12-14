import type { OptionStops, ChoiceOption, Inline, OptionColumns, RichParagraph } from '../../model/types'
import type { DocParagraph, DocRun } from '../ir'
import { FLOAT_GAP_EMU, STYLE_SPECS } from '../styles'
import { DEFAULT_OPTION_STOPS } from '../../model/factory'
import { A4_PAGE, contentWidthTwip, emuToTwip } from '../units'
import { CHAR_TWIP } from './paragraphs'
import { toRuns } from './runs'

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

/**
 * 决定选项每行几项。
 *
 * 自动模式下估算每个选项的宽度：能放进四分之一栏就排 4 列，
 * 能放进半栏就排 2 列，否则每行 1 项。列的位置由 OptionStops 决定（对应 Word 制表位）。
 */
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

// 选项与小问共用的分列段落生成器：选项右侧有图时自适应缩小制表位间距
export function buildOptionParagraphs(blockId: string, tableSpacing: number, opts: {
  options: ChoiceOption[]
  setting: OptionColumns
  rawStops: OptionStops
  hasRightFloat: boolean
  rightWidthEmu: number
  pathBase: Array<string | number>
  keyPrefix: string
  sourceBlockId: string
  subQuestionId?: string
}): DocParagraph[] {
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
      key: `${blockId}:${opts.keyPrefix}${rowIndex}`,
      sourceBlockId: opts.sourceBlockId,
      style: 'option',
      editTarget: { field: 'option', paragraph: opts.options.indexOf(row[0]!) },
      runs,
      ...(columns > 1 ? { tabStopsTwip: columns === 2 ? stops.two : stops.four } : {})
    })
  })
  return outParas
}

function chunk<T>(items: T[], size: number): T[][] {
  const rows: T[][] = []
  for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size))
  return rows
}
