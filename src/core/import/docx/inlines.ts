import type { TextMarks } from '../../model/types'
import { attr, child, children, NS, type Element } from '../../xml/dom'
import { isEqField } from '../eq-field'
import type { ReadParagraph, ReadContext } from './context'
import { pushText, runMarks } from './text'
import { fieldChar, pushEq, ommlMarks, serializeMath } from './math'
import { readDrawing, readVml, pickAlternate } from './drawings'

const { w: W, m: M, mc: MC } = NS

export async function readInlines(ctx: ReadContext, el: Element, para: ReadParagraph, marks: TextMarks, textBoxes: Element[]): Promise<void> {
  for (const node of children(el)) {
    const ns = node.namespaceURI
    const name = node.localName
    if (ns === M && name === 'oMath') {
      para.inlines.push({ type: 'math', omml: serializeMath(node), ...ommlMarks(node) })
    } else if (ns === M && name === 'oMathPara') {
      for (const om of children(node, M, 'oMath')) para.inlines.push({ type: 'math', omml: serializeMath(om), display: true, ...ommlMarks(om) })
    } else if (ns === W && name === 'r') {
      await readRun(ctx, node, para, textBoxes)
    } else if (ns === W && name === 'fldSimple' && isEqField(attr(node, W, 'instr') ?? '')) {
      pushEq(ctx, attr(node, W, 'instr')!, para)
    } else if (ns === W && (name === 'hyperlink' || name === 'ins' || name === 'smartTag' || name === 'fldSimple' || name === 'customXml')) {
      await readInlines(ctx, node, para, marks, textBoxes)
    } else if (ns === W && name === 'sdt') {
      const content = child(node, W, 'sdtContent')
      if (content !== undefined) await readInlines(ctx, content, para, marks, textBoxes)
    } else if (ns === MC && name === 'AlternateContent') {
      const pick = pickAlternate(node)
      if (pick !== undefined) await readInlines(ctx, pick, para, marks, textBoxes)
    }
    // w:del（已删除的修订）、w:pPr、书签等忽略
  }
}

async function readRun(ctx: ReadContext, r: Element, para: ReadParagraph, textBoxes: Element[]): Promise<void> {
  const rPr = child(r, W, 'rPr')
  const szRaw = rPr !== undefined ? attr(child(rPr, W, 'sz'), W, 'val') : undefined
  const sz = szRaw !== undefined ? Number(szRaw) : NaN
  const beforeLen = para.inlines.length
  const prevLast = para.inlines[beforeLen - 1]
  const beforeLastTextLen = prevLast?.type === 'text' ? prevLast.text.length : 0
  await readRunContent(ctx, r, para, runMarks(rPr), textBoxes)
  if (Number.isFinite(sz) && sz > 0) {
    const curLast = para.inlines[beforeLen - 1]
    const addedText =
      para.inlines.length > beforeLen ||
      (curLast?.type === 'text' && curLast.text.length > beforeLastTextLen)
    if (addedText && (para.fontSizeHalfPt === undefined || sz > para.fontSizeHalfPt)) {
      para.fontSizeHalfPt = sz
    }
  }
}

/** 运行（w:r）的内容；也用于运行内 mc:AlternateContent 选中的分支 */
async function readRunContent(ctx: ReadContext, container: Element, para: ReadParagraph, marks: TextMarks, textBoxes: Element[]): Promise<void> {
  for (const node of children(container)) {
    const name = node.localName
    if (node.namespaceURI === W && name === 'fldChar') {
      fieldChar(ctx, attr(node, W, 'fldCharType'), para, marks)
      continue
    }
    if (node.namespaceURI === W && name === 'instrText') {
      const top = ctx.fields[ctx.fields.length - 1]
      if (top?.phase === 'instr') top.instr += node.textContent ?? ''
      continue
    }
    if (node.namespaceURI === W && name === 'commentReference') {
      const id = attr(node, W, 'id')
      const paragraphs = id !== undefined ? ctx.commentsById.get(id) : undefined
      if (id !== undefined && paragraphs !== undefined && !(para.comments ?? []).some((c) => c.id === id)) {
        ;(para.comments ??= []).push({ id, paragraphs })
        if (!ctx.referencedComments.has(id)) {
          ctx.referencedComments.add(id)
          ctx.counts.comments += 1
        }
      }
      continue
    }
    // 域代码部分、以及已转为公式的 EQ 域结果，不读取其中的内容
    if (ctx.fields.some((f) => f.phase === 'instr' || f.skip)) continue
    if (node.namespaceURI === W) {
      if (name === 't') pushText(para, node.textContent ?? '', marks)
      else if (name === 'tab' || name === 'ptab') pushText(para, '\t', marks)
      else if (name === 'br' || name === 'cr') pushText(para, ' ', marks)
      else if (name === 'sym') pushText(para, symbolChar(node), marks)
      else if (name === 'drawing') await readDrawing(ctx, node, para, textBoxes)
      else if (name === 'pict' || name === 'object') await readVml(ctx, node, para, textBoxes, name === 'object')
    } else if (node.namespaceURI === MC && name === 'AlternateContent') {
      const pick = pickAlternate(node)
      if (pick !== undefined) await readRunContent(ctx, pick, para, marks, textBoxes)
    }
  }
}

function symbolChar(sym: Element): string {
  const code = attr(sym, W, 'char')
  if (code === undefined) return ''
  let n = parseInt(code, 16)
  // Symbol 字体的私用区编码映射回 ASCII 范围
  if (n >= 0xf000) n -= 0xf000
  return String.fromCodePoint(n)
}
