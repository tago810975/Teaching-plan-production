/**
 * 应用菜单。快捷键统一用 CmdOrCtrl，在 Windows 上是 Ctrl，在 macOS 上是 Command。
 */
import { app, BrowserWindow, Menu, type MenuItemConstructorOptions } from 'electron'
import type { MenuCommand } from '@shared/ipc'

/** 由主进程自己处理、不经过界面的菜单动作 */
export interface MainMenuActions {
  /** 打开墨案（老教学案系统）窗口，登录后导入教案 */
  moanImport: () => void
}

export function buildAppMenu(send: (command: MenuCommand) => void, actions: MainMenuActions): Menu {
  const isMac = process.platform === 'darwin'
  const isDev = !app.isPackaged

  const fileMenu: MenuItemConstructorOptions = {
    label: '文件',
    submenu: [
      { label: '新建', accelerator: 'CmdOrCtrl+N', click: () => send('new') },
      { label: '打开…', accelerator: 'CmdOrCtrl+O', click: () => send('open') },
      { type: 'separator' },
      { label: '保存', accelerator: 'CmdOrCtrl+S', click: () => send('save') },
      { label: '另存为…', accelerator: 'CmdOrCtrl+Shift+S', click: () => send('save-as') },
      { type: 'separator' },
      { label: '导出 Word…', accelerator: 'CmdOrCtrl+E', click: () => send('export-word') },
      { label: '导出 PDF…', accelerator: 'CmdOrCtrl+Shift+E', click: () => send('export-pdf') },
      { type: 'separator' },
      { label: '从墨案导入…', click: () => actions.moanImport() },
      { type: 'separator' },
      { label: '关闭当前标签页', accelerator: 'CmdOrCtrl+W', click: () => send('close') },
      ...(isMac ? [] : [{ type: 'separator' } as const, { label: '退出', role: 'quit' } as const])
    ]
  }

  const editMenu: MenuItemConstructorOptions = {
    label: '编辑',
    submenu: [
      // 撤销 / 重做整个教学案的修改（不只是输入框里的文字）。快捷键只在菜单中显示、不向系统注册，
      // 由界面统一处理 Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z（对话框中仍是输入框自己的撤销）
      { label: '撤销', accelerator: 'CmdOrCtrl+Z', registerAccelerator: false, click: () => send('undo') },
      { label: '重做', accelerator: isMac ? 'Cmd+Shift+Z' : 'Ctrl+Y', registerAccelerator: false, click: () => send('redo') },
      { type: 'separator' },
      { label: '剪切', role: 'cut' },
      { label: '复制', role: 'copy' },
      { label: '粘贴', role: 'paste' },
      { label: '全选', role: 'selectAll' }
    ]
  }

  const viewMenu: MenuItemConstructorOptions = {
    label: '视图',
    submenu: [
      { label: '放大界面', click: (_item, win) => { if (win instanceof BrowserWindow) win.webContents.setZoomLevel(Math.min(3, win.webContents.getZoomLevel() + 0.5)) } },
      { label: '缩小界面', click: (_item, win) => { if (win instanceof BrowserWindow) win.webContents.setZoomLevel(Math.max(-3, win.webContents.getZoomLevel() - 0.5)) } },
      { label: '界面实际大小', click: (_item, win) => { if (win instanceof BrowserWindow) win.webContents.setZoomLevel(0) } },
      { type: 'separator' },
      { label: '全屏', role: 'togglefullscreen' },
      ...(isDev
        ? [
            { type: 'separator' } as const,
            { label: '重新加载', role: 'reload' } as const,
            { label: '开发者工具', role: 'toggleDevTools' } as const
          ]
        : [])
    ]
  }

  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { label: `关于 ${app.name}`, role: 'about' },
              { type: 'separator' },
              { label: `隐藏 ${app.name}`, role: 'hide' },
              { label: '隐藏其他', role: 'hideOthers' },
              { type: 'separator' },
              { label: `退出 ${app.name}`, role: 'quit' }
            ]
          } satisfies MenuItemConstructorOptions
        ]
      : []),
    fileMenu,
    editMenu,
    viewMenu
  ]

  return Menu.buildFromTemplate(template)
}
