import { readFileSync } from 'node:fs'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { bodyBottomTwip, FOOTER_DISTANCE_TWIP, HEADER_DISTANCE_TWIP } from '@core/document/header'
import { A4_PAGE } from '@core/document/units'

describe('页面正文区与模板一致', () => {
  it('页眉、页脚距页边与模板 template.docx 的 pgMar 相同', async () => {
    const zip = await JSZip.loadAsync(readFileSync('resources/templates/physics-default/template.docx'))
    const doc = await zip.file('word/document.xml')!.async('string')
    const pgMar = /<w:pgMar [^>]*\/>/.exec(doc)![0]
    const attr = (name: string): number => Number(new RegExp(`w:${name}="(\\d+)"`).exec(pgMar)![1])
    expect(attr('header')).toBe(HEADER_DISTANCE_TWIP)
    expect(attr('footer')).toBe(FOOTER_DISTANCE_TWIP)
    expect(attr('bottom')).toBe(A4_PAGE.marginBottomTwip)
  })

  it('页脚高过下页边距时，正文底边按页脚上沿计算（Word 会把正文往上提）', () => {
    expect(bodyBottomTwip(A4_PAGE)).toBeGreaterThan(A4_PAGE.marginBottomTwip)
    expect(bodyBottomTwip(A4_PAGE)).toBe(FOOTER_DISTANCE_TWIP + Math.round(9 * 1.3 * 20))
  })

  it('页脚低于下页边距时，正文底边仍是下页边距', () => {
    expect(bodyBottomTwip({ ...A4_PAGE, marginBottomTwip: 2000 } as unknown as typeof A4_PAGE)).toBe(2000)
  })
})
