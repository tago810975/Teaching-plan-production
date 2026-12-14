import type { ChoiceOption, Inline } from '../../model/types'
import type { ReadParagraph } from '../docx-reader'
import { OPTION_START, OPTION_CONT } from './rules'
import { clean } from './text'

export function readOptions(para: ReadParagraph, text: string, count: number, continuing: boolean): ChoiceOption[] {
  // Word 自动编号可能只省略第一项的“A．”。
  const numbered = para.numbered && count === 0 && !OPTION_START.test(text) && /[\t\s　](?:B\s*[．.]|[（(]\s*B\s*[）)])/.test(text)
  if (!OPTION_START.test(text) && !numbered && !(continuing && OPTION_CONT.test(text))) return []
  const inlines: Inline[] = numbered ? [{ type: 'text', text: 'A．' }, ...para.inlines] : para.inlines
  return splitOptions(inlines, count)
}

/**
 * 把一段中的选项拆开：“A．xx　B．yy”、“（A）xx　（B）yy”或“A．[图]B．[图]C．[图]”。
 * 选项字母必须按顺序出现（从 startIndex 对应的字母开始），且前面不能紧挨着字母或数字，
 * 以免把题干中的“点B.”误认为选项；括号形式与点号形式不可在同一题中混用。
 */
export function splitOptions(inlines: Inline[], startIndex = 0): ChoiceOption[] {
  const options: ChoiceOption[] = []
  let expected = startIndex
  let currentInlines: Inline[] | null = null
  let prevChar = ''
  /** 第一个选项字母的格式（'．'/'.'/'、' 或 '()'）；用于防止同一题混用或误拆正文中的标号 */
  let firstPunct: string | null = null

  for (const inline of inlines) {
    if (inline.type !== 'text') {
      currentInlines?.push(inline)
      prevChar = '\uFFFC'
      continue
    }
    const text = inline.text
    let segmentStart = 0
    for (let i = 0; i < text.length; i++) {
      const label = String.fromCharCode(65 + expected)
      const before = i === 0 ? prevChar : text[i - 1]!
      if (text[i] === label) {
        if (firstPunct === '()') continue
        const m = /^\s*([．.、])\s*/.exec(text.slice(i + 1))
        if (m === null) continue
        if (/[A-Za-z0-9]/.test(before)) continue
        const glued = before !== '' && !/[\s\u3000\uFFFC]/.test(before)
        if (glued && firstPunct !== null && m[1] !== firstPunct) continue

        if (currentInlines !== null && i > segmentStart) {
          ;(currentInlines as Inline[]).push({ ...inline, text: text.slice(segmentStart, i) })
        }
        firstPunct ??= m[1]!
        currentInlines = []
        options.push({ label, content: { inlines: currentInlines } })
        expected += 1
        i += m[0].length
        segmentStart = i + 1
      } else if (text[i] === '（' || text[i] === '(') {
        if (firstPunct !== null && firstPunct !== '()') continue
        const pm = /^[（(]\s*([A-H])\s*[）)]\s*/.exec(text.slice(i))
        if (pm === null || pm[1] !== label) continue
        if (/[A-Za-z0-9]/.test(before)) continue

        if (currentInlines !== null && i > segmentStart) {
          ;(currentInlines as Inline[]).push({ ...inline, text: text.slice(segmentStart, i) })
        }
        firstPunct ??= '()'
        currentInlines = []
        options.push({ label, content: { inlines: currentInlines } })
        expected += 1
        i += pm[0].length - 1
        segmentStart = i + 1
      }
    }
    if (currentInlines !== null && segmentStart < text.length) {
      ;(currentInlines as Inline[]).push({ ...inline, text: text.slice(segmentStart) })
    }
    prevChar = text[text.length - 1] ?? prevChar
  }
  for (const opt of options) opt.content = clean(opt.content.inlines)
  return options
}
