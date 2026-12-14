import type { Inline, TextMarks } from '../../model/types'
import { attr, child, descendants, NS, serializeXml, type Element } from '../../xml/dom'
import { eqFieldToLatex, isEqField } from '../eq-field'
import type { ReadParagraph, ReadContext } from './context'
import { pushText } from './text'

const { w: W, m: M } = NS

export function fieldChar(ctx: ReadContext, type: string | undefined, para: ReadParagraph, marks: TextMarks): void {
  if (type === 'begin') {
    // 记下域开始处的文字格式：EQ 域公式随之加粗、加下划线、设颜色（如知识点手册中红色加粗的重点公式）
    ctx.fields.push({ instr: '', phase: 'instr', skip: false, marks })
    return
  }
  const top = ctx.fields[ctx.fields.length - 1]
  if (top === undefined) return
  if (type === 'separate') {
    top.phase = 'result'
    if (isEqField(top.instr)) {
      pushEq(ctx, top.instr, para, top.marks)
      top.skip = true
    }
  } else if (type === 'end') {
    if (top.phase === 'instr' && isEqField(top.instr)) pushEq(ctx, top.instr, para, top.marks)
    ctx.fields.pop()
  }
}

export function pushEq(ctx: ReadContext, instr: string, para: ReadParagraph, marks: TextMarks = {}): void {
  const latex = eqFieldToLatex(instr)
  if (latex !== null) {
    ctx.counts.eqConverted += 1
    para.inlines.push({ type: 'math', latex, ...mathMarks(marks) })
  } else {
    ctx.counts.eqFailed += 1
    pushText(para, instr.replace(/^\s*eq\s*/i, ''), {})
  }
}

/** 文字格式中公式也支持的部分：加粗、下划线、颜色 */
export function mathMarks(m: TextMarks): Pick<Extract<Inline, { type: 'math' }>, 'bold' | 'underline' | 'color'> {
  return {
    ...(m.bold === true ? { bold: true } : {}),
    ...(m.underline === true ? { underline: true } : {}),
    ...(m.color !== undefined ? { color: m.color } : {})
  }
}

/**
 * OMML 公式整体的加粗、颜色：每个 <m:r> 都是同一颜色、都加粗时才算（只有部分字符变色的不算）。
 * 用于知识点手册中把红色加粗的重点公式挖空。
 */
export function ommlMarks(oMath: Element): Pick<Extract<Inline, { type: 'math' }>, 'bold' | 'color'> {
  const runs = descendants(oMath, M, 'r')
  if (runs.length === 0) return {}
  const colors = new Set<string | undefined>()
  let bold = true
  for (const r of runs) {
    const rPr = child(r, W, 'rPr')
    const mrPr = child(r, M, 'rPr')
    const c = rPr !== undefined ? attr(child(rPr, W, 'color'), W, 'val') : undefined
    colors.add(c !== undefined && /^[0-9A-Fa-f]{6}$/.test(c) && c !== '000000' ? c.toUpperCase() : undefined)
    const b = rPr !== undefined ? child(rPr, W, 'b') : undefined
    const sty = mrPr !== undefined ? attr(child(mrPr, M, 'sty'), M, 'val') : undefined
    if (!(b !== undefined && attr(b, W, 'val') !== '0' && attr(b, W, 'val') !== 'false') && sty !== 'b' && sty !== 'bi') bold = false
  }
  const color = colors.size === 1 ? [...colors][0] : undefined
  return { ...(bold ? { bold: true } : {}), ...(color !== undefined ? { color } : {}) }
}

/** 保存公式时带上命名空间声明，使其可以单独解析 */
export function serializeMath(oMath: Element): string {
  let xml = serializeXml(oMath)
  if (!xml.includes(`xmlns:m="${M}"`)) xml = xml.replace(/^<m:oMath\b/, `<m:oMath xmlns:m="${M}"`)
  if (xml.includes('<w:') && !xml.includes(`xmlns:w="${W}"`)) xml = xml.replace(/^<m:oMath\b/, `<m:oMath xmlns:w="${W}"`)
  return xml
}
