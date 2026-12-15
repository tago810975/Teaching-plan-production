import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { connectMcpClient, disconnectMcpClient, getMcpClientsStatus, SERVER_NAME } from '../src/main/mcp-clients'

vi.mock('node:fs/promises', { spy: true })

describe('多客户端 MCP 配置管理（WorkBuddy / Antigravity）', () => {
  const dirs: string[] = []
  const makeHome = (): string => {
    const d = mkdtempSync(join(tmpdir(), 'tp-mcp-'))
    dirs.push(d)
    return d
  }

  afterEach(() => {
    vi.mocked(readFile).mockReset()
    while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
  })

  it('Antigravity 的 mcp_config.json 为空文件时可正常连接，并识别为已连接', async () => {
    const homeDir = makeHome()
    const cfgDir = join(homeDir, '.gemini', 'config')
    const cfgPath = join(cfgDir, 'mcp_config.json')
    mkdirSync(cfgDir, { recursive: true })
    writeFileSync(cfgPath, '', 'utf8')

    const opts = {
      homeDir,
      scriptPath: join(homeDir, 'app', 'teaching-plan-mcp.cjs'),
      infoPath: join(homeDir, 'app', 'workbuddy-bridge.json')
    }

    const before = await getMcpClientsStatus(opts)
    expect(before.found).toBe(true)
    expect(before.connected).toBe(false)
    expect(before.clients.find((c) => c.id === 'antigravity')).toMatchObject({ found: true, connected: false })
    expect(before.clients.find((c) => c.id === 'workbuddy')).toMatchObject({ found: false, connected: false })

    const after = await connectMcpClient('antigravity', opts)
    expect(after.found).toBe(true)
    expect(after.connected).toBe(true)
    expect(after.clients.find((c) => c.id === 'antigravity')?.connected).toBe(true)

    const written = JSON.parse(readFileSync(cfgPath, 'utf8')) as {
      mcpServers: Record<string, { command: string; args: string[]; env: Record<string, string> }>
    }
    expect(written.mcpServers[SERVER_NAME]).toEqual({
      command: 'node',
      args: [opts.scriptPath],
      env: { TEACHING_PLAN_BRIDGE: opts.infoPath }
    })
  })

  it('已有其他 MCP 服务时保留原配置并生成备份；断开只移除 teaching-plan', async () => {
    const homeDir = makeHome()
    const cfgDir = join(homeDir, '.gemini', 'config')
    const cfgPath = join(cfgDir, 'mcp_config.json')
    mkdirSync(cfgDir, { recursive: true })
    const original = JSON.stringify({ mcpServers: { other: { command: 'python3', args: ['a.py'] } }, customKey: 42 }, null, 2)
    writeFileSync(cfgPath, original, 'utf8')

    const opts = {
      homeDir,
      scriptPath: 'C:\\Users\\测试\\AppData\\Roaming\\TeachingPlan\\mcp\\teaching-plan-mcp.cjs',
      infoPath: 'C:\\Users\\测试\\AppData\\Roaming\\TeachingPlan\\workbuddy-bridge.json'
    }

    await connectMcpClient('antigravity', opts)
    expect(readFileSync(`${cfgPath}.teaching-plan.bak`, 'utf8')).toBe(original)

    const connected = JSON.parse(readFileSync(cfgPath, 'utf8')) as { mcpServers: Record<string, unknown>; customKey: number }
    expect(connected.customKey).toBe(42)
    expect(connected.mcpServers['other']).toEqual({ command: 'python3', args: ['a.py'] })
    expect(connected.mcpServers[SERVER_NAME]).toBeDefined()

    const afterDisconnect = await disconnectMcpClient('antigravity', opts)
    expect(afterDisconnect.connected).toBe(false)
    const afterJson = JSON.parse(readFileSync(cfgPath, 'utf8')) as { mcpServers: Record<string, unknown>; customKey: number }
    expect(afterJson.customKey).toBe(42)
    expect(afterJson.mcpServers['other']).toEqual({ command: 'python3', args: ['a.py'] })
    expect(afterJson.mcpServers[SERVER_NAME]).toBeUndefined()
  })

  it.each([
    ['workbuddy', '.workbuddy', 'mcp.json', '{"custom":42}'],
    ['dsh', '.dsh', 'cordis.patch.yml', '# 用户补丁\n[]\n'],
    ['codex', '.codex', 'config.toml', 'model = "gpt-5"\n']
  ] as const)('%s：读取失败时连接、断开均报错且不覆写，状态查询仍可用', async (id, dir, file, original) => {
    const homeDir = makeHome()
    const opts = { homeDir, scriptPath: '/mcp.cjs', infoPath: '/bridge.json' }
    const cfgPath = join(homeDir, dir, file)
    mkdirSync(join(homeDir, dir))
    writeFileSync(cfgPath, original)
    const error = Object.assign(new Error('读取失败'), { code: 'EIO' })
    vi.mocked(readFile).mockRejectedValue(error)

    await expect(connectMcpClient(id, opts)).rejects.toBe(error)
    await expect(disconnectMcpClient(id, opts)).rejects.toBe(error)
    expect(readFileSync(cfgPath, 'utf8')).toBe(original)
    expect((await getMcpClientsStatus(opts)).clients.find((c) => c.id === id)?.connected).toBe(false)
  })

  it('配置文件 JSON 损坏时报错且不修改原文件', async () => {
    const homeDir = makeHome()
    const wbDir = join(homeDir, '.workbuddy')
    const cfgPath = join(wbDir, 'mcp.json')
    mkdirSync(wbDir, { recursive: true })
    writeFileSync(cfgPath, '{ invalid json', 'utf8')

    const opts = {
      homeDir,
      scriptPath: '/mcp/teaching-plan-mcp.cjs',
      infoPath: '/bridge.json'
    }

    await expect(connectMcpClient('workbuddy', opts)).rejects.toThrow('格式不对')
    expect(readFileSync(cfgPath, 'utf8')).toBe('{ invalid json')
  })

  it('Claude 桌面版：写入应用数据目录下的 claude_desktop_config.json，用本软件的程序以 Node 方式运行脚本，保留其他设置', async () => {
    const homeDir = makeHome()
    const appDataDir = join(homeDir, 'AppData', 'Roaming')
    const cfgDir = join(appDataDir, 'Claude')
    const cfgPath = join(cfgDir, 'claude_desktop_config.json')
    mkdirSync(cfgDir, { recursive: true })
    writeFileSync(cfgPath, JSON.stringify({ mcpServers: { other: { command: 'x' } }, preferences: { a: 1 } }), 'utf8')
    const opts = {
      homeDir,
      appDataDir,
      appExecPath: 'C:\\Program Files\\教学案制作\\教学案制作.exe',
      scriptPath: join(homeDir, 'app', 'teaching-plan-mcp.cjs'),
      infoPath: join(homeDir, 'app', 'workbuddy-bridge.json')
    }
    expect((await getMcpClientsStatus(opts)).clients.find((c) => c.id === 'claude')).toMatchObject({ found: true, connected: false })
    const after = await connectMcpClient('claude', opts)
    expect(after.clients.find((c) => c.id === 'claude')?.connected).toBe(true)
    const json = JSON.parse(readFileSync(cfgPath, 'utf8'))
    expect(json.preferences).toEqual({ a: 1 })
    expect(json.mcpServers.other).toEqual({ command: 'x' })
    expect(json.mcpServers[SERVER_NAME]).toEqual({
      command: opts.appExecPath,
      args: [opts.scriptPath],
      env: { TEACHING_PLAN_BRIDGE: opts.infoPath, ELECTRON_RUN_AS_NODE: '1' }
    })
    await disconnectMcpClient('claude', opts)
    expect(JSON.parse(readFileSync(cfgPath, 'utf8')).mcpServers[SERVER_NAME]).toBeUndefined()
  })

  describe('DeepSeek Harness：~/.dsh/cordis.patch.yml', () => {
    const dshOpts = (homeDir: string) => ({
      homeDir,
      appExecPath: 'C:\\Program Files\\教学案制作\\教学案制作.exe',
      scriptPath: 'C:\\Users\\测试\\AppData\\Roaming\\TeachingPlan\\mcp\\teaching-plan-mcp.cjs',
      infoPath: 'C:\\Users\\测试\\AppData\\Roaming\\TeachingPlan\\workbuddy-bridge.json'
    })

    it('没有 .dsh 文件夹时显示未检测到，连接报错', async () => {
      const opts = dshOpts(makeHome())
      expect((await getMcpClientsStatus(opts)).clients.find((c) => c.id === 'dsh')).toMatchObject({ found: false, connected: false })
      await expect(connectMcpClient('dsh', opts)).rejects.toThrow('DeepSeek Harness')
    })

    it('文件不存在时新建；断开后留下 []（DSH 不接受空文件）', async () => {
      const homeDir = makeHome()
      mkdirSync(join(homeDir, '.dsh'))
      const cfgPath = join(homeDir, '.dsh', 'cordis.patch.yml')
      const opts = dshOpts(homeDir)
      const after = await connectMcpClient('dsh', opts)
      expect(after.clients.find((c) => c.id === 'dsh')?.connected).toBe(true)
      const text = readFileSync(cfgPath, 'utf8')
      expect(text).toContain('- insert:')
      expect(text).toContain('name: "@deepseek-ai/dsh-mcp-client"')
      expect(text).toContain(`command: ${JSON.stringify(opts.appExecPath)}`)
      expect(text).toContain(`args: [${JSON.stringify(opts.scriptPath)}]`)
      expect(text).toContain('"ELECTRON_RUN_AS_NODE": "1"')
      const off = await disconnectMcpClient('dsh', opts)
      expect(off.clients.find((c) => c.id === 'dsh')?.connected).toBe(false)
      expect(readFileSync(cfgPath, 'utf8').trim().endsWith('[]')).toBe(true)
    })

    it('[] 换成区块；已有其他补丁与注释、!!js 原样保留并留备份；重复连接不重复写入', async () => {
      const homeDir = makeHome()
      mkdirSync(join(homeDir, '.dsh'))
      const cfgPath = join(homeDir, '.dsh', 'cordis.patch.yml')
      const opts = dshOpts(homeDir)

      writeFileSync(cfgPath, '# 我的注释\n[]\n', 'utf8')
      await connectMcpClient('dsh', opts)
      const fromEmpty = readFileSync(cfgPath, 'utf8')
      expect(fromEmpty).not.toMatch(/^\[\]/m)
      expect(fromEmpty.startsWith('# 我的注释\n')).toBe(true)
      await disconnectMcpClient('dsh', opts)
      expect(readFileSync(cfgPath, 'utf8')).toBe('# 我的注释\n[]\n')

      const original = '# 用户补丁\n- id: agent-default-model\n  name: "@deepseek-ai/dsh-agent-default-model"\n  config:\n    model: !!js process.env.M\n'
      writeFileSync(cfgPath, original, 'utf8')
      rmSync(`${cfgPath}.teaching-plan.bak`, { force: true })
      await connectMcpClient('dsh', opts)
      await connectMcpClient('dsh', opts)
      const twice = readFileSync(cfgPath, 'utf8')
      expect(twice.startsWith(original)).toBe(true)
      expect(twice.split('id: mcp-teaching-plan').length).toBe(2)
      expect(readFileSync(`${cfgPath}.teaching-plan.bak`, 'utf8')).toBe(original)
      await disconnectMcpClient('dsh', opts)
      expect(readFileSync(cfgPath, 'utf8')).toBe(original)
    })

    it('不认识的写法（顶层是对象）时报错且不改动', async () => {
      const homeDir = makeHome()
      mkdirSync(join(homeDir, '.dsh'))
      const cfgPath = join(homeDir, '.dsh', 'cordis.patch.yml')
      writeFileSync(cfgPath, 'foo: 1\n', 'utf8')
      await expect(connectMcpClient('dsh', dshOpts(homeDir))).rejects.toThrow('没有改动它')
      expect(readFileSync(cfgPath, 'utf8')).toBe('foo: 1\n')
    })
  })

  describe('ChatGPT（Codex）：~/.codex/config.toml', () => {
    const codexOpts = (homeDir: string) => ({
      homeDir,
      appExecPath: 'C:\\Program Files\\教学案制作\\教学案制作.exe',
      scriptPath: 'C:\\Users\\测试\\AppData\\Roaming\\TeachingPlan\\mcp\\teaching-plan-mcp.cjs',
      infoPath: 'C:\\Users\\测试\\AppData\\Roaming\\TeachingPlan\\workbuddy-bridge.json'
    })

    it('没有 .codex 文件夹时显示未检测到，连接报错', async () => {
      const opts = codexOpts(makeHome())
      expect((await getMcpClientsStatus(opts)).clients.find((c) => c.id === 'codex')).toMatchObject({ found: false, connected: false })
      await expect(connectMcpClient('codex', opts)).rejects.toThrow('ChatGPT（Codex）')
    })

    it('config.toml 不存在时新建，用本软件以 Node 方式运行；断开后清空', async () => {
      const homeDir = makeHome()
      mkdirSync(join(homeDir, '.codex'))
      const cfgPath = join(homeDir, '.codex', 'config.toml')
      const opts = codexOpts(homeDir)

      const before = await getMcpClientsStatus(opts)
      expect(before.clients.find((c) => c.id === 'codex')).toMatchObject({ found: true, connected: false })

      const after = await connectMcpClient('codex', opts)
      expect(after.clients.find((c) => c.id === 'codex')?.connected).toBe(true)

      const text = readFileSync(cfgPath, 'utf8')
      expect(text).toContain('[mcp_servers.teaching-plan]')
      expect(text).toContain(`command = ${JSON.stringify(opts.appExecPath)}`)
      expect(text).toContain(`args = [${JSON.stringify(opts.scriptPath)}]`)
      expect(text).toContain('[mcp_servers.teaching-plan.env]')
      expect(text).toContain(`TEACHING_PLAN_BRIDGE = ${JSON.stringify(opts.infoPath)}`)
      expect(text).toContain('ELECTRON_RUN_AS_NODE = "1"')

      const off = await disconnectMcpClient('codex', opts)
      expect(off.clients.find((c) => c.id === 'codex')?.connected).toBe(false)
      expect(readFileSync(cfgPath, 'utf8')).toBe('')
    })

    it('已有 Codex 配置时保留注释与其他配置并留备份；重复连接不重复写入；断开后原样恢复', async () => {
      const homeDir = makeHome()
      mkdirSync(join(homeDir, '.codex'))
      const cfgPath = join(homeDir, '.codex', 'config.toml')
      const opts = codexOpts(homeDir)
      const original = [
        '# 用户自定义注释',
        'model = "gpt-5"',
        '[mcp_servers]',
        '',
        '[mcp_servers.node_repl]',
        "command = 'C:\\Codex\\node_repl.exe'",
        'args = []',
        '',
        '[mcp_servers.node_repl.env]',
        "CODEX_HOME = 'C:\\Users\\测试\\.codex'",
        '',
        '[desktop]',
        'localeOverride = "zh-CN"',
        ''
      ].join('\n')
      writeFileSync(cfgPath, original, 'utf8')

      await connectMcpClient('codex', opts)
      await connectMcpClient('codex', opts)
      const twice = readFileSync(cfgPath, 'utf8')
      expect(twice.startsWith(original)).toBe(true)
      expect(twice.split('[mcp_servers.teaching-plan]').length).toBe(2)
      expect(readFileSync(`${cfgPath}.teaching-plan.bak`, 'utf8')).toBe(original)

      await disconnectMcpClient('codex', opts)
      expect(readFileSync(cfgPath, 'utf8')).toBe(original)
    })

    it('兼容 Codex 改写后无标记注释且路径为单引号字面量的写法，且不误伤同名缀服务', async () => {
      const homeDir = makeHome()
      mkdirSync(join(homeDir, '.codex'))
      const cfgPath = join(homeDir, '.codex', 'config.toml')
      const opts = codexOpts(homeDir)
      const rewritten = [
        'model = "gpt-5"',
        '',
        '[mcp_servers.teaching-plan-extra]',
        'command = "other"',
        'args = ["other.js"]',
        '',
        '[mcp_servers."teaching-plan"]',
        `command = '${opts.appExecPath}'`,
        `args = ['${opts.scriptPath}']`,
        '',
        '[mcp_servers."teaching-plan".env]',
        `TEACHING_PLAN_BRIDGE = '${opts.infoPath}'`,
        'ELECTRON_RUN_AS_NODE = "1"',
        '',
        '[memories]',
        'use_memories = true',
        ''
      ].join('\n')
      writeFileSync(cfgPath, rewritten, 'utf8')

      expect((await getMcpClientsStatus(opts)).clients.find((c) => c.id === 'codex')?.connected).toBe(true)

      await connectMcpClient('codex', opts)
      const replaced = readFileSync(cfgPath, 'utf8')
      expect(replaced).toContain('[mcp_servers.teaching-plan-extra]')
      expect(replaced).not.toContain('[mcp_servers."teaching-plan"]')
      expect(replaced.split('[mcp_servers.teaching-plan]').length).toBe(2)

      await disconnectMcpClient('codex', opts)
      const afterDisconnect = readFileSync(cfgPath, 'utf8')
      expect(afterDisconnect).toContain('[mcp_servers.teaching-plan-extra]')
      expect(afterDisconnect).toContain('[memories]')
      expect(afterDisconnect).not.toContain('ELECTRON_RUN_AS_NODE')
      expect((await getMcpClientsStatus(opts)).clients.find((c) => c.id === 'codex')?.connected).toBe(false)
    })

    it('顶层使用内联表格 mcp_servers = {...} 或缺少结束标记时报错且不改动', async () => {
      const homeDir = makeHome()
      mkdirSync(join(homeDir, '.codex'))
      const cfgPath = join(homeDir, '.codex', 'config.toml')
      const opts = codexOpts(homeDir)

      writeFileSync(cfgPath, 'mcp_servers = { other = { command = "x" } }\n', 'utf8')
      await expect(connectMcpClient('codex', opts)).rejects.toThrow('没有改动它')
      expect(readFileSync(cfgPath, 'utf8')).toBe('mcp_servers = { other = { command = "x" } }\n')

      writeFileSync(cfgPath, '# >>> teaching-plan\n[mcp_servers.teaching-plan]\n', 'utf8')
      await expect(connectMcpClient('codex', opts)).rejects.toThrow('没有改动它')
      expect(readFileSync(cfgPath, 'utf8')).toBe('# >>> teaching-plan\n[mcp_servers.teaching-plan]\n')
    })

    it.each([
      '[mcp_servers]\nteaching-plan = { command = "node", args = ["old.cjs"] }',
      '[mcp_servers]\nteaching-plan.command = "node"',
      '["mcp_servers"]\n"teaching-plan" = { command = "node" }',
      "['mcp_servers']\n 'teaching-plan' . args = ['old.cjs']",
      'mcp_servers.teaching-plan.command = "node"',
      '"mcp_servers" . \'teaching-plan\' = { command = "node" }',
      "'mcp_servers' = { other = {} }"
    ])('拒绝内联或点分声明且原文件不变：%s', async (declaration) => {
      const homeDir = makeHome()
      mkdirSync(join(homeDir, '.codex'))
      const cfgPath = join(homeDir, '.codex', 'config.toml')
      const original = declaration + '\n'
      writeFileSync(cfgPath, original)
      await expect(connectMcpClient('codex', codexOpts(homeDir))).rejects.toThrow('没有改动它')
      expect(readFileSync(cfgPath, 'utf8')).toBe(original)
    })

    it('忽略注释、多行字符串、相似服务名和其他表中的同名键', async () => {
      const homeDir = makeHome()
      mkdirSync(join(homeDir, '.codex'))
      const cfgPath = join(homeDir, '.codex', 'config.toml')
      const original = [
        '# mcp_servers = {}',
        'note = """',
        'mcp_servers.teaching-plan.command = "node"',
        '# >>> teaching-plan',
        '"""',
        '[mcp_servers]',
        '# teaching-plan = {}',
        "description = '''",
        'teaching-plan.command = "node"',
        "'''",
        'teaching-plan-extra.command = "other"',
        '[desktop]',
        'teaching-plan = true',
        ''
      ].join('\n')
      writeFileSync(cfgPath, original)
      const opts = codexOpts(homeDir)
      await connectMcpClient('codex', opts)
      await disconnectMcpClient('codex', opts)
      expect(readFileSync(cfgPath, 'utf8')).toBe(original)
    })

    it.each([
      ['普通表', [
        '# 本地搜索',
        '[mcp_servers.search]',
        'command = "search"',
        'args = ["--local"]',
        '[projects."/home/teacher/work"]',
        'trust_level = "trusted"'
      ].join('\n')],
      ['表数组', '[[plugins]]\nname = "keep"']
    ])('标记内混入%s时，重连与直接断开都只清理 teaching-plan', async (_, others) => {
      const homeDir = makeHome()
      mkdirSync(join(homeDir, '.codex'))
      const cfgPath = join(homeDir, '.codex', 'config.toml')
      const opts = codexOpts(homeDir)
      const original = [
        '# >>> teaching-plan',
        '[mcp_servers.teaching-plan]',
        'args = ["old.cjs"]',
        others,
        '[mcp_servers.teaching-plan.env]',
        'OLD_KEY = "old"',
        '# <<< teaching-plan',
        ''
      ].join('\n')
      writeFileSync(cfgPath, original)
      await connectMcpClient('codex', opts)
      const next = readFileSync(cfgPath, 'utf8')
      expect(next).toContain(others)
      expect(next).toContain(`args = [${JSON.stringify(opts.scriptPath)}]`)
      expect(next).not.toMatch(/old\.cjs|OLD_KEY/)
      expect(next.match(/\[mcp_servers\.teaching-plan\]/g)).toHaveLength(1)
      expect(next.match(/# >>> teaching-plan/g)).toHaveLength(1)

      writeFileSync(cfgPath, original)
      await disconnectMcpClient('codex', opts)
      expect(readFileSync(cfgPath, 'utf8')).toBe(others + '\n')
    })

    it('支持自定义 codexHome（对应 CODEX_HOME 环境变量）', async () => {
      const homeDir = makeHome()
      const customCodex = join(homeDir, 'custom-codex')
      mkdirSync(customCodex)
      const opts = { ...codexOpts(homeDir), codexHome: customCodex }

      const after = await connectMcpClient('codex', opts)
      expect(after.clients.find((c) => c.id === 'codex')).toMatchObject({
        found: true,
        connected: true,
        configPath: join(customCodex, 'config.toml')
      })
    })
  })
})
