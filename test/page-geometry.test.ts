import { readFileSync } from 'node:fs'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import {
  bodyBottomTwip,
  FOOTER_DISTANCE_TWIP,
  HEADER_DISTANCE_TWIP,
  HEADER_FONT_NAME,
  HEADER_PHONE_BOLD,
  HEADER_PHONE_COLOR,
  HEADER_PHONE_FONT_NAME,
  HEADER_PHONE_SIZE_HALF_PT,
  HEADER_SIZE_HALF_PT,
  HEADER_TAB_CENTER_TWIP,
  HEADER_TAB_RIGHT_TWIP
} from '@core/document/header'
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

  it('页眉字体、字号、加粗、颜色及制表位与模板 header1.xml 一致', async () => {
    const zip = await JSZip.loadAsync(readFileSync('resources/templates/physics-default/template.docx'))
    const headerXml = await zip.file('word/header1.xml')!.async('string')
    const paras = headerXml.match(/<w:p[\s>][\s\S]*?<\/w:p>/g) ?? []
    const textPara = paras.find((p) => p.includes('{{phone}}'))!
    expect(textPara).toBeDefined()

    const centerTab = Number(/<w:tab w:val="center" w:pos="(\d+)"\/>/.exec(textPara)?.[1])
    const rightTab = Number(/<w:tab w:val="right" w:pos="(\d+)"\/>/.exec(textPara)?.[1])
    expect(centerTab).toBe(HEADER_TAB_CENTER_TWIP)
    expect(rightTab).toBe(HEADER_TAB_RIGHT_TWIP)
    expect(HEADER_TAB_CENTER_TWIP * 2).toBe(HEADER_TAB_RIGHT_TWIP)

    const findRun = (placeholder: string): string => {
      const runs = textPara.match(/<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g) ?? []
      const run = runs.find((r) => r.includes(placeholder))
      expect(run, `header1.xml 缺少 ${placeholder}`).toBeDefined()
      return run!
    }

    for (const placeholder of ['{{headerLeft}}', '{{headerRight}}']) {
      const run = findRun(placeholder)
      expect(/w:ascii="([^"]+)"/.exec(run)?.[1]).toBe(HEADER_FONT_NAME)
      expect(/w:eastAsia="([^"]+)"/.exec(run)?.[1]).toBe(HEADER_FONT_NAME)
      expect(Number(/<w:sz w:val="(\d+)"\/>/.exec(run)?.[1])).toBe(HEADER_SIZE_HALF_PT)
    }

    const phoneRun = findRun('{{phone}}')
    expect(/w:ascii="([^"]+)"/.exec(phoneRun)?.[1]).toBe(HEADER_PHONE_FONT_NAME)
    expect(/w:eastAsia="([^"]+)"/.exec(phoneRun)?.[1]).toBe(HEADER_PHONE_FONT_NAME)
    expect(Number(/<w:sz w:val="(\d+)"\/>/.exec(phoneRun)?.[1])).toBe(HEADER_PHONE_SIZE_HALF_PT)
    expect(/<w:b\b/.test(phoneRun)).toBe(HEADER_PHONE_BOLD)
    expect(/<w:color w:val="([0-9A-Fa-f]{6})"\/>/.exec(phoneRun)?.[1]?.toUpperCase()).toBe(HEADER_PHONE_COLOR)
  })
})
