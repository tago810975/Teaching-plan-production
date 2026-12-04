import { describe, expect, it } from 'vitest'
import { prunePathSelection, selectPathRange, togglePathSelection } from '../../src/renderer/src/home/file-selection'

describe('首页文件多选辅助函数', () => {
  const ordered = ['E:/a.tplan', 'E:/b.tplan', 'E:/c.docx', 'E:/d.tplan']

  it('togglePathSelection 切换选中并始终保持列表显示顺序', () => {
    const s1 = togglePathSelection([], ordered, 'E:/c.docx')
    expect(s1).toEqual(['E:/c.docx'])
    const s2 = togglePathSelection(s1, ordered, 'E:/a.tplan')
    expect(s2).toEqual(['E:/a.tplan', 'E:/c.docx'])
    const s3 = togglePathSelection(s2, ordered, 'E:/c.docx')
    expect(s3).toEqual(['E:/a.tplan'])
    expect(togglePathSelection(s3, ordered, 'E:/not-in-list.tplan')).toEqual(['E:/a.tplan'])
  })

  it('selectPathRange 支持正向、反向 Shift 连选及无锚点回退', () => {
    expect(selectPathRange(ordered, 'E:/a.tplan', 'E:/c.docx')).toEqual(['E:/a.tplan', 'E:/b.tplan', 'E:/c.docx'])
    expect(selectPathRange(ordered, 'E:/d.tplan', 'E:/b.tplan')).toEqual(['E:/b.tplan', 'E:/c.docx', 'E:/d.tplan'])
    expect(selectPathRange(ordered, null, 'E:/c.docx')).toEqual(['E:/c.docx'])
    expect(selectPathRange(ordered, 'E:/missing.tplan', 'E:/b.tplan')).toEqual(['E:/b.tplan'])
    expect(selectPathRange(ordered, 'E:/a.tplan', 'E:/missing.tplan')).toEqual([])
  })

  it('prunePathSelection 清理已移除或被过滤掉的路径并按新顺序重排', () => {
    const nextOrder = ['E:/d.tplan', 'E:/a.tplan']
    expect(prunePathSelection(['E:/a.tplan', 'E:/c.docx', 'E:/d.tplan'], nextOrder)).toEqual(['E:/d.tplan', 'E:/a.tplan'])
    expect(prunePathSelection(['E:/c.docx'], nextOrder)).toEqual([])
  })
})
