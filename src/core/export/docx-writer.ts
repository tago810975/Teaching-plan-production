/**
 * Word 导出：DocIR + 模板 → .docx。
 *
 * 与预览一样只读取 DocIR，排版规则全部来自 build.ts。模板提供样式、自动编号、
 * 页眉页脚；这里负责：
 * - 生成正文段落（样式、防跨页、制表位、底纹、作答留白）；
 * - 写入文字、公式（OMML 原样写回，或由 LaTeX 转换）、图片（嵌入与右侧环绕）；
 * - 页眉：替换文字占位符与图片，未设置的元素删除；
 * - 大标题处重新开始题号（如“作业单”）。
 */
import JSZip from 'jszip'
import type { DocIR } from '../document/ir'
import { applyHeadingStyles } from './heading-styles'
import { applyLatinFontStyles } from './latin-font'
import type { Asset } from '../model/types'
import { DocxExportError, ExportContext, readText } from './docx/context'
import { loadTemplate } from './docx/template'
import { renderParagraph } from './docx/paragraphs'
import { writeTocSectionParts, patchBodyFinalSectPrStart1 } from './docx/toc'
import { writeHeaders } from './docx/headers'
import { finishPackage } from './docx/package'

export { DocxExportError } from './docx/context'

export interface ExportInput {
  ir: DocIR
  assets: Record<string, Asset>
  title: string
  /** 模板 .docx 的内容 */
  template: Uint8Array
  /** 公式中的字母用正体（不倾斜）；默认 false（保持 Word 的数学斜体），软件中由“设置”决定 */
  mathUpright?: boolean
  /** 目录条目对应的真实页码（targetBlockId → 正文页码），用于写入 Word PAGEREF 域的初始显示值 */
  tocPageNumbers?: Readonly<Record<string, number>>
}

export async function writeDocx({ ir, assets, title, template, mathUpright = false, tocPageNumbers }: ExportInput): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(template)
  // 标题格式来自格式预设：写进模板的同名样式
  let stylesXml = await readText(zip, 'word/styles.xml')
  if (ir.styles !== undefined) stylesXml = applyHeadingStyles(stylesXml, ir.styles)
  // 英文、数字统一用 Times New Roman（模板样式中多为宋体、Calibri；中文字体不变）
  zip.file('word/styles.xml', applyLatinFontStyles(stylesXml))
  const ctx = new ExportContext(zip, assets, tocPageNumbers)
  ctx.mathUpright = mathUpright
  await loadTemplate(ctx)

  // ---- 正文 ----
  let body = ir.paragraphs.map((p) => renderParagraph(ctx, p)).join('')
  // 正文不能以表格结尾（Word 要求最后是段落）
  if (body.endsWith('</w:tbl>')) body += '<w:p/>'
  const docPath = 'word/document.xml'
  let doc = await readText(zip, docPath)
  if (!doc.includes('{{body}}')) throw new DocxExportError('模板中缺少正文占位符 {{body}}。')
  doc = doc.replace('{{body}}', body)
  if (ctx.hasTocSectionBreak) {
    doc = patchBodyFinalSectPrStart1(doc)
    await writeTocSectionParts(ctx)
  }
  zip.file(docPath, doc)

  // ---- 页眉 ----
  await writeHeaders(ctx, ir)

  // ---- 关系、编号、类型、属性 ----
  await finishPackage(ctx, title)

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } })
}
