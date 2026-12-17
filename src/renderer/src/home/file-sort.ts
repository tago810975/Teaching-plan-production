/**
 * 首页文档列表的排序（按名称 / 修改时间 / 打开时间）与修改时间分布分组纯函数。
 */
import type { FileItem } from './FileTable'

export type SortField = 'name' | 'modifiedAt' | 'openedAt'
export type SortDir = 'asc' | 'desc'

export interface FileSort {
  field: SortField
  dir: SortDir
}

export interface FileSection {
  key: string
  label: string
  items: FileItem[]
}

const COLLATOR = new Intl.Collator('zh-CN', { numeric: true })
const DAY_MS = 86_400_000

export const HOME_SORT_STORAGE_KEY = 'home.fileSort'
export const RECENT_SORT: FileSort = { field: 'openedAt', dir: 'desc' }
export const DEFAULT_HOME_SORT: FileSort = { field: 'modifiedAt', dir: 'desc' }

export function parseSavedFileSort(raw: string | null): FileSort | null {
  if (raw === null || raw.trim() === '') return null
  try {
    const parsed = JSON.parse(raw) as unknown
    if (typeof parsed !== 'object' || parsed === null) return null
    const obj = parsed as Record<string, unknown>
    const field = obj.field === 'name' || obj.field === 'modifiedAt' ? obj.field : null
    const dir = obj.dir === 'asc' || obj.dir === 'desc' ? obj.dir : null
    if (field === null || dir === null) return null
    return { field, dir }
  } catch {
    return null
  }
}

export function readSavedFileSort(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): FileSort | null {
  try {
    return parseSavedFileSort(storage?.getItem(HOME_SORT_STORAGE_KEY) ?? null)
  } catch {
    return null
  }
}

export function writeSavedFileSort(sort: FileSort, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(HOME_SORT_STORAGE_KEY, JSON.stringify(sort))
  } catch {
    // 忽略无 localStorage 的环境（如 Node 单测）
  }
}

export function toggleSort(current: FileSort, field: SortField): FileSort {
  if (current.field === field) {
    return { field, dir: current.dir === 'asc' ? 'desc' : 'asc' }
  }
  return { field, dir: field === 'name' ? 'asc' : 'desc' }
}

function compareByName(a: FileItem, b: FileItem): number {
  return COLLATOR.compare(a.name, b.name) || COLLATOR.compare(a.fileName, b.fileName)
}

function validTimestamp(iso: string | undefined): number | null {
  if (iso === undefined) return null
  const t = Date.parse(iso)
  return Number.isNaN(t) ? null : t
}

export function filterFileItems(
  items: readonly FileItem[],
  options: { query: string; showWordFiles: boolean }
): FileItem[] {
  const q = options.query.trim().toLowerCase()
  return items.filter((i) => {
    if (!options.showWordFiles && i.kind === 'docx') return false
    if (q === '') return true
    return i.name.toLowerCase().includes(q) || i.fileName.toLowerCase().includes(q)
  })
}

export function sortFileItems(items: FileItem[], sort: FileSort): FileItem[] {
  const folderDir = sort.field === 'name' && sort.dir === 'desc' ? -1 : 1
  return items.slice().sort((a, b) => {
    const aFolder = a.kind === 'folder'
    const bFolder = b.kind === 'folder'
    if (aFolder !== bFolder) return aFolder ? -1 : 1
    if (aFolder && bFolder) return compareByName(a, b) * folderDir

    if (sort.field === 'name') {
      return compareByName(a, b) * (sort.dir === 'desc' ? -1 : 1)
    }

    const ta = validTimestamp(a[sort.field])
    const tb = validTimestamp(b[sort.field])
    if (sort.field === 'openedAt' && ta === null && tb === null) {
      return (validTimestamp(b.modifiedAt) ?? 0) - (validTimestamp(a.modifiedAt) ?? 0) || compareByName(a, b)
    }
    if (ta === null && tb === null) return compareByName(a, b)
    if (ta === null) return 1
    if (tb === null) return -1
    if (ta !== tb) return sort.dir === 'desc' ? tb - ta : ta - tb
    return compareByName(a, b)
  })
}

function bucketForTime(iso: string | undefined, startOfToday: number): { key: string; label: string } {
  const ts = validTimestamp(iso)
  if (ts === null) return { key: 'unknown', label: '其他 / 失效' }
  if (ts >= startOfToday) return { key: 'today', label: '今天' }
  if (ts >= startOfToday - DAY_MS) return { key: 'yesterday', label: '昨天' }
  if (ts >= startOfToday - 6 * DAY_MS) return { key: 'week', label: '近 7 天' }
  if (ts >= startOfToday - 29 * DAY_MS) return { key: 'month', label: '近 30 天' }
  return { key: 'older', label: '更早' }
}

/** 按打开或修改时间把文档分成“今天 / 昨天 / 近 7 天 / 近 30 天 / 更早”，保持原排序顺序 */
export function groupByTimeDistribution(sortedItems: FileItem[], now: Date = new Date(), field: 'modifiedAt' | 'openedAt' = 'modifiedAt'): FileSection[] {
  const folders: FileItem[] = []
  const files: FileItem[] = []
  for (const item of sortedItems) {
    if (item.kind === 'folder') folders.push(item)
    else files.push(item)
  }

  const sections: FileSection[] = []
  if (folders.length > 0) {
    sections.push({ key: 'folders', label: '文件夹', items: folders })
  }

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const byKey = new Map<string, FileSection>()
  for (const item of files) {
    const { key, label } = field === 'openedAt' && validTimestamp(item.openedAt) === null
      ? { key: 'library', label: '其他教学案' }
      : bucketForTime(item[field], startOfToday)
    let sec = byKey.get(key)
    if (sec === undefined) {
      sec = { key, label, items: [] }
      byKey.set(key, sec)
      sections.push(sec)
    }
    sec.items.push(item)
  }

  return sections
}
