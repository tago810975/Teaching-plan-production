/**
 * 与 WorkBuddy 的连接（本机服务部分，不依赖 Electron，可单独测试）。
 *
 * WorkBuddy 运行 resources/mcp/teaching-plan-mcp.cjs（MCP 服务，stdio），它通过这里的本机 HTTP 服务与正在运行的
 * 教学案制作通信：取待识别的图片与格式说明 → AI 识别 → 检查（AI 据此修正）→ 提交（结果进入“从图片导入”窗口）。
 *
 * 安全：只监听 127.0.0.1；每次启动随机端口与口令，写在用户数据目录的连接信息文件中（MCP 脚本从那里读取）；
 * 每个请求都要带口令。只能读取老师交出的这批图片、只能把文字交回窗口——不能读写工程或其他文件，导入仍需老师确认。
 */
import { randomBytes } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { SearchMatchStatus } from '@core/import/zujuan-search'
import type { AnalysisQuestionPayload, SearchQuestionPayload } from '@shared/ipc'

export interface BridgeImage {
  name: string
  mime: string
  /** base64 */
  data: string
}

/** 待识别的一批图片（来自“从图片导入”窗口的“交给 WorkBuddy 识别”） */
export interface BridgeTask {
  id: string
  images: BridgeImage[]
  /** 窗口中框选的插图数（检查 [图N] 是否对得上） */
  figureCount: number
  presetId?: string
  /** 导入知识点（格式说明与检查按知识点） */
  kind?: 'questions' | 'knowledge'
}

/** 待重绘为 SVG 的插图（来自“从图片导入”窗口的“让 WorkBuddy 重绘插图”） */
export interface RedrawTask {
  id: string
  figures: Array<{ n: number; mime: string; data: string; width: number; height: number; fontSize?: number; stroke?: number; thin?: number; arrowWidth?: number; arrowHeight?: number }>
  /** 已收到的图号 */
  received: number[]
}

export interface RedrawResult {
  ok: boolean
  issues: string[]
  /** 还没交的图号 */
  remaining: number[]
}

/** 待去组卷网检索的题目任务 */
export interface SearchTask {
  id: string
  docTitle: string
  questions: SearchQuestionPayload[]
  /** 已汇报状态的题目 id */
  reported: string[]
}

export interface SearchReportResult {
  ok: boolean
  error?: string
  remaining: string[]
}

/** 待 AI 补写解析的题目任务 */
export interface AnalysisTask {
  id: string
  docTitle: string
  questions: AnalysisQuestionPayload[]
  /** 已提交通过校验的题目 id */
  received: string[]
}

export interface AnalysisSubmitResult {
  ok: boolean
  issues: string[]
  remaining: string[]
}

export interface BridgeCheck {
  questionCount: number
  /** 导入知识点时：知识点的个数 */
  knowledgeCount?: number
  issues: string[]
}

export interface BridgeHandlers {
  /** 当前待识别的任务；没有时为 null */
  pending: () => BridgeTask | null
  /** 交给 AI 的格式说明（按当前任务是题目还是知识点） */
  guide: (task: BridgeTask | null) => string
  check: (text: string, task: BridgeTask | null) => BridgeCheck
  /** 把识别结果交回窗口；任务已不在（窗口关了、取消了）时返回 false */
  submit: (taskId: string, text: string, check?: BridgeCheck) => boolean
  /** 重绘插图：当前任务、重绘说明、提交一张（检查后交回窗口） */
  redrawPending?: () => RedrawTask | null
  redrawGuide?: () => string
  redrawSubmit?: (taskId: string, figure: number, svg: string) => RedrawResult
  /** 组卷网搜题：当前任务、搜题规则、汇报单题结果 */
  searchPending?: () => SearchTask | null
  searchGuide?: () => string
  searchReport?: (taskId: string, id: string, status: SearchMatchStatus, note?: string, sourceTitle?: string) => SearchReportResult
  /** AI 补写解析：当前任务、规范说明、提交单题解析 */
  analysisPending?: () => AnalysisTask | null
  analysisGuide?: () => string
  analysisSubmit?: (taskId: string, id: string, analysis: string, answer?: string) => AnalysisSubmitResult
}

export interface BridgeInfo {
  port: number
  token: string
  pid: number
  app: string
}

export const TOKEN_HEADER = 'x-teaching-plan-token'
const MAX_BODY = 4 * 1024 * 1024

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => {
      size += c.length
      if (size > MAX_BODY) {
        reject(new Error('请求太大'))
        req.destroy()
      } else chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

/** 启动本机服务，并把连接信息写到 infoPath */
export async function startBridge(handlers: BridgeHandlers, infoPath: string): Promise<{ info: BridgeInfo; close: () => Promise<void> }> {
  const token = randomBytes(24).toString('hex')
  const server: Server = createServer((req, res) => {
    const send = (status: number, body: unknown): void => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(body))
    }
    if (req.headers[TOKEN_HEADER] !== token) return send(403, { error: '口令不对' })
    if (req.method !== 'POST') return send(405, { error: '只接受 POST' })
    void readBody(req)
      .then((raw) => {
        const body = raw === '' ? {} : (JSON.parse(raw) as Record<string, unknown>)
        switch (req.url) {
          case '/pending': {
            const task = handlers.pending()
            return send(200, { task, guide: handlers.guide(task) })
          }
          case '/check': {
            const text = typeof body['text'] === 'string' ? body['text'] : ''
            return send(200, handlers.check(text, handlers.pending()))
          }
          case '/submit': {
            const text = typeof body['text'] === 'string' ? body['text'] : ''
            const task = handlers.pending()
            const taskId = typeof body['taskId'] === 'string' ? body['taskId'] : (task?.id ?? '')
            if (task === null || task.id !== taskId) return send(200, { ok: false, reason: 'no-task' })
            const check = handlers.check(text, task)
            const ok = handlers.submit(taskId, text, check)
            return send(200, { ok, ...check })
          }
          case '/redraw/pending':
            return send(200, { task: handlers.redrawPending?.() ?? null, guide: handlers.redrawGuide?.() ?? '' })
          case '/redraw/submit': {
            const task = handlers.redrawPending?.() ?? null
            if (task === null || handlers.redrawSubmit === undefined) return send(200, { ok: false, reason: 'no-task' })
            const figure = Number(body['figure'])
            const svg = typeof body['svg'] === 'string' ? body['svg'] : ''
            return send(200, handlers.redrawSubmit(task.id, figure, svg))
          }
          case '/search/pending': {
            const task = handlers.searchPending?.() ?? null
            if (task === null) return send(200, { task: null, guide: handlers.searchGuide?.() ?? '' })
            const reportedSet = new Set(task.reported)
            const pendingQuestions = task.questions.filter((q) => !reportedSet.has(q.id))
            return send(200, {
              task: {
                id: task.id,
                docTitle: task.docTitle,
                questions: pendingQuestions,
                totalCount: task.questions.length,
                reportedCount: task.reported.length
              },
              guide: handlers.searchGuide?.() ?? ''
            })
          }
          case '/search/report': {
            const task = handlers.searchPending?.() ?? null
            if (task === null || handlers.searchReport === undefined) return send(200, { ok: false, reason: 'no-task', remaining: [] })
            const id = typeof body['id'] === 'string' ? body['id'] : ''
            const rawStatus = body['status']
            const validStatus =
              rawStatus === 'exact' || rawStatus === 'similar' || rawStatus === 'composite' || rawStatus === 'not-found'
                ? rawStatus
                : null
            if (validStatus === null) {
              return send(200, { ok: false, error: 'status 必须是 exact / similar / composite / not-found 之一', remaining: [] })
            }
            const note = typeof body['note'] === 'string' && body['note'].trim() !== '' ? body['note'].trim() : undefined
            const sourceTitle = typeof body['sourceTitle'] === 'string' && body['sourceTitle'].trim() !== '' ? body['sourceTitle'].trim() : undefined
            return send(200, handlers.searchReport(task.id, id, validStatus, note, sourceTitle))
          }
          case '/analysis/pending': {
            const task = handlers.analysisPending?.() ?? null
            if (task === null) return send(200, { task: null, guide: handlers.analysisGuide?.() ?? '' })
            const receivedSet = new Set(task.received)
            const pendingQuestions = task.questions.filter((q) => !receivedSet.has(q.id))
            return send(200, {
              task: {
                id: task.id,
                docTitle: task.docTitle,
                questions: pendingQuestions,
                totalCount: task.questions.length,
                receivedCount: task.received.length
              },
              guide: handlers.analysisGuide?.() ?? ''
            })
          }
          case '/analysis/submit': {
            const task = handlers.analysisPending?.() ?? null
            if (task === null || handlers.analysisSubmit === undefined) return send(200, { ok: false, reason: 'no-task', issues: ['当前没有等待补写解析的任务'], remaining: [] })
            const id = typeof body['id'] === 'string' ? body['id'] : ''
            const analysis = typeof body['analysis'] === 'string' ? body['analysis'] : ''
            const answer = typeof body['answer'] === 'string' ? body['answer'] : undefined
            return send(200, handlers.analysisSubmit(task.id, id, analysis, answer))
          }
          default:
            return send(404, { error: '没有这个接口' })
        }
      })
      .catch((e: unknown) => send(400, { error: e instanceof Error ? e.message : String(e) }))
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const address = server.address()
  const port = typeof address === 'object' && address !== null ? address.port : 0
  const info: BridgeInfo = { port, token, pid: process.pid, app: '教学案制作' }
  await writeFile(infoPath, JSON.stringify(info, null, 2), { encoding: 'utf8', mode: 0o600 })
  return { info, close: () => new Promise((resolve) => server.close(() => resolve())) }
}
