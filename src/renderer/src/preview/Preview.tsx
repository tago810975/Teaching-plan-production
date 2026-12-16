/**
 * 分页预览。
 *
 * 流程：先把全部段落排进一个看不见的“测量栏”（宽度与 Word 正文区一致），
 * 读出每段高度后用 paginate() 分页，再按页渲染。工程数据一变，
 * DocIR 随之重建，预览即时重排，实现所改即所见。
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { DocIR, OptionImageRef } from '@core/document/ir'
import type { PageSlice } from '@core/document/paginate'
import type { PageMeta } from '@core/document/toc-pages'
import { STYLE_SPECS } from '@core/document/styles'
import { StylesContext } from './styles-context'
import { SelectionToolbar } from './SelectionToolbar'
import { TableResizeContext, type TableResizeHandler } from './table-resize'
import { ImageMenuContext, type ImageTarget } from './image-menu'
import type { FormatOp } from '@core/model/markup'
import type { FormatPreset } from '@core/presets'
import type { TextRange } from '../state/store'
import { contentWidthTwip, twipToPt } from '@core/document/units'
import { bodyBottomTwip, FOOTER_DISTANCE_TWIP } from '@core/document/header'
import { DocParagraphView, type MathRun, type OptionImageHandlers, type ParagraphFocus } from './DocParagraphView'
import type { FigureChangeHandler } from './FigureImage'
import { PageHeaderView, PageWatermark } from './PageHeaderView'
import { groupMeasureParagraphs, measureAndPaginate, PT_TO_PX } from './layout'
import { computeAltWheelPanDelta, computeCenteredZoomScroll, normalizeWheelDelta, type ViewportZoomSnapshot } from './zoom-scroll'

/** 从大纲选中内容时，内容第一行在预览窗中的位置（自上而下的比例） */
const REVEAL_AT = 0.2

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
  onBlockMenu?: (blockId: string, x: number, y: number, paragraphIndex?: number) => void
  /** 右键图片：弹出图片的快捷窗口 */
  onImageMenu?: (target: ImageTarget, x: number, y: number) => void
  /** 在预览中拖动表格边框后设置列宽或行高（不提供时不显示拖动手柄） */
  onTableResize?: TableResizeHandler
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
  /** 用户在工具栏/快捷键设置的预览放缩倍率（1 = 初始自适应比例） */
  zoomFactor?: number
  /** 左右平移预览滚动条的请求 */
  panRequest?: { deltaX: number; nonce: number } | null
  /** 重置到初始比例时同步回正水平滚动 */
  resetScrollNonce?: number
  /** 滚轮缩放回调（Ctrl+滚轮） */
  onZoomStep?: (direction: 1 | -1) => void
  /** 分页后通知各内容块所在页码（供目录属性面板显示实时页码） */
  onBlockPageNumbers?: (pages: ReadonlyMap<string, number>) => void
}

export function Preview({
  revealRequest,
  cutBlockIds,
  zoomFactor = 1,
  panRequest,
  resetScrollNonce = 0,
  onZoomStep,
  onBlockPageNumbers,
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
  onTableResize,
  onBlockMenu,
  onImageMenu,
  formatColors = [],
  keyPoint
}: Props) {
  const measureRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const [layout, setLayout] = useState<{
    ir: DocIR
    pages: PageSlice[][]
    heights: number[]
    pageMeta: PageMeta[]
    blockPageNumbers: Map<string, number>
  } | null>(null)
  const [fontsReady, setFontsReady] = useState(false)
  const [fitZoom, setFitZoom] = useState(1)
  const zoom = Math.max(0.1, fitZoom * (Number.isFinite(zoomFactor) && zoomFactor > 0 ? zoomFactor : 1))

  // 选项图片“全部一起缩放”的拖动过程：哪道题、当前比例。松开后由工程数据接手
  const [groupDraft, setGroupDraft] = useState<{ blockId: string; scale: number } | null>(null)
  const optionHandlers = useMemo<OptionImageHandlers | undefined>(
    () =>
      onOptionImageResize === undefined
        ? undefined
        : {
            onResize: onOptionImageResize,
            onDraft: (ref, scale, group) => setGroupDraft(scale !== null && group ? { blockId: ref.subQuestionId ?? ref.blockId, scale } : null),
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
    const measured = measureAndPaginate(root, ir, bodyHeightTwip)
    setLayout({ ir, pages: measured.pages, heights: measured.heights, pageMeta: measured.pageMeta, blockPageNumbers: measured.blockPageNumbers })
    onBlockPageNumbers?.(measured.blockPageNumbers)
  }, [ir, fontsReady, bodyHeightTwip, onBlockPageNumbers])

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
      setFitZoom((z) => (Math.abs(z - next) < 0.002 ? z : next))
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

  // 快捷键左右平移预览视图
  useEffect(() => {
    if (panRequest === null || panRequest === undefined || panRequest.deltaX === 0) return
    const container = scrollRef.current
    if (container === null) return
    container.scrollBy({ left: panRequest.deltaX, behavior: 'smooth' })
  }, [panRequest])

  // 还原默认比例时水平居中滚动位置
  useEffect(() => {
    if (resetScrollNonce === 0) return
    const container = scrollRef.current
    if (container !== null) {
      const nextLeft = Math.max(0, (container.scrollWidth - container.clientWidth) / 2)
      container.scrollLeft = nextLeft
      if (viewportSnapRef.current !== null) viewportSnapRef.current.scrollLeft = nextLeft
    }
  }, [resetScrollNonce])

  // 中心放大：缩放比例变化后，保持视口水平中心与垂直中心对应的页面位置不动
  const viewportSnapRef = useRef<ViewportZoomSnapshot | null>(null)
  const latestMetricsRef = useRef({ zoom, zoomFactor })
  latestMetricsRef.current = { zoom, zoomFactor }

  const syncViewportSnapshot = useCallback((el: HTMLDivElement) => {
    const style = getComputedStyle(el)
    const padTop = parseFloat(style.paddingTop) || 0
    const padBottom = parseFloat(style.paddingBottom) || 0
    viewportSnapRef.current = {
      zoom: latestMetricsRef.current.zoom,
      zoomFactor: latestMetricsRef.current.zoomFactor,
      scrollWidth: el.scrollWidth,
      scrollHeight: el.scrollHeight,
      scrollLeft: el.scrollLeft,
      scrollTop: el.scrollTop,
      clientWidth: el.clientWidth,
      clientHeight: el.clientHeight,
      padTop,
      padBottom
    }
  }, [])

  const handleScroll = useCallback(() => {
    const el = scrollRef.current
    if (el !== null) syncViewportSnapshot(el)
  }, [syncViewportSnapshot])

  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el === null) return
    const prev = viewportSnapRef.current
    const style = getComputedStyle(el)
    const padTop = parseFloat(style.paddingTop) || 0
    const padBottom = parseFloat(style.paddingBottom) || 0
    if (
      prev !== null &&
      prev.zoomFactor !== zoomFactor &&
      prev.zoom > 0 &&
      prev.scrollWidth > 0 &&
      prev.scrollHeight > 0
    ) {
      const target = computeCenteredZoomScroll(prev, {
        zoom,
        scrollWidth: el.scrollWidth,
        scrollHeight: el.scrollHeight,
        clientWidth: el.clientWidth,
        clientHeight: el.clientHeight,
        padTop,
        padBottom
      })
      el.scrollLeft = target.scrollLeft
      el.scrollTop = target.scrollTop
    }
    viewportSnapRef.current = {
      zoom,
      zoomFactor,
      scrollWidth: el.scrollWidth,
      scrollHeight: el.scrollHeight,
      scrollLeft: el.scrollLeft,
      scrollTop: el.scrollTop,
      clientWidth: el.clientWidth,
      clientHeight: el.clientHeight,
      padTop,
      padBottom
    }
  }, [zoom, zoomFactor, layout])

  // Ctrl + 滚轮：快捷放缩预览；Alt + 滚轮：左右平移预览
  const onZoomStepRef = useRef(onZoomStep)
  onZoomStepRef.current = onZoomStep
  const wheelAccumRef = useRef<{ sum: number; timer: ReturnType<typeof setTimeout> | null }>({ sum: 0, timer: null })
  useEffect(() => {
    const el = scrollRef.current
    if (el === null) return
    const WHEEL_ZOOM_THRESHOLD = 40
    const onWheel = (e: WheelEvent): void => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        e.preventDefault()
        e.stopPropagation()
        const stepFn = onZoomStepRef.current
        if (stepFn === undefined) return
        const dy = normalizeWheelDelta(e.deltaY, e.deltaMode, el.clientHeight)
        if (dy === 0) return
        const state = wheelAccumRef.current
        state.sum += dy
        if (state.timer !== null) clearTimeout(state.timer)
        state.timer = setTimeout(() => {
          state.sum = 0
          state.timer = null
        }, 150)
        if (Math.abs(state.sum) >= WHEEL_ZOOM_THRESHOLD) {
          stepFn(state.sum < 0 ? 1 : -1)
          state.sum = 0
        }
        return
      }
      if (e.altKey && !(e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        e.stopPropagation()
        const dx = computeAltWheelPanDelta(e, el.clientWidth)
        if (dx !== 0) {
          el.scrollLeft += dx
          syncViewportSnapshot(el)
        }
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      el.removeEventListener('wheel', onWheel)
      if (wheelAccumRef.current.timer !== null) {
        clearTimeout(wheelAccumRef.current.timer)
        wheelAccumRef.current.timer = null
      }
    }
  }, [syncViewportSnapshot])

  const bodyStyle: CSSProperties = {
    position: 'absolute',
    top: `${twipToPt(ir.bodyTopTwip)}pt`,
    left: `${twipToPt(page.marginLeftTwip)}pt`,
    width: `${twipToPt(contentWidthTwip(page))}pt`
  }

  // 首次测量完成前用旧的分页结果，避免下标越界
  const current = layout?.ir === ir ? layout.pages : (layout?.pages ?? [[]])
  const heights = layout?.heights ?? []
  const pageMeta = layout?.pageMeta ?? []
  const blockPageNumbers = layout?.blockPageNumbers

  return (
    <StylesContext.Provider value={ir.styles ?? STYLE_SPECS}>
    <ImageMenuContext.Provider value={onImageMenu ?? null}>
    <div className="preview" ref={scrollRef} onScroll={handleScroll}>
      <div className="preview-measure" aria-hidden="true">
        <div ref={measureRef} style={{ width: bodyStyle.width }}>
          {groupMeasureParagraphs(ir.paragraphs).map((group) => (
            <div key={group.key} className="measure-group">
              {group.paragraphs.map((p) => (
                <DocParagraphView key={p.key} paragraph={p} assetUrls={assetUrls} selected={false} />
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* 缩放：页面始终按原尺寸排版（与测量区一致，断行、分页不随缩放变化），再整体缩小或放大显示；
          外框按缩放后的尺寸占位。不用 CSS zoom——它会按缩放后的字号重新排版，断行与测量不一致，
          文字也按小字号绘制，Windows 上加粗的小字带彩色边（发绿） */}
      <TableResizeContext.Provider value={onTableResize ?? null}>
      <div className="preview-pages" data-zoom={zoom} data-zoom-factor={zoomFactor}>
        {current.map((indices, pageIndex) => {
          const meta = pageMeta[pageIndex]
          const hideHF = meta?.hideHeaderFooter === true
          const pageBodyStyle = hideHF ? { ...bodyStyle, top: `${twipToPt(page.marginTopTwip)}pt` } : bodyStyle
          const displayNo = meta?.displayPageNumber ?? pageIndex + 1
          const displayTotal = meta?.displayTotalPages ?? current.length
          return (
          <div key={pageIndex} className="page-frame" style={{ width: `${pageWidthPt * zoom}pt`, height: `${pageHeightPt * zoom}pt` }}>
          <section
            className="page"
            aria-label={`第 ${pageIndex + 1} 页`}
            style={{ width: `${pageWidthPt}pt`, height: `${pageHeightPt}pt`, transform: zoom === 1 ? undefined : `scale(${zoom})`, transformOrigin: '0 0' }}
          >
            {!hideHF && <PageWatermark header={ir.header} page={page} assetUrls={assetUrls} />}
            {!hideHF && (
              <PageHeaderView
                header={ir.header}
                page={page}
                assetUrls={assetUrls}
                selected={headerSelected}
                onSelect={onSelectHeader}
              />
            )}
            <div style={pageBodyStyle}>
              {indices.map((slice) => {
                const p = ir.paragraphs[slice.index]
                if (p === undefined) return null
                // 段距合并、页顶省去段前：段落上移被省去的间距（与分页计算一致）
                const pull = slice.pullUp ?? 0
                const whole = slice.from === 0 && slice.to === undefined
                const isTableSlice = slice.tableRowRange !== undefined
                const tocPage = p.tocEntry !== undefined ? blockPageNumbers?.get(p.tocEntry.targetBlockId) : undefined
                const view = (
                  <DocParagraphView
                    key={isTableSlice ? `${p.key}@r${slice.tableRowRange!.start}` : p.key}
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
                    {...(isTableSlice ? { tableRowRange: slice.tableRowRange } : {})}
                    {...(tocPage !== undefined ? { tocPageNumber: tocPage } : {})}
                    {...((whole || (isTableSlice && slice.tableRowRange!.start === 0)) && pull > 0 ? { pullUpPx: pull } : {})}
                  />
                )
                if (whole || isTableSlice) return view
                // 跨页的段落：本页只显示 from 到 to 这一段
                const end = slice.to ?? heights[slice.index] ?? 0
                return (
                  <div key={`${p.key}@${slice.from}`} className="para-slice" style={{ height: `${end - slice.from - pull}px` }}>
                    <div style={{ marginTop: `${-slice.from - pull}px` }}>{view}</div>
                  </div>
                )
              })}
            </div>
            {!hideHF && (
              <footer className="page-footer" style={{ bottom: `${twipToPt(FOOTER_DISTANCE_TWIP)}pt` }}>
                第 {displayNo} 页 共 {displayTotal} 页
              </footer>
            )}
          </section>
          </div>
          )
        })}
      </div>
      </TableResizeContext.Provider>
    </div>
      {onFormatRange !== undefined && <SelectionToolbar container={scrollRef} onApply={onFormatRange} {...(onAlignRanges !== undefined ? { onAlign: onAlignRanges } : {})} colors={formatColors} keyPoint={keyPoint} />}
    </ImageMenuContext.Provider>
    </StylesContext.Provider>
  )
}
