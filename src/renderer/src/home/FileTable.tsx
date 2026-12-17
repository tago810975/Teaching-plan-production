/**
 * 首页的文件列表（“最近”、各文件夹与虚拟分组共用）：
 * - 支持多选（复选框、Ctrl/Cmd 点选、Shift 连选、Ctrl/Cmd+A 全选）及多选后右键批量操作；
 * - 支持按名称 / 最后修改时间排序及时间分布分组，拖拽文件（含多选批量拖拽）到左侧虚拟分组、拖拽文件夹到常用目录；
 * - F2 重命名，Delete 删除（在虚拟分组视图中按 Delete 仅移出分组，不删原文件）。
 */
import { Fragment, useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react'
import { Folder } from 'lucide-react'
import type { ExtractMode } from '@core/model/extract-sections'
import { ContextMenu, type MenuItem } from './ContextMenu'
import { prunePathSelection, selectPathRange, togglePathSelection } from './file-selection'
import { groupByTimeDistribution, type FileSort, type SortField } from './file-sort'
import { DRAG_FILE_MIME, DRAG_FILES_MIME, DRAG_FOLDER_MIME } from './HomeSidebar'

export interface FileItem {
  /** 文件或文件夹的完整路径 */
  path: string
  kind: 'folder' | 'project' | 'docx'
  /** 显示的名称：教学案为其中的名称，其余为文件名 */
  name: string
  /** 文件名（教学案的名称与文件名不同时显示） */
  fileName: string
  status: 'ok' | 'missing' | 'error'
  error?: string
  questionCount?: number
  modifiedAt?: string
  openedAt?: string
  /** “最近”或分组中显示的位置 */
  location?: string
  /** 只在最近打开记录中（不在教学案库里），可以从列表中移除 */
  recentOnly?: boolean
  /** 所属的虚拟分组 */
  groups?: Array<{ id: string; name: string }>
}

export interface FileActions {
  open: (item: FileItem) => void
  exportWord: (item: FileItem) => void
  createFromDocx: (item: FileItem) => void
  rename: (item: FileItem, newStem: string) => Promise<string | null>
  remove: (item: FileItem) => void
  forget: (item: FileItem) => void
  pinFolder?: (dirPath: string) => void
  unpinFolder?: (dirPath: string) => void
  isPinnedFolder?: (dirPath: string) => boolean
  assignGroups?: (item: FileItem) => void
  removeFromGroup?: (item: FileItem) => void
  openGroup?: (groupId: string) => void
  openMany?: (items: FileItem[]) => void
  compileBook?: (items: FileItem[]) => void
  extractSections?: (items: FileItem[], mode: ExtractMode) => void
  assignGroupsMany?: (items: FileItem[]) => void
  removeManyFromGroup?: (items: FileItem[]) => void
  removeMany?: (items: FileItem[]) => void
  forgetMany?: (items: FileItem[]) => void
  pinManyFolders?: (dirPaths: string[]) => void
}

interface Props {
  items: FileItem[]
  actions: FileActions
  showLocation: boolean
  emptyText: string
  /** 当前处于哪个虚拟分组视图中（用于“从分组移出”操作及 Delete 安全语义） */
  activeGroupName?: string
  /** 排序状态与切换回调（传入后表头“名称 / 修改时间”可点击排序，按修改时间时显示时间分布） */
  sort?: FileSort
  onSortChange?: (field: SortField) => void
}

export function FileTable({ items, actions, showLocation, emptyText, activeGroupName, sort, onSortChange }: Props) {
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[]; label: string } | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [selectedPaths, setSelectedPaths] = useState<string[]>([])
  const [anchorPath, setAnchorPath] = useState<string | null>(null)

  const showGroupsCol = activeGroupName === undefined
  const colCount = 4 + (showGroupsCol ? 1 : 0) + (showLocation ? 1 : 0)
  const timeField = sort?.field === 'openedAt' ? 'openedAt' : 'modifiedAt'
  const timeLabel = timeField === 'openedAt' ? '打开时间' : '修改时间'
  const sections = useMemo(
    () => (sort && sort.field !== 'name' ? groupByTimeDistribution(items, new Date(), timeField) : [{ key: 'all', label: '', items }]),
    [items, sort?.field, timeField]
  )
  const orderedItems = useMemo(() => sections.flatMap((s) => s.items), [sections])
  const orderedPaths = useMemo(() => orderedItems.map((i) => i.path), [orderedItems])

  useEffect(() => {
    setSelectedPaths((prev) => {
      const pruned = prunePathSelection(prev, orderedPaths)
      if (pruned.length === prev.length && pruned.every((p, idx) => p === prev[idx])) return prev
      return pruned
    })
    setAnchorPath((prev) => (prev !== null && orderedPaths.includes(prev) ? prev : null))
  }, [orderedPaths])

  if (items.length === 0) return <p className="home-empty">{emptyText}</p>

  const selectedSet = new Set(selectedPaths)
  const selectedItems = orderedItems.filter((i) => selectedSet.has(i.path))

  const sortArrow = (field: SortField): string => {
    if (sort?.field !== field) return ''
    return sort.dir === 'asc' ? ' ↑' : ' ↓'
  }

  const singleMenuItems = (item: FileItem): MenuItem[] => {
    const reveal: MenuItem = { label: '在文件夹中显示', onSelect: () => window.api.revealInFolder(item.path) }
    const rename: MenuItem = { label: '重命名', onSelect: () => setRenaming(item.path) }
    const remove: MenuItem = { label: '删除（移到回收站）', danger: true, onSelect: () => actions.remove(item) }
    const forget: MenuItem[] = item.recentOnly === true ? [{ label: '从最近列表中移除', onSelect: () => actions.forget(item) }] : []
    const removeFromGroupItem: MenuItem[] =
      activeGroupName !== undefined && actions.removeFromGroup !== undefined
        ? [{ label: `从“${activeGroupName}”移出`, onSelect: () => actions.removeFromGroup!(item) }]
        : []
    const assignGroupItem: MenuItem[] =
      actions.assignGroups !== undefined ? [{ label: '加入 / 管理分组…', onSelect: () => actions.assignGroups!(item) }] : []
    const groupSection: MenuItem[] =
      removeFromGroupItem.length > 0 || assignGroupItem.length > 0 ? ['separator', ...removeFromGroupItem, ...assignGroupItem] : []

    if (item.kind === 'folder') {
      const pinned = actions.isPinnedFolder?.(item.path) ?? false
      const pinItems: MenuItem[] =
        actions.pinFolder !== undefined && actions.unpinFolder !== undefined
          ? [
              pinned
                ? { label: '取消固定常用目录', onSelect: () => actions.unpinFolder!(item.path) }
                : { label: '固定到常用目录', onSelect: () => actions.pinFolder!(item.path) }
            ]
          : []
      return [{ label: '打开', onSelect: () => actions.open(item) }, ...pinItems, 'separator', reveal]
    }
    if (item.status === 'missing') {
      if (removeFromGroupItem.length > 0) return removeFromGroupItem
      return [{ label: '从列表中移除', onSelect: () => actions.forget(item) }]
    }
    if (item.kind === 'docx') {
      return [
        { label: '用这个 Word 文档新建教学案…', onSelect: () => actions.createFromDocx(item) },
        ...groupSection,
        'separator',
        rename,
        reveal,
        'separator',
        remove
      ]
    }
    const ok = item.status === 'ok'
    const extractMenuItems: MenuItem[] =
      ok && actions.extractSections !== undefined
        ? [
            { label: '提取独立作业册…', onSelect: () => actions.extractSections!([item], 'homework') },
            { label: '提取知识梳理…', onSelect: () => actions.extractSections!([item], 'knowledge') }
          ]
        : []
    return [
      { label: '打开', disabled: !ok, onSelect: () => actions.open(item) },
      { label: '导出 Word / PDF…', disabled: !ok, onSelect: () => actions.exportWord(item) },
      ...extractMenuItems,
      ...groupSection,
      'separator',
      rename,
      reveal,
      'separator',
      remove,
      ...forget
    ]
  }

  const batchMenuItems = (chosen: FileItem[]): MenuItem[] => {
    const projects = chosen.filter((i) => i.kind === 'project' && i.status === 'ok')
    const validFiles = chosen.filter((i) => i.kind !== 'folder' && i.status !== 'missing')
    const folders = chosen.filter((i) => i.kind === 'folder')
    const unpinnedFolders = folders.filter((f) => !(actions.isPinnedFolder?.(f.path) ?? false))
    const forgettable = chosen.filter((i) => i.recentOnly === true || i.status === 'missing')

    const list: MenuItem[] = []
    if (projects.length > 0 && actions.openMany !== undefined) {
      list.push({ label: `打开选中的 ${projects.length} 份教学案`, onSelect: () => actions.openMany!(projects) })
    }
    if (projects.length >= 2 && actions.compileBook !== undefined) {
      list.push({ label: `合订成册…（${projects.length} 份教学案）`, onSelect: () => actions.compileBook!(projects) })
    }
    if (projects.length > 0 && actions.extractSections !== undefined) {
      list.push({ label: `提取独立作业册…（${projects.length} 份）`, onSelect: () => actions.extractSections!(projects, 'homework') })
      list.push({ label: `提取知识梳理…（${projects.length} 份）`, onSelect: () => actions.extractSections!(projects, 'knowledge') })
    }
    if (activeGroupName !== undefined && actions.removeManyFromGroup !== undefined) {
      list.push({ label: `从“${activeGroupName}”移出（${chosen.length} 项）`, onSelect: () => actions.removeManyFromGroup!(chosen) })
    }
    if (validFiles.length > 0 && actions.assignGroupsMany !== undefined) {
      list.push({ label: `加入 / 管理分组…（${validFiles.length} 个文档）`, onSelect: () => actions.assignGroupsMany!(validFiles) })
    }
    if (unpinnedFolders.length > 0 && actions.pinManyFolders !== undefined) {
      list.push({
        label: `固定选中的 ${unpinnedFolders.length} 个目录到常用目录`,
        onSelect: () => actions.pinManyFolders!(unpinnedFolders.map((f) => f.path))
      })
    }
    if (validFiles.length > 0 && actions.removeMany !== undefined) {
      if (list.length > 0) list.push('separator')
      list.push({
        label: `删除选中的 ${validFiles.length} 个文件（移到回收站）`,
        danger: true,
        onSelect: () => actions.removeMany!(validFiles)
      })
    }
    if (activeGroupName === undefined && forgettable.length > 0 && actions.forgetMany !== undefined) {
      if (validFiles.length === 0 && list.length > 0) list.push('separator')
      list.push({ label: `从最近列表中移除（${forgettable.length} 项）`, onSelect: () => actions.forgetMany!(forgettable) })
    }
    if (list.length > 0) list.push('separator')
    list.push({ label: '取消全选', onSelect: () => setSelectedPaths([]) })
    return list
  }

  const openMenuAt = (x: number, y: number, item: FileItem): void => {
    if (selectedSet.has(item.path) && selectedItems.length > 1) {
      setMenu({
        x,
        y,
        items: batchMenuItems(selectedItems),
        label: `已选 ${selectedItems.length} 项的批量操作`
      })
      return
    }
    setSelectedPaths([item.path])
    setAnchorPath(item.path)
    setMenu({ x, y, items: singleMenuItems(item), label: `“${item.name}”的操作` })
  }

  const openMenu = (e: MouseEvent, item: FileItem): void => {
    e.preventDefault()
    openMenuAt(e.clientX, e.clientY, item)
  }

  const onRowClick = (e: MouseEvent<HTMLTableRowElement>, item: FileItem): void => {
    if (e.metaKey || e.ctrlKey) {
      setSelectedPaths((prev) => togglePathSelection(prev, orderedPaths, item.path))
      setAnchorPath(item.path)
    } else if (e.shiftKey) {
      setSelectedPaths(selectPathRange(orderedPaths, anchorPath, item.path))
      if (anchorPath === null) setAnchorPath(item.path)
    } else {
      setSelectedPaths([item.path])
      setAnchorPath(item.path)
    }
  }

  const onRowKey = (e: KeyboardEvent<HTMLTableRowElement>, item: FileItem): void => {
    if (renaming !== null) return
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault()
      setSelectedPaths(orderedPaths)
      if (orderedPaths.length > 0) setAnchorPath(orderedPaths[0]!)
      return
    }
    if (e.key === 'Escape' && selectedPaths.length > 0) {
      e.preventDefault()
      setSelectedPaths([])
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      if (selectedItems.length > 1 && selectedSet.has(item.path) && actions.openMany !== undefined) {
        const projects = selectedItems.filter((i) => i.kind === 'project' && i.status === 'ok')
        if (projects.length > 0) actions.openMany(projects)
      } else if (item.kind === 'docx') {
        actions.createFromDocx(item)
      } else if (item.status === 'ok') {
        actions.open(item)
      }
    } else if (e.key === 'F2' && item.kind !== 'folder' && item.status !== 'missing') {
      e.preventDefault()
      setRenaming(item.path)
    } else if (e.key === 'Delete') {
      e.preventDefault()
      if (selectedItems.length > 1 && selectedSet.has(item.path)) {
        if (activeGroupName !== undefined && actions.removeManyFromGroup !== undefined) {
          actions.removeManyFromGroup(selectedItems)
        } else {
          const validFiles = selectedItems.filter((i) => i.kind !== 'folder' && i.status !== 'missing')
          if (validFiles.length > 0 && actions.removeMany !== undefined) actions.removeMany(validFiles)
          else {
            const missingOnly = selectedItems.filter((i) => i.status === 'missing')
            if (missingOnly.length > 0 && actions.forgetMany !== undefined) actions.forgetMany(missingOnly)
          }
        }
      } else if (item.kind !== 'folder') {
        if (activeGroupName !== undefined && actions.removeFromGroup !== undefined) actions.removeFromGroup(item)
        else if (item.status === 'missing') actions.forget(item)
        else actions.remove(item)
      }
    } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      e.preventDefault()
      const r = e.currentTarget.getBoundingClientRect()
      openMenuAt(r.left + 40, r.bottom - 4, item)
    }
  }

  const onRowDragStart = (e: DragEvent<HTMLTableRowElement>, item: FileItem): void => {
    if (renaming === item.path) {
      e.preventDefault()
      return
    }
    if (item.kind === 'folder') {
      e.dataTransfer.setData(DRAG_FOLDER_MIME, item.path)
      e.dataTransfer.setData('text/plain', item.name)
      e.dataTransfer.effectAllowed = 'link'
      return
    }
    if (item.status !== 'missing') {
      const batch = selectedSet.has(item.path) ? selectedItems.filter((i) => i.kind !== 'folder' && i.status !== 'missing') : [item]
      if (batch.length > 1) {
        e.dataTransfer.setData(DRAG_FILES_MIME, JSON.stringify(batch.map((b) => b.path)))
        e.dataTransfer.setData(DRAG_FILE_MIME, batch[0]!.path)
        e.dataTransfer.setData('text/plain', `${batch.length} 个文档`)
      } else {
        e.dataTransfer.setData(DRAG_FILE_MIME, item.path)
        e.dataTransfer.setData('text/plain', item.name)
      }
      e.dataTransfer.effectAllowed = 'copy'
    }
  }

  const selectedValidFiles = selectedItems.filter((i) => i.kind !== 'folder' && i.status !== 'missing')
  const selectedProjects = selectedItems.filter((i) => i.kind === 'project' && i.status === 'ok')

  return (
    <>
      {selectedItems.length > 1 && (
        <div className="home-batch-bar" role="region" aria-label="批量操作">
          <span className="home-batch-count">已选 {selectedItems.length} 项（可右键查看更多操作）</span>
          <div className="home-batch-actions">
            {selectedProjects.length >= 2 && actions.compileBook !== undefined && (
              <button type="button" onClick={() => actions.compileBook!(selectedProjects)}>
                合订成册…
              </button>
            )}
            {selectedValidFiles.length > 0 && actions.assignGroupsMany !== undefined && (
              <button type="button" onClick={() => actions.assignGroupsMany!(selectedValidFiles)}>
                加入 / 管理分组…
              </button>
            )}
            {activeGroupName !== undefined && actions.removeManyFromGroup !== undefined && (
              <button type="button" onClick={() => actions.removeManyFromGroup!(selectedItems)}>
                从当前分组移出
              </button>
            )}
            {selectedValidFiles.length > 0 && actions.removeMany !== undefined && (
              <button type="button" className="danger" onClick={() => actions.removeMany!(selectedValidFiles)}>
                删除
              </button>
            )}
            <button type="button" className="link" onClick={() => setSelectedPaths([])}>
              取消选择
            </button>
          </div>
        </div>
      )}

      <table className="home-table">
        <thead>
          <tr>
            <th scope="col">
              {onSortChange !== undefined ? (
                <button
                  type="button"
                  className={`home-sort-btn${sort?.field === 'name' ? ' is-sorted' : ''}`}
                  onClick={() => onSortChange('name')}
                >
                  名称<span className="home-sort-arrow">{sortArrow('name')}</span>
                </button>
              ) : (
                '名称'
              )}
            </th>
            {showGroupsCol && (
              <th scope="col" className="home-col-groups">
                分组
              </th>
            )}
            <th scope="col" className="num">
              题目
            </th>
            <th scope="col">
              {onSortChange !== undefined ? (
                <button
                  type="button"
                  className={`home-sort-btn${sort?.field === timeField ? ' is-sorted' : ''}`}
                  onClick={() => onSortChange(timeField)}
                >
                  {timeLabel}<span className="home-sort-arrow">{sortArrow(timeField)}</span>
                </button>
              ) : (
                '修改时间'
              )}
            </th>
            {showLocation && <th scope="col">位置</th>}
            <th scope="col">
              <span className="visually-hidden">操作</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {sections.map((section) => (
            <Fragment key={section.key}>
              {sort?.field !== 'name' && section.label !== '' && (
                <tr className="home-time-group">
                  <td colSpan={colCount}>
                    <span className="home-time-group-label">{section.label}</span>
                    <span className="home-time-group-count">{section.items.length}</span>
                  </td>
                </tr>
              )}
              {section.items.map((item) => {
                const isSelected = selectedSet.has(item.path)
                const canDrag = renaming !== item.path && (item.kind === 'folder' || item.status !== 'missing')
                return (
                  <tr
                    key={item.path}
                    tabIndex={0}
                    aria-selected={isSelected}
                    draggable={canDrag}
                    onDragStart={(e) => onRowDragStart(e, item)}
                    className={[
                      'home-row',
                      item.status !== 'ok' ? 'is-unavailable' : '',
                      isSelected ? 'is-selected' : ''
                    ].join(' ')}
                    onClick={(e) => onRowClick(e, item)}
                    onDoubleClick={() => {
                      if (renaming === item.path) return
                      if (item.kind === 'docx') actions.createFromDocx(item)
                      else if (item.status === 'ok') actions.open(item)
                    }}
                    onContextMenu={(e) => openMenu(e, item)}
                    onKeyDown={(e) => onRowKey(e, item)}
                    title={
                      item.kind === 'docx'
                        ? '双击：用这个 Word 文档新建教学案；Ctrl/Shift 点击多选；可拖拽到左侧文档分组'
                        : item.kind === 'folder'
                          ? '双击进入；可拖拽或右键固定到左侧常用目录'
                          : item.status === 'ok'
                            ? '双击打开；Ctrl/Shift 点击多选并支持右键批量操作'
                            : undefined
                    }
                  >
                    <td>
                      <div className="home-row-main">
                        <span className={`file-icon file-icon--${item.kind}`} aria-hidden="true">
                          {item.kind === 'folder' ? <Folder size={15} strokeWidth={1.75} /> : null}
                        </span>
                        {renaming === item.path ? (
                          <RenameInput
                            item={item}
                            onDone={async (stemValue) => {
                              if (stemValue === null) {
                                setRenaming(null)
                                return
                              }
                              const problem = await actions.rename(item, stemValue)
                              if (problem === null) setRenaming(null)
                            }}
                          />
                        ) : (
                          <span className="home-row-name">{item.name}</span>
                        )}
                      </div>
                      {item.kind === 'project' && item.name !== stem(item.fileName) && renaming !== item.path && (
                        <span className="home-row-file">文件：{item.fileName}</span>
                      )}
                      {item.status === 'missing' && <span className="home-row-status">文件已被移动或删除</span>}
                      {item.status === 'error' && <span className="home-row-status">无法读取：{item.error}</span>}
                    </td>
                    {showGroupsCol && (
                      <td className="home-row-groups-cell">
                        {item.groups !== undefined && item.groups.length > 0 && (
                          <div className="home-row-groups">
                            {item.groups.map((g) => (
                              <button
                                key={g.id}
                                type="button"
                                className="home-group-tag"
                                title={`所属分组：${g.name}（点击打开该分组）`}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  actions.openGroup?.(g.id)
                                }}
                              >
                                {g.name}
                              </button>
                            ))}
                          </div>
                        )}
                      </td>
                    )}
                    <td className="num">{item.questionCount ?? ''}</td>
                    <td className="nowrap">{item[timeField] === undefined ? '' : formatTime(item[timeField])}</td>
                    {showLocation && (
                      <td className="home-row-path" title={item.path}>
                        {item.location}
                      </td>
                    )}
                    <td className="home-row-actions">
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`“${item.name}”的更多操作`}
                        title="更多操作"
                        onClick={(e) => {
                          e.stopPropagation()
                          const r = e.currentTarget.getBoundingClientRect()
                          openMenuAt(r.left, r.bottom + 2, item)
                        }}
                      >
                        ⋯
                      </button>
                    </td>
                  </tr>
                )
              })}
            </Fragment>
          ))}
        </tbody>
      </table>
      {menu !== null && <ContextMenu x={menu.x} y={menu.y} items={menu.items} label={menu.label} onClose={() => setMenu(null)} />}
    </>
  )
}

/** 就地重命名：回车确定，Esc 取消，离开输入框时确定（名称没变时不改）；失败时可以改了再试 */
function RenameInput({ item, onDone }: { item: FileItem; onDone: (stem: string | null) => Promise<void> }) {
  const original = stem(item.fileName)
  const [value, setValue] = useState(original)
  const busy = useRef(false)
  const finish = (v: string | null): void => {
    if (busy.current) return
    busy.current = true
    void onDone(v === null || v.trim() === original ? null : v.trim()).finally(() => {
      busy.current = false
    })
  }
  return (
    <input
      className="home-rename"
      autoFocus
      aria-label="新名称"
      value={value}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setValue(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') finish(value)
        if (e.key === 'Escape') finish(null)
      }}
      onBlur={() => finish(value)}
    />
  )
}

export function stem(fileName: string): string {
  return fileName.replace(/\.(tplan|docx)$/i, '')
}

export function formatTime(iso: string): string {
  const d = new Date(iso)
  const now = new Date()
  const pad = (n: number): string => String(n).padStart(2, '0')
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const t = d.getTime()
  if (t >= startOfToday) return `今天 ${hm}`
  if (t >= startOfToday - 86400000) return `昨天 ${hm}`
  const date = `${d.getMonth() + 1}月${d.getDate()}日`
  return d.getFullYear() === now.getFullYear() ? date : `${d.getFullYear()}年${date}`
}
