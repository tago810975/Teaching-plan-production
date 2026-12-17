import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { readDocx } from '@core/import/docx-reader'
import { drawingToSvg, isPlainTextBox, isShapeDrawing } from '@core/import/drawing-svg'
import { parseXml, type Element } from '@core/xml/dom'

const NSDECL =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
  'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" ' +
  'xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup" ' +
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'

const gd = (inner: string): Element => parseXml(`<a:graphicData ${NSDECL}>${inner}</a:graphicData>`).documentElement as Element

const wsp = (spPr: string, extra = ''): string => `<wps:wsp><wps:spPr>${spPr}</wps:spPr>${extra}</wps:wsp>`
const xfrm = (x: number, y: number, cx: number, cy: number, attrs = ''): string =>
  `<a:xfrm${attrs}><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`
const line = '<a:ln w="9525"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill><a:tailEnd type="triangle"/></a:ln>'

describe('形状示意图 → SVG', () => {
  it('Word 变压器保留空心铁芯，绕组直线继承主题线宽并与旋转的弯头等粗', async () => {
    const zip = new JSZip()
    zip.file('word/_rels/document.xml.rels',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId7" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/custom.xml"/></Relationships>')
    zip.file('word/theme/custom.xml',
      `<a:theme ${NSDECL}><a:themeElements><a:fmtScheme><a:lnStyleLst>` +
      '<a:ln w="6350" cap="flat"/><a:ln w="12700" cap="sq"/></a:lnStyleLst></a:fmtScheme></a:themeElements></a:theme>')
    const ref = (index: number) => `<wps:style><a:lnRef idx="${index}"/></wps:style>`
    const core = wsp(xfrm(0, 0, 500000, 600000) +
      '<a:prstGeom prst="frame"><a:avLst><a:gd name="adj1" fmla="val 12000"/></a:avLst></a:prstGeom>' +
      '<a:solidFill><a:schemeClr val="bg1"><a:lumMod val="95000"/></a:schemeClr></a:solidFill>', ref(2))
    const wire = wsp(xfrm(0, 100000, 60000, 0) +
      '<a:prstGeom prst="line"/><a:ln><a:solidFill><a:schemeClr val="tx1"/></a:solidFill></a:ln>', ref(1))
    const bend = wsp(xfrm(50000, 70000, 40000, 20000, ' rot="5400000"') +
      '<a:custGeom><a:pathLst><a:path w="4" h="2"><a:moveTo><a:pt x="4" y="2"/></a:moveTo>' +
      '<a:cubicBezTo><a:pt x="4" y="0"/><a:pt x="0" y="0"/><a:pt x="0" y="2"/></a:cubicBezTo>' +
      '</a:path></a:pathLst></a:custGeom><a:ln w="6350" cap="flat"/>', ref(2))
    zip.file('word/document.xml',
      `<w:document ${NSDECL} xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">` +
      '<w:body><w:p><w:r><w:drawing><wp:inline><wp:extent cx="500000" cy="600000"/><a:graphic><a:graphicData>' +
      '<wpg:wgp><wpg:grpSpPr><a:xfrm><a:ext cx="500000" cy="600000"/><a:chExt cx="500000" cy="600000"/></a:xfrm></wpg:grpSpPr>' +
      core + wire + bend + '</wpg:wgp></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p></w:body></w:document>')
    const { assets } = await readDocx(await zip.generateAsync({ type: 'uint8array' }))
    const svg = new TextDecoder().decode(Object.values(assets)[0]!.data)
    expect(svg).toContain('M60000 60000H440000V540000H60000Z" fill="#f2f2f2" fill-rule="evenodd"')
    expect(svg).toContain('stroke-width="12700" stroke-linecap="square"')
    expect(svg).toContain('M0 0L60000 0')
    expect(svg).toContain('rotate(90 20000 10000)')
    expect(svg).toContain('M40000 20000C40000 0 0 0 0 20000')
    expect(svg.match(/stroke-width="6350" stroke-linecap="butt"/g)).toHaveLength(2)
  })

  it('找不到主题线条样式时仍能显示绕组连接线', () => {
    const wire = wsp(xfrm(0, 0, 1000, 0) + '<a:prstGeom prst="line"/><a:ln/>', '<wps:style><a:lnRef idx="1"/></wps:style>')
    expect(drawingToSvg(gd(wire), 1000, 100, () => undefined)!.svg).toContain('stroke-width="9525"')
  })

  it('带箭头的直线：红色描边并带线端箭头', () => {
    const svg = drawingToSvg(gd(wsp(`${xfrm(0, 0, 1000, 0)}<a:prstGeom prst="straightConnector1"/>${line}`)), 1000, 100, () => undefined)!
    expect(svg.svg).toContain('stroke="#FF0000"')
    expect(svg.svg).toMatch(/marker-end="url\(#m-triangle/)
    expect(svg.svg).toContain('<marker')
  })

  it('组合：子坐标换算到 1:1 EMU，不通过外层 scale 放大描边、箭头与文字', () => {
    const group =
      `<wpg:wgp><wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="2000" cy="2000"/><a:chOff x="100" y="100"/><a:chExt cx="1000" cy="1000"/></a:xfrm></wpg:grpSpPr>` +
      wsp(`${xfrm(100, 100, 500, 500)}<a:prstGeom prst="ellipse"/><a:noFill/>${line}`) +
      `</wpg:wgp>`
    const svg = drawingToSvg(gd(group), 2000, 2000, () => undefined)!.svg
    expect(svg).not.toContain('scale(2 2)')
    expect(svg).toContain('<ellipse cx="500" cy="500" rx="500" ry="500"')
    expect(svg).toContain('stroke-width="9525"')
  })

  it('twips 坐标系子组合（scale=635）：矩形描边、箭头与文本框均按真实 EMU 渲染', () => {
    const txbx = '<wps:txbx><w:txbxContent><w:p><w:r><w:rPr><w:sz w:val="18"/></w:rPr><w:t>N</w:t></w:r></w:p></w:txbxContent></wps:txbx>'
    const group =
      `<wpg:wgp><wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="152400" cy="528320"/><a:chOff x="8475" y="8744"/><a:chExt cx="240" cy="832"/></a:xfrm></wpg:grpSpPr>` +
      wsp(`${xfrm(8475, 8744, 240, 832)}<a:prstGeom prst="rect"/><a:noFill/>${line}`, txbx) +
      `</wpg:wgp>`
    const svg = drawingToSvg(gd(group), 152400, 528320, () => undefined)!.svg
    expect(svg).not.toContain('scale(635')
    expect(svg).toContain('<rect x="0" y="0" width="152400" height="528320"')
    expect(svg).toContain('stroke-width="9525"')
    expect(svg).toContain('<tspan font-size="9">N</tspan>')
  })

  it('水平或竖直自定义路径（一维尺寸为 0）不会产生 NaN 坐标', () => {
    const cust =
      '<a:custGeom><a:pathLst><a:path h="251396"><a:moveTo><a:pt x="0" y="0"/></a:moveTo><a:lnTo><a:pt x="0" y="251396"/></a:lnTo></a:path></a:pathLst></a:custGeom>'
    const svg = drawingToSvg(gd(wsp(`${xfrm(0, 0, 0, 251396)}${cust}${line}`)), 100000, 251396, () => undefined)!.svg
    expect(svg).not.toContain('NaN')
    expect(svg).toContain('d="M0 0L0 251396"')
  })

  it('支持 grpFill、sysClr 以及常见物理预设形状（灯泡/圆叉、圆柱体、肘形线）', () => {
    const group =
      `<wpg:wgp><wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1000" cy="1000"/><a:chOff x="0" y="0"/><a:chExt cx="1000" cy="1000"/></a:xfrm><a:noFill/></wpg:grpSpPr>` +
      wsp(`${xfrm(0, 0, 100, 100)}<a:prstGeom prst="flowChartSummingJunction"/><a:grpFill/>${line}`) +
      wsp(`${xfrm(200, 0, 200, 400)}<a:prstGeom prst="can"/><a:solidFill><a:sysClr val="window" lastClr="FFFFFF"/></a:solidFill>${line}`) +
      wsp(`${xfrm(500, 0, 300, 200)}<a:prstGeom prst="bentConnector3"/>${line}`) +
      `</wpg:wgp>`
    const svg = drawingToSvg(gd(group), 1000, 1000, () => undefined)!.svg
    expect(svg).toContain('<ellipse cx="50" cy="50" rx="50" ry="50" fill="none"')
    expect(svg).toContain('fill="#FFFFFF"')
    expect(svg).toContain('d="M0 0L150 0L150 200L300 200"')
  })

  it('组合自身的旋转与翻转：按组外框中心变换，不丢失电感/元件方向', () => {
    const inner = (attrs: string) =>
      `<wpg:wgp><wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1000" cy="1000"/><a:chOff x="0" y="0"/><a:chExt cx="1000" cy="1000"/></a:xfrm></wpg:grpSpPr>` +
      `<wpg:grpSp><wpg:grpSpPr><a:xfrm${attrs}><a:off x="100" y="200"/><a:ext cx="400" cy="100"/><a:chOff x="100" y="200"/><a:chExt cx="400" cy="100"/></a:xfrm></wpg:grpSpPr>` +
      wsp(`${xfrm(100, 200, 400, 100)}<a:prstGeom prst="line"/>${line}`) +
      `</wpg:grpSp></wpg:wgp>`

    const rot90 = drawingToSvg(gd(inner(' rot="5400000"')), 1000, 1000, () => undefined)!.svg
    expect(rot90).toContain('translate(100 200) rotate(90 200 50)')

    const rot270 = drawingToSvg(gd(inner(' rot="16200000"')), 1000, 1000, () => undefined)!.svg
    expect(rot270).toContain('translate(100 200) rotate(270 200 50)')

    const flipped = drawingToSvg(gd(inner(' flipH="1" flipV="1"')), 1000, 1000, () => undefined)!.svg
    expect(flipped).toContain('translate(100 200) translate(200 50) scale(-1 -1) translate(-200 -50)')
  })

  it('旋转与翻转', () => {
    const svg = drawingToSvg(gd(wsp(`${xfrm(0, 0, 100, 50, ' rot="5400000" flipH="1"')}<a:prstGeom prst="rect"/>${line}`)), 100, 50, () => undefined)!.svg
    expect(svg).toContain('rotate(90 50 25)')
    expect(svg).toContain('scale(-1 1)')
  })

  it('文本框标注：斜体与下标，字号以磅书写', () => {
    const txbx =
      '<wps:txbx><w:txbxContent><w:p><w:r><w:rPr><w:i/><w:sz w:val="18"/></w:rPr><w:t>B</w:t></w:r>' +
      '<w:r><w:rPr><w:vertAlign w:val="subscript"/><w:sz w:val="18"/></w:rPr><w:t>1</w:t></w:r></w:p></w:txbxContent></wps:txbx>'
    const svg = drawingToSvg(gd(wsp(`${xfrm(0, 0, 300000, 200000)}<a:prstGeom prst="rect"/>${line}`, txbx)), 300000, 200000, () => undefined)!.svg
    expect(svg).toContain('<tspan font-size="9" font-style="italic">B</tspan>')
    expect(svg).toMatch(/<tspan font-size="5\.85" baseline-shift="-1\.8">1<\/tspan>/)
    expect(svg).toContain('transform="scale(12700)"')
  })

  it('识别可渲染的形状；纯文本框与成段文字框按文字导入', () => {
    const shape = gd(wsp(`${xfrm(0, 0, 10, 10)}<a:prstGeom prst="rect"/>${line}`))
    expect(isShapeDrawing(shape)).toBe(true)
    expect(isPlainTextBox(shape)).toBe(false)
    const textFrame = gd(
      wsp(`${xfrm(0, 0, 10, 10)}<a:prstGeom prst="rect"/>${line}`, '<wps:txbx><w:txbxContent><w:p><w:r><w:t>这是一段很长的知识点说明文字内容</w:t></w:r></w:p></w:txbxContent></wps:txbx>')
    )
    expect(isPlainTextBox(textFrame)).toBe(true)
    const noBorder = gd(
      wsp(`${xfrm(0, 0, 10, 10)}<a:prstGeom prst="rect"/><a:noFill/><a:ln><a:noFill/></a:ln>`, '<wps:txbx><w:txbxContent><w:p><w:r><w:t>B</w:t></w:r></w:p></w:txbxContent></wps:txbx>')
    )
    expect(isPlainTextBox(noBorder)).toBe(true)
  })

  it('文本框中的文字按框的宽度折行（汉字可在任意处断开，英文单词不拆开，句末标点不放在行首）', () => {
    // 框宽 31.2 磅，左右边距各 7.2 磅，可用 16.8 磅：9 磅的汉字每行只放得下一个（与 Word 相同）
    const txbx = '<wps:txbx><w:txbxContent><w:p><w:r><w:rPr><w:sz w:val="18"/></w:rPr><w:t>高频交流电源</w:t></w:r></w:p></w:txbxContent></wps:txbx>'
    const svg = drawingToSvg(gd(wsp(`${xfrm(0, 0, 396240, 1008000)}<a:prstGeom prst="rect"/><a:noFill/><a:ln><a:noFill/></a:ln>`, txbx)), 396240, 1008000, () => undefined)!.svg
    expect([...svg.matchAll(/<tspan[^>]*>([^<]*)<\/tspan>/g)].map((m) => m[1])).toEqual(['高', '频', '交', '流', '电', '源'])
  })

  it('wrapRuns：英文单词与短标注不拆开，标点跟在上一行末尾', async () => {
    const { wrapRuns } = await import('@core/import/drawing-svg')
    const run = (text: string) => ({ text, size: 18, o: {} })
    const lines = (text: string, width: number) => wrapRuns([run(text)], width).map((l) => l.map((r) => r.text).join(''))
    expect(lines('ωt', 3)).toEqual(['ωt'])
    expect(lines('磁感线。', 27)).toEqual(['磁感线。'])
    expect(lines('电流 I = 2 A', 30)).toEqual(['电流 I', '= 2 A'])
  })

  it('不折行（wrap="none"）与竖排文本框', () => {
    const txbx = '<wps:txbx><w:txbxContent><w:p><w:r><w:t>高频交流电源</w:t></w:r></w:p></w:txbxContent></wps:txbx>'
    const shapeXml = `${xfrm(0, 0, 396240, 1008000)}<a:prstGeom prst="rect"/>${line}`
    const noWrap = drawingToSvg(gd(wsp(shapeXml, txbx + '<wps:bodyPr wrap="none"/>')), 396240, 1008000, () => undefined)!.svg
    expect(noWrap).toContain('>高频交流电源</tspan>')
    const vertical = drawingToSvg(gd(wsp(shapeXml, txbx + '<wps:bodyPr vert="eaVert"/>')), 396240, 1008000, () => undefined)!.svg
    expect(vertical).toContain('writing-mode="vertical-rl"')
  })
})
