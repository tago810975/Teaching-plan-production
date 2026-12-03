/**
 * 带批注的 Word 讲义导入：批注答案/解析/来源拆分、Word 自动编号（【例 %1】与 %1．）、
 * 括号选项（A）（B）（C）（D）、Word 内置标题（heading 1～5）与知识点批注（仅教师版灰底段落）。
 */
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { buildDocument } from '@core/document/build'
import { importDocx } from '@core/import/import-docx'
import { readDocx } from '@core/import/docx-reader'
import { splitOptions } from '@core/import/recognize'
import { plainText } from '@core/model/factory'
import type { KnowledgeBlock, ParagraphBlock, QuestionBlock, SectionBlock, TitleBlock, TopicBlock } from '@core/model/types'

const PNG_1X1 = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),
  (c) => c.charCodeAt(0)
)

/** 构造一份带 styles / numbering / comments / comments.xml.rels 的合成 .docx */
async function buildAnnotatedDocx(): Promise<Uint8Array> {
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
  <Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>
</Types>`
  )
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  )
  zip.file(
    'word/_rels/document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/>
</Relationships>`
  )
  zip.file(
    'word/_rels/comments.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rImg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/comment1.png"/>
</Relationships>`
  )
  zip.file('word/media/comment1.png', PNG_1X1)
  zip.file(
    'word/styles.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:styleId="1"><w:name w:val="heading 1"/></w:style>
  <w:style w:type="paragraph" w:styleId="2"><w:name w:val="heading 2"/></w:style>
  <w:style w:type="paragraph" w:styleId="4"><w:name w:val="heading 4"/></w:style>
  <w:style w:type="paragraph" w:styleId="5"><w:name w:val="heading 5"/></w:style>
</w:styles>`
  )
  zip.file(
    'word/numbering.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="1">
    <w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/><w:lvlText w:val="【例 %1】"/></w:lvl>
  </w:abstractNum>
  <w:abstractNum w:abstractNumId="2">
    <w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/><w:lvlText w:val="%1．"/></w:lvl>
  </w:abstractNum>
  <w:num w:numId="11"><w:abstractNumId w:val="1"/></w:num>
  <w:num w:numId="12"><w:abstractNumId w:val="2"/></w:num>
</w:numbering>`
  )
  zip.file(
    'word/comments.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
  <w:comment w:id="1">
    <w:p><w:r><w:t>电流，电感器</w:t></w:r></w:p>
    <w:p><w:r><w:t>注意：线圈有铁芯时自感系数更大。</w:t></w:r></w:p>
  </w:comment>
  <w:comment w:id="2">
    <w:p><w:r><w:t>同时，变得更亮，熄灭</w:t></w:r></w:p>
    <w:p><w:r><w:t>立即熄灭，由暗变亮后熄灭</w:t></w:r></w:p>
    <w:p><w:r><w:t>（1）接通瞬间两灯同时亮，随后线圈分流使B灯短路。</w:t></w:r></w:p>
    <w:p><w:r><w:t>2021沪科版练习册7.1.5</w:t></w:r></w:p>
  </w:comment>
  <w:comment w:id="3">
    <w:p><w:r><w:t>D</w:t></w:r></w:p>
    <w:p><w:r><w:t>线圈阻碍电流增大，电流最终增大到2I0。</w:t></w:r></w:p>
    <w:p><w:r><w:t>1987年全国高考14</w:t></w:r></w:p>
  </w:comment>
  <w:comment w:id="4">
    <w:p><w:r><w:t>（1）v = </w:t></w:r><w:fldSimple w:instr=" EQ \\F(ma,BL) "/></w:p>
    <w:p><w:r><w:t>（2）图像如图所示</w:t></w:r></w:p>
    <w:p><w:r><w:drawing><wp:inline><wp:extent cx="914400" cy="457200"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:blipFill><a:blip r:embed="rImg1"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>
    <w:p><w:r><w:t>课本习题</w:t></w:r></w:p>
  </w:comment>
  <w:comment w:id="5">
    <w:p><w:r><w:t>机械，电</w:t></w:r></w:p>
  </w:comment>
</w:comments>`
  )
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:pPr><w:pStyle w:val="1"/></w:pPr><w:r><w:t>第七章 电磁感应定律的应用</w:t></w:r></w:p>
    <w:p><w:r><w:t>课程标准</w:t></w:r></w:p>
    <w:p><w:r><w:t>2.2.3 通过实验，了解自感现象和涡流现象。</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="2"/></w:pPr><w:r><w:t>第一节 自感现象</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="4"/></w:pPr><w:r><w:t>课时聚焦</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="5"/></w:pPr><w:commentRangeStart w:id="1"/><w:r><w:t>一、自感现象</w:t></w:r><w:commentRangeEnd w:id="1"/><w:r><w:commentReference w:id="1"/></w:r></w:p>
    <w:p><w:r><w:t>1．定义：因线圈中______变化引起的电磁感应现象。</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="11"/></w:numPr></w:pPr><w:commentRangeStart w:id="2"/><w:r><w:t>如图所示，A和B是相同灯泡。</w:t></w:r><w:commentRangeEnd w:id="2"/><w:r><w:commentReference w:id="2"/></w:r></w:p>
    <w:p><w:r><w:t>（1）闭合瞬间，两灯______亮，最终A灯______，B灯______。</w:t></w:r></w:p>
    <w:p><w:r><w:t>（2）断开瞬间，A灯______，B灯______。</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="4"/></w:pPr><w:r><w:t>同步精练</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="5"/></w:pPr><w:r><w:t>一、选择题</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="12"/></w:numPr></w:pPr><w:commentRangeStart w:id="3"/><w:r><w:t>线圈中有自感电动势产生，则（    ）</w:t></w:r><w:commentRangeEnd w:id="3"/><w:r><w:commentReference w:id="3"/></w:r></w:p>
    <w:p><w:r><w:t>（A）减小为零</w:t></w:r></w:p>
    <w:p><w:r><w:t>（B）总小于I0</w:t></w:r></w:p>
    <w:p><w:r><w:t>（C）保持不变</w:t></w:r></w:p>
    <w:p><w:r><w:t>（D）增大到2I0</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="5"/></w:pPr><w:r><w:t>二、计算题</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="12"/></w:numPr></w:pPr><w:r><w:t>求：1. 速率v；</w:t></w:r></w:p>
    <w:p><w:commentRangeStart w:id="4"/><w:r><w:t>（2）作出电流图像。</w:t></w:r><w:commentRangeEnd w:id="4"/><w:r><w:commentReference w:id="4"/></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="4"/></w:pPr><w:r><w:t>课时聚焦</w:t></w:r></w:p>
    <w:tbl>
      <w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/></w:tblGrid>
      <w:tr>
        <w:tc><w:p><w:commentRangeStart w:id="5"/><w:r><w:t>能量转化</w:t></w:r><w:commentRangeEnd w:id="5"/><w:r><w:commentReference w:id="5"/></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>______能转化为______能</w:t></w:r></w:p></w:tc>
      </w:tr>
    </w:tbl>
  </w:body>
</w:document>`
  )
  return new Uint8Array(await zip.generateAsync({ type: 'uint8array' }))
}

describe('带批注、自动编号与括号选项的 Word 导入', () => {
  it('正确识别课程标准、知识点批注、自动编号例题与习题、括号选项，并拆分批注为答案/插图/解析/来源', async () => {
    const bytes = await buildAnnotatedDocx()
    const read = await readDocx(bytes)
    expect(read.paragraphs[0]!.comments).toBeUndefined()
    expect(read.paragraphs.find((p) => p.comments?.some((c) => c.id === '1'))).toBeDefined()

    const res = await importDocx(bytes)
    expect(res.questionCount).toBe(3)
    expect(res.warnings.some((w) => w.includes('读取了 5 条注释'))).toBe(true)

    const titles = res.blocks.filter((b): b is TitleBlock => b.type === 'title')
    expect(titles.map((t) => t.text)).toEqual(['第七章 电磁感应定律的应用', '第一节 自感现象'])

    const sections = res.blocks.filter((b): b is SectionBlock => b.type === 'section')
    expect(sections.map((s) => s.text)).toEqual(['课程标准', '课时聚焦', '同步精练', '课时聚焦'])

    // “2.2.3 …”保留在课程标准下的正文段落中，不会被误认成第 2 题
    const stdPara = res.blocks[2] as ParagraphBlock
    expect(stdPara.type).toBe('paragraph')
    expect(plainText(stdPara.content)).toContain('2.2.3')

    // 知识点与紧随其后的“仅教师版”灰底批注块
    const kIdx = res.blocks.findIndex((b) => b.type === 'knowledge')
    const kb = res.blocks[kIdx] as KnowledgeBlock
    expect(kb.title).toBe('一、自感现象')
    expect(plainText(kb.content)).toContain('1．定义')
    const kNote = res.blocks[kIdx + 1] as ParagraphBlock
    expect(kNote).toMatchObject({ type: 'paragraph', onlyIn: 'teacher', shaded: true })
    expect(plainText(kNote.content)).toContain('【批注答案】电流，电感器')

    const qs = res.blocks.filter((b): b is QuestionBlock => b.type === 'question').map((b) => b.question)
    expect(qs).toHaveLength(3)

    // 例 1（位于“课时聚焦”下仍由 【例 %1】 自动编号识别为题目；两小问答案全进 answer，说明进 analysis，出处进 origin）
    const q1 = qs[0]!
    expect(q1.subQuestions).toHaveLength(2)
    expect(plainText(q1.answer)).toBe('同时，变得更亮，熄灭\n立即熄灭，由暗变亮后熄灭')
    expect(plainText(q1.analysis)).toContain('【解析】（1）接通瞬间')
    expect(q1.origin).toBe('2021沪科版练习册7.1.5')

    // 选择题 1（（A）~（D）括号选项，首行答案、解释进解析、高考出处进来源）
    const q2 = qs[1]!
    expect(q2.kind).toBe('single-choice')
    expect(q2.options.map((o) => [o.label, plainText([o.content])])).toEqual([
      ['A', '减小为零'],
      ['B', '总小于I0'],
      ['C', '保持不变'],
      ['D', '增大到2I0']
    ])
    expect(plainText(q2.answer)).toBe('D')
    expect(plainText(q2.analysis)).toBe('【解析】线圈阻碍电流增大，电流最终增大到2I0。')
    expect(q2.origin).toBe('1987年全国高考14')

    // 计算题 2（批注挂在小问上；包含 EQ 域转换的公式、comments.xml.rels 中的答案插图，以及来源）
    const q3 = qs[2]!
    expect(q3.answer.some((p) => p.inlines.some((i) => i.type === 'math' && i.latex === '\\frac{ma}{BL}'))).toBe(true)
    expect(q3.answerFigures).toHaveLength(1)
    expect(res.assets[q3.answerFigures![0]!.assetId]).toBeDefined()
    expect(q3.origin).toBe('课本习题')

    // 表格上的批注保留为仅教师版灰底段落（学生版隐藏，教师版可见）
    const lastBlock = res.blocks[res.blocks.length - 1] as ParagraphBlock
    expect(lastBlock).toMatchObject({ type: 'paragraph', onlyIn: 'teacher', shaded: true })
    expect(plainText(lastBlock.content)).toBe('【批注答案】机械，电')

    const studentText = buildDocument({ ...{ meta: { title: 't', createdAt: '', updatedAt: '' }, header: { left: '', phone: '', right: '' }, layout: { keepQuestionTogether: { teacher: false, student: true }, keepKnowledgeTogether: { teacher: false, student: true }, optionStops: { two: [4800], four: [2400, 4800, 7200] }, difficultyDisplay: 'both' }, templateId: 'physics-default', presetId: 'lesson-v1' }, blocks: res.blocks }, 'student')
      .paragraphs.map((p) => p.runs.map((r) => (r.kind === 'text' ? r.text : '')).join(''))
      .join('\n')
    expect(studentText).not.toContain('【批注答案】')
    expect(studentText).not.toContain('2021沪科版练习册7.1.5')

    // Topic 分组也正确保留
    expect(res.blocks.filter((b): b is TopicBlock => b.type === 'topic').map((t) => t.text)).toEqual(['一、选择题', '二、计算题'])
  })

  it('splitOptions 支持（A）～（D）且不与点号选项正文中出现的“(B)”混淆', () => {
    const paren = splitOptions([{ type: 'text', text: '（A）甲　（B）乙　(C)丙　(D)丁' }])
    expect(paren.map((o) => [o.label, plainText([o.content])])).toEqual([
      ['A', '甲'],
      ['B', '乙'],
      ['C', '丙'],
      ['D', '丁']
    ])

    const dotted = splitOptions([{ type: 'text', text: 'A．点(B)处场强　B．点C处电势' }])
    expect(dotted.map((o) => [o.label, plainText([o.content])])).toEqual([
      ['A', '点(B)处场强'],
      ['B', '点C处电势']
    ])
  })
})
