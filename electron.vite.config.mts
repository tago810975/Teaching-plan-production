import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { stopTogether } from './scripts/dev/stop-together'

// 三个进程共用的路径别名。core 与 shared 是纯 TypeScript，不依赖 Electron 或 DOM。
const DEV_HOST = '127.0.0.1'
const DEV_PORT = Number(process.env['TP_DEV_PORT'] ?? 5173)

const alias = {
  '@core': resolve(import.meta.dirname, 'src/core'),
  '@shared': resolve(import.meta.dirname, 'src/shared')
}

export default defineConfig({
  main: {
    resolve: { alias }
  },
  preload: {
    resolve: { alias },
    // index：主窗口；moan：墨案采集窗口（在页面里记录接口请求）
    build: {
      rollupOptions: {
        input: {
          index: resolve(import.meta.dirname, 'src/preload/index.ts'),
          moan: resolve(import.meta.dirname, 'src/preload/moan.ts')
        }
      }
    }
  },
  renderer: {
    resolve: {
      alias: { ...alias, '@renderer': resolve(import.meta.dirname, 'src/renderer/src') }
    },
    // stopTogether：关掉终端或软件时开发服务器一起停止，并结束上次留在后台的开发服务器（见 scripts/dev/stop-together.ts）
    plugins: [react(), stopTogether(import.meta.dirname, DEV_HOST, DEV_PORT)],
    server: {
      host: DEV_HOST,
      port: DEV_PORT
    }
  }
})
