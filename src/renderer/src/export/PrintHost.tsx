/**
 * 隐藏 PDF 打印窗口的渲染宿主：接收主进程发来的工程与导出任务，
 * 使用与 Preview 完全一致的测量、分页与组件渲染出 A4 页面，并在图片/字体就绪后通知主进程 printToPDF。
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { buildDocument } from '@core/document/build'
import { bodyBottomTwip, FOOTER_DISTANCE_TWIP } from '@core/document/header'
import type { DocIR } from '@core/document/ir'
import type { PageSlice } from '@core/document/paginate'
import type { PageMeta } from '@core/document/toc-pages'
import { buildPointsDocument } from '@core/document/points'
import { STYLE_SPECS } from '@core/document/styles'
import { contentWidthTwip, twipToPt } from '@core/document/units'
import type { Asset, Project } from '@core/model/types'
import type { PdfRenderJob } from '@shared/ipc'
import { useAssetUrls } from '../preview/assets'
import { DocParagraphView } from '../preview/DocParagraphView'
import { groupMeasureParagraphs, measureAndPaginate } from '../preview/layout'
import { PageHeaderView, PageWatermark } from '../preview/PageHeaderView'
import { StylesContext } from '../preview/styles-context'
import { applyTemplateCatalog } from '../state/presetsStore'

async function waitImages(root: HTMLElement): Promise<boolean> {
  const imgs = Array.from(root.querySelectorAll('img'))
  if (imgs.length === 0) return false
  let waited = false
  await Promise.all(
    imgs.map(async (img) => {
      if (!img.complete) {
        waited = true
        await new Promise<void>((resolve) => {
          img.addEventListener('load', () => resolve(), { once: true })
          img.addEventListener('error', () => resolve(), { once: true })
        })
      }
      if (typeof img.decode === 'function') {
        await img.decode().catch(() => undefined)
      }
    })
  )
  return waited
}

function nextFrames(count = 2): Promise<void> {
  return new Promise((resolve) => {
    const step = (left: number): void => {
      if (left <= 0) resolve()
      else requestAnimationFrame(() => step(left - 1))
    }
    step(count)
  })
}

export function PrintHost() {
  const assetsRef = useRef<Record<string, Asset>>({})
  const [loaded, setLoaded] = useState<{ project: Project; assets: Record<string, Asset>; mathUpright: boolean } | null>(null)
  const [job, setJob] = useState<PdfRenderJob | null>(null)
  const [layout, setLayout] = useState<{
    jobId: number
    ir: DocIR
    pages: PageSlice[][]
    heights: number[]
    pageMeta: PageMeta[]
    blockPageNumbers: Map<string, number>
  } | null>(null)
  const measureRef = useRef<HTMLDivElement>(null)
  const pagesRef = useRef<HTMLDivElement>(null)

  const assetUrls = useAssetUrls(loaded?.assets ?? {})

  useEffect(() => {
    const offLoad = window.api.onPdfLoadBundle((payload) => {
      applyTemplateCatalog(payload.catalog)
      if (Object.keys(payload.assets).length > 0) {
        assetsRef.current = { ...assetsRef.current, ...payload.assets }
      }
      setJob(null)
      setLayout(null)
      setLoaded({
        project: payload.project,
        assets: assetsRef.current,
        mathUpright: payload.mathUpright
      })
    })
    const offJob = window.api.onPdfRenderJob((nextJob) => {
      setLayout(null)
      setJob(nextJob)
    })
    const offClear = window.api.onPdfClearJob(() => {
      setJob(null)
      setLayout(null)
    })
    let alive = true
    void document.fonts.ready.then(() => {
      if (alive) window.api.notifyPdfPrintReady()
    })
    return () => {
      alive = false
      offLoad()
      offJob()
      offClear()
    }
  }, [])

  const ir = useMemo<DocIR | null>(() => {
    if (loaded === null || job === null) return null
    const { project } = loaded
    return job.kind === 'points' ? buildPointsDocument(project) : buildDocument(project, job.variant)
  }, [loaded, job])

  // 第一阶段：待测量区字体与图片全部解码完成后，测量行高并分页
  useEffect(() => {
    if (job === null || ir === null) return
    let cancelled = false
    const run = async (): Promise<void> => {
      try {
        await document.fonts.ready
        await nextFrames(1)
        const root = measureRef.current
        if (cancelled || root === null) return
        const waitedImages = await waitImages(root)
        if (waitedImages) await nextFrames(1)
        if (cancelled) return
        const bodyHeightTwip = ir.page.heightTwip - ir.bodyTopTwip - bodyBottomTwip(ir.page)
        const measured = measureAndPaginate(root, ir, bodyHeightTwip)
        if (cancelled) return
        setLayout({
          jobId: job.jobId,
          ir,
          pages: measured.pages,
          heights: measured.heights,
          pageMeta: measured.pageMeta,
          blockPageNumbers: measured.blockPageNumbers
        })
      } catch (err) {
        if (!cancelled) {
          window.api.notifyPdfRenderError(job.jobId, err instanceof Error ? err.message : String(err))
        }
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [job, ir, assetUrls])

  // 第二阶段：分页结果渲染到 .print-pages 且全部图片就绪后，通知主进程 printToPDF
  useEffect(() => {
    if (layout === null || job === null || layout.jobId !== job.jobId) return
    let cancelled = false
    const run = async (): Promise<void> => {
      try {
        await document.fonts.ready
        const root = pagesRef.current
        if (cancelled || root === null) return
        await waitImages(root)
        await nextFrames(1)
        if (!cancelled) window.api.notifyPdfRenderDone(layout.jobId)
      } catch (err) {
        if (!cancelled) {
          window.api.notifyPdfRenderError(layout.jobId, err instanceof Error ? err.message : String(err))
        }
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [layout, job])

  if (ir === null || loaded === null) {
    return <div className="print-root" aria-hidden="true" />
  }

  const { page } = ir
  const pageWidthPt = twipToPt(page.widthTwip)
  const pageHeightPt = twipToPt(page.heightTwip)
  const bodyStyle: CSSProperties = {
    position: 'absolute',
    top: `${twipToPt(ir.bodyTopTwip)}pt`,
    left: `${twipToPt(page.marginLeftTwip)}pt`,
    width: `${twipToPt(contentWidthTwip(page))}pt`
  }

  const activeLayout = layout !== null && layout.jobId === job?.jobId ? layout : null
  const pages = activeLayout !== null ? activeLayout.pages : []
  const heights = activeLayout !== null ? activeLayout.heights : []
  const pageMeta = activeLayout !== null ? activeLayout.pageMeta : []
  const blockPageNumbers = activeLayout?.blockPageNumbers

  return (
    <StylesContext.Provider value={ir.styles ?? STYLE_SPECS}>
      <div className={`print-root ${loaded.mathUpright ? 'math-upright' : 'math-italic'}`}>
        {/* 分页结果生成后即卸载测量区，避免 printToPDF 时保留两份完整文档 DOM */}
        {activeLayout === null && (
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
        )}

        <div className="print-pages" ref={pagesRef}>
          {pages.map((indices, pageIndex) => {
            const meta = pageMeta[pageIndex]
            const hideHF = meta?.hideHeaderFooter === true
            const pageBodyStyle = hideHF ? { ...bodyStyle, top: `${twipToPt(page.marginTopTwip)}pt` } : bodyStyle
            const displayNo = meta?.displayPageNumber ?? pageIndex + 1
            const displayTotal = meta?.displayTotalPages ?? pages.length
            return (
            <section
              key={pageIndex}
              className="page print-page"
              style={{ width: `${pageWidthPt}pt`, height: `${pageHeightPt}pt` }}
            >
              {!hideHF && <PageWatermark header={ir.header} page={page} assetUrls={assetUrls} />}
              {!hideHF && <PageHeaderView header={ir.header} page={page} assetUrls={assetUrls} selected={false} />}
              <div style={pageBodyStyle}>
                {indices.map((slice) => {
                  const p = ir.paragraphs[slice.index]
                  if (p === undefined) return null
                  const pull = slice.pullUp ?? 0
                  const whole = slice.from === 0 && slice.to === undefined
                  const isTableSlice = slice.tableRowRange !== undefined
                  const tocPage = p.tocEntry !== undefined ? blockPageNumbers?.get(p.tocEntry.targetBlockId) : undefined
                  const view = (
                    <DocParagraphView
                      key={isTableSlice ? `${p.key}@r${slice.tableRowRange!.start}` : p.key}
                      paragraph={p}
                      assetUrls={assetUrls}
                      selected={false}
                      {...(isTableSlice ? { tableRowRange: slice.tableRowRange } : {})}
                      {...(tocPage !== undefined ? { tocPageNumber: tocPage } : {})}
                      {...((whole || (isTableSlice && slice.tableRowRange!.start === 0)) && pull > 0 ? { pullUpPx: pull } : {})}
                    />
                  )
                  if (whole || isTableSlice) return view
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
            )
          })}
        </div>
      </div>
    </StylesContext.Provider>
  )
}
