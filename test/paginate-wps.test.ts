import { describe, expect, it } from 'vitest'
import { paginate, type MeasuredParagraph } from '@core/document/paginate'

/** 高 h（含段前 before、段后 after）的段落 */
const para = (h: number, before: number, after: number, extra: Partial<MeasuredParagraph> = {}): MeasuredParagraph => ({
  height: h,
  spaceBefore: before,
  spaceAfter: after,
  keepLines: true,
  ...extra
})
const WPS = { collapseSpacing: true, suppressSpaceBeforeAtPageTop: true }

describe('分页：WPS 的段距规则', () => {
  it('默认（Word）段后、段前相加：100 的页面放三段，第四段换页', () => {
    // 每段：段前 8 + 内容 20 + 段后 6 = 34；相加时三段 34 * 3 - 6 = 96，四段 136 - 6 = 130 > 100
    const items = [para(34, 8, 6), para(34, 8, 6), para(34, 8, 6), para(34, 8, 6)]
    expect(paginate(items, 100).map((p) => p.length)).toEqual([3, 1])
    // 段距合并时四段：34 + 28 * 3 - 6 = 112，仍放不下；页面 112 时放得下
    expect(paginate(items, 112, { collapseSpacing: true }).map((p) => p.length)).toEqual([4])
  })

  it('段距取较大者：相邻两段之间只算 8，不算 6 + 8', () => {
    const items = [para(34, 8, 6), para(34, 8, 6), para(34, 8, 6)]
    // 合并后：34 + (34 - 6) + (34 - 6) - 6（最后一段段后可超出页底）= 84 ≤ 90
    const pages = paginate(items, 90, { collapseSpacing: true })
    expect(pages).toHaveLength(1)
    expect(pages[0]!.map((s) => s.pullUp ?? 0)).toEqual([0, 6, 6])
    // 不合并时放不下
    expect(paginate(items, 90)).toHaveLength(2)
  })

  it('自动换页后页顶第一段不计段前；第 1 页开头照常计入', () => {
    const items = [para(60, 10, 0), para(50, 10, 0)]
    const pages = paginate(items, 60, WPS)
    expect(pages).toHaveLength(2)
    expect(pages[0]![0]!.pullUp).toBeUndefined()
    expect(pages[1]![0]).toEqual({ index: 1, from: 0, pullUp: 10 })
  })

  it('页顶省去段前后刚好放得下的一组“与下段同页”段落不会再被推到下一页', () => {
    // 第 2 页：题干 (8 + 30 + 6) + 选项 (6 + 14 + 6)；页顶省去 8，选项与题干之间合并为 6
    const items = [para(100, 0, 0), para(44, 8, 6, { keepNext: true }), para(26, 6, 6)]
    const pages = paginate(items, 64, WPS)
    expect(pages.map((p) => p.map((s) => s.index))).toEqual([[0], [1, 2]])
  })

  it('按行拆分的段落：段距合并省出的空间也算进可用高度', () => {
    const lines = { keepLines: false, lineBreaks: [20, 34, 48, 62], minLines: 1 }
    const items = [para(40, 0, 6), para(80, 6, 0, lines)]
    // 第 1 段占 40（段后 6 与第 2 段段前 6 合并），第 2 段从 40 起：上移 6 后可用 60 - 40 + 6 = 26，放得下第一条分界线 20
    const pages = paginate(items, 60, WPS)
    expect(pages[0]![1]).toEqual({ index: 1, from: 0, to: 20, pullUp: 6 })
  })

  it('按需行测（getLineBreaks）：与急切传入一致、不跨页段不调用、多页拆分仅调用一次且不修改入参', () => {
    let calls0 = 0
    let calls1 = 0
    let calls2 = 0
    const frozenLazy: MeasuredParagraph[] = Object.freeze([
      Object.freeze(para(30, 0, 0, { keepLines: false, getLineBreaks: () => { calls0 += 1; return [15] } })),
      Object.freeze(
        para(130, 0, 0, {
          keepLines: false,
          minLines: 1,
          getLineBreaks: () => {
            calls1 += 1
            return [20, 45, 70, 95, 115]
          }
        })
      ),
      Object.freeze(para(20, 0, 0, { keepLines: false, getLineBreaks: () => { calls2 += 1; return [10] } }))
    ]) as MeasuredParagraph[]

    const eager: MeasuredParagraph[] = [
      para(30, 0, 0, { keepLines: false, lineBreaks: [15] }),
      para(130, 0, 0, { keepLines: false, minLines: 1, lineBreaks: [20, 45, 70, 95, 115] }),
      para(20, 0, 0, { keepLines: false, lineBreaks: [10] })
    ]

    const lazyPages = paginate(frozenLazy, 60, WPS)
    expect(lazyPages).toEqual(paginate(eager, 60, WPS))
    expect(calls0).toBe(0)
    expect(calls1).toBe(1)
    expect(calls2).toBe(0)
    expect(frozenLazy[1]!.lineBreaks).toBeUndefined()
  })
})
