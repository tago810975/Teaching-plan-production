import type JSZip from 'jszip'
import { attr, children, NS, parseXml, type Element } from '../../xml/dom'
import { createReadContext, forPart, type ReadContext } from './context'
import { loadNumbering } from './numbering'
import { loadStyles } from './styles'
import { readContainer } from './paragraphs'
import { readRelationships } from './relationships'

const { w: W } = NS

export async function loadPackage(zip: JSZip): Promise<ReadContext> {
  const ctx = createReadContext(zip, await readRelationships(zip, 'document'))
  await loadStyles(ctx)
  await loadNumbering(ctx)
  await loadComments(ctx)
  return ctx
}

async function loadComments(ctx: ReadContext): Promise<void> {
  const rels = await readRelationships(ctx.zip, 'comments')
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
