import type { Question } from '../../model/types'

/** 变式题字母：1 → a，26 → z，27 → aa */
export function variantLetters(n: number): string {
  let out = ''
  for (let k = n; k > 0; k = Math.floor((k - 1) / 26)) out = String.fromCharCode(97 + ((k - 1) % 26)) + out
  return out
}

/** 同一篇文档的普通题与综合题共用计数器。每次构建重新创建。 */
export function createNumbering() {
  let questionNo = 0
  /** 当前编号题之后的第几道变式题（a、b、c……） */
  let variantNo = 0
  const reset = (): void => {
    questionNo = 0
    variantNo = 0
  }
  /** 下一道题的题号文字：普通题 1. 2. 3.，变式题 a. b. c.（文档开头就是变式题时按普通题编号） */
  const nextLabel = (q: Question): string => {
    if (q.restartNumbering === true) reset()
    if (q.numberStyle === 'variant' && questionNo > 0) {
      variantNo += 1
      return `${variantLetters(variantNo)}.`
    }
    questionNo += 1
    variantNo = 0
    return `${questionNo}.`
  }
  return { nextLabel, reset }
}
