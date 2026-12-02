import { app } from 'electron'

/**
 * 开发版（npm run dev）：开发服务器（父进程）不在了，软件也退出。
 * 否则在 Git Bash 中关掉终端后，开发服务器被结束，软件窗口还开着但已经连不上页面。
 * 开发服务器在软件关闭时会自行退出（electron-vite），两边就总是一起停止。打包后的软件不做这件事。
 */
export function quitWithDevServer(): void {
  if (app.isPackaged || process.env['ELECTRON_RENDERER_URL'] === undefined) return
  const parent = process.ppid
  if (parent <= 1) return
  const timer = setInterval(() => {
    try {
      process.kill(parent, 0)
    } catch {
      clearInterval(timer)
      app.quit()
    }
  }, 2000)
  timer.unref()
}
