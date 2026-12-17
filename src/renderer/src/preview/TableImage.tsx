import { useContext, useState, type PointerEvent } from 'react'
import type { DocRun } from '@core/document/ir'
import { cmToEmu, emuToPt } from '@core/document/units'
import { FigureActionsContext } from '../figures/figure-actions'
import { TableResizeContext, trackTableDrag } from './table-resize'

interface Props {
  run: Extract<DocRun, { kind: 'image' }>
  src: string | undefined
  maxWidthEmu: number
}

/** 只调整当前单元格中的这一处引用，图片本身和其他引用保持不变。 */
export function TableImage({ run, src, maxWidthEmu }: Props) {
  const resize = useContext(TableResizeContext)
  const actions = useContext(FigureActionsContext)
  const [draft, setDraft] = useState<number | null>(null)
  const { cellRef, assetId, widthEmu, heightEmu } = run
  const width = draft ?? widthEmu
  const minWidth = Math.min(widthEmu, cmToEmu(0.1))
  const clamp = (n: number) => Math.min(maxWidthEmu, Math.max(minWidth, Math.round(n)))
  const commit = (n: number): void => {
    if (cellRef && resize && n !== widthEmu) resize({ type: 'set-table-image-width', ref: cellRef, assetId, widthEmu: n })
  }
  const start = (e: PointerEvent<HTMLSpanElement>): void => {
    let current = widthEmu
    trackTableDrag(e, 'image', (dx, dy) => {
      // 两个方向都能缩放，斜拖时按移动距离加权，避免切换主轴时尺寸跳变。
      const distance = Math.abs(dx) + Math.abs(dy) * heightEmu / widthEmu
      const delta = distance === 0 ? 0 : (dx * Math.abs(dx) + dy * Math.abs(dy)) / distance
      current = clamp(widthEmu + delta * 635)
      setDraft(current)
    }, (save) => {
      setDraft(null)
      if (save) commit(current)
    })
  }
  return (
    <span
      className={`figure run-image table-image${draft !== null ? ' is-resizing-image' : ''}`}
      style={{ width: `${emuToPt(width)}pt` }}
      title={resize && cellRef ? '拖动右下角等比例缩放，右键处理图片' : undefined}
      onContextMenu={actions && cellRef ? (e) => {
        e.preventDefault()
        e.stopPropagation()
        actions.openBatch({ refs: [{ ...cellRef, kind: 'table', assetId }] })
      } : undefined}
    >
      <img src={src} alt="" draggable={false} />
      {resize && cellRef && (
        <span
          className="figure-handle"
          role="slider"
          tabIndex={0}
          aria-label="表格图片宽度（厘米）"
          aria-valuemin={minWidth / 360000}
          aria-valuemax={maxWidthEmu / 360000}
          aria-valuenow={width / 360000}
          onPointerDown={start}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            const direction = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]
            if (!direction) return
            e.preventDefault()
            e.stopPropagation()
            commit(clamp(widthEmu + direction * cmToEmu(0.1)))
          }}
        />
      )}
    </span>
  )
}
