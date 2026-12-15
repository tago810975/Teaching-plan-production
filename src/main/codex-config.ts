/**
 * ChatGPT（Codex 桌面版 / CLI）的 MCP 连接配置（纯文本处理，不依赖 Electron，便于单独测试）。
 *
 * Codex 的全局配置是 TOML 文件 $CODEX_HOME/config.toml（默认 ~/.codex/config.toml），
 * 桌面版、CLI 与 IDE 插件共用同一份配置。
 * 用户文件里可能有注释与大量其他配置项，不整份重新序列化，而是在文件末尾用标记行包住一段 TOML 表：
 *
 *   # >>> teaching-plan …
 *   [mcp_servers.teaching-plan]
 *   command = "..."
 *   args = ["..."]
 *   startup_timeout_sec = 30
 *   tool_timeout_sec = 120
 *
 *   [mcp_servers.teaching-plan.env]
 *   TEACHING_PLAN_BRIDGE = "..."
 *   ELECTRON_RUN_AS_NODE = "1"
 *   # <<< teaching-plan
 *
 * 字符串都用 JSON.stringify 写出（JSON 字符串是合法的 TOML 基本字符串），路径中的反斜杠、中文都不会出错。
 * 如果用户曾手动配置过，或 Codex 客户端自身改写 config.toml 时去掉了标记注释 / 把路径改成了单引号字面量字符串，
 * 也能直接识别、替换或移除 [mcp_servers.teaching-plan] 及其子表，不产生重复表头。
 */

export const CODEX_BLOCK_BEGIN = '# >>> teaching-plan（教学案制作自动写入；在教学案制作“设置”中断开时会移除这一段，请勿手改）'
export const CODEX_BLOCK_END = '# <<< teaching-plan'

export interface CodexServer {
  command: string
  args: string[]
  env: Record<string, string>
}

const SERVER_KEY = 'teaching-plan'
const BEGIN_PREFIX = '# >>> teaching-plan'

type MultilineQuote = '"""' | "'''" | null

interface LineRange {
  start: number
  end: number
}

interface TargetSection extends LineRange {
  isMain: boolean
}

function tomlKey(key: string): string {
  return /^[A-Za-z0-9_-]+$/.test(key) ? key : JSON.stringify(key)
}

/** 生成区块文本（不含末尾换行） */
export function renderCodexBlock(server: CodexServer): string {
  const q = (s: string): string => JSON.stringify(s)
  const lines = [
    CODEX_BLOCK_BEGIN,
    `[mcp_servers.${SERVER_KEY}]`,
    `command = ${q(server.command)}`,
    `args = [${server.args.map(q).join(', ')}]`,
    // Electron 进程冷启动与多图识别耗时较长，放宽超时避免误判失败
    'startup_timeout_sec = 30',
    'tool_timeout_sec = 120'
  ]
  const envEntries = Object.entries(server.env)
  if (envEntries.length > 0) {
    lines.push('', `[mcp_servers.${SERVER_KEY}.env]`)
    for (const [k, v] of envEntries) {
      lines.push(`${tomlKey(k)} = ${q(v)}`)
    }
  }
  lines.push(CODEX_BLOCK_END)
  return lines.join('\n')
}

/** 推进一行 TOML 的多行字符串状态，避免把多行字符串里的 [...] 误判为表头 */
function advanceMultilineState(line: string, state: MultilineQuote): MultilineQuote {
  let i = 0
  let cur = state
  while (i < line.length) {
    if (cur === '"""') {
      if (line[i] === '\\') {
        i += 2
        continue
      }
      if (line.startsWith('"""', i)) {
        cur = null
        i += 3
        continue
      }
      i += 1
      continue
    }
    if (cur === "'''") {
      if (line.startsWith("'''", i)) {
        cur = null
        i += 3
        continue
      }
      i += 1
      continue
    }
    const ch = line[i]!
    if (ch === '#') break
    if (line.startsWith('"""', i)) {
      cur = '"""'
      i += 3
      continue
    }
    if (line.startsWith("'''", i)) {
      cur = "'''"
      i += 3
      continue
    }
    if (ch === '"') {
      i += 1
      while (i < line.length) {
        if (line[i] === '\\') i += 2
        else if (line[i] === '"') {
          i += 1
          break
        } else i += 1
      }
      continue
    }
    if (ch === "'") {
      i += 1
      while (i < line.length && line[i] !== "'") i += 1
      if (i < line.length) i += 1
      continue
    }
    i += 1
  }
  return cur
}

/** 表头（已去掉开头的 [）和赋值共用同一套 TOML 点分键解析。 */
function parseKeyPath(trimmed: string, terminator: ']' | '='): string[] | null {
  const segments: string[] = []
  let i = 0
  const len = trimmed.length
  const skipWs = (): void => {
    while (i < len && (trimmed[i] === ' ' || trimmed[i] === '\t')) i += 1
  }
  while (i < len) {
    skipWs()
    if (i >= len) return null
    const ch = trimmed[i]!
    if (ch === '"') {
      let j = i + 1
      while (j < len) {
        if (trimmed[j] === '\\') j += 2
        else if (trimmed[j] === '"') break
        else j += 1
      }
      if (j >= len) return null
      try {
        segments.push(JSON.parse(trimmed.slice(i, j + 1)) as string)
      } catch {
        return null
      }
      i = j + 1
    } else if (ch === "'") {
      const j = trimmed.indexOf("'", i + 1)
      if (j < 0) return null
      segments.push(trimmed.slice(i + 1, j))
      i = j + 1
    } else {
      let j = i
      while (j < len && /[A-Za-z0-9_-]/.test(trimmed[j]!)) j += 1
      if (j === i) return null
      segments.push(trimmed.slice(i, j))
      i = j
    }
    skipWs()
    if (i < len && trimmed[i] === '.') {
      i += 1
      continue
    }
    if (trimmed[i] !== terminator) return null
    if (terminator === '=') return segments
    i += 1
    skipWs()
    return i === len || trimmed[i] === '#' ? segments : null
  }
  return null
}

function isTargetSegments(segs: readonly string[]): boolean {
  return segs.length >= 2 && segs[0] === 'mcp_servers' && segs[1] === SERVER_KEY
}

/** 按真实表头定位目标表段和标记；多行字符串中的标记、表头、赋值都只是文本。 */
function scanCodexConfig(lines: readonly string[]) {
  const sections: TargetSection[] = []
  let ml: MultilineQuote = null
  let scope: 'root' | 'servers' | 'other' = 'root'
  let conflict = false
  let markerStart = -1
  let markerEnd = -1
  let mixed = false
  let open: { start: number; isMain: boolean } | null = null

  const closeAt = (endIdx: number): void => {
    if (open === null) return
    let end = endIdx
    // 下一张表前的说明注释不归当前表所有。
    while (end > open.start && /^\s*(?:#|$)/.test(lines[end]!)) end -= 1
    sections.push({ start: open.start, end, isMain: open.isMain })
    open = null
  }

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!
    if (ml === null) {
      const text = line.trim()
      if (markerStart < 0 && text.startsWith(BEGIN_PREFIX)) markerStart = i
      if (markerStart >= 0 && markerEnd < 0 && text === CODEX_BLOCK_END) markerEnd = i

      const arrayTable = text.startsWith('[[')
      const table = !arrayTable && text.startsWith('[') ? parseKeyPath(text.slice(1), ']') : null
      if (table !== null || arrayTable) {
        closeAt(i - 1)
        scope = table?.length === 1 && table[0] === 'mcp_servers' ? 'servers' : 'other'
        if (table !== null && isTargetSegments(table)) {
          open = { start: i, isMain: table.length === 2 }
        } else if (markerStart >= 0 && markerEnd < 0) {
          mixed = true
        }
      } else if (scope !== 'other') {
        const key = parseKeyPath(text, '=')
        if (key !== null) {
          conflict ||= scope === 'servers'
            ? key[0] === SERVER_KEY
            : (key.length === 1 && key[0] === 'mcp_servers') || isTargetSegments(key)
        }
      }
    }
    ml = advanceMultilineState(line, ml)
  }
  closeAt(lines.length - 1)
  return { sections, markerStart, markerEnd, mixed, conflict }
}

/** 混入其他表时标记不能代表所有权，只移除两条标记行与实际目标表段。 */
function planCodexEdit(lines: readonly string[]) {
  const { sections, markerStart: start, markerEnd: end, mixed, conflict } = scanCodexConfig(lines)
  const remove: LineRange[] = [...sections]
  let replace: LineRange | null = null
  if (start >= 0) {
    if (end < 0) throw new Error('ChatGPT（Codex）配置中 teaching-plan 区块缺少结束标记，没有改动它')
    if (mixed) {
      remove.push({ start, end: start }, { start: end, end })
    } else {
      remove.push({ start, end })
      if (sections.every((s) => s.start >= start && s.end <= end)) replace = { start, end }
    }
  }
  return { remove, replace, conflict }
}

/** 从 [mcp_servers.teaching-plan] 表体中解析 args = [...] 里的所有字符串值（兼容双引号与单引号字面量） */
function extractArgsStrings(sectionLines: readonly string[]): string[] | null {
  let ml: MultilineQuote = null
  let collecting = false
  let buf = ''
  for (let idx = 1; idx < sectionLines.length; idx += 1) {
    const line = sectionLines[idx]!
    if (!collecting) {
      if (ml === null) {
        const m = /^\s*(?:args|"args"|'args')\s*=\s*(\[.*)$/.exec(line)
        if (m !== null) {
          collecting = true
          buf = m[1]!
        }
      }
      ml = advanceMultilineState(line, ml)
    } else {
      buf += '\n' + line
    }
    if (collecting) {
      const parsed = tryParseTomlStringArray(buf)
      if (parsed !== undefined) return parsed
    }
  }
  return null
}

/** 解析以 '[' 开头的 TOML 字符串数组；若尚未遇到闭合 ']' 返回 undefined，语法不匹配返回 null */
function tryParseTomlStringArray(src: string): string[] | null | undefined {
  const out: string[] = []
  let i = 0
  if (src[0] !== '[') return null
  i = 1
  while (i < src.length) {
    const ch = src[i]!
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === ',') {
      i += 1
      continue
    }
    if (ch === '#') {
      const nl = src.indexOf('\n', i)
      if (nl < 0) return undefined
      i = nl + 1
      continue
    }
    if (ch === ']') return out
    if (ch === '"') {
      let j = i + 1
      while (j < src.length) {
        if (src[j] === '\\') j += 2
        else if (src[j] === '"') break
        else j += 1
      }
      if (j >= src.length) return undefined
      try {
        out.push(JSON.parse(src.slice(i, j + 1)) as string)
      } catch {
        return null
      }
      i = j + 1
      continue
    }
    if (ch === "'") {
      const j = src.indexOf("'", i + 1)
      if (j < 0) return undefined
      out.push(src.slice(i + 1, j))
      i = j + 1
      continue
    }
    return null
  }
  return undefined
}

/** 合并重叠/相邻区间并按起止行移除，顺带清理删节处多余的空行 */
function removeRanges(lines: readonly string[], ranges: readonly LineRange[]): string[] {
  if (ranges.length === 0) return [...lines]
  const sorted = [...ranges].sort((a, b) => a.start - b.start)
  const merged: LineRange[] = []
  for (const r of sorted) {
    const prev = merged[merged.length - 1]
    if (prev !== undefined && r.start <= prev.end + 1) {
      prev.end = Math.max(prev.end, r.end)
    } else {
      merged.push({ start: r.start, end: r.end })
    }
  }
  const out: string[] = []
  let cursor = 0
  for (const r of merged) {
    out.push(...lines.slice(cursor, r.start))
    cursor = r.end + 1
    // 跳过紧接在被删区间后的多余空行，避免拼接处出现连续多行空白
    while (cursor < lines.length && lines[cursor]!.trim() === '' && (out.length === 0 || out[out.length - 1]!.trim() === '')) {
      cursor += 1
    }
  }
  out.push(...lines.slice(cursor))
  return out
}

/** 已写入 [mcp_servers.teaching-plan] 且 args 指向当前 MCP 脚本 */
export function hasCodexBlock(content: string | null, scriptPath: string): boolean {
  if (content === null || content.trim() === '') return false
  const lines = content.split(/\r?\n/)
  const { sections } = scanCodexConfig(lines)
  for (const sec of sections) {
    if (!sec.isMain) continue
    const args = extractArgsStrings(lines.slice(sec.start, sec.end + 1))
    if (args !== null && args.includes(scriptPath)) return true
  }
  return false
}

/** 写入（或替换）Codex MCP 配置，返回新的 config.toml 内容 */
export function upsertCodexBlock(content: string | null, server: CodexServer): string {
  const block = renderCodexBlock(server)
  if (content === null || content.trim() === '') {
    return `${block}\n`
  }
  const lines = content.split(/\r?\n/)
  const { remove, replace, conflict } = planCodexEdit(lines)
  if (conflict) {
    throw new Error('ChatGPT（Codex）配置中 mcp_servers 或 teaching-plan 使用了内联表或点分键，暂不支持自动修改，没有改动它。')
  }
  if (replace !== null) {
    lines.splice(replace.start, replace.end - replace.start + 1, ...block.split('\n'))
    return `${lines.join('\n').replace(/\s*$/, '')}\n`
  }

  const remaining = removeRanges(lines, remove).join('\n').replace(/\s*$/, '')
  if (remaining === '') return `${block}\n`
  return `${remaining}\n\n${block}\n`
}

/** 移除 teaching-plan 的 MCP 配置（同时兼容带标记块与无标记表段）；未找到时原样返回 */
export function removeCodexBlock(content: string): string {
  const lines = content.split(/\r?\n/)
  const { remove } = planCodexEdit(lines)
  if (remove.length === 0) return content
  const remaining = removeRanges(lines, remove).join('\n').replace(/\s*$/, '')
  return remaining === '' ? '' : `${remaining}\n`
}
