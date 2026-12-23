'use strict'

// 封号查询：本地 QQ 输入 → 调用第三方免密查询接口 → 归一化结果；收藏数据只保存在本机 userData。
// 数据来源为第三方聚合接口，仅供参考，不代表官方结果。

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const https = require('node:https')

const PROVIDERS = Object.freeze({
  '4png': {
    label: '4png',
    endpoint: 'https://yun.4png.com/api/query.html',
    tokenLabel: 'API Token',
  },
  cseu: {
    label: 'cseu',
    endpoint: 'https://api.cseu.cn/api/query',
    tokenLabel: 'API Key',
  },
})
const DEFAULT_PROVIDER = '4png'
const QQ_RE = /^\d{5,12}$/
const STORE_VERSION = 1
const STORE_FILE = 'ban-query.json'
let dataDir = path.join(os.homedir(), '.leaguebuddy')

function configure(options = {}) {
  if (options.dataDir) dataDir = options.dataDir
}

function normalizeQq(value) {
  const text = String(value == null ? '' : value).trim()
  return QQ_RE.test(text) ? text : ''
}

function parseQqList(input) {
  const raw = String(input == null ? '' : input)
  const parts = raw.split(/[\s,，;；、|/]+/).map((s) => s.trim()).filter(Boolean)
  const valid = []
  const invalid = []
  const seen = new Set()
  for (const part of parts) {
    if (!QQ_RE.test(part)) {
      invalid.push(part)
      continue
    }
    if (seen.has(part)) continue
    seen.add(part)
    valid.push(part)
  }
  return { valid, invalid }
}

function requestJson({ method = 'GET', url, headers = {}, body = null, timeout = 8000 } = {}) {
  return new Promise((resolve, reject) => {
    let parsed
    try {
      parsed = new URL(url)
    } catch {
      reject(new Error('查询地址无效'))
      return
    }
    if (parsed.protocol !== 'https:') {
      reject(new Error('查询地址必须使用 HTTPS'))
      return
    }
    const payload = body == null ? null : Buffer.from(JSON.stringify(body), 'utf8')
    const req = https.request(
      {
        host: parsed.hostname,
        port: parsed.port || 443,
        path: parsed.pathname + parsed.search,
        method,
        timeout,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'LeagueBuddy',
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': payload.length } : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks = []
        res.on('data', (chunk) => chunks.push(chunk))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8')
          let json = null
          try {
            json = JSON.parse(text)
          } catch {
            json = null
          }
          resolve({ status: res.statusCode || 0, json, text })
        })
      }
    )
    req.on('timeout', () => {
      try { req.destroy(new Error('请求超时')) } catch { /* ignore */ }
    })
    req.on('error', (error) => reject(new Error((error && error.message) || '网络请求失败')))
    if (payload) req.write(payload)
    req.end()
  })
}

function statusFromText(text) {
  const value = String(text || '')
  if (/冻结|frozen/i.test(value)) return 'frozen'
  if (/封禁|封号|封停|banned/i.test(value)) return 'banned'
  if (/正常|未封|not[_ ]?banned|normal/i.test(value)) return 'normal'
  return 'unknown'
}

function parseTimeFromText(text, label) {
  const re = new RegExp(`${label}\\s*[:：]?\\s*(\\d{4})[-/年](\\d{1,2})[-/月](\\d{1,2})日?\\s*(\\d{1,2}:\\d{2}(?::\\d{2})?)?`)
  const m = String(text || '').match(re)
  if (!m) return ''
  const pad = (n) => String(n).padStart(2, '0')
  return `${m[1]}-${pad(m[2])}-${pad(m[3])}${m[4] ? ` ${m[4]}` : ''}`
}

function normalize4png(json, qq) {
  if (!json || typeof json !== 'object') throw new Error('封号接口返回格式异常')
  const data = json.data && typeof json.data === 'object' ? json.data : {}
  const code = Number(json.code)
  if (Number.isFinite(code) && code !== 200) {
    throw new Error(String(json.msg || `封号接口错误 ${code}`))
  }
  const rawReturn = String(data.return || data.status || '')
  const statusText = rawReturn || String(json.msg || '')
  let status = statusFromText(rawReturn) !== 'unknown' ? statusFromText(rawReturn) : statusFromText(`${json.msg || ''} ${data.banmsg || ''}`)
  if (status === 'unknown' && Number.isFinite(code) && code === 200 && !rawReturn && !json.msg) status = 'normal'
  const banmsg = String(data.banmsg || '')
  return {
    qq,
    provider: '4png',
    status,
    statusText: statusText || (status === 'normal' ? '正常' : status === 'frozen' ? '冻结' : status === 'banned' ? '封禁' : '未知'),
    reason: banmsg || String(json.msg || ''),
    banMessage: banmsg,
    remaining: String(data.rammsg || ''),
    startTime: parseTimeFromText(banmsg, '封禁时间'),
    endTime: parseTimeFromText(banmsg, '封禁至') || parseTimeFromText(banmsg, '解封时间') || parseTimeFromText(banmsg, '解禁时间'),
    raw: json,
  }
}

function normalizeCseu(json, qq) {
  if (!json || typeof json !== 'object') throw new Error('封号接口返回格式异常')
  const code = Number(json.code)
  if (Number.isFinite(code) && code !== 0) {
    const errors = {
      1001: '参数错误（QQ 格式错误或缺少 key）',
      1002: 'API Key 无效',
      1003: 'API Key 已被禁用',
      1004: '当前 IP 不在白名单中',
      1005: '超出查询频率限制',
      2001: '账户余额不足',
      2002: '套餐次数不足或已过期',
      3001: '查询服务异常',
    }
    throw new Error(errors[code] || String(json.msg || `封号接口错误 ${code}`))
  }
  const data = json.data && typeof json.data === 'object' ? json.data : {}
  const statusRaw = String(data.status || '')
  const statusText = String(data.status_text || '')
  const textStatus = statusFromText(`${statusText} ${json.msg || ''}`)
  let status = textStatus !== 'unknown' ? textStatus : statusFromText(statusRaw)
  if (status === 'unknown' && statusRaw === 'normal') status = 'normal'
  const message = String(json.msg || '')
  return {
    qq,
    provider: 'cseu',
    status,
    statusText: statusText || (status === 'normal' ? '正常' : status === 'frozen' ? '冻结' : status === 'banned' ? '封禁' : '未知'),
    reason: message || statusText,
    banMessage: message,
    remaining: '',
    startTime: parseTimeFromText(message, '封禁时间'),
    endTime: parseTimeFromText(message, '解禁时间') || parseTimeFromText(message, '封禁至'),
    raw: json,
  }
}

async function queryBan({ qq, provider = DEFAULT_PROVIDER, token = '' } = {}, dependencies = {}) {
  const normalizedQq = normalizeQq(qq)
  if (!normalizedQq) throw Object.assign(new Error('请输入 5 到 12 位数字的 QQ 号'), { code: 'BAD_QQ' })
  const key = String(token || '').trim()
  if (!key) throw Object.assign(new Error('请先在封号查询页配置接口 Token / Key'), { code: 'NO_TOKEN' })
  const providerId = Object.prototype.hasOwnProperty.call(PROVIDERS, provider) ? provider : DEFAULT_PROVIDER
  const request = dependencies.requestJson || requestJson
  const checkedAt = (dependencies.now || Date.now)()
  if (providerId === '4png') {
    const base = endpointFor(dependencies, providerId)
    const url = `${base}?qq=${encodeURIComponent(normalizedQq)}&token=${encodeURIComponent(key)}`
    const res = await request({ method: 'GET', url })
    if (!res || res.status < 200 || res.status >= 300) {
      throw new Error(`封号接口请求失败${res && res.status ? `（HTTP ${res.status}）` : ''}`)
    }
    if (!res.json) throw new Error('封号接口返回不是有效 JSON')
    return { ...normalize4png(res.json, normalizedQq), checkedAt }
  }
  const base = endpointFor(dependencies, providerId)
  const res = await request({
    method: 'POST',
    url: base,
    headers: { 'Content-Type': 'application/json' },
    body: { qq: normalizedQq, key },
  })
  if (!res || res.status < 200 || res.status >= 300) {
    throw new Error(`封号接口请求失败${res && res.status ? `（HTTP ${res.status}）` : ''}`)
  }
  if (!res.json) throw new Error('封号接口返回不是有效 JSON')
  return { ...normalizeCseu(res.json, normalizedQq), checkedAt }
}

function endpointFor(dependencies, providerId) {
  if (dependencies && typeof dependencies.endpoint === 'string' && dependencies.endpoint) return dependencies.endpoint
  return PROVIDERS[providerId].endpoint
}

// ---------- 本地收藏存储 ----------

function storeFile() {
  return path.join(dataDir, STORE_FILE)
}

function createEmptyStore() {
  return { version: STORE_VERSION, favorites: [] }
}

function normalizeFavorite(item) {
  const qq = normalizeQq(item && item.qq)
  if (!qq) return null
  const out = {
    qq,
    alias: String((item && item.alias) || '').trim().slice(0, 60),
    note: String((item && item.note) || '').trim().slice(0, 200),
    createdAt: Number(item && item.createdAt) || Date.now(),
    lastStatus: item && typeof item.lastStatus === 'string' ? item.lastStatus : '',
    lastStatusText: item && typeof item.lastStatusText === 'string' ? item.lastStatusText : '',
    lastResult: item && item.lastResult && typeof item.lastResult === 'object' ? item.lastResult : null,
    lastCheckedAt: Number(item && item.lastCheckedAt) || 0,
  }
  return out
}

function loadStore() {
  try {
    const raw = JSON.parse(fs.readFileSync(storeFile(), 'utf8'))
    const favorites = Array.isArray(raw && raw.favorites) ? raw.favorites.map(normalizeFavorite).filter(Boolean) : []
    const seen = new Set()
    return {
      version: STORE_VERSION,
      favorites: favorites.filter((item) => {
        if (seen.has(item.qq)) return false
        seen.add(item.qq)
        return true
      }),
    }
  } catch {
    return createEmptyStore()
  }
}

function saveStore(store) {
  const target = storeFile()
  fs.mkdirSync(path.dirname(target), { recursive: true })
  const tmp = `${target}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8')
  fs.renameSync(tmp, target)
  return store
}

function listFavorites() {
  return loadStore().favorites
}

function addFavorite(input = {}) {
  const fav = normalizeFavorite({ ...input, createdAt: Date.now() })
  if (!fav) throw Object.assign(new Error('QQ 号格式无效'), { code: 'BAD_QQ' })
  const store = loadStore()
  const index = store.favorites.findIndex((item) => item.qq === fav.qq)
  if (index >= 0) {
    const existing = store.favorites[index]
    store.favorites[index] = {
      ...existing,
      alias: fav.alias || existing.alias,
      note: fav.note || existing.note,
    }
  } else {
    store.favorites.unshift(fav)
  }
  saveStore(store)
  return store.favorites.find((item) => item.qq === fav.qq)
}

function removeFavorite(qq) {
  const normalized = normalizeQq(qq)
  if (!normalized) return false
  const store = loadStore()
  const next = store.favorites.filter((item) => item.qq !== normalized)
  if (next.length === store.favorites.length) return false
  store.favorites = next
  saveStore(store)
  return true
}

function updateFavorite(qq, patch = {}) {
  const normalized = normalizeQq(qq)
  if (!normalized) throw Object.assign(new Error('QQ 号格式无效'), { code: 'BAD_QQ' })
  const store = loadStore()
  const index = store.favorites.findIndex((item) => item.qq === normalized)
  if (index < 0) throw Object.assign(new Error('收藏中不存在该 QQ'), { code: 'NOT_FOUND' })
  const current = store.favorites[index]
  const next = {
    ...current,
    alias: patch.alias != null ? String(patch.alias).trim().slice(0, 60) : current.alias,
    note: patch.note != null ? String(patch.note).trim().slice(0, 200) : current.note,
  }
  if (patch.lastResult && typeof patch.lastResult === 'object') {
    next.lastResult = patch.lastResult
    next.lastStatus = String(patch.lastResult.status || '')
    next.lastStatusText = String(patch.lastResult.statusText || '')
    next.lastCheckedAt = Number(patch.lastResult.checkedAt) || Date.now()
  }
  store.favorites[index] = next
  saveStore(store)
  return next
}

function recordResult(result) {
  const qq = normalizeQq(result && result.qq)
  if (!qq) return null
  const store = loadStore()
  const index = store.favorites.findIndex((item) => item.qq === qq)
  if (index < 0) return null
  const current = store.favorites[index]
  const next = {
    ...current,
    lastResult: result,
    lastStatus: result.status || '',
    lastStatusText: result.statusText || '',
    lastCheckedAt: Number(result.checkedAt) || Date.now(),
  }
  store.favorites[index] = next
  saveStore(store)
  return next
}

module.exports = {
  PROVIDERS,
  DEFAULT_PROVIDER,
  QQ_RE,
  configure,
  normalizeQq,
  parseQqList,
  statusFromText,
  normalize4png,
  normalizeCseu,
  queryBan,
  loadStore,
  createEmptyStore,
  listFavorites,
  addFavorite,
  removeFavorite,
  updateFavorite,
  recordResult,
}
