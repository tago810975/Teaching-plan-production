/**
 * 图片的快捷窗口：在预览中右键题图 / 插图、或选项中的图片时弹出（不会弹出题目的快捷窗口）。
 *
 * - 题图 / 插图：位置（同属性面板）、所在段落或小问、宽度（等比例）、调整顺序、删除；
 * - 选项图片：这张的宽度、全部一起缩小 / 放大、以这张为准统一大小。
 * 修改都可撤销。
 */
import { useContext, useState, type Dispatch } from 'react'
import { FigureActionsContext } from './figures/figure-actions'
import { assetMime } from './preview/assets'
import type { FigureListName, OptionImageRef } from '@core/document/ir'
import { figuresOf, withFigures } from '@core/model/figure-lists'
import { optionFigureRef } from '@core/model/figure-refs'
import { optionImages, removeOptionImage, resizeOptionImage, scaleOptionImages, unifyOptionImages } from '@core/model/option-images'
import { subQuestionStartNumber } from '@core/model/sub-questions'
import type { Block, Question, QuestionFigure } from '@core/model/types'
import { QuickPopover, Row } from './BlockQuickMenu'
import { EMU_PER_CM, excerpt, KNOWLEDGE_PLACEMENTS, needsParagraph, placementPatch, QUESTION_PLACEMENTS, swap, toCm, widthPatch } from './panels/figure-options'
import type { EditorAction } from './state/store'

export function FigureQuickMenu(props: {
  block: Block
  figureIndex: number
  /** 属于小问插图时传入小问 ID */
  subQuestionId?: string
  /** 答案 / 解析中的插图 */
  list?: FigureListName
  x: number
  y: number
  dispatch: Dispatch<EditorAction>
  onClose: () => void
  /** 调整顺序后，窗口跟着这张图 */
  onIndexChange: (index: number) => void
  /** 从预览中打开（风格主题可用更张扬的样式） */
  stage?: boolean
}) {
  const { block, figureIndex, subQuestionId, list, x, y, dispatch, onClose, onIndexChange, stage = false } = props
  const actions = useContext(FigureActionsContext)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const figures = figuresOf(block, list, subQuestionId)
  const f = figures[figureIndex]
  if (f === undefined) return null
  const subTarget = subQuestionId !== undefined && block.type === 'question' ? block.question.subQuestions.find((sq) => sq.id === subQuestionId) : undefined
  // 答案、解析插图与知识点插图的位置选项相同（某段之后 / 某段右侧 / 自由位置）
  const kind = block.type === 'question' && list === undefined ? 'question' : 'knowledge'
  const paragraphs =
    subTarget !== undefined
      ? subTarget.content
      : block.type === 'question'
        ? list === 'answer' ? block.question.answer : list === 'analysis' ? block.question.analysis : block.question.stem
        : block.type === 'knowledge' ? block.content : block.type === 'composite' ? block.background : []
  const subCount = subQuestionId === undefined && block.type === 'question' ? block.question.subQuestions.length : 0
  const subStart = subQuestionId === undefined && block.type === 'question' ? subQuestionStartNumber(block.question) : 1
  const ref = { blockId: block.id, figureIndex, ...(subQuestionId !== undefined ? { subQuestionId } : {}), ...(list !== undefined ? { list } : {}) }
  const vector = (assetMime(f.assetId) ?? '').includes('svg')
  const name = subQuestionId !== undefined ? '小问插图' : list === 'answer' ? '答案插图' : list === 'analysis' ? '解析插图' : block.type === 'question' ? '题图' : block.type === 'composite' ? '背景配图' : '插图'

  const setFigures = (fn: (figs: QuestionFigure[]) => QuestionFigure[]): void =>
    dispatch({ type: 'update-block', blockId: block.id, update: (b) => withFigures(b, list, fn, subQuestionId) })
  const patch = (p: Partial<QuestionFigure>): void => setFigures((figs) => figs.map((g, i) => (i === figureIndex ? { ...g, ...p } : g)))
  const move = (delta: number): void => {
    const to = figureIndex + delta
    if (to < 0 || to >= figures.length) return
    setFigures((figs) => swap(figs, figureIndex, to))
    onIndexChange(to)
  }

  return (
    <QuickPopover x={x} y={y} title={`${name} ${figureIndex + 1}${figures.length > 1 ? `（共 ${figures.length} 张）` : ''}`} label="图片快捷设置" onClose={onClose} stage={stage}>
      <Row label="位置">
        <select
          aria-label="图片位置"
          value={f.placement}
          onChange={(e) => patch(placementPatch(f, e.target.value as QuestionFigure['placement']))}
        >
          {(kind === 'question' ? QUESTION_PLACEMENTS : KNOWLEDGE_PLACEMENTS)
            .filter(([v]) => v !== 'below-item' || subCount > 0 || f.placement === 'below-item')
            .map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
        </select>
      </Row>
      {needsParagraph(kind, f.placement) && paragraphs.length > 1 && (
        <Row label="段落">
          <select
            aria-label="图片所在段落"
            value={Math.min(f.anchorParagraph ?? (kind === 'knowledge' && f.placement === 'below' ? paragraphs.length - 1 : 0), paragraphs.length - 1)}
            onChange={(e) => patch({ anchorParagraph: Number(e.target.value) })}
          >
            {paragraphs.map((p, j) => (
              <option key={j} value={j}>
                第 {j + 1} 段：{excerpt(p)}
              </option>
            ))}
          </select>
        </Row>
      )}
      {f.placement === 'below-item' && subCount > 0 && (
        <Row label="小问">
          <select aria-label="图片所在小问" value={Math.min(f.anchorItem ?? 0, subCount - 1)} onChange={(e) => patch({ anchorItem: Number(e.target.value) })}>
            {Array.from({ length: subCount }, (_, j) => (
              <option key={j} value={j}>
                第 ({subStart + j}) 小问下方
              </option>
            ))}
          </select>
        </Row>
      )}
      <Row label="宽度">
        <CmStepper label="图片宽度" value={toCm(f.widthEmu)} min={1} max={18} onChange={(cm) => patch(widthPatch(f, cm))} />
      </Row>
      {actions !== null && (
        <div className="quick-menu-actions">
          <button
            type="button"
            disabled={busy || vector}
            title={vector ? '矢量图本来就清晰' : '去掉灰底与杂点、放大（不改变内容）；可撤销'}
            onClick={() => {
              setBusy(true)
              void actions.sharpen([ref]).then((r) => {
                setBusy(false)
                if (r.done > 0) onClose()
                else setNote('这张图没有处理（矢量图本来就清晰）。')
              })
            }}
          >
            {busy ? '处理中…' : '变清晰'}
          </button>
          <button
            type="button"
            disabled={busy || vector}
            title={vector ? '矢量图不需要处理' : '白色底色变为透明（放在任何底色上都没有白边）；可撤销'}
            onClick={() => {
              setBusy(true)
              void actions.sharpen([ref], 'none', { transparent: true }).then((r) => {
                setBusy(false)
                if (r.done > 0) onClose()
                else setNote('这张图没有处理（矢量图不需要处理）。')
              })
            }}
          >
            去白底
          </button>
          <button
            type="button"
            disabled={busy || vector}
            title={vector ? '矢量图不需要处理' : '扫描件发灰时：最深的线条拉到接近黑、纸张拉到白；可撤销'}
            onClick={() => {
              setBusy(true)
              void actions.sharpen([ref], 'none', { autoLevels: true }).then((r) => {
                setBusy(false)
                if (r.done > 0) onClose()
                else setNote('这张图没有处理（矢量图不需要处理）。')
              })
            }}
          >
            一键加深
          </button>
          <button
            type="button"
            disabled={vector}
            title={vector ? '矢量图不需要处理' : '手动调整亮度、对比度、饱和度（灰度）'}
            onClick={() => {
              actions.openAdjust(ref)
              onClose()
            }}
          >
            手动调色…
          </button>
          <button
            type="button"
            disabled={vector}
            title="交给 WorkBuddy、Antigravity、Claude、DeepSeek Harness 或 ChatGPT（Codex）重绘为 SVG；收到后与原图对照，选用哪一个"
            onClick={() => {
              actions.openBatch({ refs: [ref], redraw: true })
              onClose()
            }}
          >
            AI 重绘
          </button>
        </div>
      )}
      {note !== null && <p className="field-hint">{note}</p>}
      <div className="quick-menu-actions">
        <button type="button" disabled={figureIndex === 0} onClick={() => move(-1)} title="与前一张图交换顺序">
          ↑ 前移
        </button>
        <button type="button" disabled={figureIndex === figures.length - 1} onClick={() => move(1)} title="与后一张图交换顺序">
          ↓ 后移
        </button>
        {actions !== null && (
          <button
            type="button"
            title="把这张图转移到其他题目、知识点、答案/解析或选择题选项"
            onClick={() => {
              actions.openTransfer({ kind: 'figure', ref })
              onClose()
            }}
          >
            转移到…
          </button>
        )}
        <button
          type="button"
          className="danger"
          title="删除后可用 Ctrl+Z 撤销"
          onClick={() => {
            setFigures((figs) => figs.filter((_, i) => i !== figureIndex))
            onClose()
          }}
        >
          删除图片
        </button>
      </div>
    </QuickPopover>
  )
}

export function OptionImageQuickMenu(props: {
  block: Block
  optionRef: OptionImageRef
  x: number
  y: number
  dispatch: Dispatch<EditorAction>
  onClose: () => void
  stage?: boolean
}) {
  const { block, optionRef, x, y, dispatch, onClose, stage = false } = props
  const actions = useContext(FigureActionsContext)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  if (block.type !== 'question') return null
  const q = block.question
  const sub = optionRef.subQuestionId !== undefined ? q.subQuestions.find((sq) => sq.id === optionRef.subQuestionId) : undefined
  if (optionRef.subQuestionId !== undefined && sub === undefined) return null
  const opts = sub !== undefined ? (sub.options ?? []) : q.options
  const image = opts[optionRef.option]?.content.inlines[optionRef.inline]
  if (image?.type !== 'image') return null
  const label = opts[optionRef.option]?.label ?? ''
  const count = optionImages(sub !== undefined ? sub : q).length
  const at = { option: optionRef.option, inline: optionRef.inline }
  const ref = optionFigureRef(optionRef)
  const vector = (assetMime(image.assetId) ?? '').includes('svg')
  const update = (fn: <T extends { options?: Question['options'] }>(target: T) => T): void =>
    dispatch({
      type: 'update-block',
      blockId: block.id,
      update: (b) => {
        if (b.type !== 'question') return b
        if (optionRef.subQuestionId === undefined) return { ...b, question: fn(b.question) }
        return {
          ...b,
          question: {
            ...b.question,
            subQuestions: b.question.subQuestions.map((sq) => (sq.id === optionRef.subQuestionId ? fn(sq) : sq))
          }
        }
      }
    })
  return (
    <QuickPopover x={x} y={y} title={`选项 ${label} 的图片`} label="图片快捷设置" onClose={onClose} stage={stage}>
      <Row label="宽度">
        <CmStepper label="这张图片的宽度" value={toCm(image.widthEmu)} min={0.5} max={18} onChange={(cm) => update((qq) => resizeOptionImage(qq, at, Math.round(cm * EMU_PER_CM)))} />
      </Row>
      {count > 1 && (
        <Row label="全部">
          <span className="quick-menu-inline">
            <button type="button" onClick={() => update((qq) => scaleOptionImages(qq, 0.9))}>
              一起缩小 10%
            </button>
            <button type="button" onClick={() => update((qq) => scaleOptionImages(qq, 1.1))}>
              一起放大 10%
            </button>
            <button type="button" onClick={() => update((qq) => unifyOptionImages(qq, at))} title="其余选项图片等比例缩放到这张的宽、高之内">
              以这张为准统一大小
            </button>
          </span>
        </Row>
      )}
      {actions !== null && (
        <div className="quick-menu-actions">
          <button
            type="button"
            disabled={busy || vector}
            title={vector ? '矢量图本来就清晰' : '去掉灰底与杂点、放大（不改变内容）；可撤销'}
            onClick={() => {
              setBusy(true)
              void actions.sharpen([ref]).then((r) => {
                setBusy(false)
                if (r.done > 0) onClose()
                else setNote('这张图没有处理（矢量图本来就清晰）。')
              })
            }}
          >
            {busy ? '处理中…' : '变清晰'}
          </button>
          <button
            type="button"
            disabled={busy || vector}
            title={vector ? '矢量图不需要处理' : '白色底色变为透明（放在任何底色上都没有白边）；可撤销'}
            onClick={() => {
              setBusy(true)
              void actions.sharpen([ref], 'none', { transparent: true }).then((r) => {
                setBusy(false)
                if (r.done > 0) onClose()
                else setNote('这张图没有处理（矢量图不需要处理）。')
              })
            }}
          >
            去白底
          </button>
          <button
            type="button"
            disabled={busy || vector}
            title={vector ? '矢量图不需要处理' : '扫描件发灰时：最深的线条拉到接近黑、纸张拉到白；可撤销'}
            onClick={() => {
              setBusy(true)
              void actions.sharpen([ref], 'none', { autoLevels: true }).then((r) => {
                setBusy(false)
                if (r.done > 0) onClose()
                else setNote('这张图没有处理（矢量图不需要处理）。')
              })
            }}
          >
            一键加深
          </button>
          <button
            type="button"
            disabled={vector}
            title={vector ? '矢量图不需要处理' : '手动调整亮度、对比度、饱和度（灰度）'}
            onClick={() => {
              actions.openAdjust(ref)
              onClose()
            }}
          >
            手动调色…
          </button>
          <button
            type="button"
            disabled={vector}
            title={vector ? '矢量图不需要重绘' : '交给 WorkBuddy 或 Antigravity（反重力）重绘为 SVG；收到后与原图对照，选用哪一个'}
            onClick={() => {
              actions.openBatch({ refs: [ref], redraw: true })
              onClose()
            }}
          >
            AI 重绘
          </button>
        </div>
      )}
      {note !== null && <p className="field-hint">{note}</p>}
      <div className="quick-menu-actions">
        {actions !== null && (
          <button
            type="button"
            title="把这张选项图片转移到其他题目、题图、答案/解析或其他选项"
            onClick={() => {
              actions.openTransfer({ kind: 'option', ref: optionRef })
              onClose()
            }}
          >
            转移到…
          </button>
        )}
        <button
          type="button"
          className="danger"
          title="删除后可用 Ctrl+Z 撤销"
          onClick={() => {
            update((qq) => removeOptionImage(qq, at))
            onClose()
          }}
        >
          删除图片
        </button>
      </div>
    </QuickPopover>
  )
}

/** 厘米：− / + （每次 0.5 厘米）与输入框；输入过程中的无效数字不生效 */
function CmStepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (cm: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const set = (v: number): void => onChange(Math.max(min, Math.min(max, Math.round(v * 10) / 10)))
  return (
    <span className="quick-menu-stepper">
      <button type="button" aria-label={`${label}减少 0.5 厘米`} disabled={value <= min} onClick={() => set(value - 0.5)}>
        −
      </button>
      <input
        type="number"
        step={0.1}
        min={min}
        max={max}
        aria-label={`${label}（厘米）`}
        value={draft ?? value}
        onChange={(e) => {
          setDraft(e.target.value)
          const v = Number(e.target.value)
          if (e.target.value !== '' && Number.isFinite(v) && v >= min && v <= max) set(v)
        }}
        onBlur={() => setDraft(null)}
      />
      <button type="button" aria-label={`${label}增加 0.5 厘米`} disabled={value >= max} onClick={() => set(value + 0.5)}>
        +
      </button>
      厘米
    </span>
  )
}
