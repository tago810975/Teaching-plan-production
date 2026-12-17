/**
 * 首页（参照 WPS / Ulysses / Zotero）：左侧栏是新建 / 打开、最近、教学案库（可展开）、
 * 常用目录（📌 挂载任意目录）、文档分组（🗂 棋盘总览与虚拟分组）和可折叠的本地文件夹；右侧列出文件。
 * 支持按名称 / 最后修改时间排序及时间分布展示，右键或拖拽归组、导出 Word / PDF、重命名、删除等。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Pin } from 'lucide-react'
import type { FolderListing, GroupFileItem, HomeOrganization, LibraryListing, LocalPlace, OpenedProject, ProjectListItem } from '@shared/ipc'
import {
  addFilesToGroup,
  addPinnedFolder,
  applyFileGroupsBatch,
  createDocGroup,
  deleteDocGroup,
  EMPTY_HOME_ORGANIZATION,
  folderLeafName,
  groupsContainingFile,
  isFolderPinned,
  moveDocGroup,
  movePinnedFolder,
  normalizePathKey,
  removeFileFromGroup,
  removeFilesFromGroup,
  removePinnedFolder,
  renameDocGroup,
  renamePinnedFolder,
  reorderDocGroups,
  type DocGroup
} from '@shared/home-groups'
import type { ProjectBundle } from '@core/model/types'
import type { ExtractMode, ExtractSource } from '@core/model/extract-sections'
import { ExtractSectionsDialog } from '../ExtractSectionsDialog'
import { ExportDialog, ExportDoneNotice } from '../export/ExportDialog'
import {
  DEFAULT_HOME_SORT,
  RECENT_SORT,
  filterFileItems,
  readSavedFileSort,
  sortFileItems,
  toggleSort,
  writeSavedFileSort,
  type FileSort,
  type SortField
} from './file-sort'
import { CompileBookDialog } from './CompileBookDialog'
import { FileTable, stem, type FileActions, type FileItem } from './FileTable'
import { GroupAssignDialog } from './GroupAssignDialog'
import { GroupsGridView } from './GroupsGridView'
import { HomeSidebar, samePath, type HomeView } from './HomeSidebar'
import { TemplatesDialog } from './TemplatesDialog'
import { SettingsDialog } from './SettingsDialog'
import { KbView } from './KbView'
import { CollageText } from '../theme/CollageText'
import { NoirGround } from '../theme/NoirGround'
import { TideGround } from '../theme/TideGround'

interface Props {
  /** 是否处于激活可见状态（切到编辑器标签页时保活隐藏） */
  active?: boolean
  /** 已在标签页中打开的文件：不能在首页删除（先关闭标签页） */
  openPaths: string[]
  kbSaveNonce?: number
  onOpen: (filePath: string, focusBlockId?: string) => void
  onOpenBundle?: (bundle: ProjectBundle, filePath: string | null) => void
  onOpenOther: () => Promise<boolean>
  onNew: () => void
  onOpenDemo: () => void
  onRename: (filePath: string, newStem: string) => Promise<string | null>
  /** 从 Word 文档新建；给出 filePath 时直接用这个文档 */
  onCreateFromDocx: (filePath?: string) => void
}

const SHOW_WORD_STORAGE_KEY = 'home.showWordFiles'
const HOME_SIDE_STORAGE_KEY = 'home.sidebarWidth'
const HOME_SIDE_DEFAULT = 284
const HOME_SIDE_MIN = 220
const HOME_SIDE_MAX = 440

function clampSideWidth(w: number): number {
  return Math.max(HOME_SIDE_MIN, Math.min(HOME_SIDE_MAX, Math.round(w)))
}

function readSideWidth(): number {
  try {
    const raw = globalThis.localStorage?.getItem(HOME_SIDE_STORAGE_KEY)
    const n = raw !== null && raw !== undefined ? Number(raw) : NaN
    return Number.isFinite(n) ? clampSideWidth(n) : HOME_SIDE_DEFAULT
  } catch {
    return HOME_SIDE_DEFAULT
  }
}

function writeSideWidth(w: number): void {
  try {
    globalThis.localStorage?.setItem(HOME_SIDE_STORAGE_KEY, String(clampSideWidth(w)))
  } catch {
    // 忽略无 localStorage 的环境（如 Node 单测）
  }
}

function readShowWordFiles(): boolean {
  try {
    return globalThis.localStorage?.getItem(SHOW_WORD_STORAGE_KEY) !== '0'
  } catch {
    return true
  }
}

function writeShowWordFiles(show: boolean): void {
  try {
    globalThis.localStorage?.setItem(SHOW_WORD_STORAGE_KEY, show ? '1' : '0')
  } catch {
    // 忽略无 localStorage 的环境（如 Node 单测）
  }
}

export function HomeScreen({ active = true, openPaths, kbSaveNonce = 0, onOpen, onOpenBundle, onOpenOther, onNew, onOpenDemo, onRename, onCreateFromDocx }: Props) {
  const [view, setView] = useState<HomeView>({ kind: 'recent' })
  const [kbRefreshNonce, setKbRefreshNonce] = useState(0)
  const [sideWidth, setSideWidth] = useState<number>(() => readSideWidth())
  const [resizingSide, setResizingSide] = useState(false)
  const sideWidthRef = useRef(sideWidth)
  sideWidthRef.current = sideWidth

  const startSideResize = useCallback((startX: number) => {
    const baseWidth = sideWidthRef.current
    setResizingSide(true)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    const onMove = (e: PointerEvent): void => {
      const next = clampSideWidth(baseWidth + (e.clientX - startX))
      sideWidthRef.current = next
      setSideWidth(next)
    }
    const onUp = (): void => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      setResizingSide(false)
      writeSideWidth(sideWidthRef.current)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }, [])
  const [fileSort, setSort] = useState<FileSort>(() => readSavedFileSort() ?? DEFAULT_HOME_SORT)
  const [recentSort, setRecentSort] = useState<FileSort>(RECENT_SORT)
  const sort = view.kind === 'recent' ? recentSort : fileSort
  const mainRef = useRef<HTMLElement>(null)
  const refreshId = useRef(0)
  const [showWordFiles, setShowWordFiles] = useState<boolean>(() => readShowWordFiles())
  const toggleShowWordFiles = useCallback((show: boolean) => {
    setShowWordFiles(show)
    writeShowWordFiles(show)
  }, [])
  const [listing, setListing] = useState<LibraryListing | null>(null)
  const [folder, setFolder] = useState<FolderListing | null>(null)
  const [org, setOrg] = useState<HomeOrganization>(EMPTY_HOME_ORGANIZATION)
  const orgRef = useRef(org)
  orgRef.current = org
  const [groupFiles, setGroupFiles] = useState<GroupFileItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [exporting, setExporting] = useState<{ bundle: ProjectBundle; path: string } | null>(null)
  const [compiling, setCompiling] = useState<FileItem[] | null>(null)
  const [extracting, setExtracting] = useState<{ mode: ExtractMode; sources: ExtractSource[]; defaultTitle: string } | null>(null)
  const [assigning, setAssigning] = useState<FileItem[] | null>(null)
  const [templatesOpen, setTemplatesOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [exported, setExported] = useState<string[] | null>(null)
  const [places, setPlaces] = useState<LocalPlace[]>([])

  useEffect(() => {
    void window.api.getLocalPlaces().then(setPlaces)
    void window.api.getHomeOrganization().then(setOrg)
  }, [])

  const activeGroup = useMemo(
    () => (view.kind === 'group' ? org.docGroups.find((g) => g.id === view.groupId) ?? null : null),
    [view, org.docGroups]
  )

  const refreshGroupFiles = useCallback(async (files: string[]) => {
    if (files.length === 0) {
      setGroupFiles([])
      return
    }
    const r = await window.api.listGroupFiles(files)
    if (r.ok) setGroupFiles(r.value)
    else {
      setGroupFiles([])
      setError(r.error)
    }
  }, [])

  const refresh = useCallback(async () => {
    const id = ++refreshId.current
    const [projRes, nextOrg] = await Promise.all([window.api.listProjects(), window.api.getHomeOrganization()])
    if (id !== refreshId.current) return
    if (projRes.ok) setListing(projRes.value)
    else setError(projRes.error)
    setOrg(nextOrg)

    if (view.kind === 'folder') {
      const r = await window.api.listFolder(view.path)
      if (r.ok) setFolder(r.value)
      else {
        setFolder(null)
        setError(r.error)
      }
    } else if (view.kind === 'group') {
      const grp = nextOrg.docGroups.find((g) => g.id === view.groupId)
      if (grp !== undefined) await refreshGroupFiles(grp.files)
      else setGroupFiles([])
    }
  }, [view, refreshGroupFiles])

  useEffect(() => {
    if (!active) return
    void refresh()
    // 切回窗口时刷新，以反映在资源管理器中做的增删改
    const onFocus = (): void => void refresh()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [active, refresh])

  useEffect(() => {
    if (view.kind === 'group' && activeGroup !== null) {
      void refreshGroupFiles(activeGroup.files)
    }
  }, [view.kind, activeGroup, refreshGroupFiles])

  const updateOrg = useCallback(async (next: HomeOrganization): Promise<HomeOrganization> => {
    orgRef.current = next
    setOrg(next)
    const saved = await window.api.setHomeOrganization(next)
    orgRef.current = saved
    setOrg(saved)
    return saved
  }, [])

  const go = (v: HomeView): void => {
    setQuery('')
    if (v.kind === 'folder') setFolder(null)
    if (v.kind === 'group') setGroupFiles(null)
    if (v.kind !== view.kind && readSavedFileSort() === null) {
      if (v.kind === 'folder') setSort({ field: 'name', dir: 'asc' })
      else if (v.kind === 'group') setSort({ field: 'modifiedAt', dir: 'desc' })
    }
    setView(v)
  }

  const handleSortChange = (field: SortField): void => {
    if (view.kind === 'recent') {
      setRecentSort(prev => toggleSort(prev, field))
      return
    }
    setSort((prev) => {
      const next = toggleSort(prev, field)
      writeSavedFileSort(next)
      return next
    })
  }

  const pinFolder = useCallback(
    async (dirPath?: string) => {
      const target = dirPath ?? (await window.api.chooseFolder(listing?.libraryDir ?? '', '选择要固定到常用目录的文件夹'))
      if (target === null || target.trim() === '') return
      const res = addPinnedFolder(orgRef.current, target)
      if (res.added) await updateOrg(res.org)
      if (dirPath === undefined) {
        const title = res.folder.label ?? folderLeafName(res.folder.path)
        go({ kind: 'folder', path: res.folder.path, title, source: 'pinned' })
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [listing?.libraryDir, updateOrg, view.kind]
  )

  const unpinFolderById = useCallback(
    async (id: string) => {
      await updateOrg(removePinnedFolder(orgRef.current, id))
    },
    [updateOrg]
  )

  const unpinFolderByPath = useCallback(
    async (dirPath: string) => {
      const pinned = isFolderPinned(orgRef.current, dirPath)
      if (pinned !== undefined) await updateOrg(removePinnedFolder(orgRef.current, pinned.id))
    },
    [updateOrg]
  )

  const createGroupOnly = useCallback(
    async (name: string): Promise<DocGroup | null> => {
      const res = createDocGroup(orgRef.current, name)
      if (res === null) return null
      const saved = await updateOrg(res.org)
      return saved.docGroups.find((g) => g.id === res.group.id) ?? saved.docGroups[saved.docGroups.length - 1] ?? null
    },
    [updateOrg]
  )

  const createGroupFromSidebar = useCallback(
    async (name: string) => {
      const created = await createGroupOnly(name)
      if (created !== null && view.kind !== 'groups-overview') {
        go({ kind: 'group', groupId: created.id })
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [createGroupOnly, view.kind]
  )

  const deleteGroup = useCallback(
    async (id: string) => {
      const g = orgRef.current.docGroups.find((x) => x.id === id)
      if (g === undefined) return
      if (g.files.length > 0 && !window.confirm(`删除分组“${g.name}”？\n\n仅删除这个虚拟分组，不会删除磁盘上的原文件。`)) {
        return
      }
      await updateOrg(deleteDocGroup(orgRef.current, id))
      if (view.kind === 'group' && view.groupId === id) {
        setView({ kind: 'groups-overview' })
      }
    },
    [updateOrg, view]
  )

  const addFileToGroup = useCallback(
    async (groupId: string, filePath: string) => {
      await updateOrg(addFilesToGroup(orgRef.current, groupId, [filePath]))
    },
    [updateOrg]
  )

  const addManyFilesToGroup = useCallback(
    async (groupId: string, filePaths: string[]) => {
      await updateOrg(addFilesToGroup(orgRef.current, groupId, filePaths))
    },
    [updateOrg]
  )

  const removeFromActiveGroup = useCallback(
    async (groupId: string, filePath: string) => {
      const saved = await updateOrg(removeFileFromGroup(orgRef.current, groupId, filePath))
      const grp = saved.docGroups.find((g) => g.id === groupId)
      if (grp !== undefined) await refreshGroupFiles(grp.files)
    },
    [updateOrg, refreshGroupFiles]
  )

  const removeManyFromActiveGroup = useCallback(
    async (groupId: string, chosen: FileItem[]) => {
      const saved = await updateOrg(removeFilesFromGroup(orgRef.current, groupId, chosen.map((c) => c.path)))
      const grp = saved.docGroups.find((g) => g.id === groupId)
      if (grp !== undefined) await refreshGroupFiles(grp.files)
    },
    [updateOrg, refreshGroupFiles]
  )

  const libraryDir = listing?.libraryDir ?? null

  const { items, hiddenWordCount } = useMemo(() => {
    if (view.kind === 'groups-overview') return { items: [] as FileItem[], hiddenWordCount: 0 }
    const all: FileItem[] =
      view.kind === 'recent'
        ? (listing?.items ?? []).map((i) => ({ ...fromListItem(i, listing!.libraryDir), groups: groupsContainingFile(org, i.filePath) }))
        : view.kind === 'group'
          ? (groupFiles ?? []).map((i) => fromGroupItem(i, libraryDir ?? ''))
          : (folder?.entries ?? []).map((e): FileItem => ({
              path: e.path,
              kind: e.kind,
              name: e.kind === 'project' ? (e.summary?.title ?? stem(e.name)) : e.name,
              fileName: e.name,
              status: e.error !== undefined ? 'error' : 'ok',
              ...(e.error !== undefined ? { error: e.error } : {}),
              ...(e.summary !== undefined ? { questionCount: e.summary.questionCount } : {}),
              ...(e.modifiedAt !== undefined ? { modifiedAt: e.modifiedAt } : {}),
              ...(e.kind !== 'folder' ? { groups: groupsContainingFile(org, e.path) } : {})
            }))
    const hidden = showWordFiles ? 0 : all.filter((i) => i.kind === 'docx').length
    const filtered = filterFileItems(all, { query, showWordFiles })
    return { items: sortFileItems(filtered, sort), hiddenWordCount: hidden }
  }, [view, listing, folder, groupFiles, libraryDir, org, query, showWordFiles, sort])

  // 在本软件之外删除或移动了的文件
  const missing = (listing?.items ?? []).filter((i) => i.status === 'missing')
  const groupMissing = view.kind === 'group' ? (groupFiles ?? []).filter((i) => i.status === 'missing') : []

  const forgetAll = async (): Promise<void> => {
    for (const i of missing) await window.api.removeRecent(i.filePath)
    await refresh()
  }

  const clearGroupMissing = async (): Promise<void> => {
    if (activeGroup === null || groupMissing.length === 0) return
    let next = orgRef.current
    for (const i of groupMissing) next = removeFileFromGroup(next, activeGroup.id, i.filePath)
    const saved = await updateOrg(next)
    const updated = saved.docGroups.find((g) => g.id === activeGroup.id)
    if (updated !== undefined) await refreshGroupFiles(updated.files)
  }

  const isOpen = (item: FileItem): boolean => openPaths.some((p) => samePath(p, item.path))
  const actions: FileActions = {
    open: (item) => {
      if (item.kind === 'folder') {
        go({
          kind: 'folder',
          path: item.path,
          ...(view.kind === 'folder' && view.source !== undefined ? { source: view.source } : {})
        })
      } else if (item.kind === 'docx') {
        onCreateFromDocx(item.path)
      } else {
        onOpen(item.path)
      }
    },
    exportWord: async (item) => {
      const r = await window.api.readProject(item.path)
      if (r.ok) setExporting({ bundle: r.value, path: item.path })
      else setError(r.error)
    },
    createFromDocx: (item) => onCreateFromDocx(item.path),
    rename: async (item, newStem) => {
      const err = await onRename(item.path, newStem)
      if (err !== null) {
        setError(err)
        return err
      }
      await refresh()
      return null
    },
    remove: async (item) => {
      if (isOpen(item)) {
        setError(`“${item.name}”正在上方的标签页中编辑，请先关闭它再删除。`)
        return
      }
      const what = item.kind === 'project' ? '教学案' : 'Word 文档'
      if (!window.confirm(`把${what}“${item.name}”移到回收站？\n\n${item.path}\n\n需要时可以从回收站还原。`)) return
      const r = await window.api.trashFile(item.path)
      if (!r.ok) setError(r.error)
      await refresh()
    },
    forget: async (item) => {
      await window.api.removeRecent(item.path)
      await refresh()
    },
    pinFolder: (dirPath) => void pinFolder(dirPath),
    unpinFolder: (dirPath) => void unpinFolderByPath(dirPath),
    isPinnedFolder: (dirPath) => isFolderPinned(org, dirPath) !== undefined,
    assignGroups: (item) => setAssigning([item]),
    removeFromGroup:
      activeGroup !== null ? (item) => void removeFromActiveGroup(activeGroup.id, item.path) : undefined,
    openGroup: (groupId) => go({ kind: 'group', groupId }),
    openMany: (chosen) => {
      for (const item of chosen) {
        if (item.kind === 'project' && item.status === 'ok') onOpen(item.path)
      }
    },
    compileBook: (chosen) => setCompiling(chosen),
    extractSections: async (chosen, mode) => {
      const projects = chosen.filter((c) => c.kind === 'project' && c.status === 'ok')
      if (projects.length === 0) return
      const sources: ExtractSource[] = []
      for (const item of projects) {
        const r = await window.api.readProject(item.path)
        if (!r.ok) {
          setError(r.error)
          return
        }
        sources.push({ title: r.value.project.meta.title.trim() || item.name, bundle: r.value })
      }
      const baseName =
        projects.length === 1
          ? sources[0]!.title
          : activeGroup !== null
            ? activeGroup.name
            : `${sources[0]!.title}等${sources.length}份`
      const suffix = mode === 'homework' ? '作业册' : '知识梳理'
      setExtracting({ mode, sources, defaultTitle: `${baseName} ${suffix}` })
    },
    assignGroupsMany: (chosen) => setAssigning(chosen),
    removeManyFromGroup:
      activeGroup !== null ? (chosen) => void removeManyFromActiveGroup(activeGroup.id, chosen) : undefined,
    removeMany: async (chosen) => {
      const opened = chosen.filter(isOpen)
      if (opened.length > 0) {
        setError(`“${opened.map((x) => x.name).join('、')}”正在上方的标签页中编辑，请先关闭再删除。`)
        return
      }
      const preview = chosen
        .slice(0, 5)
        .map((x) => `· ${x.name}`)
        .join('\n')
      const more = chosen.length > 5 ? `\n……等共 ${chosen.length} 个文件` : ''
      if (!window.confirm(`把选中的 ${chosen.length} 个文件移到回收站？\n\n${preview}${more}\n\n需要时可以从回收站还原。`)) {
        return
      }
      for (const item of chosen) {
        const r = await window.api.trashFile(item.path)
        if (!r.ok) {
          setError(r.error)
          break
        }
      }
      await refresh()
    },
    forgetMany: async (chosen) => {
      for (const item of chosen) await window.api.removeRecent(item.path)
      await refresh()
    },
    pinManyFolders: (dirPaths) => {
      let next = orgRef.current
      let changed = false
      for (const dirPath of dirPaths) {
        const res = addPinnedFolder(next, dirPath)
        if (res.added) {
          next = res.org
          changed = true
        }
      }
      if (changed) void updateOrg(next)
    }
  }

  // 标题：分组总览显示“文档分组”；单分组显示分组名；常用目录优先显示自定义别名
  const title =
    view.kind === 'recent'
      ? '最近'
      : view.kind === 'kb'
        ? '题库'
        : view.kind === 'groups-overview'
          ? '文档分组'
          : view.kind === 'group'
            ? (activeGroup?.name ?? '分组')
            : libraryDir !== null && samePath(view.path, libraryDir)
              ? '教学案库'
              : (isFolderPinned(org, view.path)?.label ??
                places.find((p) => samePath(p.path, view.path))?.label ??
                view.title ??
                lastSegment(view.path))

  const sortIcon = (field: SortField): string => (sort.field !== field ? '' : sort.dir === 'asc' ? ' ↑' : ' ↓')

  return (
    <div
      className={active ? 'home' : 'home is-inactive'}
      aria-hidden={!active || undefined}
      style={{ ['--home-side-w' as string]: `${sideWidth}px` }}
    >
      <NoirGround variant="home" />
      <TideGround variant="home" />
      <HomeSidebar
        view={view}
        places={places}
        libraryDir={libraryDir}
        organization={org}
        onView={go}
        onNew={onNew}
        onCreateFromDocx={() => onCreateFromDocx()}
        onOpenOther={async () => {
          if (!await onOpenOther()) return
          // 文件选择框关闭时触发的焦点刷新可能早于最近记录写入。
          refreshId.current++
          go({ kind: 'recent' })
          setRecentSort(RECENT_SORT)
          if (mainRef.current) mainRef.current.scrollTop = 0
        }}
        onTemplates={() => setTemplatesOpen(true)}
        onSettings={() => setSettingsOpen(true)}
        onPinFolder={(dirPath) => void pinFolder(dirPath)}
        onUnpinFolder={(id) => void unpinFolderById(id)}
        onRenamePinnedFolder={(id, label) => void updateOrg(renamePinnedFolder(orgRef.current, id, label))}
        onMovePinnedFolder={(id, delta) => void updateOrg(movePinnedFolder(orgRef.current, id, delta))}
        onCreateGroup={(name) => void createGroupFromSidebar(name)}
        onRenameGroup={(id, name) => void updateOrg(renameDocGroup(orgRef.current, id, name))}
        onDeleteGroup={(id) => void deleteGroup(id)}
        onMoveGroup={(id, delta) => void updateOrg(moveDocGroup(orgRef.current, id, delta))}
        onAddFileToGroup={(groupId, filePath) => void addFileToGroup(groupId, filePath)}
        onAddFilesToGroup={(groupId, filePaths) => void addManyFilesToGroup(groupId, filePaths)}
      />

      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="调整左侧导航栏宽度"
        title="拖动调整宽度，双击恢复默认"
        className={resizingSide ? 'home-splitter is-dragging' : 'home-splitter'}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.preventDefault()
          startSideResize(e.clientX)
        }}
        onDoubleClick={() => {
          setSideWidth(HOME_SIDE_DEFAULT)
          writeSideWidth(HOME_SIDE_DEFAULT)
        }}
      />

      <main ref={mainRef} className="home-main">
        {view.kind === 'kb' ? (
          <KbView
            refreshNonce={kbRefreshNonce}
            saveNonce={kbSaveNonce}
            onOpenPaper={(filePath) => onOpen(filePath)}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        ) : (
          <>
            {error !== null && (
          <div className="banner" role="alert">
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)}>
              知道了
            </button>
          </div>
        )}

        <div className="home-list-bar">
          <h1 className="home-view-title"><CollageText text={title} /></h1>
          <button type="button" className="icon-button" title="刷新" aria-label="刷新" onClick={() => void refresh()}>
            ⟳
          </button>
          {view.kind === 'recent' && missing.length > 0 && (
            <button type="button" className="link" onClick={() => void forgetAll()} title="在本软件之外删除或移动过的文件">
              清除失效项（{missing.length}）
            </button>
          )}
          {view.kind === 'group' && groupMissing.length > 0 && (
            <button type="button" className="link" onClick={() => void clearGroupMissing()} title="从本分组移除已不存在的文件">
              清除失效项（{groupMissing.length}）
            </button>
          )}
          {view.kind !== 'groups-overview' && (
            <>
              <div className="segmented home-sort" role="group" aria-label="排序方式">
                {view.kind === 'recent' && (
                  <button
                    type="button"
                    className={sort.field === 'openedAt' ? 'is-active' : undefined}
                    title="按最近打开时间排序"
                    onClick={() => handleSortChange('openedAt')}
                  >
                    按打开时间{sortIcon('openedAt')}
                  </button>
                )}
                <button
                  type="button"
                  className={sort.field === 'name' ? 'is-active' : undefined}
                  title="按文档名称排序（再点可切换升序/降序）"
                  onClick={() => handleSortChange('name')}
                >
                  按名称{sortIcon('name')}
                </button>
                <button
                  type="button"
                  className={sort.field === 'modifiedAt' ? 'is-active' : undefined}
                  title="按最后修改时间排序并按时间段分布显示"
                  onClick={() => handleSortChange('modifiedAt')}
                >
                  按修改时间{sortIcon('modifiedAt')}
                </button>
              </div>
              <label className="checkbox home-word-toggle" title="勾选以在列表中显示 Word（.docx）文档">
                <input
                  type="checkbox"
                  checked={showWordFiles}
                  onChange={(e) => toggleShowWordFiles(e.target.checked)}
                />
                <span>显示 Word 文件</span>
              </label>
            </>
          )}
          <input
            type="search"
            className="home-search"
            placeholder={view.kind === 'groups-overview' ? '按分组名称查找' : '按名称查找'}
            aria-label={view.kind === 'groups-overview' ? '按分组名称查找' : '按名称查找'}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        {view.kind === 'folder' && folder !== null && (
          <Breadcrumb
            dir={folder.dir}
            parent={folder.parent}
            isLibrary={libraryDir !== null && samePath(folder.dir, libraryDir)}
            pinned={isFolderPinned(org, folder.dir) !== undefined}
            onTogglePin={() =>
              isFolderPinned(org, folder.dir) !== undefined
                ? void unpinFolderByPath(folder.dir)
                : void pinFolder(folder.dir)
            }
            onGo={(path) =>
              go({
                kind: 'folder',
                path,
                ...(view.source !== undefined ? { source: view.source } : {})
              })
            }
          />
        )}

        {view.kind === 'groups-overview' && (
          <div className="home-group-bar">
            <span>共 {org.docGroups.length} 个分组</span>
          </div>
        )}

        {view.kind === 'group' && activeGroup !== null && (
          <div className="home-group-bar">
            <button type="button" className="link home-group-back" onClick={() => go({ kind: 'groups-overview' })}>
              ← 全部文档分组
            </button>
            <span>共 {activeGroup.files.length} 个文档</span>
          </div>
        )}

        {view.kind === 'groups-overview' ? (
          <GroupsGridView
            groups={org.docGroups}
            query={query}
            onOpenGroup={(groupId) => go({ kind: 'group', groupId })}
            onCreateGroup={(name) => void createGroupOnly(name)}
            onRenameGroup={(id, name) => void updateOrg(renameDocGroup(orgRef.current, id, name))}
            onDeleteGroup={(id) => void deleteGroup(id)}
            onMoveGroup={(id, delta) => void updateOrg(moveDocGroup(orgRef.current, id, delta))}
            onReorderGroups={(orderedIds) => void updateOrg(reorderDocGroups(orgRef.current, orderedIds))}
            onAddFileToGroup={(groupId, filePath) => void addFileToGroup(groupId, filePath)}
            onAddFilesToGroup={(groupId, filePaths) => void addManyFilesToGroup(groupId, filePaths)}
          />
        ) : view.kind === 'recent' ? (
          listing === null ? (
            <p className="home-empty">正在读取教学案…</p>
          ) : (
            <FileTable
              items={items}
              actions={actions}
              showLocation
              sort={sort}
              onSortChange={handleSortChange}
              emptyText={query !== '' ? `没有名称包含“${query}”的教学案。` : '还没有教学案。点左上角“新建教学案”开始制作第一份。'}
            />
          )
        ) : view.kind === 'group' ? (
          groupFiles === null ? (
            <p className="home-empty">正在读取分组文档…</p>
          ) : (
            <FileTable
              items={items}
              actions={actions}
              showLocation
              activeGroupName={activeGroup?.name ?? '分组'}
              sort={sort}
              onSortChange={handleSortChange}
              emptyText={
                query !== ''
                  ? `这个分组里没有名称包含“${query}”的文档。`
                  : hiddenWordCount > 0
                    ? `这个分组里没有教学案（已隐藏 ${hiddenWordCount} 个 Word 文件，可在上方勾选“显示 Word 文件”查看）。`
                    : '这个分组还是空的。可以在“最近”或文件夹中右键文档选“加入 / 管理分组…”，或直接把文档拖到左侧分组上。'
              }
            />
          )
        ) : folder === null ? (
          <p className="home-empty">正在读取文件夹…</p>
        ) : (
          <FileTable
            items={items}
            actions={actions}
            showLocation={false}
            sort={sort}
            onSortChange={handleSortChange}
            emptyText={
              query !== ''
                ? `没有名称包含“${query}”的文件。`
                : hiddenWordCount > 0
                  ? `这个文件夹中没有教学案（已隐藏 ${hiddenWordCount} 个 Word 文件，可在上方勾选“显示 Word 文件”查看）。`
                  : '这个文件夹中没有教学案或 Word 文档。'
            }
          />
        )}

        <footer className="home-foot">
          <button type="button" className="link" onClick={onOpenDemo}>
            打开示例
          </button>
        </footer>
          </>
        )}
      </main>

      {exported !== null && <ExportDoneNotice files={exported} onDismiss={() => setExported(null)} />}
      {settingsOpen && (
        <SettingsDialog
          libraryDir={libraryDir}
          onLibraryChanged={refresh}
          onKbChanged={() => setKbRefreshNonce((n) => n + 1)}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      {templatesOpen && <TemplatesDialog onClose={() => setTemplatesOpen(false)} onChanged={() => void refresh()} />}
      {compiling !== null && compiling.length >= 2 && (
        <CompileBookDialog
          files={compiling}
          defaultDir={view.kind === 'folder' ? view.path : (libraryDir ?? '')}
          defaultTitle={activeGroup !== null ? activeGroup.name : `${compiling[0]!.name} 合订册`}
          onCancel={() => setCompiling(null)}
          onDone={(opened: OpenedProject) => {
            setCompiling(null)
            void refresh()
            if (onOpenBundle !== undefined) onOpenBundle(opened.bundle, opened.filePath)
            else onOpen(opened.filePath)
          }}
        />
      )}
      {extracting !== null && (
        <ExtractSectionsDialog
          mode={extracting.mode}
          sources={extracting.sources}
          defaultDir={view.kind === 'folder' ? view.path : (libraryDir ?? '')}
          defaultTitle={extracting.defaultTitle}
          onCancel={() => setExtracting(null)}
          onDone={(opened: OpenedProject) => {
            setExtracting(null)
            void refresh()
            if (onOpenBundle !== undefined) onOpenBundle(opened.bundle, opened.filePath)
            else onOpen(opened.filePath)
          }}
        />
      )}
      {assigning !== null && assigning.length > 0 && (() => {
        const assigningKeys = assigning.map((f) => normalizePathKey(f.path))
        const allGroupIds: string[] = []
        const partialGroupIds: string[] = []
        for (const g of org.docGroups) {
          const fileSet = new Set(g.files.map(normalizePathKey))
          const hit = assigningKeys.filter((k) => fileSet.has(k)).length
          if (hit === assigningKeys.length) allGroupIds.push(g.id)
          else if (hit > 0) partialGroupIds.push(g.id)
        }
        return (
          <GroupAssignDialog
            files={assigning.map((f) => ({ name: f.name, path: f.path }))}
            groups={org.docGroups}
            allGroupIds={allGroupIds}
            partialGroupIds={partialGroupIds}
            onCreateGroup={createGroupOnly}
            onSave={async (addGroupIds, removeGroupIds) => {
              await updateOrg(
                applyFileGroupsBatch(
                  orgRef.current,
                  assigning.map((f) => f.path),
                  addGroupIds,
                  removeGroupIds
                )
              )
              setAssigning(null)
            }}
            onCancel={() => setAssigning(null)}
          />
        )
      })()}
      {exporting !== null && (
        <ExportDialog
          bundle={exporting.bundle}
          projectPath={exporting.path}
          onCancel={() => setExporting(null)}
          onDone={(files) => {
            setExporting(null)
            setExported(files)
          }}
        />
      )}
    </div>
  )
}

function Breadcrumb({
  dir,
  parent,
  isLibrary,
  pinned,
  onTogglePin,
  onGo
}: {
  dir: string
  parent: string | null
  isLibrary: boolean
  pinned: boolean
  onTogglePin: () => void
  onGo: (path: string) => void
}) {
  // 逐级拆开路径：C:\Users\张老师\文档 → C:\ › Users › 张老师 › 文档
  const sep = dir.includes('\\') ? '\\' : '/'
  const parts = dir.split(/[\\/]+/).filter(Boolean)
  const crumbs: Array<{ label: string; path: string }> = []
  let acc = dir.startsWith('/') ? '/' : ''
  parts.forEach((p, i) => {
    acc = i === 0 ? (dir.startsWith('/') ? `/${p}` : `${p}${sep}`) : `${acc.replace(/[\\/]$/, '')}${sep}${p}`
    crumbs.push({ label: p, path: acc })
  })
  if (dir.startsWith('/')) crumbs.unshift({ label: '/', path: '/' })
  return (
    <nav className="breadcrumb" aria-label="文件夹位置">
      <button type="button" className="icon-button" disabled={parent === null} onClick={() => parent !== null && onGo(parent)} title="上一级" aria-label="上一级">
        ↑
      </button>
      {crumbs.map((c, i) => (
        <span key={c.path} className="breadcrumb-item">
          {i > 0 && <span className="breadcrumb-sep">›</span>}
          {i === crumbs.length - 1 ? (
            <span aria-current="page">{c.label}</span>
          ) : (
            <button type="button" className="link" onClick={() => onGo(c.path)}>
              {c.label}
            </button>
          )}
        </span>
      ))}
      {!isLibrary && (
        <button
          type="button"
          className={`link breadcrumb-pin${pinned ? ' is-pinned' : ''}`}
          onClick={onTogglePin}
          title={pinned ? '点击取消固定到左侧常用目录' : '将此文件夹固定到左侧常用目录，以后一键直达'}
        >
          {pinned ? (
            <>
              <Pin size={13} strokeWidth={1.75} />
              已固定
            </>
          ) : (
            <>
              <Pin size={13} strokeWidth={1.75} />
              固定目录
            </>
          )}
        </button>
      )}
      <button type="button" className="link breadcrumb-reveal" onClick={() => window.api.revealInFolder(dir)}>
        在资源管理器中打开
      </button>
    </nav>
  )
}

function fromListItem(item: ProjectListItem, libraryDir: string): FileItem {
  const fileName = item.filePath.split(/[\\/]/).pop() ?? item.filePath
  return {
    path: item.filePath,
    kind: 'project',
    name: item.summary?.title ?? stem(fileName),
    fileName,
    status: item.status,
    ...(item.error !== undefined ? { error: item.error } : {}),
    ...(item.summary !== undefined ? { questionCount: item.summary.questionCount } : {}),
    ...(item.modifiedAt !== undefined ? { modifiedAt: item.modifiedAt } : {}),
    openedAt: item.openedAt,
    location: item.inLibrary ? relativeToLibrary(item.filePath, libraryDir) : parentDir(item.filePath),
    recentOnly: !item.inLibrary
  }
}

function fromGroupItem(item: GroupFileItem, libraryDir: string): FileItem {
  const fileName = item.filePath.split(/[\\/]/).pop() ?? item.filePath
  return {
    path: item.filePath,
    kind: item.kind,
    name: item.kind === 'project' ? (item.summary?.title ?? stem(fileName)) : fileName,
    fileName,
    status: item.status,
    ...(item.error !== undefined ? { error: item.error } : {}),
    ...(item.summary !== undefined ? { questionCount: item.summary.questionCount } : {}),
    ...(item.modifiedAt !== undefined ? { modifiedAt: item.modifiedAt } : {}),
    location: item.inLibrary && libraryDir !== '' ? relativeToLibrary(item.filePath, libraryDir) : parentDir(item.filePath)
  }
}

function relativeToLibrary(filePath: string, libraryDir: string): string {
  const rel = filePath.slice(libraryDir.length).replace(/^[\\/]+/, '')
  const parts = rel.split(/[\\/]/)
  parts.pop()
  return parts.length === 0 ? '教学案库' : `教学案库 › ${parts.join(' › ')}`
}

function parentDir(p: string): string {
  return p.replace(/[\\/][^\\/]*$/, '')
}

function lastSegment(p: string): string {
  return p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p
}
