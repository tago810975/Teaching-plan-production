/**
 * 英文、数字统一用 Times New Roman（中文字体不变）：
 * - 正文：导出时把 styles.xml 中所有样式（含文档默认）的西文字体（ascii、hAnsi）设为 Times New Roman；
 * - 中文标点：弯引号、省略号、破折号在 Word 中属于“西文字体也可显示”的字符，西文字体换成
 *   Times New Roman 后会显示成窄小的英文样式。这些字符单独成段，标 w:hint="eastAsia"，仍用中文字体；
 * - 公式：Word / WPS 的公式字体必须是带数学排版表的字体（Cambria Math），Times New Roman 不行。
 *   把公式中的字母、数字拆成“普通文字”（m:nor）并指定 Times New Roman；运算符与分数线、根号等结构仍按公式排版。
 *   普通文字不会自动变斜体：字母按 m:sty 的规定加 w:i（正体设置下 m:sty 为 p，不加）。
 */
import { LATIN_FONT } from '../document/fonts'
import { sortRunProps } from './heading-styles'

// ---------------- 样式 ----------------

/** styles.xml：文档默认与所有样式的西文字体设为 Times New Roman */
export function applyLatinFontStyles(stylesXml: string, font: string = LATIN_FONT): string {
  // 文档默认（rPrDefault）没有 rFonts 时补上
  let xml = stylesXml.replace(/<w:rPrDefault>\s*<w:rPr>([\s\S]*?)<\/w:rPr>\s*<\/w:rPrDefault>/, (whole, inner: string) =>
    /<w:rFonts\b/.test(inner) ? whole : whole.replace('<w:rPr>', `<w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/>`)
  )
  xml = xml.replace(/<w:rPrDefault\s*\/>|<w:rPrDefault>\s*<\/w:rPrDefault>/, `<w:rPrDefault><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/></w:rPr></w:rPrDefault>`)
  // 所有 rFonts：去掉西文字体与西文主题字体（主题字体优先于具体字体名），写上 Times New Roman；东亚字体保持不变
  return xml.replace(/<w:rFonts\b([^>]*?)\/>/g, (_whole, attrs: string) => {
    const kept = attrs.replace(/\s*w:(ascii|hAnsi|asciiTheme|hAnsiTheme)="[^"]*"/g, '')
    return `<w:rFonts w:ascii="${font}" w:hAnsi="${font}"${kept}/>`
  })
}

// ---------------- 正文中的中文标点 ----------------

/** 西文字体换成 Times New Roman 后，仍应按中文字体显示的标点：‘ ’ “ ” … — */
export const EAST_ASIAN_PUNCT = /[‘-”…—]+/g

/** 把文字拆成若干段：中文标点段 eastAsia 为 true */
export function splitEastAsianPunct(text: string): Array<{ text: string; eastAsia: boolean }> {
  const out: Array<{ text: string; eastAsia: boolean }> = []
  let last = 0
  for (const m of text.matchAll(EAST_ASIAN_PUNCT)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index), eastAsia: false })
    out.push({ text: m[0], eastAsia: true })
    last = m.index + m[0].length
  }
  if (last < text.length) out.push({ text: text.slice(last), eastAsia: false })
  return out
}

// ---------------- 公式 ----------------

const LETTER = /[A-Za-zΑ-Ωα-ωϑϕϖϰϱϵ]/
/** 公式中按普通文字显示的片段：连续的字母，或数字（含小数点） */
const SEGMENT = /[A-Za-zΑ-Ωα-ωϑϕϖϰϱϵ]+|[0-9]+(?:\.[0-9]+)?/g
/** 数学斜体只用于拉丁字母与小写希腊字母（大写希腊字母照例用正体，与 Word 一致） */
const ITALIC_LETTER = /[A-Za-zα-ωϑϕϖϰϱϵ]/

const unescape = (s: string): string => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
const escape = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** 公式（OMML）中的字母、数字改用 Times New Roman（普通文字），其余（运算符、括号、中文）不变 */
export function latinFontOmml(omml: string, font: string = LATIN_FONT): string {
  return omml.replace(/<m:r>([\s\S]*?)<\/m:r>/g, (whole, inner: string) => {
    const mrPrMatch = /<m:rPr\s*\/>|<m:rPr>([\s\S]*?)<\/m:rPr>/.exec(inner)
    const mrPr = mrPrMatch?.[1] ?? ''
    // 手写体、花体等（m:scr）只有数学字体中有，保持原样
    if (/<m:scr\b/.test(mrPr)) return whole
    const texts = [...inner.matchAll(/<m:t\b[^>]*>([\s\S]*?)<\/m:t>/g)]
    if (texts.length !== 1) return whole
    const text = unescape(texts[0]![1]!)
    SEGMENT.lastIndex = 0
    if (!SEGMENT.test(text)) return whole

    const wrPr = /<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(inner)?.[1] ?? ''
    const nor = /<m:nor\b/.test(mrPr)
    const sty = /<m:sty m:val="(\w+)"\s*\/>/.exec(mrPr)?.[1]
    const bold = sty === 'b' || sty === 'bi' || /<w:b\s*\/>/.test(wrPr)
    // 已是普通文字的保留原有的斜体；数学文字按 m:sty：未指定或 i、bi 为斜体
    const mathItalic = nor ? /<w:i\s*\/>/.test(wrPr) : sty === undefined || sty === 'i' || sty === 'bi'
    const baseW = wrPr.replace(/<w:rFonts\b[^>]*\/>/g, '').replace(/<w:(i|iCs|b|bCs)\s*\/>/g, '')
    const latinRun = (seg: string, italic: boolean): string => {
      const props = `<w:rFonts w:ascii="${font}" w:hAnsi="${font}"/>${baseW}${bold ? '<w:b/>' : ''}${italic ? '<w:i/>' : ''}`
      return `<m:r><m:rPr><m:nor/></m:rPr><w:rPr>${sortRunProps(props)}</w:rPr><m:t xml:space="preserve">${escape(seg)}</m:t></m:r>`
    }
    const mathRun = (seg: string): string => {
      const m = mrPrMatch !== null ? mrPrMatch[0] : ''
      const w = wrPr !== '' ? `<w:rPr>${wrPr}</w:rPr>` : ''
      return `<m:r>${m}${w}<m:t xml:space="preserve">${escape(seg)}</m:t></m:r>`
    }

    let out = ''
    let last = 0
    SEGMENT.lastIndex = 0
    for (const m of text.matchAll(SEGMENT)) {
      if (m.index > last) out += mathRun(text.slice(last, m.index))
      const seg = m[0]
      if (LETTER.test(seg[0]!)) {
        // 字母段：按是否斜体再分段（大写希腊字母正体）
        let i = 0
        while (i < seg.length) {
          const it = mathItalic && ITALIC_LETTER.test(seg[i]!)
          let j = i + 1
          while (j < seg.length && (mathItalic && ITALIC_LETTER.test(seg[j]!)) === it) j++
          out += latinRun(seg.slice(i, j), it)
          i = j
        }
      } else {
        out += latinRun(seg, false)
      }
      last = m.index + seg.length
    }
    if (last < text.length) out += mathRun(text.slice(last))
    return out
  })
}
