/**
 * 属性面板：编辑当前选中的内容块。每次输入都会更新工程数据，预览随之重排。
 *
 * 过渡期用“文字 + $公式$”的文本框编辑；接入 TipTap + MathLive 后替换各个 MarkupField。
 */
import { useCallback, useContext, useEffect, useId, useRef, useState, type Dispatch, type ReactNode, type RefObject } from 'react'
import { useOpenFormulaEditor } from '../formula/context'
import { FieldFocusContext, useFieldFocus } from './fieldFocus'
import { fromEditable, paragraphFromEditable, paragraphToEditable, toEditable } from '@core/model/markup'
import { createKnowledge, createQuestion, isBlockIncludedInToc, newId, plainText, tocHeadingText } from '@core/model/factory'
import { paragraphLayout, setParagraphFormat, setParagraphLayout } from '@core/model/paragraph-format'
import type { ParagraphBlock } from '@core/model/types'
import { SECTION_ICON_HEIGHT_EMU } from '@core/model/lesson-modules'
import { createAsset } from '@core/project-file/codec'
import { FigureList } from './FigureList'
import { TableList } from './TableList'
import { OptionImageControls } from './OptionImageControls'
import { FontSelect } from './FontSelect'
import { TableEditor } from './TableEditor'
import { PresetContext } from './preset-context'
import { createTable } from '@core/model/table'
import { FormatTargetProvider, FormatToolbar, useFormatTargets, useFormattable } from './FormatToolbar'
import { OptionStopsEditor } from './OptionStopsEditor'
import { DifficultyField } from './DifficultyField'
import { AnswerPlacementControl } from './AnswerPlacementControl'
import {
  allPresets,
  difficultyOf,
  extractPresetLayout,
  getPreset,
  hasBuiltinPresetOverride,
  isBuiltinPreset,
  resolveKeepTableTogether,
  resolveLineSpacing,
  resolveQuestionFields,
  type FormatPreset
} from '@core/presets'
import type { SavePresetLayoutRequest } from '@shared/ipc'
import { applyTemplateCatalog, usePresetsVersion } from '../state/presetsStore'
import { hasImageParagraphs, imageParagraphsToFigures } from '@core/model/figure-lists'
import { STYLE_SPECS } from '@core/document/styles'
import { resolveOptionColumns } from '@core/document/build'
import { copyStops, DEFAULT_OPTION_STOPS } from '@core/model/factory'
import { optionImageSignature } from '@core/model/option-images'
import type {
  Asset,
  Block,
  FontFamily,
  HeaderImage,
  Inline,
  TableInline,
  BlockLayout,
  CompositeBlock,
  KeepTogether,
  KnowledgeBlock,
  OptionColumns,
  OptionStops,
  DifficultyDisplay,
  Question,
  QuestionBlock,
  QuestionFigure,
  RichParagraph,
  RichText,
  SubQuestion,
  TocBlock,
  TocLeader
} from '@core/model/types'
import { subQuestionNumber, subQuestionStartNumber, type LocatedSubQuestion } from '@core/model/sub-questions'
import type { EditorAction } from '../state/store'
import { HeaderForm } from './HeaderForm'
import type { LineSpacing, PageHeader, ProjectLayout, QuestionFields, Variant } from '@core/model/types'
import { CollageText } from '../theme/CollageText'
import { useMathUpright } from '../state/mathUpright'

interface Props {
  block: Block | null
  /** 选中大题的附属小问时传入 */
  subQuestion?: LocatedSubQuestion | null
  /** 不为 null 时表示正在编辑页眉 */
  header: PageHeader | null
  /** 不为 null 时表示正在编辑版式设置 */
  layout: ProjectLayout | null
  assetUrls: ReadonlyMap<string, string>
  dispatch: Dispatch<EditorAction>
  /** 内容在面板之外被修改时递增，用于让输入框重新读取内容 */
  revision: number
  /** 预览中拖动选项图片时是否全部一起缩放 */
  linkOptionImages?: boolean
  /** 工程的版式设置（选项列位置等的默认值） */
  projectLayout?: ProjectLayout
  /** 工程的格式预设（难度等级、知识梳理的强调格式等） */
  preset?: FormatPreset
  /** 模板提供的默认栏目标题图标 */
  sectionIcon?: { icon: HeaderImage; asset: Asset } | null
  /** 各题在全卷中的题号（综合题答案集中到最后时使用） */
  questionNumbers?: ReadonlyMap<string, string>
  /** 全文档内容块（目录属性面板用于勾选收录的大标题） */
  blocks?: readonly Block[]
  /** 各内容块当前所在页码（用于目录属性面板实时展示页码） */
  blockPageNumbers?: ReadonlyMap<string, number>
  /** 从目录属性面板点击跳转到对应大标题 */
  onJumpBlock?: (blockId: string) => void
}

export function Inspector({ block, subQuestion = null, header, layout, assetUrls, dispatch, revision, linkOptionImages = false, projectLayout, preset = getPreset(undefined), sectionIcon = null, questionNumbers = new Map(), blocks = [], blockPageNumbers, onJumpBlock }: Props) {
  const format = useFormatTargets()
  if (layout !== null) {
    return (
      <aside className="panel inspector" aria-label="属性">
        <h2 className="panel-title"><CollageText text="版式设置" /></h2>
        <div className="inspector-body">
          <LayoutForm layout={layout} dispatch={dispatch} preset={preset} />
        </div>
      </aside>
    )
  }
  if (header !== null) {
    return (
      <aside className="panel inspector" aria-label="属性">
        <h2 className="panel-title"><CollageText text="页眉" /></h2>
        <div className="inspector-body">
          <HeaderForm header={header} assetUrls={assetUrls} dispatch={dispatch} />
        </div>
      </aside>
    )
  }
  if (subQuestion !== null) {
    return (
      <aside className="panel inspector" aria-label="属性">
        <h2 className="panel-title">
          <CollageText text={`小问 (${subQuestionNumber(subQuestion.parent.question, subQuestion.index)})`} />
        </h2>
        <FormatToolbar active={format.active} onApply={format.apply} colors={preset.textColors} />
        <FormatTargetProvider value={format.provider}>
        <PresetContext.Provider value={preset}>
        <div key={`${subQuestion.sub.id}:${revision}`} className="inspector-body">
          <SubQuestionForm
            located={subQuestion}
            assetUrls={assetUrls}
            dispatch={dispatch}
            linkOptionImages={linkOptionImages}
            projectStops={projectLayout?.optionStops ?? DEFAULT_OPTION_STOPS}
          />
        </div>
        </PresetContext.Provider>
        </FormatTargetProvider>
      </aside>
    )
  }
  if (block === null) {
    return (
      <aside className="panel inspector" aria-label="属性">
        <h2 className="panel-title"><CollageText text="属性" /></h2>
        <p className="panel-empty">在大纲或预览中点选一项内容，即可在这里修改。</p>
      </aside>
    )
  }

  const update = (fn: (b: Block) => Block): void => dispatch({ type: 'update-block', blockId: block.id, update: fn })
  /** 改字体会改动文字自身的格式，输入框需要重新读取内容 */
  const refreshAfter = (fn: () => void): void => {
    fn()
    dispatch({ type: 'refresh-inspector' })
  }

  return (
    <aside className="panel inspector" aria-label="属性">
      <h2 className="panel-title"><CollageText text={BLOCK_NAMES[block.type]} /></h2>
      <FormatToolbar active={format.active} onApply={format.apply} colors={preset.textColors} keyPoint={block.type === 'knowledge' ? preset.keyPoint : undefined} />
      {/* key 保证切换选中项时各输入框重新初始化 */}
      <FormatTargetProvider value={format.provider}>
      <PresetContext.Provider value={preset}>
      <div key={`${block.id}:${revision}`} className="inspector-body">
        {block.type === 'question' ? (
          <QuestionForm
            block={block}
            update={update as (fn: (b: QuestionBlock) => QuestionBlock) => void}
            assetUrls={assetUrls}
            dispatch={dispatch}
            linkOptionImages={linkOptionImages}
            projectStops={projectLayout?.optionStops ?? DEFAULT_OPTION_STOPS}
            preset={preset}
            fields={resolveQuestionFields(projectLayout ?? {}, preset)}
          />
        ) : block.type === 'knowledge' ? (
          <KnowledgeForm
            block={block}
            update={update as (fn: (b: KnowledgeBlock) => KnowledgeBlock) => void}
            assetUrls={assetUrls}
            dispatch={dispatch}
          />
        ) : block.type === 'composite' ? (
          <CompositeForm
            block={block}
            update={update as (fn: (b: CompositeBlock) => CompositeBlock) => void}
            assetUrls={assetUrls}
            dispatch={dispatch}
            questionNumbers={questionNumbers}
            fields={resolveQuestionFields(projectLayout ?? {}, preset)}
          />
        ) : block.type === 'paragraph' ? (
          <>
            <BodyLayoutFields
              block={block}
              update={fn => update(b => b.type === 'paragraph' ? fn(b) : b)}
            />
            <Field
              label="内容"
              aside={
                <FontSelect
                  label="内容"
                  paragraphs={block.content}
                  styleFont={STYLE_SPECS.body.fontRole}
                  onChange={(content) => refreshAfter(() => update((b) => ({ ...b, content }) as Block))}
                />
              }
            >
              <RichTextField
                fieldId="content"
                value={block.content}
                rows={6}
                onChange={(content) => update((b) => ({ ...b, content }) as Block)}
              />
              <label className="checkbox" title="整块加浅灰底纹，如题型整理的“审题”注释框">
                <input
                  type="checkbox"
                  checked={block.shaded === true}
                  onChange={(e) =>
                    update((b) => {
                      if (b.type !== 'paragraph') return b
                      const { shaded: _s, ...rest } = b
                      return (e.target.checked ? { ...rest, shaded: true } : rest) as Block
                    })
                  }
                />
                灰色底纹（注释框）
              </label>
            </Field>
            {block.content.length > 1 && (
              <ParagraphSettings
                content={block.content}
                onUpdateContent={(fn) => update((b) => (b.type === 'paragraph' ? { ...b, content: fn(b.content) } : b))}
              />
            )}
            <Field label="显示版本" hint="如“新试听学生操作指南”只在教案中显示，学案不导出">
              <Segmented<'both' | 'teacher' | 'student'>
                value={block.onlyIn ?? 'both'}
                options={[
                  ['both', '两版都有'],
                  ['teacher', '仅教案'],
                  ['student', '仅学案']
                ]}
                onChange={(v) =>
                  update((b) => {
                    if (b.type !== 'paragraph') return b
                    const { onlyIn: _o, ...rest } = b
                    return (v === 'both' ? rest : { ...rest, onlyIn: v }) as Block
                  })
                }
              />
            </Field>
            <fieldset className="group">
              <legend>转换类型</legend>
              <div className="group-actions">
                <button
                  type="button"
                  onClick={() => dispatch({ type: 'convert-blocks', blockIds: [block.id], target: 'knowledge' })}
                >
                  转为知识点
                </button>
              </div>
              <p className="field-hint">
                转为知识点后可设置标题、插图、留白、整块同页与重点挖空；独立图片段会自动转为插图。可按 Ctrl+Z 撤销。
              </p>
            </fieldset>
          </>
        ) : block.type === 'toc' ? (
          <TocForm
            block={block}
            blocks={blocks}
            blockPageNumbers={blockPageNumbers}
            onJumpBlock={onJumpBlock}
            update={update as (fn: (b: TocBlock) => TocBlock) => void}
            dispatch={dispatch}
          />
        ) : block.type === 'worksheet' ? (
          <>
            <Field label="标题" hint="如“作业单-动态圆”；作业单从新的一页开始，其后的题目从 1 重新编号">
              <TextInput fieldId="text" value={block.title} onChange={(title) => update((b) => ({ ...b, title }) as Block)} />
            </Field>
            <Field label="姓名栏" hint="各项用顿号分隔，每项后面留一段下划线供学生填写">
              <TextInput
                value={block.fields.join('、')}
                onChange={(v) =>
                  update((b) => ({ ...b, fields: v.split(/[、,，;；\s]+/).map((s) => s.trim()).filter(Boolean) }) as Block)
                }
              />
            </Field>
            <button
              type="button"
              className="link"
              onClick={() => update((b) => ({ ...b, fields: [...preset.worksheet.fields] }) as Block)}
            >
              恢复为“{preset.worksheet.fields.join('、')}”
            </button>
            <fieldset className="group">
              <legend>目录</legend>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={block.includeInToc === true}
                  onChange={(e) =>
                    update((b) => (b.type === 'worksheet' ? { ...b, includeInToc: e.target.checked } : b))
                  }
                />
                加入目录（显示在文档目录中）
              </label>
              {block.includeInToc === true && (
                <div className="toc-custom-label-field">
                  <label className="field-label" htmlFor="worksheet-toc-label">
                    目录中显示文字
                  </label>
                  <div className="toc-custom-label-row">
                    <input
                      id="worksheet-toc-label"
                      type="text"
                      value={block.tocLabel ?? ''}
                      placeholder={block.title || '留空则与原标题一致'}
                      onChange={(e) => {
                        const val = e.target.value
                        update((b) => {
                          if (b.type !== 'worksheet') return b
                          const { tocLabel: _t, ...rest } = b
                          return val.trim() === '' ? rest : { ...rest, tocLabel: val }
                        })
                      }}
                    />
                    {(block.tocLabel ?? '').trim() !== '' && (
                      <button
                        type="button"
                        className="link"
                        onClick={() =>
                          update((b) => {
                            if (b.type !== 'worksheet') return b
                            const { tocLabel: _t, ...rest } = b
                            return rest
                          })
                        }
                      >
                        恢复原标题
                      </button>
                    )}
                  </div>
                </div>
              )}
            </fieldset>
          </>
        ) : (
          <>
            <Field label="文字">
              <TextInput fieldId="text" value={block.text} onChange={(text) => update((b) => ({ ...b, text }) as Block)} />
            </Field>
            {(block.type === 'title' || block.type === 'section' || block.type === 'topic') && (
              <fieldset className="group">
                <legend>版式</legend>
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={block.pageBreakBefore === true}
                    onChange={(e) =>
                      update((b) => {
                        if (b.type !== 'title' && b.type !== 'section' && b.type !== 'topic') return b
                        const { pageBreakBefore: _p, ...rest } = b
                        return e.target.checked ? { ...rest, pageBreakBefore: true } : rest
                      })
                    }
                  />
                  从新的一页开始
                </label>
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={block.restartNumbering === true}
                    onChange={(e) =>
                      update((b) => {
                        if (b.type !== 'title' && b.type !== 'section' && b.type !== 'topic') return b
                        const { restartNumbering: _r, ...rest } = b
                        return e.target.checked ? { ...rest, restartNumbering: true } : rest
                      })
                    }
                  />
                  之后的题号从 1 重新开始
                </label>
                {block.type === 'title' && (
                  <>
                    <label className="checkbox" title="勾选后自动收录到文档目录，页码随排版动态变化">
                      <input
                        type="checkbox"
                        checked={block.includeInToc !== false}
                        onChange={(e) =>
                          update((b) => (b.type === 'title' ? { ...b, includeInToc: e.target.checked } : b))
                        }
                      />
                      加入目录（作为目录一级标题）
                    </label>
                    {block.includeInToc !== false && (
                      <div className="toc-custom-label-field">
                        <label className="field-label" htmlFor="title-toc-label">
                          目录中显示文字（不改原大标题）
                        </label>
                        <div className="toc-custom-label-row">
                          <input
                            id="title-toc-label"
                            type="text"
                            value={block.tocLabel ?? ''}
                            placeholder={block.text || '留空则与原大标题一致'}
                            onChange={(e) => {
                              const val = e.target.value
                              update((b) => {
                                if (b.type !== 'title') return b
                                const { tocLabel: _t, ...rest } = b
                                return val.trim() === '' ? rest : { ...rest, tocLabel: val }
                              })
                            }}
                          />
                          {(block.tocLabel ?? '').trim() !== '' && (
                            <button
                              type="button"
                              className="link"
                              onClick={() =>
                                update((b) => {
                                  if (b.type !== 'title') return b
                                  const { tocLabel: _t, ...rest } = b
                                  return rest
                                })
                              }
                            >
                              恢复原标题
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </>
                )}
                <p className="field-hint">
                  {block.type === 'title'
                    ? '如知识点手册的第二章、教学案中另起的一部分。'
                    : block.type === 'section'
                      ? '如让“课后练习”从新的一页开始、题号重新编排。'
                      : '如某一类题型单独成页。'}
                  文档开头的标题不会另起一页。
                </p>
              </fieldset>
            )}
            {block.type === 'section' && (
              <>
                <Field label="显示版本" hint="如“新试听学生操作指南”只在教案中显示，学案不导出">
                  <Segmented<'both' | 'teacher' | 'student'>
                    value={block.onlyIn ?? 'both'}
                    options={[
                      ['both', '两版都有'],
                      ['teacher', '仅教案'],
                      ['student', '仅学案']
                    ]}
                    onChange={(v) =>
                      update((b) => {
                        if (b.type !== 'section') return b
                        const { onlyIn: _o, ...rest } = b
                        return v === 'both' ? rest : { ...rest, onlyIn: v }
                      })
                    }
                  />
                </Field>
                <SectionIconField
                  icon={block.icon}
                  templateIcon={sectionIcon}
                  assetUrls={assetUrls}
                  onSet={(icon, asset) => {
                    if (asset !== undefined) dispatch({ type: 'add-asset', asset })
                    update((b) => {
                      if (b.type !== 'section') return b
                      const { icon: _i, ...rest } = b
                      return icon === undefined ? rest : { ...rest, icon }
                    })
                  }}
                />
              </>
            )}
          </>
        )}
      </div>
      </PresetContext.Provider>
      </FormatTargetProvider>
    </aside>
  )
}

const BLOCK_NAMES: Record<Block['type'], string> = {
  title: '大标题',
  section: '栏目标题',
  topic: '题型分组',
  paragraph: '正文段落',
  question: '题目',
  knowledge: '知识点',
  composite: '综合题',
  worksheet: '作业单',
  toc: '目录'
}

// ---------------- 目录 ----------------

const TOC_ENTRY_SIZE_PRESETS: ReadonlyArray<readonly [number, string]> = [
  [21, '五号 10.5pt'],
  [24, '小四 12pt'],
  [28, '四号 14pt'],
  [32, '三号 16pt']
]

const TOC_TITLE_SIZE_PRESETS: ReadonlyArray<readonly [number, string]> = [
  [32, '三号 16pt'],
  [36, '小二 18pt'],
  [44, '二号 22pt'],
  [52, '一号 26pt']
]

const TOC_LEADER_OPTIONS: ReadonlyArray<readonly [TocLeader, string]> = [
  ['dot', '…… 圆点'],
  ['hyphen', '---- 横线'],
  ['underscore', '____ 下划线'],
  ['middleDot', '···· 居中点'],
  ['none', '空白']
]

function TocForm({
  block,
  blocks,
  blockPageNumbers,
  onJumpBlock,
  update,
  dispatch
}: {
  block: TocBlock
  blocks: readonly Block[]
  blockPageNumbers?: ReadonlyMap<string, number> | undefined
  onJumpBlock?: ((blockId: string) => void) | undefined
  update: (fn: (b: TocBlock) => TocBlock) => void
  dispatch: Dispatch<EditorAction>
}) {
  const candidates = blocks.filter((b) => b.type === 'title' || b.type === 'worksheet')
  const includedCount = candidates.filter((b) => isBlockIncludedInToc(b)).length
  const entryPt = block.entrySizeHalfPt / 2
  const titleSize = block.titleSizeHalfPt ?? 44
  const lineSpacing = block.lineSpacing ?? 1.25

  const setAllTitles = (checked: boolean): void => {
    const ids = candidates.map((c) => c.id)
    if (ids.length === 0) return
    dispatch({
      type: 'update-blocks',
      blockIds: ids,
      update: (b) => (b.type === 'title' || b.type === 'worksheet' ? { ...b, includeInToc: checked } : b)
    })
  }

  return (
    <>
      <Field label="目录标题">
        <TextInput
          fieldId="text"
          value={block.title}
          onChange={(title) => update((b) => ({ ...b, title }))}
        />
      </Field>

      <Field label="目录标题字号">
        <Segmented<number>
          value={titleSize}
          options={TOC_TITLE_SIZE_PRESETS.map(([v, label]) => [v, label])}
          onChange={(titleSizeHalfPt) => update((b) => ({ ...b, titleSizeHalfPt }))}
        />
      </Field>

      <Field label="目录条目字号" hint="可快速选择常用中文字号，也可按磅值微调（8pt–24pt）">
        <div className="toc-size-row">
          <Segmented<number>
            value={block.entrySizeHalfPt}
            options={TOC_ENTRY_SIZE_PRESETS.map(([v, label]) => [v, label])}
            onChange={(entrySizeHalfPt) => update((b) => ({ ...b, entrySizeHalfPt }))}
          />
          <label className="toc-pt-input">
            <span>自定义</span>
            <input
              type="number"
              min={8}
              max={24}
              step={0.5}
              value={entryPt}
              onChange={(e) => {
                const pt = Number(e.target.value)
                if (!Number.isFinite(pt)) return
                const clamped = Math.max(16, Math.min(48, Math.round(pt * 2)))
                update((b) => ({ ...b, entrySizeHalfPt: clamped }))
              }}
            />
            <span>pt</span>
          </label>
        </div>
      </Field>

      <Field label="中间引导符图样">
        <Segmented<TocLeader>
          value={block.leader}
          options={TOC_LEADER_OPTIONS.map(([v, label]) => [v, label])}
          onChange={(leader) => update((b) => ({ ...b, leader }))}
        />
      </Field>

      <Field label="目录行距">
        <Segmented<number>
          value={lineSpacing}
          options={[
            [1, '1.0'],
            [1.15, '1.15'],
            [1.25, '1.25'],
            [1.5, '1.5'],
            [1.75, '1.75'],
            [2, '2.0']
          ]}
          onChange={(next) => update((b) => ({ ...b, lineSpacing: next }))}
        />
      </Field>

      <fieldset className="group">
        <legend>分节与页码</legend>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={block.separateSection !== false}
            onChange={(e) => update((b) => ({ ...b, separateSection: e.target.checked }))}
          />
          目录独立成节（目录页无页眉页脚，正文从第 1 页编页）
        </label>
        <p className="field-hint">
          目录位于文档最前面时生效；取消勾选后目录将与正文连续排布、统一编页。
        </p>
      </fieldset>

      <fieldset className="group">
        <legend>收录的大标题（已选 {includedCount}/{candidates.length}）</legend>
        {candidates.length === 0 ? (
          <p className="field-hint">当前文档还没有“大标题”或“作业单”，请先从顶栏“添加 ▾”插入大标题。</p>
        ) : (
          <>
            <div className="toc-candidates-toolbar">
              <button type="button" className="link" onClick={() => setAllTitles(true)}>
                全选
              </button>
              <button type="button" className="link" onClick={() => setAllTitles(false)}>
                全不选
              </button>
            </div>
            <ul className="toc-candidates">
              {candidates.map((item) => {
                const checked = isBlockIncludedInToc(item)
                const pageNo = blockPageNumbers?.get(item.id)
                const label = (tocHeadingText(item) ?? '').trim() || (item.type === 'worksheet' ? '作业单' : '（无标题）')
                return (
                  <li key={item.id} className="toc-candidate-item">
                    <div className="toc-candidate-main">
                      <label className="checkbox toc-candidate-check">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            dispatch({
                              type: 'update-block',
                              blockId: item.id,
                              update: (b) =>
                                b.type === 'title' || b.type === 'worksheet'
                                  ? { ...b, includeInToc: e.target.checked }
                                  : b
                            })
                          }
                        />
                        <span className="toc-candidate-title" title={label}>
                          {item.type === 'worksheet' ? `[作业单] ${label}` : label}
                        </span>
                      </label>
                      <span className="toc-candidate-meta">
                        {pageNo !== undefined && <span className="toc-candidate-page">第 {pageNo} 页</span>}
                        {onJumpBlock !== undefined && (
                          <button type="button" className="link toc-candidate-jump" onClick={() => onJumpBlock(item.id)}>
                            定位
                          </button>
                        )}
                      </span>
                    </div>
                    {checked && (
                      <div className="toc-candidate-custom">
                        <span>目录显示</span>
                        <input
                          type="text"
                          value={item.tocLabel ?? ''}
                          placeholder={label}
                          aria-label={`修改“${label}”在目录中的显示文字`}
                          onChange={(e) => {
                            const val = e.target.value
                            dispatch({
                              type: 'update-block',
                              blockId: item.id,
                              update: (b) => {
                                if (b.type !== 'title' && b.type !== 'worksheet') return b
                                const { tocLabel: _t, ...rest } = b
                                return val.trim() === '' ? rest : { ...rest, tocLabel: val }
                              }
                            })
                          }}
                        />
                        {(item.tocLabel ?? '').trim() !== '' && (
                          <button
                            type="button"
                            className="link"
                            onClick={() =>
                              dispatch({
                                type: 'update-block',
                                blockId: item.id,
                                update: (b) => {
                                  if (b.type !== 'title' && b.type !== 'worksheet') return b
                                  const { tocLabel: _t, ...rest } = b
                                  return rest
                                }
                              })
                            }
                          >
                            恢复
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </fieldset>
    </>
  )
}

// ---------------- 版式设置 ----------------

function LayoutForm({ layout, dispatch, preset }: { layout: ProjectLayout; dispatch: Dispatch<EditorAction>; preset: FormatPreset }) {
  // 公式字母：这份教学案没有设置时用本机设置
  const machineUpright = useMathUpright()
  const keepTable = resolveKeepTableTogether(layout, preset)
  type Key = 'keepQuestionTogether' | 'keepKnowledgeTogether'
  const set = (key: Key, variant: Variant, value: boolean): void =>
    dispatch({ type: 'update-layout', layout: { ...layout, [key]: { ...layout[key], [variant]: value } } })
  const setTable = (variant: Variant, value: boolean): void =>
    dispatch({ type: 'update-layout', layout: { ...layout, keepTableTogether: { ...keepTable, [variant]: value } } })
  const row = (key: Key, variant: Variant, name: string, keepLabel: string) => (
    <Field label={name}>
      <Segmented<'keep' | 'split'>
        value={layout[key][variant] ? 'keep' : 'split'}
        options={[
          ['split', '允许跨页（节省纸张）'],
          ['keep', keepLabel]
        ]}
        onChange={(v) => set(key, variant, v === 'keep')}
      />
    </Field>
  )
  const tableRow = (variant: Variant, name: string) => (
    <Field label={name}>
      <Segmented<'keep' | 'split'>
        value={keepTable[variant] ? 'keep' : 'split'}
        options={[
          ['split', '允许跨页（节省纸张）'],
          ['keep', '整表同页']
        ]}
        onChange={(v) => setTable(variant, v === 'keep')}
      />
    </Field>
  )
  return (
    <>
      <fieldset className="group">
        <legend>题目</legend>
        <p className="field-hint">
          整题同页时，排不下的题目会整道移到下一页，前一页可能留下空白；允许跨页时，题干与首个选项行保持同页，
          其余选项及答案、详解均可跨页。
        </p>
        {row('keepQuestionTogether', 'teacher', '教案', '整题同页')}
        {row('keepQuestionTogether', 'student', '学案', '整题同页')}
      </fieldset>
      <fieldset className="group">
        <legend>知识点</legend>
        <p className="field-hint">整块同页时，排不下的知识点会整块移到下一页；允许跨页时，知识点的文字可以接到下一页。</p>
        {row('keepKnowledgeTogether', 'teacher', '教案', '整块同页')}
        {row('keepKnowledgeTogether', 'student', '学案', '整块同页')}
      </fieldset>
      <fieldset className="group">
        <legend>表格</legend>
        <p className="field-hint">整表同页时，排不下的表格会整体移到下一页；允许跨页时，表格会按行拆分到下一页（自动避开纵向合并单元格）。</p>
        {tableRow('teacher', '教案')}
        {tableRow('student', '学案')}
      </fieldset>
      <LineSpacingFields layout={layout} dispatch={dispatch} preset={preset} />
      <QuestionFieldsSettings layout={layout} dispatch={dispatch} preset={preset} />
      <fieldset className="group">
        <legend>难度显示</legend>
        <p className="field-hint">题干开头的难度标记。左侧大纲中始终显示等级和星级，方便浏览。</p>
        <Segmented<DifficultyDisplay>
          value={layout.difficultyDisplay}
          options={[
            ['both', '【B】★★'],
            ['grade', '只显示【B】'],
            ['stars', '只显示 ★★'],
            ['none', '不显示']
          ]}
          onChange={(difficultyDisplay) => dispatch({ type: 'update-layout', layout: { ...layout, difficultyDisplay } })}
        />
      </fieldset>
      <fieldset className="group">
        <legend>公式字母</legend>
        <p className="field-hint">公式中的字母（如 v、F、B）用正体还是斜体，预览与导出的 Word 一致。只对这份教学案生效；新教学案按首页“设置…”中的默认。</p>
        <Segmented<'upright' | 'italic'>
          value={(layout.mathUpright ?? machineUpright) ? 'upright' : 'italic'}
          options={[
            ['upright', '正体（不倾斜）'],
            ['italic', '斜体']
          ]}
          onChange={(v) => dispatch({ type: 'update-layout', layout: { ...layout, mathUpright: v === 'upright' } })}
        />
      </fieldset>
      <fieldset className="group">
        <legend>选项位置</legend>
        <p className="field-hint">选择题选项排成每行 2 项、4 项时，各列从哪里开始。可以把调好的间距另存为方案，所有教学案都能选用。</p>
        <OptionStopsEditor stops={layout.optionStops} onChange={(optionStops) => dispatch({ type: 'update-layout', layout: { ...layout, optionStops } })} />
      </fieldset>
      <LayoutPresetSave layout={layout} preset={preset} dispatch={dispatch} />
      <p className="field-hint">单道题、单个知识点可以在各自的“版式”中另行设置。</p>
    </>
  )
}

/** 从“版式设置”保存到格式预设：支持覆盖当前预设、覆盖已有其他预设，或另存为新自制预设 */
function LayoutPresetSave({ layout, preset, dispatch }: { layout: ProjectLayout; preset: FormatPreset; dispatch: Dispatch<EditorAction> }) {
  usePresetsVersion()
  const presets = allPresets()
  const [mode, setMode] = useState<'save-as' | 'overwrite' | null>(null)
  const [newName, setNewName] = useState('')
  const [targetId, setTargetId] = useState(preset.id)
  const [switchAfter, setSwitchAfter] = useState(true)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const hasOverride = hasBuiltinPresetOverride(preset.id)

  useEffect(() => {
    setTargetId(preset.id)
  }, [preset.id])

  const runSave = async (req: SavePresetLayoutRequest, switchToSaved: boolean): Promise<void> => {
    setBusy(true)
    setNotice(null)
    try {
      const r = await window.api.savePresetLayout(req)
      if (!r.ok) {
        setNotice({ kind: 'error', text: r.error })
        return
      }
      applyTemplateCatalog(r.value.catalog)
      if (switchToSaved) {
        dispatch({
          type: 'set-preset',
          presetId: r.value.savedPresetId,
          ...(r.value.savedPresetId !== preset.id ? { templateId: r.value.savedTemplateId } : {}),
          clearOverrides: true
        })
      }
      setMode(null)
      setNotice({
        kind: 'ok',
        text:
          req.mode === 'reset-builtin'
            ? `已恢复内置预设“${r.value.savedPresetName}”的默认版式。`
            : `已保存到预设“${r.value.savedPresetName}”，之后新建教学案默认使用这套版式。`
      })
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusy(false)
    }
  }

  const trimmedName = newName.trim()
  const nameProblem = trimmedName === '' ? '请输入新预设名称' : trimmedName.length > 30 ? '名称请不超过 30 个字' : null
  const targetPreset = presets.find((p) => p.id === targetId) ?? preset

  return (
    <fieldset className="group layout-preset-save">
      <legend>保存为格式预设</legend>
      <p className="field-hint">
        当前使用预设：<strong>{preset.name}</strong>
        {isBuiltinPreset(preset.id) ? (hasOverride ? '（内置 · 已自定义默认版式）' : '（内置）') : '（自制）'}。
        可将以上全部版式（跨页、行距、题目可选项、难度、公式字母、选项位置）保存到预设中。
      </p>
      {mode === null ? (
        <div className="layout-preset-save-actions">
          <button
            type="button"
            className="primary"
            disabled={busy}
            title={`用当前版式设置直接覆盖“${preset.name}”`}
            onClick={() => void runSave({ mode: 'overwrite', targetPresetId: preset.id, layout: extractPresetLayout(layout, preset) }, true)}
          >
            {busy ? '正在保存…' : '保存（覆盖当前预设）'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setNewName(`${preset.name}（自定义）`)
              setTargetId(preset.id)
              setSwitchAfter(true)
              setMode('save-as')
              setNotice(null)
            }}
          >
            另存为 / 覆盖其他…
          </button>
          {isBuiltinPreset(preset.id) && hasOverride && (
            <button
              type="button"
              className="link"
              disabled={busy}
              onClick={() => void runSave({ mode: 'reset-builtin', targetPresetId: preset.id }, true)}
            >
              恢复内置默认
            </button>
          )}
        </div>
      ) : (
        <div className="layout-preset-save-panel">
          <Segmented<'save-as' | 'overwrite'>
            value={mode}
            options={[
              ['save-as', '另存为新预设'],
              ['overwrite', '覆盖已有预设']
            ]}
            onChange={(m) => {
              setMode(m)
              setNotice(null)
            }}
          />
          {mode === 'save-as' ? (
            <>
              <label className="layout-preset-save-field">
                <span>新预设名称</span>
                <input
                  type="text"
                  autoFocus
                  maxLength={30}
                  value={newName}
                  placeholder="例如：高二物理双栏学案"
                  onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && nameProblem === null && !busy) {
                      void runSave({ mode: 'save-as', sourcePresetId: preset.id, name: trimmedName, layout: extractPresetLayout(layout, preset) }, switchAfter)
                    } else if (e.key === 'Escape') {
                      setMode(null)
                    }
                  }}
                />
              </label>
              <label className="checkbox">
                <input type="checkbox" checked={switchAfter} onChange={(e) => setSwitchAfter(e.target.checked)} />
                保存后把当前学案切换到这个新预设
              </label>
            </>
          ) : (
            <>
              <label className="layout-preset-save-field">
                <span>选择要覆盖的预设</span>
                <select value={targetPreset.id} onChange={(e) => setTargetId(e.target.value)}>
                  {presets.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                      {p.id === preset.id ? '（当前使用）' : ''}
                      {isBuiltinPreset(p.id) ? ' [内置]' : ' [自制]'}
                    </option>
                  ))}
                </select>
              </label>
              <p className="field-hint">
                {isBuiltinPreset(targetPreset.id)
                  ? `将覆盖内置预设“${targetPreset.name}”的本机默认版式，以后随时可点“恢复内置默认”。`
                  : `将直接改写自制预设“${targetPreset.name}”的 preset.json。`}
              </p>
              {targetPreset.id !== preset.id && (
                <label className="checkbox">
                  <input type="checkbox" checked={switchAfter} onChange={(e) => setSwitchAfter(e.target.checked)} />
                  覆盖后把当前学案切换到“{targetPreset.name}”
                </label>
              )}
            </>
          )}
          <div className="layout-preset-save-actions">
            <button
              type="button"
              className="primary"
              disabled={busy || (mode === 'save-as' && nameProblem !== null)}
              onClick={() => {
                const payload = extractPresetLayout(layout, preset)
                if (mode === 'save-as') {
                  void runSave({ mode: 'save-as', sourcePresetId: preset.id, name: trimmedName, layout: payload }, switchAfter)
                } else {
                  void runSave({ mode: 'overwrite', targetPresetId: targetPreset.id, layout: payload }, targetPreset.id === preset.id || switchAfter)
                }
              }}
            >
              {busy ? '正在保存…' : mode === 'save-as' ? '创建并保存' : `确认覆盖“${targetPreset.name}”`}
            </button>
            <button type="button" disabled={busy} onClick={() => setMode(null)}>
              取消
            </button>
          </div>
          {mode === 'save-as' && newName !== '' && nameProblem !== null && <p className="field-error">{nameProblem}</p>}
        </div>
      )}
      {notice !== null && (
        <p className={notice.kind === 'error' ? 'field-error' : 'layout-preset-save-ok'} role="status">
          {notice.text}
        </p>
      )}
    </fieldset>
  )
}

/** 题目可选项：审题、重点题、来源是否使用（默认随格式预设；关闭后不显示、不排版，数据保留） */
function QuestionFieldsSettings({ layout, dispatch, preset }: { layout: ProjectLayout; dispatch: Dispatch<EditorAction>; preset: FormatPreset }) {
  const effective = resolveQuestionFields(layout, preset)
  const presetValue = resolveQuestionFields({}, preset)
  const items: ReadonlyArray<readonly [keyof QuestionFields, string, string]> = [
    ['review', '审题', '题目中可填写审题，教师版排在解析之前'],
    ['important', '重点题', '题目可标为重点题，教师版题干前显示【重点题】'],
    ['origin', '来源', '教师版显示【来源】（排在解析之前）；关闭时不输出到教师版，仍可在题目“仅教师版”中查看和编辑']
  ]
  const set = (key: keyof QuestionFields, value: boolean): void => {
    const next: Partial<QuestionFields> = { ...layout.questionFields }
    // 与预设相同时不另存，以后换预设时跟随新预设
    if (value === presetValue[key]) delete next[key]
    else next[key] = value
    const { questionFields: _old, ...rest } = layout
    dispatch({ type: 'update-layout', layout: Object.keys(next).length > 0 ? { ...rest, questionFields: next } : rest })
  }
  return (
    <fieldset className="group">
      <legend>题目可选项</legend>
      <p className="field-hint">所有题型都可以使用的可选内容。默认随格式预设（“{preset.name}”{presetValue.review || presetValue.important || presetValue.origin ? '已打开' : '未打开'}）；关闭后不显示、不排版，已填写的内容保留。</p>
      {items.map(([key, label, hint]) => (
        <label key={key} className="checkbox" title={hint}>
          <input type="checkbox" checked={effective[key]} onChange={(e) => set(key, e.target.checked)} />
          {label}
        </label>
      ))}
    </fieldset>
  )
}

/** 行距：标题、题目、知识点、正文段落分别设置（倍数）；没改过的项显示格式预设的默认值 */
// 版式设置在 PresetContext 之外渲染，预设由参数传入
function LineSpacingFields({ layout, dispatch, preset }: { layout: ProjectLayout; dispatch: Dispatch<EditorAction>; preset: FormatPreset }) {
  const effective = resolveLineSpacing(layout, preset)
  const presetValue = resolveLineSpacing({}, preset)
  const items: ReadonlyArray<readonly [keyof LineSpacing, string]> = [
    ['heading', '标题'],
    ['question', '题目'],
    ['knowledge', '知识点'],
    ['body', '正文段落'],
    ['table', '表格']
  ]
  const set = (key: keyof LineSpacing, value: number | undefined): void => {
    const next: Partial<LineSpacing> = { ...layout.lineSpacing }
    if (value === undefined) delete next[key]
    else next[key] = value
    const { lineSpacing: _l, ...rest } = layout
    dispatch({ type: 'update-layout', layout: Object.keys(next).length > 0 ? { ...rest, lineSpacing: next } : rest })
  }
  const custom = layout.lineSpacing !== undefined && Object.keys(layout.lineSpacing).length > 0
  return (
    <fieldset className="group">
      <legend>行距</legend>
      <p className="field-hint">
        倍数，1 为单倍行距（与 Word 的“多倍行距”相同）。“题目”包括综合题、答案与解析；“表格”对表格单元格文字生效（学生版书写横线不受影响），单个表格也可在表格编辑器中单独调整。
        默认值来自格式预设“{preset.name}”。
      </p>
      <div className="line-spacing-grid">
        {items.map(([key, label]) => (
          <label key={key} title={`${label}的行距（倍数）；格式预设的默认值为 ${presetValue[key]}`}>
            {label}
            <input
              type="number"
              min={1}
              max={3}
              step={0.1}
              value={effective[key]}
              onChange={(e) => {
                const n = Math.round(Number(e.target.value) * 100) / 100
                if (Number.isFinite(n) && n >= 1 && n <= 3) set(key, n === presetValue[key] ? undefined : n)
              }}
            />
            倍
          </label>
        ))}
      </div>
      {custom && (
        <button type="button" className="link" onClick={() => dispatch({ type: 'update-layout', layout: (({ lineSpacing: _l, ...rest }) => rest)(layout) })}>
          恢复为格式预设的行距
        </button>
      )}
    </fieldset>
  )
}

/** 输入框标题旁的字体选择；改完后让输入框重新读取内容（字体会去掉文字自身的字体格式） */
function fontSelect(
  label: string,
  paragraphs: RichParagraph[],
  styleFont: FontFamily,
  onChange: (paragraphs: RichParagraph[]) => void,
  dispatch: Dispatch<EditorAction>
): ReactNode {
  return (
    <FontSelect
      label={label}
      paragraphs={paragraphs}
      styleFont={styleFont}
      onChange={(next) => {
        onChange(next)
        dispatch({ type: 'refresh-inspector' })
      }}
    />
  )
}

// ---------------- 综合题表单 ----------------

function CompositeForm({
  block,
  update,
  assetUrls,
  dispatch,
  questionNumbers,
  fields
}: {
  block: CompositeBlock
  update: (fn: (b: CompositeBlock) => CompositeBlock) => void
  assetUrls: ReadonlyMap<string, string>
  dispatch: Dispatch<EditorAction>
  questionNumbers: ReadonlyMap<string, string>
  fields: QuestionFields
}) {
  const set = (patch: Partial<CompositeBlock>): void => update((b) => ({ ...b, ...patch }))
  const setLayout = (patch: Partial<BlockLayout>): void => update((b) => ({ ...b, layout: { ...b.layout, ...patch } }))
  const [tab, setTab] = useQuestionTab()

  // 预览中点了仅教师版内容（答案、解析、知识点等），自动切到“仅教师版”；点了标题或背景材料切回“综合题”
  const focus = useContext(FieldFocusContext)
  useEffect(() => {
    if (focus === null || focus.blockId !== block.id) return
    setTab(TEACHER_FIELDS.has(focus.field) || /^figure:(answer|analysis):/.test(focus.field) ? 'teacher' : 'body')
  }, [focus, setTab, block.id])

  const tabs = (
    <div className="inspector-tabs">
      <Segmented<QuestionTab>
        value={tab}
        options={[
          ['body', '综合题'],
          ['teacher', '仅教师版']
        ]}
        onChange={setTab}
      />
    </div>
  )

  const layoutSection = (
    <LayoutFields layout={block.layout} onChange={setLayout} keepLabel="整题同页">
      <Checkbox
        label="从 1 重新编号"
        checked={block.restartNumbering === true}
        onChange={(restartNumbering) =>
          update((b) => {
            if (restartNumbering) return { ...b, restartNumbering: true }
            const { restartNumbering: _drop, ...rest } = b
            return rest
          })
        }
      />
    </LayoutFields>
  )

  if (tab === 'teacher') {
    return (
      <>
        {tabs}
        <TeacherFields
          blockId={block.id}
          data={block}
          set={(patch) => set(patch as Partial<CompositeBlock>)}
          assetUrls={assetUrls}
          dispatch={dispatch}
          fields={fields}
          answerHint="如“1.横波 2. 1.8 3.A”；也可以在各小题中分别填写"
          prefix={
            <Field label="位置" hint="集中在整道综合题最后，或分到每道小题后面（按题号拆开 / 合并，可撤销）">
              <AnswerPlacementControl block={block} questionNumbers={questionNumbers} dispatch={dispatch} />
            </Field>
          }
        />
        {layoutSection}
      </>
    )
  }

  const addItem = (kind: 'single-choice' | 'solve'): void => {
    const options = kind === 'single-choice' ? ['A', 'B', 'C', 'D'].map((label) => ({ label, content: { inlines: [] } })) : []
    const item = { id: newId(), type: 'question' as const, question: createQuestion({ kind, options }) }
    set({ items: [...block.items, item] })
    dispatch({ type: 'select', blockId: item.id })
  }
  return (
    <>
      {tabs}
      <Field label="标题" hint="如“材料一”；居中显示">
        <TextInput fieldId="title" value={block.title} onChange={(title) => set({ title })} />
      </Field>
      <Field
        label="背景材料（可选）"
        hint="小题共用的情境、材料；留空则不显示"
        aside={fontSelect('背景材料', block.background, STYLE_SPECS.compositeBackground.fontRole, (background) => set({ background }), dispatch)}
      >
        <RichTextField fieldId="background" value={block.background} rows={6} onChange={(background) => set({ background })} />
      </Field>
      <FigureList
        blockId={block.id}
        title="背景配图"
        kind="knowledge"
        paragraphs={block.background}
        figures={block.figures}
        assetUrls={assetUrls}
        onChange={(figures) => set({ figures })}
        onAddAsset={(asset) => dispatch({ type: 'add-asset', asset })}
      />
      <fieldset className="group">
        <legend>小题</legend>
        {block.items.length === 0 && <p className="field-hint">还没有小题。</p>}
        <ol className="composite-items">
          {block.items.map((item, i) => (
            <li key={item.id}>
              <button type="button" className="link" onClick={() => dispatch({ type: 'select', blockId: item.id })}>
                {i + 1}. {plainText(item.question.stem).replace(/\$[^$]*\$/g, '…').slice(0, 24) || '（空题目）'}
              </button>
            </li>
          ))}
        </ol>
        <p className="field-hint">点击小题进入编辑；题号与全卷连续编排。</p>
        <div className="group-actions">
          <button type="button" onClick={() => addItem('single-choice')}>
            添加选择题
          </button>
          <button type="button" onClick={() => addItem('solve')}>
            添加解答题
          </button>
          {block.items.length > 0 && (
            <button
              type="button"
              title="拆成独立的单题；拆开前会先把集中答案与解析分到各小题，可按 Ctrl+Z 撤销"
              onClick={() => dispatch({ type: 'split-composite', blockId: block.id })}
            >
              拆成单题
            </button>
          )}
        </div>
      </fieldset>
      {layoutSection}
    </>
  )
}

// ---------------- 知识点表单 ----------------

function KnowledgeForm({
  block,
  update,
  assetUrls,
  dispatch
}: {
  block: KnowledgeBlock
  update: (fn: (b: KnowledgeBlock) => KnowledgeBlock) => void
  assetUrls: ReadonlyMap<string, string>
  dispatch: Dispatch<EditorAction>
}) {
  const set = (patch: Partial<KnowledgeBlock>): void => update((b) => ({ ...b, ...patch }))
  const setLayout = (patch: Partial<BlockLayout>): void => update((b) => ({ ...b, layout: { ...b.layout, ...patch } }))
  return (
    <>
      <Field label="标题" hint="如“一、放缩圆”；留空则只显示内容">
        <TextInput fieldId="title" value={block.title} onChange={(title) => set({ title })} />
      </Field>
      <Field
        label="内容"
        hint="公式写作 $LaTeX$；填空写作 ______（下划线越多横线越长）；⟦⟧ 中的标记是导入的公式、图片或带格式文字，可移动或删除"
        aside={fontSelect('内容', block.content, STYLE_SPECS.body.fontRole, (content) => set({ content }), dispatch)}
      >
        <RichTextField fieldId="content" value={block.content} rows={10} onChange={(content) => set({ content })} />
      </Field>
      <ImageParagraphsNotice content={block.content} figures={block.figures} onApply={(content, figures) => set({ content, figures })} />
      <ParagraphSettings
        content={block.content}
        onUpdateContent={(fn) => update((b) => ({ ...b, content: fn(b.content) }))}
        onSplit={(i) => {
          const last = block.content.length - 1
          const stay = block.figures.filter((f) => (f.anchorParagraph ?? last) < i)
          const move = block.figures
            .filter((f) => (f.anchorParagraph ?? last) >= i)
            .map((f) => ({ ...f, anchorParagraph: (f.anchorParagraph ?? last) - i }))
          const rest = createKnowledge({ title: '', content: block.content.slice(i), figures: move })
          update((b) => ({ ...b, content: b.content.slice(0, i), figures: stay }))
          dispatch({ type: 'insert-blocks', blocks: [rest], afterBlockId: block.id })
        }}
      />
      <FigureList
        blockId={block.id}
        title="插图"
        kind="knowledge"
        paragraphs={block.content}
        figures={block.figures}
        assetUrls={assetUrls}
        onChange={(figures) => set({ figures })}
        onAddAsset={(asset) => dispatch({ type: 'add-asset', asset })}
      />
      <LayoutFields layout={block.layout} onChange={setLayout} keepLabel="整块同页" />
      <fieldset className="group">
        <legend>转换类型</legend>
        <div className="group-actions">
          <button
            type="button"
            onClick={() => dispatch({ type: 'convert-blocks', blockIds: [block.id], target: 'paragraph' })}
          >
            转为正文段落
          </button>
        </div>
        <p className="field-hint">
          转为正文段落后会保留标题文字与插图（插图转为独立图片段），可设为灰色底纹注释框。可按 Ctrl+Z 撤销。
        </p>
      </fieldset>
    </>
  )
}

function BodyLayoutFields({ block, update }: {
  block: ParagraphBlock
  update: (fn: (current: ParagraphBlock) => ParagraphBlock) => void
}) {
  const { pageBreakBefore, spaceAfterLines } = paragraphLayout(block)
  const multiple = block.content.length > 1
  return (
    <fieldset className="group">
      <legend>正文版式</legend>
      <Checkbox
        label="从新的一页开始"
        checked={pageBreakBefore}
        onChange={checked => update(b => setParagraphLayout(b, { pageBreakBefore: checked }))}
      />
      <Field label="段后空行" hint={multiple ? '整块正文从首段换页，空行加在最后一段之后。' : undefined}>
        <NumberInput
          label="正文段后空行"
          max={40}
          value={spaceAfterLines}
          onChange={lines => update(b => setParagraphLayout(b, { spaceAfterLines: lines }))}
        />
      </Field>
      {!multiple && (
        <Field label="首行缩进">
          <NumberInput
            label="第 1 段首行缩进"
            max={20}
            unit="格"
            value={block.content[0]?.format?.firstLineChars ?? 0}
            onChange={firstLineChars => update(b => ({
              ...b, content: setParagraphFormat(b.content, 0, { firstLineChars })
            }))}
          />
        </Field>
      )}
    </fieldset>
  )
}

/**
 * 知识点与正文段落的段落设置：每段的首行缩进格数、段后空行、从此段换页；
 * 知识点还可以从某一段拆分出新的知识点，拆出的部分拥有独立的版式设置。
 */
function ParagraphSettings({
  content,
  onUpdateContent,
  onSplit
}: {
  content: RichParagraph[]
  onUpdateContent: (fn: (content: RichParagraph[]) => RichParagraph[]) => void
  onSplit?: (index: number) => void
}) {
  if (content.length === 0) return null
  const setFormat = (i: number, patch: NonNullable<RichParagraph['format']>): void =>
    onUpdateContent((list) => setParagraphFormat(list, i, patch))

  return (
    <fieldset className="group">
      <legend>段落设置</legend>
      <p className="field-hint">
        每段可分别设置缩进、段后空行和换页
        {onSplit !== undefined ? '；也可以从某段拆分出新的知识点，单独设置版式。' : '。'}
      </p>
      <ol className="para-settings">
        {content.map((p, i) => (
          <li key={i} className="para-settings-row">
            <span className="para-settings-text" title={plainText(p)}>
              {i + 1}. {plainText(p).replace(/\$[^$]*\$/g, '…').slice(0, 18) || '（空）'}
            </span>
            <span className="para-settings-controls">
              <span className="para-settings-lines" title="这一段的首行缩进字数（0 表示不缩进）">
                缩进
                <NumberInput
                  compact
                  max={20}
                  unit="格"
                  label={`第 ${i + 1} 段首行缩进`}
                  value={p.format?.firstLineChars ?? 0}
                  onChange={(n) => setFormat(i, { firstLineChars: n })}
                />
              </span>
              <span className="para-settings-lines" title="这一段之后空出的行数">
                段后空行
                <NumberInput
                  compact
                  max={40}
                  label={`第 ${i + 1} 段之后空行`}
                  value={p.format?.spaceAfterLines ?? 0}
                  onChange={(n) => setFormat(i, { spaceAfterLines: n })}
                />
              </span>
              <label title="从这一段开始换到新的一页">
                <input
                  type="checkbox"
                  checked={p.format?.pageBreakBefore === true}
                  onChange={(e) => setFormat(i, { pageBreakBefore: e.target.checked })}
                />
                从新的一页开始
              </label>
              {onSplit !== undefined && i > 0 && (
                <button type="button" className="link" title="从这一段起拆分为新的知识点" onClick={() => onSplit(i)}>
                  拆分
                </button>
              )}
            </span>
          </li>
        ))}
      </ol>
    </fieldset>
  )
}

/** 题目与知识点共用的版式字段：留白、跨页、从新页开始 */
function LayoutFields({
  layout,
  onChange,
  keepLabel,
  children
}: {
  layout: BlockLayout
  onChange: (patch: Partial<BlockLayout>) => void
  keepLabel: string
  children?: ReactNode
}) {
  return (
    <fieldset className="group">
      <legend>版式</legend>
      {children}
      <Field label="学生版后留白" hint="单位：行">
        <NumberInput label="学生版后留白" value={layout.studentSpaceLines} onChange={(studentSpaceLines) => onChange({ studentSpaceLines })} />
      </Field>
      <Field label="教师版后留白" hint="单位：行">
        <NumberInput label="教师版后留白" value={layout.teacherSpaceLines} onChange={(teacherSpaceLines) => onChange({ teacherSpaceLines })} />
      </Field>
      <Field label="跨页">
        <Segmented<KeepTogether>
          value={layout.keepTogether}
          options={[
            ['auto', '跟随版式设置'],
            ['always', keepLabel],
            ['never', '允许跨页']
          ]}
          onChange={(keepTogether) => onChange({ keepTogether })}
        />
      </Field>
      <Checkbox label="从新的一页开始" checked={layout.pageBreakBefore} onChange={(pageBreakBefore) => onChange({ pageBreakBefore })} />
    </fieldset>
  )
}

// ---------------- 题目表单 ----------------

function QuestionForm({
  block,
  update,
  assetUrls,
  dispatch,
  linkOptionImages,
  projectStops,
  preset,
  fields
}: {
  block: QuestionBlock
  update: (fn: (b: QuestionBlock) => QuestionBlock) => void
  assetUrls: ReadonlyMap<string, string>
  dispatch: Dispatch<EditorAction>
  linkOptionImages: boolean
  projectStops: OptionStops
  preset: FormatPreset
  /** 题目可选项（审题、重点题）：关闭的不显示，数据保留 */
  fields: QuestionFields
}) {
  const q = block.question
  // 选项图片的尺寸变化时，选项输入框需要重新读取内容（它只在挂载时读取一次行内图片）
  const imageSig = optionImageSignature(q)
  const set = (patch: Partial<Question>): void => update((b) => ({ ...b, question: { ...b.question, ...patch } }))
  const setLayout = (patch: Partial<Question['layout']>): void =>
    update((b) => ({ ...b, question: { ...b.question, layout: { ...b.question.layout, ...patch } } }))

  const [tab, setTab] = useQuestionTab()

  // 预览中点了教师版的内容（答案、解析等），自动切到“仅教师版”；点了题干、选项等切回“题目”
  const focus = useContext(FieldFocusContext)
  useEffect(() => {
    if (focus === null || focus.blockId !== block.id) return
    // 答案、解析插图也在“仅教师版”中
    setTab(TEACHER_FIELDS.has(focus.field) || /^figure:(answer|analysis):/.test(focus.field) ? 'teacher' : 'body')
  }, [focus, setTab, block.id])

  const tabs = (
    <div className="inspector-tabs">
      <Segmented<QuestionTab>
        value={tab}
        options={[
          ['body', '题目'],
          ['teacher', '仅教师版']
        ]}
        onChange={setTab}
      />
    </div>
  )

  // 版式：“题目”与“仅教师版”两页都显示，改的是同一份设置，两处同步
  const layoutSection = (
    <LayoutFields layout={q.layout} onChange={setLayout} keepLabel="整题同页">
      {q.options.length > 0 && (
        <Field label="选项排列">
          <Segmented<OptionColumns>
            value={q.layout.optionColumns}
            options={[
              ['auto', '自动'],
              [1, '每行 1 项'],
              [2, '每行 2 项'],
              [4, '每行 4 项']
            ]}
            onChange={(optionColumns) => setLayout({ optionColumns })}
          />
        </Field>
      )}
      {q.options.length > 0 && (
        <Field
          label="选项位置"
          hint={(() => {
            const n = resolveOptionColumns(q.options, q.layout.optionColumns, q.layout.optionStops ?? projectStops)
            return n === 1 ? '现在每行 1 项，不用设置位置。' : `现在每行 ${n} 项。`
          })()}
        >
          <label className="checkbox checkbox--inline">
            <input
              type="checkbox"
              checked={q.layout.optionStops !== undefined}
              onChange={(e) => {
                if (e.target.checked) setLayout({ optionStops: copyStops(projectStops) })
                else update((b) => {
                  const { optionStops: _s, ...layout } = b.question.layout
                  return { ...b, question: { ...b.question, layout } }
                })
              }}
            />
            本题单独设置（否则用“版式设置”中的位置）
          </label>
          {q.layout.optionStops !== undefined && (
            <OptionStopsEditor stops={q.layout.optionStops} onChange={(optionStops) => setLayout({ optionStops })} />
          )}
        </Field>
      )}
    </LayoutFields>
  )

  if (tab === 'teacher') {
    return (
      <>
        {tabs}
        <TeacherFields blockId={block.id} data={q} set={(patch) => set(patch as Partial<Question>)} assetUrls={assetUrls} dispatch={dispatch} fields={fields} />
        {layoutSection}
      </>
    )
  }

  return (
    <>
      {tabs}
      <DifficultyField
        grade={difficultyOf(q, preset).grade}
        levels={preset.difficulty.levels}
        onChange={(difficulty) => set({ difficulty, stars: undefined })}
      />
      <label className="checkbox" title="变式题的题号为 a. b. c.，接在上一道题之后，不占用数字题号">
        <input
          type="checkbox"
          checked={q.numberStyle === 'variant'}
          onChange={(e) => update((b) => ({ ...b, question: withNumberStyle(b.question, e.target.checked) }))}
        />
        变式题（题号 a. b. c.）
      </label>
      <label className="checkbox" title="从本题开始题号重新从 1 编号（与变式题互斥，导出 Word 同步生效）">
        <input
          type="checkbox"
          checked={q.restartNumbering === true}
          onChange={(e) => update((b) => ({ ...b, question: withRestartNumbering(b.question, e.target.checked) }))}
        />
        从 1 重新编号
      </label>
      <Field
        label="题干"
        hint="公式写作 $LaTeX$；填空写作 ______（下划线越多横线越长）；⟦⟧ 中的标记是导入的公式、图片或带格式文字，可移动或删除"
        aside={fontSelect('题干', q.stem, STYLE_SPECS.question.fontRole, (stem) => set({ stem }), dispatch)}
      >
        <RichTextField fieldId="stem" value={q.stem} rows={5} onChange={(stem) => set({ stem })} insertTable={false} />
      </Field>

      <TableList
        blockId={block.id}
        paragraphs={q.stem}
        subQuestionCount={q.subQuestions.length}
        subQuestionStart={subQuestionStartNumber(q)}
        hasItems={q.options.length > 0 || q.subQuestions.length > 0}
        tables={q.tables ?? []}
        onChange={(tables) => set({ tables: tables.length > 0 ? tables : undefined })}
      />

      <FigureList
        blockId={block.id}
        kind="question"
        paragraphs={q.stem}
        subQuestionCount={q.subQuestions.length}
        subQuestionStart={subQuestionStartNumber(q)}
        figures={q.figures}
        assetUrls={assetUrls}
        onChange={(figures) => set({ figures })}
        onAddAsset={(asset) => dispatch({ type: 'add-asset', asset })}
      />

      <fieldset className="group">
        <legend>选项</legend>
        {q.options.length === 0 && <p className="field-hint">没有选项。选择题请添加选项。</p>}
        {q.options.length > 0 && (
          <div className="group-font-row">
            <span>字体</span>
            {fontSelect(
              '选项',
              q.options.map((o) => o.content),
              STYLE_SPECS.option.fontRole,
              (contents) => set({ options: q.options.map((o, i) => ({ ...o, content: contents[i]! })) }),
              dispatch
            )}
          </div>
        )}
        {q.options.map((opt, i) => (
          <div key={`${block.id}-${opt.label}-${q.options.length}-${imageSig}`} className="option-row">
            <span className="option-label">{opt.label}</span>
            <ParagraphField
              fieldId={`option:${i}`}
              value={opt.content}
              onChange={(content) => set({ options: q.options.map((o, j) => (j === i ? { ...o, content } : o)) })}
            />
            <button
              type="button"
              className="icon-button"
              title={`删除选项 ${opt.label}`}
              aria-label={`删除选项 ${opt.label}`}
              onClick={() => set({ options: relabel(q.options.filter((_, j) => j !== i)) })}
            >
              ×
            </button>
          </div>
        ))}
        <div className="group-actions">
          <button
            type="button"
            disabled={q.options.length >= 8}
            onClick={() =>
              set({
                options: [...q.options, { label: String.fromCharCode(65 + q.options.length), content: { inlines: [] } }],
                kind: q.kind === 'solve' || q.kind === 'fill-blank' ? 'single-choice' : q.kind
              })
            }
          >
            添加选项
          </button>
          {q.options.length > 0 && (
            <label className="checkbox checkbox--inline">
              <input
                type="checkbox"
                checked={q.kind === 'multi-choice'}
                onChange={(e) => set({ kind: e.target.checked ? 'multi-choice' : 'single-choice' })}
              />
              多选题
            </label>
          )}
        </div>
      </fieldset>

      <OptionImageControls
        blockId={block.id}
        question={q}
        assetUrls={assetUrls}
        onUpdate={(fn) =>
          update((b) => {
            const question = fn(b.question)
            return question === b.question ? b : { ...b, question }
          })
        }
        linked={linkOptionImages}
        onLinkedChange={(value) => dispatch({ type: 'set-link-option-images', value })}
      />

      <fieldset className="group">
        <legend>小问</legend>
        {q.subQuestions.length > 0 && (
          <div className="group-font-row">
            <span>字体</span>
            {fontSelect(
              '小问',
              q.subQuestions.flatMap((sq) => sq.content),
              STYLE_SPECS.subQuestion.fontRole,
              (all) => {
                // 按各小问的段数切回去
                let k = 0
                set({ subQuestions: q.subQuestions.map((sq) => ({ ...sq, content: sq.content.map(() => all[k++]!) })) })
              },
              dispatch
            )}
          </div>
        )}
        {q.subQuestions.map((sq, i) => {
          const meta = [
            (sq.options?.length ?? 0) > 0 ? `${sq.options!.length} 个选项` : '',
            (sq.figures?.length ?? 0) > 0 ? `${sq.figures!.length} 张插图` : '',
            (sq.studentSpaceLines ?? 0) > 0 ? `学案留${sq.studentSpaceLines}行` : '',
            (sq.teacherSpaceLines ?? 0) > 0 ? `教案留${sq.teacherSpaceLines}行` : ''
          ]
            .filter(Boolean)
            .join(' · ')
          return (
          <div key={sq.id} className="field">
            <div className="field-label-row">
              <span className="field-label">({subQuestionNumber(q, i)}){meta !== '' ? ` · ${meta}` : ''}</span>
              <div className="subquestion-parent-actions">
                <button
                  type="button"
                  className="link"
                  title="打开此小问的专属编辑面板，管理小问选项与插图"
                  onClick={() => dispatch({ type: 'select', blockId: sq.id })}
                >
                  选项与插图 →
                </button>
                <button
                  type="button"
                  className="link danger"
                  onClick={() => set({ subQuestions: q.subQuestions.filter((s) => s.id !== sq.id) })}
                >
                  删除
                </button>
              </div>
            </div>
            <RichTextField
              fieldId={`sub:${i}`}
              value={sq.content}
              rows={2}
              onChange={(content) =>
                set({ subQuestions: q.subQuestions.map((s, j) => (j === i ? { ...s, content } : s)) })
              }
            />
          </div>
          )
        })}
        <div className="group-actions">
          <button
            type="button"
            onClick={() => set({ subQuestions: [...q.subQuestions, { id: newId(), content: [] }] })}
          >
            添加小问
          </button>
          <button
            type="button"
            onClick={() => {
              const id = newId()
              set({
                subQuestions: [
                  ...q.subQuestions,
                  {
                    id,
                    content: [],
                    options: ['A', 'B', 'C', 'D'].map((label) => ({ label, content: { inlines: [] } }))
                  }
                ]
              })
              dispatch({ type: 'select', blockId: id })
            }}
          >
            添加选择小问
          </button>
        </div>
      </fieldset>


      {layoutSection}
    </>
  )
}

// ---------------- 附属小问表单 ----------------

function SubQuestionForm({
  located,
  assetUrls,
  dispatch,
  linkOptionImages,
  projectStops
}: {
  located: LocatedSubQuestion
  assetUrls: ReadonlyMap<string, string>
  dispatch: Dispatch<EditorAction>
  linkOptionImages: boolean
  projectStops: OptionStops
}) {
  const { parent, sub, index } = located
  const totalSubs = parent.question.subQuestions.length
  const opts = sub.options ?? []
  const figs = sub.figures ?? []
  const imageSig = optionImageSignature(sub)

  const updateSub = (fn: (sq: SubQuestion) => SubQuestion): void =>
    dispatch({
      type: 'update-block',
      blockId: parent.id,
      update: (b) =>
        b.type === 'question'
          ? {
              ...b,
              question: {
                ...b.question,
                subQuestions: b.question.subQuestions.map((s) => (s.id === sub.id ? fn(s) : s))
              }
            }
          : b
    })
  const setSub = (patch: Partial<SubQuestion>): void => updateSub((s) => ({ ...s, ...patch }))
  const effectiveStops = sub.optionStops ?? parent.question.layout.optionStops ?? projectStops

  return (
    <>
      <div className="subquestion-parent-bar">
        <button
          type="button"
          className="link"
          onClick={() => dispatch({ type: 'select', blockId: parent.id })}
        >
          ← 返回所属大题
        </button>
        <div className="subquestion-parent-actions">
          <button
            type="button"
            disabled={index <= 0}
            onClick={() => dispatch({ type: 'move-block', blockId: sub.id, delta: -1 })}
          >
            上移
          </button>
          <button
            type="button"
            disabled={index >= totalSubs - 1}
            onClick={() => dispatch({ type: 'move-block', blockId: sub.id, delta: 1 })}
          >
            下移
          </button>
          <button
            type="button"
            className="link danger"
            onClick={() => dispatch({ type: 'delete-block', blockId: sub.id })}
          >
            删除
          </button>
        </div>
      </div>

      <Field
        label={`小问 (${subQuestionNumber(parent.question, index)}) 内容`}
        hint="公式写作 $LaTeX$；填空写作 ______；⟦⟧ 中的标记是导入的公式、图片或带格式文字"
        aside={fontSelect('小问内容', sub.content, STYLE_SPECS.subQuestion.fontRole, (content) => setSub({ content }), dispatch)}
      >
        <RichTextField fieldId="content" value={sub.content} rows={4} onChange={(content) => setSub({ content })} />
      </Field>

      <FigureList
        blockId={parent.id}
        subQuestionId={sub.id}
        title="小问插图"
        kind="question"
        paragraphs={sub.content}
        figures={figs}
        assetUrls={assetUrls}
        onChange={(nextFigs) => setSub({ figures: nextFigs.length > 0 ? nextFigs : undefined })}
        onAddAsset={(asset) => dispatch({ type: 'add-asset', asset })}
      />

      <fieldset className="group">
        <legend>小问选项</legend>
        {opts.length === 0 && <p className="field-hint">没有选项。选择小问请点击下方“添加选项”。</p>}
        {opts.length > 0 && (
          <div className="group-font-row">
            <span>字体</span>
            {fontSelect(
              '小问选项',
              opts.map((o) => o.content),
              STYLE_SPECS.option.fontRole,
              (contents) => setSub({ options: opts.map((o, i) => ({ ...o, content: contents[i]! })) }),
              dispatch
            )}
          </div>
        )}
        {opts.map((opt, i) => (
          <div key={`${sub.id}-${opt.label}-${opts.length}-${imageSig}`} className="option-row">
            <span className="option-label">{opt.label}</span>
            <ParagraphField
              fieldId={`option:${i}`}
              value={opt.content}
              onChange={(content) => setSub({ options: opts.map((o, j) => (j === i ? { ...o, content } : o)) })}
            />
            <button
              type="button"
              className="icon-button"
              title={`删除选项 ${opt.label}`}
              aria-label={`删除选项 ${opt.label}`}
              onClick={() => {
                const next = relabel(opts.filter((_, j) => j !== i))
                setSub({ options: next.length > 0 ? next : undefined })
              }}
            >
              ×
            </button>
          </div>
        ))}
        <div className="group-actions">
          <button
            type="button"
            disabled={opts.length >= 8}
            onClick={() =>
              setSub({
                options: [...opts, { label: String.fromCharCode(65 + opts.length), content: { inlines: [] } }]
              })
            }
          >
            添加选项
          </button>
          {opts.length > 0 && (
            <label className="checkbox checkbox--inline">
              <input
                type="checkbox"
                checked={sub.multiChoice === true}
                onChange={(e) => setSub({ multiChoice: e.target.checked ? true : undefined })}
              />
              多选题
            </label>
          )}
        </div>
      </fieldset>

      <OptionImageControls
        blockId={parent.id}
        subQuestionId={sub.id}
        question={sub}
        assetUrls={assetUrls}
        onUpdate={updateSub}
        linked={linkOptionImages}
        onLinkedChange={(value) => dispatch({ type: 'set-link-option-images', value })}
      />

      {opts.length > 0 && (
        <fieldset className="group">
          <legend>选项排列</legend>
          <Field label="每行项数">
            <Segmented<OptionColumns>
              value={sub.optionColumns ?? 'auto'}
              options={[
                ['auto', '自动'],
                [1, '每行 1 项'],
                [2, '每行 2 项'],
                [4, '每行 4 项']
              ]}
              onChange={(optionColumns) => setSub({ optionColumns })}
            />
          </Field>
          <Field
            label="选项位置"
            hint={(() => {
              const n = resolveOptionColumns(opts, sub.optionColumns ?? 'auto', effectiveStops)
              return n === 1 ? '现在每行 1 项，不用设置位置。' : `现在每行 ${n} 项。`
            })()}
          >
            <label className="checkbox checkbox--inline">
              <input
                type="checkbox"
                checked={sub.optionStops !== undefined}
                onChange={(e) => {
                  if (e.target.checked) setSub({ optionStops: copyStops(effectiveStops) })
                  else updateSub(({ optionStops: _drop, ...rest }) => rest)
                }}
              />
              本小问单独设置（否则跟随大题或工程版式）
            </label>
            {sub.optionStops !== undefined && (
              <OptionStopsEditor stops={sub.optionStops} onChange={(optionStops) => setSub({ optionStops })} />
            )}
          </Field>
        </fieldset>
      )}

      <fieldset className="group">
        <legend>小问留白</legend>
        <Field label="学生版后留白" hint="单位：行">
          <NumberInput
            label="学生版后留白"
            value={sub.studentSpaceLines ?? 0}
            onChange={(v) =>
              updateSub((s) => {
                if (v > 0) return { ...s, studentSpaceLines: v }
                const { studentSpaceLines: _drop, ...rest } = s
                return rest
              })
            }
          />
        </Field>
        <Field label="教师版后留白" hint="单位：行">
          <NumberInput
            label="教师版后留白"
            value={sub.teacherSpaceLines ?? 0}
            onChange={(v) =>
              updateSub((s) => {
                if (v > 0) return { ...s, teacherSpaceLines: v }
                const { teacherSpaceLines: _drop, ...rest } = s
                return rest
              })
            }
          />
        </Field>
      </fieldset>
    </>
  )
}

// ---------------- 通用输入控件 ----------------

type QuestionTab = 'body' | 'teacher'

/** 只出现在教师版中的字段（预览中点到这些内容时切到“仅教师版”） */
const TEACHER_FIELDS = new Set(['answer', 'knowledgePoints', 'keyPoint', 'difficultPoint', 'origin', 'review', 'analysis'])

/** 题目属性栏当前在“题目”还是“仅教师版”：换选其他题目时保持不变 */
let lastQuestionTab: QuestionTab = 'body'
function useQuestionTab(): [QuestionTab, (t: QuestionTab) => void] {
  const [tab, setTabState] = useState<QuestionTab>(lastQuestionTab)
  const setTab = useCallback((t: QuestionTab) => {
    lastQuestionTab = t
    setTabState(t)
  }, [])
  return [tab, setTab]
}

/** 题目与综合题共用的“仅教师版”数据结构 */
interface TeacherContent {
  important?: boolean
  answer: RichText
  answerFigures?: QuestionFigure[]
  knowledgePoints?: string[]
  keyPoint?: string
  difficultPoint?: string
  origin?: string
  review?: RichText
  analysis: RichText
  analysisFigures?: QuestionFigure[]
}

/**
 * 题目与综合题共用的“仅教师版”内容：重点题、答案（及答案插图）、知识点、重点、难点、审题、解析（及解析插图）。
 * 答案、解析的插图与知识点插图相同，可放在某段之后、某段右侧或自由位置。
 */
function TeacherFields({
  blockId,
  data,
  set,
  assetUrls,
  dispatch,
  fields,
  prefix,
  answerHint
}: {
  blockId: string
  data: TeacherContent
  set: (patch: Partial<TeacherContent>) => void
  assetUrls: ReadonlyMap<string, string>
  dispatch: Dispatch<EditorAction>
  fields: QuestionFields
  prefix?: ReactNode
  answerHint?: string
}) {
  const addAsset = (asset: Asset): void => dispatch({ type: 'add-asset', asset })
  return (
    <>
      <p className="field-hint">以下内容只出现在教师版（教案）中。</p>
      {prefix}
      {fields.important && (
        <label className="checkbox" title="教师版题目前显示【重点题】">
          <input type="checkbox" checked={data.important === true} onChange={(e) => set({ important: e.target.checked ? true : undefined })} />
          重点题
        </label>
      )}
      <Field label="答案" {...(answerHint !== undefined ? { hint: answerHint } : {})} aside={fontSelect('答案', data.answer, STYLE_SPECS.answer.fontRole, (answer) => set({ answer }), dispatch)}>
        <RichTextField fieldId="answer" value={data.answer} rows={3} onChange={(answer) => set({ answer })} />
      </Field>
      <ImageParagraphsNotice
        content={data.answer}
        figures={data.answerFigures ?? []}
        onApply={(answer, answerFigures) => set({ answer, answerFigures })}
      />
      <FigureList
        blockId={blockId}
        list="answer"
        title="答案插图"
        kind="knowledge"
        paragraphs={data.answer}
        figures={data.answerFigures ?? []}
        assetUrls={assetUrls}
        onChange={(answerFigures) => set({ answerFigures: answerFigures.length > 0 ? answerFigures : undefined })}
        onAddAsset={addAsset}
      />
      <Field label="知识点" hint="多个知识点用顿号或逗号分隔">
        <TextInput
          fieldId="knowledgePoints"
          value={(data.knowledgePoints ?? []).join('、')}
          onChange={(v) =>
            set({
              knowledgePoints: v
                .split(/[、,，;；]/)
                .map((s) => s.trim())
                .filter(Boolean)
            })
          }
        />
      </Field>
      <Field label="重点">
        <TextInput fieldId="keyPoint" value={data.keyPoint ?? ''} onChange={(v) => set({ keyPoint: v || undefined })} />
      </Field>
      <Field label="难点">
        <TextInput fieldId="difficultPoint" value={data.difficultPoint ?? ''} onChange={(v) => set({ difficultPoint: v || undefined })} />
      </Field>
      <Field
        label="来源"
        hint={
          fields.origin
            ? '教师版排在解析之前，显示【来源】（可在“版式设置 → 题目可选项”中关闭输出）'
            : '仅记录在题目中，当前未输出到教师版（可在“版式设置 → 题目可选项”中勾选“来源”以显示【来源】）'
        }
      >
        <TextInput fieldId="origin" value={data.origin ?? ''} onChange={(v) => set({ origin: v || undefined })} />
      </Field>
      {fields.review && (
        <Field label="审题" hint="排在解析之前，教师版显示【审题】">
          <RichTextField fieldId="review" value={data.review ?? []} rows={2} onChange={(review) => set({ review: review.length > 0 ? review : undefined })} />
        </Field>
      )}
      <Field label="解析" aside={fontSelect('解析', data.analysis, STYLE_SPECS.analysis.fontRole, (analysis) => set({ analysis }), dispatch)}>
        <RichTextField fieldId="analysis" value={data.analysis} rows={8} onChange={(analysis) => set({ analysis })} />
      </Field>
      <ImageParagraphsNotice
        content={data.analysis}
        figures={data.analysisFigures ?? []}
        onApply={(analysis, analysisFigures) => set({ analysis, analysisFigures })}
      />
      <FigureList
        blockId={blockId}
        list="analysis"
        title="解析插图"
        kind="knowledge"
        paragraphs={data.analysis}
        figures={data.analysisFigures ?? []}
        assetUrls={assetUrls}
        onChange={(analysisFigures) => set({ analysisFigures: analysisFigures.length > 0 ? analysisFigures : undefined })}
        onAddAsset={addAsset}
      />
    </>
  )
}

/**
 * 正文中有单独成段的图片（如从墨案、网页粘贴来的）时提示，可一键转为插图：
 * 转换后在插图栏中调整位置和大小，排版效果不变。
 */
function ImageParagraphsNotice({
  content,
  figures,
  onApply
}: {
  content: RichText
  figures: QuestionFigure[]
  onApply: (content: RichText, figures: QuestionFigure[]) => void
}) {
  if (!hasImageParagraphs(content)) return null
  return (
    <div className="field-notice">
      <p>上面的内容中有单独成段的图片，不能在插图栏中调整大小和位置。</p>
      <button
        type="button"
        onClick={() => {
          const r = imageParagraphsToFigures(content, figures)
          onApply(r.content, r.figures)
        }}
      >
        转为插图
      </button>
    </div>
  )
}

function Field({ label, hint, children, aside }: { label: string; hint?: string; children: ReactNode; aside?: ReactNode }) {
  const id = useId()
  const labelEl = (
    <span className="field-label" id={id}>
      {label}
    </span>
  )
  return (
    <div className="field" role="group" aria-labelledby={id}>
      {aside === undefined ? (
        labelEl
      ) : (
        <div className="field-label-row">
          {labelEl}
          {aside}
        </div>
      )}
      <div className="field-control">{children}</div>
      {hint !== undefined && <p className="field-hint">{hint}</p>}
    </div>
  )
}

const EDIT_HINT = '公式写作 $LaTeX$，如 $\\frac{1}{2}mv^2$。⟦⟧ 中是从 Word 导入的公式、图片或带格式的文字，可以移动或删除。'

/**
 * 多段富文本的文本框。输入框保留自己的草稿，只在挂载时从模型读取一次，
 * 避免“解析 → 再生成”把用户正在输入的内容改掉（例如还没配对的 $）。
 */
function RichTextField({
  value,
  rows,
  onChange,
  fieldId,
  insertTable = true
}: {
  value: RichText
  rows: number
  onChange: (v: RichText) => void
  /** 对应预览段落的字段名，用于“点击预览定位到编辑框” */
  fieldId?: string
  /** 是否显示“插入表格”：题干的表格在下方“题干表格”中插入与设置位置 */
  insertTable?: boolean
}) {
  const [initial] = useState(() => toEditable(value))
  const [draft, setDraft] = useState(initial.text)
  const ref = useRef<HTMLTextAreaElement>(null)
  useFieldFocus(fieldId, ref)
  const latest = useRef(value)
  latest.current = value
  const update = (text: string): void => {
    setDraft(text)
    // 文本框只编辑文字：按段落顺序保留原有的段落格式（缩进、空行、换页）
    const next = fromEditable(text, initial.objects).map((p, i) => {
      const format = latest.current[i]?.format
      return format !== undefined ? { ...p, format } : p
    })
    onChange(next)
  }
  // 加粗、倾斜、下划线：属性面板顶部的格式工具与 Ctrl+B / I / U
  // 段落对齐：光标所在的段或选中的几段（输入框中一行一段）；左对齐即清除对齐，回到样式默认
  const align = (paragraphs: number[], to: 'left' | 'center' | 'right'): void => {
    onChange(
      latest.current.map((p, i) => {
        if (!paragraphs.includes(i)) return p
        const { align: _a, ...rest } = p.format ?? {}
        const format = to === 'left' ? rest : { ...rest, align: to }
        return Object.keys(format).length > 0 ? { ...p, format } : { inlines: p.inlines }
      })
    )
  }
  const formattable = useFormattable(ref, () => ({ text: draft, objects: initial.objects as Map<number, Inline> }), update, align)
  // 表格：⟦表格N⟧ 标记对应的表格在编辑器中修改；n 为 null 表示插入新表格
  const [tableEdit, setTableEdit] = useState<{ n: number | null; table: TableInline } | null>(null)
  const tableTokens = [...draft.matchAll(/⟦表格(\d+)⟧/g)].map((m) => Number(m[1]))
  const objects = initial.objects as Map<number, Inline>
  const saveTable = (table: TableInline): void => {
    if (tableEdit?.n != null) {
      objects.set(tableEdit.n, table)
      update(draft)
    } else {
      // 新表格独占一行，插在光标处
      const n = Math.max(0, ...objects.keys()) + 1
      objects.set(n, table)
      const pos = ref.current?.selectionStart ?? draft.length
      const before = draft.slice(0, pos)
      const after = draft.slice(pos)
      const lead = before === '' || before.endsWith('\n') ? '' : '\n'
      const trail = after === '' || after.startsWith('\n') ? '' : '\n'
      update(`${before}${lead}⟦表格${n}⟧${trail}${after}`)
    }
    setTableEdit(null)
  }
  return (
    <div className="text-field">
      <textarea
        ref={ref}
        rows={rows}
        value={draft}
        spellCheck={false}
        title={EDIT_HINT}
        onChange={(e) => update(e.target.value)}
        {...formattable}
      />
      {tableEdit !== null && (
        <TableEditor
          table={tableEdit.table}
          title={tableEdit.n === null ? '插入表格' : '编辑表格'}
          onSave={saveTable}
          onCancel={() => setTableEdit(null)}
        />
      )}
      <div className="text-field-tools">
        {tableTokens.map((n, k) => {
          const t = objects.get(n)
          return t?.type === 'table' ? (
            <button key={`${n}-${k}`} type="button" className="table-edit-button" onClick={() => setTableEdit({ n, table: t })} title="删除表格：在输入框中删掉 ⟦表格⟧ 标记">
              编辑表格{tableTokens.length > 1 ? k + 1 : ''}
            </button>
          ) : null
        })}
        {insertTable && (
          <button type="button" className="table-edit-button" onClick={() => setTableEdit({ n: null, table: createTable(3, 3) })}>
            插入表格
          </button>
        )}
        <InsertFormulaButton target={ref} text={draft} onInsert={update} />
      </div>
    </div>
  )
}

function ParagraphField({ value, onChange, fieldId }: { value: RichParagraph; onChange: (v: RichParagraph) => void; fieldId?: string }) {
  const [initial] = useState(() => paragraphToEditable(value))
  const [draft, setDraft] = useState(initial.text)
  const ref = useRef<HTMLInputElement>(null)
  useFieldFocus(fieldId, ref)
  const latest = useRef(value)
  latest.current = value
  const update = (text: string): void => {
    setDraft(text)
    // 文本框只编辑文字：保留段落格式（如字体）
    const next = paragraphFromEditable(text, initial.objects)
    const format = latest.current.format
    onChange(format !== undefined ? { ...next, format } : next)
  }
  const formattable = useFormattable(ref, () => ({ text: draft, objects: initial.objects as Map<number, Inline> }), update)
  return (
    <div className="text-field text-field--inline">
      <input
        ref={ref}
        type="text"
        value={draft}
        spellCheck={false}
        title={EDIT_HINT}
        onChange={(e) => update(e.target.value)}
        {...formattable}
      />
      <InsertFormulaButton target={ref} text={draft} onInsert={update} compact />
    </div>
  )
}

/** 打开公式编辑器，把新公式以 $LaTeX$ 插入到光标位置 */
function InsertFormulaButton(props: {
  target: RefObject<HTMLTextAreaElement | HTMLInputElement | null>
  text: string
  onInsert: (text: string) => void
  compact?: boolean
}) {
  const open = useOpenFormulaEditor()
  if (open === null) return null
  return (
    <button
      type="button"
      className={props.compact === true ? 'icon-button insert-formula' : 'link insert-formula'}
      title="插入公式"
      aria-label="插入公式"
      onClick={() => {
        const el = props.target.current
        const pos = el?.selectionStart ?? props.text.length
        open({
          mode: 'insert',
          initialLatex: '',
          initialDisplay: false,
          onSave: (latex) => {
            props.onInsert(`${props.text.slice(0, pos)}$${latex}$${props.text.slice(pos)}`)
          }
        })
      }}
    >
      {props.compact === true ? 'ƒx' : '插入公式…'}
    </button>
  )
}

/** 删除选项后重新按 A、B、C…… 排序 */
function relabel(options: Question['options']): Question['options'] {
  return options.map((o, i) => ({ ...o, label: String.fromCharCode(65 + i) }))
}

function TextInput({ value, width, onChange, fieldId }: { value: string; width?: string; onChange: (v: string) => void; fieldId?: string }) {
  const ref = useRef<HTMLInputElement>(null)
  useFieldFocus(fieldId, ref)
  return (
    <input
      ref={ref}
      type="text"
      value={value}
      spellCheck={false}
      style={width === undefined ? undefined : { width }}
      onChange={(e) => onChange(e.target.value)}
    />
  )
}

/** 数值输入：数字框右侧带 − / + 按钮，点一下增减 1 单位；仍可直接输入 */
function NumberInput({
  value,
  onChange,
  max = 60,
  label,
  compact = false,
  unit = '行'
}: {
  value: number
  onChange: (v: number) => void
  max?: number
  /** 读屏用的名称，如“学生版后留白” */
  label: string
  compact?: boolean
  unit?: string
}) {
  const set = (v: number): void => onChange(Math.max(0, Math.min(max, Math.round(v))))
  return (
    <span className={compact ? 'num-stepper num-stepper--compact' : 'num-stepper'}>
      <input
        type="number"
        min={0}
        max={max}
        step={1}
        value={value}
        aria-label={`${label}（${unit}）`}
        onChange={(e) => {
          const n = Number(e.target.value)
          if (e.target.value !== '' && Number.isFinite(n) && n >= 0) set(n)
        }}
      />
      <button type="button" aria-label={`${label}减少 1 ${unit}`} title={`减少 1 ${unit}`} disabled={value <= 0} onClick={() => set(value - 1)}>
        −
      </button>
      <button type="button" aria-label={`${label}增加 1 ${unit}`} title={`增加 1 ${unit}`} disabled={value >= max} onClick={() => set(value + 1)}>
        +
      </button>
    </span>
  )
}

function Checkbox({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="checkbox">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  )
}

function Segmented<T extends string | number>({
  value,
  options,
  onChange
}: {
  value: T
  options: ReadonlyArray<readonly [T, string]>
  onChange: (v: T) => void
}) {
  return (
    <div className="segmented" role="radiogroup">
      {options.map(([v, label]) => (
        <button
          key={String(v)}
          type="button"
          role="radio"
          aria-checked={v === value}
          className={v === value ? 'is-active' : ''}
          onClick={() => onChange(v)}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

/** 栏目标题前置小图标（来自模板默认图标或自选图片） */
function SectionIconField({
  icon,
  templateIcon,
  assetUrls,
  onSet
}: {
  icon: HeaderImage | undefined
  templateIcon: { icon: HeaderImage; asset: Asset } | null
  assetUrls: ReadonlyMap<string, string>
  onSet: (icon: HeaderImage | undefined, asset?: Asset) => void
}) {
  const pickCustom = (): void => {
    void window.api.pickImages(false, '选择栏目标题图标').then(async (picked) => {
      const f = picked[0]
      if (f === undefined) return
      const data = f.data
      let ratio = 1
      try {
        const bitmap = await createImageBitmap(new Blob([data as Uint8Array<ArrayBuffer>], { type: f.mime }))
        ratio = bitmap.width / Math.max(1, bitmap.height)
        bitmap.close()
      } catch {
        // 无法读取尺寸时按正方形估算
      }
      const asset = await createAsset(data, f.mime)
      onSet({ assetId: asset.id, widthEmu: Math.round(SECTION_ICON_HEIGHT_EMU * ratio), heightEmu: SECTION_ICON_HEIGHT_EMU }, asset)
    })
  }
  return (
    <fieldset className="group">
      <legend>标题图标</legend>
      <div className="image-field image-field--compact">
        <div className="image-field-preview">
          {icon === undefined ? <span className="image-field-empty">无</span> : <img src={assetUrls.get(icon.assetId)} alt="栏目图标" />}
        </div>
        <div className="image-field-actions">
          {templateIcon !== null && icon?.assetId !== templateIcon.icon.assetId && (
            <button type="button" onClick={() => onSet(templateIcon.icon, templateIcon.asset)}>
              使用模板图标
            </button>
          )}
          <button type="button" onClick={pickCustom}>
            {icon === undefined ? '选择图标…' : '更换图标…'}
          </button>
          {icon !== undefined && (
            <button type="button" className="danger" onClick={() => onSet(undefined)}>
              移除图标
            </button>
          )}
        </div>
      </div>
    </fieldset>
  )
}

/** 设为变式题或取消（取消时去掉字段，不留 undefined；设为变式题时互斥去掉“从 1 重新编号”） */
function withNumberStyle(q: Question, variant: boolean): Question {
  const { numberStyle: _dropStyle, restartNumbering: _dropRestart, ...rest } = q
  if (variant) return { ...rest, numberStyle: 'variant' }
  return q.restartNumbering === true ? { ...rest, restartNumbering: true } : rest
}

/** 设为“从 1 重新编号”或取消（取消时去掉字段，不留 undefined；启用时与变式题互斥） */
function withRestartNumbering(q: Question, restart: boolean): Question {
  const { numberStyle: _dropStyle, restartNumbering: _dropRestart, ...rest } = q
  if (restart) return { ...rest, restartNumbering: true }
  return q.numberStyle === 'variant' ? { ...rest, numberStyle: 'variant' } : rest
}
