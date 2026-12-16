'use strict'

// CDP 点击"生成分享图"按钮：走 App 内 IPC 全链路导出，抓取结果提示。
// 运行：node scripts/cdp-click-report.js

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

  await evaluate(`[...document.querySelectorAll('.nav-btn')].find(b => /战绩/.test(b.textContent || ''))?.click()`)
  await sleep(1200)
  const clicked = await evaluate(`(() => {
    const btn = [...document.querySelectorAll('.stats-controls button')].find(b => /生成分享图/.test(b.textContent || ''))
    if (!btn) return { found: false, disabled: null }
    if (btn.disabled) return { found: true, disabled: true }
    btn.click()
    return { found: true, disabled: false }
  })()`)
  console.log('[report] 按钮:', JSON.stringify(clicked))

  for (let i = 0; i < 20; i++) {
    await sleep(1000)
    const notice = await evaluate(`document.querySelector('.stats-message.notice')?.textContent || null`)
    if (notice) {
      console.log('[report] 结果: %s', notice)
      ws.close()
      return
    }
  }
  console.error('[report] 超时未见结果提示')
  ws.close()
  process.exit(1)
}

main().catch((err) => { console.error('[report] 失败:', err.message); process.exit(1) })
