import { fromEditable, toEditable } from '@core/model/markup'
import type { Inline, RichText, TableInline } from '@core/model/types'

export type CellAlignment = 'left' | 'center' | 'right'

export interface CellDraft {
  text: string
  objects: Map<number, Inline>
  /** null 表示原有各段对齐不同，未统一设置时分别保留。 */
  align: CellAlignment | null
}

export interface EditState {
  shape: TableInline
  cells: CellDraft[][]
}

export const toDraft = (t: TableInline): CellDraft[][] =>
  t.rows.map(r => r.cells.map(c => {
    const e = toEditable(c.content)
    const first = c.content[0]?.format?.align ?? 'left'
    const align = c.content.every(p => (p.format?.align ?? 'left') === first) ? first : null
    return { text: e.text, objects: new Map(e.objects), align }
  }))

/** 可编辑文本不含段落格式。按段恢复字体等属性，新段和空单元格也沿用整格对齐。 */
function cellContent(draft: CellDraft, original: RichText): RichText {
  const content = fromEditable(draft.text, draft.objects)
  if (!content.length && (original.length || draft.align !== 'left')) content.push({ inlines: [] })
  return content.map((p, i) => {
    const format = { ...original[i]?.format }
    if (draft.align === 'left') delete format.align
    else if (draft.align !== null) format.align = draft.align
    return Object.keys(format).length ? { ...p, format } : p
  })
}

export const toTable = (s: EditState): TableInline => ({
  ...s.shape,
  rows: s.shape.rows.map((r, i) => ({
    ...r,
    cells: r.cells.map((c, j) => ({ ...c, content: cellContent(s.cells[i]![j]!, c.content) }))
  }))
})
