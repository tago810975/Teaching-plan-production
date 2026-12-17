import { describe, expect, it } from 'vitest'
import type { FileItem } from '../../src/renderer/src/home/FileTable'
import {
  filterFileItems,
  groupByTimeDistribution,
  HOME_SORT_STORAGE_KEY,
  RECENT_SORT,
  readSavedFileSort,
  sortFileItems,
  toggleSort,
  writeSavedFileSort
} from '../../src/renderer/src/home/file-sort'

const item = (partial: Partial<FileItem> & { path: string; name: string }): FileItem => ({
  kind: 'project',
  fileName: partial.fileName ?? `${partial.name}.tplan`,
  status: 'ok',
  ...partial
})

describe('首页文件排序与修改时间分布', () => {
  it('toggleSort 同字段切换方向，切字段时名称默认升序、修改时间默认降序', () => {
    expect(toggleSort({ field: 'modifiedAt', dir: 'desc' }, 'modifiedAt')).toEqual({ field: 'modifiedAt', dir: 'asc' })
    expect(toggleSort({ field: 'modifiedAt', dir: 'desc' }, 'name')).toEqual({ field: 'name', dir: 'asc' })
    expect(toggleSort({ field: 'name', dir: 'asc' }, 'name')).toEqual({ field: 'name', dir: 'desc' })
    expect(toggleSort({ field: 'name', dir: 'desc' }, 'modifiedAt')).toEqual({ field: 'modifiedAt', dir: 'desc' })
  })

  it('sortFileItems：文件夹始终排在文档前，支持中文自然数字按名称排序及按修改时间排序', () => {
    const list: FileItem[] = [
      item({ path: 'E:/10.tplan', name: '第10讲 交变电流', modifiedAt: '2026-12-03T10:00:00.000Z' }),
      item({ path: 'E:/2.tplan', name: '第2讲 自感', modifiedAt: '2026-12-04T09:00:00.000Z' }),
      item({ path: 'E:/missing.tplan', name: '无时间文件', status: 'missing' }),
      item({ path: 'E:/dir-b', name: 'B目录', kind: 'folder', fileName: 'B目录' }),
      item({ path: 'E:/dir-a', name: 'A目录', kind: 'folder', fileName: 'A目录' })
    ]

    expect(sortFileItems(list, { field: 'name', dir: 'asc' }).map((x) => x.name)).toEqual([
      'A目录',
      'B目录',
      '第2讲 自感',
      '第10讲 交变电流',
      '无时间文件'
    ])

    expect(sortFileItems(list, { field: 'name', dir: 'desc' }).map((x) => x.name)).toEqual([
      'B目录',
      'A目录',
      '无时间文件',
      '第10讲 交变电流',
      '第2讲 自感'
    ])

    expect(sortFileItems(list, { field: 'modifiedAt', dir: 'desc' }).map((x) => x.name)).toEqual([
      'A目录',
      'B目录',
      '第2讲 自感',
      '第10讲 交变电流',
      '无时间文件'
    ])

    expect(sortFileItems(list, { field: 'modifiedAt', dir: 'asc' }).map((x) => x.name)).toEqual([
      'A目录',
      'B目录',
      '第10讲 交变电流',
      '第2讲 自感',
      '无时间文件'
    ])
  })

  it('groupByTimeDistribution 按本地日历划分文件夹、今天、昨天、近 7 天、近 30 天、更早与失效项', () => {
    const now = new Date(2026, 11, 4, 14, 0, 0) // 2026-12-04 14:00 本地时间
    const mkLocal = (y: number, mZero: number, d: number, h = 10): string => new Date(y, mZero, d, h, 0, 0).toISOString()

    const list: FileItem[] = [
      item({ path: 'E:/dir', name: '专题目录', kind: 'folder', fileName: '专题目录' }),
      item({ path: 'E:/t.tplan', name: '今天教案', modifiedAt: mkLocal(2026, 11, 4, 9) }),
      item({ path: 'E:/y.tplan', name: '昨天教案', modifiedAt: mkLocal(2026, 11, 3, 18) }),
      item({ path: 'E:/w.tplan', name: '四天前教案', modifiedAt: mkLocal(2026, 10, 30, 12) }),
      item({ path: 'E:/m.tplan', name: '两周前教案', modifiedAt: mkLocal(2026, 10, 20, 12) }),
      item({ path: 'E:/o.tplan', name: '两个月前教案', modifiedAt: mkLocal(2026, 9, 1, 12) }),
      item({ path: 'E:/x.tplan', name: '丢失教案', status: 'missing' })
    ]

    const sorted = sortFileItems(list, { field: 'modifiedAt', dir: 'desc' })
    const sections = groupByTimeDistribution(sorted, now)

    expect(sections.map((s) => `${s.label}:${s.items.map((i) => i.name).join(',')}`)).toEqual([
      '文件夹:专题目录',
      '今天:今天教案',
      '昨天:昨天教案',
      '近 7 天:四天前教案',
      '近 30 天:两周前教案',
      '更早:两个月前教案',
      '其他 / 失效:丢失教案'
    ])
  })

  it('filterFileItems 支持隐藏或显示 Word (.docx) 文件及关键词筛选', () => {
    const list: FileItem[] = [
      item({ path: 'E:/dir', name: '物理资料', kind: 'folder', fileName: '物理资料' }),
      item({ path: 'E:/a.tplan', name: '自感教案', kind: 'project', fileName: '自感.tplan' }),
      item({ path: 'E:/b.docx', name: '自感原题.docx', kind: 'docx', fileName: '自感原题.docx' })
    ]

    expect(filterFileItems(list, { query: '', showWordFiles: false }).map((x) => x.kind)).toEqual(['folder', 'project'])
    expect(filterFileItems(list, { query: '', showWordFiles: true }).map((x) => x.kind)).toEqual(['folder', 'project', 'docx'])
    expect(filterFileItems(list, { query: '自感', showWordFiles: false }).map((x) => x.name)).toEqual(['自感教案'])
    expect(filterFileItems(list, { query: '自感', showWordFiles: true }).map((x) => x.name)).toEqual(['自感教案', '自感原题.docx'])
  })

  it('readSavedFileSort / writeSavedFileSort 持久化记忆上次排序方式并在异常数据时安全回退', () => {
    const store = new Map<string, string>()
    const mockStorage: Pick<Storage, 'getItem' | 'setItem'> = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => {
        store.set(k, v)
      }
    }

    expect(readSavedFileSort(mockStorage)).toBeNull()
    writeSavedFileSort({ field: 'name', dir: 'asc' }, mockStorage)
    expect(readSavedFileSort(mockStorage)).toEqual({ field: 'name', dir: 'asc' })

    writeSavedFileSort({ field: 'modifiedAt', dir: 'asc' }, mockStorage)
    expect(readSavedFileSort(mockStorage)).toEqual({ field: 'modifiedAt', dir: 'asc' })

    store.set(HOME_SORT_STORAGE_KEY, '{invalid-json')
    expect(readSavedFileSort(mockStorage)).toBeNull()

    store.set(HOME_SORT_STORAGE_KEY, JSON.stringify({ field: 'unknown', dir: 'asc' }))
    expect(readSavedFileSort(mockStorage)).toBeNull()
  })
})

it('最近按打开时间分组，未修改的旧学案排在今天，未打开的库文件单列', () => {
  const old = item({ path: 'a', name: '旧学案', modifiedAt: '2020-01-01', openedAt: '2026-12-16T09:00:00' })
  const yesterday = item({ path: 'b', name: '昨天', openedAt: '2026-12-15T12:00:00' })
  const library = item({ path: 'c', name: '库文件', modifiedAt: '2026-12-16T10:00:00' })
  const sorted = sortFileItems([library, yesterday, old], RECENT_SORT)
  expect(groupByTimeDistribution(sorted, new Date(2026, 11, 16), 'openedAt')).toMatchObject([
    { key: 'today', items: [old] },
    { key: 'yesterday', items: [yesterday] },
    { key: 'library', items: [library] }
  ])
  expect(sortFileItems(sorted, { field: 'modifiedAt', dir: 'desc' })[0]).toBe(library)
})
