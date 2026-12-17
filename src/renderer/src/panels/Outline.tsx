/**
 * 大纲：按顺序列出全部内容块，用于定位、选择和调整顺序。
 */
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type Dispatch, type MouseEvent as ReactMouseEvent } from 'react'
import { useOutlineDrag } from './useOutlineDrag'
import {
  computeOutlineFoldState,
  findAncestorFoldIds,
  isOutlineFoldableType,
  toggleFoldId
} from './outline-folding'
import { collectBlocksByIds } from '@core/model/block-clipboard'
import { plainText } from '@core/model/factory'
import { findSubQuestion, subQuestionNumber } from '@core/model/sub-questions'
import type { Block, QuestionBlock } from '@core/model/types'
import { difficultyOf, type FormatPreset } from '@core/presets'
import { HEADER_SELECTION, LAYOUT_SELECTION, type EditorAction } from '../state/store'
import { CollageText } from '../theme/CollageText'

interface Props {
  blocks: Block[]
  /** 题目块 ID → 题号，取自 DocIR，保证与预览一致 */
  questionNumbers: ReadonlyMap<string, string>
  selectedBlockId: string | null
  /** 多选状态下已选中的内容块 ID 列表 */
  selectedQuestionIds?: readonly string[]
  /** 待剪切虚化展示的块 ID 集合 */
  cutBlockIds?: ReadonlySet<string>
  dispatch: Dispatch<EditorAction>
  /** 格式预设：等级与星级的对应 */
  preset: FormatPreset
  /** 多选点击（支持 Shift 区间与 Ctrl/Cmd 切换） */
  onSelectQuestion?: (blockId: string, mod: { shift: boolean; toggle: boolean }) => void
  /** 清空大纲多选 */
  onClearMultiSelect?: () => void
  /** 右键内容：弹出快捷版式窗口 */
  onBlockMenu?: (blockId: string, x: number, y: number) => void
  /** 右键已多选的内容：弹出批量操作窗口 */
  onBatchQuestionMenu?: (blockIds: string[], x: number, y: number) => void
  /** 打开“批量处理插图” */
  onOpenFigureBatch?: () => void
  /** 打开“组卷网搜题 / Word 回填解析” */
  onOpenZujuanSearch?: () => void
  /** 打开“AI 补写解析” */
  onOpenAnalysisAssist?: () => void
  /** 打开“提取独立作业册” */
  onOpenExtractHomework?: () => void
  /** 打开“提取知识梳理 / 知识点” */
  onOpenExtractKnowledge?: () => void
  /** 点击了某项（已选中时再点也会请求）：预览滚动到它（老师手动翻页后再点能翻回去） */
  onReveal?: (blockId: string) => void
}

const SETTINGS_COLLAPSED_KEY = 'editor.outlineSettingsCollapsed'

function outlineDepth(depth: number): CSSProperties {
  return { '--outline-depth': depth } as CSSProperties
}

function QuestionNumber({ label }: { label: string | undefined }) {
  // 仅大纲的题号框省去末尾分隔符，保留题号前缀和内部编号。
  const number = label?.replace(/[．.、\s]+$/, '')
  return <span className="outline-no" aria-label={number ? `题号 ${number}` : undefined}>{number}</span>
}

function loadSettingsCollapsed(): boolean {
  try {
    const raw = localStorage.getItem(SETTINGS_COLLAPSED_KEY)
    return raw === '0' ? false : true
  } catch {
    return true
  }
}

export function Outline({
  blocks,
  questionNumbers,
  selectedBlockId,
  selectedQuestionIds = [],
  cutBlockIds,
  dispatch,
  preset,
  onSelectQuestion,
  onClearMultiSelect,
  onBlockMenu,
  onBatchQuestionMenu,
  onOpenFigureBatch,
  onOpenZujuanSearch,
  onOpenAnalysisAssist,
  onOpenExtractHomework,
  onOpenExtractKnowledge,
  onReveal
}: Props) {
  const multiSet = selectedQuestionIds.length > 1 ? new Set(selectedQuestionIds) : null
  const effectiveMulti = multiSet !== null ? collectBlocksByIds(blocks, selectedQuestionIds) : []
  const menu = (id: string) => (e: ReactMouseEvent): void => {
    if (multiSet !== null && multiSet.has(id) && onBatchQuestionMenu !== undefined) {
      e.preventDefault()
      onBatchQuestionMenu([...selectedQuestionIds], e.clientX, e.clientY)
      return
    }
    if (onBlockMenu === undefined) return
    e.preventDefault()
    onClearMultiSelect?.()
    dispatch({ type: 'select', blockId: id })
    onBlockMenu(id, e.clientX, e.clientY)
  }
  // 上移、下移：附属小问在所属大题内移动；综合题小题在综合题内移动；顶层块在顶层移动
  const subLoc = findSubQuestion(blocks, selectedBlockId)
  const parent = subLoc !== null ? null : blocks.find((b) => b.type === 'composite' && b.items.some((it) => it.id === selectedBlockId))
  const siblings: Array<{ id: string }> =
    subLoc !== null ? subLoc.parent.question.subQuestions : parent?.type === 'composite' ? parent.items : blocks
  const selectedIndex = siblings.findIndex((b) => b.id === selectedBlockId)
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set())
  const [settingsCollapsed, setSettingsCollapsed] = useState<boolean>(loadSettingsCollapsed)
  const settingsPanelId = useId()
  const hasFixedSelection = selectedBlockId === HEADER_SELECTION || selectedBlockId === LAYOUT_SELECTION
  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_COLLAPSED_KEY, settingsCollapsed ? '1' : '0')
    } catch {
      // 存储不可用时仅不持久化，不影响当前会话切换
    }
  }, [settingsCollapsed])
  const fold = useMemo(() => computeOutlineFoldState(blocks, collapsedIds), [blocks, collapsedIds])
  const blocksRef = useRef(blocks)
  blocksRef.current = blocks
  useEffect(() => {
    if (selectedBlockId === null) return
    const ancestors = findAncestorFoldIds(blocksRef.current, selectedBlockId)
    if (ancestors.length === 0) return
    setCollapsedIds((prev) => {
      if (!ancestors.some((id) => prev.has(id))) return prev
      const next = new Set(prev)
      for (const id of ancestors) next.delete(id)
      return next
    })
  }, [selectedBlockId])
  const listRef = useRef<HTMLOListElement>(null)
  const { drag, onItemPointerDown, consumeClick } = useOutlineDrag(
    listRef,
    (blockId, target, isQuestion) =>
      // 题目可进出综合题；其他内容只在顶层移动
      isQuestion ? dispatch({ type: 'move-question-at', blockId, drop: target }) : target.kind === 'top' && dispatch({ type: 'move-block-to', blockId, toIndex: target.index }),
    onClearMultiSelect
  )

  return (
    <nav className="panel outline" aria-label="大纲">
      <h2 className={`panel-title panel-title--outline${settingsCollapsed ? ' is-collapsed' : ''}`}>
        <button
          type="button"
          className={`outline-title-btn${settingsCollapsed ? ' is-collapsed' : ''}${settingsCollapsed && hasFixedSelection ? ' is-active' : ''}`}
          aria-expanded={!settingsCollapsed}
          aria-controls={settingsPanelId}
          title={settingsCollapsed ? '点击展开页眉、版式与批量工具选项' : '点击收纳页眉、版式与批量工具选项'}
          onClick={() => setSettingsCollapsed((prev) => !prev)}
        >
          <CollageText text="大纲" />
          <span className="outline-title-caret" aria-hidden="true">
            {settingsCollapsed ? '▸' : '▾'}
          </span>
        </button>
      </h2>
      {!settingsCollapsed && (
        <div id={settingsPanelId} className="outline-fixed">
          <button
            type="button"
            className={`outline-item outline-item--header${selectedBlockId === HEADER_SELECTION ? ' is-selected' : ''}`}
            onClick={() => {
              onClearMultiSelect?.()
              dispatch({ type: 'select', blockId: HEADER_SELECTION })
            }}
          >
            <span className="outline-text">页眉与水印</span>
          </button>
          <button
            type="button"
            className={`outline-item outline-item--header${selectedBlockId === LAYOUT_SELECTION ? ' is-selected' : ''}`}
            onClick={() => {
              onClearMultiSelect?.()
              dispatch({ type: 'select', blockId: LAYOUT_SELECTION })
            }}
          >
            <span className="outline-text">版式设置</span>
          </button>
          {onOpenFigureBatch !== undefined && (
            <button type="button" className="outline-item outline-item--header" onClick={onOpenFigureBatch} title="勾选多张插图，一起变清晰或交给 AI 重绘">
              <span className="outline-text">批量处理插图…</span>
            </button>
          )}
          {onOpenZujuanSearch !== undefined && (
            <button type="button" className="outline-item outline-item--header" onClick={onOpenZujuanSearch} title="勾选题目交给 AI 去组卷网加入试题篮，并从组卷网 Word 回填解析与来源">
              <span className="outline-text">组卷网搜题 / 回填…</span>
            </button>
          )}
          {onOpenAnalysisAssist !== undefined && (
            <button type="button" className="outline-item outline-item--header" onClick={onOpenAnalysisAssist} title="勾选缺解析题目交给 AI 补写带公式的【解析】">
              <span className="outline-text">AI 补写解析…</span>
            </button>
          )}
          {onOpenExtractHomework !== undefined && (
            <button type="button" className="outline-item outline-item--header" onClick={onOpenExtractHomework} title="按作业单 / 课后练习等小标题提取成一本独立作业册">
              <span className="outline-text">提取独立作业册…</span>
            </button>
          )}
          {onOpenExtractKnowledge !== undefined && (
            <button type="button" className="outline-item outline-item--header" onClick={onOpenExtractKnowledge} title="按知识梳理 / 知识点等小标题提取成独立知识点文档">
              <span className="outline-text">提取知识梳理…</span>
            </button>
          )}
        </div>
      )}
      {blocks.length === 0 ? (
        <p className="panel-empty">还没有内容。用顶栏的“导入题目 ▾”“导入知识点 ▾”从 Word 文档或图片导入，或用“添加 ▾”新建。</p>
      ) : (
        <ol className="outline-list" ref={listRef} data-total-top={blocks.length}>
          {blocks.flatMap((block, topIndex) => {
            if (fold.hiddenTopIds.has(block.id)) return []
            const depth = fold.headingDepth.get(block.id) ?? 0
            const isQ = block.type === 'question'
            const isMultiItem = multiSet?.has(block.id) ?? false
            const isSel = block.id === selectedBlockId || isMultiItem
            const label = describe(block)
            const foldable = isOutlineFoldableType(block)
            const hasChildren = foldable && fold.canFold.has(block.id)
            const isCollapsed = hasChildren && collapsedIds.has(block.id)
            const count = fold.childCounts.get(block.id) ?? 0
            const mainClick = (e: ReactMouseEvent<HTMLButtonElement>): void => {
              if (consumeClick()) return
              if (onSelectQuestion !== undefined) {
                onSelectQuestion(block.id, { shift: e.shiftKey, toggle: e.ctrlKey || e.metaKey })
              } else {
                onClearMultiSelect?.()
                dispatch({ type: 'select', blockId: block.id })
                onReveal?.(block.id)
              }
            }
            const showNested = block.type === 'composite' && !fold.hiddenCompositeItems.has(block.id)
            const renderSubQuestions = (qBlock: QuestionBlock, subDepth: number) =>
              qBlock.question.subQuestions.length === 0 || fold.hiddenSubQuestions.has(qBlock.id)
                ? []
                : qBlock.question.subQuestions.map((sq, sqIdx) => {
                    const isSubSel = sq.id === selectedBlockId
                    const isSubCut = cutBlockIds?.has(qBlock.id) === true
                    const subText = summary(plainText(sq.content)) || ((sq.options?.length ?? 0) > 0 ? '（选择题小问）' : '（空小问）')
                    const badge = [
                      (sq.options?.length ?? 0) > 0 ? `${sq.options!.length}选` : '',
                      (sq.figures?.length ?? 0) > 0 ? `${sq.figures!.length}图` : ''
                    ]
                      .filter(Boolean)
                      .join('·')
                    return (
                      <li
                        key={sq.id}
                        style={outlineDepth(subDepth)}
                        data-sub-question-id={sq.id}
                        className={[
                          'outline-subquestion',
                          drag?.blockId === qBlock.id ? 'is-dragging' : '',
                          isSubCut ? 'is-cut' : ''
                        ]
                          .filter(Boolean)
                          .join(' ')}
                      >
                        <button
                          type="button"
                          className={`outline-item outline-item--subquestion${isSubSel ? ' is-selected' : ''}`}
                          title="点击选中编辑小问内容、选项与插图；右键打开小问快捷菜单"
                          onContextMenu={menu(sq.id)}
                          onClick={() => {
                            onClearMultiSelect?.()
                            dispatch({ type: 'select', blockId: sq.id })
                            onReveal?.(sq.id)
                          }}
                        >
                          <span className="outline-no">({subQuestionNumber(qBlock.question, sqIdx)})</span>
                          <span className="outline-text">{subText}</span>
                          {badge !== '' && <span className="outline-fold-count">{badge}</span>}
                        </button>
                      </li>
                    )
                  })
            return [
              <li
                key={block.id}
                style={outlineDepth(depth)}
                data-drag-id={block.id}
                data-top-index={topIndex}
                {...(block.type === 'composite' ? { 'data-composite-id': block.id, 'data-item-count': block.items.length } : {})}
                className={[drag?.blockId === block.id ? 'is-dragging' : '', cutBlockIds?.has(block.id) ? 'is-cut' : ''].filter(Boolean).join(' ') || undefined}
              >
                {foldable ? (
                  <div
                    className={`outline-item outline-item--${block.type} outline-item--foldable${isSel ? ' is-selected' : ''}${isMultiItem ? ' is-multi-selected' : ''}${isCollapsed ? ' is-collapsed' : ''}`}
                    onContextMenu={menu(block.id)}
                  >
                    <button
                      type="button"
                      className="outline-toggle"
                      disabled={!hasChildren}
                      aria-expanded={hasChildren ? !isCollapsed : undefined}
                      aria-label={hasChildren ? (isCollapsed ? `展开“${label}”` : `收起“${label}”`) : undefined}
                      title={hasChildren ? (isCollapsed ? '展开' : '收起') : undefined}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation()
                        if (hasChildren) setCollapsedIds((prev) => toggleFoldId(prev, block.id))
                      }}
                    >
                      {hasChildren ? (isCollapsed ? '▸' : '▾') : ''}
                    </button>
                    <button
                      type="button"
                      className="outline-main"
                      title="点击选中（支持 Shift 连选、Ctrl 多选）；长按拖动调整顺序；右键快捷或批量操作"
                      onPointerDown={(e) => onItemPointerDown(e, block.id, label, isQ)}
                      onMouseDown={(e) => {
                        if (e.shiftKey) e.preventDefault()
                      }}
                      onClick={mainClick}
                    >
                      {isQ && <QuestionNumber label={questionNumbers.get(block.id)} />}
                      <span className="outline-text">{label}</span>
                      {isQ && <Difficulty {...difficultyOf(block.question, preset)} />}
                      {(block.type === 'section' || block.type === 'paragraph') && block.onlyIn !== undefined && (
                        <span className="outline-fold-count" title={block.onlyIn === 'teacher' ? '仅在教案中显示' : '仅在学案中显示'}>
                          {block.onlyIn === 'teacher' ? '仅教案' : '仅学案'}
                        </span>
                      )}
                      {isCollapsed && count > 0 && (
                        <span className="outline-fold-count" title={`已收起 ${count} 项`}>
                          {count}
                        </span>
                      )}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className={`outline-item outline-item--${block.type}${isSel ? ' is-selected' : ''}${isMultiItem ? ' is-multi-selected' : ''}`}
                    title="点击选中（支持 Shift 连选、Ctrl 多选）；长按拖动调整顺序；右键快捷或批量操作"
                    onPointerDown={(e) => onItemPointerDown(e, block.id, label, isQ)}
                    onMouseDown={(e) => {
                      if (e.shiftKey) e.preventDefault()
                    }}
                    onContextMenu={menu(block.id)}
                    onClick={mainClick}
                  >
                    {isQ && <QuestionNumber label={questionNumbers.get(block.id)} />}
                    <span className="outline-text">{label}</span>
                    {block.type === 'paragraph' && block.onlyIn !== undefined && (
                      <span className="outline-fold-count" title={block.onlyIn === 'teacher' ? '仅在教案中显示' : '仅在学案中显示'}>
                        {block.onlyIn === 'teacher' ? '仅教案' : '仅学案'}
                      </span>
                    )}
                    {isQ && <Difficulty {...difficultyOf(block.question, preset)} />}
                  </button>
                )}
              </li>,
              ...(block.type === 'question' ? renderSubQuestions(block, depth + 1) : []),
              // 综合题的小题：缩进列在综合题之下；拖综合题时一起移动，也可单独拖进拖出
              ...(showNested
                ? block.items.flatMap((item, itemIndex) => {
                    const isSubMulti = multiSet?.has(item.id) ?? false
                    const isSubSel = item.id === selectedBlockId || isSubMulti
                    const itemSubs = item.question.subQuestions.length > 0
                    const itemFolded = itemSubs && collapsedIds.has(item.id)
                    const itemCount = fold.childCounts.get(item.id) ?? 0
                    const itemLabel = describe(item)
                    return [
                      <li
                        key={item.id}
                        style={outlineDepth(depth + 1)}
                        data-drag-id={item.id}
                        data-parent-id={block.id}
                        data-item-index={itemIndex}
                        className={[
                          'outline-nested',
                          drag?.blockId === block.id || drag?.blockId === item.id ? 'is-dragging' : '',
                          cutBlockIds?.has(item.id) || cutBlockIds?.has(block.id) ? 'is-cut' : ''
                        ]
                          .filter(Boolean)
                          .join(' ')}
                      >
                        {itemSubs ? (
                          <div
                            className={`outline-item outline-item--question outline-item--nested outline-item--foldable${isSubSel ? ' is-selected' : ''}${isSubMulti ? ' is-multi-selected' : ''}${itemFolded ? ' is-collapsed' : ''}`}
                            onContextMenu={menu(item.id)}
                          >
                            <button
                              type="button"
                              className="outline-toggle"
                              aria-expanded={!itemFolded}
                              aria-label={itemFolded ? `展开“${itemLabel}”` : `收起“${itemLabel}”`}
                              title={itemFolded ? '展开' : '收起'}
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation()
                                setCollapsedIds((prev) => toggleFoldId(prev, item.id))
                              }}
                            >
                              {itemFolded ? '▸' : '▾'}
                            </button>
                            <button
                              type="button"
                              className="outline-main"
                              title="点击选中（支持 Shift 连选、Ctrl 多选）；长按拖动可移出或移进综合题；右键快捷或批量操作"
                              onPointerDown={(e) => onItemPointerDown(e, item.id, itemLabel, true)}
                              onMouseDown={(e) => {
                                if (e.shiftKey) e.preventDefault()
                              }}
                              onClick={(e) => {
                                if (consumeClick()) return
                                if (onSelectQuestion !== undefined) {
                                  onSelectQuestion(item.id, { shift: e.shiftKey, toggle: e.ctrlKey || e.metaKey })
                                } else {
                                  dispatch({ type: 'select', blockId: item.id })
                                  onReveal?.(item.id)
                                }
                              }}
                            >
                              <QuestionNumber label={questionNumbers.get(item.id)} />
                              <span className="outline-text">{itemLabel}</span>
                              <Difficulty {...difficultyOf(item.question, preset)} />
                              {itemFolded && itemCount > 0 && (
                                <span className="outline-fold-count" title={`已收起 ${itemCount} 项`}>
                                  {itemCount}
                                </span>
                              )}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className={`outline-item outline-item--question outline-item--nested${isSubSel ? ' is-selected' : ''}${isSubMulti ? ' is-multi-selected' : ''}`}
                            title="点击选中（支持 Shift 连选、Ctrl 多选）；长按拖动可移出或移进综合题；右键快捷或批量操作"
                            onPointerDown={(e) => onItemPointerDown(e, item.id, itemLabel, true)}
                            onMouseDown={(e) => {
                              if (e.shiftKey) e.preventDefault()
                            }}
                            onContextMenu={menu(item.id)}
                            onClick={(e) => {
                              if (consumeClick()) return
                              if (onSelectQuestion !== undefined) {
                                onSelectQuestion(item.id, { shift: e.shiftKey, toggle: e.ctrlKey || e.metaKey })
                              } else {
                                dispatch({ type: 'select', blockId: item.id })
                                onReveal?.(item.id)
                              }
                            }}
                          >
                            <QuestionNumber label={questionNumbers.get(item.id)} />
                            <span className="outline-text">{itemLabel}</span>
                            <Difficulty {...difficultyOf(item.question, preset)} />
                          </button>
                        )}
                      </li>,
                      ...renderSubQuestions(item, depth + 2)
                    ]
                  })
                : [])
            ]
          })}
          {drag !== null && <div className={drag.nested ? 'outline-drop-line is-nested' : 'outline-drop-line'} style={{ top: `${drag.lineTop}px` }} aria-hidden="true" />}
        </ol>
      )}
      {drag !== null && (
        <div className="outline-ghost" style={{ left: drag.ghostX + 12, top: drag.ghostY - 12 }} aria-hidden="true">
          {(() => {
            const no = questionNumbers.get(drag.blockId)
            return `${no !== undefined ? `${no} ` : ''}${drag.label}`
          })()}
        </div>
      )}
      <p className="visually-hidden" role="status" aria-live="polite">
        {drag !== null ? `正在移动“${drag.label}”，松开放到插入线处${drag.nested ? '（放进综合题）' : ''}，按 Esc 取消` : ''}
      </p>

      <div className="outline-actions">
        {multiSet !== null && (
          <span className="outline-multi-hint">
            已选 {effectiveMulti.length} {effectiveMulti.every((b) => b.type === 'question') ? '题' : '项'}
          </span>
        )}
        <button
          type="button"
          disabled={multiSet !== null || selectedIndex <= 0}
          onClick={() => selectedBlockId && dispatch({ type: 'move-block', blockId: selectedBlockId, delta: -1 })}
        >
          上移
        </button>
        <button
          type="button"
          disabled={multiSet !== null || selectedIndex === -1 || selectedIndex >= siblings.length - 1}
          onClick={() => selectedBlockId && dispatch({ type: 'move-block', blockId: selectedBlockId, delta: 1 })}
        >
          下移
        </button>
        {multiSet !== null && onBatchQuestionMenu !== undefined && (
          <button
            type="button"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect()
              onBatchQuestionMenu([...selectedQuestionIds], r.left, r.top)
            }}
          >
            批量操作
          </button>
        )}
        <button
          type="button"
          className="danger"
          disabled={multiSet === null && selectedIndex === -1}
          onClick={() => {
            if (multiSet !== null) {
              dispatch({ type: 'delete-blocks', blockIds: effectiveMulti.map((b) => b.id) })
              onClearMultiSelect?.()
            } else if (selectedBlockId) {
              dispatch({ type: 'delete-block', blockId: selectedBlockId })
            }
          }}
        >
          删除
        </button>
      </div>
    </nav>
  )
}

/** 大纲中的摘要：公式（$…$ 与 [公式]）显示为“…”，图片显示为“[图]” */
function summary(text: string): string {
  return text
    .replace(/\$[^$]*\$/g, '…')
    .replace(/\[公式\]/g, '…')
    .replace(/\s+/g, ' ')
    .slice(0, 40)
}

/** 大纲中的难度：等级与星级，便于浏览 */
function Difficulty({ grade, stars, label: name }: { grade?: string; stars?: number; label?: string }) {
  if ((grade === undefined || grade === '') && stars === undefined) return null
  const label = [grade !== undefined && grade !== '' ? `难度 ${grade}` : '', stars !== undefined ? `${stars} 星` : '', name ?? ''].filter(Boolean).join('，')
  return (
    <span className="outline-difficulty" title={label} aria-label={label}>
      {grade !== undefined && grade !== '' && <span className="outline-grade">{grade}</span>}
      {stars !== undefined && <span className="outline-stars">{'★'.repeat(stars)}</span>}
    </span>
  )
}

function describe(block: Block): string {
  switch (block.type) {
    case 'title':
    case 'section':
    case 'topic':
      return block.text || '（无标题）'
    case 'paragraph':
      return summary(plainText(block.content)) || '（空段落）'
    case 'question':
      return summary(plainText(block.question.stem)) || '（空题目）'
    case 'knowledge':
      return block.title.trim() || summary(plainText(block.content)) || '（知识点）'
    case 'composite':
      return `综合题　${block.title.trim() || summary(plainText(block.background)) || ''}`.trim()
    case 'worksheet':
      return block.title.trim() || '作业单'
    case 'toc':
      return block.title.trim() || '目录'
  }
}
