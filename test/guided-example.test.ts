import { expect, it } from 'vitest'
import { buildDocument } from '@core/document/build'
import { ROOMY_CELL_TWIP, RULE_LINE_TWIP } from '@core/document/styles'
import { createEmptyBundle, createQuestion, newId, para } from '@core/model/factory'
import { createGuidedExample } from '@core/model/lesson-modules'
import { countQuestions } from '@core/model/stats'
import { decodeBundle, encodeBundle } from '@core/project-file/codec'

it('教学案中的典型题模型可重复插入，读回后不占题号，学案书写格留白', async () => {
  const bundle = createEmptyBundle()
  for (const stem of ['例题甲', '例题乙']) {
    bundle.project.blocks.push(
      { id: newId(), type: 'question', question: createQuestion({ kind: 'solve', stem: [para(stem)] }) },
      ...createGuidedExample()
    )
  }
  const { project } = await decodeBundle(await encodeBundle(bundle, { appVersion: 'test' }))
  expect(countQuestions(project.blocks)).toBe(2)
  expect(new Set(project.blocks.map(b => b.id)).size).toBe(project.blocks.length)
  const teacher = buildDocument(project, 'teacher').paragraphs
  const student = buildDocument(project, 'student').paragraphs
  for (const ps of [teacher, student]) {
    expect(ps.filter(p => p.style === 'question').map(p => p.label)).toEqual(['1.', '2.'])
    expect(JSON.stringify(ps)).not.toContain('试一试')
    expect(project.blocks).toHaveLength(4)
  }
  const tables = (ps: typeof teacher) => ps.flatMap(p => p.runs.flatMap(r => r.kind === 'table' ? [r.table] : []))
  const originals = tables(teacher)
  const sheets = tables(student)
  expect(originals).toHaveLength(2)
  expect(sheets).toHaveLength(2)
  for (const table of [...originals, ...sheets]) {
    for (const row of table.rows) {
      for (const cell of row.cells) {
        for (const p of cell.paragraphs) {
          if (!p.ruleLine && p.runs.length) expect(p.font).toBe('song')
          for (const run of p.runs) if (run.kind === 'text') expect(run.marks?.font).toBe('song')
        }
      }
    }
  }
  sheets.forEach((sheet, i) => {
    const rows = originals[i]!.rows
    expect(sheet.rows[0]).toEqual(rows[0])
    expect(sheet.rows).toHaveLength(5)
    sheet.rows.slice(1).forEach(({ cells }, k) => {
      const [left, right] = rows[k + 1]!.cells
      expect(cells[0]).toEqual(left)
      expect(right!.paragraphs[0]!.runs.length).toBeGreaterThan(0)
      expect(cells[1]).toEqual({ paragraphs: [{ runs: [] }] })
      expect(sheet.rows[k + 1]!.minHeightTwip).toBe(right!.studentLines! * RULE_LINE_TWIP + 2 * ROOMY_CELL_TWIP.top)
    })
  })
})
