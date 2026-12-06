/**
 * DeepSeek Harness（DSH）的 MCP 连接配置（纯文本处理，不依赖 Electron，便于单独测试）。
 *
 * DSH 的用户配置是 YAML 补丁列表 $DSH_HOME/cordis.patch.yml（默认 ~/.dsh；对所有 DSH 配置档生效，改动后 DSH 自动重新加载）。
 * 用户文件里可能有注释和 !!js 表达式，整份解析再写回会丢掉它们，所以这里不解析 YAML，
 * 只在文件末尾追加 / 替换 / 移除一段由标记行包住的区块：
 *
 *   # >>> teaching-plan …
 *   - insert:
 *       - id: mcp-teaching-plan
 *         name: "@deepseek-ai/dsh-mcp-client"
 *         config: { serverName: teaching-plan, transport: stdio, command, args, env }
 *   # <<< teaching-plan
 *
 * 字符串都用 JSON.stringify 写出（JSON 字符串就是合法的 YAML 双引号字符串），路径中的反斜杠、中文都不会出错。
 * DSH 遇到空文件或只有注释的文件会启动失败，所以移除区块后若没有别的内容，写回 []。
 */

export const DSH_BLOCK_BEGIN = '# >>> teaching-plan（教学案制作自动写入；在教学案制作“设置”中断开时会移除这一段，请勿手改）'
export const DSH_BLOCK_END = '# <<< teaching-plan'
export const DSH_ENTRY_ID = 'mcp-teaching-plan'

export interface DshServer {
  command: string
  args: string[]
  env: Record<string, string>
}

const BEGIN_PREFIX = '# >>> teaching-plan'

/** 区块所在的行号范围（含首尾标记行），没有时返回 null */
function findBlock(lines: readonly string[]): { start: number; end: number } | null {
  const start = lines.findIndex((l) => l.trimEnd().startsWith(BEGIN_PREFIX))
  if (start < 0) return null
  const rel = lines.slice(start + 1).findIndex((l) => l.trimEnd() === DSH_BLOCK_END)
  if (rel < 0) throw new Error('DeepSeek Harness 配置中 teaching-plan 区块缺少结束标记，没有改动它')
  return { start, end: start + 1 + rel }
}

const isMeaningful = (line: string): boolean => {
  const t = line.trim()
  return t !== '' && !t.startsWith('#')
}

/** 生成区块文本（不含末尾换行） */
export function renderDshBlock(server: DshServer): string {
  const q = (s: string): string => JSON.stringify(s)
  const env = Object.entries(server.env)
    .map(([k, v]) => `${q(k)}: ${q(v)}`)
    .join(', ')
  return [
    DSH_BLOCK_BEGIN,
    '- insert:',
    `    - id: ${DSH_ENTRY_ID}`,
    '      name: "@deepseek-ai/dsh-mcp-client"',
    '      config:',
    '        serverName: teaching-plan',
    '        transport: stdio',
    `        command: ${q(server.command)}`,
    `        args: [${server.args.map(q).join(', ')}]`,
    `        env: {${env}}`,
    // 识别多张图片时 AI 调用工具可能较慢，比默认 60 秒放宽一些
    '        toolCallTimeoutMs: 120000',
    DSH_BLOCK_END
  ].join('\n')
}

/** 已写入区块，且指向这个 MCP 脚本 */
export function hasDshBlock(content: string | null, scriptPath: string): boolean {
  if (content === null) return false
  const lines = content.split(/\r?\n/)
  let block: { start: number; end: number } | null
  try {
    block = findBlock(lines)
  } catch {
    return false
  }
  return block !== null && lines.slice(block.start, block.end + 1).join('\n').includes(JSON.stringify(scriptPath))
}

/**
 * 写入（或替换）区块，返回新的文件内容。
 * 只认识两种常见写法：空列表 []，或顶层以“- ”开头的列表；其他写法报错且不改动。
 */
export function upsertDshBlock(content: string | null, server: DshServer): string {
  const block = renderDshBlock(server)
  if (content === null || content.trim() === '') {
    return `# DeepSeek Harness 用户补丁（YAML 列表）\n${block}\n`
  }
  const lines = content.split(/\r?\n/)
  const existing = findBlock(lines)
  if (existing !== null) {
    lines.splice(existing.start, existing.end - existing.start + 1, ...block.split('\n'))
    return lines.join('\n')
  }
  const meaningful = lines.map((l, i) => ({ l, i })).filter(({ l }) => isMeaningful(l))
  if (meaningful.length === 0) {
    // 只有注释：DSH 本身会启动失败，加上区块后恰好变成合法列表
    return `${content.replace(/\s*$/, '')}\n${block}\n`
  }
  if (meaningful.length === 1 && /^\[\s*\]\s*(#.*)?$/.test(meaningful[0]!.l.trim())) {
    lines.splice(meaningful[0]!.i, 1, ...block.split('\n'))
    return lines.join('\n').replace(/\s*$/, '\n')
  }
  if (!/^-(\s|$)/.test(meaningful[0]!.l)) {
    throw new Error('DeepSeek Harness 的配置文件不是常见的列表写法（顶层每项以“- ”开头），没有改动它。')
  }
  return `${content.replace(/\s*$/, '')}\n${block}\n`
}

/** 移除区块，返回新的文件内容；没有区块时原样返回 */
export function removeDshBlock(content: string): string {
  const lines = content.split(/\r?\n/)
  const block = findBlock(lines)
  if (block === null) return content
  lines.splice(block.start, block.end - block.start + 1)
  const rest = lines.join('\n').replace(/\s*$/, '')
  if (!lines.some(isMeaningful)) return `${rest === '' ? '' : `${rest}\n`}[]\n`
  return `${rest}\n`
}
