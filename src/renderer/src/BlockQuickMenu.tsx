import { usePanelExit } from './theme/motion'
import { VariantLayoutFields } from './VariantLayoutFields'
/**
 * 快捷版式窗口：在预览或大纲中右键一项内容时弹出，可直接修改常用版式、上移下移、删除。
 *
 * - 题目（含综合题中的小题）：难度、选项排布、整题同页、从新页开始、教案 / 学案题后留白；
 * - 知识点、综合题：整块同页、从新页开始、留白；
 * - 正文段落：从新的一页开始、段前后空行；
 * - 大标题、栏目标题、题型分组：从新的一页开始、题号重新开始。
 * 所有修改都可撤销（删除也是），所以删除不再确认。上移下移后窗口保持打开，可连续调整。
 * 右键图片时弹出的是图片的快捷窗口（ImageQuickMenu.tsx），两者互不冲突。
 */
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type Dispatch, type ReactNode } from 'react'
import { CollageText } from './theme/CollageText'
import { difficultyOf, type FormatPreset } from '@core/presets'
import { plainText } from '@core/model/factory'
import { paragraphLayout, setParagraphLayout } from '@core/model/paragraph-format'
import { collectBlocksByIds } from '@core/model/block-clipboard'
import type { Block, KeepTogether, KnowledgeBlock, OptionColumns, ParagraphBlock, VariantLayout, QuestionBlock, QuestionLayout, TocLeader } from '@core/model/types'
import { subQuestionNumber, type LocatedSubQuestion } from '@core/model/sub-questions'
import type { EditorAction } from './state/store'
import { useBlockClipboard } from './state/blockClipboard'
import { useShortcuts } from './state/shortcuts'
import { formatShortcutLabel } from '@shared/shortcuts'
import { AnswerPlacementControl } from './panels/AnswerPlacementControl'

interface Props {
  block: Block
  paragraphIndex?: number
  /** 题号（题目才有） */
  number?: string
  /** 各题在全卷中的题号（综合题答案集中到最后时使用） */
  questionNumbers?: ReadonlyMap<string, string>
  x: number
  y: number
  preset: FormatPreset
  dispatch: Dispatch<EditorAction>
  onClose: () => void
  /** 复制当前内容（支持跨学案粘贴） */
  onCopy?: () => void
  /** 剪切当前内容（支持跨学案粘贴） */
  onCut?: () => void
  /** 把剪贴板中的内容粘贴到当前内容下方 */
  onPaste?: () => void
  /** 从预览中打开（风格主题可用更张扬的样式） */
  stage?: boolean
}

type Layout = Omit<QuestionLayout, 'optionColumns' | 'optionStops'> & Partial<Pick<QuestionLayout, 'optionColumns'>>

export function BlockQuickMenu({ block, paragraphIndex, number, questionNumbers = new Map(), x, y, preset, dispatch, onClose, onCopy, onCut, onPaste, stage = false }: Props) {
  const clipboard = useBlockClipboard()
  const shortcuts = useShortcuts()
  const update = (fn: (b: Block) => Block): void => dispatch({ type: 'update-block', blockId: block.id, update: fn })
  const setLayout = (patch: Partial<QuestionLayout>): void =>
    update((b) =>
      b.type === 'question'
        ? { ...b, question: { ...b.question, layout: { ...b.question.layout, ...patch } } }
        : b.type === 'knowledge' || b.type === 'composite'
          ? ({ ...b, layout: { ...b.layout, ...patch } } as Block)
          : b
    )
  const setFlag = (key: 'restartNumbering', on: boolean): void =>
    update((b) => {
      if (b.type !== 'title' && b.type !== 'section' && b.type !== 'topic') return b
      const { [key]: _old, ...rest } = b
      return (on ? { ...rest, [key]: true } : rest) as Block
    })

  const layout: Layout | null = block.type === 'question' ? block.question.layout : block.type === 'knowledge' || block.type === 'composite' ? block.layout : null
  const isQuestion = block.type === 'question'
  const unit = isQuestion ? '题' : '块'

  return (
    <QuickPopover x={x} y={y} title={title(block, number, paragraphIndex)} label="快捷版式" onClose={onClose} stage={stage}>

      {block.type === 'paragraph' && (
        <ParagraphQuickFields blocks={[block]} index={paragraphIndex} dispatch={dispatch} />
      )}
      {block.type === 'question' && (
        <Row label="难度">
          <Choice
            value={difficultyOf(block.question, preset).grade ?? ''}
            options={[['', '无'], ...preset.difficulty.levels.map((l): [string, string] => [l.grade, `${l.grade} ${'★'.repeat(l.stars)}`])]}
            onChange={(g) => update((b) => (b.type === 'question' ? { ...b, question: { ...b.question, difficulty: g === '' ? undefined : g, stars: undefined } } : b))}
          />
        </Row>
      )}
      {block.type === 'question' && block.question.options.length > 0 && (
        <Row label="选项">
          <Choice<OptionColumns>
            value={block.question.layout.optionColumns}
            options={[
              ['auto', '自动'],
              [1, '每行 1 项'],
              [2, '2 项'],
              [4, '4 项']
            ]}
            onChange={(optionColumns) => setLayout({ optionColumns })}
          />
        </Row>
      )}
      {layout !== null && (
        <>
          <Row label="同页">
            <Choice<KeepTogether>
              value={layout.keepTogether}
              options={[
                ['auto', '跟随版式设置'],
                ['always', `整${unit}同页`],
                ['never', '允许跨页']
              ]}
              onChange={(keepTogether) => setLayout({ keepTogether })}
            />
          </Row>
          <QuickLayoutFields layouts={[layout]} onChange={setLayout} />
          {block.type === 'question' && (
            <label className="checkbox quick-menu-check" title="从本题开始题号重新从 1 编号（与变式题互斥）">
              <input
                type="checkbox"
                checked={block.question.restartNumbering === true}
                onChange={(e) =>
                  update((b) => {
                    if (b.type !== 'question') return b
                    const { numberStyle: _ns, restartNumbering: _rn, ...rest } = b.question
                    return {
                      ...b,
                      question: e.target.checked
                        ? { ...rest, restartNumbering: true }
                        : b.question.numberStyle === 'variant'
                          ? { ...rest, numberStyle: 'variant' }
                          : rest
                    }
                  })
                }
              />
              从 1 重新编号
            </label>
          )}
          {block.type === 'composite' && (
            <label className="checkbox quick-menu-check" title="从本综合题开始题号重新从 1 编号">
              <input
                type="checkbox"
                checked={block.restartNumbering === true}
                onChange={(e) =>
                  update((b) => {
                    if (b.type !== 'composite') return b
                    if (e.target.checked) return { ...b, restartNumbering: true }
                    const { restartNumbering: _rn, ...rest } = b
                    return rest
                  })
                }
              />
              从 1 重新编号
            </label>
          )}
        </>
      )}
      {block.type === 'composite' && block.items.length > 0 && (
        <Row label="答案">
          <AnswerPlacementControl block={block} questionNumbers={questionNumbers} dispatch={dispatch} />
        </Row>
      )}
      {(block.type === 'title' || block.type === 'worksheet') && (
        <label className="checkbox quick-menu-check" title="勾选后自动收录到文档目录并实时生成页码">
          <input
            type="checkbox"
            checked={block.type === 'title' ? block.includeInToc !== false : block.includeInToc === true}
            onChange={(e) =>
              update((b) => {
                if (b.type !== 'title' && b.type !== 'worksheet') return b
                return { ...b, includeInToc: e.target.checked } as Block
              })
            }
          />
          加入目录
        </label>
      )}
      {block.type === 'toc' && (
        <>
          <Row label="字号">
            <Choice<number>
              value={[21, 24, 28, 32].includes(block.entrySizeHalfPt) ? block.entrySizeHalfPt : null}
              options={[
                [21, '五号'],
                [24, '小四'],
                [28, '四号'],
                [32, '三号']
              ]}
              onChange={(entrySizeHalfPt) => update((b) => (b.type === 'toc' ? { ...b, entrySizeHalfPt } : b))}
            />
          </Row>
          <Row label="引导符">
            <Choice<TocLeader>
              value={block.leader}
              options={[
                ['dot', '…… 圆点'],
                ['hyphen', '---- 横线'],
                ['underscore', '____ 下划线'],
                ['middleDot', '···· 居中点'],
                ['none', '空白']
              ]}
              onChange={(leader) => update((b) => (b.type === 'toc' ? { ...b, leader } : b))}
            />
          </Row>
        </>
      )}
      {(block.type === 'worksheet' || block.type === 'toc') && (
        <Row label="段前">
          <Stepper label="空行" name="段前空行" value={block.spaceBeforeLines ?? 0} onChange={spaceBeforeLines => update(b => ({ ...b, spaceBeforeLines }))} />
        </Row>
      )}
      {(block.type === 'title' || block.type === 'section' || block.type === 'topic') && (
        <>
          <QuickLayoutFields layouts={[block]} onChange={patch => update(b => ({ ...b, ...patch }))} />
          <label className="checkbox quick-menu-check">
            <input type="checkbox" checked={block.restartNumbering === true} onChange={(e) => setFlag('restartNumbering', e.target.checked)} />
            之后的题号从 1 重新开始
          </label>
        </>
      )}

      <div className="quick-menu-actions">
        <button type="button" onClick={() => dispatch({ type: 'move-block', blockId: block.id, delta: -1 })} title="上移（可连续点击）">
          ↑ 上移
        </button>
        <button type="button" onClick={() => dispatch({ type: 'move-block', blockId: block.id, delta: 1 })} title="下移（可连续点击）">
          ↓ 下移
        </button>
        {block.type === 'composite' && block.items.length > 0 && (
          <button
            type="button"
            title="拆成独立的单题；拆开前会先把集中答案与解析分到各小题，可按 Ctrl+Z 撤销"
            onClick={() => {
              dispatch({ type: 'split-composite', blockId: block.id })
              onClose()
            }}
          >
            拆成单题
          </button>
        )}
        {block.type === 'paragraph' && (
          <button
            type="button"
            title="转为知识点（可设标题、插图、留白、同页与重点挖空，可用 Ctrl+Z 撤销）"
            onClick={() => {
              dispatch({ type: 'convert-blocks', blockIds: [block.id], target: 'knowledge' })
              onClose()
            }}
          >
            转为知识点
          </button>
        )}
        {block.type === 'knowledge' && (
          <button
            type="button"
            title="转为正文段落（保留标题文字与插图，可设灰色底纹注释框，可用 Ctrl+Z 撤销）"
            onClick={() => {
              dispatch({ type: 'convert-blocks', blockIds: [block.id], target: 'paragraph' })
              onClose()
            }}
          >
            转为正文段落
          </button>
        )}
        <button
          type="button"
          className="danger"
          title="删除后可用 Ctrl+Z 撤销"
          onClick={() => {
            dispatch({ type: 'delete-block', blockId: block.id })
            onClose()
          }}
        >
          删除
        </button>
      </div>
      {(onCopy !== undefined || onCut !== undefined || (clipboard !== null && onPaste !== undefined)) && (
        <div className="quick-menu-actions quick-menu-actions--clip">
          {onCopy !== undefined && (
            <button
              type="button"
              title={`复制（${formatShortcutLabel(shortcuts.blockCopy)}），可跨学案粘贴`}
              onClick={() => {
                onCopy()
                onClose()
              }}
            >
              复制
            </button>
          )}
          {onCut !== undefined && (
            <button
              type="button"
              title={`剪切（${formatShortcutLabel(shortcuts.blockCut)}），粘贴后从原处移除`}
              onClick={() => {
                onCut()
                onClose()
              }}
            >
              剪切
            </button>
          )}
          {clipboard !== null && onPaste !== undefined && (
            <button
              type="button"
              title={`粘贴到当前内容下方（${formatShortcutLabel(shortcuts.blockPaste)}）`}
              onClick={() => {
                onPaste()
                onClose()
              }}
            >
              粘贴
            </button>
          )}
        </div>
      )}
    </QuickPopover>
  )
}

/** 附属小问的右键快捷菜单 */
export function SubQuestionQuickMenu({
  located,
  parentNumber,
  x,
  y,
  dispatch,
  onClose,
  stage = false
}: {
  located: LocatedSubQuestion
  parentNumber?: string
  x: number
  y: number
  dispatch: Dispatch<EditorAction>
  onClose: () => void
  stage?: boolean
}) {
  const { parent, sub, index } = located
  const hasOptions = (sub.options?.length ?? 0) > 0
  const totalSubs = parent.question.subQuestions.length
  const titleText = `${parentNumber !== undefined && parentNumber !== '' ? `${parentNumber} ` : ''}小问 (${subQuestionNumber(parent.question, index)})`
  const updateSub = (patch: VariantLayout & { optionColumns?: OptionColumns }): void =>
    dispatch({
      type: 'update-block',
      blockId: parent.id,
      update: (b) =>
        b.type === 'question'
          ? {
              ...b,
              question: {
                ...b.question,
                subQuestions: b.question.subQuestions.map((s) => {
                  if (s.id !== sub.id) return s
                  const next = { ...s, ...patch }
                  if (patch.studentSpaceLines === 0) delete next.studentSpaceLines
                  if (patch.teacherSpaceLines === 0) delete next.teacherSpaceLines
                  return next
                })
              }
            }
          : b
    })
  return (
    <QuickPopover x={x} y={y} title={titleText} label="小问快捷菜单" onClose={onClose} stage={stage}>
      {hasOptions && (
        <Row label="选项">
          <Choice<OptionColumns>
            value={sub.optionColumns ?? 'auto'}
            options={[
              ['auto', '自动'],
              [1, '每行 1 项'],
              [2, '2 项'],
              [4, '4 项']
            ]}
            onChange={(optionColumns) => updateSub({ optionColumns })}
          />
        </Row>
      )}
      <QuickLayoutFields layouts={[sub]} onChange={updateSub} />
      <div className="quick-menu-actions">
        <button type="button" disabled={index <= 0} onClick={() => dispatch({ type: 'move-block', blockId: sub.id, delta: -1 })}>
          ↑ 上移
        </button>
        <button type="button" disabled={index >= totalSubs - 1} onClick={() => dispatch({ type: 'move-block', blockId: sub.id, delta: 1 })}>
          ↓ 下移
        </button>
        <button
          type="button"
          onClick={() => {
            dispatch({ type: 'select', blockId: parent.id })
            onClose()
          }}
        >
          进入所属大题
        </button>
        <button
          type="button"
          className="danger"
          onClick={() => {
            dispatch({ type: 'delete-block', blockId: sub.id })
            onClose()
          }}
        >
          删除
        </button>
      </div>
    </QuickPopover>
  )
}

/** 批量快捷菜单的 Props */
interface BatchProps {
  blockIds: readonly string[]
  blocks: readonly Block[]
  x: number
  y: number
  preset: FormatPreset
  dispatch: Dispatch<EditorAction>
  onClose: () => void
  onDeleted?: () => void
  onCopy?: () => void
  onCut?: () => void
  onPaste?: () => void
}

function commonValue<T>(values: readonly T[]): T | null {
  if (values.length === 0) return null
  const first = values[0]!
  for (let i = 1; i < values.length; i++) {
    if (values[i] !== first) return null
  }
  return first
}

function ParagraphQuickFields({ blocks, index, dispatch }: {
  blocks: ParagraphBlock[]
  index?: number
  dispatch: Dispatch<EditorAction>
}) {
  const layouts = blocks.map(b => paragraphLayout(b, index))
  const change = (patch: VariantLayout): void =>
    dispatch({
      type: 'update-blocks',
      blockIds: blocks.map(b => b.id),
      update: b => b.type === 'paragraph' ? setParagraphLayout(b, patch, index) : b
    })
  return <QuickLayoutFields layouts={layouts} onChange={change} />
}

/**
 * 大纲多选后右键弹出的批量快捷操作窗口：全部修改与删除均可按 Ctrl+Z 一步撤销。
 * - 全为题目时提供题目完整批量版式、合并综合题、删除与复制/剪切/粘贴；
 * - 全为知识点时提供知识点批量版式、删除与复制/剪切/粘贴；
 * - 标题、综合题或混合选择也可统一修改两版的换页和留白。
 */
export function BatchQuestionQuickMenu({ blockIds, blocks, x, y, preset, dispatch, onClose, onDeleted, onCopy, onCut, onPaste }: BatchProps) {
  const clipboard = useBlockClipboard()
  const picked = collectBlocksByIds(blocks, blockIds)
  if (picked.length === 0) return null

  const targetIds = picked.map((b) => b.id)
  const allQuestions = picked.every((b): b is QuestionBlock => b.type === 'question')
  const allKnowledge = picked.every((b): b is KnowledgeBlock => b.type === 'knowledge')
  const allParagraph = picked.every((b): b is ParagraphBlock => b.type === 'paragraph')

  if (allQuestions) {
    const questions = picked
    const updateQuestions = (fn: (q: QuestionBlock) => QuestionBlock): void =>
      dispatch({
        type: 'update-blocks',
        blockIds: targetIds,
        update: (b) => (b.type === 'question' ? fn(b) : b)
      })
    const setLayout = (patch: Partial<QuestionLayout>): void =>
      updateQuestions((q) => ({ ...q, question: { ...q.question, layout: { ...q.question.layout, ...patch } } }))

    const commonGrade = commonValue(questions.map((q) => difficultyOf(q.question, preset).grade ?? ''))
    const withOptions = questions.filter((q) => q.question.options.length > 0)
    const commonCols = commonValue(withOptions.map((q) => q.question.layout.optionColumns))
    const commonKeep = commonValue(questions.map((q) => q.question.layout.keepTogether))

    return (
      <QuickPopover x={x} y={y} title={`已选 ${questions.length} 道题`} label="批量快捷操作" onClose={onClose}>
        <Row label="难度">
          <Choice
            value={commonGrade}
            options={[['', '无'], ...preset.difficulty.levels.map((l): [string, string] => [l.grade, `${l.grade} ${'★'.repeat(l.stars)}`])]}
            onChange={(g) => updateQuestions((q) => ({ ...q, question: { ...q.question, difficulty: g === '' ? undefined : g, stars: undefined } }))}
          />
        </Row>
        {withOptions.length > 0 && (
          <Row label="选项">
            <Choice<OptionColumns>
              value={commonCols}
              options={[
                ['auto', '自动'],
                [1, '每行 1 项'],
                [2, '2 项'],
                [4, '4 项']
              ]}
              onChange={(optionColumns) =>
                dispatch({
                  type: 'update-blocks',
                  blockIds: withOptions.map((q) => q.id),
                  update: (b) => (b.type === 'question' ? { ...b, question: { ...b.question, layout: { ...b.question.layout, optionColumns } } } : b)
                })
              }
            />
          </Row>
        )}
        <Row label="同页">
          <Choice<KeepTogether>
            value={commonKeep}
            options={[
              ['auto', '跟随版式设置'],
              ['always', '整题同页'],
              ['never', '允许跨页']
            ]}
            onChange={(keepTogether) => setLayout({ keepTogether })}
          />
        </Row>
        <VariantLayoutFields layouts={questions.map(q => q.question.layout)} onChange={setLayout} />
        <div className="quick-menu-actions">
          {questions.length >= 2 && (
            <button
              type="button"
              title="按大纲顺序合并成一道综合题；合并后可用 Ctrl+Z 撤销"
              onClick={() => {
                dispatch({ type: 'merge-to-composite', blockIds: targetIds })
                onDeleted?.()
                onClose()
              }}
            >
              合并成综合题
            </button>
          )}
          <button
            type="button"
            className="danger"
            title="删除后可用 Ctrl+Z 撤销"
            onClick={() => {
              dispatch({ type: 'delete-blocks', blockIds: targetIds })
              onDeleted?.()
              onClose()
            }}
          >
            删除这 {questions.length} 道题
          </button>
        </div>
        <BatchClipActions clipboardHas={clipboard !== null} onClose={onClose} onCopy={onCopy} onCut={onCut} onPaste={onPaste} />
      </QuickPopover>
    )
  }

  if (allKnowledge) {
    const knowledges = picked
    const setLayout = (patch: Partial<QuestionLayout>): void =>
      dispatch({
        type: 'update-blocks',
        blockIds: targetIds,
        update: (b) => (b.type === 'knowledge' ? { ...b, layout: { ...b.layout, ...patch } } : b)
      })
    const commonKeep = commonValue(knowledges.map((k) => k.layout.keepTogether))

    return (
      <QuickPopover x={x} y={y} title={`已选 ${knowledges.length} 个知识点`} label="批量快捷操作" onClose={onClose}>
        <Row label="同页">
          <Choice<KeepTogether>
            value={commonKeep}
            options={[
              ['auto', '跟随版式设置'],
              ['always', '整块同页'],
              ['never', '允许跨页']
            ]}
            onChange={(keepTogether) => setLayout({ keepTogether })}
          />
        </Row>
        <VariantLayoutFields layouts={knowledges.map(k => k.layout)} onChange={setLayout} />
        <div className="quick-menu-actions">
          <button
            type="button"
            title="批量转为正文段落（保留标题文字与插图，可用 Ctrl+Z 一步撤销）"
            onClick={() => {
              dispatch({ type: 'convert-blocks', blockIds: targetIds, target: 'paragraph' })
              onClose()
            }}
          >
            转为正文段落
          </button>
          <button
            type="button"
            className="danger"
            title="删除后可用 Ctrl+Z 撤销"
            onClick={() => {
              dispatch({ type: 'delete-blocks', blockIds: targetIds })
              onDeleted?.()
              onClose()
            }}
          >
            删除这 {knowledges.length} 个知识点
          </button>
        </div>
        <BatchClipActions clipboardHas={clipboard !== null} onClose={onClose} onCopy={onCopy} onCut={onCut} onPaste={onPaste} />
      </QuickPopover>
    )
  }

  if (allParagraph) {
    return (
      <QuickPopover x={x} y={y} title={`已选 ${picked.length} 段正文`} label="批量快捷操作" onClose={onClose}>
        <ParagraphQuickFields blocks={picked} dispatch={dispatch} />
        <div className="quick-menu-actions">
          <button
            type="button"
            title="批量转为知识点（保留格式、公式与表格，独立图片段转为插图，可用 Ctrl+Z 一步撤销）"
            onClick={() => {
              dispatch({ type: 'convert-blocks', blockIds: targetIds, target: 'knowledge' })
              onClose()
            }}
          >
            转为知识点
          </button>
          <button
            type="button"
            className="danger"
            title="删除后可用 Ctrl+Z 撤销"
            onClick={() => {
              dispatch({ type: 'delete-blocks', blockIds: targetIds })
              onDeleted?.()
              onClose()
            }}
          >
            删除这 {picked.length} 段正文
          </button>
        </div>
        <BatchClipActions clipboardHas={clipboard !== null} onClose={onClose} onCopy={onCopy} onCut={onCut} onPaste={onPaste} />
      </QuickPopover>
    )
  }

  const layouts = picked.map(b => {
    switch (b.type) {
      case 'question': return b.question.layout
      case 'knowledge':
      case 'composite': return b.layout
      case 'paragraph': return paragraphLayout(b)
      case 'title':
      case 'section':
      case 'topic': return b
      default: return null
    }
  })
  const changeLayout = (patch: VariantLayout) => dispatch({
    type: 'update-blocks',
    blockIds: targetIds,
    update: b => {
      switch (b.type) {
        case 'question': return { ...b, question: { ...b.question, layout: { ...b.question.layout, ...patch } } }
        case 'knowledge':
        case 'composite': return { ...b, layout: { ...b.layout, ...patch } }
        case 'paragraph': return setParagraphLayout(b, patch)
        case 'title':
        case 'section':
        case 'topic': return { ...b, ...patch }
        default: return b
      }
    }
  })
  return (
    <QuickPopover x={x} y={y} title={`已选 ${picked.length} 项内容`} label="批量快捷操作" onClose={onClose}>
      {layouts.every(l => l !== null) && <VariantLayoutFields layouts={layouts} onChange={changeLayout} />}
      <div className="quick-menu-actions">
        <button
          type="button"
          className="danger"
          title="删除后可用 Ctrl+Z 撤销"
          onClick={() => {
            dispatch({ type: 'delete-blocks', blockIds: targetIds })
            onDeleted?.()
            onClose()
          }}
        >
          删除这 {picked.length} 项
        </button>
      </div>
      <BatchClipActions clipboardHas={clipboard !== null} onClose={onClose} onCopy={onCopy} onCut={onCut} onPaste={onPaste} />
    </QuickPopover>
  )
}

function BatchClipActions({
  clipboardHas,
  onClose,
  onCopy,
  onCut,
  onPaste
}: {
  clipboardHas: boolean
  onClose: () => void
  onCopy?: () => void
  onCut?: () => void
  onPaste?: () => void
}) {
  const shortcuts = useShortcuts()
  if (onCopy === undefined && onCut === undefined && (!clipboardHas || onPaste === undefined)) return null
  return (
    <div className="quick-menu-actions quick-menu-actions--clip">
      {onCopy !== undefined && (
        <button
          type="button"
          title={`复制选中内容（${formatShortcutLabel(shortcuts.blockCopy)}），可跨学案粘贴`}
          onClick={() => {
            onCopy()
            onClose()
          }}
        >
          复制
        </button>
      )}
      {onCut !== undefined && (
        <button
          type="button"
          title={`剪切选中内容（${formatShortcutLabel(shortcuts.blockCut)}），粘贴后从原处移除`}
          onClick={() => {
            onCut()
            onClose()
          }}
        >
          剪切
        </button>
      )}
      {clipboardHas && onPaste !== undefined && (
        <button
          type="button"
          title={`粘贴到所选内容最后一项下方（${formatShortcutLabel(shortcuts.blockPaste)}）`}
          onClick={() => {
            onPaste()
            onClose()
          }}
        >
          粘贴
        </button>
      )}
    </div>
  )
}

function title(b: Block, number: string | undefined, paragraphIndex?: number): string {
  const cut = (s: string): string => (s.length > 18 ? `${s.slice(0, 18)}…` : s)
  switch (b.type) {
    case 'question':
      return `${number !== undefined ? `第 ${number.replace(/\.$/, '')} 题` : '题目'}　${cut(plainText(b.question.stem))}`
    case 'knowledge':
      return `知识点　${cut(b.title || plainText(b.content))}`
    case 'composite':
      return `综合题　${cut(b.title || plainText(b.background))}`
    case 'title':
      return `大标题　${cut(b.text)}`
    case 'section':
      return `栏目标题　${cut(b.text)}`
    case 'topic':
      return `题型分组　${cut(b.text)}`
    case 'worksheet':
      return `作业单　${cut(b.title)}`
    case 'toc':
      return `目录　${cut(b.title || '目录')}`
    case 'paragraph':
      if (paragraphIndex !== undefined && b.content.length > 1 && b.content[paragraphIndex]) {
        return `正文第 ${paragraphIndex + 1} 段　${cut(plainText(b.content[paragraphIndex]))}`
      }
      return `正文　${cut(plainText(b.content))}`
  }
}

/** 是否在预览中打开的快捷窗口里（字段名用拼贴字，赤黑主题下画成战斗指令的样子） */
const StageContext = createContext(false)

/** 预览菜单按 Row 分配左右列并绘制背景，中间的空列留给鼠标。 */
function QuickLayoutFields(props: ComponentProps<typeof VariantLayoutFields>) {
  const stage = useContext(StageContext)
  if (!stage) return <VariantLayoutFields {...props} />
  return (
    <Row label="版式">
      <VariantLayoutFields {...props} compact />
    </Row>
  )
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  const stage = useContext(StageContext)
  return (
    <div className="quick-menu-row">
      <span className="quick-menu-label">{stage ? <CollageText text={label} /> : label}</span>
      <div className="quick-menu-controls">{children}</div>
    </div>
  )
}

export function Choice<T extends string | number>({ value, options, onChange }: { value: T | null; options: Array<[T, string]>; onChange: (v: T) => void }) {
  return (
    <div className="segmented quick-menu-seg" role="radiogroup">
      {options.map(([v, label]) => (
        <button key={String(v)} type="button" role="radio" aria-checked={value === v} className={value === v ? 'is-active' : undefined} onClick={() => onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  )
}

/** 行数：− / + 按钮与输入框（0～40 行） */
export function Stepper({ label, name = `${label}留白`, value, onChange }: { label: string; name?: string; value: number; onChange: (v: number) => void }) {
  const set = (v: number): void => onChange(Math.max(0, Math.min(40, Math.round(v))))
  return (
    <span className="quick-menu-stepper">
      {label}
      <button type="button" aria-label={`${name}减少一行`} onClick={() => set(value - 1)} disabled={value <= 0}>
        −
      </button>
      <input
        type="number"
        min={0}
        max={40}
        aria-label={`${name}（行）`}
        value={value}
        onChange={(e) => {
          const v = Number(e.target.value)
          if (e.target.value !== '' && Number.isFinite(v)) set(v)
        }}
      />
      <button type="button" aria-label={`${name}增加一行`} disabled={value >= 40} onClick={() => set(value + 1)}>
        +
      </button>
      行
    </span>
  )
}

/**
 * 快捷窗口的外壳：在鼠标位置弹出，靠近窗口边缘时向内收；Esc、点窗口外、窗口失去焦点时关闭。
 */
export function QuickPopover({
  x,
  y,
  title,
  label,
  onClose,
  children,
  stage = false
}: {
  x: number
  y: number
  title: string
  label: string
  onClose: () => void
  children: ReactNode
  /** 从预览中打开：加 quick-menu--stage，“赤黑”主题下画成战斗指令式的菜单 */
  stage?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  usePanelExit(ref)
  const bodyRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: x, top: y })
  useLayoutEffect(() => {
    const el = ref.current
    if (el === null) return
    const body = bodyRef.current
    const display = body && getComputedStyle(body).display
    if (!body || display === 'contents') {
      // 常规主题保持原有的弹出坐标。
      const r = el.getBoundingClientRect()
      setPos({ left: Math.max(6, Math.min(x, window.innerWidth - r.width - 6)), top: Math.max(6, Math.min(y, window.innerHeight - r.height - 6)) })
      return
    }
    // 入场时外框仍在缩放。以布局尺寸定位，网格中心对准指针，内容增减后重新收进视口。
    const place = () => {
      const left = display === 'grid' ? x - body.offsetLeft - body.offsetWidth / 2 : x
      const top = display === 'grid' ? y - body.offsetTop - body.offsetHeight / 2 : y
      const next = {
        left: Math.max(10, Math.min(left, window.innerWidth - el.offsetWidth - 10)),
        top: Math.max(10, Math.min(top, window.innerHeight - el.offsetHeight - 10))
      }
      setPos(prev => prev.left === next.left && prev.top === next.top ? prev : next)
    }
    place()
    const resize = new ResizeObserver(place)
    resize.observe(el)
    return () => resize.disconnect()
  }, [x, y, title, stage])
  useEffect(() => {
    const onDown = (e: MouseEvent): void => {
      if (ref.current !== null && !ref.current.contains(e.target as Node)) onClose()
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('mousedown', onDown, true)
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('resize', onClose)
    window.addEventListener('blur', onClose)
    return () => {
      document.removeEventListener('mousedown', onDown, true)
      document.removeEventListener('keydown', onKey, true)
      window.removeEventListener('resize', onClose)
      window.removeEventListener('blur', onClose)
    }
  }, [onClose])
  return (
    <div ref={ref} className={stage ? 'quick-menu quick-menu--stage' : 'quick-menu'} role="dialog" aria-label={label} style={{ left: pos.left, top: pos.top }}>
      <div className="quick-menu-head">
        <span className="quick-menu-title">{title}</span>
        <button type="button" className="icon-button" aria-label="关闭" onClick={onClose}>
          ×
        </button>
      </div>
      {/* 常规样式下这一层不参与排版（display: contents）；战斗指令式菜单把它排成围绕鼠标位置的两列 */}
      <div ref={bodyRef} className="quick-menu-body">
        <StageContext.Provider value={stage}>{children}</StageContext.Provider>
      </div>
    </div>
  )
}
