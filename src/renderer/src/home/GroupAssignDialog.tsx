/**
 * 把一个或多个文档批量加入 / 移出自定义虚拟分组，也可在对话框里直接新建分组。
 * 多选时若某个分组只包含部分所选文档，复选框显示半选态（indeterminate）；点击可统一全加或全移出。
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { DocGroup } from '@shared/home-groups'
import { CollageText } from '../theme/CollageText'

type TriState = 'all' | 'partial' | 'none'

interface Props {
  files: Array<{ name: string; path: string }>
  groups: DocGroup[]
  allGroupIds: string[]
  partialGroupIds: string[]
  onCreateGroup: (name: string) => Promise<DocGroup | null>
  onSave: (addGroupIds: string[], removeGroupIds: string[]) => Promise<void>
  onCancel: () => void
}

export function GroupAssignDialog({
  files,
  groups,
  allGroupIds,
  partialGroupIds,
  onCreateGroup,
  onSave,
  onCancel
}: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [states, setStates] = useState<Map<string, TriState>>(() => {
    const allSet = new Set(allGroupIds)
    const partialSet = new Set(partialGroupIds)
    const map = new Map<string, TriState>()
    for (const g of groups) {
      map.set(g.id, allSet.has(g.id) ? 'all' : partialSet.has(g.id) ? 'partial' : 'none')
    }
    return map
  })
  const [newName, setNewName] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    dialogRef.current?.showModal()
  }, [])

  const initialAll = useMemo(() => new Set(allGroupIds), [allGroupIds])
  const initialPartial = useMemo(() => new Set(partialGroupIds), [partialGroupIds])

  const stateOf = (id: string): TriState => states.get(id) ?? 'none'

  const toggle = (id: string): void => {
    setStates((prev) => {
      const next = new Map(prev)
      const cur = next.get(id) ?? 'none'
      next.set(id, cur === 'all' ? 'none' : 'all')
      return next
    })
  }

  const createAndCheck = async (): Promise<void> => {
    const trimmed = newName.trim()
    if (trimmed === '' || busy) return
    setBusy(true)
    try {
      const created = await onCreateGroup(trimmed)
      if (created !== null) {
        setStates((prev) => {
          const next = new Map(prev)
          next.set(created.id, 'all')
          return next
        })
        setNewName('')
      }
    } finally {
      setBusy(false)
    }
  }

  const submit = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    try {
      const addGroupIds: string[] = []
      const removeGroupIds: string[] = []
      for (const g of groups) {
        const s = stateOf(g.id)
        if (s === 'all') addGroupIds.push(g.id)
        else if (s === 'none' && (initialAll.has(g.id) || initialPartial.has(g.id))) removeGroupIds.push(g.id)
      }
      await onSave(addGroupIds, removeGroupIds)
    } finally {
      setBusy(false)
    }
  }

  const single = files.length === 1 ? files[0]! : null

  return (
    <dialog
      ref={dialogRef}
      className="dialog"
      aria-labelledby="group-assign-title"
      onCancel={(e) => {
        e.preventDefault()
        onCancel()
      }}
    >
      <h2 id="group-assign-title"><CollageText text="文档分组" /></h2>
      <div className="field">
        <span className="field-label">{single !== null ? '当前文档' : `已选 ${files.length} 个文档`}</span>
        {single !== null ? (
          <div className="dialog-path" title={single.path}>
            {single.name}
          </div>
        ) : (
          <div className="dialog-path" title={files.map((f) => f.path).join('\n')}>
            {files
              .slice(0, 4)
              .map((f) => f.name)
              .join('、')}
            {files.length > 4 ? ` 等 ${files.length} 项` : ''}
          </div>
        )}
      </div>

      <div className="field">
        <span className="field-label">所属分组（虚拟分组，不改变原文件位置）</span>
        {groups.length === 0 ? (
          <p className="field-hint">还没有分组，在下面输入名称即可新建一个。</p>
        ) : (
          <div className="group-assign-list" role="group" aria-label="选择分组">
            {groups.map((g) => {
              const s = stateOf(g.id)
              return (
                <label key={g.id} className="group-assign-item">
                  <TriCheckbox checked={s === 'all'} indeterminate={s === 'partial'} onChange={() => toggle(g.id)} />
                  <span className="group-assign-name">{g.name}</span>
                  <span className="group-assign-count">{g.files.length} 个文档</span>
                </label>
              )
            })}
          </div>
        )}
      </div>

      <div className="field">
        <label className="field-label" htmlFor="group-assign-new-name">
          新建分组
        </label>
        <div className="group-assign-new">
          <input
            id="group-assign-new-name"
            type="text"
            placeholder="例如：高二秋·敏思 / 期中专题"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void createAndCheck()
              }
            }}
          />
          <button type="button" disabled={newName.trim() === '' || busy} onClick={() => void createAndCheck()}>
            新建
          </button>
        </div>
      </div>

      <div className="dialog-actions">
        <button type="button" onClick={onCancel}>
          取消
        </button>
        <button type="button" className="primary" disabled={busy} onClick={() => void submit()}>
          {busy ? '正在保存…' : '确定'}
        </button>
      </div>
    </dialog>
  )
}

function TriCheckbox({
  checked,
  indeterminate,
  onChange
}: {
  checked: boolean
  indeterminate: boolean
  onChange: () => void
}) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ref.current !== null) ref.current.indeterminate = indeterminate
  }, [indeterminate])
  return <input ref={ref} type="checkbox" checked={checked} onChange={onChange} />
}
