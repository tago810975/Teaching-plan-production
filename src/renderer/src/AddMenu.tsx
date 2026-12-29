/**
 * “添加”菜单：在当前选中内容之后插入新的题目、标题或段落。
 */
import { panelExitRef } from './theme/motion'
import { useEffect, useRef, useState } from 'react'
import { createComposite, createKnowledge, createQuestion, createToc, newId } from '@core/model/factory'
import { createCourseSignificance, createGuidedExample, createLessonSkeleton, createTrialStudentGuide } from '@core/model/lesson-modules'
import { circledItems, createNoteBox, createThinkWriteTable, createTypeSummarySkeleton } from '@core/model/type-summary'
import type { Asset, Block, HeaderImage } from '@core/model/types'
import type { FormatPreset } from '@core/presets'

type Kind = 'choice' | 'multi' | 'fill' | 'solve' | 'composite' | 'knowledge' | 'topic' | 'section' | 'paragraph' | 'title' | 'toc'

const ITEMS: ReadonlyArray<readonly [Kind, string] | 'divider'> = [
  ['choice', '单选题'],
  ['multi', '多选题'],
  ['fill', '填空题'],
  ['solve', '解答题'],
  ['composite', '综合题（标题、背景与若干小题）'],
  'divider',
  ['knowledge', '知识点（标题、内容与插图）'],
  ['topic', '题型分组（如“放缩圆”）'],
  ['section', '栏目标题（如“课堂练习”）'],
  ['paragraph', '正文段落'],
  ['title', '大标题（如“作业单”）'],
  ['toc', '目录（自动匹配大标题与页码）']
]

/** 知识点手册只有大标题、知识点与正文 */
const HANDBOOK_ITEMS: ReadonlyArray<readonly [Kind, string] | 'divider'> = [
  ['knowledge', '知识点（标题、内容与插图）'],
  ['paragraph', '正文段落'],
  ['title', '大标题（如“光的折射 全反射”）'],
  ['toc', '目录（自动匹配大标题与页码）']
]

/** 预制模块：作业单（分页、大标题、姓名栏，题号重新编排） */
export function createWorksheet(preset: FormatPreset, projectTitle: string): Block {
  const name = projectTitle.trim().replace(/专题$/, '')
  return { id: newId(), type: 'worksheet', title: preset.worksheet.titlePrefix + (name || ''), fields: [...preset.worksheet.fields] }
}

export function createBlock(kind: Kind): Block {
  const id = newId()
  const options = ['A', 'B', 'C', 'D'].map((label) => ({ label, content: { inlines: [] } }))
  switch (kind) {
    case 'choice':
      return { id, type: 'question', question: createQuestion({ kind: 'single-choice', options }) }
    case 'multi':
      return {
        id,
        type: 'question',
        question: createQuestion({
          kind: 'multi-choice',
          options,
          stem: [{ inlines: [{ type: 'text', text: '（多选）' }] }]
        })
      }
    case 'fill':
      return { id, type: 'question', question: createQuestion({ kind: 'fill-blank' }) }
    case 'solve':
      return {
        id,
        type: 'question',
        question: createQuestion({ kind: 'solve', layout: { studentSpaceLines: 8 } })
      }
    case 'knowledge':
      return { ...createKnowledge({ title: '新的知识点' }), id }
    case 'composite':
      return {
        ...createComposite({
          title: '材料',
          items: [{ id: newId(), type: 'question', question: createQuestion({ kind: 'solve' }) }]
        }),
        id
      }
    case 'topic':
      return { id, type: 'topic', text: '新的题型分组' }
    case 'section':
      return { id, type: 'section', text: '新的栏目' }
    case 'paragraph':
      return { id, type: 'paragraph', content: [] }
    case 'title':
      return { id, type: 'title', text: '新的大标题', restartNumbering: true }
    case 'toc':
      return { ...createToc(), id }
  }
}

/** 题型整理的预制模块：每项插入一个或几个块 */
const TYPE_SUMMARY_MODULES: ReadonlyArray<readonly [string, (preset: FormatPreset) => Block[]]> = [
  ['整份骨架（例题、审题、解题、易错提醒、题后归纳）', (preset) => createTypeSummarySkeleton(preset.sectionNames)],
  ['审题注释框（灰色底纹，①②③ 条目）', () => [createNoteBox(circledItems(['……', '……', '……']))]],
  [
    '思维过程 / 书写过程对照表（学生版书写栏为虚线格）',
    () => [createThinkWriteTable([{ think: circledItems(['……', '……', '……']), write: [{ inlines: [] }], lines: 8 }])]
  ],
  ['对照表续表（无表头）', () => [createThinkWriteTable([{ think: circledItems(['……', '……']), write: [{ inlines: [] }], lines: 6 }], false)]]
]

export function AddMenu({
  onAdd,
  preset,
  projectTitle,
  sectionIcon = null
}: {
  onAdd: (blocks: Block | Block[], assets?: Record<string, Asset>) => void
  preset: FormatPreset
  projectTitle: string
  sectionIcon?: { icon: HeaderImage; asset: Asset } | null
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const addWithIcon = (blocks: Block | Block[]): void => {
    const iconAsset = sectionIcon !== null ? { [sectionIcon.asset.id]: sectionIcon.asset } : undefined
    onAdd(blocks, iconAsset)
  }

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent): void => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  return (
    <div className="menu" ref={rootRef}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        添加 ▾
      </button>
      {open && (
        <div ref={panelExitRef} className="menu-popup" role="menu">
          {(preset.kind === 'handbook' ? HANDBOOK_ITEMS : ITEMS).map((item, i) =>
            item === 'divider' ? (
              <div key={i} className="menu-divider" role="separator" />
            ) : (
              <button
                key={item[0]}
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false)
                  onAdd(createBlock(item[0]))
                }}
              >
                {item[1]}
              </button>
            )
          )}
          {preset.kind === 'typeSummary' && (
            <>
              <div className="menu-divider" role="separator" />
              <div className="menu-heading" role="presentation">
                {preset.name} 预制模块
              </div>
              {TYPE_SUMMARY_MODULES.map(([label, make]) => (
                <button
                  key={label}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false)
                    onAdd(make(preset))
                  }}
                >
                  {label}
                </button>
              ))}
              {preset.sectionNames.map((name) => (
                <button
                  key={name}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false)
                    onAdd({ id: newId(), type: 'section', text: name })
                  }}
                >
                  栏目标题：{name}
                </button>
              ))}
            </>
          )}
          {preset.kind === 'lesson' && (
            <>
          <div className="menu-divider" role="separator" />
          <div className="menu-heading" role="presentation">
            {preset.name} 预制模块
          </div>
          {preset.lessonModules?.includes('lessonSkeleton') === true && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false)
                addWithIcon(createLessonSkeleton(preset.sectionNames, projectTitle, sectionIcon?.icon))
              }}
            >
              整份教学案骨架（试听指引、课程意义、知识必备、例题、练习、总结）
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onAdd(createGuidedExample())
            }}
          >
            典型题模型（双栏推理，学生版右栏留白）
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              addWithIcon(createCourseSignificance(sectionIcon?.icon))
            }}
          >
            课程意义（主要内容、要求、重难点、考频难度）
          </button>
          {preset.lessonModules?.includes('trialGuide') === true && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false)
                addWithIcon(createTrialStudentGuide(sectionIcon?.icon))
              }}
            >
              新试听学生操作指南（仅教案显示）
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onAdd(createWorksheet(preset, projectTitle))
            }}
          >
            作业单（分页、大标题、{preset.worksheet.fields.join('/')}栏，题号重新编排）
          </button>
          {preset.sectionNames.map((name) => (
            <button
              key={name}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false)
                addWithIcon({ id: newId(), type: 'section', text: name, ...(sectionIcon !== null ? { icon: sectionIcon.icon } : {}) })
              }}
            >
              栏目标题：{name}
            </button>
          ))}
            </>
          )}
        </div>
      )}
    </div>
  )
}
