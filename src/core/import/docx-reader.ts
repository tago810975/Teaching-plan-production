/**
 * 读取 .docx，把正文转换为“段落列表”：每段带有样式名、行内内容（文字、公式、图片）
 * 以及锚定在该段的浮动图片。题目识别在 recognize.ts 中进行。
 */
import JSZip from 'jszip'
import { child, NS, parseXml, type Element } from '../xml/dom'
import { type ReadResult, warningList } from './docx/context'
import { loadPackage } from './docx/package'
import { readContainer } from './docx/paragraphs'

export type { DocxImage, ListFormat, ReadComment, ReadParagraph, ReadResult } from './docx/context'

const { w: W } = NS

export class DocxReadError extends Error {
  override name = 'DocxReadError'
}

export async function readDocx(bytes: Uint8Array): Promise<ReadResult> {
  const { zip, docXml } = await openDocx(bytes)
  return readDocxParts(zip, docXml)
}

export async function openDocx(bytes: Uint8Array): Promise<{ zip: JSZip; docXml: string }> {
  let zip: JSZip
  try {
    zip = await JSZip.loadAsync(bytes)
  } catch {
    throw new DocxReadError('文件已损坏，或不是 Word 文档（.docx）。旧版 .doc 文件请先在 Word 中另存为 .docx。')
  }
  const docXml = await zip.file('word/document.xml')?.async('string')
  if (docXml === undefined) throw new DocxReadError('这不是有效的 Word 文档（缺少 word/document.xml）。')
  return { zip, docXml }
}

export async function readDocxParts(zip: JSZip, docXml: string): Promise<ReadResult> {
  const ctx = await loadPackage(zip)
  const body = child(parseXml(docXml).documentElement as Element, W, 'body')
  if (body === undefined) throw new DocxReadError('Word 文档没有正文内容。')
  const paragraphs = await readContainer(ctx, body)
  return { paragraphs, assets: ctx.assets, warnings: warningList(ctx) }
}
