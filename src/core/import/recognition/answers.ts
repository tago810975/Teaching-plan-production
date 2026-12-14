import type { CompositeBlock, Question } from '../../model/types'
import type { ReadParagraph } from '../docx-reader'
import {
  type Role,
  ANSWER_LABEL,
  ANALYSIS_LABEL,
  KNOWLEDGE_LABEL,
  KEY_LABEL,
  DIFFICULT_LABEL,
  ORIGIN_LABEL,
  SUB_QUESTION
} from './rules'
import { withFormat, isImageOnly, imageInline, stripPrefix, clean } from './text'
import type { QuestionState } from './question'

export function readTeacherContent(
  cur: QuestionState,
  para: ReadParagraph,
  role: Role | undefined,
  text: string,
  comp: CompositeBlock | null,
  sharedAnswer: boolean,
  hasLaterAnswerStop: () => boolean
): 'shared' | 'handled' | 'body' {
  const { q } = cur
  const teacherRole =
    role === 'answer' || ANSWER_LABEL.test(text)
      ? 'answer'
      : role === 'knowledge' || KNOWLEDGE_LABEL.test(text)
        ? 'knowledge'
        : role === 'keyPoint' || KEY_LABEL.test(text)
          ? 'keyPoint'
          : role === 'difficultPoint' || DIFFICULT_LABEL.test(text)
            ? 'difficultPoint'
            : ORIGIN_LABEL.test(text)
              ? 'origin'
              : role === 'analysis' || ANALYSIS_LABEL.test(text)
                ? 'analysis'
                : null

  // 综合题中一次写出多道小题答案的，归综合题共用（其后的详解也一并归入；【来源】记到综合题 origin）
  if (comp !== null && (sharedAnswer || (teacherRole === 'answer' && isSharedAnswer(text)))) {
    cur.stage = 'teacher'
    if (teacherRole === 'answer') comp.answer.push(clean(stripPrefix(para.inlines, ANSWER_LABEL)))
    else if (teacherRole === 'origin') comp.origin = joinPoint(comp.origin, text.replace(ORIGIN_LABEL, ''))
    else {
      const p = withFormat(clean(para.inlines), para)
      if (p.inlines.length > 0) comp.analysis.push(p)
      for (const img of para.floating) comp.analysis.push({ inlines: [imageInline(img)] })
    }
    return 'shared'
  }

  if (teacherRole !== null) {
    if (teacherRole === 'answer') cur.stage = 'answer'
    else if (teacherRole !== 'origin' || cur.stage === 'answer') cur.stage = 'teacher'
    switch (teacherRole) {
      case 'answer':
        q.answer.push(clean(stripPrefix(para.inlines, ANSWER_LABEL)))
        break
      case 'knowledge':
        q.knowledgePoints.push(...splitPoints(text.replace(KNOWLEDGE_LABEL, '')))
        break
      case 'keyPoint':
        q.keyPoint = joinPoint(q.keyPoint, text.replace(KEY_LABEL, ''))
        break
      case 'difficultPoint':
        q.difficultPoint = joinPoint(q.difficultPoint, text.replace(DIFFICULT_LABEL, ''))
        break
      case 'origin':
        q.origin = joinPoint(q.origin, text.replace(ORIGIN_LABEL, ''))
        break
      case 'analysis':
        pushAnalysis(q, para)
        break
    }
    return 'handled'
  }

  if (cur.stage === 'answer') {
    const hasLaterTag = hasLaterAnswerStop()
    if (hasLaterTag || SUB_QUESTION.test(text) || isImageOnly(para)) {
      if (isImageOnly(para)) {
        for (const i of para.inlines) {
          if (i.type !== 'image') continue
          ;(q.answerFigures ??= []).push({
            assetId: i.assetId,
            widthEmu: i.widthEmu,
            heightEmu: i.heightEmu,
            placement: 'below',
            anchorParagraph: Math.max(0, q.answer.length - 1)
          })
        }
      } else {
        const rp = withFormat(clean(para.inlines), para)
        if (rp.inlines.length > 0) q.answer.push(rp)
      }
      return 'handled'
    }
    cur.stage = 'teacher'
  }

  if (cur.stage === 'teacher') {
    // 答案之后的其他内容都归入详解
    pushAnalysis(q, para)
    return 'handled'
  }
  return 'body'
}

function pushAnalysis(q: Question, para: ReadParagraph): void {
  const p = withFormat(clean(para.inlines), para)
  if (p.inlines.length > 0) q.analysis.push(p)
  for (const img of para.floating) q.analysis.push({ inlines: [imageInline(img)] })
}

/** 答案中出现两个以上的题号（如“1.横波 2. 1.8 3.A”）：综合题的共用答案 */
function isSharedAnswer(text: string): boolean {
  // 题号前可以是行首、空白或“】”（组卷网写作“【答案】42．C 43．…”）；“1.8”这样的小数不算
  return (text.match(/(^|[\s　】])\d{1,2}\s*[.．、](?!\d)/g) ?? []).length >= 2
}

function splitPoints(text: string): string[] {
  return text
    .split(/[；;]/)
    .map((s) => s.trim())
    .filter(Boolean)
}

function joinPoint(existing: string | undefined, text: string): string {
  const t = text.trim()
  return existing === undefined || existing === '' ? t : `${existing}；${t}`
}
