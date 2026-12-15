/**
 * 组卷网搜题与 Word 解析回填窗口：
 * 1. 勾选当前教学案题目（默认选缺解析，可按批选取），交给 Antigravity / WorkBuddy 通过 MCP 操作浏览器去组卷网检索并加入试题篮；
 *    支持收起到后台，等待期间可继续编辑其他内容。
 * 2. 下载组卷网试题篮 Word（.docx）后，点击“从组卷网 Word 回填解析…”，
 *    自动匹配原题（含选择题选项乱序、相似选项替代、综合题小题），预览确认后一键回填（一步撤销）。
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { collectDocumentQuestions, richToPromptText } from '@core/import/ai-analysis'
import {
  buildSearchKeywords,
  formatSearchClipboardPrompt,
  matchZujuanBackfill,
  type BackfillMatch,
  type BackfillMatchKind
} from '@core/import/zujuan-search'
import type { Asset, ProjectBundle } from '@core/model/types'
import type { McpClientId, McpClientStatus, SearchMatchStatus, SearchQuestionPayload } from '@shared/ipc'
import type { QuestionPatch } from '../state/store'
import type { ZujuanSearchSession } from '../state/zujuanSearchSession'

interface Props {
  bundle: ProjectBundle
  questionNumbers: ReadonlyMap<string, string>
  presetId: string
  session: ZujuanSearchSession
  targetMissing?: boolean
  onStartTask: (taskId: string, total: number) => void
  onCancelTask: () => void
  onMinimize: () => void
  onApplyPatch: (patches: QuestionPatch[], assets: Record<string, Asset>) => void
  onClose: () => void
}

const STATUS_LABEL: Record<SearchMatchStatus, { text: string; cls: string }> = {
  exact: { text: '原题已加', cls: 'is-exact' },
  similar: { text: '相似替代', cls: 'is-similar' },
  composite: { text: '综合题小题', cls: 'is-composite' },
  'not-found': { text: '未找到', cls: 'is-missing' }
}

const BACKFILL_KIND_LABEL: Record<BackfillMatchKind, { text: string; cls: string }> = {
  exact: { text: '原题匹配', cls: 'is-exact' },
  similar: { text: '相似替代', cls: 'is-similar' },
  composite: { text: '综合题小题', cls: 'is-composite' }
}

export function ZujuanSearchDialog({
  bundle,
  questionNumbers,
  presetId,
  session,
  targetMissing = false,
  onStartTask,
  onCancelTask,
  onMinimize,
  onApplyPatch,
  onClose
}: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const docTitle = bundle.project.meta.title || '未命名教学案'
  const questions = useMemo(
    () => collectDocumentQuestions(bundle.project.blocks, questionNumbers),
    [bundle.project.blocks, questionNumbers]
  )

  const [picked, setPicked] = useState<Set<string>>(
    () => new Set(questions.filter((q) => !q.hasAnalysis).map((q) => q.blockId))
  )
  const [note, setNote] = useState<string | null>(null)
  const [connectClients, setConnectClients] = useState<McpClientStatus[]>([])
  const [copiedPrompt, setCopiedPrompt] = useState(false)
  const [copiedPhrase, setCopiedPhrase] = useState(false)

  // Step 2：组卷网 Word 解析回填
  const [importingWord, setImportingWord] = useState(false)
  const [matches, setMatches] = useState<BackfillMatch[]>([])
  const [backfillWordName, setBackfillWordName] = useState<string | null>(null)
  const [applyPicked, setApplyPicked] = useState<Set<string>>(new Set())

  const activeTaskIdRef = useRef<string | null>(null)
  activeTaskIdRef.current = session.stage === 'searching' ? session.taskId : null

  useEffect(() => {
    const el = dialogRef.current
    if (el === null) return
    if (session.minimized) {
      if (el.open) el.close()
    } else if (!el.open) {
      el.showModal()
    }
  }, [session.minimized])

  useEffect(
    () => () => {
      if (activeTaskIdRef.current !== null) {
        void window.api.workbuddySearchCancel(activeTaskIdRef.current)
      }
    },
    []
  )

  const missingAnalysisCount = questions.filter((q) => !q.hasAnalysis).length
  const selectedQuestions = questions.filter((q) => picked.has(q.blockId))

  const buildPayloads = (): SearchQuestionPayload[] =>
    selectedQuestions.map((q) => {
      const stemText = richToPromptText(q.question.stem)
      const options = q.question.options.map((o) => `${o.label}. ${richToPromptText(o.content)}`)
      const answer = richToPromptText(q.question.answer)
      return {
        id: q.blockId,
        label: q.label,
        keywords: buildSearchKeywords(stemText, q.origin),
        stem: stemText || q.stemPreview,
        ...(options.length > 0 ? { options } : {}),
        ...(answer !== '' ? { answer } : {}),
        ...(q.origin !== undefined ? { origin: q.origin } : {}),
        isChoice: q.question.options.length > 0,
        ...(q.parentCompositeId !== undefined ? { isCompositeItem: true } : {})
      }
    })

  const startSearch = async (): Promise<void> => {
    if (selectedQuestions.length === 0) return
    setNote(null)
    setConnectClients([])
    const status = await window.api.workbuddyStatus()
    if (!status.connected) {
      setConnectClients(status.clients.filter((c) => c.found && !c.connected))
      setNote(
        status.found
          ? '还没有连接 AI 客户端。点击下方连接按钮写入一次 MCP 配置后，即可直接操作浏览器去组卷网搜题。'
          : '没有找到已安装的 AI 客户端，可使用右侧“复制搜题清单”手动交给任意 AI 助手。'
      )
      return
    }
    const payloads = buildPayloads()
    if (session.taskId !== null) await window.api.workbuddySearchCancel(session.taskId)
    const taskId = await window.api.workbuddySearchStart({ docTitle, questions: payloads })
    onStartTask(taskId, payloads.length)
  }

  const connectClient = async (clientId: McpClientId, name: string): Promise<void> => {
    const r = await window.api.workbuddyConnect(clientId)
    if (!r.ok) {
      setNote(r.error)
      return
    }
    setConnectClients([])
    setNote(
      clientId === 'antigravity'
        ? `已连接 ${name}。请在 Antigravity 的“… → MCP Servers”刷新确认 teaching-plan 已启用，然后再点“交给 AI 组卷网搜题”。`
        : clientId === 'codex'
          ? `已连接 ${name}。请重启 Codex 桌面版（或在“设置 → MCP 服务器”中刷新）确认 teaching-plan 已启用，然后再点“交给 AI 组卷网搜题”。`
          : `已连接 ${name}。请确认 teaching-plan MCP 已启用，然后再点“交给 AI 组卷网搜题”。`
    )
  }

  const copyChecklist = async (): Promise<void> => {
    if (selectedQuestions.length === 0) return
    const text = formatSearchClipboardPrompt(buildPayloads())
    await navigator.clipboard.writeText(text)
    setCopiedPrompt(true)
    setTimeout(() => setCopiedPrompt(false), 2000)
  }

  const pickBackfillWord = async (): Promise<void> => {
    setNote(null)
    setImportingWord(true)
    try {
      const res = await window.api.importDocx(presetId, false)
      if (!res.ok) {
        setNote(res.error)
        return
      }
      if (res.value === null) return
      const found = matchZujuanBackfill(
        bundle.project.blocks,
        questionNumbers,
        res.value.blocks,
        res.value.assets
      )
      setBackfillWordName(res.value.report.fileNames.join('、') || '组卷网 Word')
      setMatches(found)
      // 默认勾选原本缺少解析的匹配项；原本已有解析的保留由老师手动确认覆盖
      setApplyPicked(new Set(found.filter((m) => !m.targetHadAnalysis).map((m) => m.targetBlockId)))
      if (found.length === 0) {
        setNote('已读取所选 Word，但未匹配到当前教学案中的题目（请确认下载的是同一批题目，且 Word 中包含题目与解析）。')
      } else {
        setNote(`从 Word 中共匹配到 ${found.length} 道题的解析/来源，请在下方核对后点击“应用回填”。`)
      }
    } finally {
      setImportingWord(false)
    }
  }

  const applyBackfill = (): void => {
    const chosen = matches.filter((m) => applyPicked.has(m.targetBlockId))
    if (chosen.length === 0 || targetMissing) return
    const mergedAssets: Record<string, Asset> = {}
    const patches: QuestionPatch[] = chosen.map((m) => {
      Object.assign(mergedAssets, m.assets)
      return {
        blockId: m.targetBlockId,
        analysis: m.analysis,
        ...(m.analysisFigures !== undefined ? { analysisFigures: m.analysisFigures } : {}),
        ...(m.answer !== undefined ? { answer: m.answer } : {}),
        ...(m.answerFigures !== undefined ? { answerFigures: m.answerFigures } : {}),
        ...(m.origin !== undefined ? { origin: m.origin } : {}),
        ...(m.knowledgePoints !== undefined ? { knowledgePoints: m.knowledgePoints } : {})
      }
    })
    onApplyPatch(patches, mergedAssets)
    setMatches((prev) => prev.filter((m) => !applyPicked.has(m.targetBlockId)))
    setApplyPicked(new Set())
    setNote(`已为 ${patches.length} 道题回填解析与来源（可用 Ctrl+Z 一步撤销）。`)
  }

  const togglePick = (id: string, on: boolean): void => {
    setPicked((s) => {
      const next = new Set(s)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  }

  const toggleApply = (id: string, on: boolean): void => {
    setApplyPicked((s) => {
      const next = new Set(s)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  }

  const handleCancelDialog = (): void => {
    if (session.stage === 'searching' || session.reported > 0 || matches.length > 0) {
      onMinimize()
    } else {
      onClose()
    }
  }

  const chosenApplyCount = matches.filter((m) => applyPicked.has(m.targetBlockId)).length

  return (
    <dialog
      ref={dialogRef}
      className="dialog zujuan-dialog"
      aria-labelledby="zujuan-search-title"
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return
        e.preventDefault()
        handleCancelDialog()
      }}
    >
      <div className="image-import-head">
        <div className="image-import-head-title">
          <h2 id="zujuan-search-title">组卷网搜题与解析回填</h2>
          <span className="field-hint">
            {targetMissing ? '原教学案已关闭' : `目标教学案：《${docTitle}》`}
          </span>
        </div>
        <button
          type="button"
          onClick={onMinimize}
          title="收起到后台，等待 AI 操作浏览器搜题期间可继续编辑教学案"
        >
          收起到后台
        </button>
      </div>

      {session.reopenHint !== null && (
        <p className="image-import-wb" role="status">
          {session.reopenHint}
        </p>
      )}
      {targetMissing && (
        <p className="image-import-wb" role="status">
          原教学案已关闭，无法回填内容；请重新打开原教学案，或关闭本窗口。
        </p>
      )}

      <div className="qa-section">
        <div className="qa-toolbar">
          <strong>第一步：选题目交给 AI 去组卷网加入试题篮</strong>
          <span className="field-hint">
            共 {questions.length} 题，已选 {selectedQuestions.length} 题（缺解析 {missingAnalysisCount} 题）
          </span>
          <div className="qa-toolbar-actions">
            <button
              type="button"
              className="link"
              onClick={() => setPicked(new Set(questions.filter((q) => !q.hasAnalysis).map((q) => q.blockId)))}
            >
              选缺解析 ({missingAnalysisCount})
            </button>
            <button
              type="button"
              className="link"
              onClick={() =>
                setPicked(
                  new Set(
                    (questions.some((q) => !q.hasAnalysis) ? questions.filter((q) => !q.hasAnalysis) : questions)
                      .slice(0, 20)
                      .map((q) => q.blockId)
                  )
                )
              }
            >
              选前 20 题（推荐分批）
            </button>
            <button
              type="button"
              className="link"
              onClick={() => setPicked(new Set(questions.map((q) => q.blockId)))}
            >
              全选
            </button>
            <button type="button" className="link" onClick={() => setPicked(new Set())}>
              清空
            </button>
          </div>
        </div>

        <p className="field-hint qa-rule-tip">
          匹配规则：选择题四个选项顺序不同仍视作原题；搜不到可用题干相同选项略异题替代；会同时留意综合题/材料题小题。遇到登录或验证码时请手动在浏览器完成。
        </p>

        {session.stage === 'searching' && (
          <div className="image-import-wb is-waiting" role="status">
            <span>
              已提交 {session.total} 题，请在已连接的 AI 客户端中说：<strong>去组卷网搜题并加入试题篮</strong>
              （已处理 {session.reported}/{session.total}，命中 {session.foundCount}）
            </span>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText('去组卷网搜题并加入试题篮').then(() => {
                  setCopiedPhrase(true)
                  setTimeout(() => setCopiedPhrase(false), 2000)
                })
              }}
            >
              {copiedPhrase ? '已复制 ✓' : '复制指令'}
            </button>
            <button type="button" className="primary" onClick={onMinimize}>
              后台等待
            </button>
            <button
              type="button"
              onClick={() => {
                if (session.taskId !== null) void window.api.workbuddySearchCancel(session.taskId)
                onCancelTask()
              }}
            >
              结束搜题
            </button>
          </div>
        )}

        {session.stage === 'done' && (
          <div className="image-import-wb is-received" role="status">
            <span>
              本批搜题完成：共 {session.total} 题，命中 {session.foundCount} 题。请在组卷网打开「试题篮 → 下载试卷（勾选答案与解析，导出 .docx）」，再点下方“从组卷网 Word 回填解析…”。
            </span>
          </div>
        )}

        {questions.length === 0 ? (
          <p className="panel-empty">当前教学案还没有题目。</p>
        ) : (
          <div className="qa-task-list">
            {questions.map((q) => {
              const res = session.results[q.blockId]
              const badge = res !== undefined ? STATUS_LABEL[res.status] : null
              return (
                <label key={q.blockId} className={`qa-task-row${picked.has(q.blockId) ? ' is-picked' : ''}`}>
                  <input
                    type="checkbox"
                    checked={picked.has(q.blockId)}
                    onChange={(e) => togglePick(q.blockId, e.target.checked)}
                  />
                  <span className="qa-row-label">{q.label}</span>
                  <span className="qa-row-stem" title={q.stemPreview}>
                    {q.stemPreview}
                  </span>
                  {q.question.options.length > 0 && <span className="qa-tag">选择题</span>}
                  {q.parentCompositeId !== undefined && <span className="qa-tag">综合小题</span>}
                  <span className={`qa-tag${!q.hasAnalysis ? ' is-warn' : ''}`}>
                    {q.hasAnalysis ? '已有解析' : '缺解析'}
                  </span>
                  {badge !== null && (
                    <span className={`qa-badge ${badge.cls}`} title={res?.note ?? res?.sourceTitle}>
                      {badge.text}
                      {res?.note ? ` · ${res.note}` : ''}
                    </span>
                  )}
                </label>
              )
            })}
          </div>
        )}

        <div className="qa-inline-actions">
          <button
            type="button"
            className="primary"
            disabled={selectedQuestions.length === 0 || targetMissing}
            onClick={() => void startSearch()}
          >
            交给 AI 组卷网搜题（{selectedQuestions.length} 题）
          </button>
          <button type="button" disabled={selectedQuestions.length === 0} onClick={() => void copyChecklist()}>
            {copiedPrompt ? '已复制清单 ✓' : '复制搜题清单'}
          </button>
        </div>
      </div>

      <div className="qa-section qa-section--backfill">
        <div className="qa-toolbar">
          <strong>第二步：从组卷网下载的 Word 回填解析与来源</strong>
          {backfillWordName !== null && <span className="field-hint">已读取：{backfillWordName}</span>}
          <div className="qa-toolbar-actions">
            <button type="button" disabled={importingWord || targetMissing || questions.length === 0} onClick={() => void pickBackfillWord()}>
              {importingWord ? '正在读取并匹配…' : '从组卷网 Word 回填解析…'}
            </button>
          </div>
        </div>

        {matches.length > 0 && (
          <div className="qa-task-list qa-task-list--backfill">
            {matches.map((m) => {
              const kindBadge = BACKFILL_KIND_LABEL[m.matchKind]
              const preview = richToPromptText(m.analysis).replace(/\s+/g, ' ').trim()
              return (
                <div key={m.targetBlockId} className={`qa-match-card${applyPicked.has(m.targetBlockId) ? ' is-picked' : ''}`}>
                  <label className="qa-match-head">
                    <input
                      type="checkbox"
                      checked={applyPicked.has(m.targetBlockId)}
                      onChange={(e) => toggleApply(m.targetBlockId, e.target.checked)}
                    />
                    <strong>{m.targetLabel}</strong>
                    <span className={`qa-badge ${kindBadge.cls}`}>{kindBadge.text}</span>
                    <span className="qa-tag">{Math.round(m.score * 100)}%</span>
                    {m.origin !== undefined && <span className="qa-tag">来源：{m.origin}</span>}
                    {m.answer !== undefined && <span className="qa-tag is-info">同时补全答案</span>}
                    {m.targetHadAnalysis && <span className="qa-tag is-warn">原题已有解析，勾选将覆盖</span>}
                  </label>
                  <div className="qa-preview-text">
                    {m.note !== undefined && <div className="qa-match-note">提示：{m.note}（{m.matchedTitle}）</div>}
                    <div>{preview !== '' ? preview : '（含解析插图或来源信息）'}</div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {note !== null && (
        <div className={connectClients.length > 0 ? 'image-import-wb' : 'qa-note'} role="status">
          <span className={connectClients.length > 0 ? undefined : 'field-hint'}>{note}</span>
          {connectClients.map((c) => (
            <button key={c.id} type="button" onClick={() => void connectClient(c.id, c.name)}>
              连接 {c.name}
            </button>
          ))}
        </div>
      )}

      <div className="dialog-actions">
        {matches.length > 0 && (
          <button
            type="button"
            className="primary"
            disabled={chosenApplyCount === 0 || targetMissing}
            onClick={applyBackfill}
          >
            应用回填（{chosenApplyCount} 题，可撤销）
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            if (session.taskId !== null && session.stage === 'searching') {
              void window.api.workbuddySearchCancel(session.taskId)
            }
            onClose()
          }}
        >
          关闭
        </button>
      </div>
    </dialog>
  )
}
