import type { DocRun } from '../../document/ir'
import { WORD_FONT_NAMES } from '../../document/fonts'
import { applyMathMarks, uprightOmml } from '../math-marks'
import { latinFontOmml, splitEastAsianPunct } from '../latin-font'
import { latexToOmml } from '../../math/mathml-to-omml'
import { fixOmmlPrescripts } from '../../math/omml-prescripts'
import type { FontFamily, TextMarks } from '../../model/types'
import { escapeXml } from '../../xml/dom'
import type { ExportContext } from './context'
import { drawing } from './images'

export function renderRun(ctx: ExportContext, run: DocRun, paraFont: FontFamily | undefined, sizeHalfPt?: number, bold?: boolean): string {
  switch (run.kind) {
    case 'text': {
      // 文字自身的字体优先，其次是整段字体；都没有时随样式
      const marks: TextMarks | undefined =
        paraFont !== undefined || bold === true || sizeHalfPt !== undefined
          ? {
              ...run.marks,
              ...(paraFont !== undefined && run.marks?.font === undefined ? { font: paraFont } : {}),
              ...(bold === true && run.marks?.bold === undefined ? { bold: true } : {})
            }
          : run.marks
      return textRun(run.text, marks, sizeHalfPt)
    }
    case 'tab':
      return '<w:r><w:tab/></w:r>'
    case 'blank':
      return `<w:r><w:rPr><w:u w:val="single"/></w:rPr><w:t xml:space="preserve">${'\u3000'.repeat(Math.max(1, Math.round(run.widthChars)))}</w:t></w:r>`
    case 'table':
      // 由 paragraph() 单独写成 <w:tbl>
      return ''
    case 'image':
      return drawing(ctx, run, 'inline')
    case 'math': {
      let omml = run.omml
      if (omml === undefined && run.latex !== undefined) {
        try {
          omml = ctx.latexFormulas.get(run.latex)
          if (omml === undefined) {
            omml = latexToOmml(run.latex)
            ctx.latexFormulas.set(run.latex, omml)
          }
        } catch {
          // LaTeX 有误时按文字写出，老师在 Word 中能看到并修改
          return textRun(run.latex, { italic: true, color: 'C00000' })
        }
      }
      if (omml === undefined) return ''
      // 空底数的上下标 + 主体 → 左上下标（从 Word 原样保留的公式也要处理）
      omml = applyMathMarks(normalizeOmml(fixOmmlPrescripts(omml)), run)
      if (ctx.mathUpright) omml = uprightOmml(omml)
      // 公式中的字母、数字用 Times New Roman（按 m:sty 保留正体 / 斜体，故在正体处理之后）
      omml = latinFontOmml(omml)
      return run.display === true ? `<m:oMathPara>${omml}</m:oMathPara>` : omml
    }
  }
}

export function textRun(text: string, marks: TextMarks | undefined, sizeHalfPt?: number): string {
  if (text === '') return ''
  // 弯引号、省略号、破折号单独成段并标为东亚字符：西文字体是 Times New Roman，否则会显示成窄小的英文样式
  const parts = splitEastAsianPunct(text)
  if (parts.length > 1 || parts[0]?.eastAsia === true) return parts.map((p) => plainTextRun(p.text, marks, p.eastAsia, sizeHalfPt)).join('')
  return plainTextRun(text, marks, false, sizeHalfPt)
}

function plainTextRun(text: string, marks: TextMarks | undefined, eastAsianPunct: boolean, sizeHalfPt?: number): string {
  let rPr = ''
  if (eastAsianPunct && marks?.font === undefined) rPr += '<w:rFonts w:hint="eastAsia"/>'
  if (marks !== undefined) {
    // 只设东亚字体：字母、数字仍用样式中的西文字体
    if (marks.font !== undefined) rPr += `<w:rFonts w:eastAsia="${WORD_FONT_NAMES[marks.font]}" w:hint="eastAsia"/>`
    if (marks.bold === true) rPr += '<w:b/><w:bCs/>'
    if (marks.italic === true) rPr += '<w:i/><w:iCs/>'
    if (marks.color !== undefined) rPr += `<w:color w:val="${marks.color}"/>`
    if (marks.underline === true) rPr += '<w:u w:val="single"/>'
    if (marks.script !== undefined) rPr += `<w:vertAlign w:val="${marks.script === 'sup' ? 'superscript' : 'subscript'}"/>`
  }
  if (sizeHalfPt !== undefined) {
    rPr += `<w:sz w:val="${sizeHalfPt}"/><w:szCs w:val="${sizeHalfPt}"/>`
  }
  return `<w:r>${rPr === '' ? '' : `<w:rPr>${rPr}</w:rPr>`}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`
}

/**
 * 整理公式 XML：
 * - 正文根元素已声明 m、w 命名空间，去掉公式自带的重复声明；
 * - WPS 会在同一段公式文字上同时写“普通文本”(m:nor) 与“正体”(m:sty)，规范只允许二者之一，
 *   普通文本本身就是正体，所以去掉 m:sty。
 */
function normalizeOmml(omml: string): string {
  return omml
    .replace(/ xmlns:(m|w)="[^"]*"/g, '')
    .replace(/<m:rPr>((?:(?!<\/m:rPr>).)*)<\/m:rPr>/g, (whole, inner: string) =>
      /<m:nor\b/.test(inner) ? `<m:rPr>${inner.replace(/<m:sty\b[^>]*\/>/g, '')}</m:rPr>` : whole
    )
}
