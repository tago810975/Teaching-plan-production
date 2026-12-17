import type JSZip from 'jszip'
import { attr, children, descendants, NS, parseXml, type Element } from '../../xml/dom'
import { createReadContext, forPart, type ReadContext } from './context'
import { resolveTarget } from './media'
import { loadNumbering } from './numbering'
import { loadStyles } from './styles'
import { readContainer } from './paragraphs'
import { readRelationships } from './relationships'

const { w: W } = NS

export async function loadPackage(zip: JSZip): Promise<ReadContext> {
  const { rels, themeTarget } = await readRelationships(zip, 'document')
  const ctx = createReadContext(zip, rels, await readThemeLines(zip, themeTarget))
  await loadStyles(ctx)
  await loadNumbering(ctx)
  await loadComments(ctx)
  return ctx
}

async function readThemeLines(zip: JSZip, target: string | undefined): Promise<Element[]> {
  if (!target) return []
  const xml = await zip.file(resolveTarget(target))?.async('string')
  if (!xml) return []
  try {
    const list = descendants(parseXml(xml).documentElement as Element, NS.a, 'lnStyleLst')[0]
    return list ? children(list, NS.a, 'ln') : []
  } catch {
    // 可选主题损坏时仍能按形状本身的样式导入正文。
    return []
  }
}

async function loadComments(ctx: ReadContext): Promise<void> {
  const { rels } = await readRelationships(ctx.zip, 'comments')
  const xml = await ctx.zip.file('word/comments.xml')?.async('string')
  if (xml === undefined) return
  const root = parseXml(xml).documentElement as Element
  for (const comment of children(root, W, 'comment')) {
    const id = attr(comment, W, 'id')
    if (id === undefined) continue
    // 批注中的域和图片关系独立，图片资源仍按文档去重。
    const paragraphs = await readContainer(forPart(ctx, rels), comment)
    ctx.commentsById.set(id, paragraphs)
  }
}
