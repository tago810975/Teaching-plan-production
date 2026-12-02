/**
 * 分页预览。
 *
 * 流程：先把全部段落排进一个看不见的“测量栏”（宽度与 Word 正文区一致），
 * 读出每段高度后用 paginate() 分页，再按页渲染。工程数据一变，
 * DocIR 随之重建，预览即时重排，实现所改即所见。
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { DocIR, InlineRef, OptionImageRef } from '@core/document/ir'
import { paginate, type PageSlice } from '@core/document/paginate'
import { STYLE_SPECS } from '@core/document/styles'
import { StylesContext } from './styles-context'
import { SelectionToolbar } from './SelectionToolbar'
import { TableResizeContext } from './table-resize'
import { ImageMenuContext, type ImageTarget } from './image-menu'
import type { FormatOp } from '@core/model/markup'
import type { FormatPreset } from '@core/presets'
import type { TextRange } from '../state/store'
import { contentWidthTwip, twipToPt } from '@core/document/units'
import { bodyBottomTwip, FOOTER_DISTANCE_TWIP } from '@core/document/header'
import { DocParagraphView, type MathRun, type OptionImageHandlers, type ParagraphFocus } from './DocParagraphView'
import type { FigureChangeHandler } from './FigureImage'
import { PageHeaderView, PageWatermark } from './PageHeaderView'

/** 从大纲选中内容时，内容第一行在预览窗中的位置（自上而下的比例） */
const REVEAL_AT = 0.2

const PT_TO_PX = 96 / 72

interface Props {
  ir: DocIR
  assetUrls: ReadonlyMap<string, string>
  selectedBlockId: string | null
  onSelect: (blockId: string, focus?: ParagraphFocus) => void
  onSelectHeader: () => void
  headerSelected: boolean
  onPageCount?: (count: number) => void
  onEditMath?: (run: MathRun) => void
  onFigureChange?: FigureChangeHandler
  /** 选项图片缩放后调用：把 ref 处的图缩放到 widthEmu；group 为 true 时全部选项图片按同一比例缩放 */
  onOptionImageResize?: (ref: OptionImageRef, widthEmu: number, group: boolean) => void
  /** 在预览中拖动一张选项图片时，默认是否全部一起缩放 */
  linkOptionImages?: boolean
  /** 右键内容：弹出快捷版式窗口 */
  onBlockMenu?: (blockId: string, x: number, y: number) => void
  /** 右键图片：弹出图片的快捷窗口 */
  onImageMenu?: (target: ImageTarget, x: number, y: number) => void
  /** 在预览中拖动表格列边框后设置列宽（不提供时不显示拖动手柄） */
  onTableWidths?: (ref: InlineRef, widthsTwip: number[]) => void
  /** 在预览中选中文字后设置段落对齐 */
  onAlignRanges?: (ranges: TextRange[], align: 'left' | 'center' | 'right') => void
  /** 在预览中选中文字后改格式（不提供时不显示选区工具条） */
  onFormatRange?: (ranges: TextRange[], op: FormatOp) => void
  formatColors?: FormatPreset['textColors']
  keyPoint?: FormatPreset['keyPoint']
  /** 大纲中点击了某项（即使已选中）：滚动到它；nonce 每次点击都变 */
  revealRequest?: { id: string; nonce: number } | null
  /** 待剪切虚化展示的块 ID 集合 */
  cutBlockIds?: ReadonlySet<string>
}

export function Preview({
  revealRequest,
  cutBlockIds,
  ir,
  assetUrls,
  selectedBlockId,
  onSelect,
  onSelectHeader,
  headerSelected,
  onPageCount,
  onEditMath,
  onFigureChange,
  onOptionImageResize,
  linkOptionImages = false,
  onFormatRange,
  onAlignRanges,
  onTableWidths,
  onBlockMenu,
  onImageMenu,
  formatColors = [],
  keyPoint
}: Props) {
  const measureRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const [layout, setLayout] = useState<{ ir: DocIR; pages: PageSlice[][]; heights: number[] } | null>(null)
  const [fontsReady, setFontsReady] = useState(false)
  const [zoom, setZoom] = useState(1)

  // 选项图片“全部一起缩放”的拖动过程：哪道题、当前比例。松开后由工程数据接手
  const [groupDraft, setGroupDraft] = useState<{ blockId: string; scale: number } | null>(null)
  const optionHandlers = useMemo<OptionImageHandlers | undefined>(
    () =>
      onOptionImageResize === undefined
        ? undefined
        : {
            onResize: onOptionImageResize,
            onDraft: (ref, scale, group) => setGroupDraft(scale !== null && group ? { blockId: ref.blockId, scale } : null),
            groupByDefault: linkOptionImages
          },
    [onOptionImageResize, linkOptionImages]
  )
  const groupHandlers = useMemo(
    () => (optionHandlers !== undefined && groupDraft !== null ? { ...optionHandlers, groupScale: groupDraft.scale } : undefined),
    [optionHandlers, groupDraft]
  )

  const { page } = ir
  // 正文区：上边由页眉决定，下边由页脚决定（页眉、页脚高过页边距时 Word 会把正文往里推）
  const bodyHeightTwip = page.heightTwip - ir.bodyTopTwip - bodyBottomTwip(page)
  const pageWidthPt = twipToPt(page.widthTwip)
  const pageHeightPt = twipToPt(page.heightTwip)

  useEffect(() => {
    void document.fonts.ready.then(() => setFontsReady(true))
  }, [])

  // 测量并分页（在浏览器绘制前完成，避免闪烁）
  useLayoutEffect(() => {
    const root = measureRef.current
    if (root === null) return
    const els = Array.from(root.children) as HTMLElement[]
    const bottom = root.scrollHeight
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
        el !== undefined && p.keepLines !== true && p.spacerTwip === undefined && (p.floatingImages ?? []).length === 0 && !p.runs.some((r) => r.kind === 'table')
      return {
        height: next - top,
        spaceAfter,
        spaceBefore,
        keepNext: p.keepNext,
        keepLines: p.keepLines,
        pageBreakBefore: p.pageBreakBefore,
        ...(splittable ? { lineBreaks: measureLineBreaks(el), minLines: STYLE_SPECS[p.style].widowControl === true ? 2 : 1 } : {})
      }
    })
    const bodyHeightPx = twipToPt(bodyHeightTwip) * PT_TO_PX
    setLayout({ ir, pages: paginate(items, bodyHeightPx, WPS_SPACING), heights: items.map((it) => it.height) })
  }, [ir, fontsReady, bodyHeightTwip])

  const pageCount = layout?.pages.length ?? 1
  useEffect(() => onPageCount?.(pageCount), [pageCount, onPageCount])

  // 页面宽度随窗口自适应。
  // 首次显示时在绘制之前就算好缩放（布局副作用里同步计算），否则会先按 100% 画出一帧、
  // 等 ResizeObserver 回调后再突然放大或缩小，看起来就是“打开后跳一下”。
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el === null) return
    const fit = (contentWidth: number): void => {
      if (contentWidth <= 0) return
      const pagePx = pageWidthPt * PT_TO_PX
      const next = Math.min(1.5, Math.max(0.4, (contentWidth - 64) / pagePx))
      // 只在变化明显时更新，避免亚像素抖动引起的反复重排
      setZoom((z) => (Math.abs(z - next) < 0.002 ? z : next))
    }
    const style = getComputedStyle(el)
    fit(el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight))
    const observer = new ResizeObserver(([entry]) => fit(entry?.contentRect.width ?? 0))
    observer.observe(el)
    return () => observer.disconnect()
  }, [pageWidthPt])

  // 在大纲中选中（或新添加）内容时，把它的第一行滚动到预览窗约 20% 高度处（靠上，便于往下查看整题）；
  // 到了文档开头或末尾滚不动时，尽量靠近。
  // 新内容要等重新排版后才出现在页面上，所以选中变化时先记下，排版完成后再滚动。
  const pendingScrollRef = useRef<string | null>(null)
  /** 在预览中点击选中的内容：用户正看着它，不应把预览滚走 */
  const clickedInPreviewRef = useRef<string | null>(null)
  useEffect(() => {
    if (clickedInPreviewRef.current === selectedBlockId) {
      clickedInPreviewRef.current = null
      pendingScrollRef.current = null
      return
    }
    pendingScrollRef.current = selectedBlockId
  }, [selectedBlockId])
  const selectFromPreview = useCallback(
    (blockId: string, focus?: ParagraphFocus) => {
      if (blockId !== selectedBlockId) clickedInPreviewRef.current = blockId
      onSelect(blockId, focus)
    },
    [onSelect, selectedBlockId]
  )
  const scrollToPending = useCallback(() => {
    const id = pendingScrollRef.current
    if (id === null) return
    const container = scrollRef.current
    const target = container?.querySelector(`.page [data-block-id="${CSS.escape(id)}"]`)
    if (container !== null && container !== undefined && target !== null && target !== undefined) {
      const offset = target.getBoundingClientRect().top - container.getBoundingClientRect().top
      container.scrollTo({ top: container.scrollTop + offset - container.clientHeight * REVEAL_AT, behavior: 'smooth' })
      pendingScrollRef.current = null
    }
  }, [])
  useEffect(() => scrollToPending(), [selectedBlockId, layout, scrollToPending])
  // 大纲中再点已选中的内容：选中没有变化，也要滚回去（老师手动翻页后找不到原题目）
  useEffect(() => {
    if (revealRequest === null || revealRequest === undefined) return
    pendingScrollRef.current = revealRequest.id
    scrollToPending()
  }, [revealRequest, scrollToPending])

  const bodyStyle: CSSProperties = {
    position: 'absolute',
    top: `${twipToPt(ir.bodyTopTwip)}pt`,
    left: `${twipToPt(page.marginLeftTwip)}pt`,
    width: `${twipToPt(contentWidthTwip(page))}pt`
  }

  // 首次测量完成前用旧的分页结果，避免下标越界
  const current = layout?.ir === ir ? layout.pages : (layout?.pages ?? [[]])
  const heights = layout?.heights ?? []

  return (
    <StylesContext.Provider value={ir.styles ?? STYLE_SPECS}>
    <TableResizeContext.Provider value={onTableWidths ?? null}>
    <ImageMenuContext.Provider value={onImageMenu ?? null}>
    <div className="preview" ref={scrollRef}>
      <div className="preview-measure" aria-hidden="true">
        <div ref={measureRef} style={{ width: bodyStyle.width }}>
          {ir.paragraphs.map((p) => (
            <DocParagraphView key={p.key} paragraph={p} assetUrls={assetUrls} selected={false} />
          ))}
        </div>
      </div>

      {/* 缩放：页面始终按原尺寸排版（与测量区一致，断行、分页不随缩放变化），再整体缩小或放大显示；
          外框按缩放后的尺寸占位。不用 CSS zoom——它会按缩放后的字号重新排版，断行与测量不一致，
          文字也按小字号绘制，Windows 上加粗的小字带彩色边（发绿） */}
      <div className="preview-pages" data-zoom={zoom}>
        {current.map((indices, pageIndex) => (
          <div key={pageIndex} className="page-frame" style={{ width: `${pageWidthPt * zoom}pt`, height: `${pageHeightPt * zoom}pt` }}>
          <section
            className="page"
            aria-label={`第 ${pageIndex + 1} 页`}
            style={{ width: `${pageWidthPt}pt`, height: `${pageHeightPt}pt`, transform: zoom === 1 ? undefined : `scale(${zoom})`, transformOrigin: '0 0' }}
          >
            <PageWatermark header={ir.header} page={page} assetUrls={assetUrls} />
            <PageHeaderView
              header={ir.header}
              page={page}
              assetUrls={assetUrls}
              selected={headerSelected}
              onSelect={onSelectHeader}
            />
            <div style={bodyStyle}>
              {indices.map((slice) => {
                const p = ir.paragraphs[slice.index]
                if (p === undefined) return null
                const view = (
                  <DocParagraphView
                    key={p.key}
                    paragraph={p}
                    assetUrls={assetUrls}
                    selected={p.sourceBlockId === selectedBlockId}
                    cut={cutBlockIds?.has(p.sourceBlockId) === true}
                    onSelect={selectFromPreview}
                    {...(onBlockMenu !== undefined ? { onBlockMenu } : {})}
                    {...(onEditMath !== undefined ? { onEditMath } : {})}
                    {...(onFigureChange !== undefined ? { onFigureChange } : {})}
                    {...(p.style === 'option' && optionHandlers !== undefined
                      ? { optionImages: groupHandlers !== undefined && groupDraft?.blockId === p.sourceBlockId ? groupHandlers : optionHandlers }
                      : {})}
                  />
                )
                // 段距合并、页顶省去段前：段落上移被省去的间距（与分页计算一致）
                const pull = slice.pullUp ?? 0
                if (slice.from === 0 && slice.to === undefined) {
                  return pull > 0 ? (
                    <div key={p.key} style={{ marginTop: `${-pull}px` }}>
                      {view}
                    </div>
                  ) : (
                    view
                  )
                }
                // 跨页的段落：本页只显示 from 到 to 这一段
                const end = slice.to ?? heights[slice.index] ?? 0
                return (
                  <div key={`${p.key}@${slice.from}`} className="para-slice" style={{ height: `${end - slice.from - pull}px` }}>
                    <div style={{ marginTop: `${-slice.from - pull}px` }}>{view}</div>
                  </div>
                )
              })}
            </div>
            <footer className="page-footer" style={{ bottom: `${twipToPt(FOOTER_DISTANCE_TWIP)}pt` }}>
              第 {pageIndex + 1} 页 共 {current.length} 页
            </footer>
          </section>
          </div>
        ))}
      </div>
    </div>
      {onFormatRange !== undefined && <SelectionToolbar container={scrollRef} onApply={onFormatRange} {...(onAlignRanges !== undefined ? { onAlign: onAlignRanges } : {})} colors={formatColors} keyPoint={keyPoint} />}
    </ImageMenuContext.Provider>
    </TableResizeContext.Provider>
    </StylesContext.Provider>
  )
}

/**
 * 分页按 WPS 的排版方式（老师们用 WPS 打开导出的文档；按 WPS 导出的 PDF 实测）：
 * 相邻两段的段后、段前取较大者，自动换页后页顶第一段不计段前。
 * Word 中段距是相加的，用 Word 打开时每页能排的内容会少一些。
 */
const WPS_SPACING = { collapseSpacing: true, suppressSpaceBeforeAtPageTop: true } as const

/**
 * 段落中相邻两行之间的分界线（相对段落顶端，像素）。
 * 用 Range.getClientRects 取得各行文字、公式、图片的位置，按纵向重叠归并为行。
 */
function measureLineBreaks(el: HTMLElement): number[] {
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
