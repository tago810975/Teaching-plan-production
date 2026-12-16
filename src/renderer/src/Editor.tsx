/**
 * 编辑界面：工具栏 + 大纲 / 分页预览 / 属性面板。
 */
import { useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState, type Dispatch } from 'react'
import { buildDocument } from '@core/document/build'
import type { FigureListName, OptionImageRef } from '@core/document/ir'
import { getPreset } from '@core/presets'
import { resizeOptionImage, scaleOptionImages } from '@core/model/option-images'
import type { Variant, Asset, HeaderImage, ProjectBundle } from '@core/model/types'
import type { ExtractMode } from '@core/model/extract-sections'
import { AddMenu } from './AddMenu'
import { Splitter } from './layout/Splitter'
import { usePanelWidths } from './layout/usePanelWidths'
import { ErrorBanner } from './ErrorBanner'
import { ImportNotice } from './ImportNotice'
import { ExportDialog, ExportDoneNotice } from './export/ExportDialog'
import { BatchQuestionQuickMenu, BlockQuickMenu, SubQuestionQuickMenu } from './BlockQuickMenu'
import { ContextMenu } from './home/ContextMenu'
import { figureLabel } from './figures/FigureBatchDialog'
import { FigureAdjustDialog } from './figures/FigureAdjustDialog'
import { FigureTransferDialog } from './figures/FigureTransferDialog'
import { ExtractSectionsDialog } from './ExtractSectionsDialog'
import { findBlockRecursive, type TransferImageSource } from '@core/model/figure-lists'
import { subQuestionNumber } from '@core/model/sub-questions'
import { FigureActionsContext, sharpenAsset, type FigureActions } from './figures/figure-actions'
import { FigureClickContext } from './preview/image-menu'
import { figureFieldId, figureRefKey, listFigures, listKeyOf, type EditableFigureRef } from '@core/model/figure-refs'
import type { FigureRef } from '@core/document/ir'
import type { FigureBatchInitial } from './state/figureRedrawSession'
import { FigureQuickMenu, OptionImageQuickMenu } from './ImageQuickMenu'
import type { ImageTarget } from './preview/image-menu'
import { FormulaEditorProvider, useOpenFormulaEditor } from './formula/context'
import { ommlToLatex } from '@core/math/omml-to-latex'
import type { MathRun, ParagraphFocus } from './preview/DocParagraphView'
import { FieldFocusContext } from './panels/fieldFocus'
import type { ExportFormat } from '@shared/export-name'
import type { ImportReport } from '@shared/ipc'
import type { Block } from '@core/model/types'
import { Inspector } from './panels/Inspector'
import { Outline } from './panels/Outline'
import { NoirGround } from './theme/NoirGround'
import { TideGround } from './theme/TideGround'
import {
  listOutlineBlockIds,
  pruneBlockSelection,
  selectBlockRange,
  toggleBlockSelection
} from './panels/outline-selection'
import { useAssetUrls } from './preview/assets'
import { Preview } from './preview/Preview'
import { findBlock, findSubQuestion, HEADER_SELECTION, LAYOUT_SELECTION, type EditorAction, type EditorState } from './state/store'
import { clearBlockClipboard, getBlockClipboard, setBlockClipboard, takeBlocksForPaste, useBlockClipboard } from './state/blockClipboard'
import { collectBlocksByIds } from '@core/model/block-clipboard'
import { useMathUpright } from './state/mathUpright'
import { usePresetsVersion } from './state/presetsStore'
import { useShortcuts } from './state/shortcuts'
import { useDefaultPreviewZoom } from './state/previewZoom'
import {
  DEFAULT_SHORTCUTS,
  PREVIEW_PAN_STEP,
  PREVIEW_ZOOM_MAX,
  PREVIEW_ZOOM_MIN,
  formatShortcutLabel,
  matchesShortcut,
  stepPreviewZoom
} from '@shared/shortcuts'

function isEditableTarget(el: EventTarget | null): boolean {
  if (!(el instanceof Element)) return false
  return el.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]') !== null
}

function hasSelectedText(): boolean {
  const sel = window.getSelection()
  return sel !== null && !sel.isCollapsed && sel.toString().length > 0
}

/** 编辑器用到的文件操作（作用于本标签页） */
export interface EditorFiles {
  save(saveAs?: boolean): Promise<boolean>
  rename(newStem: string): Promise<string | null>
  /** 回到首页（不关闭本标签页） */
  goHome(): void
  /** 在新标签页打开工程（如提取出的独立作业册 / 知识梳理） */
  openBundle?(bundle: ProjectBundle, filePath: string | null): void
}

interface Props {
  state: EditorState
  dispatch: Dispatch<EditorAction>
  files: EditorFiles
  /**
   * 后台标签页的编辑器：保留着（切回来时不必重新排版、测量分页、渲染），但隐藏、不可交互，
   * 不响应快捷键与菜单命令
   */
  inactive?: boolean
  /** 所属标签页（恢复滚动位置时用来找到本编辑器的预览） */
  tabId?: string
  error: string | null
  onDismissError: () => void
  importReport: ImportReport | null
  onImportReport: (report: ImportReport | null) => void
  onError: (message: string) => void
  exportOpen: boolean
  exportFormats?: ExportFormat[] | undefined
  onExportOpenChange: (open: boolean) => void
  onOpenImageImport: (kind: 'questions' | 'knowledge') => void
  onOpenFigureBatch: (initial?: FigureBatchInitial) => void
  onOpenZujuanSearch?: () => void
  onOpenAnalysisAssist?: () => void
}

const VARIANTS: ReadonlyArray<readonly [Variant, string]> = [
  ['teacher', '教师版（教案）'],
  ['student', '学生版（学案）']
]

export function Editor(props: Props) {
  return (
    <FormulaEditorProvider>
      <EditorBody {...props} />
    </FormulaEditorProvider>
  )
}

function EditorBody({
  state,
  dispatch,
  files,
  error,
  onDismissError,
  importReport,
  onImportReport,
  onError,
  exportOpen,
  exportFormats,
  onExportOpenChange,
  onOpenImageImport,
  onOpenFigureBatch,
  onOpenZujuanSearch,
  onOpenAnalysisAssist,
  inactive: inactiveProp,
  tabId
}: Props) {
  const [exportedFiles, setExportedFiles] = useState<string[] | null>(null)
  const { widths: panelWidths, setWidth: setPanelWidth, reset: resetPanel } = usePanelWidths()
  const [titleDraft, setTitleDraft] = useState(state.bundle.project.meta.title)
  const titleBusy = useRef(false)
  useEffect(() => {
    setTitleDraft(state.bundle.project.meta.title)
  }, [state.bundle.project.meta.title, state.filePath])
  const commitTitle = (): void => {
    if (titleBusy.current) return
    const next = titleDraft.trim()
    if (next === '' || next === state.bundle.project.meta.title) {
      setTitleDraft(state.bundle.project.meta.title)
      return
    }
    titleBusy.current = true
    void files.rename(next).then((err) => {
      if (err !== null) setTitleDraft(state.bundle.project.meta.title)
    }).finally(() => {
      titleBusy.current = false
    })
  }
  const panelWidthsRef = useRef(panelWidths)
  panelWidthsRef.current = panelWidths
  const workspaceRef = useRef<HTMLElement>(null)
  const [workspaceWidth, setWorkspaceWidth] = useState(0)
  useEffect(() => {
    const el = workspaceRef.current
    if (el === null) return
    const observer = new ResizeObserver(([entry]) => {
      const total = entry?.contentRect.width ?? 0
      setWorkspaceWidth(total)
      // 窗口变窄时，两侧栏让出空间，保证预览区不被挤没
      setPanelWidth('left', panelWidthsRef.current.left, total)
      setPanelWidth('right', panelWidthsRef.current.right, total)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [setPanelWidth])
  const openFormula = useOpenFormulaEditor()

  /** 在预览中点击公式：打开编辑器。导入的公式先转为 LaTeX；未修改则保留原始 Word 公式 */
  const editMath = useCallback(
    (run: MathRun) => {
      const ref = run.ref
      if (ref === undefined || openFormula === null) return
      const initialLatex = run.latex ?? (run.omml !== undefined ? ommlToLatex(run.omml).latex : '')
      const initialDisplay = run.display === true
      openFormula({
        mode: 'edit',
        initialLatex,
        initialDisplay,
        onSave: (latex, display) => {
          if (latex === initialLatex && display === initialDisplay) return
          dispatch({ type: 'replace-inline', ref, inline: { type: 'math', latex, ...(display ? { display: true } : {}) } })
        },
        onDelete: () => dispatch({ type: 'replace-inline', ref, inline: null })
      })
    },
    [openFormula, dispatch]
  )
  const { project, assets } = state.bundle
  const presetsVersion = usePresetsVersion()
  const preset = getPreset(project.presetId)
  const [templateSectionIcon, setTemplateSectionIcon] = useState<{ icon: HeaderImage; asset: Asset } | null>(null)
  useEffect(() => {
    let cancelled = false
    setTemplateSectionIcon(null)
    void window.api.getTemplateDefaults(project.templateId, project.presetId).then((res) => {
      if (cancelled || !res.ok) return
      const icon = res.value.sectionIcon
      const asset = icon !== undefined ? res.value.assets[icon.assetId] : undefined
      if (icon !== undefined && asset !== undefined) setTemplateSectionIcon({ icon, asset })
    })
    return () => {
      cancelled = true
    }
  }, [project.templateId, project.presetId, presetsVersion])

  // 预览使用延迟值：快速输入时优先保证输入框流畅，预览稍后跟上
  const deferredProject = useDeferredValue(project)
  const ir = useMemo(() => buildDocument(deferredProject, state.variant), [deferredProject, state.variant, presetsVersion])
  const assetUrls = useAssetUrls(assets)
  const [pageCount, setPageCount] = useState(1)
  const [blockPageNumbers, setBlockPageNumbers] = useState<ReadonlyMap<string, number>>(() => new Map())

  const questionNumbers = useMemo(() => {
    const map = new Map<string, string>()
    for (const p of ir.paragraphs) {
      if (p.style === 'question' && p.label !== undefined && !map.has(p.sourceBlockId)) {
        map.set(p.sourceBlockId, p.label)
      }
    }
    return map
  }, [ir])

  const selectedBlock = findBlock(project.blocks, state.selectedBlockId)
  const selectedSub = selectedBlock === null ? findSubQuestion(project.blocks, state.selectedBlockId) : null

  // 预览中缩放选项图片：单张等比例缩放，或全部按同一比例缩放（支持大题与附属小问）
  const resizeOptionImageFromPreview = useCallback(
    (ref: OptionImageRef, widthEmu: number, group: boolean) => {
      dispatch({
        type: 'update-block',
        blockId: ref.blockId,
        update: (b) => {
          if (b.type !== 'question') return b
          if (ref.subQuestionId !== undefined) {
            const sq = b.question.subQuestions.find((s) => s.id === ref.subQuestionId)
            const image = sq?.options?.[ref.option]?.content.inlines[ref.inline]
            if (image?.type !== 'image') return b
            const nextSub = group
              ? scaleOptionImages(sq!, widthEmu / image.widthEmu)
              : resizeOptionImage(sq!, { option: ref.option, inline: ref.inline }, widthEmu)
            return nextSub === sq ? b : { ...b, question: { ...b.question, subQuestions: b.question.subQuestions.map((s) => (s.id === sq!.id ? nextSub : s)) } }
          }
          const image = b.question.options[ref.option]?.content.inlines[ref.inline]
          if (image?.type !== 'image') return b
          const question = group
            ? scaleOptionImages(b.question, widthEmu / image.widthEmu)
            : resizeOptionImage(b.question, { option: ref.option, inline: ref.inline }, widthEmu)
          return question === b.question ? b : { ...b, question }
        }
      })
    },
    [dispatch]
  )
  const headerSelected = state.selectedBlockId === HEADER_SELECTION
  const outlineBlockIds = useMemo(() => listOutlineBlockIds(project.blocks), [project.blocks])
  const [selectedBlockIds, setSelectedBlockIds] = useState<string[]>([])
  const [selectionAnchorId, setSelectionAnchorId] = useState<string | null>(null)
  const activeSelectedBlocks = useMemo(
    () => pruneBlockSelection(selectedBlockIds, outlineBlockIds),
    [selectedBlockIds, outlineBlockIds]
  )
  const clearMultiSelect = useCallback(() => {
    setSelectedBlockIds([])
    setSelectionAnchorId(null)
  }, [])
  const select = useCallback(
    (blockId: string, focus?: ParagraphFocus) => {
      setSelectedBlockIds([])
      setSelectionAnchorId(outlineBlockIds.includes(blockId) ? blockId : null)
      dispatch({ type: 'select', blockId, ...(focus !== undefined ? { focus } : {}) })
    },
    [dispatch, outlineBlockIds]
  )
  const selectHeader = useCallback(() => {
    clearMultiSelect()
    dispatch({ type: 'select', blockId: HEADER_SELECTION })
  }, [clearMultiSelect, dispatch])

  const fallbackEditorId = useId()
  const editorKey = tabId ?? fallbackEditorId
  const clipboard = useBlockClipboard()
  const shortcuts = useShortcuts()
  const defaultPreviewZoom = useDefaultPreviewZoom()
  const [customZoomFactor, setCustomZoomFactor] = useState<number | null>(null)
  const previewZoomFactor = customZoomFactor ?? defaultPreviewZoom
  const [panRequest, setPanRequest] = useState<{ deltaX: number; nonce: number } | null>(null)
  const [resetScrollNonce, setResetScrollNonce] = useState(0)
  const zoomPreviewIn = useCallback(() => {
    setCustomZoomFactor((z) => stepPreviewZoom(z ?? defaultPreviewZoom, 1))
  }, [defaultPreviewZoom])
  const zoomPreviewOut = useCallback(() => {
    setCustomZoomFactor((z) => stepPreviewZoom(z ?? defaultPreviewZoom, -1))
  }, [defaultPreviewZoom])
  const stepPreviewZoomBy = useCallback(
    (direction: 1 | -1) => {
      setCustomZoomFactor((z) => stepPreviewZoom(z ?? defaultPreviewZoom, direction))
    },
    [defaultPreviewZoom]
  )
  const resetPreviewZoom = useCallback(() => {
    setCustomZoomFactor(null)
    setResetScrollNonce((n) => n + 1)
  }, [])
  const panPreview = useCallback((deltaX: number) => {
    setPanRequest((r) => ({ deltaX, nonce: (r?.nonce ?? 0) + 1 }))
  }, [])
  const cutBlockIds = useMemo<ReadonlySet<string>>(() => {
    const set = new Set<string>()
    if (clipboard?.mode !== 'cut' || clipboard.cutSource?.editorKey !== editorKey) return set
    for (const id of clipboard.cutSource.blockIds) {
      set.add(id)
      const b = project.blocks.find((x) => x.id === id)
      if (b?.type === 'composite') {
        for (const it of b.items) set.add(it.id)
      }
    }
    return set
  }, [clipboard, editorKey, project.blocks])

  const inactive = inactiveProp === true
  useEffect(() => {
    if (inactive) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        const cb = getBlockClipboard()
        if (cb?.mode === 'cut' && cb.cutSource?.editorKey === editorKey) clearBlockClipboard()
        clearMultiSelect()
        dispatch({ type: 'select', blockId: null })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [clearMultiSelect, dispatch, editorKey, inactive])

  // 撤销 / 重做：工具栏按钮、Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z、“编辑”菜单
  const travel = useCallback(
    (kind: 'undo' | 'redo') => {
      const el = document.activeElement
      // 对话框（如公式编辑）中仍用输入框自己的撤销
      if (el instanceof HTMLElement && el.closest('dialog[open]') !== null) {
        document.execCommand(kind)
        return
      }
      // 记下光标所在的输入框，撤销后放回原处
      const field = el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement ? el.dataset.fieldId : undefined
      const caret = field !== undefined ? ((el as HTMLInputElement).selectionStart ?? 0) : 0
      dispatch({ type: kind, ...(field !== undefined ? { focus: { field, caret } } : {}) })
    },
    [dispatch]
  )
  useEffect(() => {
    // 后台标签页不响应撤销快捷键与菜单命令
    if (inactive) return
    const secondaryRedoAllowed =
      shortcuts.redo === DEFAULT_SHORTCUTS.redo &&
      Object.values(shortcuts).every((combo) => combo !== 'Ctrl+Shift+Z')
    const onKey = (e: KeyboardEvent): void => {
      // 有对话框开着时（表格编辑器、公式编辑……）由对话框自己处理撤销；
      // 焦点可能不在对话框里（如点过的按钮变为不可用后），所以按“是否有对话框”判断
      if (document.querySelector('dialog[open]') !== null) return
      let kind: 'undo' | 'redo' | null = null
      if (matchesShortcut(e, shortcuts.undo)) {
        kind = 'undo'
      } else if (matchesShortcut(e, shortcuts.redo)) {
        kind = 'redo'
      } else if (secondaryRedoAllowed && matchesShortcut(e, 'Ctrl+Shift+Z')) {
        kind = 'redo'
      }
      if (kind === null) return
      e.preventDefault()
      travel(kind)
    }
    // 捕获阶段：先于输入框自己的撤销
    window.addEventListener('keydown', onKey, true)
    const off = window.api.onMenuCommand((command) => {
      if (command === 'undo' || command === 'redo') travel(command)
    })
    return () => {
      window.removeEventListener('keydown', onKey, true)
      off()
    }
  }, [travel, inactive, shortcuts])

  // 预览放缩与左右平移快捷键
  useEffect(() => {
    if (inactive) return
    const onKey = (e: KeyboardEvent): void => {
      if (document.querySelector('dialog[open]') !== null) return
      if (matchesShortcut(e, shortcuts.previewZoomIn)) {
        e.preventDefault()
        e.stopPropagation()
        zoomPreviewIn()
      } else if (matchesShortcut(e, shortcuts.previewZoomOut)) {
        e.preventDefault()
        e.stopPropagation()
        zoomPreviewOut()
      } else if (matchesShortcut(e, shortcuts.previewZoomReset)) {
        e.preventDefault()
        e.stopPropagation()
        resetPreviewZoom()
      } else if (matchesShortcut(e, shortcuts.previewPanLeft)) {
        e.preventDefault()
        e.stopPropagation()
        panPreview(-PREVIEW_PAN_STEP)
      } else if (matchesShortcut(e, shortcuts.previewPanRight)) {
        e.preventDefault()
        e.stopPropagation()
        panPreview(PREVIEW_PAN_STEP)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [inactive, panPreview, resetPreviewZoom, shortcuts, zoomPreviewIn, zoomPreviewOut])
  // 快捷窗口：右键内容（预览或大纲）弹出版式窗口，右键图片弹出图片窗口
  const [quickMenu, setQuickMenu] = useState<
    | { kind: 'block'; blockId: string; x: number; y: number; stage?: boolean; paragraphIndex?: number }
    | { kind: 'batch-questions'; blockIds: string[]; x: number; y: number }
    | { kind: 'figure'; blockId: string; subQuestionId?: string; figureIndex: number; list?: FigureListName; x: number; y: number }
    | { kind: 'option'; blockId: string; ref: OptionImageRef; x: number; y: number }
    | null
  >(null)
  const openQuickMenu = useCallback(
    (blockId: string, x: number, y: number) => {
      setSelectedBlockIds([])
      setSelectionAnchorId(outlineBlockIds.includes(blockId) ? blockId : null)
      dispatch({ type: 'select', blockId })
      setQuickMenu({ kind: 'block', blockId, x, y })
    },
    [dispatch, outlineBlockIds]
  )
  const openBatchQuestionMenu = useCallback((blockIds: string[], x: number, y: number) => {
    setQuickMenu({ kind: 'batch-questions', blockIds, x, y })
  }, [])
  // 在预览中右键：空间大，风格主题可以用更张扬的样式（stage）；大纲里右键保持紧凑的常规样式
  const openStageMenu = useCallback(
    (blockId: string, x: number, y: number, paragraphIndex?: number) => {
      setSelectedBlockIds([])
      setSelectionAnchorId(outlineBlockIds.includes(blockId) ? blockId : null)
      dispatch({ type: 'select', blockId })
      setQuickMenu({ kind: 'block', blockId, x, y, stage: true, paragraphIndex })
    },
    [dispatch, outlineBlockIds]
  )
  const openImageMenu = useCallback(
    (target: ImageTarget, x: number, y: number) => {
      clearMultiSelect()
      dispatch({ type: 'select', blockId: target.ref.subQuestionId ?? target.ref.blockId })
      setQuickMenu(
        target.kind === 'figure'
          ? {
              kind: 'figure',
              blockId: target.ref.blockId,
              ...(target.ref.subQuestionId !== undefined ? { subQuestionId: target.ref.subQuestionId } : {}),
              figureIndex: target.ref.figureIndex,
              ...(target.ref.list !== undefined ? { list: target.ref.list } : {}),
              x,
              y
            }
          : { kind: 'option', blockId: target.ref.blockId, ref: target.ref, x, y }
      )
    },
    [clearMultiSelect, dispatch]
  )
  const closeQuickMenu = useCallback(() => setQuickMenu(null), [])
  const quickBlock = quickMenu !== null && quickMenu.kind !== 'batch-questions' ? findBlock(project.blocks, quickMenu.blockId) : null
  const quickSub = quickMenu !== null && quickMenu.kind === 'block' && quickBlock === null ? findSubQuestion(project.blocks, quickMenu.blockId) : null
  const canUndo = state.history.past.length > 0
  const canRedo = state.history.future.length > 0

  /** 插入位置：选中内容之后；选中附属小问时放在所属大题之后；未选中或选中页眉时放在末尾 */
  const insertAfter = selectedBlock?.id ?? selectedSub?.parent.id ?? null
  const addBlock = (block: Block | Block[], extraAssets?: Record<string, Asset>): void => {
    if (!Array.isArray(block) && block.type === 'toc') {
      const existing = project.blocks.find((b) => b.type === 'toc')
      if (existing !== undefined) {
        clearMultiSelect()
        dispatch({ type: 'select', blockId: existing.id })
        setReveal((r) => ({ id: existing.id, nonce: (r?.nonce ?? 0) + 1 }))
        return
      }
      dispatch({
        type: 'insert-blocks',
        blocks: [block],
        ...(extraAssets !== undefined ? { assets: extraAssets } : {}),
        afterBlockId: null,
        atStart: true
      })
      return
    }
    dispatch({
      type: 'insert-blocks',
      blocks: Array.isArray(block) ? block : [block],
      ...(extraAssets !== undefined ? { assets: extraAssets } : {}),
      afterBlockId: insertAfter
    })
  }
  const importWord = async (asKnowledge = false): Promise<void> => {
    // 按本工程的格式预设整理导入的内容；asKnowledge：按知识点导入
    const result = await window.api.importDocx(project.presetId, asKnowledge)
    if (!result.ok) onError(result.error)
    else if (result.value !== null) {
      const { blocks, assets, report } = result.value
      dispatch({ type: 'insert-blocks', blocks, assets, afterBlockId: insertAfter })
      onImportReport(report)
    }
  }

  // 从图片导入菜单位置（弹窗由工作区统一保活管理，收起到后台时可继续编辑）
  const [importMenu, setImportMenu] = useState<{ x: number; y: number; kind: 'questions' | 'knowledge' } | null>(null)
  const [extractMenu, setExtractMenu] = useState<{ x: number; y: number } | null>(null)
  const [extractModal, setExtractModal] = useState<{ mode: ExtractMode; defaultDir: string } | null>(null)
  const openExtract = useCallback(
    async (mode: ExtractMode) => {
      const defaultDir = await window.api.defaultExportDir(state.filePath)
      setExtractModal({ mode, defaultDir })
    },
    [state.filePath]
  )
  const onOpenFigureBatchRef = useRef(onOpenFigureBatch)
  onOpenFigureBatchRef.current = onOpenFigureBatch
  // 调整图片（亮度、对比度、灰度）
  const [adjustRef, setAdjustRef] = useState<EditableFigureRef | null>(null)
  // 转移图片（换到其他题目、知识点、答案/解析或选择题选项）
  const [transferRef, setTransferRef] = useState<TransferImageSource | null>(null)
  // 公式字母正体 / 斜体：这份教学案的版式设置优先，没有设置时用本机设置（预览与导出一致）
  const machineUpright = useMathUpright()
  const mathUpright = project.layout.mathUpright ?? machineUpright
  const rootRef = useRef<HTMLDivElement>(null)
  // 大纲中点击某项（即使已选中）：预览滚动到它
  const [reveal, setReveal] = useState<{ id: string; nonce: number } | null>(null)
  const selectQuestion = useCallback(
    (blockId: string, mod: { shift: boolean; toggle: boolean }) => {
      if (mod.shift) {
        const anchor =
          selectionAnchorId !== null && outlineBlockIds.includes(selectionAnchorId)
            ? selectionAnchorId
            : state.selectedBlockId !== null && outlineBlockIds.includes(state.selectedBlockId)
              ? state.selectedBlockId
              : null
        const next = selectBlockRange(outlineBlockIds, anchor, blockId)
        setSelectedBlockIds(next)
        if (anchor === null) setSelectionAnchorId(blockId)
        dispatch({ type: 'select', blockId })
        setReveal((r) => ({ id: blockId, nonce: (r?.nonce ?? 0) + 1 }))
        return
      }
      if (mod.toggle) {
        const next = toggleBlockSelection(activeSelectedBlocks, state.selectedBlockId, outlineBlockIds, blockId)
        setSelectedBlockIds(next)
        if (next.length === 0) {
          setSelectionAnchorId(null)
          dispatch({ type: 'select', blockId: null })
        } else {
          const nextPrimary = next.includes(blockId) ? blockId : next[next.length - 1]!
          if (selectionAnchorId === null || !next.includes(selectionAnchorId)) {
            setSelectionAnchorId(nextPrimary)
          }
          dispatch({ type: 'select', blockId: nextPrimary })
          setReveal((r) => ({ id: blockId, nonce: (r?.nonce ?? 0) + 1 }))
        }
        return
      }
      setSelectedBlockIds([])
      setSelectionAnchorId(blockId)
      dispatch({ type: 'select', blockId })
      setReveal((r) => ({ id: blockId, nonce: (r?.nonce ?? 0) + 1 }))
    },
    [activeSelectedBlocks, dispatch, outlineBlockIds, selectionAnchorId, state.selectedBlockId]
  )

  const copyBlocksByIds = useCallback(
    (blockIds: readonly string[], cut: boolean): boolean => {
      const picked = collectBlocksByIds(project.blocks, blockIds)
      if (picked.length === 0) return false
      const pickedIds = picked.map((b) => b.id)
      setBlockClipboard(
        picked,
        assets,
        cut ? 'cut' : 'copy',
        cut
          ? {
              editorKey,
              blockIds: pickedIds,
              commit: () => dispatch({ type: 'delete-blocks', blockIds: pickedIds })
            }
          : undefined
      )
      if (cut) clearMultiSelect()
      setQuickMenu(null)
      return true
    },
    [assets, clearMultiSelect, dispatch, editorKey, project.blocks]
  )
  const copySelectedBlocks = useCallback(
    (cut: boolean): boolean => {
      if (activeSelectedBlocks.length > 1) return copyBlocksByIds(activeSelectedBlocks, cut)
      if (selectedBlock !== null) {
        return copyBlocksByIds([selectedBlock.id], cut)
      }
      return false
    },
    [activeSelectedBlocks, copyBlocksByIds, selectedBlock]
  )
  const pasteBlocks = useCallback(
    (afterBlockId?: string | null): boolean => {
      const cb = getBlockClipboard()
      const payload = takeBlocksForPaste()
      if (cb === null || payload === null || payload.blocks.length === 0) return false
      const target =
        afterBlockId !== undefined
          ? afterBlockId
          : activeSelectedBlocks.length > 1
            ? activeSelectedBlocks[activeSelectedBlocks.length - 1]!
            : (selectedBlock?.id ?? null)
      const sameCut = cb.mode === 'cut' && cb.cutSource !== undefined && cb.cutSource.editorKey === editorKey
      dispatch({
        type: 'insert-blocks',
        blocks: payload.blocks,
        assets: payload.assets,
        afterBlockId: target,
        ...(sameCut ? { removeBlockIds: cb.cutSource!.blockIds } : {})
      })
      if (cb.mode === 'cut') {
        if (!sameCut) cb.cutSource?.commit()
        clearBlockClipboard()
      }
      clearMultiSelect()
      setQuickMenu(null)
      const firstId = payload.blocks[0]!.id
      setReveal((r) => ({ id: firstId, nonce: (r?.nonce ?? 0) + 1 }))
      return true
    },
    [activeSelectedBlocks, clearMultiSelect, dispatch, editorKey, selectedBlock]
  )

  // 自定义题目复制、剪切、粘贴快捷键与“编辑”菜单（输入区内或选中正文文字时放行）
  useEffect(() => {
    if (inactive) return
    const canHandleShortcut = (target: EventTarget | null): boolean => {
      if (document.querySelector('dialog[open]') !== null) return false
      if (isEditableTarget(document.activeElement) || isEditableTarget(target)) return false
      return true
    }
    const onKey = (e: KeyboardEvent): void => {
      if (!canHandleShortcut(e.target)) return
      if (matchesShortcut(e, shortcuts.blockCopy)) {
        if (hasSelectedText()) return
        if (copySelectedBlocks(false)) {
          e.preventDefault()
          e.stopPropagation()
        }
      } else if (matchesShortcut(e, shortcuts.blockCut)) {
        if (hasSelectedText()) return
        if (copySelectedBlocks(true)) {
          e.preventDefault()
          e.stopPropagation()
        }
      } else if (matchesShortcut(e, shortcuts.blockPaste)) {
        if (getBlockClipboard() !== null && pasteBlocks()) {
          e.preventDefault()
          e.stopPropagation()
        }
      }
    }
    const onClipboard = (e: ClipboardEvent): void => {
      if (e.defaultPrevented || !canHandleShortcut(e.target)) return
      if (e.type === 'copy' && shortcuts.blockCopy === DEFAULT_SHORTCUTS.blockCopy) {
        if (hasSelectedText()) return
        if (copySelectedBlocks(false)) {
          e.preventDefault()
        }
      } else if (e.type === 'cut' && shortcuts.blockCut === DEFAULT_SHORTCUTS.blockCut) {
        if (hasSelectedText()) return
        if (copySelectedBlocks(true)) {
          e.preventDefault()
        }
      } else if (e.type === 'paste' && shortcuts.blockPaste === DEFAULT_SHORTCUTS.blockPaste) {
        if (getBlockClipboard() !== null && pasteBlocks()) {
          e.preventDefault()
        }
      }
    }
    window.addEventListener('keydown', onKey, true)
    document.addEventListener('copy', onClipboard, true)
    document.addEventListener('cut', onClipboard, true)
    document.addEventListener('paste', onClipboard, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      document.removeEventListener('copy', onClipboard, true)
      document.removeEventListener('cut', onClipboard, true)
      document.removeEventListener('paste', onClipboard, true)
    }
  }, [copySelectedBlocks, inactive, pasteBlocks, shortcuts])
  const stateRef = useRef(state)
  stateRef.current = state
  const figureActions = useMemo<FigureActions>(
    () => ({
      sharpen: async (refs, mode = 'normal', options = {}) => {
        const { bundle } = stateRef.current
        const keys = new Set(refs.map((r) => figureRefKey(r)))
        const entries = listFigures(bundle.project.blocks).filter((e) => keys.has(figureRefKey(e.ref)))
        const newAssets: Asset[] = []
        const changes: Array<{ ref: EditableFigureRef; assetId: string }> = []
        let skipped = 0
        for (const e of entries) {
          const asset = bundle.assets[e.figure.assetId]
          const next = asset !== undefined ? await sharpenAsset(asset, mode, options) : null
          if (next === null) {
            skipped++
            continue
          }
          newAssets.push(next)
          changes.push({ ref: e.ref, assetId: next.id })
        }
        dispatch({ type: 'replace-figure-assets', assets: newAssets, changes })
        return { done: changes.length, skipped }
      },
      openBatch: (options) => onOpenFigureBatchRef.current(options ?? {}),
      openAdjust: (ref) => setAdjustRef(ref),
      openTransfer: (ref) => setTransferRef(ref),
      reveal: (ref) => {
        const root = rootRef.current
        const fig = root?.querySelector<HTMLElement>(`.page [data-figure="${CSS.escape(figureRefKey(ref))}"]`)
        const container = root?.querySelector<HTMLElement>('.preview')
        if (fig === null || fig === undefined || container === null || container === undefined) return
        const r = fig.getBoundingClientRect()
        const c = container.getBoundingClientRect()
        container.scrollTo({ top: container.scrollTop + r.top - c.top - (c.height - r.height) / 2, behavior: 'smooth' })
        fig.classList.remove('is-located')
        void fig.offsetWidth
        fig.classList.add('is-located')
      }
    }),
    [dispatch]
  )
  const onFigureClick = useCallback(
    (ref: FigureRef) =>
      dispatch({
        type: 'select',
        blockId: ref.subQuestionId ?? ref.blockId,
        focus: { field: figureFieldId(listKeyOf(ref), ref.figureIndex), paragraph: 0, before: '', after: '' }
      }),
    [dispatch]
  )

  const status = state.dirty ? '未保存' : state.filePath === null ? '示例，尚未保存为文件' : '已保存'

  return (
    <div ref={rootRef} className={`${inactive ? 'app is-inactive' : 'app'} ${mathUpright ? 'math-upright' : 'math-italic'}`} inert={inactive} aria-hidden={inactive} {...(tabId !== undefined ? { 'data-tab': tabId } : {})}>
      <FigureActionsContext.Provider value={figureActions}>
      <FigureClickContext.Provider value={onFigureClick}>
      <header className="toolbar">
        <div className="toolbar-doc">
          <button type="button" className="toolbar-home" onClick={files.goHome} title="回到首页（教学案保持打开，可在上方标签页中切换回来）">
            ‹ 首页
          </button>
          <input
            className="doc-title"
            value={titleDraft}
            aria-label="教学案名称"
            spellCheck={false}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                e.currentTarget.blur()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                setTitleDraft(project.meta.title)
                e.currentTarget.blur()
              }
            }}
          />
          <span className={state.dirty ? 'doc-status is-dirty' : 'doc-status'}>{status}</span>
        </div>

        <div className="toolbar-center">
          <div className="segmented segmented--variant" role="radiogroup" aria-label="预览版本">
            {VARIANTS.map(([v, label]) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={state.variant === v}
                className={state.variant === v ? 'is-active' : ''}
                onClick={() => dispatch({ type: 'set-variant', variant: v })}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="toolbar-zoom" role="group" aria-label="预览缩放">
            <button
              type="button"
              className="toolbar-zoom-btn"
              onClick={zoomPreviewOut}
              disabled={previewZoomFactor <= PREVIEW_ZOOM_MIN}
              aria-label="缩小预览"
              title={`缩小预览（${formatShortcutLabel(shortcuts.previewZoomOut)} 或 Ctrl + 滚轮），${formatShortcutLabel(shortcuts.previewPanLeft)} / Alt + 滚轮左移`}
            >
              −
            </button>
            <span className="toolbar-zoom-value" title={`当前缩放比例；Ctrl + 滚轮缩放，${formatShortcutLabel(shortcuts.previewPanLeft)} / ${formatShortcutLabel(shortcuts.previewPanRight)} 或 Alt + 滚轮左右平移`}>
              {Math.round(previewZoomFactor * 100)}%
            </span>
            <button
              type="button"
              className="toolbar-zoom-btn"
              onClick={zoomPreviewIn}
              disabled={previewZoomFactor >= PREVIEW_ZOOM_MAX}
              aria-label="放大预览"
              title={`放大预览（${formatShortcutLabel(shortcuts.previewZoomIn)} 或 Ctrl + 滚轮），${formatShortcutLabel(shortcuts.previewPanRight)} / Alt + 滚轮右移`}
            >
              +
            </button>
            <button
              type="button"
              className="toolbar-zoom-reset"
              onClick={resetPreviewZoom}
              disabled={previewZoomFactor === defaultPreviewZoom}
              aria-label="还原默认比例"
              title={`还原默认比例（${Math.round(defaultPreviewZoom * 100)}%，${formatShortcutLabel(shortcuts.previewZoomReset)}）`}
            >
              还原
            </button>
          </div>
        </div>

        <div className="toolbar-actions">
          <div className="undo-redo" role="group" aria-label="撤销与重做">
            <button type="button" className="icon-button" onClick={() => travel('undo')} disabled={!canUndo} title={`撤销（${formatShortcutLabel(shortcuts.undo)}）`} aria-label="撤销">
              ↶
            </button>
            <button type="button" className="icon-button" onClick={() => travel('redo')} disabled={!canRedo} title={`重做（${formatShortcutLabel(shortcuts.redo)}）`} aria-label="重做">
              ↷
            </button>
          </div>
          <AddMenu onAdd={addBlock} preset={preset} projectTitle={project.meta.title} sectionIcon={templateSectionIcon} />
          <button
            type="button"
            title="导入题目，插入到当前选中内容之后"
            aria-haspopup="menu"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect()
              setImportMenu({ x: r.left, y: r.bottom + 4, kind: 'questions' })
            }}
          >
            导入题目 ▾
          </button>
          <button
            type="button"
            title="导入知识点（讲解、笔记、知识梳理），插入到当前选中内容之后"
            aria-haspopup="menu"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect()
              setImportMenu({ x: r.left, y: r.bottom + 4, kind: 'knowledge' })
            }}
          >
            导入知识点 ▾
          </button>
          {importMenu !== null && (
            <ContextMenu
              x={importMenu.x}
              y={importMenu.y}
              label={importMenu.kind === 'knowledge' ? '导入知识点' : '导入题目'}
              onClose={() => setImportMenu(null)}
              items={[
                { label: 'Word 文档…', onSelect: () => void importWord(importMenu.kind === 'knowledge') },
                { label: '图片（交给 AI 识别）…', onSelect: () => onOpenImageImport(importMenu.kind) }
              ]}
            />
          )}
          <button
            type="button"
            title="按小标题规则提取独立作业册或知识梳理文档"
            aria-haspopup="menu"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect()
              setExtractMenu({ x: r.left, y: r.bottom + 4 })
            }}
          >
            提取 ▾
          </button>
          {extractMenu !== null && (
            <ContextMenu
              x={extractMenu.x}
              y={extractMenu.y}
              label="提取专项文档"
              onClose={() => setExtractMenu(null)}
              items={[
                { label: '提取独立作业册…', onSelect: () => void openExtract('homework') },
                { label: '提取知识梳理 / 知识点…', onSelect: () => void openExtract('knowledge') }
              ]}
            />
          )}
          <span className="page-count">共 {pageCount} 页</span>
          <button type="button" onClick={() => onExportOpenChange(true)} title="导出教案与学案（Word / PDF，Ctrl+E）">
            导出…
          </button>
          <button type="button" className="primary" onClick={() => void files.save()}>
            保存
          </button>
        </div>
      </header>

      {error !== null && <ErrorBanner message={error} onDismiss={onDismissError} />}
      {importReport !== null && <ImportNotice report={importReport} onDismiss={() => onImportReport(null)} />}
      {exportedFiles !== null && <ExportDoneNotice files={exportedFiles} onDismiss={() => setExportedFiles(null)} />}
      {quickMenu?.kind === 'figure' && quickBlock !== null && (
        <FigureQuickMenu
          block={quickBlock}
          {...(quickMenu.subQuestionId !== undefined ? { subQuestionId: quickMenu.subQuestionId } : {})}
          figureIndex={quickMenu.figureIndex}
          {...(quickMenu.list !== undefined ? { list: quickMenu.list } : {})}
          x={quickMenu.x}
          y={quickMenu.y}
          dispatch={dispatch}
          onClose={closeQuickMenu}
          stage
          onIndexChange={(figureIndex) => setQuickMenu({ ...quickMenu, figureIndex })}
        />
      )}
      {quickMenu?.kind === 'option' && quickBlock !== null && (
        <OptionImageQuickMenu block={quickBlock} optionRef={quickMenu.ref} x={quickMenu.x} y={quickMenu.y} dispatch={dispatch} onClose={closeQuickMenu} stage />
      )}
      {quickMenu?.kind === 'block' && quickBlock !== null && (
        <BlockQuickMenu
          key={quickMenu.blockId}
          block={quickBlock}
          paragraphIndex={quickMenu.paragraphIndex}
          {...(questionNumbers.get(quickBlock.id) !== undefined ? { number: questionNumbers.get(quickBlock.id)! } : {})}
          questionNumbers={questionNumbers}
          x={quickMenu.x}
          y={quickMenu.y}
          preset={preset}
          dispatch={dispatch}
          onClose={closeQuickMenu}
          onCopy={() => void copyBlocksByIds([quickBlock.id], false)}
          onCut={() => void copyBlocksByIds([quickBlock.id], true)}
          onPaste={() => void pasteBlocks(quickBlock.id)}
          stage={quickMenu.stage === true}
        />
      )}
      {quickMenu?.kind === 'block' && quickSub !== null && (
        <SubQuestionQuickMenu
          key={quickMenu.blockId}
          located={quickSub}
          {...(questionNumbers.get(quickSub.parent.id) !== undefined ? { parentNumber: questionNumbers.get(quickSub.parent.id)! } : {})}
          x={quickMenu.x}
          y={quickMenu.y}
          dispatch={dispatch}
          onClose={closeQuickMenu}
          stage={quickMenu.stage === true}
        />
      )}
      {quickMenu?.kind === 'batch-questions' &&
        (() => {
          const validIds = pruneBlockSelection(quickMenu.blockIds, outlineBlockIds)
          if (validIds.length === 0) return null
          return (
            <BatchQuestionQuickMenu
              key={validIds.join(',')}
              blockIds={validIds}
              blocks={project.blocks}
              x={quickMenu.x}
              y={quickMenu.y}
              preset={preset}
              dispatch={dispatch}
              onClose={closeQuickMenu}
              onDeleted={clearMultiSelect}
              onCopy={() => void copyBlocksByIds(validIds, false)}
              onCut={() => void copyBlocksByIds(validIds, true)}
              onPaste={() => void pasteBlocks(validIds[validIds.length - 1] ?? null)}
            />
          )
        })()}
      {exportOpen && (
        <ExportDialog
          bundle={state.bundle}
          projectPath={state.filePath}
          {...(exportFormats !== undefined ? { initialFormats: exportFormats } : {})}
          onCancel={() => onExportOpenChange(false)}
          onDone={(f) => {
            onExportOpenChange(false)
            setExportedFiles(f)
          }}
        />
      )}

      <main
        ref={workspaceRef}
        className="workspace"
        style={{ gridTemplateColumns: `${panelWidths.left}px minmax(0, 1fr) ${panelWidths.right}px` }}
      >
        <NoirGround variant="workspace" />
        <TideGround variant="workspace" />
        <Outline
          blocks={project.blocks}
          questionNumbers={questionNumbers}
          selectedBlockId={state.selectedBlockId}
          selectedQuestionIds={activeSelectedBlocks}
          cutBlockIds={cutBlockIds}
          dispatch={dispatch}
          preset={preset}
          onSelectQuestion={selectQuestion}
          onClearMultiSelect={clearMultiSelect}
          onBlockMenu={openQuickMenu}
          onBatchQuestionMenu={openBatchQuestionMenu}
          onOpenFigureBatch={() => onOpenFigureBatchRef.current({})}
          {...(onOpenZujuanSearch !== undefined ? { onOpenZujuanSearch } : {})}
          {...(onOpenAnalysisAssist !== undefined ? { onOpenAnalysisAssist } : {})}
          onOpenExtractHomework={() => void openExtract('homework')}
          onOpenExtractKnowledge={() => void openExtract('knowledge')}
          onReveal={(id) => setReveal((r) => ({ id, nonce: (r?.nonce ?? 0) + 1 }))}
        />
        <Preview
          ir={ir}
          assetUrls={assetUrls}
          selectedBlockId={state.selectedBlockId}
          cutBlockIds={cutBlockIds}
          revealRequest={reveal}
          zoomFactor={previewZoomFactor}
          panRequest={panRequest}
          resetScrollNonce={resetScrollNonce}
          onZoomStep={stepPreviewZoomBy}
          onSelect={select}
          onSelectHeader={selectHeader}
          headerSelected={headerSelected}
          onPageCount={setPageCount}
          onBlockPageNumbers={setBlockPageNumbers}
          onEditMath={editMath}
          onFigureChange={(ref, patch) => dispatch({ type: 'update-figure', ref, patch })}
          onOptionImageResize={resizeOptionImageFromPreview}
          onFormatRange={(ranges, op) => dispatch({ type: 'format-range', ranges, op })}
          onAlignRanges={(ranges, align) => dispatch({ type: 'set-align', align, paragraphs: ranges.map((r) => ({ blockId: r.blockId, path: r.path })) })}
          onTableResize={dispatch}
          onBlockMenu={openStageMenu}
          onImageMenu={openImageMenu}
          formatColors={preset.textColors}
          keyPoint={preset.keyPoint}
          linkOptionImages={state.linkOptionImages}
        />
        <FieldFocusContext.Provider value={state.focusRequest}>
        <Inspector
          block={selectedBlock}
          subQuestion={selectedSub}
          blocks={project.blocks}
          blockPageNumbers={blockPageNumbers}
          onJumpBlock={(id) => {
            clearMultiSelect()
            dispatch({ type: 'select', blockId: id })
            setReveal((r) => ({ id, nonce: (r?.nonce ?? 0) + 1 }))
          }}
          linkOptionImages={state.linkOptionImages}
          projectLayout={project.layout}
          preset={preset}
          sectionIcon={templateSectionIcon}
          questionNumbers={questionNumbers}
          header={headerSelected ? project.header : null}
          layout={state.selectedBlockId === LAYOUT_SELECTION ? project.layout : null}
          assetUrls={assetUrls}
          dispatch={dispatch}
          revision={state.revision}
        />
        </FieldFocusContext.Provider>
        <Splitter
          side="left"
          width={panelWidths.left}
          position={panelWidths.left}
          onResize={(w, total) => setPanelWidth('left', w, total)}
          onReset={() => resetPanel('left')}
        />
        <Splitter
          side="right"
          width={panelWidths.right}
          position={workspaceWidth - panelWidths.right}
          onResize={(w, total) => setPanelWidth('right', w, total)}
          onReset={() => resetPanel('right')}
        />
      </main>
      {adjustRef !== null &&
        (() => {
          const targetKey = figureRefKey(adjustRef)
          const entry = listFigures(project.blocks).find((e) => figureRefKey(e.ref) === targetKey)
          const asset = entry !== undefined ? state.bundle.assets[entry.figure.assetId] : undefined
          if (entry === undefined || asset === undefined) return null
          return (
            <FigureAdjustDialog
              asset={asset}
              label={figureLabel(entry, questionNumbers)}
              onClose={() => setAdjustRef(null)}
              onApply={(next) => {
                dispatch({ type: 'replace-figure-assets', assets: [next], changes: [{ ref: entry.ref, assetId: next.id }] })
                setAdjustRef(null)
              }}
            />
          )
        })()}
      {transferRef !== null &&
        (() => {
          let assetId: string | undefined
          let sourceLabel = ''
          if (transferRef.kind === 'figure') {
            const targetKey = figureRefKey(transferRef.ref)
            const entry = listFigures(project.blocks).find((e) => figureRefKey(e.ref) === targetKey)
            if (entry === undefined) return null
            assetId = entry.figure.assetId
            sourceLabel = figureLabel(entry, questionNumbers)
          } else {
            const block = findBlockRecursive(project.blocks, transferRef.ref.blockId)
            if (block?.type !== 'question') return null
            const sub =
              transferRef.ref.subQuestionId !== undefined
                ? block.question.subQuestions.find((sq) => sq.id === transferRef.ref.subQuestionId)
                : undefined
            const opt = (sub !== undefined ? sub.options : block.question.options)?.[transferRef.ref.option]
            const inline = opt?.content.inlines[transferRef.ref.inline]
            if (inline?.type !== 'image') return null
            assetId = inline.assetId
            const qNo = questionNumbers.get(block.id)?.replace(/[．.、\s]+$/, '')
            const optLabel = opt !== undefined && opt.label.trim() !== '' ? opt.label.trim() : String.fromCharCode(65 + transferRef.ref.option)
            const subIdx = sub !== undefined ? block.question.subQuestions.indexOf(sub) : -1
            sourceLabel = `${qNo !== undefined && qNo !== '' ? `第 ${qNo} 题 ` : ''}${subIdx >= 0 ? `(${subQuestionNumber(block.question, subIdx)}) ` : ''}选项 ${optLabel} 图片`
          }
          return (
            <FigureTransferDialog
              blocks={project.blocks}
              assets={state.bundle.assets}
              questionNumbers={questionNumbers}
              from={transferRef}
              assetId={assetId}
              sourceLabel={sourceLabel}
              onClose={() => setTransferRef(null)}
              onConfirm={(to) => {
                dispatch({ type: 'move-image', from: transferRef, to })
                setTransferRef(null)
              }}
            />
          )
        })()}
      {extractModal !== null && (
        <ExtractSectionsDialog
          mode={extractModal.mode}
          sources={[{ title: project.meta.title || '未命名教学案', bundle: state.bundle }]}
          defaultDir={extractModal.defaultDir}
          defaultTitle={`${project.meta.title || '未命名教学案'} ${extractModal.mode === 'homework' ? '作业册' : '知识梳理'}`}
          onCancel={() => setExtractModal(null)}
          onDone={(opened) => {
            setExtractModal(null)
            files.openBundle?.(opened.bundle, opened.filePath)
          }}
        />
      )}
      </FigureClickContext.Provider>
      </FigureActionsContext.Provider>
    </div>
  )
}
