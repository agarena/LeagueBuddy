'use strict'

// 真机 LP 接口探针：对比 current-ranked-stats 的 query 与路径参数两种调用返回。
// 运行：node scripts/probe-ranked.js <port> <token> <puuid>

const https = require('node:https')

const [port, token, puuid] = process.argv.slice(2)
if (!port || !token || !puuid) {
  console.error('用法: node scripts/probe-ranked.js <port> <token> <puuid>')
  process.exit(1)
}

function get(path) {
  return new Promise((resolve) => {
    const req = https.request(
      {
        host: '127.0.0.1',
        port,
        path,
        method: 'GET',
        headers: {
          Authorization: 'Basic ' + Buffer.from(`riot:${token}`, 'utf8').toString('base64'),
          Accept: 'application/json',
        },
        rejectUnauthorized: false,
        timeout: 8000,
      },
      (res) => {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8')
          let json = null
          try { json = JSON.parse(text) } catch { /* noop */ }
          resolve({ status: res.statusCode, json, text: text.slice(0, 400) })
        })
      }
    )
    req.on('error', (e) => resolve({ status: 0, error: e.message }))
    req.on('timeout', () => { req.destroy(); resolve({ status: 0, error: 'timeout' }) })
    req.end()
  })
}

async function main() {
  const a = await get(`/lol-ranked/v1/current-ranked-stats?puuid=${encodeURIComponent(puuid)}`)
  console.log('[query] status=%s json=%s', a.status, JSON.stringify(a.json && a.json.queueMap ? Object.keys(a.json.queueMap) : a.json).slice(0, 300))
  const b = await get(`/lol-ranked/v1/current-ranked-stats/${encodeURIComponent(puuid)}`)
  console.log('[path]  status=%s', b.status)
  if (b.json && b.json.queueMap) {
    for (const [k, v] of Object.entries(b.json.queueMap)) {
      console.log('[path]  %s = lp:%s tier:%s rank:%s', k, v.leaguePoints, v.tier, v.rank)
    }
  } else {
    console.log('[path]  body=%s', (b.text || '').slice(0, 200))
  }
}

main()
