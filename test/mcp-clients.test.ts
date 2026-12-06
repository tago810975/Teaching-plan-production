import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { connectMcpClient, disconnectMcpClient, getMcpClientsStatus, SERVER_NAME } from '../src/main/mcp-clients'

describe('多客户端 MCP 配置管理（WorkBuddy / Antigravity）', () => {
  const dirs: string[] = []
  const makeHome = (): string => {
    const d = mkdtempSync(join(tmpdir(), 'tp-mcp-'))
    dirs.push(d)
    return d
  }

  afterEach(() => {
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
})
