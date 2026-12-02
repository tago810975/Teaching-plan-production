import { describe, expect, it } from 'vitest'
import { applyLatinFontStyles, latinFontOmml, splitEastAsianPunct } from '@core/export/latin-font'
import { uprightOmml } from '@core/export/math-marks'

const runs = (omml: string): string[] => [...omml.matchAll(/<m:r>[\s\S]*?<\/m:r>/g)].map((m) => m[0])
const text = (run: string): string => /<m:t[^>]*>([\s\S]*?)<\/m:t>/.exec(run)![1]!

describe('英文、数字用 Times New Roman：样式', () => {
  it('西文字体与西文主题字体改为 Times New Roman，东亚字体不变', () => {
    const xml =
      '<w:styles><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:asciiTheme="minorHAnsi" w:hAnsiTheme="minorHAnsi" w:eastAsiaTheme="minorEastAsia" w:cstheme="minorBidi"/></w:rPr></w:rPrDefault></w:docDefaults>' +
      '<w:style w:styleId="10"><w:rPr><w:rFonts w:ascii="宋体" w:hAnsi="宋体" w:eastAsia="宋体" w:cs="宋体"/></w:rPr></w:style></w:styles>'
    const out = applyLatinFontStyles(xml)
    expect(out).not.toMatch(/asciiTheme|hAnsiTheme/)
    expect(out).toContain('<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsiaTheme="minorEastAsia" w:cstheme="minorBidi"/>')
    expect(out).toContain('<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="宋体" w:cs="宋体"/>')
  })

  it('文档默认没有字体时补上', () => {
    const out = applyLatinFontStyles('<w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="21"/></w:rPr></w:rPrDefault></w:docDefaults>')
    expect(out).toContain('<w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="21"/></w:rPr>')
    expect(applyLatinFontStyles('<w:docDefaults><w:rPrDefault/></w:docDefaults>')).toContain('w:ascii="Times New Roman"')
  })
})

describe('英文、数字用 Times New Roman：中文标点', () => {
  it('弯引号、省略号、破折号单独成段', () => {
    expect(splitEastAsianPunct('“以磁石磨针锋”——沈括…')).toEqual([
      { text: '“', eastAsia: true },
      { text: '以磁石磨针锋', eastAsia: false },
      { text: '”——', eastAsia: true },
      { text: '沈括', eastAsia: false },
      { text: '…', eastAsia: true }
    ])
    expect(splitEastAsianPunct('B = 0.5 T')).toEqual([{ text: 'B = 0.5 T', eastAsia: false }])
  })
})

describe('英文、数字用 Times New Roman：公式', () => {
  it('字母、数字改为普通文字（Times New Roman），运算符不变；正体时字母不加斜体', () => {
    const omml = uprightOmml('<m:oMath><m:r><m:t>qE=2qvB</m:t></m:r></m:oMath>')
    const out = runs(latinFontOmml(omml))
    expect(out.map(text)).toEqual(['qE', '=', '2', 'qvB'])
    expect(out[0]).toContain('<m:nor/>')
    expect(out[0]).toContain('w:ascii="Times New Roman"')
    expect(out[0]).not.toContain('<w:i/>')
    expect(out[1]).toContain('<m:sty m:val="p"/>')
    expect(out[1]).not.toContain('<m:nor/>')
  })

  it('斜体（未指定 m:sty）时拉丁字母、小写希腊字母加 w:i；数字、大写希腊字母正体', () => {
    const out = runs(latinFontOmml('<m:oMath><m:r><m:t>ΔΦ1μ</m:t></m:r></m:oMath>'))
    expect(out.map(text)).toEqual(['ΔΦ', '1', 'μ'])
    expect(out[0]).not.toContain('<w:i/>')
    expect(out[1]).not.toContain('<w:i/>')
    expect(out[2]).toContain('<w:i/>')
  })

  it('粗体保留；XML 转义正确；花体、纯运算符不改', () => {
    const bold = runs(latinFontOmml('<m:oMath><m:r><m:rPr><m:sty m:val="b"/></m:rPr><m:t>F&lt;2</m:t></m:r></m:oMath>'))
    expect(bold.map(text)).toEqual(['F', '&lt;', '2'])
    expect(bold[0]).toContain('<w:b/>')
    const script = '<m:oMath><m:r><m:rPr><m:scr m:val="script"/></m:rPr><m:t>L</m:t></m:r><m:r><m:t>+</m:t></m:r></m:oMath>'
    expect(latinFontOmml(script)).toBe(script)
  })

  it('重复处理结果不变（已是 Times New Roman 普通文字的保持原样）', () => {
    const once = latinFontOmml('<m:oMath><m:r><m:t>v0</m:t></m:r></m:oMath>')
    expect(latinFontOmml(once)).toBe(once)
  })
})

describe('预览：公式中单个字母标记为斜体候选', () => {
  it('单个拉丁字母、小写希腊字母加类名；多字母、大写希腊字母、已指定 mathvariant 的不变', async () => {
    const { markItalicLetters } = await import('@core/math/mathml-italic')
    const out = markItalicLetters('<mi>q</mi><mi>μ</mi><mi>Δ</mi><mi>rad</mi><mi mathvariant="normal">N</mi>')
    expect(out).toBe('<mi class="tp-it">q</mi><mi class="tp-it">μ</mi><mi>Δ</mi><mi>rad</mi><mi mathvariant="normal">N</mi>')
  })
})
