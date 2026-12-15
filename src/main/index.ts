/// <reference types="electron-vite/node" />
/** 启动应用，处理文件关联、主窗口和退出确认。 */
import { app, BrowserWindow, dialog, Menu, shell } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { IPC, type MenuCommand } from '@shared/ipc'
import { themeInfo } from '@shared/themes'
import { quitWithDevServer } from './dev-lifecycle'
import { registerWorkBuddyIpc, startWorkBuddy } from './workbuddy'
import { buildAppMenu } from './menu'
import { openMoanWindow } from './moan-window'
import { loadUserTemplates } from './user-templates'
import { disposePdfWorkers } from './pdf-export'
import { stopKbProcess } from './kb-dlc'
import { isProjectFilePath } from './project-io'
import { getTheme, getThemeEffectsOff } from './library'
import { registerIpc } from './ipc/register'
import wordWorkerPath from './word-worker?modulePath'
import { closeWordWorker, setWordWorkerPath } from './word-reader'

const APP_DISPLAY_NAME = '教学案制作'

let mainWindow: BrowserWindow | null = null
/** 启动时或窗口创建前收到的待打开文件 */
let pendingFile: string | null = findProjectArg(process.argv)
let windowDirty = false
/** 未保存的教学案名称（所有标签页） */
let dirtyTitles: string[] = []
let closeConfirmed = false

// ---------- 单实例：再次双击 .tplan 文件时交给已打开的窗口 ----------

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  // 部分网络配置工具会拦截 UDP 443（QUIC），禁用 QUIC 可避免墨案等 HTTPS/WSS 连接等待回退
  app.commandLine.appendSwitch('disable-quic')

  app.on('second-instance', (_event, argv) => {
    const file = findProjectArg(argv)
    if (mainWindow !== null) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
      if (file !== null) mainWindow.webContents.send(IPC.openFileRequest, file)
    }
  })

  // macOS 通过 open-file 事件传递要打开的文件（可能早于 ready）
  app.on('open-file', (event, filePath) => {
    event.preventDefault()
    if (mainWindow !== null) mainWindow.webContents.send(IPC.openFileRequest, filePath)
    else pendingFile = filePath
  })

  app.whenReady().then(async () => {
    quitWithDevServer()
    setWordWorkerPath(wordWorkerPath)
    registerIpc({
      displayName: APP_DISPLAY_NAME,
      openMoan,
      takeStartupFile() {
        const file = pendingFile
        pendingFile = null
        return file
      },
      setDirtyTitles(titles) {
        dirtyTitles = titles
        windowDirty = titles.length > 0
      },
      confirmClose() {
        closeConfirmed = true
      }
    })
    registerWorkBuddyIpc()
    // 与 WorkBuddy 的本机服务（WorkBuddy 识别题目图片后把结果交回“从图片导入”窗口）
    void startWorkBuddy().catch((err) => console.error('WorkBuddy 本机服务启动失败', err))
    // 先读取用户模板（“教学案库\模板”），新建、打开教学案时才找得到自制的预设
    try {
      await loadUserTemplates()
    } catch (err) {
      console.error('读取用户模板失败', err)
    }
    void createWindow()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) void createWindow()
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })

  app.on('before-quit', () => {
    closeWordWorker()
    disposePdfWorkers()
    stopKbProcess()
  })
}

// ---------- 窗口 ----------

async function createWindow(): Promise<void> {
  windowDirty = false
  closeConfirmed = false
  // 先读出配色主题：窗口底色与界面一致，打开时不闪；主题通过地址参数交给界面，首帧就是对的颜色
  const theme = await getTheme()
  // 当前主题关掉的动效也一并交给界面，首帧就不播放
  const fxOff = ((await getThemeEffectsOff())[theme] ?? []).join(' ')

  const iconPath = join(app.getAppPath(), 'build/icon.png')
  const win = new BrowserWindow({
    icon: process.platform !== 'darwin' && existsSync(iconPath) ? iconPath : undefined,
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 680,
    title: APP_DISPLAY_NAME,
    show: false,
    backgroundColor: themeInfo(theme).windowBackground,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  })
  mainWindow = win

  Menu.setApplicationMenu(
    buildAppMenu((command: MenuCommand) => win.webContents.send(IPC.menuCommand, command), {
      moanImport: () => openMoan(win)
    })
  )

  win.once('ready-to-show', () => {
    win.maximize()
    win.show()
  })

  // 禁止页面跳转和弹出新窗口；外部链接交给系统浏览器
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })

  win.on('close', (event) => {
    if (!windowDirty || closeConfirmed) return
    event.preventDefault()
    const many = dirtyTitles.length > 1
    const response = dialog.showMessageBoxSync(win, {
      type: 'question',
      buttons: [many ? '全部保存' : '保存', '不保存', '取消'],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
      message: many ? `有 ${dirtyTitles.length} 个教学案未保存，是否保存？` : `是否保存对“${dirtyTitles[0] ?? '当前教学案'}”的修改？`,
      detail: `${many ? dirtyTitles.map((t) => `· ${t}`).join('\n') + '\n\n' : ''}如果不保存，所做的修改将会丢失。`
    })
    if (response === 0) {
      win.webContents.send(IPC.saveBeforeClose)
    } else if (response === 1) {
      closeConfirmed = true
      win.close()
    }
  })

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null
      disposePdfWorkers()
    }
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devUrl !== undefined) {
    const url = new URL(devUrl)
    url.searchParams.set('theme', theme)
    url.searchParams.set('fxoff', fxOff)
    void win.loadURL(url.toString())
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'), { query: { theme, fxoff: fxOff } })
  }
}

/** 墨案窗口：导入完成后在主窗口打开 */
function openMoan(win: BrowserWindow): void {
  openMoanWindow(win, {
    openInMain: (filePath) => {
      if (!win.isDestroyed()) win.webContents.send(IPC.openFileRequest, filePath)
    },
    focusMain: () => {
      if (win.isDestroyed()) return
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })
}

function findProjectArg(argv: readonly string[]): string | null {
  // 打包后 argv[0] 是程序本身；开发时还有 electron 和脚本路径，统一按扩展名查找
  return argv.slice(1).find(isProjectFilePath) ?? null
}
