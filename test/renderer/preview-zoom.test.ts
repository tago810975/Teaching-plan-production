import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { buildDocument } from '@core/document/build'
import { createEmptyProject, para } from '@core/model/factory'
import { Preview } from '../../src/renderer/src/preview/Preview'
import { computeAltWheelPanDelta, computeCenteredZoomScroll } from '../../src/renderer/src/preview/zoom-scroll'
import { PREVIEW_PAN_STEP } from '@shared/shortcuts'

const noop = (): void => {}

describe('预览窗格放缩与左右平移支持', () => {
  it('按 zoomFactor 缩放页面并同步输出 data-zoom 与 data-zoom-factor', () => {
    const project = createEmptyProject()
    project.blocks = [{ id: 'b1', type: 'paragraph', content: [para('测试预览缩放')] }]
    const ir = buildDocument(project, 'teacher')

    const htmlDefault = renderToStaticMarkup(
      createElement(Preview, {
        ir,
        assetUrls: new Map<string, string>(),
        selectedBlockId: null,
        onSelect: noop,
        onSelectHeader: noop,
        headerSelected: false
      })
    )
    expect(htmlDefault).toContain('data-zoom="1"')
    expect(htmlDefault).toContain('data-zoom-factor="1"')

    const htmlZoomed = renderToStaticMarkup(
      createElement(Preview, {
        ir,
        assetUrls: new Map<string, string>(),
        selectedBlockId: null,
        onSelect: noop,
        onSelectHeader: noop,
        headerSelected: false,
        zoomFactor: 1.5
      })
    )
    expect(htmlZoomed).toContain('data-zoom="1.5"')
    expect(htmlZoomed).toContain('data-zoom-factor="1.5"')
    expect(htmlZoomed).toContain('scale(1.5)')
  })

  it('预览容器支持横向超出时不裁剪左边，且应用菜单不劫持 Ctrl+= / Ctrl+- / Ctrl+0', () => {
    const pageCss = readFileSync('src/renderer/src/styles/page.css', 'utf8')
    const pagesRule = /\.preview-pages\s*\{([^}]*)\}/.exec(pageCss)?.[1] ?? ''
    expect(pagesRule).toContain('width: max-content')
    expect(pagesRule).toContain('min-width: 100%')

    const menuTs = readFileSync('src/main/menu.ts', 'utf8')
    expect(menuTs).not.toContain("role: 'zoomIn'")
    expect(menuTs).not.toContain("role: 'zoomOut'")
    expect(menuTs).not.toContain("role: 'resetZoom'")

    const editorTsx = readFileSync('src/renderer/src/Editor.tsx', 'utf8')
    expect(editorTsx).toContain('toolbar-zoom')
    expect(editorTsx).toContain('还原默认比例')
    expect(editorTsx).toContain('预览缩放')

    const previewTsx = readFileSync('src/renderer/src/preview/Preview.tsx', 'utf8')
    expect(previewTsx).toContain("addEventListener('wheel', onWheel, { passive: false })")
    expect(previewTsx).toContain('computeCenteredZoomScroll')
    expect(previewTsx).toContain('computeAltWheelPanDelta')
  })

  const viewport = {
    zoom: 1.2, zoomFactor: 1.2, clientWidth: 800, clientHeight: 600,
    scrollWidth: 884, scrollHeight: 2000, scrollLeft: 0, scrollTop: 0, padTop: 24, padBottom: 48
  }

  it.each([
    [0.5, 800, 0], [1, 800, 0], [1.2, 884, 42], [1.5, 1101, 150.5], [2.5, 1800, 500]
  ])('新打开教学案时按实际可滚动宽度居中，倍率 %s', (zoomFactor, scrollWidth, expected) => {
    const next = { ...viewport, zoomFactor, zoom: zoomFactor, scrollWidth }
    expect(computeCenteredZoomScroll(null, next)).toEqual({ scrollLeft: expected, scrollTop: 0 })
  })

  it('窗格宽度变化和还原默认倍率时回正，普通编辑保留手动平移和阅读高度', () => {
    const panned = { ...viewport, scrollLeft: 64, scrollTop: 350 }
    expect(computeCenteredZoomScroll(panned, { ...panned, clientWidth: 830 })).toEqual({ scrollLeft: 27, scrollTop: 350 })
    expect(computeCenteredZoomScroll(panned, { ...panned, scrollHeight: 3000 })).toEqual({ scrollLeft: 64, scrollTop: 350 })
    expect(computeCenteredZoomScroll(panned, panned, true)).toEqual({ scrollLeft: 42, scrollTop: 350 })
    expect(computeCenteredZoomScroll(panned, { ...panned, zoomFactor: 1.5, zoom: 1.5, scrollWidth: 1100 }, true).scrollLeft).toBe(150)
  })

  it('中心放大保持水平与垂直视口中心点对齐', () => {
    // 从 1x 居中放大到 1.5x：水平中心 (0 + 400 - 400 = 0) 放大后仍位于新宽度 1168 的中心 => scrollLeft = (1168 - 800) / 2 = 184
    const centered = computeCenteredZoomScroll(
      {
        zoom: 1,
        zoomFactor: 1,
        scrollWidth: 800,
        scrollHeight: 1072,
        scrollLeft: 0,
        scrollTop: 0,
        clientWidth: 800,
        clientHeight: 900,
        padTop: 24,
        padBottom: 48
      },
      {
        ...viewport,
        zoomFactor: 1.5,
        zoom: 1.5,
        scrollWidth: 1168,
        scrollHeight: 1572,
        clientWidth: 800,
        clientHeight: 900,
        padTop: 24,
        padBottom: 48
      }
    )
    expect(centered.scrollLeft).toBeCloseTo(184, 5)
    // 垂直中心点比例 (450 - 24) / 1000 = 0.426 => 24 + 0.426 * 1500 - 450 = 213
    expect(centered.scrollTop).toBeCloseTo(213, 5)

    // 先向右平移 100px 后再从 1.5x 放大到 1.8x：保持当前偏右视口中心继续按比例放大定位
    const panned = computeCenteredZoomScroll(
      {
        zoom: 1.5,
        zoomFactor: 1.5,
        scrollWidth: 1168,
        scrollHeight: 1572,
        scrollLeft: 284, // 中心右边 100px
        scrollTop: 213,
        clientWidth: 800,
        clientHeight: 900,
        padTop: 24,
        padBottom: 48
      },
      {
        ...viewport,
        zoomFactor: 1.8,
        zoom: 1.8,
        scrollWidth: 1388.8,
        scrollHeight: 1872,
        clientWidth: 800,
        clientHeight: 900,
        padTop: 24,
        padBottom: 48
      }
    )
    // newOffset = 100 * (1.8 / 1.5) = 120 => 1388.8 / 2 + 120 - 400 = 414.4
    expect(panned.scrollLeft).toBeCloseTo(414.4, 5)

    // 缩小回 1.0x 时自动钳制到 0
    const reset = computeCenteredZoomScroll(
      {
        zoom: 1.5,
        zoomFactor: 1.5,
        scrollWidth: 1168,
        scrollHeight: 1572,
        scrollLeft: 184,
        scrollTop: 213,
        clientWidth: 800,
        clientHeight: 900,
        padTop: 24,
        padBottom: 48
      },
      {
        ...viewport,
        zoomFactor: 1,
        zoom: 1,
        scrollWidth: 800,
        scrollHeight: 1072,
        clientWidth: 800,
        clientHeight: 900,
        padTop: 24,
        padBottom: 48
      }
    )
    expect(reset.scrollLeft).toBe(0)
    expect(reset.scrollTop).toBeCloseTo(0, 5)
  })

  it('Alt + 滚轮与 Alt+-/+ 按更细腻的尺度左右平移', () => {
    expect(PREVIEW_PAN_STEP).toBe(60)
    expect(computeAltWheelPanDelta({ deltaX: 0, deltaY: 120, deltaMode: 0 }, 800)).toBe(60)
    expect(computeAltWheelPanDelta({ deltaX: 0, deltaY: -120, deltaMode: 0 }, 800)).toBe(-60)
    expect(computeAltWheelPanDelta({ deltaX: 0, deltaY: 3, deltaMode: 1 }, 800)).toBe(48)
    expect(computeAltWheelPanDelta({ deltaX: 60, deltaY: 10, deltaMode: 0 }, 800)).toBe(30)
  })
})
