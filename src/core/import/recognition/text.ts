import type { Inline, RichParagraph } from '../../model/types'
import type { DocxImage, ReadParagraph } from '../docx-reader'

/** 带上原段落的格式（首行缩进、对齐） */
export function withFormat(rp: RichParagraph, para: ReadParagraph): RichParagraph {
  return para.format !== undefined && Object.keys(para.format).length > 0 ? { ...rp, format: { ...para.format } } : rp
}

export function textOf(p: Pick<ReadParagraph, 'inlines'> & Partial<ReadParagraph>): string {
  return p.inlines.map((i) => (i.type === 'text' ? i.text : i.type === 'math' ? '\uFFFC' : '')).join('')
}

export function isBlank(p: ReadParagraph): boolean {
  return p.floating.length === 0 && p.inlines.every((i) => i.type === 'text' && i.text.trim() === '')
}

export function isImageOnly(p: ReadParagraph): boolean {
  const hasImage = p.inlines.some((i) => i.type === 'image')
  return hasImage && p.inlines.every((i) => i.type === 'image' || (i.type === 'text' && i.text.trim() === ''))
}

export function imageInline(img: DocxImage): Inline {
  return { type: 'image', assetId: img.assetId, widthEmu: img.widthEmu, heightEmu: img.heightEmu }
}

/** 去掉段首匹配 re 的文字（如题号、【答案】） */
export function stripPrefix(inlines: Inline[], re: RegExp): Inline[] {
  const first = inlines[0]
  if (first?.type !== 'text') return inlines
  const m = re.exec(first.text)
  if (m === null || m.index !== 0) return inlines
  const rest = first.text.slice(m[0].length)
  return rest === '' ? inlines.slice(1) : [{ ...first, text: rest }, ...inlines.slice(1)]
}

/** 整理行内内容：制表符换成空格，去掉首尾空白，合并相邻文字 */
export function clean(inlines: Inline[]): RichParagraph {
  const out: Inline[] = []
  for (const i of inlines) {
    if (i.type !== 'text') {
      out.push(i)
      continue
    }
    const text = i.text.replace(/\t+/g, ' ')
    const last = out[out.length - 1]
    if (last?.type === 'text' && JSON.stringify(last.marks ?? {}) === JSON.stringify(i.marks ?? {})) last.text += text
    else out.push({ ...i, text })
  }
  const first = out[0]
  if (first?.type === 'text') {
    first.text = first.text.replace(/^[\s\u3000]+/, '')
    if (first.text === '') out.shift()
  }
  const last = out[out.length - 1]
  if (last?.type === 'text') {
    last.text = last.text.replace(/[\s\u3000]+$/, '')
    if (last.text === '') out.pop()
  }
  return { inlines: out }
}
