/**
 * 编辑器状态。工程数据为不可变对象，每次修改都生成新对象，便于 React 判断变化。
 *
 * 撤销 / 重做：每次修改工程前，把修改前的工程（及当时选中的内容）记入 history.past。
 * 不可变数据让快照几乎不占额外内存（未改动的部分共用）。连续输入同一处时合并为一步
 * （两次修改间隔不到 MERGE_MS）。撤销时选中改动所在的内容，便于看到改了哪里。
 */
import { createEmptyBundle } from '@core/model/factory'
import type { FigureRef, InlineRef } from '@core/document/ir'
import type { Asset, Block, Inline, PageHeader, ProjectBundle, ProjectLayout, Question, QuestionBlock, QuestionFigure, RichParagraph, RichText, Variant } from '@core/model/types'
import { moveFigure, moveImage, withFigures, type MoveFigureTarget, type TransferImageSource, type TransferImageTarget } from '@core/model/figure-lists'
import { formatParagraphRange, type FormatOp, type InlinePos } from '@core/model/markup'
import { setColumnWidths, setRowHeight } from '@core/model/table'
import { liftAllTables } from '@core/model/question-tables'
import { moveQuestion, moveQuestionAt, moveQuestionTo, type QuestionDrop } from '@core/model/move-question'
import { mergeQuestionsToComposite, splitComposite } from '@core/model/composite-ops'
import { deleteSubQuestion, findSubQuestion, mapSubQuestionById, moveSubQuestion, type LocatedSubQuestion } from '@core/model/sub-questions'
import { convertBlocksKind } from '@core/model/block-convert'
import { figureFieldId, listKeyOf, replaceFigureAssets, type FigureAssetChange } from '@core/model/figure-refs'

/** 选中页眉时 selectedBlockId 的取值 */
export const HEADER_SELECTION = '#header'
/** 选中版式设置时 selectedBlockId 的取值 */
export const LAYOUT_SELECTION = '#layout'

export type HeaderImageSlot = 'logo' | 'phoneIcon' | 'watermark'

export interface EditorState {
  /** home：首页；editor：编辑某个教学案 */
  screen: 'home' | 'editor'
  bundle: ProjectBundle
  /** 当前工程文件路径；新建未保存时为 null */
  filePath: string | null
  /** 是否有未保存的修改 */
  dirty: boolean
  /** 预览显示的版本 */
  variant: Variant
  selectedBlockId: string | null
  /**
   * 内容在属性面板之外被修改的次数（如在预览中编辑公式）。
   * 属性面板的输入框以它作为 key 的一部分，变化时重新读取内容。
   */
  revision: number
  /** 点击预览后请求定位到的输入框 */
  focusRequest: FocusRequest | null
  /** 在预览中拖动一张选项图片时，全部选项图片一起缩放（按住 Shift 临时反过来） */
  linkOptionImages: boolean
  history: History
  /** 最近一次保存（或打开）时的工程，用于判断撤销后是否回到了已保存的状态 */
  savedProject: ProjectBundle['project'] | null
}

/** 撤销 / 重做的一步：修改前的工程与资源，以及当时选中的内容 */
export interface Snapshot {
  bundle: ProjectBundle
  selectedBlockId: string | null
}

export interface History {
  past: Snapshot[]
  future: Snapshot[]
  /** 上一次修改的合并键（同一处的连续输入合并为一步）与时间 */
  lastKey: string | null
  lastAt: number
}

/** 预览中选中的一段范围（在一个段落之内） */
export interface TextRange {
  blockId: string
  path: ReadonlyArray<string | number>
  start: InlinePos
  end: InlinePos
}

/** 光标所在的输入框与位置 */
export interface CaretAt {
  field: string
  caret: number
}

/** 最多可撤销的步数 */
export const HISTORY_LIMIT = 200
/** 同一处的两次修改间隔不到这么久（毫秒）时合并为一步 */
export const MERGE_MS = 1000

const EMPTY_HISTORY: History = { past: [], future: [], lastKey: null, lastAt: 0 }

export interface FocusRequest {
  blockId: string
  /** 输入框标识，见 EditTarget.field */
  field: string
  paragraph: number
  /** 点击处前后的几个字，用于把光标放在点击位置 */
  before: string
  after: string
  /** 直接指定光标位置（撤销 / 重做后放回原处），优先于 before / after */
  caret?: number
  /** 不滚动、不高亮（撤销 / 重做时） */
  quiet?: boolean
  nonce: number
}

export type EditorAction =
  | { type: 'load'; bundle: ProjectBundle; filePath: string | null }
  /** 关闭当前教学案，回到首页 */
  | { type: 'close' }
  | { type: 'saved'; filePath: string }
  /** 保存期间又有了新的修改：只记下新的文件路径，仍为“未保存” */
  | { type: 'set-file-path'; filePath: string }
  | { type: 'set-variant'; variant: Variant }
  | { type: 'select'; blockId: string | null; focus?: Omit<FocusRequest, 'blockId' | 'nonce'> }
  | { type: 'update-block'; blockId: string; update: (block: Block) => Block }
  /** 批量修改多个内容块（大纲多选后批量设版式）：一步撤销 */
  | { type: 'update-blocks'; blockIds: string[]; update: (block: Block) => Block }
  | { type: 'move-block'; blockId: string; delta: -1 | 1 }
  /** 大纲中拖放题目：放到顶层或某道综合题中的指定位置（按移动前的顺序） */
  | { type: 'move-question-at'; blockId: string; drop: QuestionDrop }
  /** 把题目移到某道综合题的最后（compositeId），或移出综合题（null） */
  | { type: 'move-question-to'; blockId: string; compositeId: string | null }
  /** 批量把多道题目移到某道综合题的最后（compositeId），或移出综合题（null）：一步撤销 */
  | { type: 'move-questions-to'; blockIds: string[]; compositeId: string | null }
  /** 把一道综合题拆成独立的单题（先自动把共用答案与解析分到各小题）：一步撤销 */
  | { type: 'split-composite'; blockId: string }
  /** 把多道选中的题目合并为一道综合题：一步撤销 */
  | { type: 'merge-to-composite'; blockIds: string[] }
  /** 正文段落与知识点互相转换（支持单选与多选批量）：一步撤销 */
  | { type: 'convert-blocks'; blockIds: string[]; target: 'paragraph' | 'knowledge' }
  | { type: 'delete-block'; blockId: string }
  /** 批量删除多个内容块（含综合题中的小题）：一步撤销 */
  | { type: 'delete-blocks'; blockIds: string[] }
  /** 拖拽排序：把内容块移到第 toIndex 个位置之前（toIndex 按移动前的顺序计算） */
  | { type: 'move-block-to'; blockId: string; toIndex: number }
  | { type: 'set-title'; title: string }
  /** 同步重命名：更新文件路径与工程名称，不额外记入撤销历史 */
  | { type: 'renamed'; filePath: string; title: string }
  | { type: 'update-layout'; layout: ProjectLayout }
  /** 让属性面板的输入框重新读取内容（如改了字体，文字自身的格式随之变化） */
  | { type: 'refresh-inspector' }
  /** 选项图片在预览中拖动时是否全部一起缩放（界面设置，不存入工程） */
  | { type: 'set-link-option-images'; value: boolean }
  /** 修改某张题图 / 插图（在预览中缩放、拖动后） */
  | { type: 'update-figure'; ref: FigureRef; patch: Partial<QuestionFigure> }
  /** 把一张插图转移到另一道题 / 另一个内容块或插图组（一步撤销） */
  | { type: 'move-figure'; from: FigureRef; to: MoveFigureTarget }
  /** 广义图片转移：题图/答案/解析/知识点/背景图 与 选择题选项图片 之间互转（一步撤销） */
  | { type: 'move-image'; from: TransferImageSource; to: TransferImageTarget }
  /** 替换（inline 为 null 时删除）某个行内内容，如在预览中编辑的公式 */
  | { type: 'replace-inline'; ref: InlineRef; inline: Inline | null }
  /** 添加图片资源（题图等），不改变内容 */
  | { type: 'add-asset'; asset: Asset }
  /** 批量替换插图的图片（变清晰、换成重绘的 SVG）：一步撤销 */
  | { type: 'replace-figure-assets'; assets: Asset[]; changes: FigureAssetChange[] }
  /** 批量回填或 AI 补写多道题目的解析 / 答案 / 来源 / 知识点（含顶层题与综合题小题）：一步撤销 */
  | { type: 'patch-questions'; patches: QuestionPatch[]; assets?: Record<string, Asset> }
  /** 插入内容块：放在 afterBlockId 之后；为 null 时放在末尾（atStart 为 true 时放在最前面）。可选在同一步移除 removeBlockIds（同文档剪切粘贴，一步撤销） */
  | { type: 'insert-blocks'; blocks: Block[]; assets?: Record<string, Asset>; afterBlockId: string | null; atStart?: boolean; removeBlockIds?: string[] }
  /**
   * 撤销 / 重做。focus：执行时光标所在的输入框与位置；撤销后仍选中同一内容时，光标放回原处
   */
  /**
   * 在预览中选中文字后改格式。每个范围：所在内容块、段落路径、起止（第几个行内元素、第几个字）；
   * 选区跨几段时有几个范围，合为一步撤销
   */
  | { type: 'format-range'; ranges: TextRange[]; op: FormatOp }
  /** 设置段落对齐（在预览中选中文字后）：各段的路径；left 为清除对齐，回到样式默认 */
  | { type: 'set-align'; paragraphs: Array<{ blockId: string; path: ReadonlyArray<string | number> }>; align: 'left' | 'center' | 'right' }
  /** 在预览中拖动表格列边框后设置列宽（twip） */
  | { type: 'set-table-widths'; ref: InlineRef; widths: number[] }
  | { type: 'set-table-row-height'; ref: InlineRef; row: number; heightTwip: number | undefined }
  | { type: 'undo'; focus?: CaretAt }
  | { type: 'redo'; focus?: CaretAt }
  /** 切换到另一套格式预设（或保存覆盖当前预设后清除已被预设接管的行距 / 可选项覆写） */
  | { type: 'set-preset'; presetId: string; templateId?: string; clearOverrides?: boolean }
  /** 修改页眉文字或图片；image 为 null 表示移除该图片，asset 为新图片的资源 */
  | {
      type: 'update-header'
      patch?: Partial<Pick<PageHeader, 'left' | 'phone' | 'right'>>
      image?: { slot: HeaderImageSlot; value: PageHeader[HeaderImageSlot] | null; asset?: Asset }
    }

export interface QuestionPatch {
  blockId: string
  analysis?: RichText
  analysisFigures?: QuestionFigure[]
  answer?: RichText
  answerFigures?: QuestionFigure[]
  origin?: string
  knowledgePoints?: string[]
}

export function initEditorState(bundle: ProjectBundle): EditorState {
  return {
    screen: 'home',
    bundle,
    filePath: null,
    dirty: false,
    variant: 'teacher',
    selectedBlockId: null,
    revision: 0,
    focusRequest: null,
    linkOptionImages: false,
    history: EMPTY_HISTORY,
    savedProject: null
  }
}

/** 编辑器的状态更新（用于 useReducer） */
export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  return reduceAt(state, action, Date.now())
}

/** 先按动作修改，再记录撤销历史；now 为当前时间（测试中可指定） */
export function reduceAt(state: EditorState, action: EditorAction, now: number): EditorState {
  if (action.type === 'undo' || action.type === 'redo') return travel(state, action)
  if (action.type === 'renamed') {
    const project = { ...state.bundle.project, meta: { ...state.bundle.project.meta, title: action.title } }
    return {
      ...state,
      filePath: action.filePath,
      bundle: { ...state.bundle, project },
      savedProject: state.dirty ? state.savedProject : project
    }
  }
  const next = baseReducer(state, action)
  if (action.type === 'load' || action.type === 'close') return { ...next, history: EMPTY_HISTORY }
  // 只有工程内容（或资源）变化才记入历史
  if (next.bundle === state.bundle) return next
  const key = mergeKey(action)
  const h = state.history
  const merge = key !== null && key === h.lastKey && now - h.lastAt < MERGE_MS && h.past.length > 0
  const past = merge ? h.past : [...h.past, { bundle: state.bundle, selectedBlockId: state.selectedBlockId }].slice(-HISTORY_LIMIT)
  return { ...next, history: { past, future: [], lastKey: key, lastAt: now } }
}

/** 同一处的连续修改（如在同一个输入框中打字）合并为一步；其余操作各算一步 */
function mergeKey(action: EditorAction): string | null {
  switch (action.type) {
    case 'update-block':
      return `block:${action.blockId}`
    case 'set-title':
      return 'title'
    case 'update-header':
      return action.image === undefined ? 'header' : null
    case 'update-layout':
      return 'layout'
    default:
      return null
  }
}

function travel(state: EditorState, action: { type: 'undo' | 'redo'; focus?: CaretAt }): EditorState {
  const h = state.history
  const from = action.type === 'undo' ? h.past : h.future
  const target = from[from.length - 1]
  if (target === undefined) return state
  const current: Snapshot = { bundle: state.bundle, selectedBlockId: state.selectedBlockId }
  const rest = from.slice(0, -1)
  const history: History =
    action.type === 'undo'
      ? { past: rest, future: [...h.future, current], lastKey: null, lastAt: 0 }
      : { past: [...h.past, current], future: rest, lastKey: null, lastAt: 0 }
  // 撤销：选中被撤销的修改发生时选中的内容；重做：同理
  const selectedBlockId = target.selectedBlockId
  const sameBlock = selectedBlockId !== null && selectedBlockId === state.selectedBlockId
  return {
    ...state,
    bundle: target.bundle,
    selectedBlockId,
    history,
    dirty: target.bundle.project !== state.savedProject,
    // 属性面板的输入框重新读取内容
    revision: state.revision + 1,
    focusRequest:
      sameBlock && action.focus !== undefined
        ? { blockId: selectedBlockId, field: action.focus.field, paragraph: 0, before: '', after: '', caret: action.focus.caret, quiet: true, nonce: (state.focusRequest?.nonce ?? 0) + 1 }
        : state.focusRequest
  }
}

function baseReducer(state: EditorState, action: Exclude<EditorAction, { type: 'undo' } | { type: 'redo' } | { type: 'renamed' }>): EditorState {
  switch (action.type) {
    case 'load': {
      // 导入的题目（Word、墨案、图片）中嵌在题干里的表格移到 question.tables（打开的工程文件已在读取时移过）
      const blocks = liftAllTables(action.bundle.project.blocks)
      const bundle = blocks === action.bundle.project.blocks ? action.bundle : { ...action.bundle, project: { ...action.bundle.project, blocks } }
      return {
        ...state,
        screen: 'editor',
        bundle,
        filePath: action.filePath,
        dirty: false,
        selectedBlockId: null,
        savedProject: bundle.project
      }
    }
    case 'close':
      return { ...initEditorState(createEmptyBundle()), variant: state.variant, linkOptionImages: state.linkOptionImages }
    case 'saved':
      return { ...state, filePath: action.filePath, dirty: false, savedProject: state.bundle.project }
    case 'format-range': {
      let changed = false
      const next = withBlocks(state, (blocks) =>
        action.ranges.reduce(
          (acc, r) =>
            mapBlockById(acc, r.blockId, (b) => {
              const p = getAt(b, r.path) as RichParagraph | undefined
              if (p === undefined || !Array.isArray(p.inlines)) return b
              const out = formatParagraphRange(p, r.start, r.end, action.op)
              if (out === null) return b
              changed = true
              return replaceAt(b, r.path, out) as Block
            }),
          blocks
        )
      )
      // 属性面板的输入框重新读取内容
      return changed ? { ...next, revision: next.revision + 1 } : state
    }
    case 'set-align': {
      let changed = false
      const next = withBlocks(state, (blocks) =>
        action.paragraphs.reduce(
          (acc, r) =>
            mapBlockById(acc, r.blockId, (b) => {
              const p = getAt(b, r.path) as RichParagraph | undefined
              if (p === undefined || !Array.isArray(p.inlines)) return b
              const { align: _a, ...rest } = p.format ?? {}
              const format = action.align === 'left' ? rest : { ...rest, align: action.align }
              if ((p.format?.align ?? 'left') === action.align) return b
              changed = true
              return replaceAt(b, r.path, Object.keys(format).length > 0 ? { ...p, format } : { inlines: p.inlines }) as Block
            }),
          blocks
        )
      )
      // 属性面板的输入框重新读取（段落格式变了）
      return changed ? { ...next, revision: next.revision + 1 } : state
    }
    case 'set-table-widths':
    case 'set-table-row-height': {
      const { ref } = action
      let changed = false
      const next = withBlocks(state, (blocks) =>
        mapBlockById(blocks, ref.blockId, (b) => {
          const t = getAt(b, ref.path) as Inline | undefined
          if (t?.type !== 'table') return b
          const resized = action.type === 'set-table-widths'
            ? setColumnWidths(t, action.widths)
            : setRowHeight(t, action.row, action.heightTwip)
          if (resized === t) return b
          changed = true
          return replaceAt(b, ref.path, resized) as Block
        })
      )
      // 属性面板（表格编辑器读取的表格）随之更新
      return changed ? { ...next, revision: next.revision + 1 } : state
    }
    case 'set-file-path':
      return { ...state, filePath: action.filePath }
    case 'set-variant':
      return { ...state, variant: action.variant }
    case 'select':
      return {
        ...state,
        selectedBlockId: action.blockId,
        focusRequest:
          action.focus !== undefined && action.blockId !== null
            ? { ...action.focus, blockId: action.blockId, nonce: (state.focusRequest?.nonce ?? 0) + 1 }
            : state.focusRequest
      }
    case 'update-block':
      return withBlocks(state, (blocks) => mapBlockById(blocks, action.blockId, action.update))
    case 'update-blocks': {
      const ids = new Set(action.blockIds)
      if (ids.size === 0) return state
      let changed = false
      const next = withBlocks(state, (blocks) => {
        const mapped = blocks.map((b) => {
          if (ids.has(b.id)) {
            const updated = action.update(b)
            if (updated !== b) changed = true
            return updated
          }
          if (b.type === 'composite' && b.items.some((it) => ids.has(it.id))) {
            let itemsChanged = false
            const items = b.items.map((it) => {
              if (!ids.has(it.id)) return it
              const updated = action.update(it) as typeof it
              if (updated !== it) itemsChanged = true
              return updated
            })
            if (itemsChanged) {
              changed = true
              return { ...b, items }
            }
          }
          return b
        })
        return changed ? mapped : blocks
      })
      return changed ? { ...next, revision: next.revision + 1 } : state
    }
    case 'move-question-at':
      return withBlocks(state, (blocks) => moveQuestionAt(blocks, action.blockId, action.drop))
    case 'move-question-to':
      return withBlocks(state, (blocks) => moveQuestionTo(blocks, action.blockId, action.compositeId))
    case 'move-questions-to': {
      const ids = new Set(action.blockIds)
      if (ids.size === 0) return state
      let changed = false
      const next = withBlocks(state, (blocks) => {
        const ordered: string[] = []
        for (const b of blocks) {
          if (b.type === 'question' && ids.has(b.id)) ordered.push(b.id)
          else if (b.type === 'composite') {
            for (const it of b.items) {
              if (ids.has(it.id)) ordered.push(it.id)
            }
          }
        }
        // 移出综合题时按逆序依次置后，使原本在前的题目仍排在前面
        const seq = action.compositeId === null ? ordered.slice().reverse() : ordered
        let out = blocks
        for (const id of seq) out = moveQuestionTo(out, id, action.compositeId)
        if (out !== blocks) changed = true
        return out
      })
      return changed ? { ...next, revision: next.revision + 1 } : state
    }
    case 'split-composite': {
      const res = splitComposite(state.bundle.project.blocks, action.blockId)
      if (res === null) return state
      const next = withBlocks(state, () => res.blocks)
      return { ...next, selectedBlockId: res.firstId, revision: next.revision + 1 }
    }
    case 'merge-to-composite': {
      const res = mergeQuestionsToComposite(state.bundle.project.blocks, action.blockIds)
      if (res === null) return state
      const next = withBlocks(state, () => res.blocks)
      return { ...next, selectedBlockId: res.compositeId, revision: next.revision + 1 }
    }
    case 'convert-blocks': {
      const next = withBlocks(state, (blocks) => convertBlocksKind(blocks, action.blockIds, action.target))
      if (next === state) return state
      return { ...next, revision: state.revision + 1 }
    }
    case 'move-block':
      return withBlocks(state, (blocks) => {
        if (findSubQuestion(blocks, action.blockId) !== null) return moveSubQuestion(blocks, action.blockId, action.delta)
        // 题目（含综合题中的小题）：可以移出、移进综合题
        const isQuestion = blocks.some((b) => (b.id === action.blockId && b.type === 'question') || (b.type === 'composite' && b.items.some((it) => it.id === action.blockId)))
        if (isQuestion) return moveQuestion(blocks, action.blockId, action.delta)
        const swapIn = <T>(list: T[], i: number): T[] => {
          const j = i + action.delta
          if (i === -1 || j < 0 || j >= list.length) return list
          const next = list.slice()
          ;[next[i], next[j]] = [next[j]!, next[i]!]
          return next
        }
        const i = blocks.findIndex((b) => b.id === action.blockId)
        return i !== -1 ? swapIn(blocks, i) : blocks
      })
    case 'move-block-to': {
      const next = withBlocks(state, (blocks) => {
        const from = blocks.findIndex((b) => b.id === action.blockId)
        if (from === -1) return blocks
        let to = Math.max(0, Math.min(blocks.length, action.toIndex))
        if (to > from) to -= 1
        if (to === from) return blocks
        const out = blocks.slice()
        const [moved] = out.splice(from, 1)
        out.splice(to, 0, moved!)
        return out
      })
      return { ...next, selectedBlockId: action.blockId }
    }
    case 'delete-block': {
      const subDeleted = deleteSubQuestion(state.bundle.project.blocks, action.blockId)
      if (subDeleted !== null) {
        const next = withBlocks(state, () => subDeleted.blocks)
        return next.selectedBlockId === action.blockId ? { ...next, selectedBlockId: subDeleted.nextSelectedId } : next
      }
      const next = withBlocks(state, (blocks) =>
        blocks
          .filter((b) => b.id !== action.blockId)
          .map((b) => (b.type === 'composite' && b.items.some((it) => it.id === action.blockId) ? { ...b, items: b.items.filter((it) => it.id !== action.blockId) } : b))
      )
      return next.selectedBlockId === action.blockId ? { ...next, selectedBlockId: null } : next
    }
    case 'delete-blocks': {
      const ids = new Set(action.blockIds)
      if (ids.size === 0) return state
      let changed = false
      const next = withBlocks(state, (blocks) => {
        const out: Block[] = []
        for (const b of blocks) {
          if (ids.has(b.id)) {
            changed = true
            continue
          }
          if (b.type === 'composite' && b.items.some((it) => ids.has(it.id))) {
            changed = true
            out.push({ ...b, items: b.items.filter((it) => !ids.has(it.id)) })
            continue
          }
          out.push(b)
        }
        return changed ? out : blocks
      })
      if (!changed) return state
      return next.selectedBlockId !== null && ids.has(next.selectedBlockId) ? { ...next, selectedBlockId: null } : next
    }
    case 'update-header': {
      const { project, assets } = state.bundle
      const header: PageHeader = { ...project.header, ...action.patch }
      let nextAssets = assets
      if (action.image !== undefined) {
        const { slot, value, asset } = action.image
        if (value === null) delete header[slot]
        else if (value !== undefined) header[slot] = value
        if (asset !== undefined) nextAssets = { ...assets, [asset.id]: asset }
      }
      const next = touch(state, { ...project, header })
      return { ...next, bundle: { ...next.bundle, assets: nextAssets } }
    }
    case 'replace-figure-assets': {
      if (action.changes.length === 0) return state
      const next = withBlocks(state, (blocks) => replaceFigureAssets(blocks, action.changes))
      const assets = { ...next.bundle.assets }
      for (const a of action.assets) assets[a.id] = a
      return { ...next, bundle: { ...next.bundle, assets } }
    }
    case 'patch-questions': {
      if (action.patches.length === 0) return state
      const byId = new Map<string, QuestionPatch>(action.patches.map((p) => [p.blockId, p]))
      const applyQuestion = (q: Question, p: QuestionPatch): Question => ({
        ...q,
        ...(p.analysis !== undefined ? { analysis: p.analysis } : {}),
        ...(p.analysisFigures !== undefined ? { analysisFigures: p.analysisFigures } : {}),
        ...(p.answer !== undefined ? { answer: p.answer } : {}),
        ...(p.answerFigures !== undefined ? { answerFigures: p.answerFigures } : {}),
        ...(p.origin !== undefined ? { origin: p.origin } : {}),
        ...(p.knowledgePoints !== undefined ? { knowledgePoints: p.knowledgePoints } : {})
      })
      let changed = false
      const next = withBlocks(state, (blocks) => {
        const mapped = blocks.map((b) => {
          if (b.type === 'question') {
            const p = byId.get(b.id)
            if (p === undefined) return b
            changed = true
            return { ...b, question: applyQuestion(b.question, p) }
          }
          if (b.type === 'composite' && b.items.some((it) => byId.has(it.id))) {
            let itemChanged = false
            const items = b.items.map((it) => {
              const p = byId.get(it.id)
              if (p === undefined) return it
              itemChanged = true
              return { ...it, question: applyQuestion(it.question, p) }
            })
            if (itemChanged) {
              changed = true
              return { ...b, items }
            }
          }
          return b
        })
        return changed ? mapped : blocks
      })
      if (!changed) return state
      const assets = action.assets !== undefined ? { ...next.bundle.assets, ...action.assets } : next.bundle.assets
      const firstId = action.patches[0]?.blockId
      return {
        ...next,
        ...(firstId !== undefined ? { selectedBlockId: firstId } : {}),
        revision: state.revision + 1,
        bundle: { ...next.bundle, assets }
      }
    }
    case 'add-asset':
      return { ...state, bundle: { ...state.bundle, assets: { ...state.bundle.assets, [action.asset.id]: action.asset } } }
    case 'insert-blocks': {
      if (action.blocks.length === 0) return state
      const added = liftAllTables(action.blocks)
      const removeSet = action.removeBlockIds !== undefined && action.removeBlockIds.length > 0 ? new Set(action.removeBlockIds) : null
      const next = withBlocks(state, (blocks) => {
        let inserted: Block[]
        if (action.atStart === true) {
          inserted = [...added, ...blocks]
        } else if (action.afterBlockId === null) {
          inserted = [...blocks, ...added]
        } else {
          const i = blocks.findIndex((b) => b.id === action.afterBlockId)
          if (i !== -1) {
            inserted = [...blocks.slice(0, i + 1), ...added, ...blocks.slice(i + 1)]
          } else {
            // 若选中的是综合题内的某道小题：待插入的全是题目时紧贴插到它下方（留在综合题内）；否则插到该综合题后面
            let matched: Block[] | null = null
            for (let ci = 0; ci < blocks.length; ci++) {
              const cb = blocks[ci]!
              if (cb.type !== 'composite') continue
              const ki = cb.items.findIndex((it) => it.id === action.afterBlockId)
              if (ki === -1) continue
              if (added.every((b) => b.type === 'question')) {
                const items = [...cb.items.slice(0, ki + 1), ...(added as QuestionBlock[]), ...cb.items.slice(ki + 1)]
                matched = blocks.map((b, idx) => (idx === ci ? { ...cb, items } : b))
              } else {
                matched = [...blocks.slice(0, ci + 1), ...added, ...blocks.slice(ci + 1)]
              }
              break
            }
            inserted = matched ?? [...blocks, ...added]
          }
        }
        if (removeSet === null) return inserted
        return inserted
          .filter((b) => !removeSet.has(b.id))
          .map((b) => (b.type === 'composite' && b.items.some((it) => removeSet.has(it.id)) ? { ...b, items: b.items.filter((it) => !removeSet.has(it.id)) } : b))
      })
      return {
        ...next,
        selectedBlockId: added[0]!.id,
        bundle: { ...next.bundle, assets: { ...next.bundle.assets, ...action.assets } }
      }
    }
    case 'update-figure': {
      const { ref, patch } = action
      const next = withBlocks(state, (blocks) =>
        mapBlockById(blocks, ref.blockId, (b) =>
          withFigures(b, ref.list, (figs: QuestionFigure[]) => figs.map((f, i) => (i === ref.figureIndex ? { ...f, ...patch } : f)), ref.subQuestionId)
        )
      )
      // 属性面板中的宽度等数值随之更新
      return { ...next, revision: state.revision + 1 }
    }
    case 'move-figure': {
      const { blocks, movedRef } = moveFigure(state.bundle.project.blocks, action.from, action.to)
      if (movedRef === null) return state
      const next = withBlocks(state, () => blocks)
      const targetId = movedRef.subQuestionId ?? movedRef.blockId
      return {
        ...next,
        selectedBlockId: targetId,
        revision: state.revision + 1,
        focusRequest: {
          blockId: targetId,
          field: figureFieldId(listKeyOf(movedRef), movedRef.figureIndex),
          paragraph: 0,
          before: '',
          after: '',
          nonce: state.revision + 1
        }
      }
    }
    case 'move-image': {
      const { blocks, moved } = moveImage(state.bundle.project.blocks, action.from, action.to)
      if (moved === null) return state
      const next = withBlocks(state, () => blocks)
      const targetBlockId = moved.ref.subQuestionId ?? moved.ref.blockId
      const field = moved.kind === 'figure' ? figureFieldId(listKeyOf(moved.ref), moved.ref.figureIndex) : `option:${moved.ref.option}`
      return {
        ...next,
        selectedBlockId: targetBlockId,
        revision: state.revision + 1,
        focusRequest: {
          blockId: targetBlockId,
          field,
          paragraph: 0,
          before: '',
          after: '',
          nonce: state.revision + 1
        }
      }
    }
    case 'replace-inline': {
      const { ref, inline } = action
      const next = withBlocks(state, (blocks) => mapBlockById(blocks, ref.blockId, (b) => replaceAt(b, ref.path, inline) as Block))
      const keepSubSelected = findSubQuestion(next.bundle.project.blocks, state.selectedBlockId)?.parent.id === ref.blockId
      return { ...next, selectedBlockId: keepSubSelected ? state.selectedBlockId : ref.blockId, revision: state.revision + 1 }
    }
    case 'refresh-inspector':
      return { ...state, revision: state.revision + 1 }
    case 'set-link-option-images':
      return { ...state, linkOptionImages: action.value }
    case 'update-layout':
      return touch(state, { ...state.bundle.project, layout: action.layout })
    case 'set-preset': {
      const { project } = state.bundle
      let layout = project.layout
      if (action.clearOverrides === true) {
        const { lineSpacing: _ls, questionFields: _qf, keepTableTogether: _kt, ...rest } = layout
        layout = rest
      }
      const next = touch(state, {
        ...project,
        presetId: action.presetId,
        ...(action.templateId !== undefined ? { templateId: action.templateId } : {}),
        layout
      })
      return { ...next, revision: state.revision + 1 }
    }
    case 'set-title': {
      const { project } = state.bundle
      return touch(state, { ...project, meta: { ...project.meta, title: action.title } })
    }
  }
}

function withBlocks(state: EditorState, fn: (blocks: Block[]) => Block[]): EditorState {
  const { project } = state.bundle
  const blocks = fn(project.blocks)
  if (blocks === project.blocks) return state
  return touch(state, { ...project, blocks })
}

function touch(state: EditorState, project: ProjectBundle['project']): EditorState {
  return {
    ...state,
    dirty: true,
    bundle: {
      ...state.bundle,
      project: { ...project, meta: { ...project.meta, updatedAt: new Date().toISOString() } }
    }
  }
}

/**
 * 按路径不可变地替换对象中的值。路径最后一项是数组下标时，value 为 null 表示删除该项。
 */
function getAt(obj: unknown, path: ReadonlyArray<string | number>): unknown {
  let cur = obj
  for (const k of path) {
    if (cur === null || typeof cur !== 'object') return undefined
    cur = (cur as Record<string | number, unknown>)[k]
  }
  return cur
}

function replaceAt(obj: unknown, path: ReadonlyArray<string | number>, value: unknown): unknown {
  const [head, ...rest] = path
  if (head === undefined) return value
  if (Array.isArray(obj)) {
    const i = head as number
    if (rest.length === 0 && value === null) return obj.filter((_, j) => j !== i)
    return obj.map((item, j) => (j === i ? replaceAt(item, rest, value) : item))
  }
  const record = obj as Record<string, unknown>
  return { ...record, [head]: replaceAt(record[head as string], rest, value) }
}

export { findSubQuestion, mapSubQuestionById, type LocatedSubQuestion }

/** 按 ID 修改内容块：顶层的块，或综合题中的小题 */
export function mapBlockById(blocks: Block[], id: string, fn: (b: Block) => Block): Block[] {
  return blocks.map((b) => {
    if (b.id === id) return fn(b)
    if (b.type === 'composite' && b.items.some((it) => it.id === id)) {
      return { ...b, items: b.items.map((it) => (it.id === id ? (fn(it) as typeof it) : it)) }
    }
    return b
  })
}

/** 按 ID 查找内容块（含综合题中的小题） */
export function findBlock(blocks: Block[], id: string | null): Block | null {
  if (id === null) return null
  for (const b of blocks) {
    if (b.id === id) return b
    if (b.type === 'composite') {
      const item = b.items.find((it) => it.id === id)
      if (item !== undefined) return item
    }
  }
  return null
}
