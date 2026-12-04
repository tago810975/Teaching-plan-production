/// <reference lib="dom" />
/**
 * 墨案采集窗口的预加载脚本。
 *
 * 在页面脚本运行之前，给页面里的 XMLHttpRequest 与 fetch 套一层记录：每次接口请求完成后，
 * 把地址、请求正文、状态与响应正文交给主进程。这与主进程用开发者协议的记录互为备份
 * （第一次实测开发者协议一条都没记到，原因待查，所以加了这一路）。
 * 只读取、不修改请求和响应；凭证在主进程写文件前隐去（core/import/moan/capture-log.ts）。
 */
import { contextBridge, ipcRenderer } from 'electron'

/**
 * 与 shared/ipc.ts 的 MOAN_CAPTURE_CHANNEL 相同。这里不能 import：两个预加载脚本共用模块时，
 * 打包会拆出公共 chunk 并 require 它，而沙箱中的预加载脚本只能 require('electron')，主窗口也会因此打不开。
 * test/moan-capture.test.ts 检查两处一致。
 */
const MOAN_CAPTURE_CHANNEL = 'moan-capture:report'
const MOAN_ACTION_CHANNEL = 'moan-capture:action'
const MOAN_STATE_CHANNEL = 'moan-capture:state'

function send(entry: unknown): void {
  ipcRenderer.send(MOAN_CAPTURE_CHANNEL, entry)
}

/**
 * 在页面主环境中执行（不能引用本文件中的任何其他东西）。
 * sink 是经 contextBridge 传过来的函数，保存在闭包里，页面脚本拿不到也删不掉。
 */
function installHook(sink: (entry: unknown) => void): void {
  const MAX = 5_000_000
  const report = (entry: Record<string, unknown>): void => {
    try {
      sink({ request: entry })
    } catch {
      // 主进程不可用时忽略
    }
  }
  const bodyText = (body: unknown): string | undefined => {
    if (body === undefined || body === null) return undefined
    if (typeof body === 'string') return body
    if (body instanceof URLSearchParams) return body.toString()
    if (typeof FormData !== 'undefined' && body instanceof FormData) {
      const parts: string[] = []
      body.forEach((v, k) => parts.push(`${encodeURIComponent(k)}=${typeof v === 'string' ? encodeURIComponent(v) : '[文件]'}`))
      return parts.join('&')
    }
    return '[非文本正文]'
  }
  const absolute = (u: unknown): string => {
    try {
      return new URL(String(u), location.href).href
    } catch {
      return String(u)
    }
  }

  // ---- XMLHttpRequest ----
  const XHR = XMLHttpRequest.prototype
  const origOpen = XHR.open
  const origSend = XHR.send
  const meta = new WeakMap<XMLHttpRequest, { method: string; url: string }>()
  XHR.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
    meta.set(this, { method: String(method), url: absolute(url) })
    return (origOpen as (...a: unknown[]) => void).call(this, method, url, ...rest)
  } as typeof XHR.open
  XHR.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
    const m = meta.get(this)
    if (m !== undefined) {
      const requestBody = bodyText(body)
      this.addEventListener('loadend', () => {
        let responseBody: string | undefined
        try {
          if (this.responseType === '' || this.responseType === 'text') responseBody = this.responseText
          else if (this.responseType === 'json') responseBody = JSON.stringify(this.response)
          else responseBody = `[${this.responseType} 响应未记录]`
        } catch {
          responseBody = '[读取响应失败]'
        }
        if (responseBody !== undefined && responseBody.length > MAX) responseBody = responseBody.slice(0, MAX)
        report({
          kind: 'xhr',
          method: m.method,
          url: m.url,
          requestBody,
          status: this.status,
          mimeType: (this.getResponseHeader('content-type') ?? '').split(';')[0],
          responseBody
        })
      })
    }
    return origSend.call(this, body)
  }

  // ---- WebSocket（有的系统用它传数据）----
  const OrigWS = window.WebSocket
  if (typeof OrigWS === 'function') {
    const Wrapped = function (this: unknown, url: string | URL, protocols?: string | string[]) {
      const ws = protocols === undefined ? new OrigWS(url) : new OrigWS(url, protocols)
      const u = absolute(url)
      ws.addEventListener('message', (e: MessageEvent) => {
        report({ kind: 'ws', method: 'WS-RECV', url: u, responseBody: typeof e.data === 'string' ? e.data.slice(0, MAX) : '[二进制帧]' })
      })
      const origWsSend = ws.send
      ws.send = function (data: Parameters<WebSocket['send']>[0]) {
        report({ kind: 'ws', method: 'WS-SEND', url: u, requestBody: typeof data === 'string' ? data.slice(0, MAX) : '[二进制帧]' })
        return origWsSend.call(ws, data)
      }
      return ws
    } as unknown as typeof WebSocket
    Object.defineProperties(Wrapped, {
      prototype: { value: OrigWS.prototype },
      CONNECTING: { value: OrigWS.CONNECTING },
      OPEN: { value: OrigWS.OPEN },
      CLOSING: { value: OrigWS.CLOSING },
      CLOSED: { value: OrigWS.CLOSED }
    })
    window.WebSocket = Wrapped
  }

  // ---- fetch ----
  const origFetch = window.fetch
  if (typeof origFetch === 'function') {
    window.fetch = function (input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
      const req = input instanceof Request ? input : null
      const method = String(init?.method ?? req?.method ?? 'GET')
      const url = absolute(req !== null ? req.url : input)
      const requestBody = bodyText(init?.body)
      const p = origFetch.call(window, input as RequestInfo, init)
      p.then(
        (res: Response) => {
          const mimeType = (res.headers.get('content-type') ?? '').split(';')[0] ?? ''
          if (mimeType !== '' && !/json|text|xml|javascript/i.test(mimeType)) {
            report({ kind: 'fetch', method, url, requestBody, status: res.status, mimeType, responseBody: '[非文本响应未记录]' })
            return
          }
          res
            .clone()
            .text()
            .then((text: string) => report({ kind: 'fetch', method, url, requestBody, status: res.status, mimeType, responseBody: text.slice(0, MAX) }))
            .catch(() => report({ kind: 'fetch', method, url, requestBody, status: res.status, mimeType, error: '读取响应失败' }))
        },
        (err: unknown) => report({ kind: 'fetch', method, url, requestBody, error: `请求失败：${String(err)}` })
      )
      return p
    } as typeof window.fetch
  }
}

try {
  contextBridge.executeInMainWorld({ func: installHook, args: [send] })
  send({ note: `页面内记录：已安装（${location.href}）` })
} catch (err) {
  send({ note: `页面内记录安装失败：${String(err)}` })
}

/**
 * 在墨案网页右下角注入醒目、可拖拽的悬浮导入栏：放大呈现“导入当前教案”和“导入当前文件夹全部教案”按钮，
 * 并实时显示导入状态，避免菜单入口不够明显。运行在隔离预加载环境，网页脚本无法访问 ipcRenderer。
 */
function installImportBar(): void {
  if (location.href.startsWith('about:')) return
  const mount = (): void => {
    if (document.getElementById('tp-moan-import-bar') !== null) return
    const rootTarget = document.documentElement ?? document.body
    if (rootTarget === null) return

    const host = document.createElement('div')
    host.id = 'tp-moan-import-bar'
    host.style.cssText = 'position:fixed;right:24px;bottom:24px;z-index:2147483647;margin:0;padding:0;'
    const shadow = host.attachShadow({ mode: 'closed' })

    const style = document.createElement('style')
    style.textContent = `
      :host { all: initial; }
      .bar {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 10px 14px;
        border-radius: 14px;
        background: rgba(20, 24, 33, 0.94);
        border: 1px solid rgba(255, 255, 255, 0.16);
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.38);
        backdrop-filter: blur(8px);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif;
        color: #fff;
        user-select: none;
      }
      .grip {
        cursor: grab;
        padding: 6px 4px;
        color: rgba(255, 255, 255, 0.56);
        font-size: 16px;
        line-height: 1;
        letter-spacing: -1px;
      }
      .grip:active { cursor: grabbing; }
      button {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        border: none;
        border-radius: 10px;
        color: #fff;
        cursor: pointer;
        white-space: nowrap;
        transition: transform 120ms ease, filter 120ms ease, opacity 120ms ease;
      }
      button:hover:not(:disabled) {
        transform: translateY(-1px);
        filter: brightness(1.08);
      }
      button:active:not(:disabled) { transform: translateY(0); }
      button:disabled { opacity: 0.52; cursor: not-allowed; }
      #btn-current {
        padding: 11px 22px;
        font-size: 16px;
        font-weight: 700;
        background: #d32f2f;
        box-shadow: 0 4px 12px rgba(211, 47, 47, 0.42);
      }
      #btn-current:not(.has-plan) {
        opacity: 0.86;
      }
      #btn-folder {
        padding: 11px 18px;
        font-size: 15px;
        font-weight: 600;
        background: #2563eb;
        box-shadow: 0 4px 12px rgba(37, 99, 235, 0.34);
      }
      .shortcut {
        font-size: 11px;
        font-weight: 500;
        opacity: 0.82;
        padding: 2px 5px;
        border-radius: 4px;
        background: rgba(0, 0, 0, 0.24);
      }
      .status {
        display: none;
        max-width: 240px;
        font-size: 13px;
        color: #fde68a;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .status.is-visible { display: inline-block; }
    `

    const bar = document.createElement('div')
    bar.className = 'bar'

    const grip = document.createElement('span')
    grip.className = 'grip'
    grip.title = '按住拖动位置'
    grip.textContent = '⋮⋮'

    const btnCurrent = document.createElement('button')
    btnCurrent.id = 'btn-current'
    btnCurrent.type = 'button'
    btnCurrent.title = '导入当前正在打开的教案（Ctrl+I）'
    btnCurrent.innerHTML = '⬇ 导入当前教案 <span class="shortcut">Ctrl+I</span>'
    btnCurrent.addEventListener('click', () => ipcRenderer.send(MOAN_ACTION_CHANNEL, 'import-current'))

    const btnFolder = document.createElement('button')
    btnFolder.id = 'btn-folder'
    btnFolder.type = 'button'
    btnFolder.title = '导入当前文件夹内的全部教案（Ctrl+Shift+I）'
    btnFolder.textContent = '📁 导入当前文件夹全部教案'
    btnFolder.addEventListener('click', () => ipcRenderer.send(MOAN_ACTION_CHANNEL, 'import-folder'))

    const statusEl = document.createElement('span')
    statusEl.id = 'status'
    statusEl.className = 'status'

    // 支持按住条体空白处或把手拖动悬浮栏位置
    let drag: { startX: number; startY: number; startLeft: number; startTop: number; width: number; height: number } | null = null
    bar.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return
      if ((e.target as HTMLElement).closest('button') !== null) return
      const r = host.getBoundingClientRect()
      drag = { startX: e.clientX, startY: e.clientY, startLeft: r.left, startTop: r.top, width: r.width, height: r.height }
      host.style.right = 'auto'
      host.style.bottom = 'auto'
      host.style.left = `${r.left}px`
      host.style.top = `${r.top}px`
      bar.setPointerCapture(e.pointerId)
    })
    bar.addEventListener('pointermove', (e) => {
      if (drag === null) return
      const left = Math.max(8, Math.min(window.innerWidth - drag.width - 8, drag.startLeft + (e.clientX - drag.startX)))
      const top = Math.max(8, Math.min(window.innerHeight - drag.height - 8, drag.startTop + (e.clientY - drag.startY)))
      host.style.left = `${left}px`
      host.style.top = `${top}px`
    })
    const endDrag = (): void => {
      drag = null
    }
    bar.addEventListener('pointerup', endDrag)
    bar.addEventListener('pointercancel', endDrag)

    bar.append(grip, btnCurrent, btnFolder, statusEl)
    shadow.append(style, bar)
    rootTarget.appendChild(host)

    ipcRenderer.on(
      MOAN_STATE_CHANNEL,
      (_event, state: { busy?: boolean; status?: string; hasPlan?: boolean; folderName?: string }) => {
        const busy = state?.busy === true
        btnCurrent.disabled = busy
        btnFolder.disabled = busy
        btnCurrent.classList.toggle('has-plan', state?.hasPlan === true)
        const folderName = typeof state?.folderName === 'string' ? state.folderName.trim() : ''
        btnFolder.textContent = folderName !== '' ? `📁 导入「${folderName}」全部教案` : '📁 导入当前文件夹全部教案'
        const statusText = typeof state?.status === 'string' ? state.status.trim() : ''
        statusEl.textContent = statusText
        statusEl.title = statusText
        statusEl.classList.toggle('is-visible', statusText !== '')
      }
    )
  }

  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', mount, { once: true })
  } else {
    mount()
  }
}

installImportBar()
