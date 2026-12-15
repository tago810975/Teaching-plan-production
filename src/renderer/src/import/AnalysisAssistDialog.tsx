/**
 * AI 补写解析窗口：
 * 勾选当前教学案中缺少解析（或需要重生成解析）的题目，携带题干、选项、已有标准答案与题图（PNG base64）
 * 交给 Antigravity / WorkBuddy 逐题编写带 $LaTeX$ 公式的【解析】；
 * 等待期间可“收起到后台”继续编辑教学案；收到后可逐题勾选预览并一步撤销式应用到文档。
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  collectDocumentQuestions,
  formatAnalysisClipboardPrompt,
  formatQuestionForPrompt,
  type DocQuestionRef
} from '@core/import/ai-analysis'
import type { Asset, ProjectBundle, QuestionFigure } from '@core/model/types'
import type { AnalysisQuestionPayload, McpClientId, McpClientStatus } from '@shared/ipc'
import { isVector, pixelsOfAsset, toBase64 } from '../figures/figure-actions'
import { toPng } from './enhance-client'
import type { AnalysisAssistSession } from '../state/analysisAssistSession'
import type { QuestionPatch } from '../state/store'

interface Props {
  bundle: ProjectBundle
  questionNumbers: ReadonlyMap<string, string>
  session: AnalysisAssistSession
  targetMissing?: boolean
  onStartTask: (taskId: string, total: number) => void
  onCancelTask: () => void
  onMinimize: () => void
  onApplyPatch: (patches: QuestionPatch[]) => void
  onClose: () => void
}

async function encodeFigureForPrompt(
  asset: Asset,
  name: string
): Promise<{ name: string; mime: string; data: string } | null> {
  if (isVector(asset)) return null
  if ((asset.mime === 'image/png' || asset.mime === 'image/jpeg') && asset.data.byteLength <= 1_000_000) {
    return { name, mime: asset.mime, data: toBase64(asset.data) }
  }
  try {
    const px = await pixelsOfAsset(asset, 1600)
    const png = await toPng(px)
    return { name, mime: 'image/png', data: toBase64(png) }
  } catch {
    return null
  }
}

async function collectQuestionImages(
  q: DocQuestionRef,
  assets: Record<string, Asset>
): Promise<Array<{ name: string; mime: string; data: string }>> {
  const figs: QuestionFigure[] = [...(q.compositeFigures ?? []), ...q.question.figures]
  const seen = new Set<string>()
  const out: Array<{ name: string; mime: string; data: string }> = []
  let idx = 0
  for (const f of figs) {
    if (seen.has(f.assetId)) continue
    seen.add(f.assetId)
    const asset = assets[f.assetId]
    if (asset === undefined) continue
    idx += 1
    const encoded = await encodeFigureForPrompt(asset, `${q.label}-图${idx}`)
    if (encoded !== null) out.push(encoded)
    if (out.length >= 3) break
  }
  return out
}

export function AnalysisAssistDialog({
  bundle,
  questionNumbers,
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
  const [applyPicked, setApplyPicked] = useState<Set<string>>(
    () => new Set(Object.keys(session.results))
  )
  const [preparing, setPreparing] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [connectClients, setConnectClients] = useState<McpClientStatus[]>([])
  const [copiedPrompt, setCopiedPrompt] = useState(false)
  const [copiedPhrase, setCopiedPhrase] = useState(false)

  const activeTaskIdRef = useRef<string | null>(null)
  activeTaskIdRef.current = session.stage === 'generating' ? session.taskId : null

  // 新到达的解析自动默认勾选，保留用户取消过的选择
  const seenReceivedRef = useRef<Set<string>>(new Set(Object.keys(session.results)))
  useEffect(() => {
    const newIds = Object.keys(session.results).filter((id) => !seenReceivedRef.current.has(id))
    if (newIds.length === 0) return
    for (const id of newIds) seenReceivedRef.current.add(id)
    setApplyPicked((s) => {
      const next = new Set(s)
      for (const id of newIds) next.add(id)
      return next
    })
  }, [session.results])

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
        void window.api.workbuddyAnalysisCancel(activeTaskIdRef.current)
      }
    },
    []
  )

  const missingAnalysisCount = questions.filter((q) => !q.hasAnalysis).length
  const selectedQuestions = questions.filter((q) => picked.has(q.blockId))

  const startGenerate = async (): Promise<void> => {
    if (selectedQuestions.length === 0) return
    setNote(null)
    setConnectClients([])
    const status = await window.api.workbuddyStatus()
    if (!status.connected) {
      setConnectClients(status.clients.filter((c) => c.found && !c.connected))
      setNote(
        status.found
          ? '还没有连接 AI 客户端。点击下方连接按钮写入一次 MCP 配置后，即可直接让 AI 补写解析。'
          : '没有找到已安装的 AI 客户端，可使用“复制题目给 AI”手动补写。'
      )
      return
    }
    setPreparing(true)
    try {
      const payloads: AnalysisQuestionPayload[] = []
      for (const q of selectedQuestions) {
        const images = await collectQuestionImages(q, bundle.assets)
        payloads.push({
          id: q.blockId,
          label: q.label,
          promptText: formatQuestionForPrompt(q),
          hasAnswer: q.hasAnswer,
          ...(images.length > 0 ? { images } : {})
        })
      }
      if (session.taskId !== null) await window.api.workbuddyAnalysisCancel(session.taskId)
      seenReceivedRef.current = new Set()
      setApplyPicked(new Set())
      const taskId = await window.api.workbuddyAnalysisStart({ docTitle, questions: payloads })
      onStartTask(taskId, payloads.length)
    } finally {
      setPreparing(false)
    }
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
        ? `已连接 ${name}。请在 Antigravity 的“… → MCP Servers”刷新确认 teaching-plan 已启用，然后再点“交给 AI 补写解析”。`
        : clientId === 'codex'
          ? `已连接 ${name}。请重启 Codex 桌面版（或在“设置 → MCP 服务器”中刷新）确认 teaching-plan 已启用，然后再点“交给 AI 补写解析”。`
          : `已连接 ${name}。请确认 teaching-plan MCP 已启用，然后再点“交给 AI 补写解析”。`
    )
  }

  const copyPrompt = async (): Promise<void> => {
    if (selectedQuestions.length === 0) return
    const items = selectedQuestions.map((q) => ({
      id: q.blockId,
      label: q.label,
      promptText: formatQuestionForPrompt(q)
    }))
    await navigator.clipboard.writeText(formatAnalysisClipboardPrompt(items))
    setCopiedPrompt(true)
    setTimeout(() => setCopiedPrompt(false), 2000)
  }

  const applyResults = (): void => {
    if (targetMissing) return
    const qMap = new Map(questions.map((q) => [q.blockId, q]))
    const patches: QuestionPatch[] = []
    for (const [id, item] of Object.entries(session.results)) {
      if (!applyPicked.has(id)) continue
      const target = qMap.get(id)
      patches.push({
        blockId: id,
        analysis: item.analysis,
        ...(item.answer !== undefined && !(target?.hasAnswer ?? false) ? { answer: item.answer } : {})
      })
    }
    if (patches.length === 0) return
    onApplyPatch(patches)
    setNote(`已将 ${patches.length} 道题的 AI 解析应用到教学案（可用 Ctrl+Z 一步撤销）。`)
  }

  const receivedIds = Object.keys(session.results)
  const chosenApplyCount = receivedIds.filter((id) => applyPicked.has(id)).length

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
    if (session.stage === 'generating' || receivedIds.length > 0) {
      onMinimize()
    } else {
      onClose()
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="dialog analysis-dialog"
      aria-labelledby="analysis-assist-title"
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return
        e.preventDefault()
        handleCancelDialog()
      }}
    >
      <div className="image-import-head">
        <div className="image-import-head-title">
          <h2 id="analysis-assist-title">AI 补写解析</h2>
          <span className="field-hint">
            {targetMissing ? '原教学案已关闭' : `目标教学案：《${docTitle}》`}
          </span>
        </div>
        <button
          type="button"
          onClick={onMinimize}
          title="收起到后台，AI 编写解析期间可继续编辑教学案或切换标签页"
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
          原教学案已关闭，无法应用解析；请重新打开原教学案，或关闭本窗口。
        </p>
      )}

      <div className="qa-toolbar">
        <span>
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
                    .slice(0, 15)
                    .map((q) => q.blockId)
                )
              )
            }
          >
            选前 15 题（推荐分批）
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
        AI 会严格围绕原题已有的【答案】编写 `$LaTeX$` 规范解析（不篡改标准答案）；没有答案的题会一并补充参考答案；带题图的题会自动附带原图。
      </p>

      {session.stage === 'generating' && (
        <div className="image-import-wb is-waiting" role="status">
          <span>
            已提交 {session.total} 题，请在已连接的 AI 客户端中说：<strong>为教学案题目补写解析</strong>
            （已收到 {session.received}/{session.total}）
          </span>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText('为教学案题目补写解析').then(() => {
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
              if (session.taskId !== null) void window.api.workbuddyAnalysisCancel(session.taskId)
              onCancelTask()
            }}
          >
            结束任务
          </button>
        </div>
      )}

      {session.stage === 'done' && (
        <div className="image-import-wb is-received" role="status">
          <span>已收齐 {session.received} 道题的 AI 解析，可在下方核对预览并应用到教学案。</span>
        </div>
      )}

      {questions.length === 0 ? (
        <p className="panel-empty">当前教学案还没有题目。</p>
      ) : (
        <div className="qa-task-list">
          {questions.map((q) => {
            const received = session.results[q.blockId]
            return (
              <div key={q.blockId} className={`qa-match-card${picked.has(q.blockId) ? ' is-picked' : ''}`}>
                <label className="qa-match-head">
                  <input
                    type="checkbox"
                    checked={received !== undefined ? applyPicked.has(q.blockId) : picked.has(q.blockId)}
                    onChange={(e) =>
                      received !== undefined
                        ? toggleApply(q.blockId, e.target.checked)
                        : togglePick(q.blockId, e.target.checked)
                    }
                  />
                  <strong>{q.label}</strong>
                  <span className="qa-row-stem" title={q.stemPreview}>
                    {q.stemPreview}
                  </span>
                  <span className={`qa-tag${q.hasAnswer ? ' is-info' : ''}`}>
                    {q.hasAnswer ? `答案：${q.answerPreview}` : '暂无答案'}
                  </span>
                  <span className={`qa-tag${!q.hasAnalysis ? ' is-warn' : ''}`}>
                    {q.hasAnalysis ? '已有解析' : '缺解析'}
                  </span>
                  {received !== undefined ? (
                    <span className="qa-badge is-exact">已收到解析</span>
                  ) : session.stage === 'generating' && picked.has(q.blockId) ? (
                    <span className="qa-badge is-wait">等待编写…</span>
                  ) : null}
                </label>
                {received !== undefined && (
                  <div className="qa-preview-text">
                    {received.rawAnswer !== undefined && !q.hasAnswer && (
                      <div className="qa-match-note">补充答案：{received.rawAnswer}</div>
                    )}
                    <div>{received.rawAnalysis}</div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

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
        <button
          type="button"
          className={receivedIds.length === 0 ? 'primary' : undefined}
          disabled={preparing || selectedQuestions.length === 0 || targetMissing}
          onClick={() => void startGenerate()}
        >
          {preparing ? '正在准备题目与附图…' : `交给 AI 补写解析（${selectedQuestions.length} 题）`}
        </button>
        <button type="button" disabled={selectedQuestions.length === 0} onClick={() => void copyPrompt()}>
          {copiedPrompt ? '已复制题目 ✓' : '复制题目给 AI'}
        </button>
        {receivedIds.length > 0 && (
          <button
            type="button"
            className="primary"
            disabled={chosenApplyCount === 0 || targetMissing}
            onClick={applyResults}
          >
            应用所选解析（{chosenApplyCount} 题，可撤销）
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            if (session.taskId !== null && session.stage === 'generating') {
              void window.api.workbuddyAnalysisCancel(session.taskId)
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
