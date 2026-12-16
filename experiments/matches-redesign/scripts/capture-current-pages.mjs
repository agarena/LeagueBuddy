// 只读预览主项目其它页签（mock 数据），截图到 screenshots/current-*.png，供全应用风格审计使用。
import fs from 'node:fs/promises'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const WebSocket = require('ws')
const experimentRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const port = 9336
const tabs = process.argv.slice(2).length ? process.argv.slice(2) : ['overview', 'skins', 'activities', 'elo', 'poro', 'plans', 'chat', 'blueEssence']
const profileDir = path.join(experimentRoot, '.tmp', `cdp-other-${Date.now()}`)
const chrome = spawn(
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', `--remote-debugging-port=${port}`, `--user-data-dir=${profileDir}`, '--window-size=1440,1200', `http://127.0.0.1:5280/preview-other.html?mock=1&tab=${tabs[0]}`],
  { stdio: 'ignore' }
)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function target() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
      const t = list.find((x) => x.type === 'page' && x.url.includes('preview-other.html'))
      if (t) return t
    } catch {}
    await sleep(200)
  }
  throw new Error('chrome not ready')
}
const t = await target()
const ws = new WebSocket(t.webSocketDebuggerUrl)
await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej) })
let id = 1
const pending = new Map()
const errors = []
ws.on('message', (raw) => {
  const m = JSON.parse(raw.toString())
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); return }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text)
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.value || a.description).join(' '))
})
const send = (method, params = {}) => { const n = id++; ws.send(JSON.stringify({ id: n, method, params })); return new Promise((resolve, reject) => pending.set(n, { resolve, reject })) }
const evalJs = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.text); return r.result?.value }
try {
  await send('Runtime.enable')
  await send('Page.enable')
  const report = {}
  for (const tab of tabs) {
    await send('Page.navigate', { url: `http://127.0.0.1:5280/preview-other.html?mock=1&tab=${tab}` })
    await sleep(1800)
    await evalJs(`window.scrollTo(0, 0)`)
    const info = await evalJs(`(() => {
      const active = document.querySelector('.nav-btn.on')?.textContent.replace(/\\s+/g, ' ').trim();
      const root = document.querySelector('.tab-pane:not([style*="display: none"])') || document.querySelector('.main');
      const text = root ? root.innerText.replace(/\\s+/g, ' ').trim().slice(0, 420) : '';
      return { active, rootClass: root?.firstElementChild?.className || null, text, scrollH: document.documentElement.scrollHeight, bodyFont: getComputedStyle(document.body).fontFamily, bodySize: getComputedStyle(document.body).fontSize };
    })()`)
    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true })
    await fs.writeFile(path.join(experimentRoot, 'screenshots', `current-${tab}-1440.png`), Buffer.from(shot.data, 'base64'))
    report[tab] = info
  }
  console.log(JSON.stringify({ report, errors }, null, 2))
} finally {
  try { ws.close() } catch {}
  chrome.kill()
}
