/**
 * “文档分组”总览视图：点击左侧栏“🗂 文档分组”进入，各分组以文件夹图标棋盘格陈列，
 * 支持搜索、点击打开分组、长按卡片拖拽调整位置、就地新建、重命名、调序、删除，以及拖入文件。
 */
import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react'
import type { DocGroup } from '@shared/home-groups'
import { ContextMenu, type MenuItem } from './ContextMenu'
import { hasDraggedFiles, readDraggedFilePaths } from './HomeSidebar'

const LONG_PRESS_MS = 220
const LONG_PRESS_MOVE_PX = 8

interface Props {
  groups: DocGroup[]
  query: string
  onOpenGroup: (groupId: string) => void
  onCreateGroup: (name: string) => void
  onRenameGroup: (id: string, name: string) => void
  onDeleteGroup: (id: string) => void
  onMoveGroup: (id: string, delta: -1 | 1) => void
  onReorderGroups?: (orderedIds: string[]) => void
  onAddFileToGroup: (groupId: string, filePath: string) => void
  onAddFilesToGroup?: (groupId: string, filePaths: string[]) => void
}

interface PendingPress {
  groupId: string
  startX: number
  startY: number
  offsetX: number
  offsetY: number
  width: number
  height: number
  timer: number
}

interface ActiveDrag {
  groupId: string
  left: number
  top: number
  offsetX: number
  offsetY: number
  width: number
  height: number
}

export function GroupsGridView({
  groups,
  query,
  onOpenGroup,
  onCreateGroup,
  onRenameGroup,
  onDeleteGroup,
  onMoveGroup,
  onReorderGroups,
  onAddFileToGroup,
  onAddFilesToGroup
}: Props) {
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [dropGroupId, setDropGroupId] = useState<string | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; group: DocGroup; index: number } | null>(null)
  const [dragging, setDragging] = useState<ActiveDrag | null>(null)
  const [previewIds, setPreviewIds] = useState<string[] | null>(null)

  const gridRef = useRef<HTMLDivElement>(null)
  const pendingRef = useRef<PendingPress | null>(null)
  const draggingRef = useRef<ActiveDrag | null>(null)
  const previewIdsRef = useRef<string[] | null>(null)
  const groupsRef = useRef(groups)
  const reorderCbRef = useRef(onReorderGroups)
  const suppressClickRef = useRef(false)

  groupsRef.current = groups
  reorderCbRef.current = onReorderGroups

  const cancelDrag = (): void => {
    if (pendingRef.current !== null) {
      window.clearTimeout(pendingRef.current.timer)
      pendingRef.current = null
    }
    draggingRef.current = null
    previewIdsRef.current = null
    setDragging(null)
    setPreviewIds(null)
  }

  useEffect(() => {
    return () => {
      if (pendingRef.current !== null) window.clearTimeout(pendingRef.current.timer)
    }
  }, [])

  useEffect(() => {
    const onPointerMove = (e: globalThis.PointerEvent): void => {
      const pending = pendingRef.current
      if (pending !== null) {
        if (Math.hypot(e.clientX - pending.startX, e.clientY - pending.startY) > LONG_PRESS_MOVE_PX) {
          window.clearTimeout(pending.timer)
          pendingRef.current = null
        }
        return
      }
      const drag = draggingRef.current
      if (drag === null) return

      const nextDrag: ActiveDrag = {
        ...drag,
        left: e.clientX - drag.offsetX,
        top: e.clientY - drag.offsetY
      }
      draggingRef.current = nextDrag
      setDragging(nextDrag)

      const cards = gridRef.current?.querySelectorAll<HTMLElement>('[data-group-id]') ?? []
      let hitId: string | null = null
      for (const card of cards) {
        const id = card.dataset.groupId
        if (id === undefined) continue
        const r = card.getBoundingClientRect()
        if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
          hitId = id
          break
        }
      }
      if (hitId !== null && hitId !== drag.groupId && previewIdsRef.current !== null) {
        const list = previewIdsRef.current.slice()
        const fromIdx = list.indexOf(drag.groupId)
        const toIdx = list.indexOf(hitId)
        if (fromIdx >= 0 && toIdx >= 0 && fromIdx !== toIdx) {
          const [moved] = list.splice(fromIdx, 1)
          list.splice(toIdx, 0, moved!)
          previewIdsRef.current = list
          setPreviewIds(list)
        }
      }
    }

    const onPointerUp = (): void => {
      if (pendingRef.current !== null) {
        window.clearTimeout(pendingRef.current.timer)
        pendingRef.current = null
      }
      const drag = draggingRef.current
      const finalOrder = previewIdsRef.current
      if (drag === null) return

      draggingRef.current = null
      previewIdsRef.current = null
      setDragging(null)
      setPreviewIds(null)

      window.setTimeout(() => {
        suppressClickRef.current = false
      }, 0)

      if (finalOrder !== null) {
        const original = groupsRef.current.map((g) => g.id)
        const changed = finalOrder.length === original.length && finalOrder.some((id, i) => id !== original[i])
        if (changed) reorderCbRef.current?.(finalOrder)
      }
    }

    const onKeyDown = (e: globalThis.KeyboardEvent): void => {
      if (e.key === 'Escape' && (pendingRef.current !== null || draggingRef.current !== null)) {
        suppressClickRef.current = false
        cancelDrag()
      }
    }

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', cancelDrag)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', cancelDrag)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  const q = query.trim().toLowerCase()
  const orderedGroups =
    q === '' && previewIds !== null
      ? (previewIds.map((id) => groups.find((g) => g.id === id)).filter((g): g is DocGroup => g !== undefined))
      : groups
  const visible = q === '' ? orderedGroups : orderedGroups.filter((g) => g.name.toLowerCase().includes(q))

  if (visible.length === 0 && q !== '') {
    return <p className="home-empty">没有名称包含“{query}”的文档分组。</p>
  }

  const menuItems = (g: DocGroup, index: number): MenuItem[] => [
    { label: '打开分组', onSelect: () => onOpenGroup(g.id) },
    { label: '重命名', onSelect: () => setRenamingId(g.id) },
    'separator',
    { label: '上移', disabled: index === 0, onSelect: () => onMoveGroup(g.id, -1) },
    { label: '下移', disabled: index >= groups.length - 1, onSelect: () => onMoveGroup(g.id, 1) },
    'separator',
    { label: '删除分组', danger: true, onSelect: () => onDeleteGroup(g.id) }
  ]

  const openMenu = (e: MouseEvent, group: DocGroup, index: number): void => {
    e.preventDefault()
    e.stopPropagation()
    setMenu({ x: e.clientX, y: e.clientY, group, index })
  }

  const startLongPress = (e: PointerEvent<HTMLDivElement>, g: DocGroup): void => {
    if (e.button !== 0 || q !== '' || renamingId !== null || groups.length < 2) return
    if ((e.target as HTMLElement).closest('button, input') !== null) return

    const rect = e.currentTarget.getBoundingClientRect()
    const offsetX = e.clientX - rect.left
    const offsetY = e.clientY - rect.top
    if (pendingRef.current !== null) window.clearTimeout(pendingRef.current.timer)

    const timer = window.setTimeout(() => {
      pendingRef.current = null
      const active: ActiveDrag = {
        groupId: g.id,
        left: rect.left,
        top: rect.top,
        offsetX,
        offsetY,
        width: rect.width,
        height: rect.height
      }
      const order = groupsRef.current.map((x) => x.id)
      draggingRef.current = active
      previewIdsRef.current = order
      suppressClickRef.current = true
      setMenu(null)
      setDragging(active)
      setPreviewIds(order)
    }, LONG_PRESS_MS)

    pendingRef.current = {
      groupId: g.id,
      startX: e.clientX,
      startY: e.clientY,
      offsetX,
      offsetY,
      width: rect.width,
      height: rect.height,
      timer
    }
  }

  const draggedGroup = dragging !== null ? (groups.find((g) => g.id === dragging.groupId) ?? null) : null

  return (
    <>
      <div
        ref={gridRef}
        className={`groups-grid${dragging !== null ? ' is-reordering' : ''}`}
        role="list"
        aria-label="文档分组列表"
      >
        {visible.map((g) => {
          const origIndex = groups.findIndex((x) => x.id === g.id)
          const isRenaming = renamingId === g.id
          const isDrop = dropGroupId === g.id
          const isDragOrigin = dragging?.groupId === g.id
          return (
            <div
              key={g.id}
              data-group-id={g.id}
              role="listitem"
              tabIndex={0}
              className={`group-card${isDrop ? ' is-drop-target' : ''}${isDragOrigin ? ' is-drag-origin' : ''}`}
              title={`${g.name}（${g.files.length} 个文档）· 单击进入，长按拖拽调整位置`}
              onPointerDown={(e) => startLongPress(e, g)}
              onClick={() => {
                if (suppressClickRef.current) return
                if (!isRenaming) onOpenGroup(g.id)
              }}
              onKeyDown={(e) => {
                if (isRenaming) return
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onOpenGroup(g.id)
                }
              }}
              onContextMenu={(e) => openMenu(e, g, origIndex)}
              onDragOver={(e) => {
                if (draggingRef.current !== null || !hasDraggedFiles(e.dataTransfer)) return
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
                  else paths.forEach((p) => onAddFileToGroup(g.id, p))
                }
              }}
            >
              <button
                type="button"
                className="group-card-more icon-button"
                aria-label={`“${g.name}”的更多操作`}
                title="更多操作"
                onClick={(e) => {
                  e.stopPropagation()
                  const r = e.currentTarget.getBoundingClientRect()
                  setMenu({ x: r.left, y: r.bottom + 2, group: g, index: origIndex })
                }}
              >
                ⋯
              </button>
              <div className="group-card-icon" aria-hidden="true">
                <FolderIcon />
                <span className="group-card-badge">{g.files.length}</span>
              </div>
              {isRenaming ? (
                <GridNameInput
                  initial={g.name}
                  ariaLabel="分组名称"
                  onCancel={() => setRenamingId(null)}
                  onCommit={(val) => {
                    setRenamingId(null)
                    if (val !== '') onRenameGroup(g.id, val)
                  }}
                />
              ) : (
                <div className="group-card-name">{g.name}</div>
              )}
              <div className="group-card-meta">{g.files.length === 0 ? '空分组' : `${g.files.length} 个文档`}</div>
            </div>
          )
        })}

        {q === '' &&
          (creating ? (
            <div className="group-card is-new is-editing" role="listitem">
              <div className="group-card-icon" aria-hidden="true">
                <FolderIcon dashed />
              </div>
              <GridNameInput
                initial=""
                placeholder="输入分组名称"
                ariaLabel="新分组名称"
                onCancel={() => setCreating(false)}
                onCommit={(val) => {
                  setCreating(false)
                  if (val !== '') onCreateGroup(val)
                }}
              />
              <div className="group-card-meta">回车创建 · Esc 取消</div>
            </div>
          ) : (
            <button type="button" className="group-card is-new" onClick={() => setCreating(true)}>
              <div className="group-card-icon" aria-hidden="true">
                <span className="group-card-plus">＋</span>
              </div>
              <div className="group-card-name">新建分组</div>
              <div className="group-card-meta">点击创建一个虚拟分组</div>
            </button>
          ))}
      </div>

      {dragging !== null && draggedGroup !== null && (
        <div
          className="group-card group-card-ghost"
          aria-hidden="true"
          style={{
            left: dragging.left,
            top: dragging.top,
            width: dragging.width,
            height: dragging.height
          }}
        >
          <div className="group-card-icon">
            <FolderIcon />
            <span className="group-card-badge">{draggedGroup.files.length}</span>
          </div>
          <div className="group-card-name">{draggedGroup.name}</div>
          <div className="group-card-meta">{draggedGroup.files.length === 0 ? '空分组' : `${draggedGroup.files.length} 个文档`}</div>
        </div>
      )}

      {menu !== null && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menuItems(menu.group, menu.index)}
          label={`“${menu.group.name}”的操作`}
          onClose={() => setMenu(null)}
        />
      )}
    </>
  )
}

function FolderIcon({ dashed = false }: { dashed?: boolean }) {
  return (
    <svg className="group-folder-svg" viewBox="0 0 64 52" fill="none" aria-hidden="true">
      <path
        d="M5 10C5 7.23858 7.23858 5 10 5H24.2C25.9 5 27.5 5.85 28.4 7.26L30.8 11H54C56.7614 11 59 13.2386 59 16V42C59 44.7614 56.7614 47 54 47H10C7.23858 47 5 44.7614 5 42V10Z"
        fill="var(--star)"
        fillOpacity={dashed ? 0.16 : 0.24}
        stroke="var(--star)"
        strokeWidth="2.4"
        strokeDasharray={dashed ? '4 3' : undefined}
      />
      <path
        d="M5 18H59V42C59 44.7614 56.7614 47 54 47H10C7.23858 47 5 44.7614 5 42V18Z"
        fill="var(--star)"
        fillOpacity={dashed ? 0.1 : 0.18}
      />
    </svg>
  )
}

function GridNameInput(props: {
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
      className="group-card-rename"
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
