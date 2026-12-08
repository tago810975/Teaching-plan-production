/**
 * 赤黑主题（noir）的纯装饰几何舞台背景：
 * 暖米白斜切楔形 + 原创同心五角星纹带 + 猩红裂隙 + 黑红双层斜切锋线。
 * 仅在当前主题为 'noir' 时渲染；不占位、不拦截鼠标事件（pointer-events: none）。
 */
import type { ThemeId } from '@shared/themes'
import { useTheme } from './theme'

interface Props {
  variant?: 'home' | 'workspace'
  /** 仅用于测试或显式指定；默认读取当前激活主题 */
  theme?: ThemeId
}

export function NoirGround({ variant = 'home', theme }: Props) {
  const currentTheme = useTheme()
  if ((theme ?? currentTheme) !== 'noir') return null

  return (
    <div className={`noir-ground noir-ground--${variant}`} aria-hidden="true">
      <div className="noir-ground-sky" />
      <div className="noir-ground-stars" />
      <div className="noir-ground-fault" />
      <div className="noir-ground-blade" />
    </div>
  )
}
