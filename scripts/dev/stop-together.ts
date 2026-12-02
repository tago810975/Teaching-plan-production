/**
 * 开发时（npm run dev）让开发服务器与软件一起停止。
 *
 * 在 Windows 的 Git Bash（mintty）中直接关掉终端窗口时，node 收不到挂断信号，开发服务器会留在后台，
 * 继续占着 5173 端口：下次 npm run dev 只能换到 5174，旧的进程还得去任务管理器里结束。这里做三件事：
 * 1. 终端关闭（标准输入的管道断开）或收到挂断信号时，开发服务器退出；
 * 2. 启动时如果端口被本项目上次留下的开发服务器占着，先结束它（只认本项目的，不会动其他程序）；
 * 3. 开发服务器提供 /__tp_dev_server，返回进程号与项目目录，供第 2 条识别。
 * 软件这边：开发版的主进程发现开发服务器（父进程）不在了就退出，见 src/main/dev-lifecycle.ts。
 * 打包后的软件不受影响（只在 vite serve 时生效）。
 */
import { fstatSync } from 'node:fs'
import type { Plugin } from 'vite'

const ENDPOINT = '/__tp_dev_server'

interface DevServerInfo {
  pid: number
  root: string
}

async function probe(host: string, port: number): Promise<DevServerInfo | null> {
  try {
    const res = await fetch(`http://${host}:${port}${ENDPOINT}`, { signal: AbortSignal.timeout(800) })
    if (!res.ok) return null
    const info = (await res.json()) as Partial<DevServerInfo>
    return typeof info.pid === 'number' && typeof info.root === 'string' ? { pid: info.pid, root: info.root } : null
  } catch {
    return null
  }
}

const isPipe = (fd: number): boolean => {
  try {
    return fstatSync(fd).isFIFO()
  } catch {
    return false
  }
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

export function stopTogether(root: string, host: string, port: number): Plugin {
  return {
    name: 'tp-dev-stop-together',
    apply: 'serve',
    async config() {
      // 上次留下的开发服务器（同一项目目录）：结束它，端口让出来
      const old = await probe(host, port)
      if (old === null || old.pid === process.pid || old.root !== root) return
      console.log(`[dev] 结束上次留在后台的开发服务器（进程 ${old.pid}）`)
      try {
        process.kill(old.pid)
      } catch {
        return
      }
      for (let i = 0; i < 30 && alive(old.pid); i++) await new Promise((r) => setTimeout(r, 100))
    },
    configureServer(server) {
      server.middlewares.use(ENDPOINT, (_req, res) => {
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ pid: process.pid, root } satisfies DevServerInfo))
      })
      const stop = (): void => process.exit(0)
      process.once('SIGHUP', stop)
      // 终端窗口关闭：标准输入的管道断开（Git Bash 中标准输入是管道）。
      // 只在标准输入是管道时监听：读到结尾后标准输入随之关闭，若一开始就是空的（如 /dev/null），
      // electron-vite 随后启动软件时继承不到标准输入，会启动失败
      if (isPipe(0)) {
        const started = Date.now()
        const onEnd = (): void => {
          if (Date.now() - started > 3000) stop()
        }
        process.stdin.on('end', onEnd)
        process.stdin.on('close', onEnd)
        process.stdin.on('error', onEnd)
        process.stdin.resume()
      }
    }
  }
}
