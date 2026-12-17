import type JSZip from 'jszip'
import type { Asset, Inline, ParagraphFormat, TextMarks } from '../../model/types'
import type { Element } from '../../xml/dom'

export interface DocxImage {
  assetId: string
  widthEmu: number
  heightEmu: number
  /** 图片替代文字，题库导出的文档中形如 @@@<uuid> */
  description?: string
}

export interface ListFormat {
  numFmt: string
  lvlText: string
  ilvl: number
  picBullet?: DocxImage
}

export interface ReadComment {
  id: string
  paragraphs: ReadParagraph[]
}

export interface ReadParagraph {
  /** 段落样式名（如“物理排版 题目”），无样式时为 undefined */
  styleName?: string
  /** 段落是否带有 Word 自动编号 */
  numbered: boolean
  /** Word 自动编号格式（从 word/numbering.xml 读取） */
  listFormat?: ListFormat
  /** 段落文字的最大字号（半磅），用于识别未套用样式的大标题 */
  fontSizeHalfPt?: number
  inlines: Inline[]
  /** 四周环绕或浮于文字上方的图片 */
  floating: DocxImage[]
  /** 段落格式（首行缩进、对齐），已合并段落样式中的设置 */
  format?: ParagraphFormat
  /** 锚定在本段或本表格中的 Word 批注 */
  comments?: ReadComment[]
}

export interface ReadResult {
  paragraphs: ReadParagraph[]
  assets: Record<string, Asset>
  warnings: string[]
}

/** 每次导入单独创建。正文与批注共用资源缓存、样式和统计。 */
export interface ReadContext {
  readonly zip: JSZip
  readonly rels: ReadonlyMap<string, string>
  readonly themeLines: readonly Element[]
  readonly assets: Record<string, Asset>
  readonly commentsById: Map<string, ReadParagraph[]>
  readonly referencedComments: Set<string>
  readonly styles: Map<string, string>
  /** 样式的段落格式与所继承的样式，用于计算段落实际的首行缩进与对齐 */
  readonly styleFormats: Map<string, { format: ParagraphFormat; numPr?: { numId?: string; ilvl?: number }; basedOn?: string }>
  readonly numFormats: Map<string, Map<number, { numFmt: string; lvlText: string; picBullet?: DocxImage }>>
  readonly assetByTarget: Map<string, Asset>
  readonly counts: {
    vectorImages: number
    oleObjects: number
    mathTypeConverted: number
    drawingsConverted: number
    eqConverted: number
    eqFailed: number
    textBoxes: number
    tables: number
    comments: number
    missingImages: number
  }
  /**
   * 正在读取的域（可嵌套）。phase 为 instr 时正在读域代码；
   * skip 为 true 时跳过域结果（EQ 域的结果是 Word 缓存的显示效果，已按代码转成公式）。
   */
  readonly fields: Array<{ instr: string; phase: 'instr' | 'result'; skip: boolean; marks: TextMarks }>
}

export function createReadContext(zip: JSZip, rels: ReadonlyMap<string, string>, themeLines: readonly Element[] = []): ReadContext {
  return {
    zip,
    rels,
    themeLines,
    assets: {},
    commentsById: new Map(),
    referencedComments: new Set(),
    styles: new Map(),
    styleFormats: new Map(),
    numFormats: new Map(),
    assetByTarget: new Map(),
    counts: {
      vectorImages: 0,
      oleObjects: 0,
      mathTypeConverted: 0,
      drawingsConverted: 0,
      eqConverted: 0,
      eqFailed: 0,
      textBoxes: 0,
      tables: 0,
      comments: 0,
      missingImages: 0
    },
    fields: []
  }
}

export function forPart(ctx: ReadContext, rels: ReadonlyMap<string, string>): ReadContext {
  return { ...ctx, rels, fields: [] }
}

export function warningList(ctx: ReadContext): string[] {
  const c = ctx.counts
  const out: string[] = []
  if (c.vectorImages > 0) out.push(`${c.vectorImages} 张图片是 EMF/WMF 矢量格式，预览中暂时无法显示，导出 Word 后正常。`)
  if (c.mathTypeConverted + c.eqConverted > 0) {
    const parts = [
      c.mathTypeConverted > 0 ? `${c.mathTypeConverted} 个 MathType 公式` : '',
      c.eqConverted > 0 ? `${c.eqConverted} 个 EQ 域公式` : ''
    ].filter(Boolean)
    out.push(`已将${parts.join('、')}转换为可编辑的公式，导出时为 Word 公式。`)
  }
  if (c.drawingsConverted > 0) out.push(`${c.drawingsConverted} 幅用形状绘制的示意图已转换为图片，请核对显示效果。`)
  if (c.oleObjects > 0) out.push(`${c.oleObjects} 个嵌入对象（无法识别的公式等）已按图片导入，无法在软件中修改。`)
  if (c.eqFailed > 0) out.push(`${c.eqFailed} 个 EQ 域公式无法识别，已保留其中的文字，请检查。`)
  if (c.textBoxes > 0) out.push(`${c.textBoxes} 个文本框中的文字已拆成普通段落，请检查位置是否合适。`)
  if (c.tables > 0) out.push(`导入了 ${c.tables} 个表格，请核对合并单元格与列宽。`)
  if (c.comments > 0) out.push(`从文档批注中读取了 ${c.comments} 条注释（题目的批注已自动拆分至“答案 / 解析 / 来源”，知识点批注保留为仅教师版灰底段落）。`)
  if (c.missingImages > 0) out.push(`${c.missingImages} 张图片在文档中找不到对应文件，已跳过。`)
  return out
}
