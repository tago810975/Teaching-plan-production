/**
 * 提取独立作业册 / 知识梳理（知识点）对话框：
 * 读取当前教学案（或首页多选的多份教学案）中的小标题（栏目标题、作业单、独立知识点），
 * 默认按小标题关键词规则自动匹配，并支持手动勾选小标题规则与逐节微调后生成新教学案打开。
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  buildExtractedBundle,
  DEFAULT_HOMEWORK_KEYWORDS,
  DEFAULT_KNOWLEDGE_KEYWORDS,
  matchSectionNamesByKeywords,
  matchUnitIdsByRule,
  parseSectionKeywords,
  scanExtractableSections,
  type ExtractMode,
  type ExtractSource
} from '@core/model/extract-sections'
import type { TocLeader } from '@core/model/types'
import type { OpenedProject } from '@shared/ipc'
import { CollageText } from './theme/CollageText'

interface Props {
  mode: ExtractMode
  sources: readonly ExtractSource[]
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

export function ExtractSectionsDialog({ mode, sources, defaultDir, defaultTitle, onDone, onCancel }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const scan = useMemo(() => scanExtractableSections(sources), [sources])
  const defaultKeywords = mode === 'homework' ? DEFAULT_HOMEWORK_KEYWORDS : DEFAULT_KNOWLEDGE_KEYWORDS

  const [title, setTitle] = useState(defaultTitle)
  const [dir, setDir] = useState(defaultDir)
  const [keywordsInput, setKeywordsInput] = useState(() => defaultKeywords.join('、'))

  const initialMatchedNames = useMemo(
    () =>
      matchSectionNamesByKeywords(
        scan.sectionNames,
        defaultKeywords,
        mode === 'homework',
        mode === 'knowledge'
      ),
    [scan.sectionNames, defaultKeywords, mode]
  )

  const [selectedSectionNames, setSelectedSectionNames] = useState<Set<string>>(() => initialMatchedNames)
  const [selectedUnitIds, setSelectedUnitIds] = useState<Set<string>>(() =>
    matchUnitIdsByRule(scan.units, initialMatchedNames)
  )

  const [keepParentTitle, setKeepParentTitle] = useState(true)
  const [keepSectionHeading, setKeepSectionHeading] = useState(true)
  const [pageBreakPerChapter, setPageBreakPerChapter] = useState(mode === 'homework')
  const [restartNumberingPerChapter, setRestartNumberingPerChapter] = useState(true)
  const [includeToc, setIncludeToc] = useState(true)
  const [tocTitle, setTocTitle] = useState('目录')
  const [tocEntrySizeHalfPt, setTocEntrySizeHalfPt] = useState(28)
  const [tocLeader, setTocLeader] = useState<TocLeader>('dot')
  const [tocSeparateSection, setTocSeparateSection] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    dialogRef.current?.showModal()
  }, [])

  const applyKeywordRule = (): void => {
    const kws = parseSectionKeywords(keywordsInput)
    const names = matchSectionNamesByKeywords(
      scan.sectionNames,
      kws,
      kws.some((k) => k.includes('作业')),
      kws.some((k) => k.includes('知识'))
    )
    setSelectedSectionNames(names)
    setSelectedUnitIds(matchUnitIdsByRule(scan.units, names))
  }

  const toggleSectionName = (key: string): void => {
    setSelectedSectionNames((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      setSelectedUnitIds(matchUnitIdsByRule(scan.units, next))
      return next
    })
  }

  const toggleUnit = (unitId: string): void => {
    setSelectedUnitIds((prev) => {
      const next = new Set(prev)
      if (next.has(unitId)) next.delete(unitId)
      else next.add(unitId)
      return next
    })
  }

  const selectedUnits = scan.units.filter((u) => selectedUnitIds.has(u.unitId))
  const totalQuestions = selectedUnits.reduce((sum, u) => sum + u.questionCount, 0)
  const totalKnowledge = selectedUnits.reduce((sum, u) => sum + u.knowledgeCount, 0)

  const submit = async (): Promise<void> => {
    if (busy || selectedUnits.length === 0 || title.trim() === '') return
    setBusy(true)
    setError(null)
    try {
      const bundle = buildExtractedBundle(sources, selectedUnitIds, {
        title: title.trim(),
        mode,
        includeToc,
        tocTitle: tocTitle.trim() || '目录',
        tocEntrySizeHalfPt,
        tocLeader,
        tocSeparateSection,
        keepParentTitle,
        keepSectionHeading,
        pageBreakPerChapter,
        restartNumberingPerChapter
      })
      const res = await window.api.saveExtractedProject({
        bundle,
        dir: dir.trim() === '' ? null : dir
      })
      if (!res.ok) {
        setError(res.error)
        return
      }
      onDone(res.value)
    } catch (err) {
      setError(`提取失败：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setBusy(false)
    }
  }

  const headingTitle = mode === 'homework' ? '提取独立作业册' : '提取知识梳理 / 知识点'

  return (
    <dialog
      ref={dialogRef}
      className="dialog extract-dialog"
      aria-labelledby="extract-dialog-title"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) onCancel()
      }}
    >
      <h2 id="extract-dialog-title"><CollageText text={headingTitle} /></h2>

      <div className="field">
        <label className="field-label" htmlFor="extract-doc-name">
          生成文档名称
        </label>
        <input
          id="extract-doc-name"
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          disabled={busy}
        />
      </div>

      <div className="field">
        <label className="field-label" htmlFor="extract-keywords">
          小标题匹配规则（关键词用顿号或逗号分隔）
        </label>
        <div className="extract-rule-row">
          <input
            id="extract-keywords"
            type="text"
            value={keywordsInput}
            onChange={(e) => setKeywordsInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                applyKeywordRule()
              }
            }}
            disabled={busy}
          />
          <button type="button" onClick={applyKeywordRule} disabled={busy}>
            按规则匹配
          </button>
        </div>
        {scan.sectionNames.length > 0 && (
          <div className="extract-tag-list" role="group" aria-label="按小标题类别勾选">
            {scan.sectionNames.map((sn) => (
              <label key={sn.key} className={`extract-tag${selectedSectionNames.has(sn.key) ? ' is-active' : ''}`}>
                <input
                  type="checkbox"
                  checked={selectedSectionNames.has(sn.key)}
                  onChange={() => toggleSectionName(sn.key)}
                  disabled={busy}
                />
                <span>{sn.label}</span>
                <span className="extract-tag-count">({sn.count})</span>
              </label>
            ))}
          </div>
        )}
      </div>

      <div className="field">
        <div className="compile-book-list-head">
          <span className="field-label">
            命中小节（已选 {selectedUnits.length}/{scan.units.length} · 含 {totalQuestions} 题、{totalKnowledge} 个知识点）
          </span>
          {scan.units.length > 0 && (
            <span className="extract-bulk-links">
              <button
                type="button"
                className="link"
                onClick={() => setSelectedUnitIds(new Set(scan.units.map((u) => u.unitId)))}
                disabled={busy}
              >
                全选
              </button>
              <button type="button" className="link" onClick={() => setSelectedUnitIds(new Set())} disabled={busy}>
                清空
              </button>
            </span>
          )}
        </div>
        {scan.units.length === 0 ? (
          <p className="field-hint">当前文档中没有找到可提取的栏目标题、作业单或知识点。</p>
        ) : (
          <ul className="extract-preview-list">
            {scan.units.map((u) => {
              const checked = selectedUnitIds.has(u.unitId)
              const statParts: string[] = []
              if (u.questionCount > 0) statParts.push(`${u.questionCount} 题`)
              if (u.knowledgeCount > 0) statParts.push(`${u.knowledgeCount} 知识点`)
              const statText = statParts.length > 0 ? statParts.join(' · ') : `${u.blocks.length} 块`
              return (
                <li key={u.unitId} className="extract-preview-item">
                  <label className="checkbox">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleUnit(u.unitId)}
                      disabled={busy}
                    />
                    <span className="extract-preview-parent">{u.parentTitle}</span>
                    <span className="extract-preview-sep">›</span>
                    <span className="extract-preview-sec">{u.headingText}</span>
                  </label>
                  <span className="extract-preview-stat">{statText}</span>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      <div className="field compile-book-options">
        <span className="field-label">排版与目录</span>
        <label className="checkbox">
          <input type="checkbox" checked={keepParentTitle} onChange={(e) => setKeepParentTitle(e.target.checked)} disabled={busy} />
          <span>保留所属大标题（便于在目录中按讲次索引）</span>
        </label>
        <label className="checkbox">
          <input type="checkbox" checked={keepSectionHeading} onChange={(e) => setKeepSectionHeading(e.target.checked)} disabled={busy} />
          <span>保留原小标题（如“课后练习”“知识梳理”）</span>
        </label>
        <label className="checkbox">
          <input type="checkbox" checked={pageBreakPerChapter} onChange={(e) => setPageBreakPerChapter(e.target.checked)} disabled={busy} />
          <span>每讲 / 每份从新的一页开始</span>
        </label>
        <label className="checkbox">
          <input type="checkbox" checked={restartNumberingPerChapter} onChange={(e) => setRestartNumberingPerChapter(e.target.checked)} disabled={busy} />
          <span>每讲题号从 1 重新编号</span>
        </label>
        <label className="checkbox">
          <input type="checkbox" checked={includeToc} onChange={(e) => setIncludeToc(e.target.checked)} disabled={busy} />
          <span>开头自动生成目录</span>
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
              <span>目录独立成节（目录页无页眉页脚，正文从第 1 页编页）</span>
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
        <button type="button" className="primary" disabled={busy || selectedUnits.length === 0 || title.trim() === ''} onClick={() => void submit()}>
          {busy ? '正在提取…' : '生成并打开'}
        </button>
      </div>
    </dialog>
  )
}
