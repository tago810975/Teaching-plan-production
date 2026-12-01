import DefaultTheme from 'vitepress/theme'
import type { Theme } from 'vitepress'
import DownloadCenter from './components/DownloadCenter.vue'
import TutorialWalkthrough from './components/TutorialWalkthrough.vue'
import './custom.css'

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component('DownloadCenter', DownloadCenter)
    app.component('TutorialWalkthrough', TutorialWalkthrough)
  }
} satisfies Theme
