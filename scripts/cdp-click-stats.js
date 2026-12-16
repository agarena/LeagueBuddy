'use strict'

// CDP 自测：模拟用户点击"战绩"tab，抓取首屏加载状态与错误文案。
// 运行：node scripts/cdp-click-stats.js [等待毫秒]
// 前提：npx electron . --remote-debugging-port=9222

const WAIT = Number(process.argv[2]) || 3500

async function main() {
  const targets = await fetch('http://127.0.0.1:9222/json').then((r) => r.json())
  const page = targets.find((t) => t.type === 'page' && (t.title === 'LeagueBuddy' || /index\.html/.test(t.url || '')))
  if (!page) throw new Error('未找到 LeagueBuddy 页面：' + JSON.stringify(targets.map((t) => ({ t: t.type, title: t.title, url: t.url }))))

  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })

  let seq = 0
  const pending = new Map()
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data)
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      if (msg.error) reject(new Error(msg.error.message))
      else resolve(msg.result)
    }
  }
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error('页面异常: ' + JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text))
    return r.result.value
  }

  const clickResult = await evaluate(`(() => {
    const btns = [...document.querySelectorAll('.nav-btn')]
    const target = btns.find(b => /战绩/.test(b.textContent || ''))
    if (!target) return { found: false, navs: btns.map(b => b.textContent.trim()) }
    target.click()
    return { found: true, label: target.textContent.trim() }
  })()`)
  console.log('[cdp] 点击战绩 tab:', JSON.stringify(clickResult))

  await new Promise((r) => setTimeout(r, WAIT))

  const state = await evaluate(`(() => ({
    message: document.querySelector('.stats-message')?.textContent || null,
    messageClass: document.querySelector('.stats-message')?.className || null,
    cards: [...document.querySelectorAll('.stats-card')].map(c => c.textContent.replace(/\\s+/g, ' ').trim()).slice(0, 5),
    meta: document.querySelector('.stats-meta')?.textContent || null,
    gameRows: document.querySelectorAll('.mg-item').length,
    syncBar: document.querySelector('.stats-sync')?.textContent || null,
  }))()`)
  console.log('[cdp] 战绩页状态:', JSON.stringify(state, null, 1))

  // 第二次进入（模拟"刷新"）：切走再切回
  await evaluate(`(() => {
    const btns = [...document.querySelectorAll('.nav-btn')]
    btns.find(b => !/战绩/.test(b.textContent))?.click()
  })()`)
  await new Promise((r) => setTimeout(r, 800))
  await evaluate(`(() => {
    const btns = [...document.querySelectorAll('.nav-btn')]
    btns.find(b => /战绩/.test(b.textContent))?.click()
  })()`)
  await new Promise((r) => setTimeout(r, WAIT))
  const state2 = await evaluate(`(() => ({
    message: document.querySelector('.stats-message')?.textContent || null,
    meta: document.querySelector('.stats-meta')?.textContent || null,
    gameRows: document.querySelectorAll('.mg-item').length,
  }))()`)
  console.log('[cdp] 切走切回后（模拟刷新）:', JSON.stringify(state2, null, 1))

  ws.close()
}

main().catch((err) => { console.error('[cdp] 失败:', err.message); process.exit(1) })
