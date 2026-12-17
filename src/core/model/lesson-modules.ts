/**
 * 教学案通用预制模块：
 * - 课程意义：所有教学案预设通用（主要内容、对学生的要求、重点、难点、考频与难度）
 * - 新试听学生操作指南：仅教师版显示（onlyIn: 'teacher'），学生版不导出
 * - 整份教学案骨架：一键生成一节课的完整结构
 */
import { createKnowledge, newId, para } from './factory'
import { createThinkWriteTable } from './type-summary'
import type { Block, HeaderImage, ParagraphBlock, RichParagraph, SectionBlock } from './types'

const SECTION_ICON_HEIGHT_EMU = 228600 // 18 pt

function boldLead(lead: string, rest: string): RichParagraph {
  return { inlines: [{ type: 'text', text: lead, marks: { bold: true } }, { type: 'text', text: rest }] }
}

/** 接在原题后，仅插入双栏表。共用左栏，右栏教案显示推导、学案留白。 */
export function createGuidedExample(): ParagraphBlock[] {
  const block = createThinkWriteTable(
    [
      {
        think: [boldLead('① 读条件　', '圈出题干中的关键条件，把它标在图上或用自己的话写出来。')],
        write: [para('写出题干原话和它对应的条件，标清对象。')],
        lines: 2
      },
      {
        think: [boldLead('② 作判断　', '先研究谁？哪条关系可以用？写出它在这里成立的理由。')],
        write: [para('标明研究对象，写出关键关系及适用条件。')],
        lines: 3
      },
      {
        think: [boldLead('③ 写推理　', '从这条关系出发，怎样得到题目所求？写出推理依据，核对结果。')],
        write: [para('示范必要的图、式或推理，指出最容易漏掉的一步。')],
        lines: 4
      },
      {
        think: [boldLead('④ 找边界　', '改掉哪个条件，刚才的做法就要变？指出最先需要重做的一步。')],
        write: [para('给出一个条件变化，说明哪一步失效及原因。')],
        lines: 2
      }
    ],
    true,
    'blank'
  )
  // 仅典型题模型统一宋体。表头文字自带字体，优先级高于段落字体。
  const table = block.content[0]?.inlines[0]
  if (table?.type === 'table') {
    for (const row of table.rows) {
      for (const cell of row.cells) {
        for (const p of cell.content) {
          p.format = { ...p.format, font: 'song' }
          for (const run of p.inlines) {
            if (run.type === 'text') run.marks = { ...run.marks, font: 'song' }
          }
        }
      }
    }
  }
  return [block]
}

function section(text: string, icon?: HeaderImage, extra: Partial<SectionBlock> = {}): SectionBlock {
  return {
    id: newId(),
    type: 'section',
    text,
    ...(icon !== undefined ? { icon } : {}),
    ...extra
  }
}

/** 通用“课程意义”模块：栏目标题 + 5 条固定条目 */
export function createCourseSignificance(icon?: HeaderImage): Block[] {
  const body: ParagraphBlock = {
    id: newId(),
    type: 'paragraph',
    content: [
      boldLead('1. 本节课主要内容：', '……'),
      boldLead('2. 对学生的要求：', '……'),
      boldLead('3. 重点：', '……'),
      boldLead('4. 难点：', '……'),
      {
        inlines: [
          { type: 'text', text: '5. 考频：', marks: { bold: true } },
          { type: 'text', text: '★★★　　' },
          { type: 'text', text: '难度：', marks: { bold: true } },
          { type: 'text', text: '★★★' }
        ]
      }
    ]
  }
  return [section('课程意义', icon), body]
}

/** 新试听学生操作指南（仅教案显示，学案自动隐藏） */
export function createTrialStudentGuide(icon?: HeaderImage): Block[] {
  const lines = [
    '1.上课前：了解学生基本情况，如：学校、成绩、学习态度、学校进度、薄弱环节等。',
    '2.进行简单的自我介绍，如：姓氏、课程介绍、教学风格等，并强调有问题要多沟通。',
    '3.若新生属于强行进班试听，应提前做好铺垫，如：这节课和我们上一节课的关联比较强，会讲到 XXX，看学生的反馈，及时沟通并调整节奏。',
    '4.上课时注意提升对新生的关注程度',
    '(1)提问，至少3次',
    '(2)查看学生的做题情况，尤其是填空题简答题的思路及语言，并给出两次指导。',
    '(3)不要无视学生玩手机、打瞌睡，以建立良好的课堂秩序',
    '(4)布置回家作业，并督促新生回去完成',
    '5.核心目的：确保新生留存，不要无缘无故地退课',
    '6.上课后，及时将学生的情况反馈给班主任。'
  ]
  const body: ParagraphBlock = {
    id: newId(),
    type: 'paragraph',
    onlyIn: 'teacher',
    content: lines.map((line) => para(line))
  }
  return [section('若本节课有新试听学生，请完成如下操作：', icon, { onlyIn: 'teacher' }), body]
}

/** 整份单课教学案骨架（按地理样例的栏目顺序组织） */
export function createLessonSkeleton(sectionNames: readonly string[], projectTitle: string, icon?: HeaderImage): Block[] {
  const has = (name: string): boolean => sectionNames.includes(name)
  const knowledgeSection = has('知识必备') ? '知识必备' : (sectionNames.find((n) => /知识/.test(n)) ?? '知识必备')
  const exampleSection = has('典型例题') ? '典型例题' : (sectionNames.find((n) => /例题/.test(n)) ?? '典型例题')
  const practiceSection = has('课堂练习') ? '课堂练习' : (sectionNames.find((n) => /练习/.test(n)) ?? '课堂练习')
  const summarySection = has('课堂总结') ? '课堂总结' : (sectionNames.find((n) => /总结/.test(n)) ?? '课堂总结')

  return [
    { id: newId(), type: 'title', text: projectTitle.trim() || '本节课题' },
    ...createTrialStudentGuide(icon),
    ...createCourseSignificance(icon),
    section(knowledgeSection, icon),
    createKnowledge({ title: '【知识点一】……', content: [para('……')] }),
    section(exampleSection, icon, { restartNumbering: true }),
    section(practiceSection, icon, { restartNumbering: true }),
    section(summarySection, icon),
    {
      id: newId(),
      type: 'paragraph',
      content: [
        {
          inlines: [{ type: 'text', text: '本节课主要讲了……，其中重点为：……。希望同学们课下多复习、多整理知识点，并完成回家作业。' }],
          format: { firstLineChars: 2 }
        }
      ]
    }
  ]
}

export { SECTION_ICON_HEIGHT_EMU }
