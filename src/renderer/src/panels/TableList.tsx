/**
 * 题干表格：与题图一样单独列出，可设置位置（题干下方、居中、题干右侧环绕、选项右侧、某小问下方、全部文字下方）。
 * 表格内容在表格编辑器中修改。
 */
import { useContext, useEffect, useRef, useState } from 'react'
import type { QuestionTable, RichText, TableInline, TablePlacement } from '@core/model/types'
import { createTable } from '@core/model/table'
import { plainText } from '@core/model/factory'
import { excerpt, QUESTION_PLACEMENTS, swap } from './figure-options'
import { TableEditor } from './TableEditor'
import { FieldFocusContext } from './fieldFocus'

/** 表格可选的位置：与题图相同，但没有自由位置 */
const TABLE_PLACEMENTS = QUESTION_PLACEMENTS.filter((p): p is readonly [TablePlacement, string] => p[0] !== 'free')

interface Props {
  blockId: string
  /** 题干段落，用于“第 N 段之后 / 第 N 段右侧”选择 */
  paragraphs: RichText
  subQuestionCount: number
  /** 小问起始编号（题干本身即第 1 小问时为 2，否则默认 1） */
  subQuestionStart?: number
  hasItems: boolean
  tables: QuestionTable[]
  onChange: (tables: QuestionTable[]) => void
}

/** 表格的简短说明：几行几列，第一格的文字 */
function summary(t: TableInline): string {
  const cols = Math.max(0, ...t.rows.map((r) => r.cells.reduce((n, c) => n + (c.colSpan ?? 1), 0)))
  const first = t.rows[0]?.cells[0]
  const text = first !== undefined ? plainText(first.content).replace(/\s+/g, ' ').trim() : ''
  return `${t.rows.length} 行 × ${cols} 列${text !== '' ? `：${text.length > 10 ? `${text.slice(0, 10)}…` : text}` : ''}`
}

export function TableList({ blockId, paragraphs, subQuestionCount, subQuestionStart = 1, hasItems, tables, onChange }: Props) {
  const update = (i: number, patch: Partial<QuestionTable>): void => onChange(tables.map((t, j) => (j === i ? { ...t, ...patch } : t)))
  // 正在编辑的表格：index 为 null 表示插入新表格
  const [editing, setEditing] = useState<{ index: number | null; table: TableInline } | null>(null)
  const save = (table: TableInline): void => {
    if (editing?.index != null) update(editing.index, { table })
    else onChange([...tables, { table, placement: 'below' }])
    setEditing(null)
  }

  // 预览中点了这个表格：滚动到它的设置并短暂高亮
  const focus = useContext(FieldFocusContext)
  const rowRefs = useRef<Array<HTMLDivElement | null>>([])
  const handled = useRef(0)
  useEffect(() => {
    if (focus === null || focus.blockId !== blockId || focus.field !== 'tables' || focus.nonce === handled.current) return
    handled.current = focus.nonce
    const row = rowRefs.current[focus.paragraph]
    if (row === null || row === undefined) return
    row.scrollIntoView({ block: 'center', behavior: 'smooth' })
    row.classList.remove('is-located')
    void row.offsetWidth
    row.classList.add('is-located')
  }, [focus, blockId])

  const last = Math.max(0, paragraphs.length - 1)
  return (
    <fieldset className="group">
      <legend>题干表格</legend>
      {tables.length === 0 && <p className="field-hint">没有表格。</p>}
      {tables.map((t, i) => {
        const placements = TABLE_PLACEMENTS.filter(
          ([v]) => (v !== 'below-item' || subQuestionCount > 0 || t.placement === 'below-item') && (v !== 'right-items' || hasItems || t.placement === 'right-items')
        )
        const anchorLabel = t.placement === 'right' ? '右侧' : '之后'
        return (
          <div
            key={i}
            className="figure-row table-row"
            ref={(el) => {
              rowRefs.current[i] = el
            }}
          >
            <div className="table-summary">表格 {i + 1}（{summary(t.table)}）</div>
            <div className="figure-controls">
              <select
                className="figure-placement"
                aria-label={`表格 ${i + 1} 的位置`}
                value={t.placement}
                onChange={(e) => update(i, { placement: e.target.value as TablePlacement })}
              >
                {placements.map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </select>
              {(t.placement === 'below' || t.placement === 'center' || t.placement === 'right') && paragraphs.length > 1 && (
                <select
                  className="figure-anchor"
                  aria-label={`表格 ${i + 1} 所在段落`}
                  value={Math.min(t.anchorParagraph ?? (t.placement === 'right' ? 0 : last), last)}
                  onChange={(e) => {
                    const n = Number(e.target.value)
                    // 题干末尾：不写段落（以后在题干末尾加段落时仍排在最后）
                    if (t.placement !== 'right' && n === last) {
                      const { anchorParagraph: _a, ...rest } = t
                      onChange(tables.map((x, j) => (j === i ? rest : x)))
                    } else update(i, { anchorParagraph: n })
                  }}
                >
                  {paragraphs.map((p, j) => (
                    <option key={j} value={j}>
                      第 {j + 1} 段{anchorLabel}：{excerpt(p)}
                    </option>
                  ))}
                </select>
              )}
              {t.placement === 'below-item' && subQuestionCount > 0 && (
                <select
                  className="figure-anchor"
                  aria-label={`表格 ${i + 1} 所在小问`}
                  value={Math.min(t.anchorItem ?? 0, subQuestionCount - 1)}
                  onChange={(e) => update(i, { anchorItem: Number(e.target.value) })}
                >
                  {Array.from({ length: subQuestionCount }, (_, j) => (
                    <option key={j} value={j}>
                      第 ({subQuestionStart + j}) 小问下方
                    </option>
                  ))}
                </select>
              )}
              {(t.placement === 'right' || t.placement === 'right-items') && (
                <p className="field-hint figure-free-hint">文字绕开表格；表格太宽时可在表格编辑器或预览中拖窄列宽。每段右侧只环绕一个图或表，多出的排在下方。</p>
              )}
              <div className="figure-actions">
                <button type="button" className="figure-btn" onClick={() => setEditing({ index: i, table: t.table })}>
                  编辑…
                </button>
                <button type="button" className="figure-btn" disabled={i === 0} onClick={() => onChange(swap(tables, i, i - 1))}>
                  上移
                </button>
                <button type="button" className="figure-btn" disabled={i === tables.length - 1} onClick={() => onChange(swap(tables, i, i + 1))}>
                  下移
                </button>
                <button type="button" className="figure-btn danger" onClick={() => onChange(tables.filter((_, j) => j !== i))}>
                  删除
                </button>
              </div>
            </div>
          </div>
        )
      })}
      <div className="group-actions">
        <button type="button" onClick={() => setEditing({ index: null, table: createTable(3, 3) })}>
          插入表格…
        </button>
      </div>
      {editing !== null && (
        <TableEditor table={editing.table} title={editing.index === null ? '插入表格' : `编辑表格 ${editing.index + 1}`} onSave={save} onCancel={() => setEditing(null)} />
      )}
    </fieldset>
  )
}
