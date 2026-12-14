// 只替换测试构建的主入口，预加载脚本和打印界面沿用生产配置。
import { resolve } from 'node:path'
import base from './electron.vite.config.mts'

export default {
  ...base,
  main: {
    ...base.main,
    build: { rollupOptions: { input: { index: resolve('test/regression/print.ts') } } }
  }
}
