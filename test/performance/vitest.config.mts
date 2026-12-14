import { defineConfig } from 'vitest/config'
import base from '../../vitest.config.mjs'

// 大样本测试单独运行，避免与日常测试争用磁盘和 CPU。
export default defineConfig({
  ...base,
  test: { include: ['test/performance/*.perf.ts'], testTimeout: 180_000, pool: 'forks', execArgv: ['--expose-gc'] }
})
