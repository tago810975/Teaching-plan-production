import { resolveLayout } from '../../model/variant-layout'
import type { RichParagraph } from '../../model/types'
import type { DocParagraph } from '../ir'
import { BODY_LINE_HEIGHT_TWIP, STYLE_SPECS, type StyleKey } from '../styles'

/** 五号字一个汉字的宽度（twip），也用于段首缩进和并排图片间距。 */
export const CHAR_TWIP = 210

/** 段落格式 → DocIR 字段 */
export function formatProps(p: RichParagraph, pageBreak = resolveLayout(p.format, 'teacher').pageBreakBefore): Pick<DocParagraph, 'firstLineIndentTwip' | 'align' | 'pageBreakBefore' | 'font'> {
  const f = p.format
  if (f === undefined) return {}
  return {
    ...fontProp(p),
    ...(pageBreak ? { pageBreakBefore: true } : {}),
    ...(f.firstLineChars !== undefined && f.firstLineChars > 0 ? { firstLineIndentTwip: Math.round(f.firstLineChars * CHAR_TWIP) } : {}),
    ...(f.align !== undefined ? { align: f.align } : {})
  }
}

/** 整段字体（不设则随样式） */
export function fontProp(p: RichParagraph): Pick<DocParagraph, 'font'> {
  const font = p.format?.font
  return font !== undefined ? { font } : {}
}

/** 段后空行：一个固定高度的空段落，与前一段同页 */
export function spacerAfter(lines: number, key: string, blockId: string): DocParagraph | null {
  if (lines <= 0) return null
  return { key, sourceBlockId: blockId, style: 'body', runs: [], spacerTwip: Math.round(lines * BODY_LINE_HEIGHT_TWIP) }
}

/** 标题类段落（大标题、栏目标题、题型分组）一律与下段同页，避免标题孤零零留在页底 */
export function textPara(blockId: string, style: StyleKey, text: string): DocParagraph {
  return { key: blockId, sourceBlockId: blockId, style, runs: [{ kind: 'text', text }], keepNext: true, editTarget: { field: 'text', paragraph: 0 } }
}

export function fixedLabelPara(
  key: string,
  style: StyleKey,
  text: string
): Omit<DocParagraph, 'sourceBlockId'> {
  const label = STYLE_SPECS[style].fixedLabel
  return { key, style, ...(label !== undefined ? { label } : {}), runs: [{ kind: 'text', text }] }
}

/** 先换页再留白。前留白与其后的内容同页，不绑定前一个模块。 */
export function insertBeforeSpace(paras: DocParagraph[], index: number, lines = 0): void {
  const target = paras[index]
  if (!target || lines <= 0) return
  const spacer: DocParagraph = {
    key: target.key + ':before', sourceBlockId: target.sourceBlockId,
    style: 'body', runs: [], leadingSpace: true, keepNext: true, spacerTwip: Math.round(lines * BODY_LINE_HEIGHT_TWIP),
    ...(target.editTarget ? { editTarget: target.editTarget } : {})
  }
  if (target.pageBreakBefore) {
    spacer.pageBreakBefore = true
    delete target.pageBreakBefore
  }
  paras.splice(index, 0, spacer)
}
