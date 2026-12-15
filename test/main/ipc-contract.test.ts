import { beforeEach, expect, it, vi } from 'vitest'
import { IPC } from '@shared/ipc'

// 运行实际的启动注册流程，在读取模板处停下，避免创建窗口或连接外部客户端。
const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>()
const events = new Map<string, (event: unknown, ...args: unknown[]) => void>()
const appEvents = new Map<string, (...args: unknown[]) => void>()
const fromWebContents = vi.fn()
const promptSave = vi.fn()
const pick = vi.fn()
const remember = vi.fn()
const importFiles = vi.fn()
const create = vi.fn()
const word = vi.fn()
const pdf = vi.fn()
vi.mock('electron', () => ({
  app: {
    requestSingleInstanceLock: () => true, commandLine: { appendSwitch: vi.fn() },
    on: (name: string, fn: (...args: unknown[]) => void) => appEvents.set(name, fn),
    whenReady: async () => undefined
  },
  BrowserWindow: { fromWebContents },
  dialog: { showOpenDialog: pick, showSaveDialog: pick, showMessageBox: promptSave },
  ipcMain: {
    handle: (name: string, fn: (event: unknown, ...args: unknown[]) => unknown) => {
      if (handlers.has(name)) throw new Error('重复注册 ' + name)
      handlers.set(name, fn)
    },
    on: (name: string, fn: (event: unknown, ...args: unknown[]) => void) => {
      if (events.has(name)) throw new Error('重复注册 ' + name)
      events.set(name, fn)
    }
  }
}))
vi.mock('../../src/main/dev-lifecycle', () => ({ quitWithDevServer: vi.fn() }))
vi.mock('../../src/main/workbuddy', () => ({ registerWorkBuddyIpc: vi.fn(), startWorkBuddy: async () => {} }))
vi.mock('../../src/main/user-templates', () => ({ loadUserTemplates: () => new Promise(() => {}) }))
vi.mock('../../src/main/library', () => ({ createProject: create }))
vi.mock('../../src/main/import-io', () => ({ importDocxFiles: importFiles }))
// ?modulePath 由 electron-vite 构建时替换成路径，Vitest 不执行线程入口。
vi.mock('../../src/main/word-worker?modulePath', () => ({ default: 'word-worker.js' }))
vi.mock('../../src/main/export-io', () => ({ exportWord: word }))
vi.mock('../../src/main/pdf-export', () => ({ exportPdf: pdf }))
vi.mock('../../src/main/dialog-dirs', () => ({
  dialogDir: async () => '.', rememberDialogDir: vi.fn(), rememberExportDir: remember
}))
await import('../../src/main/index')

const invoke = async (name: string, ...args: unknown[]) => handlers.get(name)!({ sender: {} }, ...args)
beforeEach(() => {
  vi.resetAllMocks()
  fromWebContents.mockReturnValue(null)
})

it('主窗口请求和单向事件的名称及注册方式保持一致', () => {
  expect({ requests: [...handlers.keys()].sort(), events: [...events.keys()].sort() }).toMatchSnapshot()
})

it('窗口创建前收到的工程只交给界面一次', async () => {
  const preventDefault = vi.fn()
  appEvents.get('open-file')!({ preventDefault }, '开学.tplan')
  expect(preventDefault).toHaveBeenCalledOnce()
  expect(await invoke(IPC.getStartupFile)).toBe('开学.tplan')
  expect(await invoke(IPC.getStartupFile)).toBeNull()
})

it('标题只显示当前标签页的修改状态，确认后关闭请求所属窗口', () => {
  const win = { setTitle: vi.fn(), setDocumentEdited: vi.fn(), close: vi.fn() }
  fromWebContents.mockReturnValue(win)
  const event = { sender: {} }
  for (const dirty of [true, false]) {
    events.get(IPC.setWindowState)!(event, { title: '当前', dirty, dirtyTitles: ['另一份'] })
    expect(win.setTitle).toHaveBeenLastCalledWith((dirty ? '● ' : '') + '当前 - 教学案制作')
  }
  expect(win.close).not.toHaveBeenCalled()
  events.get(IPC.confirmClose)!(event)
  expect(win.close).toHaveBeenCalledOnce()
})

it.each(['save', 'discard', 'cancel'])('关闭标签时返回 %s', async decision => {
  promptSave.mockResolvedValue({ response: ['save', 'discard', 'cancel'].indexOf(decision) })
  expect(await invoke(IPC.askSaveChanges, '当前')).toBe(decision)
})

it('取消选择不产生读写，也不返回失败', async () => {
  pick.mockResolvedValue({ canceled: true, filePaths: [] })
  for (const name of [IPC.createFromDocx, IPC.importDocx, IPC.openProject, IPC.saveProject]) {
    expect(await invoke(name, { filePath: null, suggestedName: '取消' })).toEqual({ ok: true, value: null })
  }
  expect(importFiles).not.toHaveBeenCalled()
  expect(create).not.toHaveBeenCalled()
})

it.each([['首标题', '首标题'], [undefined, '试卷.01']])('两个 Word 新建入口使用相同标题和报告（%s）', async (firstTitle, title) => {
  const path = '试卷.01.DOCX'
  const imported = { firstTitle, blocks: [], assets: {}, report: { questionCount: 0 } }
  const opened = { filePath: '新建.tplan' }
  pick.mockResolvedValue({ canceled: false, filePaths: [path] })
  importFiles.mockResolvedValue(imported)
  create.mockResolvedValue(opened)
  const expected = { ok: true, value: { opened, report: imported.report } }
  expect(await invoke(IPC.createFromDocx, 'tpl', 'preset')).toEqual(expected)
  expect(await invoke(IPC.createFromDocxAt, path, 'tpl', 'preset')).toEqual(expected)
  expect(pick).toHaveBeenCalledTimes(1)
  for (const i of [1, 2]) {
    expect(importFiles).toHaveBeenNthCalledWith(i, [path], 'preset')
    expect(create).toHaveBeenNthCalledWith(i, title, null, 'tpl', imported, 'preset')
  }
})

it('指定 Word 不存在时返回原提示', async () => {
  importFiles.mockRejectedValue({ code: 'ENOENT' })
  expect(await invoke(IPC.createFromDocxAt, 'missing.docx')).toEqual({ ok: false, error: '文件不存在，可能已被移动或删除。' })
  expect(create).not.toHaveBeenCalled()
})

it('Word 新建支持按目标位置保存到教学案库、Word 同目录或自定义文件夹', async () => {
  const docxPath = 'D:\\资料\\物理\\6.电磁感应.docx'
  const imported = { firstTitle: '电磁感应', blocks: [], assets: {}, report: { questionCount: 1 } }
  const opened = { filePath: 'D:\\资料\\物理\\电磁感应.tplan' }
  pick.mockResolvedValue({ canceled: false, filePaths: [docxPath] })
  importFiles.mockResolvedValue(imported)
  create.mockResolvedValue(opened)

  await invoke(IPC.createFromDocx, 'tpl', 'preset', { mode: 'same-dir' })
  expect(create).toHaveBeenLastCalledWith('电磁感应', 'D:\\资料\\物理', 'tpl', imported, 'preset')

  await invoke(IPC.createFromDocxAt, docxPath, 'tpl', 'preset', { mode: 'same-dir' })
  expect(create).toHaveBeenLastCalledWith('电磁感应', 'D:\\资料\\物理', 'tpl', imported, 'preset')

  await invoke(IPC.createFromDocxAt, docxPath, 'tpl', 'preset', { mode: 'custom', dir: 'D:\\高二物理\\讲义' })
  expect(create).toHaveBeenLastCalledWith('电磁感应', 'D:\\高二物理\\讲义', 'tpl', imported, 'preset')

  await invoke(IPC.createFromDocxAt, docxPath, 'tpl', 'preset', { mode: 'library' })
  expect(create).toHaveBeenLastCalledWith('电磁感应', null, 'tpl', imported, 'preset')
})

for (const [channel, run, prefix] of [[IPC.exportWord, word, '导出失败'], [IPC.exportPdf, pdf, '导出 PDF 失败']] as const) {
  it(channel + ' 成功后记录路径，记忆失败不影响导出结果', async () => {
    const value = { files: ['file'] }
    run.mockResolvedValue(value)
    remember.mockRejectedValue(new Error('只读'))
    for (const projectPath of ['a.tplan', undefined]) {
      const req = { dir: 'out', projectPath }
      expect(await invoke(channel, req)).toEqual({ ok: true, value })
      expect(run).toHaveBeenLastCalledWith(req)
      expect(remember).toHaveBeenLastCalledWith(projectPath ?? null, 'out')
    }
  })

  it(channel + ' 失败保留提示且不记忆路径', async () => {
    run.mockRejectedValue({ code: 'ENOSPC' })
    expect(await invoke(channel, { dir: 'out' })).toEqual({ ok: false, error: prefix + '：磁盘空间不足。' })
    expect(remember).not.toHaveBeenCalled()
  })
}
