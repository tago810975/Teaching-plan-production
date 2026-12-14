// 用同一台机器的 Poppler 逐页渲染，忽略 PDF 内部对象编号及文件时间。
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const [before, after] = process.argv.slice(2)
if (!before || !after) throw new Error('请传入重构前、后的两个 PDF 输出目录')
function pages(file) {
  const info = execFileSync('pdfinfo', [file], { encoding: 'utf8' })
  const count = Number(/^Pages:\s+(\d+)/m.exec(info)?.[1])
  assert.ok(count > 0, file)
  return Array.from({ length: count }, (_, index) => {
    const page = String(index + 1)
    const pixels = execFileSync('pdftoppm', ['-r', '120', '-f', page, '-l', page, file], { maxBuffer: 16 * 1024 * 1024 })
    assert.equal(pixels.toString('ascii', 0, 2), 'P6')
    return createHash('sha256').update(pixels).digest('hex')
  })
}

const names = process.argv.includes('--scale')
  ? [10, 50, 100].flatMap(n => [1, 2].flatMap(i => ['T', 'S'].map(v => `(${v})pages-${n}-${i}.pdf`)))
  : ['(T)sample.pdf', '(S)sample.pdf']
for (const name of names) {
  const baseline = pages(join(before, name))
  if (process.argv.includes('--scale')) assert.equal(baseline.length, Number(name.split('-')[1]))
  assert.deepEqual(pages(join(after, name)), baseline, name)
  console.log(name, baseline.length, '页一致')
}
