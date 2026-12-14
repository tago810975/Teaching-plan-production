import type JSZip from 'jszip'
import { A4_PAGE, contentWidthTwip } from '../../document/units'
import type { Asset } from '../../model/types'

export class DocxExportError extends Error {
  override name = 'DocxExportError'
}

/** 每份文档独立维护模板信息、图片关系、书签和编号。 */
export class ExportContext {
  /** 公式中的字母用正体 */
  mathUpright = false
  hasToc = false
  hasTocSectionBreak = false
  readonly styleIds = new Map<string, string>()
  readonly docRels: string[] = []
  relCounter = 0
  readonly mediaByAsset = new Map<string, string>()
  readonly latexFormulas = new Map<string, string>()
  readonly usedExtensions = new Set<string>()
  drawingId = 1000
  bookmarkCounter = 1000
  contentWidthTwip = contentWidthTwip(A4_PAGE)
  sectGeometryXml = '<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720" w:header="851" w:footer="992" w:gutter="0"/><w:cols w:space="425" w:num="1"/><w:docGrid w:type="lines" w:linePitch="312" w:charSpace="0"/>'
  /** 题号重新开始：每段新增一个编号实例 */
  numbering: { questionStyleId: string; numId: string; abstractId: string; questionLevel: string; subLevel: string } | null = null
  readonly restartNumIds: string[] = []
  currentNumId: string | null = null

  constructor(
    readonly zip: JSZip,
    readonly assets: Record<string, Asset>,
    readonly tocPageNumbers?: Readonly<Record<string, number>>
  ) {}
}

export async function readText(zip: JSZip, path: string): Promise<string> {
  const text = await zip.file(path)?.async('string')
  if (text === undefined) throw new DocxExportError(`模板中缺少 ${path}。`)
  return text
}
