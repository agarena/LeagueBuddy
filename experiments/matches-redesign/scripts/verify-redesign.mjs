// 用无头 Chrome + CDP 检查阶段 3 重设计页面的真实渲染、交互与动效状态，
// 并输出整页与关键交互截图到 screenshots/。
import fs from 'node:fs/promises'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const WebSocket = require('ws')
const experimentRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const chromePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const port = 9334
const profileDir = path.join(experimentRoot, '.tmp', `cdp-redesign-${Date.now()}`)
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
    'http://127.0.0.1:5280/redesign.html',
  ],
  { stdio: 'ignore' }
)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function target() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
      const t = list.find((x) => x.type === 'page' && x.url.includes('redesign.html'))
      if (t) return t
    } catch {}
    await sleep(200)
  }
  throw new Error('chrome not ready')
}

const t = await target()
const ws = new WebSocket(t.webSocketDebuggerUrl)
await new Promise((res, rej) => {
  ws.on('open', res)
  ws.on('error', rej)
})
let id = 1
const pending = new Map()
const errors = []
const ext = new Set()
ws.on('message', (raw) => {
  const m = JSON.parse(raw.toString())
  if (m.id && pending.has(m.id)) {
    const p = pending.get(m.id)
    pending.delete(m.id)
    m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result)
    return
  }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text)
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.value || a.description).join(' '))
  if (m.method === 'Network.requestWillBeSent') {
    const url = m.params.request.url
    if (/^https?:\/\//.test(url) && !url.startsWith('http://127.0.0.1:5280/')) ext.add(url)
  }
})
const send = (method, params = {}) => {
  const n = id++
  ws.send(JSON.stringify({ id: n, method, params }))
  return new Promise((resolve, reject) => pending.set(n, { resolve, reject }))
}
const evalJs = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
  return r.result?.value
}
async function waitFor(expression, label, timeout = 10000) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    if (await evalJs(expression)) return
    await sleep(120)
  }
  throw new Error(`wait timeout: ${label}`)
}
async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true })
  await fs.writeFile(path.join(experimentRoot, 'screenshots', name), Buffer.from(r.data, 'base64'))
}
await send('Runtime.enable')
await send('Network.enable')
await send('Page.enable')
try {
await waitFor(`!!document.querySelector('.rd-mode-tab.is-active') && !document.querySelector('.rd-boot')`, '重设计页面完成载入', 12000)
await sleep(1800)

const read = () =>
  evalJs(`(() => ({
    activeMode: document.querySelector('.rd-mode-tab.is-active .rd-mode-name b')?.textContent,
    winrate: document.querySelector('.rd-winrate-value')?.textContent.trim(),
    kpi: [...document.querySelectorAll('.rd-submetric-value')].map((e) => e.textContent.trim()),
    formStats: [...document.querySelectorAll('.rd-form-stat-val')].map((e) => e.textContent.trim()),
    heatCells: document.querySelectorAll('.rd-heat-cell').length,
    heatVisible: [...document.querySelectorAll('.rd-heat-cell')].filter((e) => getComputedStyle(e).opacity !== '0').length,
    champRows: document.querySelectorAll('.rd-champ-row').length,
    champRowOpacity: getComputedStyle(document.querySelector('.rd-champ-row') || document.body).opacity,
    duoCards: document.querySelectorAll('.rd-duo-card').length,
    matches: document.querySelectorAll('.rd-log-list .rd-match').length,
    matchOpacity: getComputedStyle(document.querySelector('.rd-log-list .rd-match') || document.body).opacity,
    firstMatchOpacity: document.querySelector('.rd-log-list .rd-match') ? getComputedStyle(document.querySelector('.rd-log-list .rd-match')).opacity : null,
    pageHeight: document.documentElement.scrollHeight,
    firstKpiRect: document.querySelector('.rd-panel-metrics')?.getBoundingClientRect().toJSON(),
  }))()`)

const initial = await read()
const cardDetail = await evalJs(`(() => {
  const card = document.querySelector('.rd-panel-log .rd-match-card');
  if (!card) return null;
  return {
    lineups: card.querySelectorAll('.rd-lineup-player').length,
    kitIcons: card.querySelectorAll('.rd-kit-slot img').length,
    itemIcons: card.querySelectorAll('.rd-item-slot img').length,
    tags: card.querySelectorAll('.rd-tag').length,
    hasCS: card.textContent.includes('补兵') && card.textContent.includes('/ 分钟'),
    meta: card.querySelector('.rd-match-meta')?.textContent.replace(/\\s+/g, ' ').trim(),
    ppVisible: /(?:\\+|-)?\\d+(?:\\.\\d+)?\\s*pp\\b/i.test(document.body.innerText),
  };
})()`)
await shot('redesign-v1-full-1440.png')

// 悬停折线图
const chartHit = await evalJs(`(() => { const el = document.querySelector('.rd-chart-hit'); if(!el) return null; const r = el.getBoundingClientRect(); return {x: r.left + r.width * 0.72, y: r.top + r.height * 0.5}; })()`)
let chartTip = null
if (chartHit) {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: chartHit.x, y: chartHit.y })
  await sleep(250)
  chartTip = await evalJs(`document.querySelector('.rd-chart-tip')?.textContent.replace(/\\s+/g, ' ').trim()`)
  await shot('redesign-v1-chart-hover-1440.png')
}

// 悬停热力格
const cellData = await evalJs(`(() => {
  const cells = [...document.querySelectorAll('.rd-heat-cell.is-candidate')];
  const cell = cells[0] || document.querySelector('.rd-heat-cell');
  if (!cell) return null;
  cell.scrollIntoView({block:'center'});
  const r = cell.getBoundingClientRect();
  return { x: r.left + r.width/2, y: r.top + r.height/2 };
})()`)
let cellReadout = null
if (cellData) {
  await sleep(200)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cellData.x, y: cellData.y })
  await sleep(250)
  cellReadout = await evalJs(`document.querySelector('.rd-inspector')?.textContent.replace(/\\s+/g, ' ').trim()`)
}
await sleep(200)

// M3：切换到「不分周几」汇总视图并截图，再切回「按星期」
const timeToggleLabels = await evalJs(`[...document.querySelectorAll('.rd-time-toggle button')].map((b) => b.textContent)`)
await evalJs(`[...document.querySelectorAll('.rd-time-toggle button')].find((b) => b.textContent === '不分周几')?.click()`)
await sleep(500)
const timeSummaryAram = await evalJs(`({
  active: document.querySelector('.rd-time-toggle button.is-active')?.textContent,
  summaryShown: !!document.querySelector('.rd-time-summary'),
  slots: document.querySelectorAll('.rd-slot-card').length,
  slotLabels: [...document.querySelectorAll('.rd-slot-label')].map((e) => e.textContent.replace(/\\s+/g, ' ').trim()),
  matrixCells: document.querySelectorAll('.rd-heat-cell').length,
  insight: document.querySelector('.rd-summary-foot p')?.textContent,
})`)
await shot('redesign-v2-time-summary-1440.png')
await evalJs(`[...document.querySelectorAll('.rd-time-toggle button')].find((b) => b.textContent === '按星期')?.click()`)
await sleep(500)
const timeBackToMatrix = await evalJs(`({ cells: document.querySelectorAll('.rd-heat-cell').length, summaryShown: !!document.querySelector('.rd-time-summary') })`)

// 交互：口径弹层 / 次级动作 toast / 英雄排序切换
await evalJs(`document.querySelector('.rd-caliber-btn')?.click()`)
await sleep(200)
const caliber = await evalJs(`document.querySelector('.rd-caliber-pop')?.textContent.replace(/\\s+/g,' ').trim().slice(0, 120)`)
await evalJs(`document.querySelector('.rd-caliber-btn')?.click()`)
await sleep(150)
await evalJs(`document.querySelector('.rd-scope-actions .rd-action-btn')?.click()`)
await sleep(200)
const toast = await evalJs(`document.querySelector('.rd-toast')?.textContent.replace(/\\s+/g,' ').trim()`)
const firstChampBefore = await evalJs(`document.querySelector('.rd-champ-row .rd-champ-id b')?.textContent`)
await evalJs(`[...document.querySelectorAll('.rd-toggle button')].find(b => b.textContent.includes('胜率'))?.click()`)
await sleep(550)
const firstChampAfter = await evalJs(`document.querySelector('.rd-champ-row .rd-champ-id b')?.textContent`)
await evalJs(`[...document.querySelectorAll('.rd-toggle button')].find(b => b.textContent.includes('场次'))?.click()`)
await sleep(350)

// 展开第一局（先检查加载骨架）
await evalJs(`window.scrollTo(0, 0); document.querySelector('.rd-panel-log .rd-match-card')?.click()`)
const loadingSkeleton = await evalJs(`!!document.querySelector('.rd-panel-log .rd-detail-skeleton')`)
await waitFor(`document.querySelectorAll('.rd-panel-log .rd-match.is-open .rd-player').length >= 10`, '展开对局详情', 6000)
const detailInfo = await evalJs(`({ players: document.querySelectorAll('.rd-log-list .rd-match.is-open .rd-player').length, head: document.querySelector('.rd-log-list .rd-match.is-open .rd-detail-head')?.textContent.replace(/\\s+/g,' ').trim() })`)
await sleep(650)
await shot('redesign-v1-detail-1440.png')

// 打开档案抽屉
await evalJs(`document.querySelector('.rd-more-btn')?.click()`)
await sleep(600)
const drawerOpen = await evalJs(`document.querySelector('.rd-drawer-root')?.classList.contains('is-open')`)
await shot('redesign-v1-drawer-1440.png')
// 筛选负场
await evalJs(`[...document.querySelectorAll('.rd-filter-tab')].find(b => b.textContent.includes('负'))?.click()`)
await sleep(400)
const lossFilter = await evalJs(`({ active: document.querySelector('.rd-filter-tab.is-active')?.textContent.replace(/\\s+/g,' ').trim(), firstResult: document.querySelector('.rd-drawer .rd-match-verdict')?.textContent, count: document.querySelector('.rd-drawer-count')?.textContent.replace(/\\s+/g,' ').trim() })`)
await evalJs(`document.querySelector('.rd-drawer-foot .rd-page-btn:last-child')?.click()`)
await sleep(250)
const drawerPage2 = await evalJs(`document.querySelector('.rd-page-indicator')?.textContent.replace(/\\s+/g,' ').trim()`)
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
await sleep(500)
const closedByEsc = !(await evalJs(`document.querySelector('.rd-drawer-root')?.classList.contains('is-open')`))

// 切换模式：等待 veil 出现再等待完成
await evalJs(`[...document.querySelectorAll('.rd-mode-tab')].find(b => b.textContent.includes('单双'))?.click()`)
await sleep(80)
const duringSwitch = await evalJs(`({ veil: !!document.querySelector('.rd-stage-veil'), busy: document.querySelector('.rd-scope')?.classList.contains('is-busy'), sampling: document.querySelector('.rd-strip-item.is-sampling')?.textContent.replace(/\\s+/g,' ').trim() })`)
await waitFor(`document.querySelector('.rd-mode-tab.is-active .rd-mode-name b')?.textContent === '单双' && !document.querySelector('.rd-stage-veil') && document.querySelector('.rd-winrate-value')?.textContent.trim() === '51.7%'`, '切换到单双', 6000)
await sleep(700)
const solo = await read()
await shot('redesign-v1-solo-1440.png')

// 灵活：低样本时段汇总降级
await evalJs(`[...document.querySelectorAll('.rd-mode-tab')].find(b => b.textContent.includes('灵活'))?.click()`)
await waitFor(`document.querySelector('.rd-mode-tab.is-active .rd-mode-name b')?.textContent === '灵活' && !document.querySelector('.rd-stage-veil')`, '切换到灵活', 6000)
await sleep(1350)
const flex = await evalJs(`({
  winrate: document.querySelector('.rd-winrate-value')?.textContent.trim(),
  timeSummary: !!document.querySelector('.rd-time-summary'),
  slotCards: document.querySelectorAll('.rd-slot-card').length,
  champRows: document.querySelectorAll('.rd-champ-row').length,
  champFold: document.querySelector('.rd-champ-fold')?.textContent.replace(/\\s+/g,' ').trim(),
  duoCards: document.querySelectorAll('.rd-duo-card').length,
  damagePct: document.querySelector('.rd-log-list .rd-match-dmg > b')?.textContent.trim(),
})`)
await shot('redesign-v1-flex-1440.png')
const flexToggleDefault = await evalJs(`document.querySelector('.rd-time-toggle button.is-active')?.textContent`)
await evalJs(`[...document.querySelectorAll('.rd-time-toggle button')].find((b) => b.textContent === '按星期')?.click()`)
await sleep(500)
const flexManualWeekday = await evalJs(`({
  active: document.querySelector('.rd-time-toggle button.is-active')?.textContent,
  cells: document.querySelectorAll('.rd-heat-cell').length,
  banner: document.querySelector('.rd-summary-banner.is-inline')?.textContent.replace(/\\s+/g, ' ').trim(),
})`)
await evalJs(`[...document.querySelectorAll('.rd-time-toggle button')].find((b) => b.textContent === '不分周几')?.click()`)
await sleep(300)

// 匹配：结果点阵 + 时段汇总
await evalJs(`[...document.querySelectorAll('.rd-mode-tab')].find(b => b.textContent.includes('匹配'))?.click()`)
await waitFor(`document.querySelector('.rd-mode-tab.is-active .rd-mode-name b')?.textContent === '匹配' && !document.querySelector('.rd-stage-veil')`, '切换到匹配', 6000)
await sleep(1500)
const normal = await evalJs(`({
  winrate: document.querySelector('.rd-winrate-value')?.textContent.trim(),
  dots: document.querySelectorAll('.rd-result-dot').length,
  dotVisible: [...document.querySelectorAll('.rd-result-dot')].every((e) => getComputedStyle(e).opacity !== '0'),
  timeSummary: !!document.querySelector('.rd-time-summary'),
  formStats: [...document.querySelectorAll('.rd-form-stat-val')].map((e) => e.textContent.trim()),
  foldText: document.querySelector('.rd-champ-fold')?.textContent.replace(/\\s+/g,' ').trim(),
})`)
await shot('redesign-v1-normal-1440.png')

// 1280 宽度响应式检查（切回大乱斗）
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false })
await evalJs(`[...document.querySelectorAll('.rd-mode-tab')].find(b => b.textContent.includes('大乱斗'))?.click()`)
await waitFor(`document.querySelector('.rd-mode-tab.is-active .rd-mode-name b')?.textContent === '大乱斗' && !document.querySelector('.rd-stage-veil')`, '切回大乱斗', 6000)
await sleep(1350)
const layout1280 = await evalJs(`({
  overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  overview: getComputedStyle(document.querySelector('.rd-row-overview')).gridTemplateColumns,
  middle: getComputedStyle(document.querySelector('.rd-row-middle')).gridTemplateColumns,
  pageHeight: document.documentElement.scrollHeight,
})`)
await shot('redesign-v1-1280.png')

console.log(JSON.stringify({ initial, cardDetail, timeToggleLabels, timeSummaryAram, timeBackToMatrix, chartTip, cellReadout, caliber, toast, firstChampBefore, firstChampAfter, loadingSkeleton, detailInfo, drawerOpen, lossFilter, drawerPage2, closedByEsc, duringSwitch, solo, flex, flexToggleDefault, flexManualWeekday, normal, layout1280, errors, external: [...ext] }, null, 2))
} catch (error) {
  console.error('VERIFY_FAILED:', error.message, JSON.stringify({ errors, external: [...ext] }))
  process.exitCode = 1
} finally {
  try { ws.close() } catch {}
  chrome.kill()
}
