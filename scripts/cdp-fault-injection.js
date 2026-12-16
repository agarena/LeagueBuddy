'use strict'

// CDP 故障注入自测：让 matchLocal 第一次调用失败，验证战绩页静默自愈不出错误态。
// 运行：node scripts/cdp-fault-injection.js
// 前提：npx electron . --remote-debugging-port=9222

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function main() {
  const targets = await fetch('http://127.0.0.1:9222/json').then((r) => r.json())
  const page = targets.find((t) => t.type === 'page' && (t.title === 'LeagueBuddy' || /index\.html/.test(t.url || '')))
  if (!page) throw new Error('未找到 LeagueBuddy 页面')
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

  // 1) 注入故障：matchLocal 第一次调用失败，之后透传
  await evaluate(`(() => {
    const orig = window.lol.matchLocal.bind(window.lol)
    window.__faultDone = false
    window.lol.matchLocal = (opts) => {
      if (!window.__faultDone) {
        window.__faultDone = true
        return Promise.reject(new Error('模拟瞬时失败'))
      }
      return orig(opts)
    }
    return 'injected'
  })()`)
  console.log('[fault] 已注入：matchLocal 首次调用将失败')

  // 2) 触发 effect 重跑：切走再切回战绩 tab
  await evaluate(`[...document.querySelectorAll('.nav-btn')].find(b => !/战绩/.test(b.textContent))?.click()`)
  await sleep(600)
  await evaluate(`[...document.querySelectorAll('.nav-btn')].find(b => /战绩/.test(b.textContent))?.click()`)

  // 3) 观察自愈：成功则不出错误态，直接有数据
  for (let i = 0; i < 10; i++) {
    await sleep(500)
    const snap = await evaluate(`(() => ({
      message: document.querySelector('.stats-message')?.textContent || null,
      rows: document.querySelectorAll('.mg-item').length,
      firstCard: document.querySelector('.stats-card')?.textContent || null,
    }))()`)
    console.log('[fault] +%dms %s', (i + 1) * 500, snap.message ? 'MSG=' + snap.message : (snap.rows ? 'rows=' + snap.rows : 'blank'))
    if (snap.rows > 0) {
      console.log('[fault] 自愈成功：首次故障被静默重试兜住，未出现错误态')
      ws.close()
      return
    }
    if (snap.message && /加载失败/.test(snap.message)) {
      console.error('[fault] 自愈失败：错误态暴露给了用户')
      ws.close()
      process.exit(1)
    }
  }
  console.error('[fault] 超时未出数据')
  ws.close()
  process.exit(1)
}

main().catch((err) => { console.error('[fault] 失败:', err.message); process.exit(1) })
