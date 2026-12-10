/**
 * LaTeX 规范化与 `\text{...}` 文本模式特殊字符转义。
 *
 * 1. `escapeTextModeContent`：把将在 `\text{...}` 中输出的纯文本安全转义，避免出现 `\text{%}`、`\text{#}` 等破坏 LaTeX/temml 解析的结果。
 * 2. `normalizeLatex`：将公式中未转义的 `%`（前面紧邻偶数个 `\`，如 `\text{%}`、`83%`、`a\\%`）自动转为 `\%`，避免在 temml 中被当作行注释吞掉后续花括号。
 */

const TEXT_MODE_ESCAPES: Readonly<Record<string, string>> = {
  '\\': '\\textbackslash{}',
  '{': '\\{',
  '}': '\\}',
  '#': '\\#',
  $: '\\$',
  '%': '\\%',
  '&': '\\&',
  _: '\\_',
  '^': '\\textasciicircum{}',
  '~': '\\textasciitilde{}'
}

/** 转义将在 `\text{...}` 内使用的纯文本内容 */
export function escapeTextModeContent(s: string): string {
  return s.replace(/[\\{}$%&_#^~]/g, (c) => TEXT_MODE_ESCAPES[c]!)
}

/** 规范化 LaTeX：把所有未转义的 `%` 转为 `\%`（已转义的 `\%`、`\\\%` 保持不变） */
export function normalizeLatex(latex: string): string {
  if (!latex.includes('%')) return latex
  let out = ''
  let backslashes = 0
  for (let i = 0; i < latex.length; i++) {
    const ch = latex[i]!
    if (ch === '\\') {
      backslashes += 1
      out += ch
    } else if (ch === '%') {
      out += backslashes % 2 === 0 ? '\\%' : '%'
      backslashes = 0
    } else {
      backslashes = 0
      out += ch
    }
  }
  return out
}
