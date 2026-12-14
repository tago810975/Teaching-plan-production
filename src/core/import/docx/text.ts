import { fontFamilyOf } from '../../document/fonts'
import type { TextMarks } from '../../model/types'
import { attr, child, NS, type Element } from '../../xml/dom'
import type { ReadParagraph } from './context'

const { w: W } = NS

export function runMarks(rPr: Element | undefined): TextMarks {
  if (rPr === undefined) return {}
  const on = (name: string): boolean => {
    const e = child(rPr, W, name)
    if (e === undefined) return false
    const v = attr(e, W, 'val')
    return v === undefined || (v !== '0' && v !== 'false' && v !== 'none')
  }
  const marks: TextMarks = {}
  if (on('b')) marks.bold = true
  if (on('i')) marks.italic = true
  if (on('u')) marks.underline = true
  // 文字颜色：黑色与“自动”视为没有颜色
  const color = attr(child(rPr, W, 'color'), W, 'val')
  if (color !== undefined && /^[0-9A-Fa-f]{6}$/.test(color) && color !== '000000') marks.color = color.toUpperCase()
  // 中文字体：只看东亚字体，归入宋体、黑体、楷体、仿宋四类；认不出的（如主题字体）不记录
  const font = fontFamilyOf(attr(child(rPr, W, 'rFonts'), W, 'eastAsia'))
  if (font !== undefined) marks.font = font
  const va = attr(child(rPr, W, 'vertAlign'), W, 'val')
  if (va === 'superscript') marks.script = 'sup'
  else if (va === 'subscript') marks.script = 'sub'
  return marks
}

export function pushText(para: ReadParagraph, text: string, marks: TextMarks): void {
  if (text === '') return
  const last = para.inlines[para.inlines.length - 1]
  if (last?.type === 'text' && sameMarks(last.marks ?? {}, marks)) {
    last.text += text
  } else {
    para.inlines.push(Object.keys(marks).length > 0 ? { type: 'text', text, marks: { ...marks } } : { type: 'text', text })
  }
}

function sameMarks(a: TextMarks, b: TextMarks): boolean {
  return a.bold === b.bold && a.italic === b.italic && a.underline === b.underline && a.script === b.script && a.color === b.color && a.font === b.font
}
