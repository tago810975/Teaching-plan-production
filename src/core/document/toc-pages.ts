/**
 * 目录动态页码与分节页码计算。
 *
 * 与预览（Preview）、PDF 打印（PrintHost）以及 Word 导出前的页码测算共用，
 * 保证：
 * 1. 当目录作为文档开头独立成节（restartPageNumber === true）时，目录页不显示页眉页脚，
 *    正文从第 1 页重新编页；
 * 2. 每个收录到目录的大标题 / 作业单的页码随内容增删与分页实时变化。
 */
import type { DocIR } from './ir'
import type { PageSlice } from './paginate'

export interface PageMeta {
  /** 目录独立成节的首页/前几页：隐藏页眉、水印与页脚 */
  hideHeaderFooter: boolean
  /** 当前页显示的页码（正文从 1 开始） */
  displayPageNumber: number
  /** 当前节显示的总页数 */
  displayTotalPages: number
}

export interface TocPageInfo {
  pageMeta: PageMeta[]
  /** 各个内容块首次出现的页码（按所在节的显示页码） */
  blockPageNumbers: Map<string, number>
}

export function computeTocPageInfo(ir: DocIR, pages: readonly PageSlice[][]): TocPageInfo {
  let bodyStartPage = 0
  for (let pageIndex = 0; pageIndex < pages.length; pageIndex++) {
    const hasRestart = pages[pageIndex]!.some((slice) => ir.paragraphs[slice.index]?.restartPageNumber === true)
    if (hasRestart) {
      bodyStartPage = pageIndex
      break
    }
  }

  const pageMeta: PageMeta[] = pages.map((_slices, pageIndex) => {
    if (bodyStartPage > 0) {
      if (pageIndex < bodyStartPage) {
        return {
          hideHeaderFooter: true,
          displayPageNumber: pageIndex + 1,
          displayTotalPages: bodyStartPage
        }
      }
      return {
        hideHeaderFooter: false,
        displayPageNumber: pageIndex - bodyStartPage + 1,
        displayTotalPages: pages.length - bodyStartPage
      }
    }
    return {
      hideHeaderFooter: false,
      displayPageNumber: pageIndex + 1,
      displayTotalPages: pages.length
    }
  })

  const blockPageNumbers = new Map<string, number>()
  for (let pageIndex = 0; pageIndex < pages.length; pageIndex++) {
    const displayNo = pageMeta[pageIndex]!.displayPageNumber
    for (const slice of pages[pageIndex]!) {
      const p = ir.paragraphs[slice.index]
      if (p === undefined || p.tocEntry !== undefined) continue
      if (!blockPageNumbers.has(p.sourceBlockId)) {
        blockPageNumbers.set(p.sourceBlockId, displayNo)
      }
    }
  }

  return { pageMeta, blockPageNumbers }
}
