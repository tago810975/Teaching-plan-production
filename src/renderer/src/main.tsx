import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// temml 的配套样式：Chromium 不支持 <menclose> 等 MathML 3 特性，由这份样式补画
// 上划线（线段）、下划线、删除线、方框，并修正矢量箭头的位置
import 'temml/dist/Temml-Local.css'
import './styles/page.css'

import { applyTemplateCatalog } from './state/presetsStore'
import { initTheme } from './theme/theme'

const isPrintMode = new URLSearchParams(window.location.search).get('mode') === 'print'
if (isPrintMode) {
  document.documentElement.classList.add('is-print-mode')
  void import('./export/PrintHost').then(({ PrintHost }) => {
    createRoot(document.getElementById('root')!).render(<PrintHost />)
  })
} else {
  initTheme()
  // 并行加载界面样式、主界面入口与用户模板目录；打印窗口不走这一分支，避免加载主界面 3.7MB 代码包
  void Promise.all([
    import('./styles/app.css'),
    import('./App'),
    window.api.listTemplates().catch((err: unknown) => {
      console.error('读取用户模板失败', err)
      return null
    })
  ]).then(([, { App }, catalog]) => {
    if (catalog !== null) applyTemplateCatalog(catalog)
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <App />
      </StrictMode>
    )
  })
}
