import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { detectFigures, padBox, snapBox, snapToFigure, sortReading, trimBottomLabel, type Box, type Pixels } from '@core/import/figure-detect'
import { readPng } from './helpers/png'

const DIR = 'test/fixtures/figure-detect'
const expected = JSON.parse(readFileSync(`${DIR}/expected.json`, 'utf8')) as Record<string, { textHeight: number; boxes: number[][] }>
const iou = (a: Box, b: Box): number => {
  const x0 = Math.max(a.x, b.x)
  const y0 = Math.max(a.y, b.y)
  const x1 = Math.min(a.x + a.w, b.x + b.w)
  const y1 = Math.min(a.y + a.h, b.y + b.h)
  const inter = Math.max(0, x1 - x0) * Math.max(0, y1 - y0)
  return inter / (a.w * a.h + b.w * b.h - inter)
}

describe('插图自动检测（用户提供的常用题目图片；预期结果来自 tools/figure-detect-prototype.py）', () => {
  for (const [name, exp] of Object.entries(expected)) {
    it(`${name}：${exp.boxes.length} 张插图，位置与原型一致`, () => {
      const r = detectFigures(readPng(`${DIR}/${name}.png`))
      expect(r.textHeight).toBeCloseTo(exp.textHeight, 0)
      expect(r.columnSplits).toEqual([])
      expect(r.boxes).toHaveLength(exp.boxes.length)
      r.boxes.forEach((b, k) => {
        const [x, y, w, h] = exp.boxes[k]!
        expect(iou(b, { x: x!, y: y!, w: w!, h: h! })).toBeGreaterThan(0.9)
      })
    }, 30000)
  }
})

describe('收紧与去掉选项字母', () => {
  // 白底上画：一个 40×30 的方框（图），下方隔 8 像素一个 8×10 的小块（字母“A.”）
  const W = 120
  const H = 100
  const img = { data: new Uint8Array(W * H * 4).fill(255), width: W, height: H }
  const dot = (x: number, y: number): void => {
    img.data.fill(0, (y * W + x) * 4, (y * W + x) * 4 + 3)
  }
  for (let x = 30; x < 70; x++) {
    dot(x, 20)
    dot(x, 49)
  }
  for (let y = 20; y < 50; y++) {
    dot(30, y)
    dot(69, y)
  }
  for (let y = 58; y < 68; y++) for (let x = 46; x < 54; x++) dot(x, y)

  it('随手拖的大框收紧到墨迹边缘', () => {
    expect(snapBox(img, { x: 5, y: 5, w: 100, h: 90 }, 0)).toEqual({ x: 30, y: 20, w: 40, h: 48 })
  })

  it('选项图去掉底部单独的字母；底部不是单独小块时不变', () => {
    const b = trimBottomLabel(img, { x: 30, y: 20, w: 40, h: 48 }, 10)
    expect(b.y + b.h).toBeLessThanOrEqual(52)
    expect(b.y + b.h).toBeGreaterThanOrEqual(50)
    expect(trimBottomLabel(img, { x: 30, y: 20, w: 40, h: 30 }, 10)).toEqual({ x: 30, y: 20, w: 40, h: 30 })
  })
})

describe('随手拖的框收紧到插图（不含框进来的图注、文字）', () => {
  it('练习册：各种拖法（比图大一圈、切过图注、包住图注）收紧后都与自动找到的框一致', () => {
    const img = readPng(`${DIR}/练习册-查漏补缺.png`)
    const r = detectFigures(img)
    for (const k of [0, 4, 5]) {
      const fig = r.boxes[k]!
      for (const [dx, dt, db] of [[30, 15, 8], [30, 15, 18], [30, 15, 28], [40, 25, 45], [10, 5, 5]] as const) {
        const snapped = snapToFigure(img, { x: fig.x - dx, y: fig.y - dt, w: fig.w + 2 * dx, h: fig.h + dt + db }, r.pieces, 0)
        expect(iou(snapped, fig)).toBeGreaterThan(0.9)
      }
    }
  }, 30000)

  it('框住的是文字（没有插图候选块）时收紧到墨迹边缘', () => {
    const img = readPng(`${DIR}/练习册-查漏补缺.png`)
    const r = detectFigures(img)
    const s = snapToFigure(img, { x: 40, y: 0, w: 300, h: 30 }, r.pieces, 0)
    expect(s.h).toBeLessThanOrEqual(30)
  }, 30000)
})

describe('框四周留白', () => {
  it('四周各放宽约半个字高（至少 4 像素），不超出图片', () => {
    expect(padBox({ x: 100, y: 50, w: 200, h: 80 }, 16, 1000, 800)).toEqual({ x: 92, y: 42, w: 216, h: 96 })
    expect(padBox({ x: 2, y: 1, w: 50, h: 30 }, 4, 54, 33)).toEqual({ x: 0, y: 0, w: 54, h: 33 })
  })
})

describe('左右双栏版式自动分栏与阅读顺序编号', () => {
  function blankCanvas(width: number, height: number): Pixels {
    return { data: new Uint8Array(width * height * 4).fill(255), width, height }
  }
  function darkRect(img: Pixels, x0: number, y0: number, w: number, h: number): void {
    const { data, width, height } = img
    for (let y = Math.max(0, y0); y < Math.min(height, y0 + h); y++) {
      for (let x = Math.max(0, x0); x < Math.min(width, x0 + w); x++) {
        const i = (y * width + x) * 4
        data[i] = 20
        data[i + 1] = 20
        data[i + 2] = 20
      }
    }
  }
  /** 画一行由若干“汉字方框”组成的合成文字行（字高 14、字宽 10、间距 4） */
  function drawTextLine(img: Pixels, x: number, y: number, chars: number): void {
    for (let k = 0; k < chars; k++) {
      const cx = x + k * 14
      darkRect(img, cx, y, 10, 2)
      darkRect(img, cx, y + 12, 10, 2)
      darkRect(img, cx, y, 2, 14)
      darkRect(img, cx + 8, y, 2, 14)
    }
  }
  /** 画一个带内部斜线的空心图框，模拟电路/图像插图 */
  function drawFigure(img: Pixels, x: number, y: number, w: number, h: number): void {
    darkRect(img, x, y, w, 2)
    darkRect(img, x, y + h - 2, w, 2)
    darkRect(img, x, y, 2, h)
    darkRect(img, x + w - 2, y, 2, h)
    const steps = Math.min(w, h) - 6
    for (let k = 0; k < steps; k++) {
      darkRect(img, x + 3 + k, y + 3 + Math.round((k / Math.max(1, steps)) * (h - 8)), 2, 2)
    }
  }

  it('双栏页面：自动检出栏缝、不跨栏误合并，并按“先左栏后右栏”编号', () => {
    const img = blankCanvas(800, 620)
    // 左栏（x: 40..360）：上部与底部各一幅图，穿插 8 行文字
    drawTextLine(img, 40, 40, 20)
    drawTextLine(img, 40, 70, 20)
    drawFigure(img, 80, 120, 140, 80) // 图 1（左栏上）
    drawTextLine(img, 40, 240, 20)
    drawTextLine(img, 40, 270, 20)
    drawTextLine(img, 40, 300, 20)
    drawTextLine(img, 40, 330, 20)
    drawFigure(img, 80, 400, 140, 80) // 图 2（左栏下）
    drawTextLine(img, 40, 520, 20)
    drawTextLine(img, 40, 550, 20)

    // 右栏（x: 440..760）：中上与中下各一幅图，注意 图 3 的 y(180) 低于图 1，但高于图 2(400)
    drawTextLine(img, 440, 40, 20)
    drawTextLine(img, 440, 70, 20)
    drawTextLine(img, 440, 100, 20)
    drawTextLine(img, 440, 130, 20)
    drawFigure(img, 480, 180, 140, 80) // 图 3（右栏上）
    drawTextLine(img, 440, 290, 20)
    drawTextLine(img, 440, 320, 20)
    drawFigure(img, 480, 370, 140, 80) // 图 4（右栏下）
    drawTextLine(img, 440, 500, 20)
    drawTextLine(img, 440, 530, 20)

    const r = detectFigures(img)
    expect(r.columnSplits).toHaveLength(1)
    expect(r.columnSplits[0]!).toBeGreaterThanOrEqual(360)
    expect(r.columnSplits[0]!).toBeLessThanOrEqual(440)
    expect(r.boxes).toHaveLength(4)
    // 顺序必须为：左栏上(80,120) → 左栏下(80,400) → 右栏上(480,180) → 右栏下(480,370)
    expect(r.boxes.map((b) => [Math.round(b.x / 100), Math.round(b.y / 10) * 10])).toEqual([
      [1, 120],
      [1, 400],
      [5, 180],
      [5, 370]
    ])

    // 手动切到单栏模式后，同一组框恢复按从上到下、从左到右编号
    const singleOrder = detectFigures(img, { layoutMode: 'single' })
    expect(singleOrder.columnSplits).toEqual([])
    expect(singleOrder.boxes.map((b) => Math.round(b.y / 10) * 10)).toEqual([120, 180, 370, 400])
  })

  it('含顶部通栏标题与中间竖直分割线的双栏页面仍正确分栏', () => {
    const img = blankCanvas(800, 620)
    // 顶部通栏标题行
    drawTextLine(img, 180, 20, 32)
    // 中间 2px 竖直分割线（x = 399..400, y = 60..580）
    darkRect(img, 399, 60, 2, 520)

    // 左栏与右栏正文与各一幅紧靠分割线的图
    drawTextLine(img, 40, 70, 20)
    drawTextLine(img, 40, 100, 20)
    drawFigure(img, 240, 150, 130, 75) // 靠近分割线左侧
    drawTextLine(img, 40, 260, 20)
    drawTextLine(img, 40, 290, 20)
    drawFigure(img, 80, 360, 130, 75)

    drawTextLine(img, 430, 70, 20)
    drawTextLine(img, 430, 100, 20)
    drawFigure(img, 425, 180, 130, 75) // 靠近分割线右侧（与左侧图距仅 55px，若不去线/不隔栏可能受影响）
    drawTextLine(img, 430, 290, 20)
    drawTextLine(img, 430, 320, 20)
    drawTextLine(img, 430, 350, 20)

    const r = detectFigures(img)
    expect(r.columnSplits).toHaveLength(1)
    expect(r.columnSplits[0]!).toBeGreaterThanOrEqual(370)
    expect(r.columnSplits[0]!).toBeLessThanOrEqual(425)
    expect(r.boxes).toHaveLength(3)
    // 左栏两幅在前，右栏一幅在后
    expect(r.boxes.every((b, idx) => (idx < 2 ? b.x < 390 : b.x > 410))).toBe(true)
  })

  it('单栏页面即使有两列文字选项或并排图，也不会误判为双栏', () => {
    const img = blankCanvas(800, 500)
    // 6 行跨栏全宽题干文字
    for (let k = 0; k < 6; k++) drawTextLine(img, 40, 30 + k * 35, 50)
    // 下方并排两幅图
    drawFigure(img, 80, 260, 140, 80)
    drawFigure(img, 500, 260, 140, 80)

    const r = detectFigures(img)
    expect(r.columnSplits).toEqual([])
    expect(r.boxes).toHaveLength(2)
    expect(r.boxes.map((b) => b.x)).toEqual([80, 500])
  })

  it('sortReading 支持分栏与跨栏大图混合排列', () => {
    const boxes: Box[] = [
      { x: 500, y: 120, w: 100, h: 60 }, // 右上
      { x: 100, y: 130, w: 100, h: 60 }, // 左上
      { x: 100, y: 260, w: 100, h: 60 }, // 左下
      { x: 150, y: 380, w: 500, h: 70 }, // 通栏大图
      { x: 500, y: 500, w: 100, h: 60 }, // 大图下方右栏
      { x: 100, y: 520, w: 100, h: 60 } // 大图下方左栏
    ]
    const sorted = sortReading(boxes, 16, [400])
    expect(sorted).toEqual([boxes[1], boxes[2], boxes[0], boxes[3], boxes[5], boxes[4]])
  })
})
