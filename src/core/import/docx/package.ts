import { attr, children, descendants, NS, parseXml, type Element } from '../../xml/dom'
import type { ReadContext } from './context'
import { loadNumbering } from './numbering'
import { loadStyles } from './styles'
import { readContainer } from './paragraphs'

const { w: W } = NS

export async function loadPackage(ctx: ReadContext): Promise<void> {
  const relsXml = await ctx.zip.file('word/_rels/document.xml.rels')?.async('string')
  if (relsXml !== undefined) {
    for (const rel of descendants(parseXml(relsXml).documentElement as Element, NS.rel, 'Relationship')) {
      const id = rel.getAttribute('Id')
      const target = rel.getAttribute('Target')
      if (id !== null && target !== null) ctx.rels.set(id, target)
    }
  }
  await loadStyles(ctx)
  await loadNumbering(ctx)
  await loadComments(ctx)
}

async function loadComments(ctx: ReadContext): Promise<void> {
  const commentRelsXml = await ctx.zip.file('word/_rels/comments.xml.rels')?.async('string')
  if (commentRelsXml !== undefined) {
    for (const rel of descendants(parseXml(commentRelsXml).documentElement as Element, NS.rel, 'Relationship')) {
      const id = rel.getAttribute('Id')
      const target = rel.getAttribute('Target')
      if (id !== null && target !== null) ctx.commentRels.set(id, target)
    }
  }
  const commentsXml = await ctx.zip.file('word/comments.xml')?.async('string')
  if (commentsXml !== undefined) {
    const commentsDoc = parseXml(commentsXml).documentElement as Element
    const savedRels = ctx.rels
    const savedParagraphs = ctx.paragraphs
    const savedFields = ctx.fields
    try {
      ctx.rels = ctx.commentRels
      for (const comment of children(commentsDoc, W, 'comment')) {
        const id = attr(comment, W, 'id')
        if (id === undefined) continue
        ctx.paragraphs = []
        ctx.fields = []
        await readContainer(ctx, comment)
        ctx.commentsById.set(id, ctx.paragraphs)
      }
    } finally {
      ctx.rels = savedRels
      ctx.paragraphs = savedParagraphs
      ctx.fields = savedFields
    }
  }
}
