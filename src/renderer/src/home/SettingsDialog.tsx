/**
 * 软件设置（首页左侧栏“设置…”）：本机的偏好，保存在 settings.json，对所有教学案生效。
 * 配色、教学案库位置、导入时默认格式预设、导出 Word 时是否默认勾选“知识点重点难点汇总”。
 */
import { usePanelExit } from '../theme/motion'
import { useEffect, useRef, useState } from 'react'
import { allPresets } from '@core/presets'
import type { DocxCreateDirMode, McpClientId, WorkBuddyStatus } from '@shared/ipc'
import { ThemePicker } from './ThemePicker'
import { themeInfo } from '@shared/themes'
import { effectOn, setEffect, useEffectsVersion, useTheme } from '../theme/theme'
import { useDefaultPreset } from './PresetSelect'
import { setMathUpright, useMathUpright } from '../state/mathUpright'
import { setDefaultPreviewZoom, useDefaultPreviewZoom } from '../state/previewZoom'
import { resetShortcuts, updateShortcut, useShortcuts } from '../state/shortcuts'
import {
  PREVIEW_ZOOM_MAX,
  PREVIEW_ZOOM_MIN,
  PREVIEW_ZOOM_STEP,
  SHORTCUT_ITEMS,
  eventToShortcutCombo,
  findShortcutConflict,
  formatShortcutLabel,
  isDefaultShortcuts,
  type ShortcutActionId
} from '@shared/shortcuts'
import { CollageText } from '../theme/CollageText'

const PREVIEW_ZOOM_OPTIONS: readonly number[] = (() => {
  const minPct = Math.round(PREVIEW_ZOOM_MIN * 100)
  const maxPct = Math.round(PREVIEW_ZOOM_MAX * 100)
  const stepPct = Math.round(PREVIEW_ZOOM_STEP * 100)
  const list: number[] = []
  for (let p = minPct; p <= maxPct; p += stepPct) list.push(p)
  return list
})()

interface Props {
  libraryDir: string | null
  /** 教学案库位置改了：首页重新读取 */
  onLibraryChanged: () => Promise<void>
  onKbChanged?: () => void
  onClose: () => void
}

export function SettingsDialog({ libraryDir, onLibraryChanged, onKbChanged, onClose }: Props) {
  const mathUpright = useMathUpright()
  const defaultPreviewZoom = useDefaultPreviewZoom()
  const shortcuts = useShortcuts()
  const dialogRef = useRef<HTMLDialogElement>(null)
  usePanelExit(dialogRef)
  const [points, setPoints] = useState<boolean | null>(null)
  const [docxCreateDirMode, setDocxCreateDirMode] = useState<DocxCreateDirMode | null>(null)
  const [presetId, setPresetId] = useDefaultPreset()
  const [libraryError, setLibraryError] = useState<string | null>(null)
  const [choosing, setChoosing] = useState(false)
  const [kbDir, setKbDir] = useState<string | null>(null)
  const [kbError, setKbError] = useState<string | null>(null)
  const [kbChoosing, setKbChoosing] = useState(false)
  const [recordingId, setRecordingId] = useState<ShortcutActionId | null>(null)
  const [shortcutNotice, setShortcutNotice] = useState<string | null>(null)

  useEffect(() => {
    dialogRef.current?.showModal()
    void window.api.getExportPointsDefault().then(setPoints)
    void window.api.getDocxCreateDirMode().then(setDocxCreateDirMode)
    void window.api.kbGetStatus().then((st) => {
      setKbDir(st.dir)
      setKbError(st.error ?? null)
    })
  }, [])

  useEffect(() => {
    if (recordingId === null) return
    const onKeyDown = (e: KeyboardEvent): void => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') {
        setRecordingId(null)
        setShortcutNotice(null)
        return
      }
      if (e.key === 'Control' || e.key === 'Shift' || e.key === 'Alt' || e.key === 'Meta') return
      const combo = eventToShortcutCombo(e)
      if (combo === null) {
        setShortcutNotice('请配合 Ctrl 或 Alt 组合按键，或使用 F1–F12 功能键')
        return
      }
      const conflict = findShortcutConflict(shortcuts, recordingId, combo)
      if (conflict !== null) {
        const label = SHORTCUT_ITEMS.find((item) => item.id === conflict)?.label ?? conflict
        setShortcutNotice(`快捷键 ${formatShortcutLabel(combo)} 已被「${label}」占用`)
        return
      }
      updateShortcut(recordingId, combo)
      setRecordingId(null)
      setShortcutNotice(null)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [recordingId, shortcuts])

  const changeLibrary = async (): Promise<void> => {
    setChoosing(true)
    setLibraryError(null)
    try {
      const result = await window.api.chooseLibraryDir()
      if (!result.ok) setLibraryError(result.error)
      else if (result.value !== null) await onLibraryChanged()
    } finally {
      setChoosing(false)
    }
  }

  const changeKbDir = async (): Promise<void> => {
    setKbChoosing(true)
    setKbError(null)
    try {
      const result = await window.api.kbChooseDir()
      if (!result.ok) setKbError(result.error)
      else if (result.value !== null) {
        setKbDir(result.value.dir)
        setKbError(result.value.error ?? null)
        onKbChanged?.()
      }
    } finally {
      setKbChoosing(false)
    }
  }

  const clearKbDir = async (): Promise<void> => {
    setKbChoosing(true)
    setKbError(null)
    try {
      const status = await window.api.kbClearDir()
      setKbDir(status.dir)
      onKbChanged?.()
    } finally {
      setKbChoosing(false)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="dialog settings-dialog"
      aria-labelledby="settings-title"
      onCancel={(e) => {
        e.preventDefault()
        if (recordingId !== null) {
          setRecordingId(null)
          setShortcutNotice(null)
          return
        }
        onClose()
      }}
    >
      <h2 id="settings-title"><CollageText text="设置" /></h2>

      <div className="settings-grid">
        <fieldset className="group settings-card--tall">
          <legend>配色</legend>
          <ThemePicker label="配色" />
          <ThemeEffects />
        </fieldset>

        <WorkBuddySetting className="settings-card--tall" />

        <fieldset className="group">
          <legend>教学案库</legend>
          <div className="dialog-location">
            <span className="dialog-path" title={libraryDir ?? undefined}>
              {libraryDir ?? '正在读取…'}
            </span>
            {libraryDir !== null && (
              <button type="button" onClick={() => window.api.revealInFolder(libraryDir)}>
                打开文件夹
              </button>
            )}
            <button type="button" disabled={choosing} onClick={() => void changeLibrary()}>
              更改…
            </button>
          </div>
          {libraryError !== null && <p className="field-error">{libraryError}</p>}
        </fieldset>

        <fieldset className="group">
          <legend>外置题库（DLC）</legend>
          <div className="dialog-location">
            <span className="dialog-path" title={kbDir ?? undefined}>
              {kbDir ?? '未挂载（点击右侧选择题库文件夹）'}
            </span>
            {kbDir !== null && (
              <button type="button" disabled={kbChoosing} onClick={() => void clearKbDir()}>
                移除
              </button>
            )}
            <button type="button" disabled={kbChoosing} onClick={() => void changeKbDir()}>
              {kbDir === null ? '选择…' : '更改…'}
            </button>
          </div>
          {kbError !== null && <p className="field-error">{kbError}</p>}
        </fieldset>

        <fieldset className="group">
          <legend>预览</legend>
          <label className="settings-row" htmlFor="default-preview-zoom">
            <span>默认缩放倍数</span>
            <select
              id="default-preview-zoom"
              value={String(Math.round(defaultPreviewZoom * 100))}
              onChange={(e) => setDefaultPreviewZoom(Number(e.target.value) / 100)}
            >
              {PREVIEW_ZOOM_OPTIONS.map((pct) => (
                <option key={pct} value={String(pct)}>
                  {pct === 100 ? '100%（自适应窗口）' : `${pct}%`}
                </option>
              ))}
            </select>
          </label>
          <p className="field-hint">
            打开教学案或点击预览区“还原”时默认使用该倍数，仍可在编辑页随时放缩调整。
          </p>
        </fieldset>

        <fieldset className="group">
          <legend>导入</legend>
          <label className="settings-row" htmlFor="default-preset">
            <span>默认格式预设</span>
            <select
              id="default-preset"
              value={presetId}
              onChange={(e) => {
                setPresetId(e.target.value)
                void window.api.setDefaultPreset(e.target.value)
              }}
            >
              {allPresets().map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="settings-row" htmlFor="docx-create-dir-mode">
            <span>Word 新建默认位置</span>
            <select
              id="docx-create-dir-mode"
              disabled={docxCreateDirMode === null}
              value={docxCreateDirMode ?? 'library'}
              onChange={(e) => {
                const mode: DocxCreateDirMode = e.target.value === 'same-dir' ? 'same-dir' : 'library'
                setDocxCreateDirMode(mode)
                void window.api.setDocxCreateDirMode(mode)
              }}
            >
              <option value="library">教学案库</option>
              <option value="same-dir">Word 文档同目录</option>
            </select>
          </label>
          <p className="field-hint">从 Word 文档新建教学案时的默认生成位置，每次导入时仍可单独更改。</p>
        </fieldset>

        <fieldset className="group">
          <legend>公式</legend>
          <label className="checkbox">
            <input type="checkbox" checked={mathUpright} onChange={(e) => setMathUpright(e.target.checked)} />
            公式中的字母默认用正体（不倾斜）
          </label>
          <p className="field-hint">
            这是默认设置：每份教学案可以在“版式设置 → 公式字母”中单独切换正体或斜体，以教学案中的设置为准。关闭时默认为 Word 的数学斜体。
          </p>
        </fieldset>

        <fieldset className="group">
          <legend>导出 Word</legend>
          <label className="checkbox">
            <input
              type="checkbox"
              disabled={points === null}
              checked={points === true}
              onChange={(e) => {
                setPoints(e.target.checked)
                void window.api.setExportPointsDefault(e.target.checked)
              }}
            />
            默认同时导出“知识点重点难点汇总”
          </label>
          <p className="field-hint">
            汇总按栏目列出每道题的知识点、重点、难点与审题，文件名为“(T)名称(知识点重点难点).docx”。
            这里只决定导出对话框中是否默认勾选，每次导出时仍可以改。
          </p>
        </fieldset>

        <fieldset className="group settings-shortcuts-group">
          <legend>快捷键</legend>
          <div className="settings-shortcuts-head">
            <span className="field-hint">点击右侧按键框后直接按下新的组合键（按 Esc 取消录入）。</span>
            <button
              type="button"
              disabled={isDefaultShortcuts(shortcuts)}
              onClick={() => {
                resetShortcuts()
                setRecordingId(null)
                setShortcutNotice(null)
              }}
            >
              恢复默认
            </button>
          </div>
          {shortcutNotice !== null && <p className="settings-shortcut-notice">{shortcutNotice}</p>}
          <div className="settings-shortcuts-list">
            {SHORTCUT_ITEMS.map((item) => {
              const isRecording = recordingId === item.id
              return (
                <div key={item.id} className="settings-shortcut-row">
                  <span className="settings-shortcut-label">{item.label}</span>
                  <button
                    type="button"
                    className={isRecording ? 'shortcut-key-btn is-recording' : 'shortcut-key-btn'}
                    aria-pressed={isRecording}
                    onClick={() => {
                      setShortcutNotice(null)
                      setRecordingId(isRecording ? null : item.id)
                    }}
                  >
                    {isRecording ? '请按下快捷键…' : formatShortcutLabel(shortcuts[item.id])}
                  </button>
                </div>
              )
            })}
          </div>
        </fieldset>
      </div>

      <div className="dialog-actions">
        {/* 打开时焦点放在“完成”上，而不是第一个色块，免得一打开就显示色块的焦点框 */}
        <button type="button" className="primary" autoFocus onClick={onClose}>
          完成
        </button>
      </div>
    </dialog>
  )
}

/** AI 自动识别（MCP 连接）：支持 WorkBuddy、Antigravity（反重力）、Claude 桌面版、DeepSeek Harness 与 ChatGPT（Codex），连接后在“从图片导入”中可直接交给 AI 识别并自动回传 */
function WorkBuddySetting({ className }: { className?: string }) {
  const [status, setStatus] = useState<WorkBuddyStatus | null>(null)
  const [note, setNote] = useState<string | null>(null)
  useEffect(() => {
    void window.api.workbuddyStatus().then(setStatus)
  }, [])
  const connect = (id: McpClientId, name: string): void => {
    void window.api.workbuddyConnect(id).then((r) => {
      if (r.ok) {
        setStatus(r.value)
        setNote(
          id === 'antigravity'
            ? '已连接 Antigravity（反重力）。请在 Antigravity 中通过右上角“… → MCP Servers”刷新或新开会话确认 teaching-plan 已启用，之后即可直接说“导入题目”或“导入知识点”。'
            : id === 'claude'
              ? '已连接 Claude 桌面版。请完全退出 Claude（任务栏右下角托盘图标 → 退出）后重新打开，在新对话输入框的“+ → 连接器”中可看到 teaching-plan；之后说“导入题目”“导入知识点”或“重绘插图”，第一次调用时选“始终允许”。'
              : id === 'dsh'
                ? '已连接 DeepSeek Harness。它会自动重新加载配置（没生效就重启一次）；请新开一个会话，选用能看图的模型，之后说“导入题目”“导入知识点”或“重绘插图”，询问是否允许调用工具时选允许。'
                : id === 'codex'
                  ? '已连接 ChatGPT（Codex）。请重启 Codex 桌面版（或在“设置 → MCP 服务器”中刷新）确认 teaching-plan 已启用，之后新开会话即可直接说“导入题目”“导入知识点”或“重绘插图”。'
                  : `已连接 ${name}。如果 ${name} 正开着，请在它的“连接器 → MCP”中确认 teaching-plan 已启用（或重启 ${name}）。`
        )
      } else setNote(r.error)
    })
  }
  const disconnect = (id: McpClientId, name: string): void => {
    void window.api.workbuddyDisconnect(id).then((s) => {
      setStatus(s)
      setNote(`已断开 ${name}。`)
    })
  }
  return (
    <fieldset className={className !== undefined ? `group ${className}` : 'group'}>
      <legend>AI 自动识别（MCP 连接）</legend>
      <p className="field-hint">
        连接后，在“导入题目 → 图片”中点“交给 AI 识别”，再到已连接的客户端里说“导入题目”，识别结果会自动回到软件。
        连接会在对应客户端的 MCP 配置中加入“teaching-plan”一项（其他配置不受影响）。
      </p>
      {status === null ? (
        <div className="settings-row">
          <span>正在检查…</span>
        </div>
      ) : (
        status.clients.map((c) => (
          <div key={c.id} className="settings-row">
            <span title={!c.found ? '未检测到本地配置目录，请先安装并打开一次该客户端' : undefined}>
              <strong>{c.name}</strong>：
              {c.connected ? '已连接' : c.found ? '未连接' : '未检测到'}
            </span>
            {!c.connected ? (
              <button type="button" disabled={!c.found} onClick={() => connect(c.id, c.name)}>
                连接
              </button>
            ) : (
              <button type="button" onClick={() => disconnect(c.id, c.name)}>
                断开
              </button>
            )}
          </div>
        ))
      )}
      {note !== null && <p className="field-hint">{note}</p>}
    </fieldset>
  )
}

/** 当前主题若是风格主题：逐项开关它的动效；关掉的改用常规主题的效果 */
function ThemeEffects() {
  const theme = useTheme()
  useEffectsVersion()
  const info = themeInfo(theme)
  if (info.effects === undefined) return null
  return (
    <div className="theme-effects">
      <p className="theme-effects-title">“{info.name}”的动效</p>
      <div className="theme-effects-list">
        {info.effects.map((fx) => (
          <label key={fx.id} className="checkbox">
            <input type="checkbox" checked={effectOn(theme, fx.id)} onChange={(e) => setEffect(theme, fx.id, e.target.checked)} />
            {fx.name}
          </label>
        ))}
      </div>
      <p className="field-hint">关掉的一项改用常规主题的效果。系统开启“减弱动态效果”时，所有动效都会关闭。</p>
    </div>
  )
}
