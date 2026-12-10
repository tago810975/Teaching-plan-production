import { readFileSync } from 'node:fs'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { buildDocument } from '@core/document/build'
import { paginate } from '@core/document/paginate'
import { computeTocPageInfo } from '@core/document/toc-pages'
import { writeDocx } from '@core/export/docx-writer'
import { compileBookBundles } from '@core/model/compile-book'
import { createEmptyBundle, createQuestion, createToc, newId, para } from '@core/model/factory'
import { createAsset, decodeBundle, encodeBundle } from '@core/project-file/codec'
import { CURRENT_FORMAT_VERSION } from '@core/project-file/format'

const template = new Uint8Array(readFileSync('resources/templates/physics-default/template.docx'))

describe('目录（TOC）排版、动态页码与 Word 导出', () => {
  it('按勾选的大标题生成目录条目、书签与独立分节标记', () => {
    const bundle = createEmptyBundle()
    const toc = createToc({ title: '目录', entrySizeHalfPt: 28, leader: 'dot', separateSection: true })
    const t1 = { id: 't1', type: 'title' as const, text: '第1讲：物质基础' }
    const t2 = { id: 't2', type: 'title' as const, text: '隐藏标题', includeInToc: false }
    const t3 = { id: 't3', type: 'title' as const, text: '第2讲：中心法则', pageBreakBefore: true }
    const w1 = { id: 'w1', type: 'worksheet' as const, title: '课后作业单', fields: ['姓名'], includeInToc: true }
    const w2 = { id: 'w2', type: 'worksheet' as const, title: '不收录作业单', fields: ['姓名'] }
    bundle.project.blocks = [toc, t1, t2, t3, w1, w2]

    const ir = buildDocument(bundle.project, 'teacher')
    const entries = ir.paragraphs.filter((p) => p.tocEntry !== undefined)
    expect(entries.map((e) => e.runs.map((r) => (r.kind === 'text' ? r.text : '')).join(''))).toEqual([
      '第1讲：物质基础',
      '第2讲：中心法则',
      '课后作业单'
    ])
    expect(entries.map((e) => e.tocEntry!.targetBlockId)).toEqual(['t1', 't3', 'w1'])
    expect(entries.map((e) => e.tocEntry!.bookmarkName)).toEqual(['_Toc1', '_Toc2', '_Toc3'])

    const tocTitle = ir.paragraphs.find((p) => p.key === `${toc.id}:title`)!
    expect(tocTitle.fontSizeHalfPt).toBe(44)
    expect(tocTitle.bold).toBe(true)

    expect(entries[entries.length - 1]!.tocSectionEnd).toBe(true)

    const pT1 = ir.paragraphs.find((p) => p.sourceBlockId === 't1')!
    expect(pT1.tocBookmark).toBe('_Toc1')
    expect(pT1.restartPageNumber).toBe(true)
    expect(pT1.pageBreakBefore).toBe(true)

    const pT2 = ir.paragraphs.find((p) => p.sourceBlockId === 't2')!
    expect(pT2.tocBookmark).toBeUndefined()

    const pW1 = ir.paragraphs.find((p) => p.sourceBlockId === 'w1')!
    expect(pW1.tocBookmark).toBe('_Toc3')
  })

  it('separateSection 为 false 时目录与正文连续编页、不隐藏页眉页脚', () => {
    const bundle = createEmptyBundle()
    const toc = createToc({ separateSection: false })
    const t1 = { id: 't1', type: 'title' as const, text: '第一章' }
    bundle.project.blocks = [toc, t1]

    const ir = buildDocument(bundle.project, 'teacher')
    expect(ir.paragraphs.some((p) => p.tocSectionEnd === true)).toBe(false)
    expect(ir.paragraphs.some((p) => p.restartPageNumber === true)).toBe(false)
    const pT1 = ir.paragraphs.find((p) => p.sourceBlockId === 't1')!
    expect(pT1.pageBreakBefore).toBe(true)
  })

  it('computeTocPageInfo 随分页变化动态更新页码并独立编排正文第 1 页', () => {
    const bundle = createEmptyBundle()
    const toc = createToc({ separateSection: true })
    const t1 = { id: 't1', type: 'title' as const, text: '第一讲' }
    const q1 = { id: 'q1', type: 'question' as const, question: createQuestion({ stem: [para('题目1')] }) }
    const t2 = { id: 't2', type: 'title' as const, text: '第二讲', pageBreakBefore: true }
    bundle.project.blocks = [toc, t1, q1, t2]

    const ir = buildDocument(bundle.project, 'teacher')
    const measured = ir.paragraphs.map((p) => ({
      height: 100,
      keepNext: p.keepNext,
      keepLines: p.keepLines,
      pageBreakBefore: p.pageBreakBefore
    }))
    // 每页高度 500：第0页为目录，第1页为“第一讲”+“题目1”（正文第1页），第2页为“第二讲”（正文第2页）
    const pages1 = paginate(measured, 500)
    const info1 = computeTocPageInfo(ir, pages1)
    expect(info1.pageMeta[0]).toEqual({ hideHeaderFooter: true, displayPageNumber: 1, displayTotalPages: 1 })
    expect(info1.pageMeta[1]).toEqual({ hideHeaderFooter: false, displayPageNumber: 1, displayTotalPages: 2 })
    expect(info1.pageMeta[2]).toEqual({ hideHeaderFooter: false, displayPageNumber: 2, displayTotalPages: 2 })
    expect(info1.blockPageNumbers.get('t1')).toBe(1)
    expect(info1.blockPageNumbers.get('t2')).toBe(2)

    // 把题目1调高，把“第二讲”挤到更后面一页，目录页码随之自动变为第 3 页
    measured[ir.paragraphs.findIndex((p) => p.sourceBlockId === 'q1')]!.height = 450
    const pages2 = paginate(measured, 500)
    const info2 = computeTocPageInfo(ir, pages2)
    expect(info2.blockPageNumbers.get('t1')).toBe(1)
    expect(info2.blockPageNumbers.get('t2')).toBe(3)
  })

  it('Word 导出写入书签、HYPERLINK/PAGEREF 域、自定义字号与引导符、分节页码与 updateFields', async () => {
    const bundle = createEmptyBundle()
    bundle.project.blocks = [
      createToc({ title: '目录', entrySizeHalfPt: 24, leader: 'hyphen', separateSection: true }),
      { id: 't1', type: 'title', text: '专题一' },
      { id: 't2', type: 'title', text: '专题二', pageBreakBefore: true }
    ]
    const ir = buildDocument(bundle.project, 'teacher')
    const bytes = await writeDocx({
      ir,
      assets: bundle.assets,
      title: '测试合订',
      template,
      tocPageNumbers: { t1: 1, t2: 5 }
    })
    const zip = await JSZip.loadAsync(bytes)
    const doc = await zip.file('word/document.xml')!.async('string')
    const settings = await zip.file('word/settings.xml')!.async('string')
    const rels = await zip.file('word/_rels/document.xml.rels')!.async('string')
    const footer1 = await zip.file('word/footer1.xml')!.async('string')

    expect(doc).toContain('w:leader="hyphen"')
    expect(doc).toContain('<w:sz w:val="24"/><w:szCs w:val="24"/>')
    expect(doc).toContain('HYPERLINK \\l "_Toc1"')
    expect(doc).toContain('PAGEREF _Toc1 \\h')
    expect(doc).toContain('<w:t>1</w:t>')
    expect(doc).toContain('PAGEREF _Toc2 \\h')
    expect(doc).toContain('<w:t>5</w:t>')
    expect(doc).toContain('<w:bookmarkStart')
    expect(doc).toContain('w:name="_Toc1"')
    expect(doc).toContain('w:name="_Toc2"')
    expect(doc).toContain('<w:pgNumType w:start="1"/>')
    // 独立目录节之后的正文首段由分节符自然换页，不应再写重复的段前分页
    expect(doc.indexOf('专题一')).toBeGreaterThan(0)
    const betweenSectAndT1 = doc.slice(doc.indexOf('rIdTpTocF'), doc.indexOf('专题一'))
    expect(betweenSectAndT1).not.toContain('<w:pageBreakBefore/>')

    expect(settings).toContain('<w:updateFields w:val="true"/>')
    expect(rels).toContain('header-toc.xml')
    expect(rels).toContain('footer-toc.xml')
    expect(zip.file('word/header-toc.xml')).not.toBeNull()
    expect(zip.file('word/footer-toc.xml')).not.toBeNull()
    expect(footer1).toContain('SECTIONPAGES')
    expect(footer1).not.toContain('NUMPAGES')
  })

  it('工程文件编解码保留 TocBlock 与 includeInToc（格式版本 >= 26）', async () => {
    expect(CURRENT_FORMAT_VERSION).toBeGreaterThanOrEqual(26)
    const bundle = createEmptyBundle()
    bundle.project.blocks = [
      createToc({ entrySizeHalfPt: 22, leader: 'underscore', separateSection: false }),
      { id: newId(), type: 'title', text: '大标题A', includeInToc: true },
      { id: newId(), type: 'title', text: '大标题B', includeInToc: false },
      { id: newId(), type: 'worksheet', title: '作业单', fields: ['姓名'], includeInToc: true }
    ]
    const bytes = await encodeBundle(bundle, { appVersion: '0.4.0' })
    const decoded = await decodeBundle(bytes)
    expect(decoded.project.blocks).toEqual(bundle.project.blocks)
  })

  it('大标题绑定后可自定义目录显示文字（tocLabel），正文原大标题保持不变', async () => {
    const bundle = createEmptyBundle()
    bundle.project.blocks = [
      createToc({ title: '目录', entrySizeHalfPt: 28, leader: 'dot' }),
      { id: 't1', type: 'title', text: '第1讲：动量守恒定律（含实验）', tocLabel: '第1讲：动量守恒' },
      { id: 'w1', type: 'worksheet', title: '作业单-动量', fields: ['姓名'], includeInToc: true, tocLabel: '作业一' }
    ]
    const ir = buildDocument(bundle.project, 'teacher')
    const tocEntries = ir.paragraphs.filter((p) => p.tocEntry !== undefined)
    expect(tocEntries.map((p) => p.runs.map((r) => (r.kind === 'text' ? r.text : '')).join(''))).toEqual([
      '第1讲：动量守恒',
      '作业一'
    ])
    // 正文中的大标题和作业单标题保持原样
    const bodyTitle = ir.paragraphs.find((p) => p.sourceBlockId === 't1')!
    expect(bodyTitle.runs.map((r) => (r.kind === 'text' ? r.text : '')).join('')).toBe('第1讲：动量守恒定律（含实验）')
    const bodyWs = ir.paragraphs.find((p) => p.sourceBlockId === 'w1')!
    expect(bodyWs.runs.map((r) => (r.kind === 'text' ? r.text : '')).join('')).toBe('作业单-动量')

    // 导出 Word 与工程持久化均保留
    const bytes = await writeDocx({ ir, assets: bundle.assets, title: '测试', template, tocPageNumbers: { t1: 1, w1: 3 } })
    const zip = await JSZip.loadAsync(bytes)
    const docXml = await zip.file('word/document.xml')!.async('string')
    expect(docXml).toContain('第1讲：动量守恒</w:t>')
    expect(docXml).toContain('第1讲：动量守恒定律（含实验）</w:t>')

    const encoded = await encodeBundle(bundle, { appVersion: '0.4.0' })
    const decoded = await decodeBundle(encoded)
    expect(decoded.project.blocks).toEqual(bundle.project.blocks)
  })
})

describe('多选文档合订成册（compileBookBundles）', () => {
  it('合并多份教学案、去重/合并资源、重生成 ID、补齐大标题并生成目录', async () => {
    const b1 = createEmptyBundle()
    const a1 = await createAsset(new Uint8Array([1, 2, 3]), 'image/png')
    b1.assets[a1.id] = a1
    b1.project.meta.title = '第1讲 物质基础'
    b1.project.blocks = [
      createToc(),
      { id: 'old-t1', type: 'title', text: '第1讲：物质基础' },
      { id: 'old-q1', type: 'question', question: createQuestion({ stem: [para('第一讲题目')] }) }
    ]

    const b2 = createEmptyBundle()
    const a2 = await createAsset(new Uint8Array([4, 5, 6]), 'image/png')
    b2.assets[a2.id] = a2
    b2.project.meta.title = '第2讲 细胞结构'
    // 第2份开头没有 title，测试自动补齐大标题
    b2.project.blocks = [
      { id: 'old-q2', type: 'question', question: createQuestion({ stem: [para('第二讲题目')] }) }
    ]

    const compiled = compileBookBundles(
      [
        { title: b1.project.meta.title, bundle: b1 },
        { title: b2.project.meta.title, bundle: b2 }
      ],
      {
        title: '高三生物暑假合订册',
        includeToc: true,
        tocTitle: '目录',
        tocEntrySizeHalfPt: 28,
        tocLeader: 'dot',
        tocSeparateSection: true,
        pageBreakPerDoc: true,
        restartNumberingPerDoc: true,
        ensureHeadingPerDoc: true
      }
    )

    expect(compiled.project.meta.title).toBe('高三生物暑假合订册')
    expect(Object.keys(compiled.assets)).toEqual([a1.id, a2.id])
    // 旧目录应被剔除，只在最前面保留 1 个新目录
    expect(compiled.project.blocks.filter((b) => b.type === 'toc')).toHaveLength(1)
    expect(compiled.project.blocks[0]!.type).toBe('toc')

    const titles = compiled.project.blocks.filter((b) => b.type === 'title')
    expect(titles).toHaveLength(2)
    expect(titles[0]!.id).not.toBe('old-t1')
    expect(titles[0]!.text).toBe('第1讲：物质基础')
    expect(titles[0]!.restartNumbering).toBe(true)
    expect(titles[1]!.text).toBe('第2讲 细胞结构')
    expect(titles[1]!.pageBreakBefore).toBe(true)
    expect(titles[1]!.restartNumbering).toBe(true)
  })
})
