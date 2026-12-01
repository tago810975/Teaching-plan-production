import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

const root = resolve(import.meta.dirname, '../..')
export default defineConfig({
  root,
  resolve: { alias: { '@core': resolve(root, 'src/core'), '@shared': resolve(root, 'src/shared') } },
  test: { include: ['scripts/tutorials/moan-sample.gen.ts'], environment: 'node' }
})
