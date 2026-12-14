import { STYLE_SPECS, type StyleKey } from '../../document/styles'
import { attr, child, descendants, NS, parseXml, type Element } from '../../xml/dom'
import { type ExportContext, readText } from './context'

const { w: W } = NS

/** 找到题目与小问所用的编号定义，用于在大标题处重新开始题号 */
export async function findQuestionNumbering(ctx: ExportContext, styles: Element): Promise<ExportContext['numbering']> {
  const qStyleId = ctx.styleIds.get(STYLE_SPECS.question.wordStyleName)!
  const subStyleId = ctx.styleIds.get(STYLE_SPECS.subQuestion.wordStyleName)!
  const qStyle = descendants(styles, W, 'style').find((s) => attr(s, W, 'styleId') === qStyleId)
  const numId = attr(qStyle && descendants(qStyle, W, 'numId')[0], W, 'val')
  const numberingXml = await ctx.zip.file('word/numbering.xml')?.async('string')
  if (numId === undefined || numberingXml === undefined) return null
  const numbering = parseXml(numberingXml).documentElement as Element
  const num = descendants(numbering, W, 'num').find((n) => attr(n, W, 'numId') === numId)
  const abstractId = attr(num && child(num, W, 'abstractNumId'), W, 'val')
  const abstract = descendants(numbering, W, 'abstractNum').find((a) => attr(a, W, 'abstractNumId') === abstractId)
  if (abstractId === undefined || abstract === undefined) return null
  const levelOf = (styleId: string): string | undefined =>
    descendants(abstract, W, 'lvl').find((l) => attr(child(l, W, 'pStyle'), W, 'val') === styleId)?.getAttributeNS(W, 'ilvl') ?? undefined
  const questionLevel = levelOf(qStyleId)
  const subLevel = levelOf(subStyleId)
  if (questionLevel === undefined || subLevel === undefined) return null
  return { questionStyleId: qStyleId, numId, abstractId, questionLevel, subLevel }
}

export function newRestartNum(ctx: ExportContext): string {
  const id = String(9000 + ctx.restartNumIds.length)
  ctx.restartNumIds.push(id)
  return id
}

/** 重新开始编号后，题目与小问段落要显式指向新的编号实例 */
export function numPrFor(ctx: ExportContext, style: StyleKey): string {
  if (ctx.currentNumId === null || ctx.numbering === null) return ''
  if (style === 'question') return `<w:numPr><w:ilvl w:val="${ctx.numbering.questionLevel}"/><w:numId w:val="${ctx.currentNumId}"/></w:numPr>`
  if (style === 'subQuestion') return `<w:numPr><w:ilvl w:val="${ctx.numbering.subLevel}"/><w:numId w:val="${ctx.currentNumId}"/></w:numPr>`
  return ''
}

export async function writeNumbering(ctx: ExportContext): Promise<void> {
  // 重新开始编号的实例
  if (ctx.restartNumIds.length > 0 && ctx.numbering !== null) {
    const { abstractId, questionLevel } = ctx.numbering
    let numbering = await readText(ctx.zip, 'word/numbering.xml')
    const nums = ctx.restartNumIds
      .map(
        (id) =>
          `<w:num w:numId="${id}"><w:abstractNumId w:val="${abstractId}"/><w:lvlOverride w:ilvl="${questionLevel}"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`
      )
      .join('')
    // w:num 必须位于全部 w:abstractNum 之后：追加到末尾即可
    numbering = numbering.replace('</w:numbering>', `${nums}</w:numbering>`)
    ctx.zip.file('word/numbering.xml', numbering)
  }
}
