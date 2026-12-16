// 用本机 Chrome（无头 + CDP）验证现状回放的关键交互：
// 默认模式、切换模式、展开对局详情、打开“查看更多”，并检查是否有外部网络请求/运行时报错。
// 运行：node experiments/matches-redesign/scripts/verify-baseline.mjs

import fs from 'node:fs/promises'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const WebSocket = require('ws')

const experimentRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const chromeCandidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean)
const chromePath = (
  await Promise.all(chromeCandidates.map(async (p) => ((await fs.stat(p).catch(() => null)) ? p : null)))
).find(Boolean)
if (!chromePath) throw new Error('未找到 Chrome / Edge')

const port = 9333
const profileDir = path.join(experimentRoot, '.tmp', `cdp-profile-${Date.now()}`)
const chrome = spawn(
  chromePath,
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profileDir}`,
    '--window-size=1440,1200',
    'http://127.0.0.1:5280/',
  ],
  { stdio: 'ignore' }
)

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function pageTarget() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
      const target = list.find((entry) => entry.type === 'page' && entry.url.includes('127.0.0.1:5280'))
      if (target) return target
    } catch {
      /* 等 Chrome 启动 */
    }
    await sleep(200)
  }
  throw new Error('Chrome CDP 未就绪')
}

let ws = null
let nextId = 1
const pending = new Map()
const errors = []
const externalRequests = new Set()

function send(method, params = {}) {
  const id = nextId++
  ws.send(JSON.stringify({ id, method, params }))
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }))
}

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text || 'evaluate failed')
  return result.result?.value
}

async function waitFor(expression, label, timeoutMs = 10000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (await evaluate(expression)) return true
    await sleep(150)
  }
  throw new Error(`等待超时：${label}`)
}

async function clickButton(text) {
  const ok = await evaluate(`(() => {
    const btn = [...document.querySelectorAll('.stats-controls .mode-slider-btn')].find((b) => b.textContent.trim() === ${JSON.stringify(text)})
    if (!btn) return false
    btn.click()
    return true
  })()`)
  if (!ok) throw new Error(`找不到模式按钮：${text}`)
}

async function snapshot() {
  return evaluate(`(() => ({
    mode: document.querySelector('.stats-controls .mode-slider-btn.on')?.textContent.trim(),
    meta: document.querySelector('.stats-meta')?.textContent.replace(/\\s+/g, ' ').trim(),
    cards: [...document.querySelectorAll('.stats-cards .stats-card')].map((card) => ({
      label: card.querySelector('span')?.textContent.trim(),
      value: card.querySelector('b')?.textContent.trim(),
    })),
    heatmapCells: document.querySelectorAll('.stats-heatmap canvas').length,
    listCount: document.querySelectorAll('.stats-games .mc-item').length,
    moreButton: document.querySelector('.mh-more .btn')?.textContent.trim() || null,
  }))()`)
}

try {
  const target = await pageTarget()
  ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.on('open', resolve)
    ws.on('error', reject)
  })
  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString())
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      if (msg.error) reject(new Error(msg.error.message))
      else resolve(msg.result)
      return
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      errors.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || 'exception')
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      errors.push(msg.params.args.map((arg) => arg.value || arg.description).join(' '))
    }
    if (msg.method === 'Network.requestWillBeSent') {
      const url = msg.params.request.url
      if (/^https?:\/\//.test(url) && !url.startsWith('http://127.0.0.1:5280/')) externalRequests.add(url)
    }
  })

  await send('Runtime.enable')
  await send('Network.enable')
  await send('Page.enable')
  await waitFor(
    `document.querySelector('.stats-controls .mode-slider-btn.on')?.textContent.trim() === '大乱斗' && document.querySelectorAll('.stats-games .mc-item').length === 5`,
    '默认自动选中大乱斗并完成渲染'
  )
  const initial = await snapshot()

  await clickButton('单双')
  await waitFor(`document.querySelector('.stats-meta')?.textContent.includes('当前筛选 464 场')`, '切换到单双模式')
  const solo = await snapshot()

  await clickButton('匹配')
  await waitFor(`document.querySelector('.stats-meta')?.textContent.includes('当前筛选 13 场')`, '切换到匹配模式')
  const normal = await snapshot()

  await clickButton('大乱斗')
  await waitFor(`document.querySelector('.stats-meta')?.textContent.includes('当前筛选 440 场')`, '切回大乱斗模式')

  await evaluate(`document.querySelector('.stats-games .mc-expand')?.click()`)
  await waitFor(`document.querySelectorAll('.mg-detail .mg-player').length >= 10`, '展开对局详情')
  const detailPlayers = await evaluate(`document.querySelectorAll('.mg-detail .mg-player').length`)
  const detailHead = await evaluate(`document.querySelector('.mg-detail .mg-detail-head')?.textContent.replace(/\\s+/g, ' ').trim()`)

  await evaluate(`document.querySelector('.mh-more .btn')?.click()`)
  await waitFor(`!!document.querySelector('.mh-modal')`, '打开查看更多')
  const modalInfo = await evaluate(`({
    title: document.querySelector('.mh-modal-head h3')?.textContent.trim(),
    total: document.querySelector('.mh-modal-head span')?.textContent.trim(),
    cards: document.querySelectorAll('.mh-modal .mc-item').length,
    pager: document.querySelector('.mg-pager span')?.textContent.trim(),
  })`)

  const shot = await send('Page.captureScreenshot', { format: 'png' })
  await fs.writeFile(path.join(experimentRoot, 'screenshots', 'baseline-detail-1440.png'), Buffer.from(shot.data, 'base64'))

  console.log(JSON.stringify({ initial, solo, normal, detailPlayers, detailHead, modalInfo, externalRequests: [...externalRequests], errors }, null, 2))
} finally {
  if (ws) ws.close()
  chrome.kill()
}
