/**
 * 预览中公式的字母、数字用 Times New Roman（与导出一致）。
 * 浏览器给单个字母的 <mi> 加数学斜体，是换成 Unicode 数学斜体字符（text-transform: math-auto），
 * Times New Roman 中没有这些字符，会退回数学字体。因此关掉自动斜体，改为给这类 <mi> 加类名，由样式表用 font-style: italic。
 * 与导出（latin-font.ts）相同：拉丁字母、小写希腊字母为斜体；大写希腊字母、多字母（如 sin、rad）、已指定 mathvariant 的不变。
 */
const ITALIC_MI = /<mi>([A-Za-zα-ωϑϕϖϰϱϵ])<\/mi>/g

export const MATH_ITALIC_CLASS = 'tp-it'

export function markItalicLetters(mathml: string): string {
  return mathml.replace(ITALIC_MI, `<mi class="${MATH_ITALIC_CLASS}">$1</mi>`)
}
