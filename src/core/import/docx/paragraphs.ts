import type { Inline, RichText } from '../../model/types'
import { attr, child, children, NS, type Element } from '../../xml/dom'
import type { ReadComment, ReadParagraph, ReadContext } from './context'
import { styleFormat, styleNum, paragraphFormat } from './styles'
import { readTable } from './tables'
import { readInlines } from './inlines'

const { w: W } = NS

/** 读取 body、表格单元格、文本框等容器中的段落 */
export async function readContainer(ctx: ReadContext, container: Element, paragraphs: ReadParagraph[] = []): Promise<ReadParagraph[]> {
  for (const el of children(container)) {
    if (el.namespaceURI !== W) continue
    if (el.localName === 'p') await readParagraph(ctx, el, paragraphs)
    else if (el.localName === 'tbl') {
      ctx.counts.tables += 1
      // 表格独占一段（单元格内附带的批注一并挂到表格段落上）
      const { table, comments } = await readTable(el, (tc) => readCell(ctx, tc))
      paragraphs.push({ numbered: false, inlines: [table], floating: [], ...(comments.length > 0 ? { comments } : {}) })
    } else if (el.localName === 'sdt') {
      const content = child(el, W, 'sdtContent')
      if (content !== undefined) await readContainer(ctx, content, paragraphs)
    }
  }
  return paragraphs
}

/** 单元格中的段落 → 富文本（只保留对齐；浮动图片改为行内图片），并收集单元格内的批注 */
async function readCell(ctx: ReadContext, tc: Element): Promise<{ content: RichText; comments: ReadComment[] }> {
  const read = await readContainer(ctx, tc)
  const out: RichText = []
  const comments: ReadComment[] = []
  const seen = new Set<string>()
  for (const p of read) {
    for (const cm of p.comments ?? []) {
      if (!seen.has(cm.id)) {
        seen.add(cm.id)
        comments.push(cm)
      }
    }
    const inlines: Inline[] = [...p.inlines, ...p.floating.map((f): Inline => ({ type: 'image', assetId: f.assetId, widthEmu: f.widthEmu, heightEmu: f.heightEmu }))]
    // 去掉首尾空白
    const first = inlines[0]
    if (first?.type === 'text') inlines[0] = { ...first, text: first.text.replace(/^[\s\u3000]+/, '') }
    const last = inlines[inlines.length - 1]
    if (last?.type === 'text') inlines[inlines.length - 1] = { ...last, text: last.text.replace(/[\s\u3000]+$/, '') }
    const kept = inlines.filter((i) => i.type !== 'text' || i.text !== '')
    const align = p.format?.align
    out.push({ inlines: kept, ...(align !== undefined ? { format: { align } } : {}) })
  }
  // 去掉末尾的空段落，至少留一段
  while (out.length > 1 && out[out.length - 1]!.inlines.length === 0) out.pop()
  return { content: out.length > 0 ? out : [{ inlines: [] }], comments }
}

async function readParagraph(ctx: ReadContext, p: Element, paragraphs: ReadParagraph[]): Promise<void> {
  const pPr = child(p, W, 'pPr')
  const styleId = attr(pPr && child(pPr, W, 'pStyle'), W, 'val')
  const format = { ...styleFormat(ctx, styleId), ...paragraphFormat(pPr) }
  if (format.firstLineChars === 0) delete format.firstLineChars
  const directNumPr = pPr !== undefined ? child(pPr, W, 'numPr') : undefined
  const inheritedNum = styleNum(ctx, styleId)
  const numId = (directNumPr !== undefined ? attr(child(directNumPr, W, 'numId'), W, 'val') : undefined) ?? inheritedNum?.numId
  const ilvlRaw = directNumPr !== undefined ? attr(child(directNumPr, W, 'ilvl'), W, 'val') : undefined
  const ilvl = ilvlRaw !== undefined ? Number(ilvlRaw) : (inheritedNum?.ilvl ?? 0)
  const numbered = numId !== undefined && numId !== '0'
  const fmt = numbered ? ctx.numFormats.get(numId)?.get(ilvl) : undefined
  const para: ReadParagraph = {
    ...(styleId !== undefined ? { styleName: ctx.styles.get(styleId) ?? styleId } : {}),
    numbered,
    ...(fmt !== undefined ? { listFormat: { ...fmt, ilvl } } : {}),
    inlines: [],
    floating: [],
    ...(Object.keys(format).length > 0 ? { format } : {})
  }
  const textBoxes: Element[] = []
  await readInlines(ctx, p, para, {}, textBoxes)
  // 公式段落（m:oMathPara）只有在段中没有别的内容时才是行间公式；与文字同在一段时按行内排（与 Word 一致）。
  // 组卷网把每个公式都包在 m:oMathPara 中，即使它在句子中间。
  if (para.inlines.some((i) => (i.type === 'text' && i.text.trim() !== '') || i.type === 'image' || i.type === 'blank')) {
    para.inlines = para.inlines.map((i) => (i.type === 'math' && i.display === true ? (({ display: _d, ...rest }) => rest)(i) : i))
  }
  paragraphs.push(para)
  // 文本框里的段落排在所在段落之后
  for (const tb of textBoxes) await readContainer(ctx, tb, paragraphs)
}
