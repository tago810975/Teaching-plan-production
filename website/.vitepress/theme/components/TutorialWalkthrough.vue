<script setup lang="ts">
/**
 * 图文动画教程播放器：真实界面截图 + 镜头推近 + 光标点击 + 高亮框 + 字幕。
 * 数据见 .vitepress/data/walkthroughs.ts。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { withBase } from 'vitepress'
import { WALKTHROUGHS, type WalkthroughBox, type WalkthroughId } from '../../data/walkthroughs'

const props = defineProps<{ id: WalkthroughId }>()

const data = computed(() => WALKTHROUGHS[props.id])
const steps = computed(() => data.value.steps)
const images = computed(() => [...new Set(steps.value.map((s) => s.image))])
const src = (image: string): string => withBase(`/tutorials/${props.id}/${image}`)

const root = ref<HTMLElement | null>(null)
const index = ref(0)
const started = ref(false)
const playing = ref(false)
const finished = ref(false)
const fullscreen = ref(false)
/** 进入当前步骤后经过的时间（毫秒，用于光标与高亮的先后次序） */
const sinceStep = ref(0)
/** 自动播放计时（暂停时不走） */
const played = ref(0)

const step = computed(() => steps.value[index.value]!)
const duration = computed(() => Math.min(9500, Math.max(5000, 2600 + step.value.text.length * 60)))

/* 镜头：推近倍数与平移，使高亮中心尽量在画面中央且不露出空白 */
const camera = computed(() => {
  const s = started.value ? (step.value.zoom ?? 1) : 1
  const h = step.value.highlight
  if (s === 1 || h === undefined) return { s: 1, tx: 0, ty: 0 }
  const clamp = (v: number): number => Math.min(0, Math.max(1 - s, v))
  return { s, tx: clamp(0.5 - (h.x + h.w / 2) * s), ty: clamp(0.5 - (h.y + h.h / 2) * s) }
})
const cameraStyle = computed(() => {
  const { s, tx, ty } = camera.value
  return { transform: `translate(${tx * 100}%, ${ty * 100}%) scale(${s})` }
})
/** 截图上的比例坐标换算为画面上的比例坐标 */
const toScreen = (b: WalkthroughBox): WalkthroughBox => {
  const { s, tx, ty } = camera.value
  return { x: b.x * s + tx, y: b.y * s + ty, w: b.w * s, h: b.h * s }
}

const hasCursor = computed(() => step.value.highlight !== undefined && step.value.cursor !== false)
const CURSOR_AT = 350
const CLICK_AT = 1350
const showHighlight = computed(
  () => started.value && step.value.highlight !== undefined && sinceStep.value >= (hasCursor.value ? CLICK_AT : CURSOR_AT)
)
const clicking = computed(() => started.value && hasCursor.value && sinceStep.value >= CLICK_AT && sinceStep.value < CLICK_AT + 650)

const highlightStyle = computed(() => {
  const h = step.value.highlight
  if (h === undefined) return {}
  const b = toScreen(h)
  const pad = 0.004
  return {
    left: `${(b.x - pad) * 100}%`,
    top: `${(b.y - pad * 1.6) * 100}%`,
    width: `${(b.w + pad * 2) * 100}%`,
    height: `${(b.h + pad * 3.2) * 100}%`
  }
})

/* 光标：停在上一步的位置，进入新步骤后移到高亮中心 */
const cursorPos = ref({ x: 0.62, y: 0.62 })
const cursorVisible = ref(false)
watch(
  () => [index.value, started.value, sinceStep.value >= CURSOR_AT, camera.value] as const,
  () => {
    if (!started.value || !hasCursor.value) {
      if (started.value && !hasCursor.value) cursorVisible.value = false
      return
    }
    if (sinceStep.value < CURSOR_AT) return
    const b = toScreen(step.value.highlight!)
    cursorVisible.value = true
    // 大块区域（对话框、面板）指向靠左的位置，不挡住中间的文字
    cursorPos.value = { x: b.x + Math.min(b.w / 2, 0.035), y: b.y + Math.min(b.h / 2, 0.06) }
  }
)
const cursorStyle = computed(() => ({ left: `${cursorPos.value.x * 100}%`, top: `${cursorPos.value.y * 100}%` }))

/* 计时 */
let raf = 0
let last = 0
const tick = (now: number): void => {
  const dt = last === 0 ? 0 : Math.min(100, now - last)
  last = now
  if (started.value) {
    sinceStep.value += dt
    if (playing.value) {
      played.value += dt
      if (played.value >= duration.value) {
        if (index.value < steps.value.length - 1) go(index.value + 1, true)
        else {
          playing.value = false
          finished.value = true
          played.value = duration.value
        }
      }
    }
  }
  raf = requestAnimationFrame(tick)
}

function go(i: number, keepPlaying = playing.value): void {
  index.value = Math.max(0, Math.min(steps.value.length - 1, i))
  sinceStep.value = 0
  played.value = 0
  finished.value = false
  playing.value = keepPlaying
  started.value = true
}
function play(): void {
  if (!started.value || finished.value) go(finished.value ? 0 : index.value, true)
  else playing.value = true
}
function toggle(): void {
  if (playing.value) playing.value = false
  else play()
}
function onKey(e: KeyboardEvent): void {
  if (e.key === 'ArrowRight') go(index.value + 1, false)
  else if (e.key === 'ArrowLeft') go(index.value - 1, false)
  else if (e.key === ' ' || e.key === 'Enter') toggle()
  else return
  e.preventDefault()
}
async function toggleFullscreen(): Promise<void> {
  if (document.fullscreenElement) await document.exitFullscreen()
  else await root.value?.requestFullscreen?.()
}
const onFsChange = (): void => {
  fullscreen.value = document.fullscreenElement === root.value
}
const onVisibility = (): void => {
  if (document.hidden) playing.value = false
}

const progress = computed(() => (started.value ? Math.min(1, played.value / duration.value) : 0))

onMounted(() => {
  raf = requestAnimationFrame(tick)
  document.addEventListener('fullscreenchange', onFsChange)
  document.addEventListener('visibilitychange', onVisibility)
})
onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  document.removeEventListener('fullscreenchange', onFsChange)
  document.removeEventListener('visibilitychange', onVisibility)
})
</script>

<template>
  <figure ref="root" class="tp-wt" :class="{ 'is-fullscreen': fullscreen }" :style="{ '--tp-wt-aspect': data.aspect }">
    <figcaption class="tp-wt-header">
      <div class="tp-wt-meta">
        <span class="tp-wt-badge">动画教程</span>
        <span class="tp-wt-title">{{ data.title }}</span>
      </div>
      <button type="button" class="tp-wt-link" @click="toggleFullscreen">{{ fullscreen ? '退出全屏' : '全屏 ⤢' }}</button>
    </figcaption>

    <div
      class="tp-wt-stage"
      tabindex="0"
      role="region"
      :aria-label="`${data.title}，第 ${index + 1} 步，共 ${steps.length} 步。左右方向键切换，空格播放或暂停`"
      @keydown="onKey"
      @click="started ? toggle() : play()"
    >
      <div class="tp-wt-camera" :style="cameraStyle">
        <img
          v-for="(img, i) in images"
          :key="img"
          class="tp-wt-shot"
          :class="{ 'is-current': img === step.image }"
          :src="src(img)"
          :alt="img === step.image ? step.title : ''"
          :loading="i < 2 ? 'eager' : 'lazy'"
          draggable="false"
        />
      </div>

      <div v-if="started && step.highlight" class="tp-wt-spot" :class="{ 'is-on': showHighlight }" :style="highlightStyle" />

      <div v-show="started && cursorVisible" class="tp-wt-cursor" :style="cursorStyle" aria-hidden="true">
        <span v-if="clicking" :key="index" class="tp-wt-ripple" />
        <svg viewBox="0 0 24 24" width="26" height="26">
          <path d="M5 3l14 8.2-6.3 1.4 3.6 6.6-2.7 1.5-3.6-6.6L5 18.5z" fill="#111" stroke="#fff" stroke-width="1.5" stroke-linejoin="round" />
        </svg>
      </div>

      <div v-if="!started || finished" class="tp-wt-cover">
        <button type="button" class="tp-wt-play-big" :aria-label="finished ? '重新播放' : '播放'" @click.stop="finished ? go(0, true) : play()">
          <svg v-if="!finished" viewBox="0 0 24 24" width="34" height="34" fill="currentColor"><path d="M8 5.14v14l11-7-11-7Z" /></svg>
          <svg v-else viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 12a8 8 0 1 0 2.4-5.7" /><path d="M4 4v4.5h4.5" /></svg>
        </button>
        <p class="tp-wt-cover-text">{{ finished ? '重新播放' : `${steps.length} 步 · 约 ${Math.round(steps.reduce((t, s) => t + Math.min(9.5, Math.max(5, 2.6 + s.text.length * 0.06)), 0) / 6) / 10} 分钟` }}</p>
      </div>
    </div>

    <div class="tp-wt-progress" aria-hidden="true">
      <span :style="{ transform: `scaleX(${progress})` }" />
    </div>

    <div class="tp-wt-caption" aria-live="polite">
      <span class="tp-wt-step-no">{{ index + 1 }} / {{ steps.length }}</span>
      <div>
        <p class="tp-wt-step-title">{{ step.title }}</p>
        <p class="tp-wt-step-text">{{ started ? step.text : data.description }}</p>
      </div>
    </div>

    <div class="tp-wt-controls">
      <button type="button" class="tp-wt-btn" :disabled="index === 0" aria-label="上一步" @click="go(index - 1, false)">‹</button>
      <button type="button" class="tp-wt-btn tp-wt-btn--main" :aria-label="playing ? '暂停' : '播放'" @click="toggle">
        <svg v-if="playing" viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M7 5h4v14H7zM13 5h4v14h-4z" /></svg>
        <svg v-else viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M8 5.14v14l11-7-11-7Z" /></svg>
      </button>
      <button type="button" class="tp-wt-btn" :disabled="index === steps.length - 1" aria-label="下一步" @click="go(index + 1, false)">›</button>
      <div class="tp-wt-dots">
        <button
          v-for="(s, i) in steps"
          :key="i"
          type="button"
          class="tp-wt-dot"
          :class="{ 'is-active': i === index, 'is-done': started && i < index }"
          :aria-label="`第 ${i + 1} 步：${s.title}`"
          :title="`${i + 1}. ${s.title}`"
          @click="go(i, false)"
        />
      </div>
    </div>
  </figure>
</template>

<style scoped>
.tp-wt {
  margin: 16px 0 24px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 12px;
  overflow: hidden;
  background-color: var(--vp-c-bg-soft);
}

.tp-wt-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--vp-c-divider);
}
.tp-wt-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.tp-wt-badge {
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  color: var(--vp-c-brand-1);
  background-color: var(--vp-c-brand-soft);
  flex-shrink: 0;
}
.tp-wt-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--vp-c-text-1);
}
.tp-wt-link {
  font-size: 12px;
  font-weight: 500;
  color: var(--vp-c-brand-1);
}
.tp-wt-link:hover {
  text-decoration: underline;
}

/* 画面 */
.tp-wt-stage {
  position: relative;
  width: 100%;
  aspect-ratio: var(--tp-wt-aspect);
  overflow: hidden;
  background: #dfe5e4;
  cursor: pointer;
  outline: none;
}
.tp-wt-stage:focus-visible {
  box-shadow: inset 0 0 0 3px var(--vp-c-brand-1);
}
.tp-wt-camera {
  position: absolute;
  inset: 0;
  transform-origin: 0 0;
  transition: transform 1s cubic-bezier(0.45, 0, 0.2, 1);
  will-change: transform;
}
.tp-wt-shot {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  transition: opacity 0.45s ease;
  user-select: none;
}
.tp-wt-shot.is-current {
  opacity: 1;
}

/* 高亮：框外压暗 */
.tp-wt-spot {
  position: absolute;
  border-radius: 6px;
  border: 2.5px solid #e8473c;
  box-shadow: 0 0 0 9999px rgba(15, 20, 22, 0);
  opacity: 0;
  pointer-events: none;
  transition:
    left 1s cubic-bezier(0.45, 0, 0.2, 1),
    top 1s cubic-bezier(0.45, 0, 0.2, 1),
    width 1s cubic-bezier(0.45, 0, 0.2, 1),
    height 1s cubic-bezier(0.45, 0, 0.2, 1),
    opacity 0.35s ease,
    box-shadow 0.5s ease;
}
.tp-wt-spot.is-on {
  opacity: 1;
  box-shadow: 0 0 0 9999px rgba(15, 20, 22, 0.32);
}

/* 光标 */
.tp-wt-cursor {
  position: absolute;
  width: 0;
  height: 0;
  pointer-events: none;
  transition:
    left 0.95s cubic-bezier(0.5, 0, 0.25, 1),
    top 0.95s cubic-bezier(0.5, 0, 0.25, 1);
  z-index: 2;
}
.tp-wt-cursor svg {
  position: absolute;
  left: -5px;
  top: -3px;
  filter: drop-shadow(0 2px 3px rgba(0, 0, 0, 0.35));
}
.tp-wt-ripple {
  position: absolute;
  left: -18px;
  top: -18px;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: 3px solid #e8473c;
  animation: tp-wt-ripple 0.65s ease-out forwards;
}
@keyframes tp-wt-ripple {
  from {
    transform: scale(0.3);
    opacity: 1;
  }
  to {
    transform: scale(1.4);
    opacity: 0;
  }
}

/* 开始 / 结束封面 */
.tp-wt-cover {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  background: rgba(15, 20, 22, 0.38);
  z-index: 3;
}
.tp-wt-play-big {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 68px;
  height: 68px;
  padding-left: 4px;
  border-radius: 50%;
  color: #fff;
  background: var(--vp-c-brand-1);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.3);
  transition: transform 0.2s ease;
}
.tp-wt-play-big:hover {
  transform: scale(1.07);
}
.tp-wt-cover-text {
  margin: 0;
  padding: 2px 10px;
  border-radius: 999px;
  font-size: 13px;
  color: #fff;
  background: rgba(0, 0, 0, 0.35);
}

.tp-wt-progress {
  height: 3px;
  background: var(--vp-c-divider);
}
.tp-wt-progress span {
  display: block;
  height: 100%;
  background: var(--vp-c-brand-1);
  transform-origin: 0 50%;
}

/* 字幕 */
.tp-wt-caption {
  display: flex;
  gap: 12px;
  align-items: baseline;
  min-height: 78px;
  padding: 12px 16px 6px;
}
.tp-wt-step-no {
  flex-shrink: 0;
  min-width: 44px;
  font-size: 13px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--vp-c-brand-1);
}
.tp-wt-step-title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  line-height: 1.5;
  color: var(--vp-c-text-1);
}
.tp-wt-step-text {
  margin: 2px 0 0;
  font-size: 14px;
  line-height: 1.7;
  color: var(--vp-c-text-2);
}

/* 控制条 */
.tp-wt-controls {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 12px 12px;
}
.tp-wt-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  font-size: 20px;
  line-height: 1;
  color: var(--vp-c-text-1);
  background: var(--vp-c-bg);
  border: 1px solid var(--vp-c-divider);
}
.tp-wt-btn:disabled {
  opacity: 0.35;
  cursor: default;
}
.tp-wt-btn--main {
  color: #fff;
  background: var(--vp-c-brand-1);
  border-color: var(--vp-c-brand-1);
}
.tp-wt-dots {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-left: 10px;
}
.tp-wt-dot {
  width: 9px;
  height: 9px;
  padding: 0;
  border-radius: 50%;
  background: var(--vp-c-divider);
  transition:
    background 0.2s,
    width 0.2s;
}
.tp-wt-dot.is-done {
  background: var(--vp-c-brand-soft);
  box-shadow: inset 0 0 0 1px var(--vp-c-brand-1);
}
.tp-wt-dot.is-active {
  width: 22px;
  border-radius: 999px;
  background: var(--vp-c-brand-1);
}

/* 全屏 */
.tp-wt.is-fullscreen {
  display: flex;
  flex-direction: column;
  justify-content: center;
  margin: 0;
  border: 0;
  border-radius: 0;
}
.tp-wt.is-fullscreen .tp-wt-stage {
  width: min(100vw, calc((100vh - 190px) * var(--tp-wt-aspect)));
  margin: 0 auto;
}
.tp-wt.is-fullscreen .tp-wt-progress,
.tp-wt.is-fullscreen .tp-wt-caption,
.tp-wt.is-fullscreen .tp-wt-controls {
  width: min(100vw, calc((100vh - 190px) * var(--tp-wt-aspect)));
  margin-left: auto;
  margin-right: auto;
}

@media (max-width: 640px) {
  .tp-wt-caption {
    min-height: 96px;
  }
  .tp-wt-dots {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .tp-wt-camera,
  .tp-wt-spot,
  .tp-wt-cursor,
  .tp-wt-shot {
    transition-duration: 0.01s;
  }
  .tp-wt-ripple {
    animation: none;
  }
}
</style>
