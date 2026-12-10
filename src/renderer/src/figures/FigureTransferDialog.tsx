/**
 * 转移插图对话框：当图片识别或导入把某张图放错题目 / 放错位置（题图、答案、解析、选择题选项）时，
 * 一键或按下拉与分段按钮将它移到目标题目 / 知识点 / 综合题及其对应分组或选项（一步 Ctrl+Z 撤销）。
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { FigureListName } from '@core/document/ir'
import {
  listFigureTargets,
  type FigureTargetBlock,
  type TransferImageSource,
  type TransferImageTarget
} from '@core/model/figure-lists'
import type { Asset, Block } from '@core/model/types'
import { useAssetUrls } from '../preview/assets'

interface Props {
  blocks: Block[]
  assets: Record<string, Asset>
  questionNumbers: ReadonlyMap<string, string>
  from: TransferImageSource
  assetId: string
  sourceLabel: string
  onConfirm: (to: TransferImageTarget) => void
  onClose: () => void
}

type TargetMode = 'body' | 'answer' | 'analysis' | 'option'

const listToMode = (list: FigureListName | undefined): TargetMode =>
  list === 'answer' ? 'answer' : list === 'analysis' ? 'analysis' : 'body'

const modeToList = (mode: Exclude<TargetMode, 'option'>): FigureListName | undefined =>
  mode === 'body' ? undefined : mode

function defaultListFor(target: FigureTargetBlock, preferred: FigureListName | undefined): FigureListName | undefined {
  if (target.lists.some((item) => item.list === preferred)) return preferred
  return target.lists[0]?.list
}

const targetKey = (t: Pick<FigureTargetBlock, 'blockId' | 'subQuestionId'>): string =>
  t.subQuestionId !== undefined ? `${t.blockId}:${t.subQuestionId}` : t.blockId

const sourceTargetKey = (ref: { blockId: string; subQuestionId?: string }): string =>
  ref.subQuestionId !== undefined ? `${ref.blockId}:${ref.subQuestionId}` : ref.blockId

function firstOtherOptionIndex(target: FigureTargetBlock, from: TransferImageSource, current: number): number {
  if (target.options.length === 0) return 0
  if (from.kind === 'option' && targetKey(target) === sourceTargetKey(from.ref) && current === from.ref.option) {
    const other = target.options.find((o) => o.optionIndex !== from.ref.option)
    if (other !== undefined) return other.optionIndex
  }
  return Math.min(current, target.options.length - 1)
}

function initialSelection(
  targets: FigureTargetBlock[],
  from: TransferImageSource
): { key: string; mode: TargetMode; optionIndex: number } {
  const fromKey = sourceTargetKey(from.ref)
  const current = targets.find((t) => targetKey(t) === fromKey) ?? targets[0]
  if (current !== undefined) {
    if (from.kind === 'figure') {
      const otherList = current.lists.find((item) => item.list !== from.ref.list)
      if (otherList !== undefined) return { key: targetKey(current), mode: listToMode(otherList.list), optionIndex: 0 }
      if (current.options.length > 0) return { key: targetKey(current), mode: 'option', optionIndex: 0 }
      return { key: targetKey(current), mode: listToMode(current.lists[0]?.list), optionIndex: 0 }
    }
    return { key: targetKey(current), mode: listToMode(current.lists[0]?.list), optionIndex: 0 }
  }
  return {
    key: fromKey,
    mode: from.kind === 'option' ? 'option' : listToMode(from.ref.list),
    optionIndex: from.kind === 'option' ? from.ref.option : 0
  }
}

export function FigureTransferDialog({ blocks, assets, questionNumbers, from, assetId, sourceLabel, onConfirm, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const urls = useAssetUrls(assets)
  const targets = useMemo(() => listFigureTargets(blocks, questionNumbers), [blocks, questionNumbers])

  const initial = useMemo(() => initialSelection(targets, from), [targets, from])
  const [selectedKey, setSelectedKey] = useState<string>(initial.key)
  const [targetMode, setTargetMode] = useState<TargetMode>(initial.mode)
  const [targetOptionIndex, setTargetOptionIndex] = useState<number>(initial.optionIndex)

  useEffect(() => {
    const el = dialogRef.current
    if (el !== null && !el.open) el.showModal()
  }, [])

  useEffect(() => {
    setSelectedKey(initial.key)
    setTargetMode(initial.mode)
    setTargetOptionIndex(initial.optionIndex)
  }, [initial])

  const fromKey = sourceTargetKey(from.ref)
  const currentIdx = targets.findIndex((t) => targetKey(t) === fromKey)
  const prevTarget = currentIdx > 0 ? targets[currentIdx - 1] : undefined
  const nextTarget = currentIdx >= 0 && currentIdx < targets.length - 1 ? targets[currentIdx + 1] : undefined
  const selectedTarget = targets.find((t) => targetKey(t) === selectedKey) ?? targets[0]

  const effectiveMode: TargetMode =
    selectedTarget === undefined
      ? targetMode
      : targetMode === 'option'
        ? selectedTarget.options.length > 0
          ? 'option'
          : listToMode(selectedTarget.lists[0]?.list)
        : selectedTarget.lists.some((item) => listToMode(item.list) === targetMode)
          ? targetMode
          : listToMode(selectedTarget.lists[0]?.list)

  const selectedOption =
    effectiveMode === 'option' && selectedTarget !== undefined && selectedTarget.options.length > 0
      ? selectedTarget.options[Math.min(targetOptionIndex, selectedTarget.options.length - 1)]
      : undefined

  const isSameSlot =
    selectedTarget !== undefined &&
    targetKey(selectedTarget) === fromKey &&
    ((from.kind === 'figure' && effectiveMode !== 'option' && modeToList(effectiveMode) === from.ref.list) ||
      (from.kind === 'option' && effectiveMode === 'option' && selectedOption?.optionIndex === from.ref.option))

  const thumbUrl = urls.get(assetId)

  const handleSelectBlock = (nextKey: string) => {
    setSelectedKey(nextKey)
    const found = targets.find((t) => targetKey(t) === nextKey)
    if (found === undefined) return
    let nextMode: TargetMode = effectiveMode
    if (nextMode === 'option') {
      if (found.options.length === 0) nextMode = listToMode(found.lists[0]?.list)
    } else if (!found.lists.some((item) => listToMode(item.list) === nextMode)) {
      nextMode = listToMode(found.lists[0]?.list)
    }
    setTargetMode(nextMode)
    if (nextMode === 'option') {
      setTargetOptionIndex((cur) => firstOtherOptionIndex(found, from, cur))
    }
  }

  const handleSelectMode = (mode: TargetMode) => {
    setTargetMode(mode)
    if (mode === 'option' && selectedTarget !== undefined) {
      setTargetOptionIndex((cur) => firstOtherOptionIndex(selectedTarget, from, cur))
    }
  }

  const quickMove = (target: FigureTargetBlock) => {
    const preferred = from.kind === 'figure' ? from.ref.list : undefined
    onConfirm({
      kind: 'figure',
      blockId: target.blockId,
      ...(target.subQuestionId !== undefined ? { subQuestionId: target.subQuestionId } : {}),
      list: defaultListFor(target, preferred)
    })
  }

  return (
    <dialog
      ref={dialogRef}
      className="dialog figure-transfer"
      aria-labelledby="figure-transfer-title"
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return
        e.preventDefault()
        onClose()
      }}
    >
      <h2 id="figure-transfer-title">转移插图</h2>

      <div className="figure-transfer-preview">
        <div className="figure-transfer-thumb">
          {thumbUrl !== undefined ? <img src={thumbUrl} alt={sourceLabel} /> : <span>无预览</span>}
        </div>
        <div className="figure-transfer-meta">
          <div className="figure-transfer-current-label">当前位置</div>
          <div className="figure-transfer-current">{sourceLabel}</div>
        </div>
      </div>

      {(prevTarget !== undefined || nextTarget !== undefined) && (
        <div className="figure-transfer-quick">
          <button
            type="button"
            disabled={prevTarget === undefined}
            title={prevTarget !== undefined ? `直接移到 ${prevTarget.label}` : '没有上一个内容块'}
            onClick={() => prevTarget !== undefined && quickMove(prevTarget)}
          >
            ← 移到{prevTarget?.kind === 'question' ? '上一题' : '上一项'}
          </button>
          <button
            type="button"
            disabled={nextTarget === undefined}
            title={nextTarget !== undefined ? `直接移到 ${nextTarget.label}` : '没有下一个内容块'}
            onClick={() => nextTarget !== undefined && quickMove(nextTarget)}
          >
            移到{nextTarget?.kind === 'question' ? '下一题' : '下一项'} →
          </button>
        </div>
      )}

      <div className="figure-transfer-form">
        <label className="figure-transfer-field">
          <span>目标内容块</span>
          <select value={selectedTarget !== undefined ? targetKey(selectedTarget) : ''} onChange={(e) => handleSelectBlock(e.target.value)}>
            {targets.map((t) => {
              const tk = targetKey(t)
              return (
                <option key={tk} value={tk}>
                  {t.label}
                  {tk === fromKey ? '（当前）' : ''}
                </option>
              )
            })}
          </select>
        </label>

        {selectedTarget !== undefined && (
          <div className="figure-transfer-field">
            <span>目标位置</span>
            <div className="segmented" role="radiogroup" aria-label="目标位置">
              {selectedTarget.lists.map((item) => {
                const mode = listToMode(item.list)
                const active = effectiveMode === mode
                return (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={active ? 'is-active' : undefined}
                    onClick={() => handleSelectMode(mode)}
                  >
                    {item.label}
                  </button>
                )
              })}
              {selectedTarget.options.length > 0 && (
                <button
                  type="button"
                  role="radio"
                  aria-checked={effectiveMode === 'option'}
                  className={effectiveMode === 'option' ? 'is-active' : undefined}
                  onClick={() => handleSelectMode('option')}
                >
                  选项
                </button>
              )}
            </div>
          </div>
        )}

        {selectedTarget !== undefined && effectiveMode === 'option' && selectedTarget.options.length > 0 && (
          <div className="figure-transfer-field">
            <span>目标选项</span>
            <div className="segmented" role="radiogroup" aria-label="目标选项">
              {selectedTarget.options.map((opt) => {
                const active = selectedOption?.optionIndex === opt.optionIndex
                return (
                  <button
                    key={opt.optionIndex}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={active ? 'is-active' : undefined}
                    onClick={() => setTargetOptionIndex(opt.optionIndex)}
                  >
                    选项 {opt.label}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        <p className="field-hint">
          {isSameSlot
            ? '不能转移到完全相同的位置，请选择其他题目、内容块或切换目标位置。'
            : effectiveMode === 'option' && selectedOption?.hasImage === true
              ? `选项 ${selectedOption.label} 当前已有图片，转移后将追加到该选项（不会覆盖原图），原图可再单独转移或删除。`
              : '转移后将自动切换到目标位置并高亮提示，可用 Ctrl+Z 一步撤销。'}
        </p>
      </div>

      <div className="dialog-actions">
        <button type="button" onClick={onClose}>
          取消
        </button>
        <button
          type="button"
          className="primary"
          disabled={selectedTarget === undefined || isSameSlot || (effectiveMode === 'option' && selectedOption === undefined)}
          onClick={() => {
            if (selectedTarget === undefined) return
            if (effectiveMode === 'option') {
              if (selectedOption === undefined) return
              onConfirm({
                kind: 'option',
                blockId: selectedTarget.blockId,
                ...(selectedTarget.subQuestionId !== undefined ? { subQuestionId: selectedTarget.subQuestionId } : {}),
                optionIndex: selectedOption.optionIndex
              })
            } else {
              onConfirm({
                kind: 'figure',
                blockId: selectedTarget.blockId,
                ...(selectedTarget.subQuestionId !== undefined ? { subQuestionId: selectedTarget.subQuestionId } : {}),
                list: modeToList(effectiveMode)
              })
            }
          }}
        >
          确认转移
        </button>
      </div>
    </dialog>
  )
}
