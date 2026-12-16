// 验证 Command Deck 全应用原型（外壳 + 总览 + 皮肤）：动画完成状态、KPI、AI 输入、筛选、
// 空态、详情抽屉、刷新反馈与 1280 响应式，并保存截图到 screenshots/。
import fs from 'node:fs/promises'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const WebSocket = require('ws')
const experimentRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const port = 9337
const profileDir = path.join(experimentRoot, '.tmp', `cdp-showcase-${Date.now()}`)
const chrome = spawn(
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profileDir}`,
    '--window-size=1440,1200',
    'http://127.0.0.1:5280/showcase.html?tab=overview',
  ],
  { stdio: 'ignore' }
)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function getTarget() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
      const target = list.find((entry) => entry.type === 'page' && entry.url.includes('showcase.html'))
      if (target) return target
    } catch {
      /* waiting */
    }
    await sleep(200)
  }
  throw new Error('Chrome CDP 未就绪')
}

const target = await getTarget()
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve, reject) => {
  ws.on('open', resolve)
  ws.on('error', reject)
})
let id = 1
const pending = new Map()
const errors = []
const external = new Set()
ws.on('message', (raw) => {
  const message = JSON.parse(raw.toString())
  if (message.id && pending.has(message.id)) {
    const entry = pending.get(message.id)
    pending.delete(message.id)
    if (message.error) entry.reject(new Error(message.error.message))
    else entry.resolve(message.result)
    return
  }
  if (message.method === 'Runtime.exceptionThrown') {
    errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text)
  }
  if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
    errors.push(message.params.args.map((arg) => arg.value || arg.description).join(' '))
  }
  if (message.method === 'Network.requestWillBeSent') {
    const url = message.params.request.url
    if (/^https?:\/\//.test(url) && !url.startsWith('http://127.0.0.1:5280/')) external.add(url)
  }
})
const send = (method, params = {}) => {
  const requestId = id++
  ws.send(JSON.stringify({ id: requestId, method, params }))
  return new Promise((resolve, reject) => pending.set(requestId, { resolve, reject }))
}
const evalJs = async (expression) => {
  const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text)
  return result.result?.value
}
async function waitFor(expression, label, timeout = 10000) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    if (await evalJs(expression)) return
    await sleep(120)
  }
  throw new Error(`等待超时：${label}`)
}
async function shot(name) {
  const result = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true })
  await fs.writeFile(path.join(experimentRoot, 'screenshots', name), Buffer.from(result.data, 'base64'))
}
const clickByText = (selector, text) =>
  evalJs(`(() => {
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((node) => node.textContent.includes(${JSON.stringify(text)}))
    if (!el) return false
    el.click()
    return true
  })()`)

try {
  await send('Runtime.enable')
  await send('Network.enable')
  await send('Page.enable')
  await waitFor(`!!document.querySelector('.cd-topbar') && document.querySelector('.cd-kpi-value')?.textContent.includes('4.3')`, '总览页载入与 KPI 动画完成', 12000)
  await sleep(900)

  const overview = await evalJs(`(() => {
    const topbar = document.querySelector('.cd-topbar');
    const wallet = document.querySelector('.cd-wallet');
    const kpis = [...document.querySelectorAll('.cd-kpi-card')];
    return {
      navLabels: [...document.querySelectorAll('.cd-nav-item')].map((el) => el.textContent.trim()),
      activeNav: document.querySelector('.cd-nav-item.is-active')?.textContent.trim(),
      walletText: wallet?.textContent.replace(/\\s+/g, ' ').trim(),
      accountText: document.querySelector('.cd-account-text')?.textContent.replace(/\\s+/g, ' ').trim(),
      kpiTexts: kpis.map((el) => el.textContent.replace(/\\s+/g, ' ').trim()),
      kpiHeights: kpis.map((el) => Math.round(el.getBoundingClientRect().height)),
      gapGroups: [...document.querySelectorAll('.cd-gap-group')].map((el) => el.textContent.replace(/\\s+/g, ' ').trim()),
      mainChampRows: document.querySelectorAll('.cd-main-row').length,
      mainThumbsLoaded: [...document.querySelectorAll('.cd-main-row img')].filter((img) => img.complete && img.naturalWidth > 0).length,
      mainThumbsTotal: document.querySelectorAll('.cd-main-row img').length,
      topbarOverflow: Math.round(topbar.getBoundingClientRect().right - window.innerWidth),
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      pageHeight: document.documentElement.scrollHeight,
    };
  })()`)
  await shot('redesign-v3-showcase-overview-1440.png')

  // AI 方案输入交互
  await evalJs(`document.querySelector('.cd-ghost-chip')?.click()`)
  const promptValue = await evalJs(`document.querySelector('.cd-composer-box textarea')?.value`)
  await evalJs(`document.querySelector('.cd-send-btn')?.click()`)
  const planLoading = await evalJs(`({ disabled: document.querySelector('.cd-send-btn')?.disabled, text: document.querySelector('.cd-send-btn')?.textContent.replace(/\\s+/g, ' ').trim() })`)
  await waitFor(`!!document.querySelector('.cd-plan-result')`, '生成示例分析结果', 5000)
  await sleep(750)
  const planResult = await evalJs(`(() => ({
    head: document.querySelector('.cd-result-head h3')?.textContent.replace(/\\s+/g, ' ').trim(),
    tiers: [...document.querySelectorAll('.cd-result-tiers .cd-tier-chip')].map((el) => el.textContent.replace(/\\s+/g, '').trim()),
    cards: [...document.querySelectorAll('.cd-result-card')].map((el) => el.querySelector('.cd-result-info > b')?.textContent),
    imagesLoaded: [...document.querySelectorAll('.cd-result-thumb img')].filter((img) => img.complete && img.naturalWidth > 0).length,
    imageTotal: document.querySelectorAll('.cd-result-thumb img').length,
    foot: document.querySelector('.cd-result-foot')?.textContent.replace(/\\s+/g, ' ').trim(),
    toast: document.querySelector('.rd-toast')?.textContent.replace(/\\s+/g, ' ').trim(),
  }))()`)
  await shot('redesign-v3-showcase-overview-result-1440.png')

  // 切到皮肤页
  await clickByText('.cd-nav-item', '皮肤')
  await waitFor(`!!document.querySelector('.cd-skin-card') && document.querySelectorAll('.cd-skin-card').length === 22`, '皮肤页载入', 8000)
  await waitFor(
    `[...document.querySelectorAll('.cd-skin-art > img')].filter((img) => img.complete && img.naturalWidth > 0).length >= 8`,
    '皮肤原画加载',
    8000
  )
  await sleep(1100)
  const skins = await evalJs(`(() => {
    const cards = [...document.querySelectorAll('.cd-skin-card')];
    return {
      activeNav: document.querySelector('.cd-nav-item.is-active')?.textContent.trim(),
      resultTitle: document.querySelector('.cd-armory-title h2')?.textContent.replace(/\\s+/g, ' ').trim(),
      cards: cards.length,
      imagesLoaded: [...document.querySelectorAll('.cd-skin-card .cd-skin-art > img')].filter((img) => img.complete && img.naturalWidth > 0).length,
      ownedCards: cards.filter((el) => el.classList.contains('is-owned')).length,
      clippedCards: cards.filter((el) => el.scrollWidth > el.clientWidth + 1).length,
      clippedBodies: [...document.querySelectorAll('.cd-skin-body')].filter((el) => el.scrollWidth > el.clientWidth + 1).length,
      clippedDemo: [...document.querySelectorAll('.cd-demo-btn')].filter((el) => { const r = el.getBoundingClientRect(); const p = el.closest('.cd-skin-card').getBoundingClientRect(); return r.right > p.right + 1 || r.left < p.left - 1 }).length,
      firstCard: cards[0]?.textContent.replace(/\\s+/g, ' ').trim().slice(0, 90),
      filterGroups: [...document.querySelectorAll('.cd-filter-title span')].map((el) => el.textContent.trim()),
      viewButtons: [...document.querySelectorAll('.cd-view-btn')].map((el) => el.textContent.replace(/\\s+/g, ' ').trim()),
      strip: document.querySelector('.rd-scope-strip')?.textContent.replace(/\\s+/g, ' ').trim(),
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      pageHeight: document.documentElement.scrollHeight,
    };
  })()`)
  const cardSamples = await evalJs(`(() => {
    const cards = [...document.querySelectorAll('.cd-skin-card')];
    const clean = (el) => el ? el.textContent.replace(/\\s+/g, ' ').trim() : null;
    const pick = (name) => {
      const card = cards.find((el) => el.querySelector('.cd-skin-art-title b')?.textContent === name);
      if (!card) return null;
      return {
        text: clean(card),
        flag: clean(card.querySelector('.cd-skin-flag')),
        tags: [...card.querySelectorAll('.cd-skin-tag')].map((el) => el.textContent),
        price: clean(card.querySelector('.cd-skin-price')),
        stats: clean(card.querySelector('.cd-skin-stats')),
        score: clean(card.querySelector('.cd-score-btn')),
        hasDemo: !!card.querySelector('.cd-demo-btn'),
      };
    };
    return {
      total: cards.length,
      titleCount: cards.filter((c) => !!c.querySelector('.cd-skin-art-title b')).length,
      championCountText: cards.filter((c) => /\\d+\\/\\d+/.test(c.querySelector('.cd-skin-art-title small')?.textContent || '')).length,
      flagCount: cards.filter((c) => !!c.querySelector('.cd-skin-flag') || !!c.querySelector('.cd-state-badge.is-owned')).length,
      cardWithTags: cards.filter((c) => c.querySelectorAll('.cd-skin-tag').length > 0).length,
      demoCount: cards.filter((c) => !!c.querySelector('.cd-demo-btn')).length,
      scoreCount: cards.filter((c) => !!c.querySelector('.cd-score-btn')).length,
      sampleFlagWithDeadline: cards.map((c) => c.querySelector('.cd-skin-flag')?.textContent).find((t) => t && t.includes('结束')) || null,
      yuanYi: pick('源计划：林 易'),
      soulVayne: pick('摄魂使者 薇恩'),
      starAhri: pick('星之守护者 阿狸'),
      kdaAhri: pick('K/DA 阿狸'),
    };
  })()`)
  await shot('redesign-v3-showcase-skins-1440.png')

  // 卡片内交互：特效演示不触发送出卡片；推荐值打开明细弹层
  await evalJs(`document.querySelector('.cd-skin-card .cd-demo-btn')?.click()`)
  await sleep(250)
  const demoClick = await evalJs(`({ drawerOpen: !!document.querySelector('.rd-drawer-root.is-open'), toast: document.querySelector('.rd-toast')?.textContent.replace(/\\s+/g, ' ').trim() })`)
  await evalJs(`document.querySelector('.cd-skin-card .cd-score-btn')?.click()`)
  await waitFor(`document.querySelector('.cd-modal-root.is-open') && !!document.querySelector('.cd-score-modal')`, '打开推荐值明细', 4000)
  await sleep(450)
  const scoreModal = await evalJs(`(() => ({
    title: document.querySelector('.cd-score-head h3')?.textContent,
    total: document.querySelector('.cd-score-total')?.textContent.replace(/\\s+/g, ' ').trim(),
    rows: [...document.querySelectorAll('.cd-score-row')].map((el) => el.textContent.replace(/\\s+/g, ' ').trim()),
    foot: document.querySelector('.cd-score-foot span')?.textContent,
  }))()`)
  await shot('redesign-v3-showcase-score-modal-1440.png')
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await sleep(450)
  const scoreModalClosed = await evalJs(`!document.querySelector('.cd-modal-root.is-open')`)

  // 筛选：限时折扣 → 未拥有 → 传说
  await clickByText('.cd-view-btn', '限时折扣')
  await sleep(700)
  const saleFilter = await evalJs(`({ count: document.querySelectorAll('.cd-skin-card').length, title: document.querySelector('.cd-armory-title h2')?.textContent.replace(/\\s+/g, ' ').trim(), chips: [...document.querySelectorAll('.cd-active-chip')].map((el) => el.textContent.trim()) })`)
  await clickByText('.cd-seg-grid button', '未拥有')
  await sleep(600)
  const unownedSaleFilter = await evalJs(`({ count: document.querySelectorAll('.cd-skin-card').length, chips: [...document.querySelectorAll('.cd-active-chip')].map((el) => el.textContent.trim()), resetDisabled: document.querySelector('.cd-filter-reset')?.disabled })`)
  await clickByText('.cd-rarity-chip', '传说')
  await sleep(600)
  const saleUnownedLegendary = await evalJs(`({ count: document.querySelectorAll('.cd-skin-card').length, names: [...document.querySelectorAll('.cd-skin-art-title b')].map((el) => el.textContent) })`)
  await evalJs(`document.querySelector('.cd-filter-reset')?.click()`)
  await waitFor(`document.querySelectorAll('.cd-skin-card').length === 22`, '重置筛选', 5000)

  // 搜索（原生 input 事件）
  await evalJs(`document.querySelector('.cd-search input')?.focus()`)
  await send('Input.insertText', { text: '阿狸' })
  await waitFor(`document.querySelectorAll('.cd-skin-card').length > 0 && document.querySelectorAll('.cd-skin-card').length < 22`, '搜索阿狸', 4000)
  await sleep(350)
  const searchResult = await evalJs(`({ count: document.querySelectorAll('.cd-skin-card').length, names: [...document.querySelectorAll('.cd-skin-art-title b')].map((el) => el.textContent), chip: document.querySelector('.cd-active-chip')?.textContent.trim() })`)

  // 空态
  await evalJs(`document.querySelector('.cd-search input')?.focus(); document.querySelector('.cd-search input')?.select()`)
  await send('Input.insertText', { text: '不存在的皮肤名' })
  await waitFor(`!!document.querySelector('.cd-empty-state')`, '空筛选状态', 4000)
  const emptyState = await evalJs(`document.querySelector('.cd-empty-state')?.textContent.replace(/\\s+/g, ' ').trim()`)
  await evalJs(`document.querySelector('.cd-empty-state .rd-action-btn')?.click()`)
  await waitFor(`document.querySelectorAll('.cd-skin-card').length === 22`, '空态清空筛选恢复', 5000)

  // 打开一张未拥有皮肤详情抽屉
  const openedName = await evalJs(`(() => { const card = [...document.querySelectorAll('.cd-skin-card')].find((el) => !el.classList.contains('is-owned')); if (!card) return null; const name = card.querySelector('.cd-skin-art-title b')?.textContent; card.click(); return name; })()`)
  await waitFor(`document.querySelector('.rd-drawer-root.is-open') && !!document.querySelector('.cd-drawer-art > img')`, '打开皮肤详情抽屉', 5000)
  await waitFor(
    `(() => { const img = document.querySelector('.cd-drawer-art > img'); return !!(img && img.complete && img.naturalWidth > 0) })()`,
    '抽屉原画加载',
    6000
  )
  await sleep(650)
  const drawer = await evalJs(`(() => ({
    openedName: ${JSON.stringify('__NAME__')},
    title: document.querySelector('.cd-drawer-title h2')?.textContent,
    sub: document.querySelector('.cd-drawer-sub')?.textContent.replace(/\\s+/g, ' ').trim(),
    chips: [...document.querySelectorAll('.cd-drawer-chips > *')].map((el) => el.textContent.trim()),
    grid: document.querySelector('.cd-drawer-grid')?.textContent.replace(/\\s+/g, ' ').trim(),
    price: document.querySelector('.cd-drawer-price-card')?.textContent.replace(/\\s+/g, ' ').trim(),
    imageLoaded: (() => { const img = document.querySelector('.cd-drawer-art img'); return !!(img && img.complete && img.naturalWidth > 0) })(),
    bodyOverflow: document.body.style.overflow,
  }))()`).then((info) => ({ ...info, openedName }))
  await shot('redesign-v3-showcase-skin-drawer-1440.png')
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await sleep(550)
  const drawerClosed = await evalJs(`!document.querySelector('.rd-drawer-root.is-open') && document.body.style.overflow === ''`)

  // 顶部刷新反馈 + 重新播放动画
  await evalJs(`document.querySelector('.cd-top-actions .cd-icon-btn')?.click()`)
  await sleep(120)
  const refreshBusy = await evalJs(`({ disabled: document.querySelector('.cd-top-actions .cd-icon-btn')?.disabled, spinning: !!document.querySelector('.cd-top-actions .cd-icon-btn:disabled svg') })`)
  await sleep(950)
  const refreshToast = await evalJs(`document.querySelector('.rd-toast')?.textContent.replace(/\\s+/g, ' ').trim()`)

  // 1280 响应式
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false })
  await waitFor(`document.querySelectorAll('.cd-skin-card').length === 22`, '1280 皮肤页就绪', 5000)
  await sleep(900)
  const skins1280 = await evalJs(`(() => { const bar = document.querySelector('.cd-topbar'); const brand = document.querySelector('.cd-brand').getBoundingClientRect(); const controls = document.querySelector('.cd-win-controls').getBoundingClientRect(); return { overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth, topbarOverflowRight: Math.round(controls.right - window.innerWidth), brandLeft: Math.round(brand.left), topbarHeight: Math.round(bar.getBoundingClientRect().height), pageHeight: document.documentElement.scrollHeight, cardsPerRow: (() => { const cards = [...document.querySelectorAll('.cd-skin-card')]; if (cards.length < 2) return 1; const top = cards[0].getBoundingClientRect().top; return cards.filter((c) => Math.abs(c.getBoundingClientRect().top - top) < 2).length })() } })()`)
  await shot('redesign-v3-showcase-skins-1280.png')
  await clickByText('.cd-nav-item', '总览')
  await waitFor(`!!document.querySelector('.cd-kpi-card') && document.querySelector('.cd-kpi-value')?.textContent.includes('4.3')`, '1280 总览页就绪', 8000)
  await sleep(1000)
  const overview1280 = await evalJs(`({ overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth, kpiColumns: getComputedStyle(document.querySelector('.cd-kpi-row')).gridTemplateColumns, overviewColumns: getComputedStyle(document.querySelector('.cd-overview-grid')).gridTemplateColumns, pageHeight: document.documentElement.scrollHeight })`)
  await shot('redesign-v3-showcase-overview-1280.png')

  console.log(JSON.stringify({ overview, promptValue, planLoading, planResult, skins, cardSamples, demoClick, scoreModal, scoreModalClosed, saleFilter, unownedSaleFilter, saleUnownedLegendary, searchResult, emptyState, drawer, drawerClosed, refreshBusy, refreshToast, skins1280, overview1280, errors, external: [...external] }, null, 2))
} catch (error) {
  console.error('VERIFY_FAILED:', error.message, JSON.stringify({ errors, external: [...external] }))
  process.exitCode = 1
} finally {
  try {
    ws.close()
  } catch {
    /* ignore */
  }
  chrome.kill()
}
