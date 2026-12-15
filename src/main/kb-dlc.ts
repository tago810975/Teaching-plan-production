import { utilityProcess, type UtilityProcess } from 'electron'
import { access, stat } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import type { KbOverview, KbPaperSummary, KbStatus } from '@shared/ipc'
import { isInsideDir, pathKey } from './file-io'
import { getKbDir } from './settings'

const STARTUP_TIMEOUT_MS = 20_000

async function isDir(p: string): Promise<boolean> {
  try {
    return (await stat(p)).isDirectory()
  } catch {
    return false
  }
}

async function isFile(p: string): Promise<boolean> {
  try {
    await access(p)
    return true
  } catch {
    return false
  }
}

/** 校验外置题库 DLC 目录是否完整；合法返回 null，否则返回中文错误原因 */
export async function validateKbDir(dir: string): Promise<string | null> {
  const root = resolve(dir)
  if (!(await isDir(root))) return '所选文件夹不存在。'
  if (!(await isDir(join(root, 'papers')))) return '缺少 papers 文件夹，请选择有效的题库根目录。'
  if (!(await isFile(join(root, 'data', 'taxonomy.json')))) return '缺少 data/taxonomy.json，请选择有效的题库根目录。'
  if (!(await isFile(join(root, 'dist', 'server.mjs'))) || !(await isFile(join(root, 'dist', 'web', 'index.html')))) {
    return '题库尚未打包 DLC 运行文件（缺少 dist/server.mjs 或 dist/web/index.html），请先在题库目录执行 npm run build:dlc。'
  }
  return null
}

export function isKbFile(filePath: string, kbDir: string | null): boolean {
  if (kbDir === null || kbDir.trim() === '') return false
  return isInsideDir(filePath, kbDir) || pathKey(filePath) === pathKey(kbDir)
}

export function extractKbPaperId(filePath: string, kbDir: string | null): string | null {
  if (kbDir === null) return null
  const papersDir = join(kbDir, 'papers')
  if (!isInsideDir(filePath, papersDir)) return null
  const name = basename(filePath)
  if (!name.toLowerCase().endsWith('.tplan')) return null
  return name.slice(0, -'.tplan'.length)
}

export async function resolveKbPaperPath(kbDir: string, paperId: string): Promise<string> {
  if (paperId.trim() === '' || basename(paperId) !== paperId || paperId.includes('..')) {
    throw new Error('无效的试卷编号。')
  }
  const full = join(resolve(kbDir), 'papers', `${paperId}.tplan`)
  if (!(await isFile(full))) throw new Error(`找不到题库试卷文件：${paperId}.tplan`)
  return full
}

let child: UtilityProcess | null = null
let activeDir: string | null = null
let activeUrl: string | null = null
let cachedOverview: KbOverview | null = null
let lastError: string | undefined
let startPromise: Promise<KbStatus> | null = null

export async function getKbStatus(): Promise<KbStatus> {
  const dir = await getKbDir()
  if (dir === null) {
    return { dir: null, configured: false, ready: false, url: null }
  }
  const problem = await validateKbDir(dir)
  if (problem !== null) {
    return { dir, configured: true, ready: false, url: null, error: problem }
  }
  const ready = child !== null && activeDir !== null && pathKey(activeDir) === pathKey(dir) && activeUrl !== null
  return {
    dir,
    configured: true,
    ready,
    url: ready ? activeUrl : null
  }
}

export async function ensureKbStarted(): Promise<KbStatus> {
  const dir = await getKbDir()
  if (dir === null) throw new Error('尚未配置外置题库目录。')
  const problem = await validateKbDir(dir)
  if (problem !== null) {
    lastError = problem
    throw new Error(problem)
  }
  if (child !== null && activeDir !== null && pathKey(activeDir) === pathKey(dir) && activeUrl !== null) {
    return { dir, configured: true, ready: true, url: activeUrl }
  }
  if (startPromise !== null && activeDir !== null && pathKey(activeDir) === pathKey(dir)) {
    return startPromise
  }

  stopKbProcess()
  activeDir = dir
  lastError = undefined

  startPromise = new Promise<KbStatus>((resolveStart, rejectStart) => {
    let settled = false
    const entry = join(resolve(dir), 'dist', 'server.mjs')
    const proc = utilityProcess.fork(entry, [], {
      env: { ...process.env, KB_ROOT_DIR: resolve(dir), KB_EMBED: '1' },
      stdio: 'pipe',
      serviceName: 'shanghai-physics-kb'
    })
    child = proc

    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      const msg = '题库服务启动超时。'
      lastError = msg
      stopKbProcess()
      rejectStart(new Error(msg))
    }, STARTUP_TIMEOUT_MS)
    timer.unref?.()

    let stderrTail = ''
    proc.stderr?.on('data', (chunk: Buffer) => {
      stderrTail = (stderrTail + chunk.toString('utf8')).slice(-1000)
    })

    proc.on('message', (msg: unknown) => {
      const data = msg as { type?: string; url?: string; message?: string } | null
      if (data?.type === 'ready' && typeof data.url === 'string') {
        if (settled) return
        settled = true
        clearTimeout(timer)
        activeUrl = data.url
        lastError = undefined
        resolveStart({ dir, configured: true, ready: true, url: data.url })
      } else if (data?.type === 'error') {
        if (settled) return
        settled = true
        clearTimeout(timer)
        const errText = data.message || '题库服务启动失败。'
        lastError = errText
        stopKbProcess()
        rejectStart(new Error(errText))
      }
    })

    proc.on('exit', (code) => {
      if (child === proc) {
        child = null
        activeUrl = null
        cachedOverview = null
      }
      if (!settled) {
        settled = true
        clearTimeout(timer)
        const errText = stderrTail.trim() || `题库服务意外退出（code=${code}）`
        lastError = errText
        rejectStart(new Error(errText))
      }
    })
  }).finally(() => {
    startPromise = null
  })

  return startPromise
}

export async function refreshKbPaper(paperId?: string): Promise<void> {
  cachedOverview = null
  if (activeUrl === null) return
  try {
    await fetch(`${activeUrl}/api/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-KB': 'studio' },
      body: JSON.stringify(paperId !== undefined ? { paperId } : {}),
      signal: AbortSignal.timeout(15_000)
    })
  } catch {
    // 索引刷新失败不阻断母版保存
  }
}

export async function getKbOverview(forceRefresh = false): Promise<KbOverview> {
  const status = await ensureKbStarted()
  if (status.url === null) throw new Error('题库服务未启动。')
  if (
    !forceRefresh &&
    cachedOverview !== null &&
    activeDir !== null &&
    status.dir !== null &&
    pathKey(activeDir) === pathKey(status.dir)
  ) {
    return cachedOverview
  }
  if (forceRefresh) await refreshKbPaper()
  const res = await fetch(`${status.url}/api/overview`, { signal: AbortSignal.timeout(15_000) })
  if (!res.ok) throw new Error(`读取题库目录失败（HTTP ${res.status}）`)
  const data = (await res.json()) as {
    papers?: KbPaperSummary[]
    total?: number
    verified?: number
    untagged?: number
    taxonomy?: { enums?: { paper_types?: Array<{ id: string; label: string }> } }
  }
  const paperTypes = Object.fromEntries((data.taxonomy?.enums?.paper_types ?? []).map((t) => [t.id, t.label]))
  const overview: KbOverview = {
    papers: data.papers ?? [],
    paperTypes,
    total: data.total ?? 0,
    verified: data.verified ?? 0,
    untagged: data.untagged ?? 0
  }
  cachedOverview = overview
  return overview
}

export function stopKbProcess(): void {
  const proc = child
  child = null
  activeUrl = null
  cachedOverview = null
  if (proc === null) return
  try {
    proc.postMessage({ type: 'shutdown' })
  } catch {
    // 忽略发送失败
  }
  const killTimer = setTimeout(() => {
    try {
      proc.kill()
    } catch {
      // ignore
    }
  }, 800)
  killTimer.unref?.()
}
