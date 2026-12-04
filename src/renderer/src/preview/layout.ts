/**
 * 预览与 PDF 打印共用的测量和分页逻辑。
 */
import type { DocIR } from '@core/document/ir'
import { paginate, type PageSlice } from '@core/document/paginate'
import { STYLE_SPECS } from '@core/document/styles'
import { twipToPt } from '@core/document/units'

export const PT_TO_PX = 96 / 72

/**
 * 分页按 WPS 的排版方式（老师们用 WPS 打开导出的文档；按 WPS 导出的 PDF 实测）：
 * 相邻两段的段后、段前取较大者，自动换页后页顶第一段不计段前。
 */
export const WPS_SPACING = { collapseSpacing: true, suppressSpaceBeforeAtPageTop: true } as const

/**
 * 测量隐藏测量区内各段高度并按正文区高度分页。
 * 与 Preview、PDF 打印窗口共用，保证预览与导出 PDF 的断行、分页完全一致。
 */
export function measureAndPaginate(
  root: HTMLElement,
  ir: DocIR,
  bodyHeightTwip: number
): { pages: PageSlice[][]; heights: number[] } {
  const els = Array.from(root.children) as HTMLElement[]
  const bottom = root.scrollHeight
  const styles = ir.styles ?? STYLE_SPECS
  const items = ir.paragraphs.map((p, i) => {
    const el = els[i]
    const top = el?.offsetTop ?? 0
    const next = els[i + 1]?.offsetTop ?? bottom
    const cs = el === undefined ? null : getComputedStyle(el)
    const spaceAfter = cs === null ? 0 : parseFloat(cs.paddingBottom) || 0
    const spaceBefore = cs === null ? 0 : parseFloat(cs.paddingTop) || 0
    // 作答留白与带浮动图片的段落不拆分；其余未设“段中不分页”的段落可按行拆分
    // 含表格的段落整块排在一页（不按文字行拆开）
    const splittable =
      el !== undefined &&
      p.keepLines !== true &&
      p.spacerTwip === undefined &&
      (p.floatingImages ?? []).length === 0 &&
      (p.floatingTables ?? []).length === 0 &&
      !p.runs.some((r) => r.kind === 'table')
    return {
      height: next - top,
      spaceAfter,
      spaceBefore,
      keepNext: p.keepNext,
      keepLines: p.keepLines,
      pageBreakBefore: p.pageBreakBefore,
      ...(splittable ? { lineBreaks: measureLineBreaks(el), minLines: styles[p.style].widowControl === true ? 2 : 1 } : {})
    }
  })
  const bodyHeightPx = twipToPt(bodyHeightTwip) * PT_TO_PX
  return { pages: paginate(items, bodyHeightPx, WPS_SPACING), heights: items.map((it) => it.height) }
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
