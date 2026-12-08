/**
 * 多份教学案合订成册（用于首页多选“合订成册”）。
 *
 * 按给定顺序合并工程块与图片资源，为所有块/题目/小问生成新 ID，
 * 可选在每份文档前补齐大标题、分页、题号从 1 重新编号，并在开头插入目录块。
 */
import { cloneBlocksWithNewIds } from './block-clipboard'
import { createToc, newId } from './factory'
import type { Asset, Block, ProjectBundle, TocLeader } from './types'

export interface CompileBookOptions {
  /** 合订册工程名称 */
  title: string
  /** 是否在开头自动生成目录 */
  includeToc: boolean
  /** 目录标题 */
  tocTitle: string
  /** 目录条目字号（半磅） */
  tocEntrySizeHalfPt: number
  /** 目录引导符图样 */
  tocLeader: TocLeader
  /** 目录独立成节（目录页不显示页眉页脚，正文从第 1 页编页） */
  tocSeparateSection: boolean
  /** 从第 2 份文档起，每份文档从新的一页开始 */
  pageBreakPerDoc: boolean
  /** 每份文档开头题号从 1 重新编号 */
  restartNumberingPerDoc: boolean
  /** 若文档开头不是大标题或作业单，用文档名补一个大标题 */
  ensureHeadingPerDoc: boolean
}

export interface CompileBookSource {
  title: string
  bundle: ProjectBundle
}

function withFirstBlockFlags(block: Block, pageBreak: boolean, restartNumbering: boolean): Block {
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
      // 作业单本身按格式预设分页且重置题号
      return block
    case 'paragraph':
    case 'toc':
      return block
  }
}

export function compileBookBundles(
  sources: readonly CompileBookSource[],
  options: CompileBookOptions,
  now: Date = new Date()
): ProjectBundle {
  if (sources.length === 0) {
    throw new Error('请至少选择一份教学案。')
  }
  const baseProject = sources[0]!.bundle.project
  const mergedAssets: Record<string, Asset> = {}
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

  sources.forEach((src, docIndex) => {
    for (const [id, asset] of Object.entries(src.bundle.assets)) {
      if (mergedAssets[id] === undefined) mergedAssets[id] = asset
    }
    const rawBlocks = src.bundle.project.blocks.filter((b) => b.type !== 'toc')
    const cloned = cloneBlocksWithNewIds(rawBlocks)
    const docBlocks: Block[] = [...cloned]

    if (options.ensureHeadingPerDoc) {
      const first = docBlocks[0]
      if (first === undefined || (first.type !== 'title' && first.type !== 'worksheet')) {
        docBlocks.unshift({
          id: newId(),
          type: 'title',
          text: src.title.trim() || `第 ${docIndex + 1} 部分`,
          includeInToc: true
        })
      }
    }

    if (docBlocks.length > 0) {
      const needBreak = options.pageBreakPerDoc && docIndex > 0
      const needRestart = options.restartNumberingPerDoc
      docBlocks[0] = withFirstBlockFlags(docBlocks[0]!, needBreak, needRestart)
      blocks.push(...docBlocks)
    }
  })

  const stamp = now.toISOString()
  const title = options.title.trim() || `${sources[0]!.title} 合订册`
  return {
    project: {
      meta: { title, createdAt: stamp, updatedAt: stamp },
      header: structuredClone(baseProject.header),
      layout: structuredClone(baseProject.layout),
      templateId: baseProject.templateId,
      presetId: baseProject.presetId,
      blocks
    },
    assets: mergedAssets
  }
}
