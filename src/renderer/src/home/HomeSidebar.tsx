/**
 * 首页左侧栏：新建 / 打开，最近、教学案库（可展开子目录）、常用目录（📌 挂载任意目录）、
 * 文档分组（🗂 虚拟分组，支持拖拽和右键归组），以及可折叠的“本地”磁盘与常用位置。
 */
import { useEffect, useRef, useState, type DragEvent, type MouseEvent, type ReactNode } from 'react'
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Clock,
  Database,
  Download,
  FileText,
  Folder,
  FolderKanban,
  HardDrive,
  Monitor,
  MoreHorizontal,
  Pin,
  Plus,
  Tag
} from 'lucide-react'
import type { LocalPlace } from '@shared/ipc'
import {
  EMPTY_HOME_ORGANIZATION,
  folderLeafName,
  isFolderPinned,
  type DocGroup,
  type HomeOrganization,
  type PinnedFolder
} from '@shared/home-groups'
import { ContextMenu, type MenuItem } from './ContextMenu'

export const DRAG_FILE_MIME = 'application/x-tp-file-path'
export const DRAG_FILES_MIME = 'application/x-tp-file-paths'
export const DRAG_FOLDER_MIME = 'application/x-tp-folder-path'

export function hasDraggedFiles(dt: DataTransfer): boolean {
  return dt.types.includes(DRAG_FILES_MIME) || dt.types.includes(DRAG_FILE_MIME)
}

export function readDraggedFilePaths(dt: DataTransfer): string[] {
  const multi = dt.getData(DRAG_FILES_MIME)
  if (multi !== '') {
    try {
      const parsed = JSON.parse(multi)
      if (Array.isArray(parsed)) {
        return parsed.filter((x): x is string => typeof x === 'string' && x !== '')
      }
    } catch {
      // 回退到单文件读取
    }
  }
  const single = dt.getData(DRAG_FILE_MIME)
  return single !== '' ? [single] : []
}

export type HomeView =
  | { kind: 'recent' }
  | { kind: 'kb' }
  | { kind: 'folder'; path: string; title?: string; source?: 'library' | 'pinned' | 'local' }
  | { kind: 'groups-overview' }
  | { kind: 'group'; groupId: string }

interface Props {
  view: HomeView
  places: LocalPlace[]
  libraryDir: string | null
  organization?: HomeOrganization
  onView: (view: HomeView) => void
  onNew: () => void
  onCreateFromDocx: () => void
  onOpenOther: () => void
  /** 打开模板管理 */
  onTemplates: () => void
  onSettings: () => void
  onPinFolder?: (dirPath?: string) => void
  onUnpinFolder?: (id: string) => void
  onRenamePinnedFolder?: (id: string, label: string) => void
  onMovePinnedFolder?: (id: string, delta: -1 | 1) => void
  onCreateGroup?: (name: string) => void
  onRenameGroup?: (id: string, name: string) => void
  onDeleteGroup?: (id: string) => void
  onMoveGroup?: (id: string, delta: -1 | 1) => void
  onAddFileToGroup?: (groupId: string, filePath: string) => void
  onAddFilesToGroup?: (groupId: string, filePaths: string[]) => void
}

const PINNED_COLLAPSED_KEY = 'home.pinnedCollapsed'
const GROUPS_COLLAPSED_KEY = 'home.groupsCollapsed'
const LOCAL_COLLAPSED_KEY = 'home.localCollapsed'

function loadCollapsed(key: string): boolean {
  try {
    return globalThis.localStorage?.getItem(key) === '1'
  } catch {
    return false
  }
}

function saveCollapsed(key: string, collapsed: boolean): void {
  try {
    globalThis.localStorage?.setItem(key, collapsed ? '1' : '0')
  } catch {
    // 忽略无 localStorage 的环境（如 Node 单测）
  }
}

export function HomeSidebar({
  view,
  places,
  libraryDir,
  organization = EMPTY_HOME_ORGANIZATION,
  onView,
  onNew,
  onCreateFromDocx,
  onOpenOther,
  onTemplates,
  onSettings,
  onPinFolder,
  onUnpinFolder,
  onRenamePinnedFolder,
  onMovePinnedFolder,
  onCreateGroup,
  onRenameGroup,
  onDeleteGroup,
  onMoveGroup,
  onAddFileToGroup,
  onAddFilesToGroup
}: Props) {
  const [pinnedCollapsed, setPinnedCollapsed] = useState(() => loadCollapsed(PINNED_COLLAPSED_KEY))
  const [groupsCollapsed, setGroupsCollapsed] = useState(() => loadCollapsed(GROUPS_COLLAPSED_KEY))
  const [localCollapsed, setLocalCollapsed] = useState(() => loadCollapsed(LOCAL_COLLAPSED_KEY))
  const [creatingGroup, setCreatingGroup] = useState(false)
  const [editing, setEditing] = useState<{ kind: 'pinned' | 'group'; id: string; initial: string } | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[]; label: string } | null>(null)
  const [dropGroupId, setDropGroupId] = useState<string | null>(null)
  const [dropPinnedSection, setDropPinnedSection] = useState(false)

  useEffect(() => {
    saveCollapsed(PINNED_COLLAPSED_KEY, pinnedCollapsed)
  }, [pinnedCollapsed])
  useEffect(() => {
    saveCollapsed(GROUPS_COLLAPSED_KEY, groupsCollapsed)
  }, [groupsCollapsed])
  useEffect(() => {
    saveCollapsed(LOCAL_COLLAPSED_KEY, localCollapsed)
  }, [localCollapsed])

  const current = view.kind === 'folder' ? view.path : null

  // 决定当前文件夹属于哪个区高亮：优先按点击来源，否则按常用目录 → 教学案库 → 本地顺序判断
  const matchedPinned =
    current === null
      ? undefined
      : (organization.pinnedFolders
          .filter((pf) => samePath(pf.path, current) || isInside(current, pf.path))
          .sort((a, b) => b.path.length - a.path.length)[0] ?? undefined)
  const insideLibrary = current !== null && libraryDir !== null && (samePath(current, libraryDir) || isInside(current, libraryDir))
  const matchedLocalScope =
    current === null
      ? null
      : (places
          .filter((p) => samePath(p.path, current) || isInside(current, p.path))
          .sort((a, b) => b.path.length - a.path.length)[0]?.path ?? null)

  let activeZone: 'library' | 'pinned' | 'local' | null = null
  if (view.kind === 'folder') {
    if (view.source !== undefined) activeZone = view.source
    else if (matchedPinned !== undefined) activeZone = 'pinned'
    else if (insideLibrary) activeZone = 'library'
    else if (matchedLocalScope !== null) activeZone = 'local'
  }

  const openFolderMenu = (e: MouseEvent, dirPath: string, title: string): void => {
    e.preventDefault()
    e.stopPropagation()
    const pinned = isFolderPinned(organization, dirPath)
    const items: MenuItem[] = [
      { label: '打开', onSelect: () => onView({ kind: 'folder', path: dirPath, title, source: 'local' }) },
      ...(onPinFolder !== undefined && onUnpinFolder !== undefined
        ? [
            pinned !== undefined
              ? { label: '取消固定常用目录', onSelect: () => onUnpinFolder(pinned.id) }
              : { label: '固定到常用目录', onSelect: () => onPinFolder(dirPath) }
          ]
        : []),
      'separator',
      { label: '在文件夹中显示', onSelect: () => window.api.revealInFolder(dirPath) }
    ]
    setMenu({ x: e.clientX, y: e.clientY, items, label: `“${title}”的操作` })
  }

  const openPinnedMenu = (pos: { x: number; y: number }, pf: PinnedFolder, index: number): void => {
    const label = pf.label ?? folderLeafName(pf.path)
    const items: MenuItem[] = [
      { label: '打开', onSelect: () => onView({ kind: 'folder', path: pf.path, title: label, source: 'pinned' }) },
      { label: '重命名显示名称', onSelect: () => setEditing({ kind: 'pinned', id: pf.id, initial: label }) },
      'separator',
      { label: '上移', disabled: index === 0, onSelect: () => onMovePinnedFolder?.(pf.id, -1) },
      {
        label: '下移',
        disabled: index >= organization.pinnedFolders.length - 1,
        onSelect: () => onMovePinnedFolder?.(pf.id, 1)
      },
      'separator',
      { label: '在文件夹中显示', onSelect: () => window.api.revealInFolder(pf.path) },
      { label: '取消固定', danger: true, onSelect: () => onUnpinFolder?.(pf.id) }
    ]
    setMenu({ x: pos.x, y: pos.y, items, label: `“${label}”的操作` })
  }

  const openGroupMenu = (pos: { x: number; y: number }, g: DocGroup, index: number): void => {
    const items: MenuItem[] = [
      { label: '重命名', onSelect: () => setEditing({ kind: 'group', id: g.id, initial: g.name }) },
      'separator',
      { label: '上移', disabled: index === 0, onSelect: () => onMoveGroup?.(g.id, -1) },
      { label: '下移', disabled: index >= organization.docGroups.length - 1, onSelect: () => onMoveGroup?.(g.id, 1) },
      'separator',
      { label: '删除分组', danger: true, onSelect: () => onDeleteGroup?.(g.id) }
    ]
    setMenu({ x: pos.x, y: pos.y, items, label: `“${g.name}”的操作` })
  }

  const onPinnedDragOver = (e: DragEvent<HTMLElement>): void => {
    if (!e.dataTransfer.types.includes(DRAG_FOLDER_MIME)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'link'
    if (!dropPinnedSection) setDropPinnedSection(true)
  }

  const onPinnedDragLeave = (e: DragEvent<HTMLElement>): void => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropPinnedSection(false)
  }

  const onPinnedDrop = (e: DragEvent<HTMLElement>): void => {
    setDropPinnedSection(false)
    const dirPath = e.dataTransfer.getData(DRAG_FOLDER_MIME)
    if (dirPath !== '') {
      e.preventDefault()
      setPinnedCollapsed(false)
      onPinFolder?.(dirPath)
    }
  }

  return (
    <nav className="home-side" aria-label="首页导航">
      <div className="home-side-actions">
        <button type="button" className="primary home-new" onClick={onNew}>
          ＋ 新建教学案
        </button>
        <button type="button" onClick={onCreateFromDocx} title="识别 Word 文档中的题目，生成一份新的教学案">
          从 Word 文档新建…
        </button>
        <button type="button" onClick={() => window.api.openMoanImport()} title="登录墨案（老教学案系统），把其中的教案导入成教学案">
          从墨案导入…
        </button>
        <button type="button" onClick={onOpenOther}>
          打开…
        </button>
        <button type="button" onClick={onTemplates} title="内置模板与自制模板：复制、导入、导出">
          模板…
        </button>
        <button type="button" onClick={onSettings} title="配色、教学案库位置、默认格式预设、导出选项">
          设置…
        </button>
      </div>

      <ul className="home-nav">
        <li>
          <button
            type="button"
            className={view.kind === 'recent' ? 'home-nav-item is-active' : 'home-nav-item'}
            onClick={() => onView({ kind: 'recent' })}
          >
            <span className="nav-icon" aria-hidden="true">
              <Clock size={15} strokeWidth={1.75} />
            </span>
            最近
          </button>
        </li>
        <li>
          <button
            type="button"
            className={view.kind === 'kb' ? 'home-nav-item is-active' : 'home-nav-item'}
            onClick={() => onView({ kind: 'kb' })}
          >
            <span className="nav-icon" aria-hidden="true">
              <Database size={15} strokeWidth={1.75} />
            </span>
            题库
          </button>
        </li>
        {libraryDir !== null && (
          <FolderNode
            name="教学案库"
            path={libraryDir}
            icon={<BookOpen size={15} strokeWidth={1.75} />}
            depth={0}
            current={activeZone === 'library' ? current : null}
            onOpen={(path, name) =>
              onView({ kind: 'folder', path, title: samePath(path, libraryDir) ? '教学案库' : name, source: 'library' })
            }
            onContextMenu={(e, path, name) => {
              e.preventDefault()
              e.stopPropagation()
              const isRoot = samePath(path, libraryDir)
              const pinned = isFolderPinned(organization, path)
              setMenu({
                x: e.clientX,
                y: e.clientY,
                label: `“${name}”的操作`,
                items: [
                  {
                    label: '打开',
                    onSelect: () => onView({ kind: 'folder', path, title: isRoot ? '教学案库' : name, source: 'library' })
                  },
                  ...(!isRoot && onPinFolder !== undefined && onUnpinFolder !== undefined
                    ? [
                        pinned !== undefined
                          ? { label: '取消固定常用目录', onSelect: () => onUnpinFolder(pinned.id) }
                          : { label: '固定到常用目录', onSelect: () => onPinFolder(path) }
                      ]
                    : []),
                  'separator',
                  { label: '在文件夹中显示', onSelect: () => window.api.revealInFolder(path) }
                ]
              })
            }}
          />
        )}
      </ul>

      {/* 常用目录（挂载） */}
      <section
        className={`home-section${dropPinnedSection ? ' is-drop-target' : ''}`}
        aria-label="常用目录"
        onDragOver={onPinnedDragOver}
        onDragLeave={onPinnedDragLeave}
        onDrop={onPinnedDrop}
      >
        <div className="home-section-head">
          <button
            type="button"
            className="home-section-toggle"
            aria-expanded={!pinnedCollapsed}
            onClick={() => setPinnedCollapsed((c) => !c)}
          >
            <span className="home-section-caret" aria-hidden="true">
              {pinnedCollapsed ? <ChevronRight size={12} strokeWidth={2} /> : <ChevronDown size={12} strokeWidth={2} />}
            </span>
            <Pin size={13} strokeWidth={1.75} />
            <span>常用目录</span>
          </button>
          <button
            type="button"
            className="home-section-add"
            title="固定常用目录…"
            aria-label="固定常用目录"
            onClick={() => {
              setPinnedCollapsed(false)
              onPinFolder?.()
            }}
          >
            <Plus size={14} strokeWidth={1.75} />
          </button>
        </div>

        {!pinnedCollapsed &&
          (organization.pinnedFolders.length === 0 ? (
            <p className="home-side-empty">暂无常用目录</p>
          ) : (
            <ul className="folder-tree" role="tree" aria-label="常用目录列表">
              {organization.pinnedFolders.map((pf, idx) => {
                const label = pf.label ?? folderLeafName(pf.path)
                const isEditing = editing?.kind === 'pinned' && editing.id === pf.id
                if (isEditing) {
                  return (
                    <li key={pf.id} className="folder-row home-side-edit-row">
                      <span className="folder-toggle" aria-hidden="true" />
                      <span className="nav-icon" aria-hidden="true">
                        <Folder size={15} strokeWidth={1.75} />
                      </span>
                      <InlineNameInput
                        initial={editing.initial}
                        ariaLabel="常用目录显示名称"
                        onCancel={() => setEditing(null)}
                        onCommit={(val) => {
                          setEditing(null)
                          onRenamePinnedFolder?.(pf.id, val)
                        }}
                      />
                    </li>
                  )
                }
                return (
                  <FolderNode
                    key={pf.id}
                    name={label}
                    path={pf.path}
                    icon={<Folder size={15} strokeWidth={1.75} />}
                    depth={0}
                    current={activeZone === 'pinned' && matchedPinned?.id === pf.id ? current : null}
                    onOpen={(path, nodeName) =>
                      onView({
                        kind: 'folder',
                        path,
                        title: samePath(path, pf.path) ? label : nodeName,
                        source: 'pinned'
                      })
                    }
                    onContextMenu={(e, path, nodeName) => {
                      if (samePath(path, pf.path)) {
                        e.preventDefault()
                        e.stopPropagation()
                        openPinnedMenu({ x: e.clientX, y: e.clientY }, pf, idx)
                      } else {
                        openFolderMenu(e, path, nodeName)
                      }
                    }}
                    onMore={(e) => {
                      const r = e.currentTarget.getBoundingClientRect()
                      openPinnedMenu({ x: r.left, y: r.bottom + 2 }, pf, idx)
                    }}
                  />
                )
              })}
            </ul>
          ))}
      </section>

      {/* 自定义虚拟分组 */}
      <section className="home-section" aria-label="文档分组">
        <div className="home-section-head">
          <button
            type="button"
            className="home-section-caret-btn"
            aria-label={groupsCollapsed ? '展开文档分组' : '收起文档分组'}
            aria-expanded={!groupsCollapsed}
            onClick={() => setGroupsCollapsed((c) => !c)}
          >
            <span className="home-section-caret" aria-hidden="true">
              {groupsCollapsed ? <ChevronRight size={12} strokeWidth={2} /> : <ChevronDown size={12} strokeWidth={2} />}
            </span>
          </button>
          <button
            type="button"
            className={`home-section-link${view.kind === 'groups-overview' ? ' is-active' : ''}`}
            title="文档分组总览"
            onClick={() => onView({ kind: 'groups-overview' })}
          >
            <FolderKanban size={13} strokeWidth={1.75} />
            <span>文档分组</span>
          </button>
          <button
            type="button"
            className="home-section-add"
            title="新建文档分组"
            aria-label="新建文档分组"
            onClick={() => {
              setGroupsCollapsed(false)
              setCreatingGroup(true)
            }}
          >
            <Plus size={14} strokeWidth={1.75} />
          </button>
        </div>

        {!groupsCollapsed && (
          <>
            {organization.docGroups.length === 0 && !creatingGroup ? (
              <p className="home-side-empty">暂无分组</p>
            ) : (
              <ul className="folder-tree" role="list" aria-label="文档分组列表">
                {organization.docGroups.map((g, idx) => {
                  const active = view.kind === 'group' && view.groupId === g.id
                  const isEditing = editing?.kind === 'group' && editing.id === g.id
                  const isDrop = dropGroupId === g.id
                  if (isEditing) {
                    return (
                      <li key={g.id} className="folder-row home-group-row home-side-edit-row">
                        <span className="nav-icon" aria-hidden="true">
                          <Tag size={14} strokeWidth={1.75} />
                        </span>
                        <InlineNameInput
                          initial={editing.initial}
                          ariaLabel="分组名称"
                          onCancel={() => setEditing(null)}
                          onCommit={(val) => {
                            setEditing(null)
                            if (val !== '') onRenameGroup?.(g.id, val)
                          }}
                        />
                      </li>
                    )
                  }
                  return (
                    <li key={g.id}>
                      <div
                        className={`folder-row home-group-row${active ? ' is-active' : ''}${isDrop ? ' is-drop-target' : ''}`}
                        onContextMenu={(e) => {
                          e.preventDefault()
                          openGroupMenu({ x: e.clientX, y: e.clientY }, g, idx)
                        }}
                        onDragOver={(e) => {
                          if (!hasDraggedFiles(e.dataTransfer)) return
                          e.preventDefault()
                          e.dataTransfer.dropEffect = 'copy'
                          if (dropGroupId !== g.id) setDropGroupId(g.id)
                        }}
                        onDragLeave={(e) => {
                          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                            setDropGroupId((prev) => (prev === g.id ? null : prev))
                          }
                        }}
                        onDrop={(e) => {
                          setDropGroupId(null)
                          const paths = readDraggedFilePaths(e.dataTransfer)
                          if (paths.length > 0) {
                            e.preventDefault()
                            if (onAddFilesToGroup !== undefined) onAddFilesToGroup(g.id, paths)
                            else paths.forEach((p) => onAddFileToGroup?.(g.id, p))
                          }
                        }}
                      >
                        <button
                          type="button"
                          className="folder-name"
                          title={`${g.name}（${g.files.length} 个文档）`}
                          onClick={() => onView({ kind: 'group', groupId: g.id })}
                        >
                          <span className="nav-icon" aria-hidden="true">
                            <Tag size={14} strokeWidth={1.75} />
                          </span>
                          <span className="home-group-label">{g.name}</span>
                          <span className="home-group-count">{g.files.length}</span>
                        </button>
                        <button
                          type="button"
                          className="home-side-more"
                          aria-label={`“${g.name}”的更多操作`}
                          title="更多操作"
                          onClick={(e) => {
                            e.stopPropagation()
                            const r = e.currentTarget.getBoundingClientRect()
                            openGroupMenu({ x: r.left, y: r.bottom + 2 }, g, idx)
                          }}
                        >
                          <MoreHorizontal size={14} strokeWidth={1.75} />
                        </button>
                      </div>
                    </li>
                  )
                })}
                {creatingGroup && (
                  <li className="folder-row home-group-row home-side-edit-row">
                    <span className="nav-icon" aria-hidden="true">
                      <Tag size={14} strokeWidth={1.75} />
                    </span>
                    <InlineNameInput
                      initial=""
                      placeholder="输入分组名称，回车创建"
                      ariaLabel="新分组名称"
                      onCancel={() => setCreatingGroup(false)}
                      onCommit={(val) => {
                        setCreatingGroup(false)
                        if (val !== '') onCreateGroup?.(val)
                      }}
                    />
                  </li>
                )}
              </ul>
            )}
          </>
        )}
      </section>

      {/* 本地磁盘（可整体折叠） */}
      <section className="home-section" aria-label="本地位置">
        <div className="home-section-head">
          <button
            type="button"
            className="home-section-toggle"
            aria-expanded={!localCollapsed}
            onClick={() => setLocalCollapsed((c) => !c)}
          >
            <span className="home-section-caret" aria-hidden="true">
              {localCollapsed ? <ChevronRight size={12} strokeWidth={2} /> : <ChevronDown size={12} strokeWidth={2} />}
            </span>
            <span>本地</span>
          </button>
        </div>
        {!localCollapsed && (
          <ul className="folder-tree" role="tree" aria-label="本地文件夹">
            {places.map((p) => (
              <FolderNode
                key={p.path}
                name={p.label}
                path={p.path}
                icon={ICONS[p.kind]}
                depth={0}
                current={activeZone === 'local' && p.path === matchedLocalScope ? current : null}
                onOpen={(path, name) =>
                  onView({
                    kind: 'folder',
                    path,
                    ...(path === p.path ? { title: p.label } : { title: name }),
                    source: 'local'
                  })
                }
                onContextMenu={(e, path, name) => openFolderMenu(e, path, path === p.path ? p.label : name)}
              />
            ))}
          </ul>
        )}
      </section>

      {menu !== null && (
        <ContextMenu x={menu.x} y={menu.y} items={menu.items} label={menu.label} onClose={() => setMenu(null)} />
      )}
    </nav>
  )
}

const ICONS: Record<LocalPlace['kind'], ReactNode> = {
  desktop: <Monitor size={15} strokeWidth={1.75} />,
  documents: <FileText size={15} strokeWidth={1.75} />,
  downloads: <Download size={15} strokeWidth={1.75} />,
  drive: <HardDrive size={15} strokeWidth={1.75} />
}

function InlineNameInput(props: {
  initial: string
  placeholder?: string
  ariaLabel: string
  onCommit: (value: string) => void
  onCancel: () => void
}) {
  const [value, setValue] = useState(props.initial)
  const doneRef = useRef(false)
  const finish = (commit: boolean): void => {
    if (doneRef.current) return
    doneRef.current = true
    if (commit) props.onCommit(value.trim())
    else props.onCancel()
  }
  return (
    <input
      className="home-side-rename"
      autoFocus
      aria-label={props.ariaLabel}
      placeholder={props.placeholder}
      value={value}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setValue(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') finish(true)
        if (e.key === 'Escape') finish(false)
      }}
      onBlur={() => finish(true)}
    />
  )
}

function FolderNode(props: {
  name: string
  path: string
  icon?: ReactNode
  depth: number
  current: string | null
  onOpen: (path: string, name: string) => void
  onContextMenu?: (e: MouseEvent, path: string, name: string) => void
  onMore?: (e: MouseEvent<HTMLButtonElement>) => void
}) {
  const { name, path, icon, depth, current, onOpen, onContextMenu, onMore } = props
  const [open, setOpen] = useState(false)
  const [children, setChildren] = useState<Array<{ name: string; path: string }> | null>(null)
  // 当前打开的文件夹在这个文件夹里面时，自动展开（如在右侧双击进入了子文件夹）
  const contains = current !== null && isInside(current, path)
  useEffect(() => {
    if (contains && !open) setOpen(true)
  }, [contains, open])
  useEffect(() => {
    if (open && children === null) void window.api.listSubfolders(path).then(setChildren)
  }, [open, children, path])

  const active = current !== null && samePath(current, path)
  return (
    <li role="treeitem" aria-expanded={open} aria-selected={active}>
      <div
        className={active ? 'folder-row is-active' : 'folder-row'}
        style={{ paddingLeft: 6 + depth * 14 }}
        onContextMenu={(e) => onContextMenu?.(e, path, name)}
      >
        <button
          type="button"
          className="folder-toggle"
          aria-label={open ? `收起“${name}”` : `展开“${name}”`}
          onClick={() => setOpen((o) => !o)}
          disabled={children !== null && children.length === 0}
        >
          {children !== null && children.length === 0 ? null : open ? <ChevronDown size={12} strokeWidth={2} /> : <ChevronRight size={12} strokeWidth={2} />}
        </button>
        <button type="button" className="folder-name" title={path} onClick={() => onOpen(path, name)}>
          <span className="nav-icon" aria-hidden="true">
            {icon ?? <Folder size={15} strokeWidth={1.75} />}
          </span>
          {name}
        </button>
        {onMore !== undefined && (
          <button
            type="button"
            className="home-side-more"
            aria-label={`“${name}”的更多操作`}
            title="更多操作"
            onClick={(e) => {
              e.stopPropagation()
              onMore(e)
            }}
          >
            <MoreHorizontal size={14} strokeWidth={1.75} />
          </button>
        )}
      </div>
      {open && children !== null && children.length > 0 && (
        <ul role="group">
          {children.map((c) => (
            <FolderNode
              key={c.path}
              name={c.name}
              path={c.path}
              depth={depth + 1}
              current={current}
              onOpen={onOpen}
              onContextMenu={onContextMenu}
            />
          ))}
        </ul>
      )}
    </li>
  )
}

/** 路径比较（Windows 不区分大小写，忽略末尾的分隔符） */
export function samePath(a: string, b: string): boolean {
  const n = (p: string): string => p.replace(/[\\/]+$/, '').toLowerCase()
  return n(a) === n(b)
}

function isInside(p: string, dir: string): boolean {
  const n = (x: string): string => x.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  const d = n(dir)
  return n(p).startsWith(d === '' ? '/' : `${d}/`)
}
