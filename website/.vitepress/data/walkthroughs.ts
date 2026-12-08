/**
 * 图文动画教程（替代录屏视频）的数据汇总。
 *
 * 每个教程的数据（walkthroughs/<教程 ID>.json）与截图（website/public/tutorials/<教程 ID>/）
 * 都由 scripts/tutorials/capture.cjs 驱动软件自动生成，不要手改 JSON：
 * 字幕、高亮、镜头倍数写在 scripts/tutorials/tutorials/<教程 ID>.cjs 中，改完重跑脚本。
 *
 * 步骤字段：
 * - image：截图文件名（public/tutorials/<教程 ID>/ 下）
 * - highlight：高亮区域，按截图宽高的比例（0～1）
 * - zoom：镜头推近倍数（不写为 1）
 * - cursor：false 时不显示光标点击（默认有高亮就显示）
 */
import gettingStarted from './walkthroughs/getting-started.json'
import importWord from './walkthroughs/import-word.json'
import importImage from './walkthroughs/import-image.json'
import importMoan from './walkthroughs/import-moan.json'
import editingQuestion from './walkthroughs/editing-question.json'
import editingFormulaTable from './walkthroughs/editing-formula-table.json'
import compileBook from './walkthroughs/compile-book.json'
import imagesLayout from './walkthroughs/images-layout.json'
import imagesEnhance from './walkthroughs/images-enhance.json'
import templatesCustom from './walkthroughs/templates-custom.json'
import themesSettings from './walkthroughs/themes-settings.json'

export interface WalkthroughBox {
  x: number
  y: number
  w: number
  h: number
}

export interface WalkthroughStep {
  image: string
  title: string
  text: string
  highlight?: WalkthroughBox
  zoom?: number
  cursor?: boolean
}

export interface Walkthrough {
  title: string
  description: string
  /** 截图的宽高比（宽 / 高） */
  aspect: number
  /** 截图所用的软件版本与截图日期，便于判断教程是否过时 */
  appVersion: string
  steps: WalkthroughStep[]
}

export const WALKTHROUGHS = {
  'getting-started': gettingStarted as Walkthrough,
  'import-word': importWord as Walkthrough,
  'import-image': importImage as Walkthrough,
  'import-moan': importMoan as Walkthrough,
  'editing-question': editingQuestion as Walkthrough,
  'editing-formula-table': editingFormulaTable as Walkthrough,
  'compile-book': compileBook as Walkthrough,
  'images-layout': imagesLayout as Walkthrough,
  'images-enhance': imagesEnhance as Walkthrough,
  'templates-custom': templatesCustom as Walkthrough,
  'themes-settings': themesSettings as Walkthrough
} satisfies Record<string, Walkthrough>

export type WalkthroughId = keyof typeof WALKTHROUGHS
