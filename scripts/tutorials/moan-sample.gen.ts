/**
 * 生成“从墨案导入”教程用的教学案：用仓库中的真实墨案教案样本（test/fixtures/moan/show-3829.json）
 * 走软件自己的转换代码（与 main/moan-import.ts 相同的转换与设置），写成 .tplan。
 * 样本中没有图片文件（墨案图片在腾讯云上），图片会缺失。
 * 由 tutorials/import-moan.cjs 调用：MOAN_SAMPLE_OUT=<输出 .tplan> npx vitest run --config scripts/tutorials/moan-sample.vitest.mts
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { it } from 'vitest'
import { convertMoanPlan, type MoanPlanShow } from '@core/import/moan/convert'
import { createEmptyBundle } from '@core/model/factory'
import { encodeBundle } from '@core/project-file/codec'
import { DEFAULT_PRESET_ID, getPreset } from '@core/presets'

it('生成墨案导入示例', async () => {
  const show = JSON.parse(readFileSync('test/fixtures/moan/show-3829.json', 'utf8')) as MoanPlanShow
  const preset = getPreset(DEFAULT_PRESET_ID)
  const result = convertMoanPlan(show, new Map(), preset.sectionNames)
  const bundle = createEmptyBundle()
  bundle.project.meta.title = result.title
  bundle.project.presetId = preset.id
  bundle.project.blocks = result.blocks
  bundle.project.header = { ...bundle.project.header, left: '秋季学期', right: result.headerRight }
  bundle.project.layout = { ...bundle.project.layout, difficultyDisplay: 'none', questionFields: { review: true, important: true } }
  const out = process.env['MOAN_SAMPLE_OUT']!
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, await encodeBundle(bundle, { appVersion: '0.4.0' }))
})
