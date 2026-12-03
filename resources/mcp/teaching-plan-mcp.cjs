#!/usr/bin/env node
/**
 * 教学案制作 —— WorkBuddy 连接器（MCP 服务，stdio；不依赖任何第三方库，由 WorkBuddy 自带的 Node 运行）。
 *
 * 由教学案制作的“设置 → 连接 WorkBuddy”写入 ~/.workbuddy/mcp.json，并复制到用户数据目录（本文件）。
 * 它把 3 个工具的调用转给正在运行的教学案制作（本机 HTTP 服务，连接信息在环境变量 TEACHING_PLAN_BRIDGE 指向的文件中）：
 *   get_pending_images —— 取老师在“从图片导入”中交出的题目图片与转写格式说明
 *   check_questions    —— 检查转写结果（题数、无法转换的公式、插图编号对不上等），AI 据此修正
 *   submit_questions   —— 提交，结果出现在教学案制作的“从图片导入”窗口中，由老师确认后导入
 */
'use strict'
const fs = require('fs')
const http = require('http')
const readline = require('readline')

const INFO = process.env.TEACHING_PLAN_BRIDGE || process.argv[2] || ''
const VERSION = '1.0.0'

const send = (msg) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n')

/** 调用教学案制作的本机服务 */
function call(path, body) {
  return new Promise((resolve, reject) => {
    let info
    try {
      info = JSON.parse(fs.readFileSync(INFO, 'utf8'))
    } catch {
      reject(new Error('not-running'))
      return
    }
    const data = Buffer.from(JSON.stringify(body || {}), 'utf8')
    const req = http.request(
      { host: '127.0.0.1', port: info.port, path, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': data.length, 'x-teaching-plan-token': info.token }, timeout: 20000 },
      (res) => {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
          } catch (e) {
            reject(e)
          }
        })
      }
    )
    req.on('error', () => reject(new Error('not-running')))
    req.on('timeout', () => req.destroy(new Error('not-running')))
    req.end(data)
  })
}

const NOT_RUNNING =
  '教学案制作没有在运行。请让用户先打开“教学案制作”，在对应窗口中发起任务（导入图片、批量重绘、组卷网搜题或 AI 补写解析）后再重试。'
const NO_TASK = '教学案制作里现在没有等待识别的图片。请让用户在教学案制作的“导入题目 → 图片”窗口中放入图片，点“交给 AI 识别”，然后再说“导入题目”。'

const textContent = (text) => ({ content: [{ type: 'text', text }] })
const NO_REDRAW = '教学案制作里现在没有等待重绘的插图。请用户在“从图片导入”或“批量处理插图”中选好插图并点“让 AI 重绘”，然后再说“重绘插图”。'
const NO_SEARCH = '教学案制作里现在没有等待去组卷网搜题的任务。请先在软件大纲上方打开“组卷网搜题 / 回填…”，勾选题目并点“交给 AI 组卷网搜题”。'
const NO_ANALYSIS = '教学案制作里现在没有等待补写解析的题目。请先在软件大纲上方打开“AI 补写解析…”，勾选题目并点“交给 AI 补写解析”。'

function describeCheck(r) {
  const head =
    r.knowledgeCount !== undefined
      ? `识别到 ${r.knowledgeCount} 个知识点${r.questionCount > 0 ? `、${r.questionCount} 道题` : ''}`
      : r.questionCount > 0
        ? `识别到 ${r.questionCount} 道题`
        : '没有识别到题目（题目要以“1．”这样的题号开头）'
  return r.issues && r.issues.length > 0 ? `${head}。需要修正的问题：\n${r.issues.map((i) => `- ${i}`).join('\n')}` : `${head}，没有发现问题。`
}

const TOOLS = [
  {
    name: 'get_pending_images',
    description:
      '取出“教学案制作”软件中老师交给你识别的题目或知识点图片，以及转写格式说明。当用户说“导入题目”“导入知识点”“识别题目图片”“教学案导入”等时先调用本工具，' +
      '然后按格式说明逐字转写图片，再调用 check_questions 检查、submit_questions 提交。',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'check_questions',
    description: '检查题目图片的转写结果：返回识别到几道题，以及无法转换的公式、插图编号对不上、格式不对等问题。有问题就修正后再检查，没有问题再提交。',
    inputSchema: { type: 'object', properties: { text: { type: 'string', description: '完整的转写文字（按格式说明，不要用代码块包起来）' } }, required: ['text'] }
  },
  {
    name: 'get_figures_to_redraw',
    description:
      '取出“教学案制作”软件中老师交给你重绘为 SVG 的插图，以及重绘说明（忠实还原、统一配色）。当用户说“重绘插图”“把图画成 SVG”等时先调用本工具，' +
      '然后逐张画好，分别调用 submit_svg 提交。',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'submit_svg',
    description: '提交一张重绘好的插图（SVG）。软件会检查，有问题会说明原因，请修正后重新提交这一张。',
    inputSchema: {
      type: 'object',
      properties: {
        figure: { type: 'number', description: '插图编号（get_figures_to_redraw 中的“图N”的 N）' },
        svg: { type: 'string', description: '完整的 <svg>…</svg>（不要用代码块包起来）' }
      },
      required: ['figure', 'svg']
    }
  },
  {
    name: 'submit_questions',
    description: '把检查无误的转写结果交给“教学案制作”软件。提交后告诉用户回到教学案制作检查并导入。',
    inputSchema: { type: 'object', properties: { text: { type: 'string', description: '完整的转写文字（不要用代码块包起来）' } }, required: ['text'] }
  },
  {
    name: 'get_questions_to_search',
    description:
      '取得老师在“教学案制作”软件中提交的待去组卷网（zujuan.xkw.com）搜索并加入试题篮的题目列表及选题匹配规则' +
      '（包含选择题选项乱序视作原题、相似选项替代、综合题小题检查，以及遇登录/验证码暂停由用户手工处理的规则）。',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'report_search_result',
    description: '每在组卷网搜索并处理完一题，立即向“教学案制作”软件汇报该题的匹配结果与是否加入试题篮。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'get_questions_to_search 返回的题目 id' },
        status: {
          type: 'string',
          enum: ['exact', 'similar', 'composite', 'not-found'],
          description: 'exact=原题（含选择题选项顺序不同）；similar=题干相同选项略异替代；composite=在综合题小题中命中；not-found=未找到'
        },
        note: { type: 'string', description: '可选备注（如选项差异说明、或命中综合题第几小题）' },
        sourceTitle: { type: 'string', description: '可选，组卷网上命中的来源/试卷名称' }
      },
      required: ['id', 'status']
    }
  },
  {
    name: 'get_questions_for_analysis',
    description: '取得老师在“教学案制作”软件中提交的待 AI 补写解析的题目（含题干、选项、小问、已有标准答案与附图）以及写作/公式规范。',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'submit_question_analysis',
    description: '为单道题目提交补写的【解析】（严禁篡改原标准答案，公式使用 $LaTeX$；若原题缺答案可同时填 answer）。软件会校验 LaTeX 公式。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'get_questions_for_analysis 返回的题目 id' },
        analysis: { type: 'string', description: '以【解析】开头的详细解析文本（公式用 $...$，不要用代码块包起来）' },
        answer: { type: 'string', description: '可选，仅原题没有给出标准答案时填写' }
      },
      required: ['id', 'analysis']
    }
  }
]

async function runTool(name, args) {
  try {
    if (name === 'get_pending_images') {
      const r = await call('/pending', {})
      if (!r.task) return textContent(NO_TASK)
      const t = r.task
      const steps =
        `\n\n【本次任务】共 ${t.images.length} 张图片（按下面的顺序转写，接着编号）。` +
        (t.figureCount > 0 ? `软件已在图片中框出 ${t.figureCount} 张插图，请按阅读顺序（图片顺序，同一张图先上后下、先左后右）写 [图1]～[图${t.figureCount}]。` : '') +
        '\n【完成后】通过工具提交时不要用代码块包起来。先调用 check_questions 检查，按返回的问题修正后再检查；没有问题时调用 submit_questions 提交。' +
        '转写全文不必在对话中显示，提交后简短告诉用户识别了几道题、请回到教学案制作检查后导入。'
      return {
        content: [{ type: 'text', text: r.guide + steps }, ...t.images.map((img) => ({ type: 'image', data: img.data, mimeType: img.mime }))]
      }
    }
    if (name === 'get_figures_to_redraw') {
      const r = await call('/redraw/pending', {})
      if (!r.task) return textContent(NO_REDRAW)
      const t = r.task
      const head =
        r.guide +
        `\n\n【本次任务】共 ${t.figures.length} 张插图：${t.figures.map((f) => `图${f.n}`).join('、')}。` +
        '每张画好后调用 submit_svg 提交（figure 为图号，svg 为完整的 SVG），一张一张地交；返回有问题就修正后重交这一张。' +
        '全部交完后简短告诉用户：已重绘几张，请回到教学案制作与原图逐张核对后再导入。SVG 全文不必在对话中显示。'
      const content = [{ type: 'text', text: head }]
      for (const f of t.figures) {
        const arrow = f.arrowWidth && f.arrowHeight ? `、箭头 ${f.arrowWidth}×${f.arrowHeight}` : ''
        const sizes = f.fontSize ? `；viewBox 宽 600 时字号 ${f.fontSize}、主线宽 ${f.stroke}、细线宽 ${f.thin}${arrow}` : ''
        content.push({ type: 'text', text: `图${f.n}（原图 ${f.width}×${f.height} 像素，宽高比 ${(f.width / f.height).toFixed(2)}${sizes}）：` })
        content.push({ type: 'image', data: f.data, mimeType: f.mime })
      }
      return { content }
    }
    if (name === 'submit_svg') {
      const figure = Number(args && args.figure)
      const r = await call('/redraw/submit', { figure, svg: String((args && args.svg) || '') })
      if (r.reason === 'no-task') return textContent(NO_REDRAW)
      const rest = r.remaining && r.remaining.length > 0 ? `还差：${r.remaining.map((n) => `图${n}`).join('、')}。` : '全部插图都已交齐。'
      if (!r.ok) return textContent(`图${figure} 没有收下：\n${r.issues.map((i) => `- ${i}`).join('\n')}\n请修正后重新提交这一张。${rest}`)
      return textContent(`图${figure} 已收到${r.issues.length > 0 ? `（${r.issues.join('；')}）` : ''}。${rest}`)
    }
    if (name === 'check_questions') {
      const r = await call('/check', { text: String((args && args.text) || '') })
      return textContent(describeCheck(r))
    }
    if (name === 'submit_questions') {
      const r = await call('/submit', { text: String((args && args.text) || '') })
      if (!r.ok) return textContent(NO_TASK)
      return textContent(`已交给教学案制作：${describeCheck(r)}\n请告诉用户回到教学案制作的“从图片导入”窗口检查结果和插图，然后点“导入”。`)
    }
    if (name === 'get_questions_to_search') {
      const r = await call('/search/pending', {})
      if (!r.task) return textContent(NO_SEARCH)
      const t = r.task
      const list = t.questions
        .map((q, idx) => {
          const lines = [`--- 第 ${idx + 1} 项 | id: ${q.id} | ${q.label} ---`]
          lines.push(`推荐搜索词：${q.keywords}`)
          if (q.isChoice) lines.push('题型：选择题（选项顺序不同仍视作原题；搜不到可用题干相同选项略异题代替）')
          if (q.isCompositeItem) lines.push('说明：该题在原教案中属于材料/综合题小题，也请留意组卷网的综合题/材料题')
          lines.push(`题干：${q.stem}`)
          if (q.options && q.options.length > 0) lines.push(`选项：${q.options.join(' / ')}`)
          if (q.answer) lines.push(`参考答案：${q.answer}`)
          if (q.origin) lines.push(`参考来源：${q.origin}`)
          return lines.join('\n')
        })
        .join('\n\n')
      return textContent(
        `${r.guide}\n\n【本次任务】教学案《${t.docTitle || '未命名'}》，共 ${t.totalCount} 题（已完成 ${t.reportedCount} 题，剩余 ${t.questions.length} 题）：\n\n${list}`
      )
    }
    if (name === 'report_search_result') {
      const id = String((args && args.id) || '')
      const status = String((args && args.status) || '')
      const r = await call('/search/report', {
        id,
        status,
        note: args && args.note !== undefined ? String(args.note) : '',
        sourceTitle: args && args.sourceTitle !== undefined ? String(args.sourceTitle) : ''
      })
      if (r.reason === 'no-task') return textContent(NO_SEARCH)
      if (!r.ok) return textContent(`上报失败：${r.error || '参数无效'}`)
      const left = Array.isArray(r.remaining) ? r.remaining : []
      return textContent(
        left.length > 0
          ? `已记录题目 ${id}（${status}）。还剩 ${left.length} 题待处理。`
          : `已记录题目 ${id}（${status}）。全部题目均已处理完毕！请提醒用户在组卷网打开“试题篮 → 下载试卷（勾选答案与解析，导出 Word）”，然后回到“教学案制作”软件点“从组卷网 Word 回填解析…”。`
      )
    }
    if (name === 'get_questions_for_analysis') {
      const r = await call('/analysis/pending', {})
      if (!r.task) return textContent(NO_ANALYSIS)
      const t = r.task
      const content = [
        {
          type: 'text',
          text: `${r.guide}\n\n【本次任务】教学案《${t.docTitle || '未命名'}》，共 ${t.totalCount} 题（已提交 ${t.receivedCount} 题，剩余 ${t.questions.length} 题）。请逐题调用 submit_question_analysis 提交。`
        }
      ]
      for (const q of t.questions) {
        content.push({ type: 'text', text: `\n=== 题目 id: ${q.id}（${q.label}） ===\n${q.promptText}` })
        if (Array.isArray(q.images)) {
          for (const img of q.images) {
            content.push({ type: 'image', data: img.data, mimeType: img.mime })
          }
        }
      }
      return { content }
    }
    if (name === 'submit_question_analysis') {
      const id = String((args && args.id) || '')
      const analysis = String((args && args.analysis) || '')
      const payload = { id, analysis }
      if (args && typeof args.answer === 'string' && args.answer.trim() !== '') payload.answer = args.answer
      const r = await call('/analysis/submit', payload)
      if (r.reason === 'no-task') return textContent(NO_ANALYSIS)
      const left = Array.isArray(r.remaining) ? r.remaining : []
      if (!r.ok) {
        return textContent(
          `题目 ${id} 的解析未通过检查，请修正后重新提交该题：\n${(r.issues || []).map((i) => `- ${i}`).join('\n')}\n还剩 ${left.length} 题未完成。`
        )
      }
      return textContent(
        left.length > 0
          ? `已收到题目 ${id} 的解析；还剩 ${left.length} 题未提交。`
          : `已收到题目 ${id} 的解析，全部题目已收齐！请提醒老师回到“教学案制作”软件核对并点击“应用所选解析”。`
      )
    }
    return { content: [{ type: 'text', text: `没有这个工具：${name}` }], isError: true }
  } catch (e) {
    return textContent(e && e.message === 'not-running' ? NOT_RUNNING : `出错：${e && e.message ? e.message : e}`)
  }
}

const rl = readline.createInterface({ input: process.stdin })
rl.on('line', (line) => {
  if (line.trim() === '') return
  let msg
  try {
    msg = JSON.parse(line)
  } catch {
    return
  }
  switch (msg.method) {
    case 'initialize':
      send({
        id: msg.id,
        result: {
          protocolVersion: (msg.params && msg.params.protocolVersion) || '2025-06-18',
          capabilities: { tools: {} },
          serverInfo: { name: 'teaching-plan', version: VERSION }
        }
      })
      break
    case 'ping':
      send({ id: msg.id, result: {} })
      break
    case 'tools/list':
      send({ id: msg.id, result: { tools: TOOLS } })
      break
    case 'tools/call':
      void runTool(msg.params && msg.params.name, msg.params && msg.params.arguments).then((result) => send({ id: msg.id, result }))
      break
    default:
      if (msg.id !== undefined && msg.method !== undefined) send({ id: msg.id, error: { code: -32601, message: `不支持：${msg.method}` } })
  }
})
