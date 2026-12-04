import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { existingExportFiles } from '../src/main/export-io'

const temps: string[] = []

afterEach(() => {
  while (temps.length > 0) rmSync(temps.pop()!, { recursive: true, force: true })
})

describe('existingExportFiles 覆盖检查', () => {
  it('按所选格式检查 .docx 与 .pdf（含汇总文档）是否已存在', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tp-export-check-'))
    temps.push(dir)

    writeFileSync(join(dir, '(S)自感.docx'), '')
    writeFileSync(join(dir, '(T)自感.pdf'), '')
    writeFileSync(join(dir, '(T)自感(知识点重点难点).pdf'), '')

    expect(await existingExportFiles(dir, '自感', ['teacher', 'student'], true, ['docx'])).toEqual(['(S)自感.docx'])
    expect(await existingExportFiles(dir, '自感', ['teacher', 'student'], true, ['pdf'])).toEqual([
      '(T)自感.pdf',
      '(T)自感(知识点重点难点).pdf'
    ])
    expect(await existingExportFiles(dir, '自感', ['teacher', 'student'], true, ['docx', 'pdf'])).toEqual([
      '(S)自感.docx',
      '(T)自感.pdf',
      '(T)自感(知识点重点难点).pdf'
    ])
  })
})
