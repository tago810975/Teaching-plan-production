/**
 * 选项是图片的选择题：调整选项图片的大小。
 *
 * - 单张：每张图的宽度（等比例）；
 * - 全部一起缩放：按同一比例放大或缩小，彼此的大小关系不变；
 * - 统一大小：以某个选项的图为准，其余等比例缩放到恰好放进它的宽、高之内。
 * 预览中也可拖动图片右下角缩放；“拖动时全部一起缩放”决定默认行为，按住 Shift 临时反过来。
 */
import { useContext, useState } from 'react'
import { optionFigureRef } from '@core/model/figure-refs'
import { optionImages, removeOptionImage, resizeOptionImage, scaleOptionImages, unifyOptionImages } from '@core/model/option-images'
import type { EnhanceMode, EnhanceOptions } from '@core/image/enhance'
import type { ChoiceOption } from '@core/model/types'
import { FigureActionsContext } from '../figures/figure-actions'
import { assetMime } from '../preview/assets'

interface Props<T extends { options?: ChoiceOption[] }> {
  blockId?: string
  /** 属于小问选项时为小问 ID */
  subQuestionId?: string
  question: T
  assetUrls: ReadonlyMap<string, string>
  onUpdate: (fn: (q: T) => T) => void
  /** 预览中拖动一张时是否全部一起缩放 */
  linked: boolean
  onLinkedChange: (value: boolean) => void
}

const EMU_PER_CM = 360000
/** 整体缩放每次的步长 */
const STEP = 0.1

const cm = (emu: number): number => Math.round((emu / EMU_PER_CM) * 100) / 100

export function OptionImageControls<T extends { options?: ChoiceOption[] }>({
  blockId,
  subQuestionId,
  question,
  assetUrls,
  onUpdate,
  linked,
  onLinkedChange
}: Props<T>) {
  const actions = useContext(FigureActionsContext)
  const images = optionImages(question)
  const [reference, setReference] = useState(0)
  const [sharpening, setSharpening] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  if (images.length === 0) return null
  const ref = images[Math.min(reference, images.length - 1)]!
  const makeOptRef = (option: number, inline: number) => ({
    blockId: blockId ?? '',
    ...(subQuestionId !== undefined ? { subQuestionId } : {}),
    option,
    inline
  })
  /** 同一选项里有多张图时，在字母后加序号区分 */
  const name = (i: number): string => {
    const x = images[i]!
    const label = (question.options ?? [])[x.option]?.label ?? '?'
    const sameOption = images.filter((y) => y.option === x.option)
    return sameOption.length > 1 ? `${label}${sameOption.indexOf(x) + 1}` : label
  }

  const sharpen = async (optIndex: number, inlineIndex: number, mode: EnhanceMode = 'normal', options: EnhanceOptions = {}): Promise<void> => {
    if (actions === null || blockId === undefined) return
    const key = `${optIndex}-${inlineIndex}`
    setSharpening(key)
    setNote(null)
    try {
      const r = await actions.sharpen([optionFigureRef(makeOptRef(optIndex, inlineIndex))], mode, options)
      if (r.done === 0 && r.skipped > 0) setNote('矢量图本来就清晰，不需要变清晰或调色。')
    } finally {
      setSharpening(null)
    }
  }

  return (
    <fieldset className="group option-images">
      <legend>选项图片</legend>
      {images.map((x, i) => {
        const key = `${x.option}-${x.inline}`
        const optRef = blockId !== undefined ? optionFigureRef(makeOptRef(x.option, x.inline)) : undefined
        const vector = (assetMime(x.image.assetId) ?? '').includes('svg')
        return (
          <div key={key} className="option-image-row">
            <div className="option-image-main">
              <span className="option-label">{name(i)}</span>
              <div
                className="option-image-thumb"
                role={optRef !== undefined && actions !== null ? 'button' : undefined}
                tabIndex={optRef !== undefined && actions !== null ? 0 : undefined}
                title={optRef !== undefined && actions !== null ? '单击定位到预览中的这张图' : undefined}
                onClick={() => optRef !== undefined && actions?.reveal(optRef)}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && optRef !== undefined) actions?.reveal(optRef)
                }}
              >
                <img src={assetUrls.get(x.image.assetId)} alt={`选项 ${name(i)} 的图片`} />
              </div>
              <label className="option-image-size">
                宽
                <input
                  type="number"
                  min={0.5}
                  max={18}
                  step={0.1}
                  aria-label={`选项 ${name(i)} 图片的宽度（厘米）`}
                  value={cm(x.image.widthEmu)}
                  onChange={(e) => {
                    const v = Number(e.target.value)
                    if (Number.isFinite(v) && v >= 0.5 && v <= 18) {
                      onUpdate((q) => resizeOptionImage(q, { option: x.option, inline: x.inline }, Math.round(v * EMU_PER_CM)))
                    }
                  }}
                />
                <span className="option-image-height">× {cm(x.image.heightEmu)} 厘米</span>
              </label>
            </div>
            <div className="figure-actions">
              <button
                type="button"
                className="figure-btn"
                disabled={sharpening !== null || actions === null || blockId === undefined || vector}
                onClick={() => void sharpen(x.option, x.inline)}
                title={vector ? '矢量图本来就清晰' : '去掉灰底与杂点、放大 3 倍（不改变内容）；可撤销'}
              >
                {sharpening === key ? '处理中…' : '变清晰'}
              </button>
              <button
                type="button"
                className="figure-btn"
                disabled={sharpening !== null || actions === null || blockId === undefined || vector}
                onClick={() => void sharpen(x.option, x.inline, 'none', { transparent: true })}
                title={vector ? '矢量图不需要处理' : '白色底色变为透明（放在任何底色上都没有白边）；可撤销'}
              >
                去白底
              </button>
              <button
                type="button"
                className="figure-btn"
                disabled={sharpening !== null || actions === null || blockId === undefined || vector}
                onClick={() => void sharpen(x.option, x.inline, 'none', { autoLevels: true })}
                title={vector ? '矢量图不需要处理' : '扫描件发灰时：最深的线条拉到接近黑、纸张拉到白；可撤销'}
              >
                一键加深
              </button>
              <button
                type="button"
                className="figure-btn"
                disabled={actions === null || optRef === undefined || vector}
                onClick={() => optRef !== undefined && actions?.openAdjust(optRef)}
                title={vector ? '矢量图不需要处理' : '手动调整亮度、对比度、饱和度（灰度）'}
              >
                手动调色…
              </button>
              <button
                type="button"
                className="figure-btn"
                disabled={actions === null || optRef === undefined || vector}
                onClick={() => optRef !== undefined && actions?.openBatch({ refs: [optRef], redraw: true })}
                title={vector ? '矢量图不需要重绘' : '交给 WorkBuddy 或 Antigravity（反重力）重绘为 SVG；收到后与原图对照，选用哪一个'}
              >
                AI 重绘
              </button>
              <button
                type="button"
                className="figure-btn"
                disabled={actions === null || blockId === undefined}
                title="把这张选项图片转移到其他题目、题图、答案/解析或其他选项"
                onClick={() => blockId !== undefined && actions?.openTransfer({ kind: 'option', ref: makeOptRef(x.option, x.inline) })}
              >
                转移…
              </button>
              <button
                type="button"
                className="figure-btn danger"
                title="删除后可用 Ctrl+Z 撤销"
                onClick={() => onUpdate((q) => removeOptionImage(q, { option: x.option, inline: x.inline }))}
              >
                删除
              </button>
            </div>
          </div>
        )
      })}
      {note !== null && <p className="field-hint">{note}</p>}

      <div className="option-image-tools">
        <span className="option-image-tools-label">全部一起</span>
        <button type="button" onClick={() => onUpdate((q) => scaleOptionImages(q, 1 - STEP))}>
          缩小 10%
        </button>
        <button type="button" onClick={() => onUpdate((q) => scaleOptionImages(q, 1 + STEP))}>
          放大 10%
        </button>
      </div>

      {images.length > 1 && (
        <div className="option-image-tools">
          <span className="option-image-tools-label">统一大小</span>
          <select
            aria-label="统一大小的基准"
            value={Math.min(reference, images.length - 1)}
            onChange={(e) => setReference(Number(e.target.value))}
          >
            {images.map((_, i) => (
              <option key={i} value={i}>
                以 {name(i)} 为准
              </option>
            ))}
          </select>
          <button type="button" onClick={() => onUpdate((q) => unifyOptionImages(q, { option: ref.option, inline: ref.inline }))}>
            统一
          </button>
        </div>
      )}

      <label className="checkbox">
        <input type="checkbox" checked={linked} onChange={(e) => onLinkedChange(e.target.checked)} />
        在预览中拖动时，全部选项图片一起缩放
      </label>
      <p className="field-hint">
        选中本题后，在预览中拖动选项图片的右下角即可缩放；按住 Shift 拖动，可在“只缩放这一张”与“全部一起缩放”之间临时切换。
        统一大小时每张图保持自身宽高比，不会被拉变形。
      </p>
    </fieldset>
  )
}
