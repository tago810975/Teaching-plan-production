import { describe, expect, it, vi } from 'vitest'
import { createEmptyProject, createQuestion, para } from '@core/model/factory'
import type { Asset } from '@core/model/types'

vi.mock('electron', () => ({
  app: { isPackaged: false },
  BrowserWindow: vi.fn(),
  ipcMain: { on: vi.fn(), removeListener: vi.fn() }
}))

vi.mock('../src/main/library', () => ({
  getMathUpright: vi.fn(async () => true)
}))

vi.mock('../src/main/user-templates', () => ({
  currentCatalog: vi.fn(() => ({ builtin: [], user: [], presets: [], builtinOverrides: {} }))
}))

const { pickDeltaAssets } = await import('../src/main/pdf-export')

const makeAsset = (id: string, byte: number): Asset => ({
  id,
  mime: 'image/png',
  data: new Uint8Array([byte])
})

describe('PDF 导出资源增量传输', () => {
  it('剔除未引用图片并按 loadedIds 去重，重复导出增量为空', () => {
    const project = createEmptyProject()
    project.blocks = [
      {
        id: 'q1',
        type: 'question',
        question: createQuestion({
          stem: [para('题目')],
          figures: [{ assetId: 'fig-used', widthEmu: 1000, heightEmu: 800, placement: 'below' }],
          subQuestions: [
            {
              id: 'sq1',
              content: [para('小问')],
              figures: [{ assetId: 'sub-used', widthEmu: 800, heightEmu: 600, placement: 'below' }]
            }
          ]
        })
      }
    ]

    const assets: Record<string, Asset> = {
      'fig-used': makeAsset('fig-used', 1),
      'sub-used': makeAsset('sub-used', 2),
      'unused-orphan': makeAsset('unused-orphan', 3)
    }

    const loaded = new Set<string>()
    const first = pickDeltaAssets(project, assets, loaded)
    expect(Object.keys(first)).toEqual(['fig-used', 'sub-used'])

    // 标记已发送后再次导出同一工程：不再重复传输任何图片字节
    for (const id of Object.keys(first)) loaded.add(id)
    expect(pickDeltaAssets(project, assets, loaded)).toEqual({})

    // 新增一张插图后，只发送新增的那一张
    const edited = {
      ...project,
      blocks: [
        ...project.blocks,
        {
          id: 'q2',
          type: 'question' as const,
          question: createQuestion({
            stem: [para('第二题')],
            figures: [{ assetId: 'fig-new', widthEmu: 900, heightEmu: 700, placement: 'below' }]
          })
        }
      ]
    }
    const second = pickDeltaAssets(edited, { ...assets, 'fig-new': makeAsset('fig-new', 4) }, loaded)
    expect(Object.keys(second)).toEqual(['fig-new'])
  })
})
