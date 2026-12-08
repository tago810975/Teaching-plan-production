/**
 * 按小标题（栏目标题 / 作业单 / 独立知识点）提取独立作业册或知识点手册。
 *
 * 读取规则：
 * - 一级标题（title）：记录当前所属讲次/章节（保留原大标题与自定义目录名称）。
 * - 作业单（worksheet）：归属到下一个 title / worksheet 之前的内容。
 * - 栏目标题（section）：归属到下一个 title / worksheet / section 之前的内容；
 *   按小标题关键词或勾选的小标题名称匹配提取。
 * - 直属知识点（direct-knowledge）：紧跟在 title 下方、尚未进入任何 section 的连续知识点块，
 *   便于知识点手册型文档也能按规则提取。
 */
import { cloneBlocksWithNewIds, extractBlockAssets } from './block-clipboard'
import { createToc, newId } from './factory'
import { countQuestions } from './stats'
import type { Asset, Block, ProjectBundle, TitleBlock, TocLeader, WorksheetBlock } from './types'

export type ExtractMode = 'homework' | 'knowledge'

export const DEFAULT_HOMEWORK_KEYWORDS: readonly string[] = [
  '课后练习',
  '课后作业',
  '作业单',
  '家庭作业',
  '课后巩固',
  '随堂作业',
  '课后训练',
  '课后检测',
  '作业'
]

export const DEFAULT_KNOWLEDGE_KEYWORDS: readonly string[] = [
  '知识梳理',
  '知识点',
  '知识清单',
  '核心知识',
  '知识归纳',
  '概念梳理',
  '知识总结',
  '基础梳理',
  '知识要点',
  '考点梳理'
]

export interface ExtractSource {
  title: string
  bundle: ProjectBundle
}

export interface ExtractedSectionUnit {
  unitId: string
  docIndex: number
  docTitle: string
  chapterKey: string
  kind: 'worksheet' | 'section' | 'direct-knowledge'
  /** 小标题显示文字 */
  headingText: string
  /** 归一化后的小标题键（同一类小标题可批量勾选） */
  sectionNameKey: string
  /** 所属大标题（没有显式大标题时退回文档名） */
  parentTitle: string
  /** 原大标题自定义的目录显示文字 */
  parentTocLabel?: string
  /** 本小节包含的内容块（section / worksheet 含自身作为首块） */
  blocks: Block[]
  questionCount: number
  knowledgeCount: number
}

export interface ScannedSectionName {
  key: string
  label: string
  kind: ExtractedSectionUnit['kind']
  count: number
}

export interface ExtractScanResult {
  units: ExtractedSectionUnit[]
  sectionNames: ScannedSectionName[]
}

export function parseSectionKeywords(raw: string): string[] {
  return raw
    .split(/[、,，;；\s]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
}

function normalizeSectionKey(text: string): string {
  return text.trim().replace(/[：:\s]+$/g, '')
}

function summarizeUnit(blocks: readonly Block[]): { questionCount: number; knowledgeCount: number } {
  const questionCount = countQuestions(blocks)
  const knowledgeCount = blocks.filter((b) => b.type === 'knowledge').length
  return { questionCount, knowledgeCount }
}

/** 扫描一份或多份教学案中的全部可提取小节（作业单、栏目标题、直属知识点） */
export function scanExtractableSections(sources: readonly ExtractSource[]): ExtractScanResult {
  const units: ExtractedSectionUnit[] = []
  const nameMap = new Map<string, ScannedSectionName>()

  const recordName = (key: string, label: string, kind: ExtractedSectionUnit['kind']): void => {
    const existing = nameMap.get(key)
    if (existing !== undefined) {
      existing.count += 1
    } else {
      nameMap.set(key, { key, label, kind, count: 1 })
    }
  }

  sources.forEach((src, docIndex) => {
    const docTitle = src.title.trim() || src.bundle.project.meta.title.trim() || `文档 ${docIndex + 1}`
    let chapterIndex = 0
    let currentTitle: TitleBlock | null = null
    let unitSeq = 0

    const blocks = src.bundle.project.blocks.filter((b) => b.type !== 'toc')
    let i = 0

    const chapterKey = (): string => `${docIndex}:${chapterIndex}`
    const parentInfo = (): { parentTitle: string; parentTocLabel?: string } => {
      if (currentTitle !== null) {
        const custom = currentTitle.tocLabel?.trim()
        return {
          parentTitle: currentTitle.text.trim() || docTitle,
          ...(custom !== undefined && custom !== '' ? { parentTocLabel: custom } : {})
        }
      }
      return { parentTitle: docTitle }
    }

    while (i < blocks.length) {
      const b = blocks[i]!
      if (b.type === 'title') {
        chapterIndex += 1
        currentTitle = b
        i += 1
        continue
      }

      if (b.type === 'worksheet') {
        const chunk: Block[] = [b]
        let j = i + 1
        while (j < blocks.length && blocks[j]!.type !== 'title' && blocks[j]!.type !== 'worksheet') {
          chunk.push(blocks[j]!)
          j += 1
        }
        const headingText = b.title.trim() || '作业单'
        const sectionNameKey = '__worksheet__'
        const { parentTitle, parentTocLabel } = parentInfo()
        const { questionCount, knowledgeCount } = summarizeUnit(chunk)
        units.push({
          unitId: `${docIndex}:u${unitSeq++}`,
          docIndex,
          docTitle,
          chapterKey: `${docIndex}:ws:${i}`,
          kind: 'worksheet',
          headingText,
          sectionNameKey,
          parentTitle,
          ...(parentTocLabel !== undefined ? { parentTocLabel } : {}),
          blocks: chunk,
          questionCount,
          knowledgeCount
        })
        recordName(sectionNameKey, '作业单（独立作业模块）', 'worksheet')
        i = j
        continue
      }

      if (b.type === 'section') {
        const chunk: Block[] = [b]
        let j = i + 1
        while (
          j < blocks.length &&
          blocks[j]!.type !== 'title' &&
          blocks[j]!.type !== 'worksheet' &&
          blocks[j]!.type !== 'section'
        ) {
          chunk.push(blocks[j]!)
          j += 1
        }
        const headingText = b.text.trim() || '未命名栏目'
        const key = `sec:${normalizeSectionKey(headingText)}`
        const { parentTitle, parentTocLabel } = parentInfo()
        const { questionCount, knowledgeCount } = summarizeUnit(chunk)
        units.push({
          unitId: `${docIndex}:u${unitSeq++}`,
          docIndex,
          docTitle,
          chapterKey: chapterKey(),
          kind: 'section',
          headingText,
          sectionNameKey: key,
          parentTitle,
          ...(parentTocLabel !== undefined ? { parentTocLabel } : {}),
          blocks: chunk,
          questionCount,
          knowledgeCount
        })
        recordName(key, headingText, 'section')
        i = j
        continue
      }

      if (b.type === 'knowledge') {
        const chunk: Block[] = [b]
        let j = i + 1
        while (j < blocks.length && blocks[j]!.type === 'knowledge') {
          chunk.push(blocks[j]!)
          j += 1
        }
        const sectionNameKey = '__direct_knowledge__'
        const { parentTitle, parentTocLabel } = parentInfo()
        const { questionCount, knowledgeCount } = summarizeUnit(chunk)
        units.push({
          unitId: `${docIndex}:u${unitSeq++}`,
          docIndex,
          docTitle,
          chapterKey: chapterKey(),
          kind: 'direct-knowledge',
          headingText: `独立知识点（${chunk.length} 项）`,
          sectionNameKey,
          parentTitle,
          ...(parentTocLabel !== undefined ? { parentTocLabel } : {}),
          blocks: chunk,
          questionCount,
          knowledgeCount
        })
        recordName(sectionNameKey, '独立知识点（无栏目标题）', 'direct-knowledge')
        i = j
        continue
      }

      i += 1
    }
  })

  return { units, sectionNames: Array.from(nameMap.values()) }
}

/** 根据关键词列表匹配对应的小标题键集合 */
export function matchSectionNamesByKeywords(
  sectionNames: readonly ScannedSectionName[],
  keywords: readonly string[],
  includeWorksheets: boolean,
  includeDirectKnowledge: boolean
): Set<string> {
  const normalized = keywords.map((k) => k.trim().toLowerCase()).filter(Boolean)
  const out = new Set<string>()
  for (const s of sectionNames) {
    if (s.kind === 'worksheet') {
      if (includeWorksheets) out.add(s.key)
      continue
    }
    if (s.kind === 'direct-knowledge') {
      if (includeDirectKnowledge) out.add(s.key)
      continue
    }
    const label = s.label.toLowerCase()
    if (normalized.some((kw) => label.includes(kw))) {
      out.add(s.key)
    }
  }
  return out
}

export function matchUnitIdsByRule(
  units: readonly ExtractedSectionUnit[],
  selectedSectionNames: ReadonlySet<string>
): Set<string> {
  const out = new Set<string>()
  for (const u of units) {
    if (selectedSectionNames.has(u.sectionNameKey)) {
      out.add(u.unitId)
    }
  }
  return out
}

export interface ExtractBookOptions {
  title: string
  mode: ExtractMode
  includeToc: boolean
  tocTitle: string
  tocEntrySizeHalfPt: number
  tocLeader: TocLeader
  tocSeparateSection: boolean
  /** 为每讲/每章保留所属大标题（方便目录收录与区分讲次） */
  keepParentTitle: boolean
  /** 保留原有的小标题（如“课后练习”“知识梳理”） */
  keepSectionHeading: boolean
  /** 从第 2 讲起每讲从新的一页开始 */
  pageBreakPerChapter: boolean
  /** 每讲开头题号从 1 重新编号 */
  restartNumberingPerChapter: boolean
}

function setFirstBlockFlags(block: Block, pageBreak: boolean, restartNumbering: boolean): Block {
  if (!pageBreak && !restartNumbering) return block
  switch (block.type) {
    case 'title':
    case 'section':
    case 'topic':
      return {
        ...block,
        ...(pageBreak ? { pageBreakBefore: true } : {}),
        ...(restartNumbering ? { restartNumbering: true } : {})
      }
    case 'question':
      return {
        ...block,
        question: {
          ...block.question,
          ...(restartNumbering ? { restartNumbering: true } : {}),
          layout: pageBreak ? { ...block.question.layout, pageBreakBefore: true } : block.question.layout
        }
      }
    case 'knowledge':
      return pageBreak ? { ...block, layout: { ...block.layout, pageBreakBefore: true } } : block
    case 'composite':
      return {
        ...block,
        ...(restartNumbering ? { restartNumbering: true } : {}),
        layout: pageBreak ? { ...block.layout, pageBreakBefore: true } : block.layout
      }
    case 'worksheet':
    case 'paragraph':
    case 'toc':
      return block
  }
}

/** 将选中的小节组装成一份全新的独立教学案工程（支持独立作业册 / 知识点汇总） */
export function buildExtractedBundle(
  sources: readonly ExtractSource[],
  selectedUnitIds: ReadonlySet<string>,
  options: ExtractBookOptions,
  now: Date = new Date()
): ProjectBundle {
  if (sources.length === 0) throw new Error('没有可用的文档来源。')
  const { units } = scanExtractableSections(sources)
  const chosen = units.filter((u) => selectedUnitIds.has(u.unitId))
  if (chosen.length === 0) throw new Error('请至少勾选一个小节进行提取。')

  const baseProject = sources[0]!.bundle.project
  const allAssets: Record<string, Asset> = {}
  for (const s of sources) {
    for (const [id, asset] of Object.entries(s.bundle.assets)) {
      if (allAssets[id] === undefined) allAssets[id] = asset
    }
  }

  // 按原顺序按 chapterKey 分组
  const groups: Array<{ chapterKey: string; parentTitle: string; parentTocLabel?: string; items: ExtractedSectionUnit[] }> = []
  const groupByKey = new Map<string, (typeof groups)[number]>()
  for (const u of chosen) {
    let g = groupByKey.get(u.chapterKey)
    if (g === undefined) {
      g = {
        chapterKey: u.chapterKey,
        parentTitle: u.parentTitle,
        ...(u.parentTocLabel !== undefined ? { parentTocLabel: u.parentTocLabel } : {}),
        items: []
      }
      groupByKey.set(u.chapterKey, g)
      groups.push(g)
    }
    g.items.push(u)
  }

  const blocks: Block[] = []
  if (options.includeToc) {
    blocks.push(
      createToc({
        title: options.tocTitle.trim() || '目录',
        entrySizeHalfPt: options.tocEntrySizeHalfPt,
        leader: options.tocLeader,
        separateSection: options.tocSeparateSection
      })
    )
  }

  groups.forEach((group, groupIdx) => {
    const needBreak = options.pageBreakPerChapter && groupIdx > 0
    const needRestart = options.restartNumberingPerChapter
    const onlyWorksheets = group.items.every((u) => u.kind === 'worksheet')

    const chapterBlocks: Block[] = []
    for (const u of group.items) {
      let cloned = cloneBlocksWithNewIds(u.blocks)
      if (u.kind === 'worksheet' && cloned[0]?.type === 'worksheet') {
        const ws = cloned[0] as WorksheetBlock
        cloned[0] = {
          ...ws,
          includeInToc: true,
          ...(ws.tocLabel === undefined && u.parentTocLabel !== undefined ? { tocLabel: u.parentTocLabel } : {})
        }
      } else if (u.kind === 'section' && !options.keepSectionHeading && cloned[0]?.type === 'section') {
        cloned = cloned.slice(1)
      }
      chapterBlocks.push(...cloned)
    }

    if (chapterBlocks.length === 0) return

    if (options.keepParentTitle && !onlyWorksheets) {
      const titleBlock: TitleBlock = {
        id: newId(),
        type: 'title',
        text: group.parentTitle,
        includeInToc: true,
        ...(group.parentTocLabel !== undefined ? { tocLabel: group.parentTocLabel } : {}),
        ...(needBreak ? { pageBreakBefore: true } : {}),
        ...(needRestart ? { restartNumbering: true } : {})
      }
      blocks.push(titleBlock, ...chapterBlocks)
    } else {
      chapterBlocks[0] = setFirstBlockFlags(chapterBlocks[0]!, needBreak, needRestart)
      blocks.push(...chapterBlocks)
    }
  })

  const referencedAssets = extractBlockAssets(blocks, allAssets)
  // 保留页眉图片资源
  const headerRefs = new Set<string>()
  if (baseProject.header.logo !== undefined) headerRefs.add(baseProject.header.logo.assetId)
  if (baseProject.header.phoneIcon !== undefined) headerRefs.add(baseProject.header.phoneIcon.assetId)
  if (baseProject.header.watermark !== undefined) headerRefs.add(baseProject.header.watermark.assetId)
  for (const id of headerRefs) {
    if (allAssets[id] !== undefined) referencedAssets[id] = allAssets[id]!
  }

  const stamp = now.toISOString()
  const fallbackSuffix = options.mode === 'homework' ? '作业册' : '知识梳理'
  const title = options.title.trim() || `${sources[0]!.title} ${fallbackSuffix}`
  return {
    project: {
      meta: { title, createdAt: stamp, updatedAt: stamp },
      header: structuredClone(baseProject.header),
      layout: structuredClone(baseProject.layout),
      templateId: baseProject.templateId,
      presetId: baseProject.presetId,
      blocks
    },
    assets: referencedAssets
  }
}
