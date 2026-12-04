/**
 * 页眉的版式参数，取自参考样例的 header1.xml。预览与导出共用。
 */
import type { PageHeader } from '../model/types'
import type { PageSetup } from './units'

/** 页眉顶端距页面上边缘（twip） */
export const HEADER_DISTANCE_TWIP = 851
/** 页眉文字行高（反映含 14 磅电话那行的单倍行距实测值，用于推算正文起点） */
export const HEADER_LINE_TWIP = 312
/**
 * 页眉与正文之间的间隙。按 WPS 导出的 PDF 实测：有 Logo 的页眉下，正文从 86.6 磅（1733 twip）开始，
 * 即 851 + Logo 480 + 文字行 312 + 90。
 */
const HEADER_GAP_TWIP = 90
/** 页眉第二行的制表位（相对页边距）：电话居中、右侧文字右对齐 */
export const HEADER_TAB_CENTER_TWIP = 5250
export const HEADER_TAB_RIGHT_TWIP = 10500
/** 页眉左右侧文字字号（半磅）与字体 */
export const HEADER_SIZE_HALF_PT = 18
export const HEADER_FONT_NAME = '黑体'
/** 页眉居中电话文字版式（取自 template.docx header1.xml） */
export const HEADER_PHONE_SIZE_HALF_PT = 28
export const HEADER_PHONE_FONT_NAME = '宋体'
export const HEADER_PHONE_BOLD = true
export const HEADER_PHONE_COLOR = '2E75B5'
/** 水印相对页边距的偏移（EMU） */
export const WATERMARK_OFFSET_EMU = Object.freeze({ x: 143510, y: 579755 })

/**
 * 正文起点（twip）。页眉高过上页边距时，Word 会把正文往下推。
 */
export function bodyTopTwip(header: PageHeader, page: PageSetup): number {
  const logoTwip = header.logo !== undefined ? header.logo.heightEmu / 635 : 0
  const headerBottom = HEADER_DISTANCE_TWIP + logoTwip + HEADER_LINE_TWIP + HEADER_GAP_TWIP
  return Math.max(page.marginTopTwip, Math.round(headerBottom))
}

/** 页脚底端距页面下边缘（twip），取自模板 template.docx 的 <w:pgMar w:footer="992"> */
export const FOOTER_DISTANCE_TWIP = 992
/**
 * 页脚段落的行高（twip）。页码在浮动文本框中，不占页脚高度；页脚中实际占位的是放文本框的那个空段落
 * （“页脚”样式，9 磅单倍行距，不对齐网格），行高约为字号的 1.3 倍（与预览其他段落的近似相同）。
 */
export const FOOTER_LINE_TWIP = Math.round(9 * 1.3 * 20)

/**
 * 正文底边距页面下边缘（twip）。页脚高过下页边距时（模板中页脚距页底 1.75 cm，下页边距只有 1.27 cm），
 * Word 会把正文底边往上提，让正文不压住页脚；预览须一样，否则预览每页能排的内容比 Word 多，
 * “整题同页”时 Word 中整道题被挤到下一页，留下大片空白。
 */
export function bodyBottomTwip(page: PageSetup): number {
  return Math.max(page.marginBottomTwip, FOOTER_DISTANCE_TWIP + FOOTER_LINE_TWIP)
}
