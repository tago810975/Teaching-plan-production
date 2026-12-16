import type { DocParagraph, DocRun } from '../ir'
import type { FormatPreset } from '../../presets'

// ---------------- 学生版书写横线 ----------------

/**
 * 学生版：表格中设了 studentLines 的单元格，内容换成同样行数的书写横线（教师版照常显示内容）。
 * 用于题型整理“思维过程 / 书写过程”对照表：教师版右栏是书写示范，学生版是空白的虚线格。
 */
export function applyStudentLines(p: DocParagraph): DocParagraph {
  const lined = (runs: DocRun[]): boolean =>
    runs.some((r) => r.kind === 'table' && r.table.rows.some((row) => row.cells.some((c) => (c.studentLines ?? 0) > 0 || c.paragraphs.some((cp) => lined(cp.runs)))))
  if (!lined(p.runs)) return p
  const mapRuns = (runs: DocRun[]): DocRun[] =>
    runs.map((r) =>
      r.kind !== 'table'
        ? r
        : {
            ...r,
            table: {
              ...r.table,
              rows: r.table.rows.map((row) => ({
                ...row,
                cells: row.cells.map((c) => {
                  const { studentLines, ...rest } = c
                  if (studentLines !== undefined && studentLines > 0) {
                    return { ...rest, paragraphs: Array.from({ length: studentLines }, () => ({ runs: [], ruleLine: true })) }
                  }
                  return { ...rest, paragraphs: c.paragraphs.map((cp) => ({ ...cp, runs: mapRuns(cp.runs) })) }
                })
              }))
            }
          }
    )
  return { ...p, runs: mapRuns(p.runs) }
}

// ---------------- 默写挖空 ----------------

const HEADING_STYLES = new Set(['title', 'section', 'topic'])

/**
 * 默写挖空：段落中加粗且为指定颜色的文字与公式换成横线（填空），相邻的合成一条。
 * 横线长度按内容估算：汉字、全角符号算一个字，字母数字算半个字，公式按 5 个字估计；
 * 至少 minChars 个字，并多留一个字的书写空间。标题不挖空。
 */
export function blankKeyPoints(p: DocParagraph, d: FormatPreset['dictation']): DocParagraph {
  if (HEADING_STYLES.has(p.style) || p.tocEntry !== undefined) return p
  const colors = new Set(d.colors.map((c) => c.toUpperCase()))
  const isKey = (r: DocRun): boolean => {
    if (r.kind === 'text') return r.text.trim() !== '' && (!d.bold || r.marks?.bold === true) && colors.has((r.marks?.color ?? '').toUpperCase())
    if (r.kind === 'math') return (!d.bold || r.bold === true) && colors.has((r.color ?? '').toUpperCase())
    return false
  }
  // 表格单元格中的重点同样挖空
  const blankRuns = (input: DocRun[]): DocRun[] => {
    const runs: DocRun[] = []
    let width = 0
    const flush = (): void => {
      if (width > 0) runs.push({ kind: 'blank', widthChars: Math.max(d.minChars, Math.ceil(width) + 1) })
      width = 0
    }
    for (const r of input) {
      if (isKey(r)) width += r.kind === 'text' ? textWidthChars(r.text) : 5
      else {
        flush()
        runs.push(
          r.kind === 'table'
            ? {
                ...r,
                table: {
                  ...r.table,
                  rows: r.table.rows.map((row) => ({ ...row, cells: row.cells.map((c) => ({ ...c, paragraphs: c.paragraphs.map((cp) => ({ ...cp, runs: blankRuns(cp.runs) })) })) }))
                }
              }
            : r
        )
      }
    }
    flush()
    return runs
  }
  const hasKey = (runs: DocRun[]): boolean => runs.some((r) => isKey(r) || (r.kind === 'table' && r.table.rows.some((row) => row.cells.some((c) => c.paragraphs.some((cp) => hasKey(cp.runs))))))
  if (!hasKey(p.runs)) return p
  return { ...p, runs: blankRuns(p.runs) }
}

/** 文字宽度（以字为单位）：汉字与全角符号 1，其余 0.5 */
function textWidthChars(s: string): number {
  let w = 0
  for (const ch of s) w += /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF\u3000-\u303F]/.test(ch) ? 1 : 0.5
  return w
}
