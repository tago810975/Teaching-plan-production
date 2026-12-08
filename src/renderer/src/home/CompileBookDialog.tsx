/**
 * 多选教学案“合订成册”对话框：
 * 支持调整装订顺序、按名称排序、设置合订册名称与保存位置，
 * 以及自动生成目录（字号、引导符图样、独立成节从第 1 页编页）与每份分页/重新编号选项。
 */
import { useEffect, useRef, useState } from 'react'
import type { TocLeader } from '@core/model/types'
import type { OpenedProject } from '@shared/ipc'
import { CollageText } from '../theme/CollageText'
import type { FileItem } from './FileTable'

interface Props {
  files: FileItem[]
  defaultDir: string
  defaultTitle: string
  onDone: (opened: OpenedProject) => void
  onCancel: () => void
}

const SIZE_OPTIONS: ReadonlyArray<readonly [number, string]> = [
  [21, '五号 (10.5pt)'],
  [24, '小四 (12pt)'],
  [28, '四号 (14pt)'],
  [32, '三号 (16pt)']
]

const LEADER_OPTIONS: ReadonlyArray<readonly [TocLeader, string]> = [
  ['dot', '…… 圆点'],
  ['hyphen', '---- 横线'],
  ['underscore', '____ 下划线'],
  ['middleDot', '···· 居中点'],
  ['none', '空白']
]

const ZH_COLLATOR = new Intl.Collator('zh-CN', { numeric: true })

export function CompileBookDialog({ files, defaultDir, defaultTitle, onDone, onCancel }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [ordered, setOrdered] = useState<FileItem[]>(() => files)
  const [title, setTitle] = useState(defaultTitle)
  const [dir, setDir] = useState(defaultDir)
  const [includeToc, setIncludeToc] = useState(true)
  const [tocTitle, setTocTitle] = useState('目录')
  const [tocEntrySizeHalfPt, setTocEntrySizeHalfPt] = useState(28)
  const [tocLeader, setTocLeader] = useState<TocLeader>('dot')
  const [tocSeparateSection, setTocSeparateSection] = useState(true)
  const [pageBreakPerDoc, setPageBreakPerDoc] = useState(true)
  const [restartNumberingPerDoc, setRestartNumberingPerDoc] = useState(true)
  const [ensureHeadingPerDoc, setEnsureHeadingPerDoc] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    dialogRef.current?.showModal()
  }, [])

  const move = (index: number, delta: -1 | 1): void => {
    const nextIdx = index + delta
    if (nextIdx < 0 || nextIdx >= ordered.length) return
    setOrdered((prev) => {
      const next = prev.slice()
      ;[next[index], next[nextIdx]] = [next[nextIdx]!, next[index]!]
      return next
    })
  }

  const removeAt = (index: number): void => {
    if (ordered.length <= 2) return
    setOrdered((prev) => prev.filter((_, i) => i !== index))
  }

  const sortByName = (): void => {
    setOrdered((prev) => prev.slice().sort((a, b) => ZH_COLLATOR.compare(a.name, b.name)))
  }

  const submit = async (): Promise<void> => {
    if (busy || ordered.length === 0 || title.trim() === '') return
    setBusy(true)
    setError(null)
    try {
      const res = await window.api.compileBook({
        filePaths: ordered.map((f) => f.path),
        dir: dir.trim() === '' ? null : dir,
        options: {
          title: title.trim(),
          includeToc,
          tocTitle: tocTitle.trim() || '目录',
          tocEntrySizeHalfPt,
          tocLeader,
          tocSeparateSection,
          pageBreakPerDoc,
          restartNumberingPerDoc,
          ensureHeadingPerDoc
        }
      })
      if (!res.ok) {
        setError(res.error)
        return
      }
      onDone(res.value)
    } catch (err) {
      setError(`合订成册失败：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="dialog compile-book-dialog"
      aria-labelledby="compile-book-title"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) onCancel()
      }}
    >
      <h2 id="compile-book-title"><CollageText text="合订成册" /></h2>

      <div className="field">
        <label className="field-label" htmlFor="compile-book-name">
          合订册名称
        </label>
        <input
          id="compile-book-name"
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          disabled={busy}
        />
      </div>

      <div className="field">
        <div className="compile-book-list-head">
          <span className="field-label">装订顺序（共 {ordered.length} 份）</span>
          <button type="button" className="link" onClick={sortByName} disabled={busy}>
            按名称排序
          </button>
        </div>
        <ol className="compile-book-list">
          {ordered.map((item, idx) => (
            <li key={item.path} className="compile-book-row">
              <span className="compile-book-idx">{idx + 1}.</span>
              <span className="compile-book-name" title={item.path}>
                {item.name}
              </span>
              <span className="compile-book-ops">
                <button
                  type="button"
                  className="icon-button"
                  aria-label="上移"
                  title="上移"
                  disabled={busy || idx === 0}
                  onClick={() => move(idx, -1)}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="下移"
                  title="下移"
                  disabled={busy || idx === ordered.length - 1}
                  onClick={() => move(idx, 1)}
                >
                  ↓
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="移除"
                  title={ordered.length <= 2 ? '至少保留 2 份文档' : '从本次合订中移除'}
                  disabled={busy || ordered.length <= 2}
                  onClick={() => removeAt(idx)}
                >
                  ×
                </button>
              </span>
            </li>
          ))}
        </ol>
      </div>

      <div className="field compile-book-options">
        <span className="field-label">排版与目录</span>
        <label className="checkbox">
          <input type="checkbox" checked={pageBreakPerDoc} onChange={(e) => setPageBreakPerDoc(e.target.checked)} disabled={busy} />
          <span>每份文档从新的一页开始</span>
        </label>
        <label className="checkbox">
          <input type="checkbox" checked={restartNumberingPerDoc} onChange={(e) => setRestartNumberingPerDoc(e.target.checked)} disabled={busy} />
          <span>每份文档开头题号从 1 重新编号</span>
        </label>
        <label className="checkbox">
          <input type="checkbox" checked={ensureHeadingPerDoc} onChange={(e) => setEnsureHeadingPerDoc(e.target.checked)} disabled={busy} />
          <span>文档开头无大标题时自动用文档名补齐大标题</span>
        </label>
        <label className="checkbox">
          <input type="checkbox" checked={includeToc} onChange={(e) => setIncludeToc(e.target.checked)} disabled={busy} />
          <span>开头自动生成目录（可按大标题实时更新页码）</span>
        </label>
        {includeToc && (
          <div className="compile-book-toc-sub">
            <div className="compile-book-toc-row">
              <label>
                <span>目录标题</span>
                <input type="text" value={tocTitle} onChange={(e) => setTocTitle(e.target.value)} disabled={busy} />
              </label>
              <label>
                <span>条目字号</span>
                <select value={tocEntrySizeHalfPt} onChange={(e) => setTocEntrySizeHalfPt(Number(e.target.value))} disabled={busy}>
                  {SIZE_OPTIONS.map(([v, label]) => (
                    <option key={v} value={v}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>引导符</span>
                <select value={tocLeader} onChange={(e) => setTocLeader(e.target.value as TocLeader)} disabled={busy}>
                  {LEADER_OPTIONS.map(([v, label]) => (
                    <option key={v} value={v}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="checkbox">
              <input type="checkbox" checked={tocSeparateSection} onChange={(e) => setTocSeparateSection(e.target.checked)} disabled={busy} />
              <span>目录独立成节（目录页不显示页眉页脚，正文从第 1 页编页）</span>
            </label>
          </div>
        )}
      </div>

      <div className="field">
        <span className="field-label">保存位置</span>
        <div className="dialog-location">
          <span className="dialog-path" title={dir}>
            {dir || '教学案库'}
          </span>
          <button
            type="button"
            className="link"
            disabled={busy}
            onClick={() => void window.api.chooseFolder(dir).then((d) => d !== null && setDir(d))}
          >
            更改…
          </button>
        </div>
      </div>

      {error !== null && <p className="field-error">{error}</p>}

      <div className="dialog-actions">
        <button type="button" disabled={busy} onClick={onCancel}>
          取消
        </button>
        <button type="button" className="primary" disabled={busy || title.trim() === '' || ordered.length < 2} onClick={() => void submit()}>
          {busy ? '正在合订…' : '生成合订册并打开'}
        </button>
      </div>
    </dialog>
  )
}
