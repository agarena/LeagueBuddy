'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')

const VERSION = 1
const DEFAULT_TTL_MS = 10 * 60 * 1000
let cacheDir = path.join(os.tmpdir(), 'lol-skin-planner', 'cache')

function configure({ cacheDir: dir } = {}) {
  if (dir) cacheDir = dir
}

function keyFor({ puuid, serverId, count }) {
  return crypto.createHash('sha256').update(`${puuid}|${serverId}|${count}`).digest('hex').slice(0, 20)
}

function fileFor(options) {
  return path.join(options.cacheDir || cacheDir, `match-stats-${keyFor(options)}.json`)
}

function sanitize(value) {
  if (Array.isArray(value)) return value.map(sanitize)
  if (!value || typeof value !== 'object') return value
  const result = {}
  for (const [key, child] of Object.entries(value)) {
    if (/token|authorization|entitlement|secret|password/i.test(key)) continue
    result[key] = sanitize(child)
  }
  return result
}

function readCache(options) {
  try {
    const file = fileFor(options)
    const data = JSON.parse(fs.readFileSync(file, 'utf8'))
    const now = options.now == null ? Date.now() : options.now
    const ttlMs = options.ttlMs == null ? DEFAULT_TTL_MS : options.ttlMs
    if (!data || data.version !== VERSION) return null
    if (data.puuid !== options.puuid || data.serverId !== options.serverId || data.count !== options.count) return null
    if (!Array.isArray(data.games)) return null
    if (now - Number(data.fetchedAt || 0) >= ttlMs) return null
    return data
  } catch {
    return null
  }
}

function playerKeyFor({ puuid }) {
  return crypto.createHash('sha256').update(`player|${puuid}`).digest('hex').slice(0, 20)
}

function playerFileFor(options) {
  return path.join(options.cacheDir || cacheDir, `player-archive-${playerKeyFor(options)}.json`)
}

function readPlayerCache(options) {
  try {
    const file = playerFileFor(options)
    const data = JSON.parse(fs.readFileSync(file, 'utf8'))
    const now = options.now == null ? Date.now() : options.now
    const ttlMs = options.ttlMs == null ? DEFAULT_TTL_MS : options.ttlMs
    if (!data || data.version !== VERSION) return null
    if (data.puuid !== options.puuid) return null
    if (options.serverId && data.serverId && data.serverId !== options.serverId) return null
    if (!Array.isArray(data.games)) return null
    if (now - Number(data.fetchedAt || 0) >= ttlMs) return null
    return data
  } catch {
    return null
  }
}

function writePlayerCache({ games, fetchedAt, serverId, exhausted, ...options }) {
  try {
    const file = playerFileFor(options)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const data = sanitize({
      version: VERSION,
      puuid: options.puuid,
      serverId: serverId || null,
      count: Array.isArray(games) ? games.length : 0,
      exhausted: exhausted !== false,
      fetchedAt: fetchedAt == null ? Date.now() : fetchedAt,
      games,
    })
    fs.writeFileSync(file, JSON.stringify(data), 'utf8')
  } catch {
    // 玩家公开战绩缓存：写失败不影响本次返回。
  }
}

function writeCache({ games, fetchedAt, ...options }) {
  try {
    const file = fileFor(options)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const data = sanitize({
      version: VERSION,
      puuid: options.puuid,
      serverId: options.serverId,
      count: options.count,
      fetchedAt: fetchedAt == null ? Date.now() : fetchedAt,
      games
    })
    fs.writeFileSync(file, JSON.stringify(data), 'utf8')
  } catch {
    // 缓存是可选优化；写失败不应阻断战绩统计。
  }
}

function teammateStoreFileFor(options) {
  return path.join(options.cacheDir || cacheDir, `teammate-store-${playerKeyFor(options)}.json`)
}

function readTeammateStoreCache(options = {}) {
  try {
    const file = teammateStoreFileFor(options)
    const data = JSON.parse(fs.readFileSync(file, 'utf8'))
    const now = options.now == null ? Date.now() : options.now
    const ttlMs = options.ttlMs == null ? DEFAULT_TTL_MS : options.ttlMs
    if (!data || data.version !== VERSION || data.puuid !== options.puuid || !data.store) return null
    if (now - Number(data.fetchedAt || 0) >= ttlMs) return null
    return data
  } catch {
    return null
  }
}

function writeTeammateStoreCache({ puuid, store, count, exhausted, fetchedAt, ...options } = {}) {
  try {
    const file = teammateStoreFileFor({ ...options, puuid })
    const text = JSON.stringify({
      version: VERSION,
      puuid,
      fetchedAt: fetchedAt == null ? Date.now() : fetchedAt,
      count: Number(count) || Object.keys((store && store.games) || {}).length,
      exhausted: exhausted !== false,
      store,
    })
    const dir = path.dirname(file)
    fs.promises.mkdir(dir, { recursive: true })
      .then(() => fs.promises.writeFile(file, text, 'utf8'))
      .catch(() => {})
  } catch {
    // 队友面板缓存：写失败不影响本次返回。
  }
}

module.exports = {
  VERSION,
  DEFAULT_TTL_MS,
  configure,
  keyFor,
  readCache,
  writeCache,
  readPlayerCache,
  writePlayerCache,
  readTeammateStoreCache,
  writeTeammateStoreCache,
}
