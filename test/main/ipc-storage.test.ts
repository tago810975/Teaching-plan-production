import { mkdtemp, rm, utimes } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { dialog } from 'electron'
import { createEmptyBundle } from '@core/model/factory'
import { writeProjectFile } from '../../src/main/project-io'
import type { RendererApi, Result } from '@shared/ipc'

// 串起真实 preload、IPC 注册和磁盘操作，仅替换 Electron 传输层和系统路径。
let api: RendererApi
let root: string
const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>()
vi.mock('electron', () => ({
  BrowserWindow: { fromWebContents: () => null },
  dialog: { showOpenDialog: vi.fn() },
  app: {
    getPath: () => root, getVersion: () => 'test', isPackaged: false,
    getAppPath: () => process.cwd(), addRecentDocument: vi.fn()
  },
  contextBridge: { exposeInMainWorld: (_key: string, bridge: RendererApi) => { api = bridge } },
  ipcMain: {
    handle: (name: string, fn: (event: unknown, ...args: unknown[]) => unknown) => handlers.set(name, fn),
    on: vi.fn()
  },
  ipcRenderer: {
    invoke: async (name: string, ...args: unknown[]) => structuredClone(await handlers.get(name)!({}, ...structuredClone(args)))
  }
}))
const { registerIpc } = await import('../../src/main/ipc/register')
await import('../../src/preload/index')
registerIpc({ displayName: '测试', takeStartupFile: () => null, openMoan: vi.fn(), setDirtyTitles: vi.fn(), confirmClose: vi.fn() })

function value<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.error)
  return result.value
}

it('从预加载接口新建、保存、分组、改名、重新打开并导出，列表与磁盘保持一致', async () => {
  root = await mkdtemp(join(tmpdir(), 'tp-ipc-'))
  try {
    await api.reloadTemplates()
    const { filePath, bundle } = value(await api.createProject({
      title: '课件', dir: null, templateId: 'physics-default', presetId: 'lesson-v1'
    }))
    bundle.project.header.right = '高二'
    expect(value(await api.saveProject({ filePath, bundle, saveAs: false, suggestedName: '课件' }))).toBe(filePath)
    await Promise.all([
      api.setMathUpright(false),
      api.setHomeOrganization({ pinnedFolders: [], docGroups: [{ id: 'g', name: '组', files: [filePath] }] })
    ])
    const renamed = value(await api.renameFile(filePath, '复习'))
    expect((await api.getHomeOrganization()).docGroups[0]?.files).toEqual([renamed])
    expect(value(await api.listProjects()).items).toMatchObject([{ filePath: renamed, status: 'ok', openedAt: expect.any(String) }])
    expect(value(await api.listGroupFiles([filePath, renamed])).map(item => item.status)).toEqual(['missing', 'ok'])
    const opened = value(await api.openProjectAt(renamed))
    expect(opened.bundle.project.header.right).toBe('高二')
    expect(opened.bundle.project.meta.title).toBe('复习')
    expect(await api.getMathUpright()).toBe(false)
    const result = value(await api.exportWord({
      bundle: opened.bundle, dir: root, baseName: '复习', projectPath: renamed, variants: ['teacher'], replacementAssets: {}
    }))
    expect(result.files).toEqual([join(root, '(T)复习.docx')])
    expect(await api.defaultExportDir(renamed)).toBe(root)
    expect(value(await api.listFolder(root)).entries.some(entry => entry.name === '(T)复习.docx')).toBe(true)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('首页打开库外旧学案，无需保存即更新最近记录，重复打开不重复列出', async () => {
  root = await mkdtemp(join(tmpdir(), 'tp-open-'))
  try {
    const filePath = join(root, '旧学案.tplan')
    await writeProjectFile(filePath, createEmptyBundle(), 'test')
    const old = new Date('2020-01-01T00:00:00Z')
    await utimes(filePath, old, old)
    for (let i = 0; i < 2; i++) {
      vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({ canceled: false, filePaths: [filePath] })
      expect(value(await api.openProject())?.filePath).toBe(filePath)
      const { items } = value(await api.listProjects())
      expect(items).toMatchObject([{ filePath, inLibrary: false, modifiedAt: old.toISOString() }])
      expect(Date.parse(items[0]!.openedAt!)).toBeGreaterThan(old.getTime())
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
