/**
 * 从 Word 文档新建：选择格式预设与教学案生成位置（默认为设置中的选项），再导入或选择文件。
 */
import { useEffect, useRef, useState } from 'react'
import type { DocxCreateDirMode, DocxCreateTarget } from '@shared/ipc'
import { PresetSelect, useDefaultPreset } from './PresetSelect'
import { CollageText } from '../theme/CollageText'

/** 从本地文件路径提取所在文件夹（兼容 Windows 盘符根目录与 POSIX 路径） */
export function parentDirOf(filePath: string): string {
  const normalized = filePath.replace(/[\\/]+$/, '')
  const sepIndex = Math.max(normalized.lastIndexOf('\\'), normalized.lastIndexOf('/'))
  if (sepIndex < 0) return ''
  if (sepIndex === 0) return normalized[0]!
  const dir = normalized.slice(0, sepIndex)
  if (/^[a-zA-Z]:$/.test(dir)) return `${dir}${normalized[sepIndex]}`
  return dir
}

interface Props {
  /** 首页中选中的 Word 文档；不设时点按钮后选择文件 */
  filePath?: string
  onChoose: (presetId: string, target: DocxCreateTarget) => Promise<void>
  onCancel: () => void
}

export function CreateFromDocxDialog({ filePath, onChoose, onCancel }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const touchedTargetRef = useRef(false)
  const defaultModePromiseRef = useRef<Promise<DocxCreateDirMode> | null>(null)
  const [presetId, setPresetId] = useDefaultPreset()
  const [target, setTarget] = useState<DocxCreateTarget>({ mode: 'library' })
  const [libraryDir, setLibraryDir] = useState('')
  const [busy, setBusy] = useState(false)

  const wordDir = filePath !== undefined ? parentDirOf(filePath) : ''

  useEffect(() => {
    dialogRef.current?.showModal()
    let cancelled = false
    const modePromise = window.api.getDocxCreateDirMode()
    defaultModePromiseRef.current = modePromise
    void modePromise.then((mode) => {
      if (!cancelled && !touchedTargetRef.current) {
        setTarget({ mode })
      }
    })
    void window.api.listProjects().then((r) => {
      if (!cancelled && r.ok) setLibraryDir(r.value.libraryDir)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const selectTarget = (next: DocxCreateTarget): void => {
    touchedTargetRef.current = true
    setTarget(next)
  }

  const pickCustomDir = async (): Promise<void> => {
    const startDir =
      target.mode === 'custom'
        ? target.dir
        : target.mode === 'same-dir' && wordDir !== ''
          ? wordDir
          : libraryDir
    const picked = await window.api.chooseFolder(startDir, '选择教学案生成位置')
    if (picked !== null) selectTarget({ mode: 'custom', dir: picked })
  }

  const pathLabel =
    target.mode === 'library'
      ? libraryDir || '教学案库'
      : target.mode === 'same-dir'
        ? wordDir || '所选 Word 文档所在文件夹'
        : target.dir
  const pathTitle =
    target.mode === 'library'
      ? libraryDir || undefined
      : target.mode === 'same-dir'
        ? wordDir || undefined
        : target.dir

  return (
    <dialog
      ref={dialogRef}
      className="dialog"
      aria-labelledby="from-docx-title"
      onCancel={(e) => {
        e.preventDefault()
        onCancel()
      }}
    >
      <h2 id="from-docx-title"><CollageText text="从 Word 文档新建" /></h2>
      {filePath !== undefined && (
        <p className="from-docx-file" title={filePath}>
          文档：{filePath.split(/[\\/]/).pop()}
        </p>
      )}
      <div className="field">
        <label className="field-label" htmlFor="from-docx-preset">
          格式预设
        </label>
        <PresetSelect id="from-docx-preset" value={presetId} onChange={setPresetId} />
      </div>
      <div className="field">
        <span className="field-label">生成位置</span>
        <div className="segmented from-docx-target" role="radiogroup" aria-label="生成位置">
          <button
            type="button"
            role="radio"
            aria-checked={target.mode === 'library'}
            className={target.mode === 'library' ? 'is-active' : undefined}
            disabled={busy}
            onClick={() => selectTarget({ mode: 'library' })}
          >
            教学案库
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={target.mode === 'same-dir'}
            className={target.mode === 'same-dir' ? 'is-active' : undefined}
            disabled={busy}
            onClick={() => selectTarget({ mode: 'same-dir' })}
          >
            Word 文档同目录
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={target.mode === 'custom'}
            className={target.mode === 'custom' ? 'is-active' : undefined}
            disabled={busy}
            onClick={() => void pickCustomDir()}
          >
            其他文件夹…
          </button>
        </div>
        <div className="dialog-location">
          <span className="dialog-path" title={pathTitle}>
            {pathLabel}
          </span>
          {target.mode === 'custom' && (
            <button type="button" className="link" disabled={busy} onClick={() => void pickCustomDir()}>
              更改…
            </button>
          )}
        </div>
      </div>
      <p className="field-hint">按预设识别作业单、整理解析（如【详解】改为【解析】、解析统一为黑色），新的教学案也使用这套格式。</p>
      <div className="dialog-actions">
        <button type="button" onClick={onCancel}>
          取消
        </button>
        <button
          type="button"
          className="primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            try {
              const resolvedTarget: DocxCreateTarget =
                !touchedTargetRef.current && defaultModePromiseRef.current !== null
                  ? { mode: await defaultModePromiseRef.current }
                  : target
              await onChoose(presetId, resolvedTarget)
            } finally {
              setBusy(false)
            }
          }}
        >
          {busy ? '正在导入…' : filePath !== undefined ? '导入' : '选择 Word 文档…'}
        </button>
      </div>
    </dialog>
  )
}
