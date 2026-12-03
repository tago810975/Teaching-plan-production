import { describe, expect, it } from 'vitest'
import { nextCurrentAfterRemove, reorderItems } from '../../src/renderer/src/import/image-order'

const items = (...keys: string[]) => keys.map((key) => ({ key }))
const keys = (list: Array<{ key: string }>) => list.map((x) => x.key)

describe('截图缩略图重排与删除', () => {
  it('reorderItems 支持往前、往后、拖到开头与末尾，以及边界裁剪', () => {
    const src = items('a', 'b', 'c', 'd')
    // a 拖到 c 后（insertIndex = 3 -> dest = 2）
    expect(keys(reorderItems(src, 'a', 3))).toEqual(['b', 'c', 'a', 'd'])
    // c 拖到最前面（insertIndex = 0）
    expect(keys(reorderItems(src, 'c', 0))).toEqual(['c', 'a', 'b', 'd'])
    // b 拖到末尾（超出长度也会裁剪）
    expect(keys(reorderItems(src, 'b', 99))).toEqual(['a', 'c', 'd', 'b'])
    // 紧邻自身前后空隙不改动
    expect(keys(reorderItems(src, 'b', 1))).toEqual(['a', 'b', 'c', 'd'])
    expect(keys(reorderItems(src, 'b', 2))).toEqual(['a', 'b', 'c', 'd'])
    // 未知 key 保持原序
    expect(keys(reorderItems(src, 'missing', 0))).toEqual(['a', 'b', 'c', 'd'])
  })

  it('nextCurrentAfterRemove 删除当前或非当前截图后正确选择下一张', () => {
    const src = items('a', 'b', 'c')
    // 删除非当前选中的项时，保持当前选中不变
    expect(nextCurrentAfterRemove(src, 'b', 'a')).toBe('b')
    // 删除第一项 / 中间项时，顺延到后一张
    expect(nextCurrentAfterRemove(src, 'a', 'a')).toBe('b')
    expect(nextCurrentAfterRemove(src, 'b', 'b')).toBe('c')
    // 删除最后一项时，回退到前一张
    expect(nextCurrentAfterRemove(src, 'c', 'c')).toBe('b')
    // 仅剩一张并删除时返回 null
    expect(nextCurrentAfterRemove(items('a'), 'a', 'a')).toBeNull()
  })
})
