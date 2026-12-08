/**
 * 月潮主题（tide）的纯装饰 P3R 深海月光舞台背景：
 * 皇家蓝水体渐变 + 斜向水下光束 + 顶部液面焦散 + 原创几何满月同心环 + 镜面微气泡。
 * 仅在当前主题为 'tide' 时渲染；不占位、不拦截鼠标事件（pointer-events: none）。
 */
import type { CSSProperties } from 'react'
import type { ThemeId } from '@shared/themes'
import { useTheme } from './theme'

interface Props {
  variant?: 'home' | 'workspace'
  /** 仅用于测试或显式指定；默认读取当前激活主题 */
  theme?: ThemeId
}

const BUBBLES: ReadonlyArray<{ left: string; size: string; dur: string; delay: string; wob: string }> = [
  { left: '14%', size: '18px', dur: '16s', delay: '-2s', wob: '14px' },
  { left: '28%', size: '11px', dur: '13s', delay: '-7s', wob: '-10px' },
  { left: '52%', size: '24px', dur: '20s', delay: '-11s', wob: '18px' },
  { left: '68%', size: '13px', dur: '14s', delay: '-4s', wob: '-12px' },
  { left: '82%', size: '20px', dur: '18s', delay: '-9s', wob: '12px' },
  { left: '91%', size: '10px', dur: '12s', delay: '-5s', wob: '-8px' }
]

export function TideGround({ variant = 'home', theme }: Props) {
  const currentTheme = useTheme()
  if ((theme ?? currentTheme) !== 'tide') return null

  return (
    <div className={`tide-ground tide-ground--${variant}`} aria-hidden="true">
      <div className="tide-ground-water" />
      <div className="tide-ground-rays" />
      <div className="tide-ground-surface" />
      <div className="tide-ground-moon" />
      <div className="tide-ground-bubbles">
        {BUBBLES.map((b, i) => (
          <i
            key={i}
            style={
              {
                left: b.left,
                width: b.size,
                height: b.size,
                animationDuration: b.dur,
                animationDelay: b.delay,
                '--wob': b.wob
              } as CSSProperties
            }
          />
        ))}
      </div>
    </div>
  )
}
