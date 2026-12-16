/**
 * 导出 Word 前在隐藏测量区测算各版本（教案 / 学案）中目录条目对应的页码，
 * 让导出的 .docx 中的 PAGEREF 域在未手动更新域时也立即显示准确页码。
 */
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { buildDocument } from '@core/document/build'
import { bodyBottomTwip } from '@core/document/header'
import { STYLE_SPECS } from '@core/document/styles'
import { contentWidthTwip, twipToPt } from '@core/document/units'
import type { ProjectBundle, Variant } from '@core/model/types'
import { DocParagraphView } from '../preview/DocParagraphView'
import { groupMeasureParagraphs, measureAndPaginate } from '../preview/layout'
import { StylesContext } from '../preview/styles-context'

async function waitImages(root: HTMLElement): Promise<void> {
  const imgs = Array.from(root.querySelectorAll('img'))
  await Promise.all(
    imgs.map(async (img) => {
      if (!img.complete) {
        await new Promise<void>((resolve) => {
          img.addEventListener('load', () => resolve(), { once: true })
          img.addEventListener('error', () => resolve(), { once: true })
        })
      }
      if (typeof img.decode === 'function') await img.decode().catch(() => undefined)
    })
  )
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()))
}

export async function measureTocPageNumbersForVariants(
  bundle: ProjectBundle,
  variants: readonly Variant[]
): Promise<Partial<Record<Variant, Record<string, number>>>> {
  if (!bundle.project.blocks.some((b) => b.type === 'toc') || variants.length === 0) return {}

  const urls = new Map<string, string>()
  for (const [id, asset] of Object.entries(bundle.assets)) {
    const blob = new Blob([asset.data as Uint8Array<ArrayBuffer>], { type: asset.mime })
    urls.set(id, URL.createObjectURL(blob))
  }

  const out: Partial<Record<Variant, Record<string, number>>> = {}
  const host = document.createElement('div')
  host.className = 'preview-measure'
  host.setAttribute('aria-hidden', 'true')
  document.body.appendChild(host)
  const root = createRoot(host)

  try {
    await document.fonts.ready
    for (const variant of variants) {
      const ir = buildDocument(bundle.project, variant)
      const measureBox = document.createElement('div')
      root.render(
        createElement(
          StylesContext.Provider,
          { value: ir.styles ?? STYLE_SPECS },
          createElement(
            'div',
            {
              ref: (el: HTMLDivElement | null) => {
                if (el !== null) measureBox.dataset.ready = '1'
              },
              style: { width: `${twipToPt(contentWidthTwip(ir.page))}pt` }
            },
            groupMeasureParagraphs(ir.paragraphs).map((group) =>
              createElement(
                'div',
                { key: group.key, className: 'measure-group' },
                group.paragraphs.map((p) =>
                  createElement(DocParagraphView, { key: p.key, paragraph: p, assetUrls: urls, selected: false })
                )
              )
            )
          )
        )
      )
      await nextFrame()
      await waitImages(host)
      await nextFrame()
      const container = host.firstElementChild as HTMLElement | null
      if (container !== null) {
        const bodyHeightTwip = ir.page.heightTwip - ir.bodyTopTwip - bodyBottomTwip(ir.page)
        const measured = measureAndPaginate(container, ir, bodyHeightTwip)
        out[variant] = Object.fromEntries(measured.blockPageNumbers.entries())
      }
    }
  } finally {
    root.unmount()
    host.remove()
    for (const u of urls.values()) URL.revokeObjectURL(u)
  }

  return out
}
