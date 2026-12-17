import { existsSync, readFileSync } from 'node:fs'
import JSZip from 'jszip'
import { afterEach, describe, expect, it } from 'vitest'
import { buildDocument } from '@core/document/build'
import { previewCss } from '@core/document/styles'
import { writeDocx } from '@core/export/docx-writer'
import { applyHeadingStyles } from '@core/export/heading-styles'
import { importDocx } from '@core/import/import-docx'
import { readDocx, type ReadParagraph } from '@core/import/docx-reader'
import { recognize } from '@core/import/recognize'
import { createEmptyProject, newId, plainText } from '@core/model/factory'
import { createCourseSignificance, createLessonSkeleton, createTrialStudentGuide } from '@core/model/lesson-modules'
import type { HeaderImage, KnowledgeBlock, ParagraphBlock, QuestionBlock, SectionBlock } from '@core/model/types'
import { extractPresetLayout, getPreset, layoutFromPreset, parsePreset, presetStyles, resolveKeepTableTogether, setUserPresets } from '@core/presets'
import { createAsset, decodeBundle, encodeBundle } from '@core/project-file/codec'
import { checkWordTemplate } from '@core/template/check'

const TEMPLATE = new Uint8Array(readFileSync('resources/templates/physics-default/template.docx'))

afterEach(() => {
  setUserPresets([])
})
const PNG_1X1 = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) =>
  c.charCodeAt(0)
)

const GEO_PRESET_JSON = {
  id: 'geography-v1',
  name: '地理教学案 V1.0',
  subject: '地理',
  description: '高中地理教学案预设',
  templateId: 'physics-default',
  kind: 'lesson',
  lessonModules: ['lessonSkeleton', 'trialGuide'],
  lineSpacing: { heading: 1.25, question: 1.25, knowledge: 1.25, body: 1.25, table: 1.25 },
  questionFields: { review: false, important: false, origin: true },
  keepTableTogether: { teacher: false, student: false },
  difficultyDisplay: 'none',
  header: { variantSuffix: true, left: '地理教研组' },
  headings: {
    title: { font: 'hei', sizeHalfPt: 32, bold: true, align: 'center', spaceBeforeTwip: 120, spaceAfterTwip: 160 },
    section: { font: 'song', sizeHalfPt: 24, bold: true, underline: true, align: 'left', spaceBeforeTwip: 160, spaceAfterTwip: 100 },
    topic: { font: 'song', sizeHalfPt: 24, bold: true, align: 'left', spaceBeforeTwip: 120, spaceAfterTwip: 80 }
  },
  sectionNames: ['课程意义', '知识必备', '典型例题', '课堂练习', '课堂总结', '回家作业'],
  worksheet: { titlePrefix: '作业单-', fields: ['姓名', '教室', '正确率'], tabStopsTwip: [3980, 7980], blankChars: 8, pageBreakBefore: true },
  textColors: [{ label: '红', color: 'C00000' }, { label: '黑' }, { label: '蓝', color: '2F5597' }],
  keyPoint: { label: '重点', description: '红色加粗下划线', marks: { bold: true, underline: true, color: 'C00000' } },
  import: { renameLabels: {}, analysisColor: 'black' },
  dictation: { enabled: true, colors: ['C00000', 'FF0000'], bold: true, minChars: 4 },
  difficulty: {
    levels: [
      { grade: 'A', stars: 1, label: '简单' },
      { grade: 'B', stars: 2, label: '中等' },
      { grade: 'C', stars: 3, label: '难' }
    ]
  }
}

describe('地理预设与标题下划线', () => {
  it('parsePreset 支持 underline 与 lessonModules，并同步到预览 CSS 与导出 styles.xml', async () => {
    const parsed = parsePreset(GEO_PRESET_JSON)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return

    const styles = presetStyles(parsed.preset)
    expect(styles.title).toMatchObject({ fontRole: 'hei', sizeHalfPt: 32, bold: true, align: 'center' })
    expect(styles.section).toMatchObject({ fontRole: 'song', sizeHalfPt: 24, bold: true, underline: true, align: 'left' })
    expect(previewCss(styles.section).textDecoration).toBe('underline')
    expect(previewCss(styles.title).textDecoration).toBeUndefined()

    const zip = await JSZip.loadAsync(TEMPLATE)
    const patched = applyHeadingStyles(await zip.file('word/styles.xml')!.async('string'), styles)
    const sectionStyle = [...patched.matchAll(/<w:style\b[^>]*>[\s\S]*?<\/w:style>/g)]
      .map((m) => m[0])
      .find((el) => el.includes(`<w:name w:val="${styles.section.wordStyleName}"/>`))!
    expect(sectionStyle).toContain('<w:u w:val="single"/>')
    expect(sectionStyle).toContain('<w:sz w:val="24"/>')
  })
})

describe('栏目标题：仅教案显示与前置小图标', () => {
  it('onlyIn 在学案中隐藏、教案中保留；icon 写入预览 IR、Word 导出与 .tplan 工程包', async () => {
    const asset = await createAsset(PNG_1X1, 'image/png')
    const icon: HeaderImage = { assetId: asset.id, widthEmu: 194687, heightEmu: 228600 }
    const p = createEmptyProject()
    p.blocks = [
      { id: newId(), type: 'section', text: '若本节课有新试听学生，请完成如下操作：', onlyIn: 'teacher', icon },
      { id: newId(), type: 'paragraph', onlyIn: 'teacher', content: [{ inlines: [{ type: 'text', text: '1.上课前了解学生情况。' }] }] },
      { id: newId(), type: 'section', text: '课程意义', icon }
    ]

    const teacherIr = buildDocument(p, 'teacher')
    expect(teacherIr.paragraphs).toHaveLength(3)
    expect(teacherIr.paragraphs[0]!.leadingIcon).toEqual(icon)

    const studentIr = buildDocument(p, 'student')
    expect(studentIr.paragraphs).toHaveLength(1)
    expect(studentIr.paragraphs[0]!.runs).toEqual([{ kind: 'text', text: '课程意义' }])
    expect(studentIr.paragraphs[0]!.leadingIcon).toEqual(icon)

    const docx = await writeDocx({ ir: studentIr, assets: { [asset.id]: asset }, title: 't', template: TEMPLATE })
    const docXml = await (await JSZip.loadAsync(docx)).file('word/document.xml')!.async('string')
    expect(docXml).toContain('<wp:inline')
    expect(docXml).toContain('<w:u w:val="none"/>')
    expect(docXml).toContain('课程意义')

    const encoded = await encodeBundle({ project: p, assets: { [asset.id]: asset } }, { appVersion: '0.4.0' })
    const decoded = await decodeBundle(encoded)
    expect(decoded.assets[asset.id]).toBeDefined()
    expect((decoded.project.blocks[0] as SectionBlock).onlyIn).toBe('teacher')
    expect((decoded.project.blocks[0] as SectionBlock).icon).toEqual(icon)
  })
})

describe('通用预制模块：课程意义、试听指引、教学案骨架', () => {
  it('生成课程意义、仅教案试听指引与整份教学案骨架', () => {
    const icon: HeaderImage = { assetId: 'abc', widthEmu: 194687, heightEmu: 228600 }
    const sig = createCourseSignificance(icon)
    expect(sig).toHaveLength(2)
    expect((sig[0] as SectionBlock).text).toBe('课程意义')
    expect((sig[0] as SectionBlock).icon).toEqual(icon)
    expect(plainText((sig[1] as ParagraphBlock).content)).toContain('考频')

    const guide = createTrialStudentGuide(icon)
    expect(guide).toHaveLength(2)
    expect((guide[0] as SectionBlock).onlyIn).toBe('teacher')
    expect((guide[1] as ParagraphBlock).onlyIn).toBe('teacher')

    const skeleton = createLessonSkeleton(['课程意义', '知识必备', '典型例题', '课堂练习', '课堂总结'], '区域发展差异', icon)
    expect(skeleton.some((b) => b.type === 'title' && b.text === '区域发展差异')).toBe(true)
    expect(skeleton.some((b) => b.type === 'knowledge')).toBe(true)
    expect(skeleton.filter((b) => b.type === 'section').map((b) => (b as SectionBlock).text)).toEqual([
      '若本节课有新试听学生，请完成如下操作：',
      '课程意义',
      '知识必备',
      '典型例题',
      '课堂练习',
      '课堂总结'
    ])
  })
})

describe('Word 导入：图片项目符号与地理讲义结构识别', () => {
  it('readDocx 读取 numbering.xml 中的 numPicBullet 并附到 SectionBlock.icon', async () => {
    const zip = new JSZip()
    zip.file(
      '[Content_Types].xml',
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="png" ContentType="image/png"/></Types>'
    )
    zip.file(
      '_rels/.rels',
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
    )
    zip.file(
      'word/_rels/document.xml.rels',
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/></Relationships>'
    )
    zip.file(
      'word/_rels/numbering.xml.rels',
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/bullet.png"/></Relationships>'
    )
    zip.file('word/media/bullet.png', PNG_1X1)
    zip.file(
      'word/numbering.xml',
      '<?xml version="1.0" encoding="UTF-8"?><w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:numPicBullet w:numPicBulletId="0"><w:pict><v:shape><v:imagedata r:id="rId1"/></v:shape></w:pict></w:numPicBullet><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val=""/><w:lvlPicBulletId w:val="0"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num></w:numbering>'
    )
    zip.file(
      'word/document.xml',
      '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>课程意义</w:t></w:r></w:p></w:body></w:document>'
    )
    const bytes = await zip.generateAsync({ type: 'uint8array' })
    const read = await readDocx(bytes)
    expect(read.paragraphs[0]!.listFormat?.picBullet).toBeDefined()

    const imported = await importDocx(bytes)
    const sec = imported.blocks[0] as SectionBlock
    expect(sec.type).toBe('section')
    expect(sec.icon).toBeDefined()
    expect(imported.assets[sec.icon!.assetId]).toBeDefined()
  })

  it('recognize 识别目录跳过、居中大标题、仅教案试听指引、课程意义、知识必备挖空、小问内置选项与多段答案', async () => {
    const p = (text: string, extra: Partial<ReadParagraph> = {}): ReadParagraph => ({
      numbered: false,
      inlines: [{ type: 'text', text }],
      floating: [],
      ...extra
    })
    const imgAsset = await createAsset(PNG_1X1, 'image/png')
    const paras: ReadParagraph[] = [
      p('目录', { format: { align: 'center' }, fontSizeHalfPt: 44 }),
      p('区域发展差异\t1', { styleName: 'toc 1' }),
      p('区域发展差异', {
        format: { align: 'center' },
        fontSizeHalfPt: 28,
        inlines: [{ type: 'text', text: '区域发展差异', marks: { bold: true, font: 'hei' } }]
      }),
      p('若本节课有新试听学生，请完成如下操作：'),
      p('1.上课前了解学生情况。'),
      p('课程意义'),
      p('1.本节课主要内容：认识区域。'),
      p('知识必备'),
      p('【知识点一】区域的含义'),
      p('1.概念：区域是', {
        inlines: [
          { type: 'text', text: '1.概念：区域是' },
          { type: 'text', text: '地球表面划分的空间范围', marks: { bold: true, color: 'C00000' } }
        ]
      }),
      p('典型例题'),
      p('1. 读图文材料，回答问题。'),
      p('（1）陕西省三大自然区划分依据是（ ）'),
      p('A．植被和土壤 B．土壤和气候 C．气候和地貌 D．地貌和矿产'),
      p('（2）简述原因。'),
      p('【答案】（1）C'),
      p('（2）标注如下：'),
      { numbered: false, inlines: [{ type: 'image', assetId: imgAsset.id, widthEmu: 900000, heightEmu: 600000 }], floating: [] },
      p('【来源】模拟试题'),
      p('【详解】（1）根据气候和地貌划分，选C。')
    ]
    const res = recognize(paras)
    expect(res.firstTitle).toBe('区域发展差异')
    expect(res.questionCount).toBe(1)

    const sections = res.blocks.filter((b): b is SectionBlock => b.type === 'section')
    expect(sections.map((s) => [s.text, s.onlyIn])).toEqual([
      ['若本节课有新试听学生，请完成如下操作：', 'teacher'],
      ['课程意义', undefined],
      ['知识必备', undefined],
      ['典型例题', undefined]
    ])
    const guidePara = res.blocks.find((b): b is ParagraphBlock => b.type === 'paragraph' && b.onlyIn === 'teacher')
    expect(guidePara).toBeDefined()

    const knowledge = res.blocks.find((b): b is KnowledgeBlock => b.type === 'knowledge')
    expect(knowledge?.title).toBe('【知识点一】区域的含义')

    const q = (res.blocks.find((b): b is QuestionBlock => b.type === 'question'))!.question
    expect(q.options).toEqual([])
    expect(q.subQuestions).toHaveLength(2)
    expect(q.subQuestions[0]!.options?.map((o) => `${o.label}．${plainText([o.content])}`)).toContain('A．植被和土壤')
    expect(plainText(q.answer)).toContain('（2）标注如下：')
    expect(q.answerFigures).toHaveLength(1)
    expect(q.origin).toBe('模拟试题')
    expect(plainText(q.analysis)).toContain('【详解】')

    const parsed = parsePreset(GEO_PRESET_JSON)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    setUserPresets([parsed.preset])
    const proj = createEmptyProject()
    proj.presetId = parsed.preset.id
    proj.blocks = res.blocks
    const studentIr = buildDocument(proj, 'student')
    // 只有 知识必备 里的红字加粗被挖空，且仅教案的试听指引未出现在学案中
    expect(studentIr.paragraphs.some((para) => para.runs.some((r) => r.kind === 'blank'))).toBe(true)
    expect(studentIr.paragraphs.some((para) => para.runs.some((r) => r.kind === 'text' && r.text.includes('新试听学生')))).toBe(false)
  })
})

const REAL_GEO_DOCX = 'e:\\OneDrive\\墨帝\\教案\\2026秋\\高中地理\\选择性必修二成册（教案）.docx'
const REAL_GEO_TEMPLATE_DIR = 'E:\\教学案库\\模板\\geography-v1'

describe.skipIf(!existsSync(REAL_GEO_DOCX) || !existsSync(REAL_GEO_TEMPLATE_DIR))('真实地理成册教案与私有模板验证', () => {
  it('私有模板校验通过，导入真实地理教案并导出教案与学案成功', async () => {
    const presetRaw = JSON.parse(readFileSync(`${REAL_GEO_TEMPLATE_DIR}\\preset.json`, 'utf8'))
    const parsed = parsePreset(presetRaw)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.preset.keepTableTogether).toEqual({ teacher: false, student: false })
    for (const other of ['physics-v1', 'physics-handbook-v1', 'physics-typesummary-v1']) {
      const otherPath = `E:\\教学案库\\模板\\${other}\\preset.json`
      if (!existsSync(otherPath)) continue
      const raw = JSON.parse(readFileSync(otherPath, 'utf8'))
      const otherPreset = parsePreset(raw)
      expect(otherPreset.ok).toBe(true)
      // 私有模板可以显式允许跨页，只有未配置时才应使用整表同页的默认值。
      if (otherPreset.ok) {
        expect(resolveKeepTableTogether({}, otherPreset.preset)).toEqual(raw.keepTableTogether ?? { teacher: true, student: true })
      }
    }
    setUserPresets([parsed.preset])
    const templateBytes = new Uint8Array(readFileSync(`${REAL_GEO_TEMPLATE_DIR}\\template.docx`))
    expect(await checkWordTemplate(templateBytes)).toBeNull()

    const bytes = new Uint8Array(readFileSync(REAL_GEO_DOCX))
    const imported = await importDocx(bytes)
    const titles = imported.blocks.filter((b) => b.type === 'title')
    expect(titles).toHaveLength(9)

    const trialSections = imported.blocks.filter((b): b is SectionBlock => b.type === 'section' && b.onlyIn === 'teacher')
    expect(trialSections).toHaveLength(9)
    expect(imported.blocks.some((b) => b.type === 'section' && b.icon !== undefined)).toBe(true)
    expect(imported.blocks.filter((b) => b.type === 'knowledge').length).toBeGreaterThanOrEqual(30)
    // 30 道典型例题/课堂练习大题 + 3 道【例1】～【例3】
    expect(imported.questionCount).toBe(33)

    // 第 1 课 典型例题第 1 题的“中国苹果”（课堂练习第 1 题）等小问内嵌选项保持顺序并归入小问自身 options
    const questions = imported.blocks.filter((b): b is QuestionBlock => b.type === 'question')
    expect(
      questions.some((q) =>
        q.question.subQuestions.some((sq) =>
          (sq.options ?? []).some((opt) => opt.label === 'C' && plainText([opt.content]).includes('气候和地貌'))
        )
      )
    ).toBe(true)

    const project = createEmptyProject()
    project.blocks = imported.blocks
    const studentIr = buildDocument({ ...project, presetId: 'geography-v1' }, 'student')
    expect(studentIr.paragraphs.some((p) => p.runs.some((r) => r.kind === 'blank'))).toBe(true)
    expect(studentIr.paragraphs.some((p) => p.runs.some((r) => r.kind === 'text' && r.text.includes('新试听学生')))).toBe(false)

    // Node 测试环境无 Chromium，将导入形状转换出的 image/svg+xml 替换为 PNG 占位再调用 writeDocx（主进程导出时会由渲染进程栅格化）
    const rasterizedAssets = Object.fromEntries(
      Object.entries(imported.assets).map(([id, asset]) => [id, asset.mime === 'image/svg+xml' ? { ...asset, mime: 'image/png', data: PNG_1X1 } : asset])
    )
    const sampleTeacherIr = buildDocument({ ...project, presetId: 'geography-v1' }, 'teacher')
    const outTeacher = await writeDocx({ ir: sampleTeacherIr, assets: rasterizedAssets, title: '地理测试', template: templateBytes })
    expect(outTeacher.byteLength).toBeGreaterThan(10000)
    const outStudent = await writeDocx({ ir: studentIr, assets: rasterizedAssets, title: '地理测试', template: templateBytes })
    expect(outStudent.byteLength).toBeGreaterThan(10000)
  }, 30000)
})

describe('表格跨页设置与地理模板默认跨页', () => {
  it('内置预设默认整表同页，地理预设默认允许跨页，且可随版式设置覆写并同步到 DocIR 与 DOCX', async () => {
    const lessonPreset = getPreset('lesson-v1')
    const tsPreset = getPreset('typesummary-v1')
    expect(resolveKeepTableTogether({}, lessonPreset)).toEqual({ teacher: true, student: true })
    expect(resolveKeepTableTogether({}, tsPreset)).toEqual({ teacher: true, student: true })

    const parsedGeo = parsePreset(GEO_PRESET_JSON)
    expect(parsedGeo.ok).toBe(true)
    if (!parsedGeo.ok) return
    setUserPresets([parsedGeo.preset])
    expect(resolveKeepTableTogether({}, parsedGeo.preset)).toEqual({ teacher: false, student: false })
    const geoLayout = layoutFromPreset(parsedGeo.preset)
    expect(geoLayout.keepTableTogether).toEqual({ teacher: false, student: false })
    expect(extractPresetLayout(geoLayout, parsedGeo.preset).keepTableTogether).toEqual({ teacher: false, student: false })

    const tableInline = {
      type: 'table' as const,
      colWidthsTwip: [3000, 3000],
      rows: [0, 1, 2, 3].map((r) => ({
        cells: [
          { content: [{ inlines: [{ type: 'text' as const, text: `第${r + 1}行左` }] }] },
          { content: [{ inlines: [{ type: 'text' as const, text: `第${r + 1}行右` }] }] }
        ]
      }))
    }

    // 默认预设（lesson-v1）：表格不跨页，DOCX 表格行带 keepNext
    const defaultProj = createEmptyProject()
    defaultProj.blocks = [{ id: newId(), type: 'paragraph', content: [{ inlines: [tableInline] }] }]
    const defaultIr = buildDocument(defaultProj, 'student')
    const defaultTableRun = defaultIr.paragraphs[0]!.runs[0]!
    expect(defaultTableRun.kind === 'table' && defaultTableRun.table.allowSplit).toBeUndefined()
    const defaultDocx = await writeDocx({ ir: defaultIr, assets: {}, title: 'default', template: TEMPLATE })
    const defaultXml = await (await JSZip.loadAsync(defaultDocx)).file('word/document.xml')!.async('string')
    const defaultTbl = /<w:tbl>[\s\S]*?<\/w:tbl>/.exec(defaultXml)![0]
    expect(defaultTbl).toContain('<w:keepNext/>')
    expect(defaultTbl).toContain('<w:cantSplit/>')

    // 地理预设（geography-v1）：表格允许跨页，DOCX 表格行不带 keepNext
    const geoProj = createEmptyProject()
    geoProj.presetId = parsedGeo.preset.id
    geoProj.layout = geoLayout
    geoProj.blocks = [{ id: newId(), type: 'paragraph', content: [{ inlines: [tableInline] }] }]
    const geoIr = buildDocument(geoProj, 'student')
    const geoTableRun = geoIr.paragraphs[0]!.runs[0]!
    expect(geoTableRun.kind === 'table' && geoTableRun.table.allowSplit).toBe(true)
    const geoDocx = await writeDocx({ ir: geoIr, assets: {}, title: 'geo', template: TEMPLATE })
    const geoXml = await (await JSZip.loadAsync(geoDocx)).file('word/document.xml')!.async('string')
    const geoTbl = /<w:tbl>[\s\S]*?<\/w:tbl>/.exec(geoXml)![0]
    expect(geoTbl).not.toContain('<w:keepNext/>')
    expect(geoTbl).toContain('<w:cantSplit/>')

    // 版式设置覆写：普通预设打开学案表格跨页后即时生效
    defaultProj.layout = { ...defaultProj.layout, keepTableTogether: { teacher: true, student: false } }
    const overriddenTeacher = buildDocument(defaultProj, 'teacher').paragraphs[0]!.runs[0]!
    const overriddenStudent = buildDocument(defaultProj, 'student').paragraphs[0]!.runs[0]!
    expect(overriddenTeacher.kind === 'table' && overriddenTeacher.table.allowSplit).toBeUndefined()
    expect(overriddenStudent.kind === 'table' && overriddenStudent.table.allowSplit).toBe(true)
  })
})
