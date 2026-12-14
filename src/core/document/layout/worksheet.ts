import type { WorksheetBlock } from '../../model/types'
import type { DocParagraph, DocRun } from '../ir'
import { BODY_LINE_HEIGHT_TWIP } from '../styles'
import type { FormatPreset } from '../../presets'
import { textPara } from './paragraphs'

// ---------------- 作业单 ----------------

/**
 * 作业单：与示例文档一致——（分页）大标题、空行、“姓名：____ 教室：____ 正确率：____”、空行。
 * 姓名栏各项之间用制表位对齐，填写处是带下划线的空白；之后的题目从 1 重新编号。
 */
export function buildWorksheet(w: WorksheetBlock, preset: FormatPreset): DocParagraph[] {
  const cfg = preset.worksheet
  const line = (key: string): DocParagraph => ({ key: `${w.id}:${key}`, sourceBlockId: w.id, style: 'body', runs: [], spacerTwip: BODY_LINE_HEIGHT_TWIP, keepNext: true })
  const runs: DocRun[] = []
  w.fields.forEach((f, i) => {
    if (i > 0) runs.push({ kind: 'tab' })
    runs.push({ kind: 'text', text: `${f}：` }, { kind: 'blank', widthChars: cfg.blankChars })
  })
  const tabs = cfg.tabStopsTwip.slice(0, Math.max(0, w.fields.length - 1))
  return [
    {
      ...textPara(w.id, 'title', w.title),
      restartNumbering: true,
      ...(cfg.pageBreakBefore ? { pageBreakBefore: true } : {})
    },
    line('gap1'),
    {
      key: `${w.id}:fields`,
      sourceBlockId: w.id,
      style: 'body',
      keepNext: true,
      noWrap: true,
      ...(tabs.length > 0 ? { tabStopsTwip: tabs } : {}),
      runs
    },
    line('gap2')
  ]
}
