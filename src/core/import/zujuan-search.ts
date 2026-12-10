/**
 * 组卷网搜题与 Word 解析回填：
 * - 为反重力 / WorkBuddy 浏览器操作提供搜题关键词与严格匹配规则（选择题选项乱序视作原题、
 *   搜不到原题可用题干相同选项略异题替代、留意综合题小题、登录/验证码交由用户手动处理）；
 * - 将从组卷网试题篮导出的 Word 解析精准回填到当前教学案对应题目（保持原有课时结构与顺序）。
 */
import { createEmptyProject } from '../model/factory'
import { collectAssetRefs } from '../project-file/codec'
import { distributeAnswers } from '../model/composite-answers'
import type { Asset, Block, ChoiceOption, Question, QuestionFigure, RichText } from '../model/types'
import { collectDocumentQuestions, isRichTextEmpty, richToPromptText } from './ai-analysis'

export type SearchMatchStatus = 'exact' | 'similar' | 'composite' | 'not-found'
export type BackfillMatchKind = 'exact' | 'similar' | 'composite'

export const ZUJUAN_SEARCH_GUIDE = `请操作浏览器前往 https://zujuan.xkw.com/ 逐题检索下面列出的题目，将匹配题目加入“试题篮”，并每完成一题立即调用 report_search_result 上报结果。

【安全与登录规则（必须严格遵守）】
- 如果页面要求登录、扫码、短信验证，或出现任何图形/滑块/人机验证码，必须立即暂停并明确提示用户自己在浏览器中手动完成验证或登录，不得尝试任何绕过手段；用户完成后再继续。

【选题匹配规则】
1. 原题（status: "exact"）：
   - 题干实质一致且选项一致，直接加入试题篮。
   - 注意：选择题四个选项（A/B/C/D）的排列顺序不同时，仍当作原题，直接加入试题篮并上报 exact。
2. 相似题替代（status: "similar"）：
   - 若选择题搜不到选项完全一致的原题，可用“题干相同（或核心表述一致）、选项略有区别”的题目加入试题篮代替，并在 note 中简短说明选项差异。
3. 综合题中的小题（status: "composite"）：
   - 部分题目在组卷网上可能以“材料题 / 实验题 / 综合题的某一小题”形式存在。搜不到独立原题时，注意查看相关综合题/材料题并展开查看其小题；命中后加入对应综合题并上报 composite（在 note 中写明命中第几小题）。
4. 未找到（status: "not-found"）：
   - 去掉公式、括号、数值等用短关键词检索 2～3 次仍无合适结果时上报 not-found，不要硬塞无关题。

【全部结束后】
- 提醒用户在组卷网点击“试题篮 → 下载试卷”（注意勾选【答案】与【解析】），导出为 .docx 后回到“教学案制作”软件点“从组卷网 Word 回填解析…”。`

const MATH_TOKEN = /\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\$(?:\\\$|[^$])+?\$|\\\([\s\S]+?\\\)/g
const BOILERPLATE_PREFIX = /^\s*(?:\d{1,3}\s*[．.、]|（\s*\d{1,2}\s*）|\(\s*\d{1,2}\s*\)|【\s*(?:例\s*\d+|单选|多选|不定项|原创|改编)\s*】|[（(]\s*(?:单选|多选|不定项选择|多选题|单选题)\s*[）)])\s*/g
const LEAD_PHRASE = /^(?:如图所示|如图[甲乙丙丁ab]所示|关于.*?下列说法正确的是|下列说法中?正确的是|下列判断正确的是)[，,：:\s]*/

/** 从题干生成适合在组卷网搜索框检索的 12–26 字高区分度关键词 */
export function buildSearchKeywords(stemText: string, origin?: string): string {
  const cleaned = stemText
    .replace(MATH_TOKEN, ' ')
    .replace(/\[(?:图|公式|表格)\]/g, ' ')
    .replace(/[_＿]{2,}/g, ' ')
    .replace(/[（(]\s*[）)]/g, ' ')
    .replace(BOILERPLATE_PREFIX, '')
    .replace(/\s+/g, ' ')
    .trim()

  // 尽量跳过“如图所示，”这类泛化开头，取有物理实体和情境的片段
  const strippedLead = cleaned.replace(LEAD_PHRASE, '').trim()
  const base = [...strippedLead].length >= 10 ? strippedLead : cleaned

  const segments = base
    .split(/[。！？；，,；;]/g)
    .map((s) => s.trim())
    .filter((s) => [...s].length >= 6)

  let picked = segments.find((s) => [...s].length >= 10) ?? segments[0] ?? base
  if ([...picked].length < 12 && segments.length > 1) {
    picked = segments.slice(0, 2).join(' ')
  }
  const chars = [...picked.replace(/\s+/g, ' ').trim()]
  const phrase = chars.length > 26 ? chars.slice(0, 26).join('') : chars.join('')
  if (phrase !== '') return phrase
  return origin !== undefined && origin.trim() !== '' ? origin.trim().slice(0, 24) : stemText.slice(0, 24).trim()
}

export function formatSearchClipboardPrompt(
  items: ReadonlyArray<{ id: string; label: string; keywords: string; stem: string; options?: string[]; origin?: string }>
): string {
  const list = items
    .map((it, idx) => {
      const opts = it.options !== undefined && it.options.length > 0 ? `\n选项：${it.options.join(' / ')}` : ''
      const org = it.origin !== undefined ? `\n来源：${it.origin}` : ''
      return `${idx + 1}. 【${it.label}】(id: ${it.id})\n推荐搜索词：${it.keywords}\n题干：${it.stem}${opts}${org}`
    })
    .join('\n\n')
  return `${ZUJUAN_SEARCH_GUIDE}\n\n共 ${items.length} 道待搜题目：\n\n${list}`
}

// ---------- 文本相似度与组卷网 Word 回填匹配 ----------

function normalizeForMatch(raw: string): string {
  return raw
    .replace(/[\s\u3000]+/g, '')
    .replace(/[，。；：？！、,.?!;:'"“”‘’（）()【】\[\]{}<>《》—–-]/g, '')
    .replace(/\[(?:图|公式|表格)\]/g, '')
    .replace(/[_＿]/g, '')
    .replace(/\$/g, '')
    .replace(/\\[A-Za-z]+/g, '')
    .toLowerCase()
}

function normalizeStem(q: Question): string {
  let plain = richToPromptText(q.stem)
  plain = plain.replace(/^\s*\d{1,3}\s*[．.、]\s*/, '').replace(/[（(]\s*(?:单选|多选|不定项)\s*[）)]/g, '')
  return normalizeForMatch(plain)
}

function normalizeFull(q: Question): string {
  const sub = q.subQuestions
    .map((s) => richToPromptText(s.content) + (s.options ?? []).map((o) => richToPromptText(o.content)).join(''))
    .join('')
  return normalizeStem(q) + normalizeForMatch(sub)
}

function bigrams(s: string): Map<string, number> {
  const chars = [...s]
  const map = new Map<string, number>()
  if (chars.length === 0) return map
  if (chars.length === 1) {
    map.set(chars[0]!, 1)
    return map
  }
  for (let i = 0; i < chars.length - 1; i++) {
    const bg = chars[i]! + chars[i + 1]!
    map.set(bg, (map.get(bg) ?? 0) + 1)
  }
  return map
}

function diceSimilarity(a: string, b: string): number {
  if (a === '' || b === '') return 0
  if (a === b) return 1
  if (a.length >= 8 && b.length >= 8 && (a.includes(b) || b.includes(a))) {
    const shorter = Math.min(a.length, b.length)
    const longer = Math.max(a.length, b.length)
    if (shorter / longer >= 0.72) return 0.92
  }
  const ma = bigrams(a)
  const mb = bigrams(b)
  let totalA = 0
  let totalB = 0
  for (const v of ma.values()) totalA += v
  for (const v of mb.values()) totalB += v
  if (totalA === 0 || totalB === 0) return 0
  let inter = 0
  for (const [k, ca] of ma) {
    const cb = mb.get(k)
    if (cb !== undefined) inter += Math.min(ca, cb)
  }
  return (2 * inter) / (totalA + totalB)
}

/** 忽略 A/B/C/D 选项顺序的集合相似度：4 个选项乱序排列仍接近 1.0 */
function optionSetSimilarity(optsA: readonly ChoiceOption[], optsB: readonly ChoiceOption[]): number {
  const textsA = optsA.map((o) => normalizeForMatch(richToPromptText(o.content))).filter((t) => t !== '')
  const textsB = optsB.map((o) => normalizeForMatch(richToPromptText(o.content))).filter((t) => t !== '')
  if (textsA.length === 0 || textsB.length === 0) return 0

  const pairs: Array<{ i: number; j: number; sim: number }> = []
  for (let i = 0; i < textsA.length; i++) {
    for (let j = 0; j < textsB.length; j++) {
      pairs.push({ i, j, sim: diceSimilarity(textsA[i]!, textsB[j]!) })
    }
  }
  pairs.sort((x, y) => y.sim - x.sim)
  const usedA = new Set<number>()
  const usedB = new Set<number>()
  let sum = 0
  let matched = 0
  for (const p of pairs) {
    if (usedA.has(p.i) || usedB.has(p.j)) continue
    usedA.add(p.i)
    usedB.add(p.j)
    sum += p.sim
    matched += 1
  }
  const denom = Math.max(textsA.length, textsB.length)
  return denom === 0 ? 0 : sum / denom
}

interface CandidateEntry {
  key: string
  fromComposite: boolean
  compositeTitle?: string
  compositeBackgroundNorm: string
  question: Question
  analysis: RichText
  analysisFigures?: QuestionFigure[]
  answer: RichText
  answerFigures?: QuestionFigure[]
  origin?: string
  knowledgePoints?: string[]
  note?: string
}

function collectCandidates(importedBlocks: readonly Block[]): CandidateEntry[] {
  const out: CandidateEntry[] = []
  const hasPayload = (q: Question, compAnalysis?: RichText, compOrigin?: string, compKps?: string[]): boolean =>
    !isRichTextEmpty(q.analysis) ||
    !isRichTextEmpty(compAnalysis) ||
    !isRichTextEmpty(q.answer) ||
    (q.origin ?? compOrigin ?? '').trim() !== '' ||
    q.knowledgePoints.length > 0 ||
    (compKps?.length ?? 0) > 0

  for (const b of importedBlocks) {
    if (b.type === 'question') {
      if (!hasPayload(b.question)) continue
      out.push({
        key: `q:${b.id}`,
        fromComposite: false,
        compositeBackgroundNorm: '',
        question: b.question,
        analysis: b.question.analysis,
        ...(b.question.analysisFigures !== undefined ? { analysisFigures: b.question.analysisFigures } : {}),
        answer: b.question.answer,
        ...(b.question.answerFigures !== undefined ? { answerFigures: b.question.answerFigures } : {}),
        ...(b.question.origin !== undefined && b.question.origin.trim() !== '' ? { origin: b.question.origin.trim() } : {}),
        ...(b.question.knowledgePoints.length > 0 ? { knowledgePoints: b.question.knowledgePoints } : {})
      })
    } else if (b.type === 'composite') {
      const distributed = distributeAnswers(b).composite
      const bgNorm = normalizeForMatch(richToPromptText(b.background))
      for (const item of distributed.items) {
        const q = item.question
        if (!hasPayload(q, distributed.analysis, b.origin, b.knowledgePoints)) continue
        const useSharedAna = isRichTextEmpty(q.analysis) && !isRichTextEmpty(distributed.analysis)
        const analysis = useSharedAna ? distributed.analysis : q.analysis
        const analysisFigures = useSharedAna ? distributed.analysisFigures : q.analysisFigures
        const origin = (q.origin ?? b.origin ?? '').trim()
        const kps = q.knowledgePoints.length > 0 ? q.knowledgePoints : (b.knowledgePoints ?? [])
        out.push({
          key: `c:${b.id}:${item.id}`,
          fromComposite: true,
          compositeTitle: b.title.trim() !== '' ? b.title.trim() : '综合题',
          compositeBackgroundNorm: bgNorm,
          question: q,
          analysis,
          ...(analysisFigures !== undefined ? { analysisFigures } : {}),
          answer: q.answer,
          ...(q.answerFigures !== undefined ? { answerFigures: q.answerFigures } : {}),
          ...(origin !== '' ? { origin } : {}),
          ...(kps.length > 0 ? { knowledgePoints: kps } : {}),
          ...(useSharedAna ? { note: '来自综合题共用解析' } : {})
        })
      }
    }
  }
  return out
}

function pickUsedAssets(
  analysis: RichText,
  analysisFigures: readonly QuestionFigure[] | undefined,
  answer: RichText | undefined,
  answerFigures: readonly QuestionFigure[] | undefined,
  allAssets: Record<string, Asset>
): Record<string, Asset> {
  const probeBlock: Block = {
    id: 'probe',
    type: 'question',
    question: {
      id: 'probe-q',
      kind: 'solve',
      stem: [],
      figures: [],
      options: [],
      subQuestions: [],
      answer: answer ?? [],
      knowledgePoints: [],
      analysis,
      ...(analysisFigures !== undefined && analysisFigures.length > 0 ? { analysisFigures: [...analysisFigures] } : {}),
      ...(answerFigures !== undefined && answerFigures.length > 0 ? { answerFigures: [...answerFigures] } : {}),
      layout: { studentSpaceLines: 0, teacherSpaceLines: 0, optionColumns: 'auto', keepTogether: 'auto', pageBreakBefore: false }
    }
  }
  const refs = collectAssetRefs({ ...createEmptyProject(), blocks: [probeBlock] })
  const picked: Record<string, Asset> = {}
  for (const id of refs) {
    const asset = allAssets[id]
    if (asset !== undefined) picked[id] = asset
  }
  return picked
}

export interface BackfillMatch {
  targetBlockId: string
  targetLabel: string
  matchKind: BackfillMatchKind
  score: number
  matchedTitle: string
  analysis: RichText
  analysisFigures?: QuestionFigure[]
  origin?: string
  knowledgePoints?: string[]
  /** 仅当原题缺答案、导入题有答案时才提供 */
  answer?: RichText
  answerFigures?: QuestionFigure[]
  assets: Record<string, Asset>
  targetHadAnalysis: boolean
  note?: string
}

/**
 * 把组卷网下载 Word 解析后的 blocks 匹配回当前教学案的各道题目：
 * - 选择题忽略 A/B/C/D 选项顺序（乱序仍判定为 exact 原题）
 * - 题干相同但选项略有变化判定为 similar（相似替代）
 * - 组卷网文档中位于综合题/材料题内的小题先按题号拆分共用解析并继承来源，命中后判定为 composite
 */
export function matchZujuanBackfill(
  targetBlocks: readonly Block[],
  questionNumbers: ReadonlyMap<string, string>,
  importedBlocks: readonly Block[],
  importedAssets: Record<string, Asset>
): BackfillMatch[] {
  const targets = collectDocumentQuestions(targetBlocks, questionNumbers)
  const candidates = collectCandidates(importedBlocks)
  if (targets.length === 0 || candidates.length === 0) return []

  const scoredPairs: Array<{
    targetIdx: number
    candIdx: number
    matchKind: BackfillMatchKind
    score: number
    note?: string
  }> = []

  for (let ti = 0; ti < targets.length; ti++) {
    const t = targets[ti]!
    const tStem = normalizeStem(t.question)
    const tFull = normalizeFull(t.question)
    const tBg = t.compositeBackground !== undefined ? normalizeForMatch(richToPromptText(t.compositeBackground)) : ''
    const tWithBg = tBg !== '' ? tBg + tStem : tStem

    for (let ci = 0; ci < candidates.length; ci++) {
      const c = candidates[ci]!
      const cStem = normalizeStem(c.question)
      const cFull = normalizeFull(c.question)
      const cWithBg = c.compositeBackgroundNorm !== '' ? c.compositeBackgroundNorm + cStem : cStem

      const stemSim = Math.max(diceSimilarity(tStem, cStem), diceSimilarity(tWithBg, cWithBg))
      let matchKind: BackfillMatchKind | null = null
      let score = 0
      let note = c.note

      if (t.question.options.length >= 2 && c.question.options.length >= 2) {
        const optSim = optionSetSimilarity(t.question.options, c.question.options)
        if (stemSim >= 0.72 && optSim >= 0.78) {
          matchKind = c.fromComposite ? 'composite' : 'exact'
          score = 0.55 * stemSim + 0.45 * optSim
        } else if (stemSim >= 0.72 && optSim >= 0.30) {
          matchKind = c.fromComposite ? 'composite' : 'similar'
          score = 0.70 * stemSim + 0.30 * optSim
          note = note ?? '题干相同、选项略有区别，请核对'
        } else if (stemSim >= 0.86) {
          matchKind = c.fromComposite ? 'composite' : 'similar'
          score = 0.75 * stemSim + 0.25 * optSim
          note = note ?? '题干高度一致，请核对选项差异'
        }
      } else {
        const fullSim = Math.max(stemSim, diceSimilarity(tFull, cFull))
        if (fullSim >= 0.68) {
          matchKind = c.fromComposite ? 'composite' : fullSim >= 0.82 ? 'exact' : 'similar'
          score = fullSim
        }
      }

      if (matchKind !== null) {
        scoredPairs.push({
          targetIdx: ti,
          candIdx: ci,
          matchKind,
          score,
          ...(note !== undefined ? { note } : {})
        })
      }
    }
  }

  // 高分优先 1 对 1 分配（保证每道原题与每道候选只最佳匹配一次）
  scoredPairs.sort((a, b) => b.score - a.score)
  const usedTargets = new Set<number>()
  const usedCands = new Set<number>()
  const chosen: Array<BackfillMatch & { order: number }> = []

  for (const p of scoredPairs) {
    if (usedTargets.has(p.targetIdx) || usedCands.has(p.candIdx)) continue
    usedTargets.add(p.targetIdx)
    usedCands.add(p.candIdx)

    const t = targets[p.targetIdx]!
    const c = candidates[p.candIdx]!
    const provideAnswer = !t.hasAnswer && !isRichTextEmpty(c.answer) ? c.answer : undefined
    const provideAnswerFigs = provideAnswer !== undefined ? c.answerFigures : undefined
    const assets = pickUsedAssets(c.analysis, c.analysisFigures, provideAnswer, provideAnswerFigs, importedAssets)
    const matchedTitle =
      (c.fromComposite ? `[${c.compositeTitle}] ` : '') +
      (richToPromptText(c.question.stem).replace(/\s+/g, ' ').trim().slice(0, 46) || '（无题干文字）')

    chosen.push({
      order: p.targetIdx,
      targetBlockId: t.blockId,
      targetLabel: t.label,
      matchKind: p.matchKind,
      score: p.score,
      matchedTitle,
      analysis: c.analysis,
      ...(c.analysisFigures !== undefined && c.analysisFigures.length > 0 ? { analysisFigures: c.analysisFigures } : {}),
      ...(c.origin !== undefined ? { origin: c.origin } : {}),
      ...(c.knowledgePoints !== undefined && c.knowledgePoints.length > 0 ? { knowledgePoints: c.knowledgePoints } : {}),
      ...(provideAnswer !== undefined ? { answer: provideAnswer } : {}),
      ...(provideAnswerFigs !== undefined && provideAnswerFigs.length > 0 ? { answerFigures: provideAnswerFigs } : {}),
      assets,
      targetHadAnalysis: t.hasAnalysis,
      ...(p.note !== undefined ? { note: p.note } : {})
    })
  }

  chosen.sort((a, b) => a.order - b.order)
  return chosen.map(({ order: _o, ...rest }) => rest)
}
