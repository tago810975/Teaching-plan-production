/**
 * 月潮主题（tide）的页面切换：深海蓝水幕 + 耳机入水 + 柔和镜面泡泡群。
 *
 * 平放耳挂式耳机矢量素材源自 MIT 开源仓库 yasneg616/persona-like-deepseek-harness-skin
 * （assets/p3-headphones-drop.svg，纯几何原创描边造型，无任何标志或人物）。
 */

export const P3_HEADPHONES_SVG =
  '<svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 140 320 340">' +
  '<g fill="none" stroke-linecap="round">' +
  '<path d="M159-30C234 62 51 96 86 213" stroke="#030711" stroke-width="5"/>' +
  '<path d="M166-30C244 70 58 111 92 220" stroke="#34e1ff" stroke-width="2"/>' +
  '<path d="M77 351C35 471 191 400 170 515S218 582 189 660M230 388C291 471 181 453 170 515" stroke="#030711" stroke-width="6"/>' +
  '<path d="M77 351C35 471 191 400 170 515S218 582 189 660M230 388C291 471 181 453 170 515" stroke="#34e1ff" stroke-width="2"/>' +
  '</g>' +
  '<g transform="rotate(-17 82 300)" stroke="#030711" stroke-width="4">' +
  '<path d="M104 242C145 184 27 185 26 276" fill="none" stroke-width="10"/>' +
  '<path d="M103 241C132 206 53 204 39 247" fill="none" stroke="#f8fbfa" stroke-width="3"/>' +
  '<path d="m115 230 15 7-5 32-18-7Z" fill="#f8fbfa"/>' +
  '<ellipse cx="80" cy="300" rx="57" ry="63" fill="#06122e"/>' +
  '<ellipse cx="76" cy="294" rx="55" ry="60" fill="#f8fbfa"/>' +
  '<path d="M105 243C153 280 116 351 69 352l-12-13c54 3 64-47 48-96Z" fill="#34e1ff" stroke="none"/>' +
  '<ellipse cx="73" cy="291" rx="39" ry="43" fill="#06122e"/>' +
  '<path d="M45 266 80 251 102 274 93 312 57 327 41 301Z" fill="#1455f5" stroke="none"/>' +
  '<path d="m50 266 32-11 13 11-40 12Z" fill="#f8fbfa" stroke="none"/>' +
  '<path d="m48 310 36-8-8 12-19 7Z" fill="#34e1ff" stroke="none"/>' +
  '<circle cx="62" cy="240" r="3" fill="#06122e" stroke="none"/>' +
  '<circle cx="29" cy="313" r="3" fill="#06122e" stroke="none"/>' +
  '<circle cx="105" cy="331" r="3" fill="#06122e" stroke="none"/>' +
  '<path d="m70 351 13 1-3 17-10-1Z" fill="#030711"/>' +
  '</g>' +
  '<g transform="translate(161 58) rotate(16 75 290)" stroke="#030711" stroke-width="4">' +
  '<path d="M95 240C129 177 12 192 23 270" fill="none" stroke-width="10"/>' +
  '<path d="M94 238C118 205 42 205 35 243" fill="none" stroke="#34e1ff" stroke-width="3"/>' +
  '<path d="m105 230 16 6-4 31-18-6Z" fill="#34e1ff"/>' +
  '<ellipse cx="72" cy="294" rx="53" ry="59" fill="#06122e"/>' +
  '<ellipse cx="68" cy="289" rx="51" ry="56" fill="#34e1ff"/>' +
  '<path d="M93 241C133 275 110 340 65 345l-11-13c44-6 54-43 39-91Z" fill="#f8fbfa" stroke="none"/>' +
  '<ellipse cx="66" cy="287" rx="36" ry="40" fill="#f8fbfa"/>' +
  '<path d="m38 268 31-17 29 22-5 32-38 17-20-23Z" fill="#06122e" stroke="none"/>' +
  '<path d="m49 258 24-5 15 11-37 10Z" fill="#1455f5" stroke="none"/>' +
  '<path d="m47 304 31-5-8 12-17 5Z" fill="#34e1ff" stroke="none"/>' +
  '<circle cx="53" cy="238" r="3" fill="#06122e" stroke="none"/>' +
  '<circle cx="23" cy="305" r="3" fill="#06122e" stroke="none"/>' +
  '<circle cx="96" cy="324" r="3" fill="#06122e" stroke="none"/>' +
  '<path d="m63 343 13 1-3 18-10-2Z" fill="#030711"/>' +
  '</g>' +
  '</svg>'

function rnd(a: number, b: number): number {
  return a + Math.random() * (b - a)
}

export function buildTideWater(w: number, h: number): HTMLDivElement {
  const box = document.createElement('div')
  box.className = 'tide-water'

  const veil = document.createElement('div')
  veil.className = 'tide-dive-veil'
  box.append(veil)

  const foam = document.createElement('div')
  foam.className = 'tide-dive-foam'
  box.append(foam)

  const headphones = document.createElement('div')
  headphones.className = 'tide-dive-headphones'
  headphones.innerHTML = P3_HEADPHONES_SVG
  box.append(headphones)

  // 按视口限制合成层数，水花下方一簇小泡先升起，较大的气泡沿两侧错峰上浮。
  const count = Math.max(8, Math.min(14, Math.round(w * h / 85000)))
  for (let i = 0; i < count; i++) {
    const isCluster = i < count / 2
    const size = Math.round(isCluster ? rnd(9, 23) : rnd(18, 38))
    const leftPct = 42 + (i % 2 ? 1 : -1) * (isCluster ? rnd(5, 14) : rnd(15, 34))
    const topPct = isCluster ? rnd(28, 53) : rnd(43, 83)
    const delay = Math.round(isCluster ? rnd(65, 120) : rnd(105, 165))
    const dur = Math.round(rnd(410, 510))
    const rise = Math.round(Math.min(h * .34, rnd(110, 230)))
    const wob = Math.round(rnd(-36, 36))

    const b = document.createElement('span')
    b.className = 'tide-dive-bubble'
    b.style.cssText = `left:${leftPct.toFixed(1)}%;top:${topPct.toFixed(1)}%;width:${size}px;height:${size}px;--delay:${delay}ms;--dur:${dur}ms;--rise:${rise}px;--wob:${wob}px`
    box.append(b)
  }

  return box
}
