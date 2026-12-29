import type { ThemeId } from '@shared/themes'
import { useTheme } from './theme'

interface Props {
  variant?: 'home' | 'workspace'
  /** 仅用于测试或显式指定；默认读取当前激活主题 */
  theme?: ThemeId
}

export function TideGround({ variant = 'home', theme }: Props) {
  const currentTheme = useTheme()
  if ((theme ?? currentTheme) !== 'tide') return null

  return (
    <div className={`tide-ground tide-ground--${variant}`} aria-hidden="true">
      <div className="tide-ground-water" />
      <div className="tide-ground-rays" />
      <div className="tide-ground-surface" />
      <div className="tide-ground-moon" />
      <div className="tide-ground-bubbles" />
    </div>
  )
}
