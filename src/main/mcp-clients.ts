/**
 * 多客户端 MCP 配置管理（纯逻辑，不依赖 Electron，便于单独测试）。
 *
 * 支持：
 * - WorkBuddy：~/.workbuddy/mcp.json
 * - Antigravity（反重力）：~/.gemini/config/mcp_config.json
 * - Claude 桌面版：<appData>/Claude/claude_desktop_config.json（Windows 为 %APPDATA%\Claude）。
 *   Claude 网页版连不到本机程序；桌面版与网页版是同一个账号，对话记录互通。
 *   Claude 不自带 Node，MCP 脚本由本软件的程序以 Node 方式运行（ELECTRON_RUN_AS_NODE=1），老师不用另装 Node。
 */
import { access, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { McpClientId, McpClientStatus, WorkBuddyStatus } from '@shared/ipc'

export const SERVER_NAME = 'teaching-plan'

export interface McpClientOptions {
  homeDir: string
  scriptPath: string
  infoPath: string
  /** 系统的应用数据目录（Electron 的 app.getPath('appData')）；Claude 桌面版的配置在其中 */
  appDataDir?: string
  /** 本软件的程序路径（process.execPath）：以 Node 方式运行 MCP 脚本（供不自带 Node 的客户端） */
  appExecPath?: string
}

interface ClientSpec {
  id: McpClientId
  name: string
  detectDirs: (opts: McpClientOptions) => string[]
  configPath: (opts: McpClientOptions) => string
  notFoundMessage: string
  /** node：客户端自带 Node（WorkBuddy、Antigravity）；app：用本软件的程序运行 */
  runtime: 'node' | 'app'
}

interface McpConfig {
  mcpServers?: Record<string, unknown>
  [k: string]: unknown
}

const CLIENT_SPECS: readonly ClientSpec[] = [
  {
    id: 'workbuddy',
    name: 'WorkBuddy',
    detectDirs: (o) => [join(o.homeDir, '.workbuddy')],
    configPath: (o) => join(o.homeDir, '.workbuddy', 'mcp.json'),
    notFoundMessage: '没有找到 WorkBuddy（用户目录下没有 .workbuddy 文件夹）。请先安装并打开一次 WorkBuddy。',
    runtime: 'node'
  },
  {
    id: 'antigravity',
    name: 'Antigravity（反重力）',
    detectDirs: (o) => [join(o.homeDir, '.gemini', 'antigravity'), join(o.homeDir, '.gemini', 'config')],
    configPath: (o) => join(o.homeDir, '.gemini', 'config', 'mcp_config.json'),
    notFoundMessage: '没有找到 Antigravity（用户目录下没有 .gemini/antigravity 或 .gemini/config 文件夹）。请先安装并打开一次 Antigravity。',
    runtime: 'node'
  },
  {
    id: 'claude',
    name: 'Claude 桌面版',
    detectDirs: (o) => [join(claudeAppData(o), 'Claude')],
    configPath: (o) => join(claudeAppData(o), 'Claude', 'claude_desktop_config.json'),
    notFoundMessage: '没有找到 Claude 桌面版（应用数据目录下没有 Claude 文件夹）。请先安装并登录一次 Claude 桌面版（网页版无法连接本机软件）。',
    runtime: 'app'
  }
]

/** 应用数据目录：未提供时按系统推算（Windows %APPDATA%，macOS ~/Library/Application Support，Linux ~/.config） */
function claudeAppData(o: McpClientOptions): string {
  if (o.appDataDir !== undefined) return o.appDataDir
  if (process.platform === 'win32') return process.env['APPDATA'] ?? join(o.homeDir, 'AppData', 'Roaming')
  if (process.platform === 'darwin') return join(o.homeDir, 'Library', 'Application Support')
  return join(o.homeDir, '.config')
}

const exists = (p: string): Promise<boolean> =>
  access(p).then(
    () => true,
    () => false
  )

async function anyExists(paths: readonly string[]): Promise<boolean> {
  for (const p of paths) {
    if (await exists(p)) return true
  }
  return false
}

function specOf(id: McpClientId): ClientSpec {
  return CLIENT_SPECS.find((c) => c.id === id) ?? CLIENT_SPECS[0]!
}

export function isMcpClientId(value: unknown): value is McpClientId {
  return value === 'workbuddy' || value === 'antigravity' || value === 'claude'
}

async function readConfig(path: string): Promise<McpConfig | null> {
  try {
    const raw = await readFile(path, 'utf8')
    if (raw.trim() === '') return {}
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null
    return parsed as McpConfig
  } catch {
    return null
  }
}

function isServerConnected(config: McpConfig | null, scriptPath: string): boolean {
  const entry = config?.mcpServers?.[SERVER_NAME] as { args?: unknown } | undefined
  return Array.isArray(entry?.args) && entry.args.includes(scriptPath)
}

export async function getMcpClientsStatus(opts: McpClientOptions): Promise<WorkBuddyStatus> {
  const clients: McpClientStatus[] = await Promise.all(
    CLIENT_SPECS.map(async (spec) => {
      const configPath = spec.configPath(opts)
      const found = await anyExists(spec.detectDirs(opts))
      const config = await readConfig(configPath)
      return {
        id: spec.id,
        name: spec.name,
        found,
        connected: isServerConnected(config, opts.scriptPath),
        configPath
      }
    })
  )
  const primary = clients[0]!
  return {
    found: clients.some((c) => c.found),
    connected: clients.some((c) => c.connected),
    configPath: primary.configPath,
    clients
  }
}

export async function connectMcpClient(client: McpClientId, opts: McpClientOptions): Promise<WorkBuddyStatus> {
  const spec = specOf(client)
  if (!(await anyExists(spec.detectDirs(opts)))) {
    throw new Error(spec.notFoundMessage)
  }
  const cfgPath = spec.configPath(opts)
  await mkdir(dirname(cfgPath), { recursive: true })
  const original = await readFile(cfgPath, 'utf8').catch(() => null)
  let config: McpConfig = {}
  if (original !== null && original.trim() !== '') {
    try {
      const parsed: unknown = JSON.parse(original)
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        throw new Error('顶层不是 JSON 对象')
      }
      config = parsed as McpConfig
    } catch {
      throw new Error(`${spec.name} 的配置文件格式不对，没有改动它：${cfgPath}`)
    }
    // 第一次修改非空配置前先留备份
    const backup = `${cfgPath}.teaching-plan.bak`
    if (!(await exists(backup))) await writeFile(backup, original, 'utf8')
  }
  const existingServers =
    typeof config.mcpServers === 'object' && config.mcpServers !== null && !Array.isArray(config.mcpServers)
      ? config.mcpServers
      : {}
  config.mcpServers = {
    ...existingServers,
    [SERVER_NAME]:
      spec.runtime === 'app' && opts.appExecPath !== undefined
        ? { command: opts.appExecPath, args: [opts.scriptPath], env: { TEACHING_PLAN_BRIDGE: opts.infoPath, ELECTRON_RUN_AS_NODE: '1' } }
        : { command: 'node', args: [opts.scriptPath], env: { TEACHING_PLAN_BRIDGE: opts.infoPath } }
  }
  await writeFile(cfgPath, JSON.stringify(config, null, 2) + '\n', 'utf8')
  return getMcpClientsStatus(opts)
}

export async function disconnectMcpClient(client: McpClientId, opts: McpClientOptions): Promise<WorkBuddyStatus> {
  const spec = specOf(client)
  const cfgPath = spec.configPath(opts)
  const config = await readConfig(cfgPath)
  if (config?.mcpServers?.[SERVER_NAME] !== undefined) {
    const { [SERVER_NAME]: _removed, ...rest } = config.mcpServers
    config.mcpServers = rest
    await writeFile(cfgPath, JSON.stringify(config, null, 2) + '\n', 'utf8')
  }
  return getMcpClientsStatus(opts)
}
