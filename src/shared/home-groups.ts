/**
 * 首页左侧栏的“常用目录（挂载）”与“文档分组（虚拟分组）”数据结构及纯函数。
 * 主进程、渲染进程与测试共用。
 */

export interface PinnedFolder {
  id: string
  path: string
  /** 自定义别名；未设时显示目录末级名称 */
  label?: string
}

export interface DocGroup {
  id: string
  name: string
  /** 组内文档的完整路径列表（顺序即显示顺序） */
  files: string[]
}

export interface HomeOrganization {
  pinnedFolders: PinnedFolder[]
  docGroups: DocGroup[]
}

export const EMPTY_HOME_ORGANIZATION: HomeOrganization = {
  pinnedFolders: [],
  docGroups: []
}

/** Windows 下不区分大小写，统一正斜杠并去掉末尾分隔符（盘符保留，如 e:） */
export function normalizePathKey(p: string): string {
  const trimmed = p.trim().replace(/\\/g, '/')
  if (/^[a-zA-Z]:\/?$/.test(trimmed)) return trimmed.slice(0, 2).toLowerCase()
  const stripped = trimmed.replace(/\/+$/, '')
  return (stripped === '' && trimmed.startsWith('/') ? '/' : stripped).toLowerCase()
}

/** 取文件夹显示用的末级名称；盘符根路径保留原文 */
export function folderLeafName(p: string): string {
  const trimmed = p.trim()
  if (/^[a-zA-Z]:[\\/]?$/.test(trimmed)) return trimmed.slice(0, 2) + '\\'
  const clean = trimmed.replace(/[\\/]+$/, '')
  if (clean === '') return trimmed
  const seg = clean.split(/[\\/]/).pop()
  return seg !== undefined && seg !== '' ? seg : trimmed
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

/** 读取/写入持久化前清洗校验，去重且忽略非法项 */
export function sanitizeHomeOrganization(raw: unknown): HomeOrganization {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { pinnedFolders: [], docGroups: [] }
  }
  const rec = raw as Record<string, unknown>

  const pinnedFolders: PinnedFolder[] = []
  const seenPaths = new Set<string>()
  const seenPinIds = new Set<string>()
  if (Array.isArray(rec.pinnedFolders)) {
    for (const item of rec.pinnedFolders) {
      if (typeof item !== 'object' || item === null) continue
      const obj = item as Record<string, unknown>
      if (typeof obj.path !== 'string') continue
      const path = obj.path.trim()
      if (path === '') continue
      const key = normalizePathKey(path)
      if (seenPaths.has(key)) continue
      seenPaths.add(key)

      let id = typeof obj.id === 'string' && obj.id.trim() !== '' ? obj.id.trim() : makeId('pf')
      while (seenPinIds.has(id)) id = makeId('pf')
      seenPinIds.add(id)

      const label = typeof obj.label === 'string' ? obj.label.trim() : ''
      pinnedFolders.push(
        label !== '' && label !== folderLeafName(path)
          ? { id, path, label }
          : { id, path }
      )
    }
  }

  const docGroups: DocGroup[] = []
  const seenGroupIds = new Set<string>()
  if (Array.isArray(rec.docGroups)) {
    for (const item of rec.docGroups) {
      if (typeof item !== 'object' || item === null) continue
      const obj = item as Record<string, unknown>
      if (typeof obj.name !== 'string') continue
      const name = obj.name.trim()
      if (name === '') continue

      const id = typeof obj.id === 'string' && obj.id.trim() !== '' ? obj.id.trim() : makeId('grp')
      if (seenGroupIds.has(id)) continue
      seenGroupIds.add(id)

      const files: string[] = []
      const seenFiles = new Set<string>()
      if (Array.isArray(obj.files)) {
        for (const f of obj.files) {
          if (typeof f !== 'string') continue
          const filePath = f.trim()
          if (filePath === '') continue
          const fKey = normalizePathKey(filePath)
          if (seenFiles.has(fKey)) continue
          seenFiles.add(fKey)
          files.push(filePath)
        }
      }
      docGroups.push({ id, name, files })
    }
  }

  return { pinnedFolders, docGroups }
}

export function isFolderPinned(org: HomeOrganization, dirPath: string): PinnedFolder | undefined {
  const key = normalizePathKey(dirPath)
  if (key === '') return undefined
  return org.pinnedFolders.find((pf) => normalizePathKey(pf.path) === key)
}

export function addPinnedFolder(
  org: HomeOrganization,
  dirPath: string,
  label?: string
): { org: HomeOrganization; folder: PinnedFolder; added: boolean } {
  const cleanPath = dirPath.trim()
  const existing = isFolderPinned(org, cleanPath)
  if (existing !== undefined) {
    return { org, folder: existing, added: false }
  }
  const cleanLabel = label?.trim() ?? ''
  const folder: PinnedFolder =
    cleanLabel !== '' && cleanLabel !== folderLeafName(cleanPath)
      ? { id: makeId('pf'), path: cleanPath, label: cleanLabel }
      : { id: makeId('pf'), path: cleanPath }
  return {
    org: { ...org, pinnedFolders: [...org.pinnedFolders, folder] },
    folder,
    added: true
  }
}

export function removePinnedFolder(org: HomeOrganization, id: string): HomeOrganization {
  const next = org.pinnedFolders.filter((pf) => pf.id !== id)
  return next.length === org.pinnedFolders.length ? org : { ...org, pinnedFolders: next }
}

export function renamePinnedFolder(org: HomeOrganization, id: string, label: string): HomeOrganization {
  const trimmed = label.trim()
  return {
    ...org,
    pinnedFolders: org.pinnedFolders.map((pf) => {
      if (pf.id !== id) return pf
      if (trimmed === '' || trimmed === folderLeafName(pf.path)) {
        return { id: pf.id, path: pf.path }
      }
      return { id: pf.id, path: pf.path, label: trimmed }
    })
  }
}

function moveItem<T>(list: T[], index: number, delta: -1 | 1): T[] {
  const target = index + delta
  if (index < 0 || target < 0 || target >= list.length) return list
  const copy = list.slice()
  const [item] = copy.splice(index, 1)
  copy.splice(target, 0, item!)
  return copy
}

export function movePinnedFolder(org: HomeOrganization, id: string, delta: -1 | 1): HomeOrganization {
  const idx = org.pinnedFolders.findIndex((pf) => pf.id === id)
  if (idx < 0) return org
  const next = moveItem(org.pinnedFolders, idx, delta)
  return next === org.pinnedFolders ? org : { ...org, pinnedFolders: next }
}

export function createDocGroup(org: HomeOrganization, name: string): { org: HomeOrganization; group: DocGroup } | null {
  const trimmed = name.trim()
  if (trimmed === '') return null
  let id = makeId('grp')
  while (org.docGroups.some((g) => g.id === id)) id = makeId('grp')
  const group: DocGroup = { id, name: trimmed, files: [] }
  return {
    org: { ...org, docGroups: [...org.docGroups, group] },
    group
  }
}

export function renameDocGroup(org: HomeOrganization, id: string, name: string): HomeOrganization {
  const trimmed = name.trim()
  if (trimmed === '') return org
  return {
    ...org,
    docGroups: org.docGroups.map((g) => (g.id === id ? { ...g, name: trimmed } : g))
  }
}

export function deleteDocGroup(org: HomeOrganization, id: string): HomeOrganization {
  const next = org.docGroups.filter((g) => g.id !== id)
  return next.length === org.docGroups.length ? org : { ...org, docGroups: next }
}

export function moveDocGroup(org: HomeOrganization, id: string, delta: -1 | 1): HomeOrganization {
  const idx = org.docGroups.findIndex((g) => g.id === id)
  if (idx < 0) return org
  const next = moveItem(org.docGroups, idx, delta)
  return next === org.docGroups ? org : { ...org, docGroups: next }
}

export function reorderDocGroup(org: HomeOrganization, fromId: string, toId: string): HomeOrganization {
  if (fromId === toId) return org
  const fromIdx = org.docGroups.findIndex((g) => g.id === fromId)
  const toIdx = org.docGroups.findIndex((g) => g.id === toId)
  if (fromIdx < 0 || toIdx < 0) return org
  const next = org.docGroups.slice()
  const [moved] = next.splice(fromIdx, 1)
  next.splice(toIdx, 0, moved!)
  return { ...org, docGroups: next }
}

export function reorderDocGroups(org: HomeOrganization, orderedIds: string[]): HomeOrganization {
  const byId = new Map(org.docGroups.map((g) => [g.id, g]))
  const next: DocGroup[] = []
  const seen = new Set<string>()
  for (const id of orderedIds) {
    if (seen.has(id)) continue
    const g = byId.get(id)
    if (g !== undefined) {
      seen.add(id)
      next.push(g)
    }
  }
  for (const g of org.docGroups) {
    if (!seen.has(g.id)) next.push(g)
  }
  if (next.length === org.docGroups.length && next.every((g, i) => g.id === org.docGroups[i]!.id)) {
    return org
  }
  return { ...org, docGroups: next }
}

export function addFilesToGroup(org: HomeOrganization, groupId: string, filePaths: string[]): HomeOrganization {
  if (filePaths.length === 0) return org
  return {
    ...org,
    docGroups: org.docGroups.map((g) => {
      if (g.id !== groupId) return g
      const existingKeys = new Set(g.files.map(normalizePathKey))
      const added: string[] = []
      for (const raw of filePaths) {
        const p = raw.trim()
        if (p === '') continue
        const k = normalizePathKey(p)
        if (existingKeys.has(k)) continue
        existingKeys.add(k)
        added.push(p)
      }
      return added.length === 0 ? g : { ...g, files: [...g.files, ...added] }
    })
  }
}

export function removeFileFromGroup(org: HomeOrganization, groupId: string, filePath: string): HomeOrganization {
  const targetKey = normalizePathKey(filePath)
  return {
    ...org,
    docGroups: org.docGroups.map((g) => {
      if (g.id !== groupId) return g
      const next = g.files.filter((f) => normalizePathKey(f) !== targetKey)
      return next.length === g.files.length ? g : { ...g, files: next }
    })
  }
}

export function removeFilesFromGroup(org: HomeOrganization, groupId: string, filePaths: string[]): HomeOrganization {
  if (filePaths.length === 0) return org
  const targets = new Set(filePaths.map(normalizePathKey))
  return {
    ...org,
    docGroups: org.docGroups.map((g) => {
      if (g.id !== groupId) return g
      const next = g.files.filter((f) => !targets.has(normalizePathKey(f)))
      return next.length === g.files.length ? g : { ...g, files: next }
    })
  }
}

export function applyFileGroupsBatch(
  org: HomeOrganization,
  filePaths: string[],
  addGroupIds: string[],
  removeGroupIds: string[]
): HomeOrganization {
  const cleanPaths = filePaths.map((p) => p.trim()).filter((p) => p !== '')
  if (cleanPaths.length === 0) return org
  const addSet = new Set(addGroupIds)
  const removeSet = new Set(removeGroupIds)
  if (addSet.size === 0 && removeSet.size === 0) return org
  const targetKeys = new Set(cleanPaths.map(normalizePathKey))

  let changed = false
  const docGroups = org.docGroups.map((g) => {
    if (addSet.has(g.id)) {
      const existing = new Set(g.files.map(normalizePathKey))
      const extra: string[] = []
      for (const p of cleanPaths) {
        const k = normalizePathKey(p)
        if (!existing.has(k)) {
          existing.add(k)
          extra.push(p)
        }
      }
      if (extra.length > 0) {
        changed = true
        return { ...g, files: [...g.files, ...extra] }
      }
      return g
    }
    if (removeSet.has(g.id)) {
      const next = g.files.filter((f) => !targetKeys.has(normalizePathKey(f)))
      if (next.length !== g.files.length) {
        changed = true
        return { ...g, files: next }
      }
    }
    return g
  })

  return changed ? { ...org, docGroups } : org
}

export function setFileGroups(org: HomeOrganization, filePath: string, groupIds: string[]): HomeOrganization {
  const cleanPath = filePath.trim()
  if (cleanPath === '') return org
  const targetKey = normalizePathKey(cleanPath)
  const wanted = new Set(groupIds)
  return {
    ...org,
    docGroups: org.docGroups.map((g) => {
      const has = g.files.some((f) => normalizePathKey(f) === targetKey)
      if (wanted.has(g.id)) {
        return has ? g : { ...g, files: [...g.files, cleanPath] }
      }
      return has ? { ...g, files: g.files.filter((f) => normalizePathKey(f) !== targetKey) } : g
    })
  }
}

export function groupsContainingFile(org: HomeOrganization, filePath: string): Array<{ id: string; name: string }> {
  const targetKey = normalizePathKey(filePath)
  return org.docGroups
    .filter((g) => g.files.some((f) => normalizePathKey(f) === targetKey))
    .map((g) => ({ id: g.id, name: g.name }))
}

export function renamePathInOrganization(
  org: HomeOrganization,
  fromPath: string,
  toPath: string
): { org: HomeOrganization; changed: boolean } {
  const fromKey = normalizePathKey(fromPath)
  let changed = false

  const pinnedFolders = org.pinnedFolders.map((pf) => {
    if (normalizePathKey(pf.path) === fromKey && pf.path !== toPath) {
      changed = true
      return { ...pf, path: toPath }
    }
    return pf
  })

  const docGroups = org.docGroups.map((g) => {
    let groupChanged = false
    const seen = new Set<string>()
    const files: string[] = []
    for (const f of g.files) {
      const mapped = normalizePathKey(f) === fromKey ? toPath : f
      if (mapped !== f) groupChanged = true
      const k = normalizePathKey(mapped)
      if (!seen.has(k)) {
        seen.add(k)
        files.push(mapped)
      } else {
        groupChanged = true
      }
    }
    if (groupChanged) changed = true
    return groupChanged ? { ...g, files } : g
  })

  return changed ? { org: { pinnedFolders, docGroups }, changed: true } : { org, changed: false }
}

export function removePathFromOrganization(
  org: HomeOrganization,
  filePath: string
): { org: HomeOrganization; changed: boolean } {
  const targetKey = normalizePathKey(filePath)
  let changed = false
  const docGroups = org.docGroups.map((g) => {
    const next = g.files.filter((f) => normalizePathKey(f) !== targetKey)
    if (next.length !== g.files.length) {
      changed = true
      return { ...g, files: next }
    }
    return g
  })
  return changed ? { org: { ...org, docGroups }, changed: true } : { org, changed: false }
}
