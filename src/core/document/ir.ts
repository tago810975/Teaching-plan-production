/**
 * 文档中间表示（DocIR）。
 *
 * 由 `build.ts` 根据工程数据和导出版本（教师版 / 学生版）生成，是一份
 * “已经排好版的段落列表”：题号已编好、选项已分好行、学生版已去掉答案、
 * 留白已换算为段后间距。
 *
 * 预览（React）和 Word 导出都只消费 DocIR，不再各自解释工程数据，
 * 这是保证“预览所见即导出所得”的核心约束：任何排版规则只能写在 build.ts 里。
 */
import type { FontFamily, MathInline, PageHeader, TextMarks, TocLeader, Variant } from '../model/types'
import type { ParagraphStyleSpec, StyleKey } from './styles'
import type { PageSetup } from './units'

/**
 * 行内内容在工程数据中的位置：所在块的 ID，以及从块对象出发的属性路径，
 * 如 ['question', 'stem', 0, 'inlines', 3]。用于在预览中点击公式后修改原数据。
 */
export interface InlineRef {
  blockId: string
  path: ReadonlyArray<string | number>
}

/**
 * 文字在工程数据中的来源：所在段落的路径（如 ['question', 'stem', 0]）与第几个行内元素。
 * 用于在预览中选中文字后直接改格式。
 */
export interface TextSrc {
  blockId: string
  path: ReadonlyArray<string | number>
  inline: number
}

export type DocRun =
  | { kind: 'text'; text: string; marks?: TextMarks; src?: TextSrc }
  | ({ kind: 'math'; ref?: InlineRef } & Omit<MathInline, 'type'>)
  | { kind: 'image'; assetId: string; widthEmu: number; heightEmu: number; ref?: FigureRef; optionRef?: OptionImageRef; cellRef?: InlineRef }
  | { kind: 'blank'; widthChars: number }
  /** 表格：独占一段；预览中画成表格，导出为 <w:tbl> */
  | { kind: 'table'; table: DocTable; ref?: InlineRef }
  /** 制表符，用于选项分列 */
  | { kind: 'tab' }

/**
 * 浮动图片：四周型环绕，文字绕开图片排布（右侧图与自由位置的图都是这种）。
 * 位置用“靠哪一侧 + 距该侧栏边的距离 + 距锚定段落顶端的距离”描述，预览与 Word 导出共用。
 */
export interface FloatingImage {
  assetId: string
  widthEmu: number
  heightEmu: number
  /** 图片靠栏的哪一侧；文字从另一侧绕过 */
  side: 'left' | 'right'
  /** 距该侧栏边的距离（EMU） */
  edgeEmu: number
  /** 距锚定段落顶端的距离（EMU） */
  offsetYEmu: number
  /** 在预览中如何拖动：free 可上下左右移动；vertical 只能上下移动（右侧图） */
  movable: 'free' | 'vertical'
  ref?: FigureRef
}

/**
 * 浮动表格（题干右侧、选项/小问右侧的题干表格）：贴栏右边，文字绕开表格。
 * 导出为 Word 的浮动表格（w:tblpPr），写在锚定段落之前。
 */
export interface FloatingTable {
  table: DocTable
  /** 表格在工程数据中的位置（拖动列宽或行高时写回） */
  ref?: InlineRef
  /** 题干 tables 中的序号 */
  tableIndex: number
}

/**
 * 选择题选项中的图片在工程数据中的位置：所在题目（块或综合题中的小题）的 ID、
 * 第几个选项、该选项内容中第几个行内元素。预览中据此缩放单张或全部选项图片。
 */
export interface OptionImageRef {
  blockId: string
  /** 属于小问选项时为该小问 ID；不写时属于大题 options */
  subQuestionId?: string
  option: number
  inline: number
}

/** 图片在工程数据中的位置：所在内容（块或综合题中的小题）的 ID 与 figures 中的序号 */
export interface FigureRef {
  blockId: string
  /** 属于小问插图时为该小问 ID；不写时属于大题 / 知识点 / 综合题 */
  subQuestionId?: string
  figureIndex: number
  /** 答案 / 解析中的插图（question.answerFigures / analysisFigures）；不写为 figures */
  list?: FigureListName
}

/** 题目中除题图外的两组插图 */
export type FigureListName = 'answer' | 'analysis'

/** 表格单元格中的一段：文字等内容与对齐 */
export interface DocCellParagraph {
  runs: DocRun[]
  /**
   * 书写横线：一行供学生书写的空白，下方是一条虚线（学生版中替换掉设了 studentLines 的单元格内容）。
   * Word 中为固定行高的空段落加虚线下边框。
   */
  ruleLine?: boolean
  align?: 'center' | 'right'
  /** 整段字体大类（不设则随正文） */
  font?: FontFamily
}

export interface DocTableCell {
  paragraphs: DocCellParagraph[]
  colSpan?: number
  rowSpan?: number
  shading?: string
  /** 学生版换成几行书写横线（build.ts 处理后不再出现在学生版中） */
  studentLines?: number
}

export interface DocTable {
  rows: Array<{ cells: DocTableCell[]; minHeightTwip?: number }>
  /** 各列宽度（twip），总和不超过栏宽 */
  colWidthsTwip: number[]
  /** 边框颜色，十六进制，不含 #；不设时为黑色 */
  borderColor?: string
  /** 单元格垂直对齐；不设时居中 */
  valign?: 'top'
  /** 第一行是表头（跨页时在续页重复） */
  headerRow?: boolean
  /** 学案的书写区域留白，不画横线。 */
  studentUnruled?: boolean
  /** 是否允许跨页拆分（由版式设置 / 格式预设 keepTableTogether 决定；缺省或 false 为整表同页） */
  allowSplit?: boolean
  /** 单元格文字行距（240 = 单倍，与 Word 的 w:lineRule="auto" 一致）；不设时为单倍。学生版书写横线不受影响 */
  lineAuto?: number
}

export interface DocParagraph {
  /** 稳定的唯一键，供 React 渲染 */
  key: string
  /** 来源块的 ID，用于点击预览定位到编辑区 */
  sourceBlockId: string
  style: StyleKey
  /**
   * 编号标签：题号（如 "3."）、小问号（如 "(1)"）、固定前缀（如【答案】）。
   * Word 中由自动编号生成，导出时不写入正文；预览需自行显示。
   */
  label?: string
  /** 段落开头的小图标（如栏目标题前的小图片） */
  leadingIcon?: { assetId: string; widthEmu: number; heightEmu: number }
  runs: DocRun[]
  /**
   * 作答留白：本段是一个固定行高的空段落，高度为该值（twip）。
   * Word 中实现为“行距固定值”的空段落；与题目之间用“与下段同页”相连，
   * 保证题目和作答空间总在同一页。
   */
  spacerTwip?: number
  /** 前留白只跟随后面的内容。 */
  leadingSpace?: boolean
  /** 与下段同页 */
  keepNext?: boolean
  /** 段中不分页 */
  keepLines?: boolean
  /** 段前分页 */
  pageBreakBefore?: boolean
  /** 灰色底纹，用于教师版的答案区 */
  shaded?: boolean
  /** 制表位（twip，相对页边距），用于选项分列 */
  tabStopsTwip?: readonly number[]
  /**
   * 整段排在一行内（如作业单的姓名栏）：预览中按制表位分开的各段不折行。
   * Word 中行尾带下划线的空格可以略超出右边距，不会折到下一行；预览照此显示。
   */
  noWrap?: boolean
  /** 首行缩进（twip），来自段落格式 */
  firstLineIndentTwip?: number
  /** 段前 / 段后间距（twip），未设时使用所属样式的默认值 */
  spaceBeforeTwip?: number
  spaceAfterTwip?: number
  /** 行距（240 = 单倍，与 Word 的 lineRule="auto" 一致），覆盖样式的行距；来自版式设置的行距 */
  lineAuto?: number
  /** 左缩进（twip），覆盖样式中的左缩进与悬挂缩进（如不编号的题干） */
  indentLeftTwip?: number
  /** 不编号：题目样式的段落不显示题号（Word 中写 numId 0 取消样式自带的编号） */
  unnumbered?: boolean
  /**
   * 题号由导出直接写成文字（如变式题的“a.”），不用 Word 的自动编号：段落取消样式自带的编号，
   * 开头写 label 和一个制表符，悬挂缩进与自动编号的题目相同。
   */
  manualLabel?: boolean
  /** 对齐方式，覆盖样式中的对齐 */
  align?: 'left' | 'center' | 'right'
  /** 整段字体大类，覆盖样式中的字体（文字自身的 marks.font 优先） */
  font?: FontFamily
  /** 段落字号覆写（半磅），用于目录标题与目录条目等 */
  fontSizeHalfPt?: number
  /** 段落加粗覆写，用于目录标题等 */
  bold?: boolean
  /** 目录条目元数据：预览与 PDF 渲染动态页码、引导符，Word 导出为 HYPERLINK + PAGEREF 域 */
  tocEntry?: {
    targetBlockId: string
    bookmarkName: string
    leader: TocLeader
    pageNumber?: number
  }
  /** Word 导出时在段内写入的目录书签名（如 "_Toc1"） */
  tocBookmark?: string
  /** 目录独立成节的最后一段：Word 导出在此段写入分节符（目录页无页眉页脚） */
  tocSectionEnd?: boolean
  /** 独立目录节之后的正文首段：预览分页另起一页并从 1 编页；Word 由前段分节符自然换页 */
  restartPageNumber?: boolean
  /** 从本段起或本段之后重新开始题号（作业单/标题/综合题首段为之后的题目从 1 开始；题目首段为从本题起从 1 开始） */
  restartNumbering?: boolean
  /** 锚定在本段的浮动图片（文字环绕） */
  floatingImages?: FloatingImage[]
  /** 锚定在本段的浮动表格（文字环绕，靠右） */
  floatingTables?: FloatingTable[]
  /** 排在前面所有浮动插图的最下方（不与上方自由位置/右侧浮动图左右环绕） */
  clearFloats?: boolean
  /**
   * 本段在属性面板中对应的输入框与段落，供“点击预览定位到编辑框”使用。
   * field 如 stem、answer、analysis、content、background、title、text、sub:1、option:2。
   */
  editTarget?: EditTarget
  /**
   * 本段是可锚定图片的段落（题干、知识点正文、综合题背景）时，它在原字段中的序号。
   * 预览中拖动图片越过段落边界时，据此改换锚定段落。
   */
  anchorIndex?: number
  /** 可锚定段落所属的一组（答案 / 解析）；题干、知识点正文等不写 */
  anchorGroup?: FigureListName
}

export interface EditTarget {
  field: string
  /** 输入框中的第几段 */
  paragraph: number
}

export interface DocIR {
  variant: Variant
  page: PageSetup
  /** 页眉；右侧文字已追加“(教案)”或“(学案)” */
  header: PageHeader
  /** 正文起点（twip），由页眉高度决定 */
  bodyTopTwip: number
  paragraphs: DocParagraph[]
  /** 本工程的段落样式表（标题格式来自格式预设）；不设时为 STYLE_SPECS */
  styles?: Readonly<Record<StyleKey, ParagraphStyleSpec>>
}
