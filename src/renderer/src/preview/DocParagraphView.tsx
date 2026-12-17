/**
 * 单个段落的预览渲染。只依据 DocIR 与 STYLE_SPECS，不包含任何排版规则。
 */
import { useContext, memo, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactNode, useMemo, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { DocParagraph, DocRun, DocTable, InlineRef, OptionImageRef } from '@core/document/ir'
import { layoutTable } from '@core/model/table'
import { cellContentWidthTwip } from '@core/document/layout/runs'
import { TableImage } from './TableImage'
import { pixelsToTwip, TableResizeContext, trackTableDrag } from './table-resize'
import { lineHeightFor, previewCss, RULE_LINE_COLOR, RULE_LINE_TWIP, STYLE_SPECS } from '@core/document/styles'
import { StylesContext } from './styles-context'
import { A4_PAGE, contentWidthTwip, emuToPt, halfPtToPt, twipToPt } from '@core/document/units'
import { MathView } from './MathView'
import { FigureImage, previewZoom, type FigureChangeHandler } from './FigureImage'

interface Props {
  paragraph: DocParagraph
  assetUrls: ReadonlyMap<string, string>
  selected: boolean
  /** 处于待剪切状态，虚化提示 */
  cut?: boolean
  onSelect?: (blockId: string, focus?: ParagraphFocus) => void
  /** 点击公式时调用；不提供则公式不可点击（如测量区） */
  onEditMath?: (run: MathRun) => void
  /** 在预览中缩放、拖动图片后调用 */
  onFigureChange?: FigureChangeHandler
  /** 选项图片的缩放（单张或全部一起），见 OptionImageHandlers */
  optionImages?: OptionImageHandlers
  /** 右键：弹出快捷版式窗口（不提供时用系统菜单） */
  onBlockMenu?: (blockId: string, x: number, y: number, paragraphIndex?: number) => void
  /**
   * 段落上移的距离（像素）：分页按 WPS 合并段距、页顶省去段前时，省去的间距（PageSlice.pullUp）。
   * 直接加在段落上，不另套一层容器：否则每段都成了容器中的最后一段，
   * 会触发“页末清除浮动”的样式，右侧图旁的下一段（如选项）被挤到图片下方
   */
  pullUpPx?: number
  /** 独立表格跨页拆分时仅渲染 [start, end) 行 */
  tableRowRange?: { start: number; end: number }
  /** 目录条目实时计算出的页码（未传时退回 tocEntry.pageNumber） */
  tocPageNumber?: number
}

/** 选择题选项图片在预览中的缩放 */
export interface OptionImageHandlers {
  /** 松开后：把这张图缩放到 widthEmu；group 为 true 时全部选项图片按同一比例缩放 */
  onResize: (ref: OptionImageRef, widthEmu: number, group: boolean) => void
  /** 拖动中：全部一起缩放时的比例（结束时为 null），用于其他选项图片同步显示 */
  onDraft: (ref: OptionImageRef, scale: number | null, group: boolean) => void
  /** 默认是否全部一起缩放 */
  groupByDefault: boolean
  /** 本段所属题目的选项图片正在被“全部一起缩放”时的比例 */
  groupScale?: number
}

interface FigureOptions {
  active: boolean
  onChange: FigureChangeHandler | undefined
  optionImages: OptionImageHandlers | undefined
}

export type MathRun = Extract<DocRun, { kind: 'math' }>

/** 点击段落时要定位到的输入框、段落与点击处前后的文字 */
export interface ParagraphFocus {
  field: string
  paragraph: number
  before: string
  after: string
}

/** 点击处前后各取几个字 */
const SNIPPET = 6

function focusFromClick(p: DocParagraph, e: MouseEvent): ParagraphFocus | undefined {
  const target = p.editTarget
  if (target === undefined) return undefined
  let field = target.field
  let paragraph = target.paragraph
  // 选项行：按点击的那一列确定是第几个选项
  if (field === 'option') {
    const cell = (e.target as Element).closest('[data-cell]') as HTMLElement | null
    field = `option:${paragraph + Number(cell?.dataset.cell ?? 0)}`
    paragraph = 0
  }
  let before = ''
  let after = ''
  const range = document.caretRangeFromPoint?.(e.clientX, e.clientY)
  const node = range?.startContainer
  if (node !== undefined && node !== null && node.nodeType === Node.TEXT_NODE && !(node.parentElement?.closest('math') ?? null)) {
    const text = node.textContent ?? ''
    const offset = range!.startOffset
    before = text.slice(Math.max(0, offset - SNIPPET), offset)
    after = text.slice(offset, offset + SNIPPET)
  }
  return { field, paragraph, before, after }
}

export const DocParagraphView = memo(function DocParagraphView({
  paragraph: p,
  assetUrls,
  selected,
  cut = false,
  onSelect,
  onBlockMenu,
  onEditMath,
  onFigureChange,
  optionImages,
  pullUpPx = 0,
  tableRowRange,
  tocPageNumber
}: Props) {
  const spec = useContext(StylesContext)[p.style]
  const css = previewCss(spec)
  const effectiveSpec =
    p.fontSizeHalfPt !== undefined && p.fontSizeHalfPt !== spec.sizeHalfPt
      ? { ...spec, sizeHalfPt: p.fontSizeHalfPt }
      : spec
  const standaloneTable = p.runs.length === 1 && p.runs[0]!.kind === 'table' ? p.runs[0]!.table : null
  const isSplitMidOrTail = tableRowRange !== undefined && tableRowRange.start > 0
  const isSplitHeadOrMid = tableRowRange !== undefined && standaloneTable !== null && tableRowRange.end < standaloneTable.rows.length
  // 段前、段后用 padding（不让 CSS 自行合并外边距）：测量时得到完整的段距，
  // 相邻段距如何合并、页顶是否省去段前，由分页（paginate 的 WPS 规则）决定，并在页面上把段落上移相应距离
  const style: CSSProperties = {
    fontSize: p.fontSizeHalfPt !== undefined ? `${halfPtToPt(p.fontSizeHalfPt)}pt` : css.fontSize,
    fontWeight: p.bold === true ? 700 : css.fontWeight,
    color: css.color,
    textAlign: p.align ?? css.textAlign,
    // 版式设置中的行距（与 previewCss 的换算相同：单倍约为字号的 1.3 倍，对齐网格的样式按网格行距）
    lineHeight:
      p.lineAuto !== undefined
        ? lineHeightFor(effectiveSpec, p.lineAuto)
        : p.fontSizeHalfPt !== undefined
          ? lineHeightFor(effectiveSpec)
          : css.lineHeight,
    paddingTop: isSplitMidOrTail ? '0pt' : p.spaceBeforeTwip !== undefined ? `${twipToPt(p.spaceBeforeTwip)}pt` : css.marginTop,
    paddingBottom: isSplitHeadOrMid ? '0pt' : p.spaceAfterTwip !== undefined ? `${twipToPt(p.spaceAfterTwip)}pt` : css.marginBottom,
    paddingLeft: p.indentLeftTwip !== undefined ? `${twipToPt(p.indentLeftTwip)}pt` : css.paddingLeft,
    textIndent: p.firstLineIndentTwip !== undefined ? `${twipToPt(p.firstLineIndentTwip)}pt` : p.indentLeftTwip !== undefined ? '0pt' : css.textIndent,
    ...(p.noWrap === true ? { whiteSpace: 'nowrap' } : {}),
    ...(pullUpPx > 0 ? { marginTop: `${-pullUpPx}px` } : {})
  }

  const openMenu = onBlockMenu === undefined ? undefined : (e: ReactMouseEvent) => {
    e.preventDefault()
    onBlockMenu(p.sourceBlockId, e.clientX, e.clientY, p.editTarget?.field === 'content' ? p.editTarget.paragraph : undefined)
  }

  if (p.spacerTwip !== undefined) {
    return (
      <div
        className={`para para--spacer${selected ? ' is-selected' : ''}`}
        style={{ height: `${twipToPt(p.spacerTwip)}pt`, ...(pullUpPx > 0 ? { marginTop: `${-pullUpPx}px` } : {}) }}
        data-block-id={p.sourceBlockId}
        title={p.editTarget?.field === 'content' ? '段后空行' : '作答留白'}
        onContextMenu={p.editTarget?.field === 'content' ? openMenu : undefined}
        onClick={onSelect === undefined ? undefined : () => onSelect(p.sourceBlockId)}
      />
    )
  }

  const hasHanging = spec.hangingTwip > 0 && p.indentLeftTwip === undefined
  const label =
    p.label === undefined ? null : (
      <span
        className={hasHanging ? 'para-label para-label--hanging' : 'para-label'}
        style={hasHanging ? { minWidth: `${twipToPt(spec.hangingTwip)}pt` } : undefined}
      >
        {p.label}
      </span>
    )

  // 浮动图（右侧图、自由位置）：文字绕开图片
  const figures: FigureOptions = { active: selected, onChange: onFigureChange, optionImages }
  const floating = (p.floatingImages ?? []).map((f, i) => (
    <FigureImage
      key={`float-${f.ref?.figureIndex ?? i}`}
      className="para-float"
      src={assetUrls.get(f.assetId)}
      widthEmu={f.widthEmu}
      heightEmu={f.heightEmu}
      figureRef={f.ref}
      active={selected}
      onChange={onFigureChange}
      float={f}
    />
  ))

  // 右侧环绕的表格（题干表格设为“题干右侧”“选项右侧”）
  const floatingTables = (p.floatingTables ?? []).map((ft) => (
    <span key={`ftable-${ft.tableIndex}`} className="para-float para-float--table" data-table-index={ft.tableIndex}>
      <TableView table={ft.table} tableRef={ft.ref} assetUrls={assetUrls} onEditMath={onEditMath} />
    </span>
  ))

  const className = [
    'para',
    `para--${p.style}`,
    // 字体：段落自身的字体，否则样式的字体（与导出、模板一致）
    `font-${p.font ?? spec.fontRole}`,
    p.shaded === true ? 'para--shaded' : '',
    p.clearFloats === true ? 'para--clear-floats' : '',
    p.tocEntry !== undefined ? 'para--toc-entry' : '',
    // 题干表格“题干下方”：靠左（与导出一致，缩进与题干对齐）；“居中”时居中
    p.editTarget?.field === 'tables' && p.align !== 'center' ? 'para--table-left' : '',
    selected ? 'is-selected' : '',
    cut ? 'is-cut' : ''
  ]
    .filter(Boolean)
    .join(' ')

  const leadingIcon =
    p.leadingIcon === undefined ? null : (
      <img
        className="para-leading-icon"
        src={assetUrls.get(p.leadingIcon.assetId)}
        alt=""
        style={{ width: `${emuToPt(p.leadingIcon.widthEmu)}pt`, height: `${emuToPt(p.leadingIcon.heightEmu)}pt` }}
      />
    )
  const content =
    p.tocEntry !== undefined ? (
      <span className="toc-entry">
        <span className="toc-entry-title">{renderRuns(p.runs, assetUrls, onEditMath, { figures, tableRowRange })}</span>
        <span className={`toc-entry-leader toc-entry-leader--${p.tocEntry.leader}`} aria-hidden="true" />
        <span className="toc-entry-page">{tocPageNumber ?? p.tocEntry.pageNumber ?? ''}</span>
      </span>
    ) : p.tabStopsTwip === undefined ? (
      renderRuns(p.runs, assetUrls, onEditMath, { figures, tableRowRange })
    ) : (
      <TabbedRuns
        runs={p.runs}
        stops={p.tabStopsTwip}
        indentTwip={spec.indentLeftTwip}
        assetUrls={assetUrls}
        onEditMath={onEditMath}
        figures={figures}
        {...(p.noWrap === true ? { noWrap: true } : {})}
      />
    )

  return (
    <div
      className={className}
      style={style}
      data-block-id={p.sourceBlockId}
      data-anchor-index={p.anchorIndex}
      data-anchor-group={p.anchorGroup}
      onContextMenu={openMenu}
      onClick={
        onSelect === undefined
          ? undefined
          : (e) => {
              // 选中了文字（要用浮动工具条改格式）：只选中内容，不跳到属性面板的输入框，以免选区被取消
              const sel = window.getSelection()
              if (sel !== null && !sel.isCollapsed) onSelect(p.sourceBlockId)
              else onSelect(p.sourceBlockId, focusFromClick(p, e.nativeEvent))
            }
      }
    >
      {floating}
      {floatingTables}
      {label}
      {leadingIcon}
      {css.textDecoration !== undefined ? <span style={{ textDecoration: css.textDecoration }}>{content}</span> : content}
    </div>
  )
})

/** 按制表位分列显示（用于选项），每一列宽度等于相邻制表位的间距 */
function TabbedRuns(props: {
  runs: DocRun[]
  stops: readonly number[]
  indentTwip: number
  assetUrls: ReadonlyMap<string, string>
  onEditMath: ((run: MathRun) => void) | undefined
  figures: FigureOptions
  noWrap?: boolean
}): ReactNode {
  const segments: DocRun[][] = [[]]
  for (const run of props.runs) {
    if (run.kind === 'tab') segments.push([])
    else segments[segments.length - 1]!.push(run)
  }
  const edges = [props.indentTwip, ...props.stops]
  // 前几列是定宽的行内块（对应制表位）；最后一列是普通行内文字。
  // 选项旁有右侧图时，若整行略宽于图旁的空间，最后一列的文字在图旁折行（与 Word 相同），
  // 而不是整行被挤到图片下方（整行作为一个不可拆分的块时会这样）
  const rowNoWrap = props.noWrap === true ? { whiteSpace: 'nowrap' as const } : undefined
  return (
    <span className="tab-row" style={rowNoWrap}>
      {segments.map((seg, i) => {
        const width = i + 1 < edges.length ? edges[i + 1]! - edges[i]! : undefined
        return width === undefined ? (
          <span key={i} data-cell={i} className="tab-tail" style={rowNoWrap}>
            {renderRuns(seg, props.assetUrls, props.onEditMath, { figures: props.figures })}
          </span>
        ) : (
          <span key={i} data-cell={i} className="tab-cell" style={{ width: `${twipToPt(width)}pt`, ...rowNoWrap }}>
            {renderRuns(seg, props.assetUrls, props.onEditMath, { figures: props.figures })}
          </span>
        )
      })}
    </span>
  )
}

/** 只校正全角字的加粗宽度。数字、英文、空格保留原字距，选区仍以外层文字为单位。 */
function boldCellText(text: string): ReactNode {
  return text.split(/([\p{Script=Han}\u3000-\u303f\uff01-\uff60]+)/u).map((part, i) =>
    i % 2 === 1 ? <span key={i} className="doc-table-bold-cjk">{part}</span> : part
  )
}

function renderRuns(
  runs: DocRun[],
  assetUrls: ReadonlyMap<string, string>,
  onEditMath?: (run: MathRun) => void,
  { figures, tableRowRange, cellWidthEmu }: {
    figures?: FigureOptions
    tableRowRange?: { start: number; end: number }
    cellWidthEmu?: number
  } = {}
): ReactNode[] {
  return runs.map((run, i) => {
    switch (run.kind) {
      case 'text': {
        const m = run.marks
        // 带来源的文字加上标记，预览中选中后可换算回工程数据（见 Preview 的选区工具条）
        const src = run.src !== undefined ? srcAttrs(run.src.blockId, run.src.path, run.src.inline) : {}
        if (m === undefined) return run.src === undefined ? run.text : <span key={i} {...src}>{run.text}</span>
        const style: CSSProperties = {
          fontWeight: m.bold === true ? 700 : undefined,
          fontStyle: m.italic === true ? 'italic' : undefined,
          textDecoration: m.underline === true ? 'underline' : undefined,
          color: m.color !== undefined ? `#${m.color}` : undefined
        }
        const Tag = m.script === 'sup' ? 'sup' : m.script === 'sub' ? 'sub' : 'span'
        return (
          <Tag key={i} style={style} {...(m.font !== undefined ? { className: `font-${m.font}` } : {})} {...src}>
            {cellWidthEmu !== undefined && m.bold ? boldCellText(run.text) : run.text}
          </Tag>
        )
      }
      case 'math': {
        const view = (
          <MathView
            key={i}
            latex={run.latex}
            omml={run.omml}
            display={run.display}
            {...(onEditMath !== undefined && run.ref !== undefined ? { onEdit: () => onEditMath(run) } : {})}
          />
        )
        // 公式整体加粗、加下划线、设颜色；带来源的公式加上标记（预览中可与文字一起选中改格式）
        const msrc = run.ref !== undefined && run.ref.path.length >= 2 ? srcAttrs(run.ref.blockId, run.ref.path.slice(0, -2), Number(run.ref.path[run.ref.path.length - 1]), true) : {}
        if (run.bold !== true && run.underline !== true && run.color === undefined) return run.ref === undefined ? view : <span key={i} {...msrc}>{view}</span>
        const cls = [run.bold === true ? 'math-bold' : '', run.underline === true ? 'math-underline' : ''].filter(Boolean).join(' ')
        return (
          <span key={i} className={cls} {...(run.color !== undefined ? { style: { color: `#${run.color}` } } : {})} {...msrc}>
            {view}
          </span>
        )
      }
      case 'image': {
        // 选项中的图片：可单张缩放，或全部一起缩放
        const opt = figures?.optionImages
        if (run.optionRef !== undefined && opt !== undefined) {
          const ref = run.optionRef
          return (
            <FigureImage
              key={i}
              className="run-image"
              src={assetUrls.get(run.assetId)}
              widthEmu={run.widthEmu}
              heightEmu={run.heightEmu}
              figureRef={undefined}
              active={figures!.active}
              onChange={undefined}
              optionRef={ref}
              onResizeEnd={(size, group) => opt.onResize(ref, size.widthEmu, group)}
              onResizeDraft={(scale, group) => opt.onDraft(ref, scale, group)}
              groupByDefault={opt.groupByDefault}
              {...(opt.groupScale !== undefined ? { groupScale: opt.groupScale } : {})}
            />
          )
        }
        // 属于题图、插图的图片可在预览中缩放；正文中的行内图片保持普通显示
        if (run.ref !== undefined && figures !== undefined) {
          return (
            <FigureImage
              key={i}
              className="run-image"
              src={assetUrls.get(run.assetId)}
              widthEmu={run.widthEmu}
              heightEmu={run.heightEmu}
              figureRef={run.ref}
              active={figures.active}
              onChange={figures.onChange}
            />
          )
        }
        if (cellWidthEmu !== undefined) {
          return <TableImage key={i} run={run} src={assetUrls.get(run.assetId)} maxWidthEmu={cellWidthEmu} />
        }
        return (
          <img
            key={i}
            className="run-image"
            src={assetUrls.get(run.assetId)}
            alt=""
            style={{ width: `${emuToPt(run.widthEmu)}pt`, height: `${emuToPt(run.heightEmu)}pt` }}
          />
        )
      }
      case 'blank':
        return <span key={i} className="run-blank" style={{ width: `${run.widthChars}em` }} />
      case 'tab':
        return <span key={i} className="run-tab" />
      case 'table':
        return (
          <TableView
            key={i}
            table={run.table}
            tableRef={run.ref}
            assetUrls={assetUrls}
            onEditMath={onEditMath}
            {...(tableRowRange !== undefined ? { rowRange: tableRowRange } : {})}
          />
        )
    }
  })
}

/** 文字、公式在工程数据中的来源，写在预览元素上（data-src-*） */
function srcAttrs(blockId: string, path: ReadonlyArray<string | number>, inline: number, math = false): Record<string, string> {
  return {
    'data-src-block': blockId,
    'data-src-path': JSON.stringify(path),
    'data-src-inline': String(inline),
    ...(math ? { 'data-src-math': '1' } : {})
  }
}

/** 表格：与导出一致——细实线边框、固定列宽、居中；单元格内容垂直居中，不首行缩进 */
function TableView({
  table,
  tableRef,
  assetUrls,
  onEditMath,
  rowRange
}: {
  table: DocTable
  tableRef: InlineRef | undefined
  assetUrls: ReadonlyMap<string, string>
  onEditMath: ((run: MathRun) => void) | undefined
  rowRange?: { start: number; end: number }
}) {
  const onResize = useContext(TableResizeContext)
  // 拖动时预览尺寸，松开后才写回工程数据。
  const [draft, setDraft] = useState<{ col: number; widths: number[] } | null>(null)
  const [rowDraft, setRowDraft] = useState<{ row: number; height: number | undefined } | null>(null)
  const widths = draft?.widths ?? table.colWidthsTwip
  const total = widths.reduce((a, b) => a + b, 0)
  const resizable = onResize !== null && tableRef !== undefined
  // 跨行、跨列时，单元格在这一行中的序号不一定是它的网格列号。
  const placed = useMemo(() => layoutTable(table.rows).placed, [table.rows])
  const cellLineHeight = lineHeightFor(STYLE_SPECS.body, table.lineAuto ?? STYLE_SPECS.body.lineAuto)

  /** 拖动第 i 条竖线（第 i 列的右边）：中间的线左右两列此消彼长，最右边的线改变表格总宽（不超过版心） */
  const startDrag = (e: ReactPointerEvent<HTMLSpanElement>, i: number): void => {
    if (!resizable) return
    const start = table.colWidthsTwip.slice()
    const sum = start.reduce((a, b) => a + b, 0)
    let current = start
    trackTableDrag(e, 'col', (d) => {
      const next = start.slice()
      if (i < start.length - 1) {
        const dd = Math.max(MIN_COL_TWIP - start[i]!, Math.min(start[i + 1]! - MIN_COL_TWIP, d))
        next[i] = start[i]! + dd
        next[i + 1] = start[i + 1]! - dd
      } else {
        next[i] = Math.max(MIN_COL_TWIP, Math.min(CONTENT_TWIP - (sum - start[i]!), start[i]! + d))
      }
      current = next.map((w) => Math.round(w))
      setDraft({ col: i, widths: current })
    }, (commit) => {
      setDraft(null)
      if (commit && current.some((w, k) => w !== start[k])) onResize({ type: 'set-table-widths', ref: tableRef, widths: current })
    })
  }

  // 拖动单元格底边时改变它上方的行。跨行单元格的底边属于其覆盖的最后一行。
  const startRowDrag = (e: ReactPointerEvent<HTMLSpanElement>, row: number): void => {
    if (!resizable) return
    const tr = e.currentTarget.closest('table')?.rows[row - (rowRange?.start ?? 0)]
    if (!tr) return
    const zoom = previewZoom(tr)
    const start = pixelsToTwip(tr.getBoundingClientRect().height, zoom)
    // 去掉已有的高度测量内容下限。拖回这个高度时恢复自动适应。
    const saved = tr.style.height
    tr.style.height = ''
    const natural = pixelsToTwip(tr.getBoundingClientRect().height, zoom)
    tr.style.height = saved
    const original = table.rows[row]?.minHeightTwip
    let height = original
    trackTableDrag(e, 'row', (_, delta) => {
      const next = start + delta
      height = delta === 0 ? original : next <= natural ? undefined : next
      setRowDraft({ row, height })
    }, (commit) => {
      setRowDraft(null)
      if (commit && height !== original) onResize({ type: 'set-table-row-height', ref: tableRef, row, heightTwip: height })
    })
  }

  return (
    <span className="doc-table-wrap">
      <span className="doc-table-box" style={{ width: `${twipToPt(total)}pt` }}>
      <table
        className={table.borderColor !== undefined ? 'doc-table doc-table--roomy' : 'doc-table'}
        style={{
          width: `${twipToPt(total)}pt`,
          ...(table.borderColor !== undefined ? ({ '--table-border': `#${table.borderColor}` } as CSSProperties) : {})
        }}
      >
        <colgroup>
          {widths.map((w, i) => (
            <col key={i} style={{ width: `${twipToPt(w)}pt` }} />
          ))}
        </colgroup>
        <tbody>
          {(rowRange !== undefined ? table.rows.slice(rowRange.start, rowRange.end) : table.rows).map((row, idx) => {
            const r = (rowRange?.start ?? 0) + idx
            const height = rowDraft?.row === r ? rowDraft.height : row.minHeightTwip
            return (
              <tr key={r} style={height !== undefined ? { height: `${twipToPt(height)}pt` } : undefined}>
                {row.cells.map((c, j) => {
                  const cell = placed[r]![j]!
                  const cellWidthEmu = cellContentWidthTwip(widths, cell, table.borderColor !== undefined) * 635
                  const rightCol = resizable ? cell.col + cell.colSpan - 1 : undefined
                  const bottomRow = Math.min(r + (c.rowSpan ?? 1), table.rows.length) - 1
                  return (
                    <td
                      key={j}
                      {...(c.colSpan !== undefined ? { colSpan: c.colSpan } : {})}
                      {...(c.rowSpan !== undefined ? { rowSpan: c.rowSpan } : {})}
                      style={{
                        ...(c.shading !== undefined ? { background: `#${c.shading}` } : {}),
                        ...(table.valign !== undefined ? { verticalAlign: table.valign } : {})
                      }}
                    >
                      {rightCol !== undefined && (
                        <span
                          className={draft?.col === rightCol ? 'col-resize is-active' : 'col-resize'}
                          title="拖动调整列宽"
                          aria-hidden="true"
                          onPointerDown={(e) => startDrag(e, rightCol)}
                          onClick={(e) => e.stopPropagation()}
                        />
                      )}
                      {resizable && (
                        <span
                          className={rowDraft?.row === bottomRow ? 'row-resize is-active' : 'row-resize'}
                          title="上下拖动调整行高，双击恢复自动行高"
                          aria-hidden="true"
                          onPointerDown={(e) => startRowDrag(e, bottomRow)}
                          onClick={(e) => e.stopPropagation()}
                          onDoubleClick={(e) => {
                            e.stopPropagation()
                            onResize({ type: 'set-table-row-height', ref: tableRef, row: bottomRow, heightTwip: undefined })
                          }}
                        />
                      )}
                      {c.paragraphs.map((cp, k) =>
                        cp.ruleLine === true ? (
                          <div key={k} className="doc-table-rule" style={{ height: `${twipToPt(RULE_LINE_TWIP)}pt`, borderBottomColor: `#${RULE_LINE_COLOR}` }} />
                        ) : (
                          <div
                            key={k}
                            className={cp.font !== undefined ? `doc-table-para font-${cp.font}` : 'doc-table-para'}
                            style={{ lineHeight: cellLineHeight, ...(cp.align !== undefined ? { textAlign: cp.align } : {}) }}
                          >
                            {cp.runs.length > 0 ? renderRuns(cp.runs, assetUrls, onEditMath, { cellWidthEmu }) : '\u00a0'}
                          </div>
                        )
                      )}
                    </td>
                  )
                })}
              </tr>
            )
          })}
        </tbody>
      </table>
      </span>
    </span>
  )
}

const MIN_COL_TWIP = 300
const CONTENT_TWIP = contentWidthTwip(A4_PAGE)
