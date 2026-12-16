/**
 * 预览与 PDF 打印共用的测量和分页逻辑。
 */
import type { DocIR, DocParagraph, DocTable } from '@core/document/ir'
import { paginate, type PageSlice } from '@core/document/paginate'
import { computeTocPageInfo, type PageMeta } from '@core/document/toc-pages'
import { STYLE_SPECS } from '@core/document/styles'
import { twipToPt } from '@core/document/units'
import { layoutTable } from '@core/model/table'

export const PT_TO_PX = 96 / 72

/**
 * 分页按 WPS 的排版方式（老师们用 WPS 打开导出的文档；按 WPS 导出的 PDF 实测）：
 * 相邻两段的段后、段前取较大者，自动换页后页顶第一段不计段前。
 */
export const WPS_SPACING = { collapseSpacing: true, suppressSpaceBeforeAtPageTop: true } as const

/**
 * 表格允许在哪些行之前跨页断开（返回行序号 r，1 <= r < rows.length）：
 * 避开被上方纵向合并单元格（rowSpan > 1）覆盖的行，防止把合并单元格拦腰截断。
 */
export function validTableSplitRowIndices(rows: DocTable['rows']): number[] {
  if (rows.length <= 1) return []
  const grid = layoutTable(rows)
  const valid: number[] = []
  for (let r = 1; r < grid.rows; r++) {
    let blocked = false
    for (let c = 0; c < grid.cols; c++) {
      const owner = grid.owner[r]![c]
      if (owner !== undefined && owner.row !== r) {
        blocked = true
        break
      }
    }
    if (!blocked) valid.push(r)
  }
  return valid
}

/** 测量独立表格段落各合法跨页行边界相对段落顶端的像素位置 */
export function measureTableRowBreaks(el: HTMLElement, rows: DocTable['rows']): Array<{ row: number; y: number }> {
  const validRows = validTableSplitRowIndices(rows)
  if (validRows.length === 0) return []
  const tbody = el.querySelector('table.doc-table > tbody')
  if (tbody === null) return []
  const trs = Array.from(tbody.children).filter((n): n is HTMLTableRowElement => n.tagName === 'TR')
  const elTop = el.getBoundingClientRect().top
  const entries: Array<{ row: number; y: number }> = []
  for (const row of validRows) {
    const tr = trs[row]
    if (tr === undefined) continue
    const y = tr.getBoundingClientRect().top - elTop
    if (y > 0 && (entries.length === 0 || y > entries[entries.length - 1]!.y + 0.5)) {
      entries.push({ row, y })
    }
  }
  return entries
}

/** 段落所属的排版隔离组键：同一内容块（含其附属小问、选项、插图、答案等）归为同一组 */
export function measureGroupKey(p: DocParagraph): string {
  const colon = p.key.indexOf(':')
  return colon === -1 ? p.sourceBlockId : p.key.slice(0, colon)
}

export interface MeasureGroup {
  key: string
  paragraphs: DocParagraph[]
}

/** 将连续属于同一内容块的段落归组，在测量区用独立 BFC 隔离各题的浮动插图 */
export function groupMeasureParagraphs(paragraphs: readonly DocParagraph[]): MeasureGroup[] {
  const groups: MeasureGroup[] = []
  let lastGk: string | null = null
  for (let i = 0; i < paragraphs.length; i++) {
    const p = paragraphs[i]!
    const gk = measureGroupKey(p)
    if (lastGk === gk && groups.length > 0) {
      groups[groups.length - 1]!.paragraphs.push(p)
    } else {
      groups.push({ key: `${gk}#${i}`, paragraphs: [p] })
      lastGk = gk
    }
  }
  return groups
}

/**
 * 测量隐藏测量区内各段高度并按正文区高度分页。
 * 与 Preview、PDF 打印窗口共用，保证预览与导出 PDF 的断行、分页完全一致。
 */
export function measureAndPaginate(
  root: HTMLElement,
  ir: DocIR,
  bodyHeightTwip: number
): { pages: PageSlice[][]; heights: number[]; pageMeta: PageMeta[]; blockPageNumbers: Map<string, number> } {
  const rootChildren = Array.from(root.children) as HTMLElement[]
  const grouped = rootChildren.length > 0 && rootChildren[0]!.classList.contains('measure-group')
  const els = grouped ? rootChildren.flatMap((g) => Array.from(g.children) as HTMLElement[]) : rootChildren
  const bottom = root.scrollHeight
  const styles = ir.styles ?? STYLE_SPECS
  const tableBreakMap = new Map<number, { totalRows: number; breaks: Array<{ row: number; y: number }> }>()
  const items = ir.paragraphs.map((p, i) => {
    const el = els[i]
    let height = 0
    if (el !== undefined) {
      if (grouped) {
        const nextSibling = el.nextElementSibling as HTMLElement | null
        height = nextSibling !== null ? nextSibling.offsetTop - el.offsetTop : el.offsetHeight
      } else {
        const top = el.offsetTop
        const next = els[i + 1]?.offsetTop ?? bottom
        height = next - top
      }
    }
    const cs = el === undefined ? null : getComputedStyle(el)
    const spaceAfter = cs === null ? 0 : parseFloat(cs.paddingBottom) || 0
    const spaceBefore = cs === null ? 0 : parseFloat(cs.paddingTop) || 0
    const baseSplittable =
      el !== undefined &&
      p.keepLines !== true &&
      p.spacerTwip === undefined &&
      (p.floatingImages ?? []).length === 0 &&
      (p.floatingTables ?? []).length === 0
    const hasTable = p.runs.some((r) => r.kind === 'table')
    const standaloneTable =
      p.runs.length === 1 && p.runs[0]!.kind === 'table' && p.label === undefined ? p.runs[0]!.table : null

    let getLineBreaks: (() => readonly number[]) | undefined
    let minLines: number | undefined
    if (baseSplittable && !hasTable) {
      getLineBreaks = () => measureLineBreaks(el)
      minLines = styles[p.style].widowControl === true ? 2 : 1
    } else if (baseSplittable && standaloneTable !== null && standaloneTable.allowSplit === true) {
      getLineBreaks = () => {
        const entries = measureTableRowBreaks(el, standaloneTable.rows)
        if (entries.length > 0) tableBreakMap.set(i, { totalRows: standaloneTable.rows.length, breaks: entries })
        return entries.map((e) => e.y)
      }
      minLines = 1
    }
    return {
      height,
      spaceAfter,
      spaceBefore,
      keepNext: p.keepNext,
      keepLines: p.keepLines,
      pageBreakBefore: p.pageBreakBefore,
      ...(getLineBreaks !== undefined ? { getLineBreaks, minLines } : {})
    }
  })
  const bodyHeightPx = twipToPt(bodyHeightTwip) * PT_TO_PX
  const pages = paginate(items, bodyHeightPx, WPS_SPACING)
  if (tableBreakMap.size > 0) {
    for (const page of pages) {
      for (const slice of page) {
        if (slice.from === 0 && slice.to === undefined) continue
        const info = tableBreakMap.get(slice.index)
        if (info === undefined) continue
        const start =
          slice.from === 0
            ? 0
            : (info.breaks.find((b) => Math.abs(b.y - slice.from) < 0.5)?.row ?? 0)
        const end =
          slice.to === undefined
            ? info.totalRows
            : (info.breaks.find((b) => Math.abs(b.y - slice.to!) < 0.5)?.row ?? info.totalRows)
        if (end > start) slice.tableRowRange = { start, end }
      }
    }
  }
  const { pageMeta, blockPageNumbers } = computeTocPageInfo(ir, pages)
  return { pages, heights: items.map((it) => it.height), pageMeta, blockPageNumbers }
}

/**
 * 段落中相邻两行之间的分界线（相对段落顶端，像素）。
 * 用 Range.getClientRects 取得各行文字、公式、图片的位置，按纵向重叠归并为行。
 */
export function measureLineBreaks(el: HTMLElement): number[] {
  const range = document.createRange()
  range.selectNodeContents(el)
  const top = el.getBoundingClientRect().top
  const rects = Array.from(range.getClientRects())
    .filter((r) => r.height > 1 && r.width > 0)
    .sort((a, b) => a.top - b.top)
  const lines: Array<{ top: number; bottom: number }> = []
  for (const r of rects) {
    const last = lines[lines.length - 1]
    if (last === undefined || r.top >= last.bottom - 1) lines.push({ top: r.top, bottom: r.bottom })
    else last.bottom = Math.max(last.bottom, r.bottom)
  }
  const breaks: number[] = []
  for (let i = 0; i + 1 < lines.length; i++) {
    breaks.push((lines[i]!.bottom + lines[i + 1]!.top) / 2 - top)
  }
  return breaks
}
