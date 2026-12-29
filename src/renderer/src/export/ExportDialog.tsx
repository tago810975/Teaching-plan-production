/**
 * 导出文档对话框：选择导出格式（Word / PDF）、版本（教案 / 学案 / 汇总）与保存位置。
 */
import { usePanelExit } from '../theme/motion'
import { useEffect, useRef, useState } from 'react'
import type { Asset, ProjectBundle, Variant } from '@core/model/types'
import { collectAssetRefs } from '@core/project-file/codec'
import type { Result } from '@shared/ipc'
import { rasterizeForWord } from './rasterize'
import { measureTocPageNumbersForVariants } from './measure-toc-pages'
import { exportFileName, pointsFileName, type ExportFormat } from '@shared/export-name'
import { CollageText } from '../theme/CollageText'

interface Props {
  bundle: ProjectBundle
  projectPath: string | null
  /** 若由“导出 Word…”或“导出 PDF…”菜单指定格式，则预选该格式；未传则读取上次记忆的格式 */
  initialFormats?: ExportFormat[]
  onDone: (files: string[]) => void
  onCancel: () => void
}

const FORMATS: ReadonlyArray<readonly [ExportFormat, string, string]> = [
  ['docx', 'Word 文档（.docx）', '可继续在 Word / WPS 中编辑'],
  ['pdf', 'PDF 文档（.pdf）', '与预览排版完全一致的矢量 PDF，直接打印或分发']
]

const VERSIONS: ReadonlyArray<readonly [Variant, string, string]> = [
  ['teacher', '教案', '教师版：含答案、知识点、重点难点与详解'],
  ['student', '学案', '学生版：只有题目，题后留出作答空间']
]

const FORMATS_STORAGE_KEY = 'editor.exportFormats'

export function resolveInitialFormats(initial?: ExportFormat[]): ExportFormat[] {
  if (initial !== undefined && initial.length > 0) return initial
  try {
    const raw = localStorage.getItem(FORMATS_STORAGE_KEY)
    if (raw !== null) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) {
        const valid = parsed.filter((x): x is ExportFormat => x === 'docx' || x === 'pdf')
        if (valid.length > 0) return valid
      }
    }
  } catch {
    // 忽略存储读取失败
  }
  return ['docx']
}

function saveExportFormats(formats: ExportFormat[]): void {
  try {
    if (formats.length > 0) localStorage.setItem(FORMATS_STORAGE_KEY, JSON.stringify(formats))
  } catch {
    // 忽略存储写入失败
  }
}

export function previewExportNames(baseName: string, variants: Variant[], points: boolean, formats: ExportFormat[]): string[] {
  const name = baseName.trim() || '…'
  return formats.flatMap((fmt) => [
    ...variants.map((v) => exportFileName(name, v, fmt)),
    ...(points ? [pointsFileName(name, fmt)] : [])
  ])
}

export function exportDoneTitle(files: string[]): string {
  const hasPdf = files.some((f) => /\.pdf$/i.test(f))
  const hasDocx = files.some((f) => /\.docx$/i.test(f))
  if (hasPdf && !hasDocx) return `已导出 ${files.length} 个 PDF 文档`
  if (hasDocx && !hasPdf) return `已导出 ${files.length} 个 Word 文档`
  return `已导出 ${files.length} 个文档`
}

export function ExportDialog({ bundle, projectPath, initialFormats, onDone, onCancel }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  usePanelExit(dialogRef)
  const [formats, setFormats] = useState<ExportFormat[]>(() => resolveInitialFormats(initialFormats))
  const [variants, setVariants] = useState<Variant[]>(['teacher', 'student'])
  // 知识点重点难点汇总：默认是否勾选由设置决定（默认不勾）
  const [points, setPoints] = useState(false)
  const [dir, setDir] = useState<string>('')
  const [baseName, setBaseName] = useState(bundle.project.meta.title)
  const [busyLabel, setBusyLabel] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const busy = busyLabel !== null

  useEffect(() => {
    dialogRef.current?.showModal()
    void window.api.defaultExportDir(projectPath).then(setDir)
    void window.api.getExportPointsDefault().then(setPoints)
    window.api.warmPdfPrinter?.()
  }, [projectPath])

  const toggleFormat = (fmt: ExportFormat): void => {
    setFormats((cur) => {
      const next = cur.includes(fmt) ? cur.filter((x) => x !== fmt) : FORMATS.map(([x]) => x).filter((x) => x === fmt || cur.includes(x))
      saveExportFormats(next)
      return next
    })
  }

  const toggle = (v: Variant): void =>
    setVariants((cur) => (cur.includes(v) ? cur.filter((x) => x !== v) : VERSIONS.map(([x]) => x).filter((x) => x === v || cur.includes(x))))

  const hasVersion = variants.length > 0 || points
  const previewNames = formats.length === 0 || !hasVersion ? [] : previewExportNames(baseName, variants, points, formats)

  const submit = async (): Promise<void> => {
    if (formats.length === 0 || !hasVersion || dir === '' || baseName.trim() === '' || busy) return
    setError(null)
    const name = baseName.trim()
    const existing = await window.api.exportCheck(dir, name, variants, points, formats)
    if (existing.length > 0 && !window.confirm(`以下文件已存在，要覆盖吗？\n\n${existing.join('\n')}`)) return
    const wantWord = formats.includes('docx')
    const wantPdf = formats.includes('pdf')
    setBusyLabel(wantWord && wantPdf ? '正在同时导出 Word 与 PDF…' : wantPdf ? '正在导出 PDF…' : '正在导出 Word…')
    try {
      const runWord = async (): Promise<Result<string[]>> => {
        const [replacementAssets, tocPageNumbers] = await Promise.all([
          rasterizeForWord(bundle),
          measureTocPageNumbersForVariants(bundle, variants)
        ])
        const result = await window.api.exportWord({
          bundle,
          variants,
          points,
          dir,
          projectPath,
          baseName: name,
          replacementAssets,
          ...(Object.keys(tocPageNumbers).length > 0 ? { tocPageNumbers } : {})
        })
        return result.ok ? { ok: true, value: result.value.files } : result
      }
      const runPdf = async (): Promise<Result<string[]>> => {
        const referenced = collectAssetRefs(bundle.project)
        const trimmedAssets: Record<string, Asset> = {}
        for (const id of referenced) {
          const asset = bundle.assets[id]
          if (asset !== undefined) trimmedAssets[id] = asset
        }
        const pdfBundle: ProjectBundle = { project: bundle.project, assets: trimmedAssets }
        const result = await window.api.exportPdf({ bundle: pdfBundle, variants, points, dir, projectPath, baseName: name })
        return result.ok ? { ok: true, value: result.value.files } : result
      }

      const [wordRes, pdfRes] = await Promise.all([
        wantWord ? runWord() : Promise.resolve<Result<string[]> | null>(null),
        wantPdf ? runPdf() : Promise.resolve<Result<string[]> | null>(null)
      ])
      if (wordRes !== null && !wordRes.ok) {
        setError(wordRes.error)
        return
      }
      if (pdfRes !== null && !pdfRes.ok) {
        setError(pdfRes.error)
        return
      }
      const files = [...(wordRes?.value ?? []), ...(pdfRes?.value ?? [])]
      onDone(files)
    } catch (err) {
      setError(`导出失败：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setBusyLabel(null)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="dialog"
      aria-labelledby="export-title"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) onCancel()
      }}
    >
      <h2 id="export-title"><CollageText text="导出文档" /></h2>

      <div className="field">
        <span className="field-label">导出格式</span>
        {FORMATS.map(([fmt, name, hint]) => (
          <label key={fmt} className="checkbox export-version">
            <input type="checkbox" checked={formats.includes(fmt)} onChange={() => toggleFormat(fmt)} />
            <span>
              {name}
              <span className="field-hint export-version-hint">{hint}</span>
            </span>
          </label>
        ))}
      </div>

      <div className="field">
        <span className="field-label">导出版本</span>
        {VERSIONS.map(([v, name, hint]) => (
          <label key={v} className="checkbox export-version">
            <input type="checkbox" checked={variants.includes(v)} onChange={() => toggle(v)} />
            <span>
              {name}
              <span className="field-hint export-version-hint">{hint}</span>
            </span>
          </label>
        ))}
        <label className="checkbox export-version">
          <input type="checkbox" checked={points} onChange={(e) => setPoints(e.target.checked)} />
          <span>
            知识点重点难点汇总
            <span className="field-hint export-version-hint">按栏目列出每道题的知识点、重点、难点与审题（是否默认勾选可在首页“设置”中修改）</span>
          </span>
        </label>
      </div>

      <div className="field">
        <label className="field-label" htmlFor="export-name">
          文件名
        </label>
        <input id="export-name" type="text" value={baseName} onChange={(e) => setBaseName(e.target.value)} />
        <p className="field-hint">
          {formats.length === 0
            ? '请至少选择一种导出格式'
            : !hasVersion
              ? '请至少选择一个版本'
              : previewNames.join('、')}
        </p>
      </div>

      <div className="field">
        <span className="field-label">保存位置</span>
        <div className="dialog-location">
          <span className="dialog-path" title={dir}>
            {dir || '…'}
          </span>
          <button
            type="button"
            className="link"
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
        <button
          type="button"
          className="primary"
          disabled={busy || formats.length === 0 || !hasVersion || baseName.trim() === '' || dir === ''}
          onClick={() => void submit()}
        >
          {busyLabel ?? '导出'}
        </button>
      </div>
    </dialog>
  )
}

/** 导出完成后提示自动关闭的时间 */
const DONE_NOTICE_MS = 8000
/** 淡出动画时长，与 app.css 中 --dur 一致 */
const DONE_NOTICE_FADE_MS = 180

/**
 * 导出完成提示（右下角的浮动卡片）：点文件名直接用默认程序打开，或打开所在文件夹。
 * 8 秒后自动淡出关闭；鼠标停在提示上或焦点在提示内时暂停计时，离开后重新计时；
 * 打开文件出错时不自动关闭，留给用户看清原因。
 */
export function ExportDoneNotice({ files, onDismiss }: { files: string[]; onDismiss: () => void }) {
  const [openError, setOpenError] = useState<string | null>(null)
  const [hold, setHold] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const dismissRef = useRef(onDismiss)
  dismissRef.current = onDismiss
  const rootRef = useRef<HTMLDivElement>(null)

  // 又导出了一次：重新开始
  useEffect(() => {
    setLeaving(false)
    setOpenError(null)
  }, [files])

  useEffect(() => {
    if (hold || openError !== null || leaving) return
    const t = window.setTimeout(() => setLeaving(true), DONE_NOTICE_MS)
    return () => window.clearTimeout(t)
  }, [hold, openError, leaving, files])

  useEffect(() => {
    if (!leaving) return
    const t = window.setTimeout(() => dismissRef.current(), DONE_NOTICE_FADE_MS)
    return () => window.clearTimeout(t)
  }, [leaving])

  const running = !hold && openError === null && !leaving
  const open = (f: string): void => void window.api.openPath(f).then((e) => setOpenError(e === null ? null : `无法打开：${e}`))

  return (
    <div
      ref={rootRef}
      className={leaving ? 'export-toast is-leaving' : 'export-toast'}
      role="status"
      onMouseEnter={() => {
        setHold(true)
        setLeaving(false)
      }}
      onMouseLeave={() => setHold(rootRef.current?.contains(document.activeElement) ?? false)}
      onFocus={() => {
        setHold(true)
        setLeaving(false)
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null) && !e.currentTarget.matches(':hover')) setHold(false)
      }}
    >
      <div className="export-toast-head">
        <span className="export-toast-mark" aria-hidden="true" />
        <p className="export-toast-title">{exportDoneTitle(files)}</p>
        <button type="button" className="export-toast-close" aria-label="关闭" title="关闭" onClick={onDismiss}>
          ×
        </button>
      </div>
      <ul className="export-toast-files">
        {files.map((f) => {
          const isPdf = /\.pdf$/i.test(f)
          return (
            <li key={f}>
              <button type="button" className="export-toast-file" title={`打开：${f}`} onClick={() => open(f)}>
                <span className={`file-icon ${isPdf ? 'file-icon--pdf' : 'file-icon--docx'}`} aria-hidden="true" />
                <span className="export-toast-file-name">{f.split(/[\\/]/).pop()}</span>
                <span className="export-toast-open">打开</span>
              </button>
            </li>
          )
        })}
      </ul>
      {openError !== null && <p className="field-error">{openError}</p>}
      <div className="export-toast-actions">
        <button type="button" onClick={() => window.api.revealInFolder(files[0]!)}>
          打开所在文件夹
        </button>
      </div>
      {/* 自动关闭的倒计时：只在计时进行中显示，暂停后重新计时时从头开始 */}
      {running && <span className="export-toast-timer" aria-hidden="true" style={{ animationDuration: `${DONE_NOTICE_MS}ms` }} />}
    </div>
  )
}
