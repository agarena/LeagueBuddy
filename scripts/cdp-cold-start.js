'use strict'

// CDP 冷启动复现：轮询 /json，App 页面一出现立即点击"战绩"tab，抓首屏状态。
// 用法：先启动 npx electron . --remote-debugging-port=9222，再立刻跑本脚本。
// 运行：node scripts/cdp-cold-start.js

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function findPage(attempts = 60) {
  for (let i = 0; i < attempts; i++) {
    try {
      const targets = await fetch('http://127.0.0.1:9222/json').then((r) => r.json())
      const page = targets.find((t) => t.type === 'page' && (t.title === 'LeagueBuddy' || /index\.html/.test(t.url || '')))
      if (page) return { page, waitedMs: i * 300 }
    } catch { /* 还没起来 */ }
    await sleep(300)
  }
  return null
}

async function main() {
  const found = await findPage()
  if (!found) throw new Error('60 次轮询未发现 LeagueBuddy 页面')
  console.log('[cold] 页面出现（已等待 %d ms），立即点击战绩 tab', found.waitedMs)

  const ws = new WebSocket(found.page.webSocketDebuggerUrl)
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

  // 记录点击时刻的 document.readyState 与 React 挂载状态
  const pre = await evaluate(`({ readyState: document.readyState, hasRoot: !!document.getElementById('root'), navs: [...document.querySelectorAll('.nav-btn')].length })`)
  console.log('[cold] 点击前状态:', JSON.stringify(pre))

  const click = await evaluate(`(() => {
    const btns = [...document.querySelectorAll('.nav-btn')]
    const target = btns.find(b => /战绩/.test(b.textContent || ''))
    if (!target) return { found: false, navs: btns.length }
    target.click()
    return { found: true }
  })()`)
  console.log('[cold] 点击:', JSON.stringify(click))

  // 连续采样：每 700ms 抓一次 message，直到 success 或 12s 超时
  for (let i = 0; i < 18; i++) {
    await sleep(700)
    const snap = await evaluate(`(() => ({
      t: Date.now(),
      message: document.querySelector('.stats-message')?.textContent || null,
      cards: document.querySelector('.stats-card')?.textContent || null,
      rows: document.querySelectorAll('.mg-item').length,
    }))()`)
    const mark = snap.message ? 'MSG=' + snap.message : (snap.rows ? 'rows=' + snap.rows : 'blank')
    console.log('[cold] +%dms %s', (i + 1) * 700, mark)
    if (snap.rows > 0) break
  }
  ws.close()
}

main().catch((err) => { console.error('[cold] 失败:', err.message); process.exit(1) })
