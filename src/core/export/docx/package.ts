import { escapeXml } from '../../xml/dom'
import { type ExportContext, readText } from './context'
import { writeNumbering } from './numbering'

export async function finishPackage(ctx: ExportContext, title: string): Promise<void> {
  // 正文图片关系及独立目录节的空页眉/页脚关系
  const relsPath = 'word/_rels/document.xml.rels'
  let rels = await readText(ctx.zip, relsPath)
  const extraRels = [...ctx.docRels]
  if (ctx.hasTocSectionBreak) {
    extraRels.push(
      `<Relationship Id="rIdTpTocH" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header-toc.xml"/>`,
      `<Relationship Id="rIdTpTocF" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer-toc.xml"/>`
    )
  }
  rels = rels.replace('</Relationships>', `${extraRels.join('')}</Relationships>`)
  ctx.zip.file(relsPath, rels)

  await writeNumbering(ctx)

  // 内容类型
  let types = await readText(ctx.zip, '[Content_Types].xml')
  const contentTypes: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    gif: 'image/gif',
    bmp: 'image/bmp',
    emf: 'image/x-emf',
    wmf: 'image/x-wmf'
  }
  for (const ext of ctx.usedExtensions) {
    if (!new RegExp(`Extension="${ext}"`, 'i').test(types) && contentTypes[ext] !== undefined) {
      types = types.replace('<Default ', `<Default Extension="${ext}" ContentType="${contentTypes[ext]}"/><Default `)
    }
  }
  if (ctx.hasTocSectionBreak) {
    if (!types.includes('/word/header-toc.xml')) {
      types = types.replace(
        '</Types>',
        '<Override PartName="/word/header-toc.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/></Types>'
      )
    }
    if (!types.includes('/word/footer-toc.xml')) {
      types = types.replace(
        '</Types>',
        '<Override PartName="/word/footer-toc.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>'
      )
    }
  }
  ctx.zip.file('[Content_Types].xml', types)

  // 打开文档时自动更新域（含目录页码）
  if (ctx.hasToc) {
    const settingsPath = 'word/settings.xml'
    const settings = await ctx.zip.file(settingsPath)?.async('string')
    if (settings !== undefined && !/<w:updateFields\b/.test(settings)) {
      ctx.zip.file(settingsPath, settings.replace('</w:settings>', '<w:updateFields w:val="true"/></w:settings>'))
    }
  }

  // 文档属性：标题
  const corePath = 'docProps/core.xml'
  const core = await ctx.zip.file(corePath)?.async('string')
  if (core !== undefined) {
    const escaped = escapeXml(title)
    const next = /<dc:title>[^<]*<\/dc:title>/.test(core)
      ? core.replace(/<dc:title>[^<]*<\/dc:title>/, `<dc:title>${escaped}</dc:title>`)
      : core.replace('</cp:coreProperties>', `<dc:title>${escaped}</dc:title></cp:coreProperties>`)
    ctx.zip.file(corePath, next)
  }
}
