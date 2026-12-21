'use strict'

const fs = require('node:fs')
const path = require('node:path')
const https = require('node:https')

const DATA_DIR = path.join(__dirname, '..', '..', 'data')
const LIVE_HOST = '127.0.0.1'
const LIVE_PORT = 2999
const LIVE_PATH = '/liveclientdata/allgamedata'
const DEFAULT_SCOPE = {
  mode: 'aram-mayhem',
  label: '海克斯大乱斗',
  queues: [2400, 2410, 2450],
  gameModes: ['KIWI', 'KIWI_JADE'],
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

function norm(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s·•・]/g, '')
}

function chooseItemId(ids) {
  const sorted = [...ids].sort((a, b) => a - b)
  return sorted.find((id) => id < 100000) ?? sorted[0]
}

function buildChampionLookup(doc) {
  const byId = new Map()
  const byName = new Map()
  for (const [idKey, officialName] of Object.entries((doc && doc.names) || {})) {
    const id = Number(idKey)
    if (!Number.isFinite(id)) continue
    const name = String(officialName || '')
    byId.set(id, { id, name })
    const aliases = [name, doc.titles && doc.titles[idKey], doc.aliases && doc.aliases[idKey]]
    for (const value of aliases) {
      const key = norm(value)
      if (key && !byName.has(key)) byName.set(key, { id, name })
    }
  }
  return { byId, byName }
}

function buildItemLookup(doc) {
  const byId = new Map()
  const byName = new Map()
  for (const [idKey, item] of Object.entries((doc && doc.items) || {})) {
    const id = Number(idKey)
    const name = String((item && item.name) || '').trim()
    if (!Number.isFinite(id) || !name) continue
    if (!byName.has(name)) byName.set(name, [])
    byName.get(name).push(id)
  }
  const canonicalName = new Map()
  for (const [name, ids] of byName) {
    const canonical = chooseItemId(ids)
    canonicalName.set(canonical, name)
    for (const id of ids) byId.set(id, { canonicalId: canonical, name })
  }
  return { byId, canonicalName }
}

function buildAugmentLookup(doc) {
  const byId = new Map()
  const byName = new Map()
  for (const [idKey, aug] of Object.entries((doc && doc.augments) || {})) {
    const id = Number(idKey)
    const name = String((aug && aug.name) || '').trim()
    if (!Number.isFinite(id) || !name) continue
    byId.set(id, { id, name })
    const key = norm(name)
    if (key && !byName.has(key)) byName.set(key, { id, name })
  }
  return { byId, byName }
}

let cachedCatalog = null

function loadLiveCatalog(options = {}) {
  if (cachedCatalog && !options.reload) {
    if (options.scope) cachedCatalog.scope = options.scope
    return cachedCatalog
  }
  const champions = buildChampionLookup(readJson(path.join(DATA_DIR, 'champion-names.json')))
  const items = buildItemLookup(readJson(path.join(DATA_DIR, 'item-stats.json')))
  const augments = buildAugmentLookup(readJson(path.join(DATA_DIR, 'augments.json')))
  cachedCatalog = {
    champions,
    items,
    augments,
    scope: options.scope || DEFAULT_SCOPE,
  }
  return cachedCatalog
}

function resolveChampion(catalog, names) {
  const champLookup = (catalog && catalog.champions) || { byName: new Map() }
  for (const rawName of names) {
    if (!rawName) continue
    const candidates = [rawName]
    const text = String(rawName)
    if (text.includes('_')) candidates.push(text.slice(text.lastIndexOf('_') + 1))
    for (const candidate of candidates) {
      const hit = champLookup.byName.get(norm(candidate))
      if (hit) return hit
    }
  }
  return null
}

function resolveAugment(catalog, value) {
  const augLookup = (catalog && catalog.augments) || { byId: new Map(), byName: new Map() }
  if (typeof value === 'number' || /^\d+$/.test(String(value))) {
    const id = Number(value)
    if (augLookup.byId.has(id)) return augLookup.byId.get(id)
  }
  return augLookup.byName.get(norm(value)) || null
}

function resolveItem(catalog, raw) {
  const itemLookup = (catalog && catalog.items) || { byId: new Map() }
  const rawId = Number(raw && (raw.itemID ?? raw.itemId ?? raw.id))
  const item = itemLookup.byId.get(rawId) || null
  const canonicalId = item ? item.canonicalId : null
  const name = item ? item.name : String((raw && (raw.displayName || raw.name)) || '')
  return {
    itemId: Number.isFinite(rawId) && rawId > 0 ? rawId : null,
    canonical_item_id: canonicalId,
    name,
    count: Number(raw && raw.count) || 1,
    slot: raw && raw.slot != null ? Number(raw.slot) : null,
    id_key: canonicalId ? `item:${canonicalId}` : null,
  }
}

function findSelfPlayer(activePlayer, allPlayers) {
  const players = Array.isArray(allPlayers) ? allPlayers : []
  const active = activePlayer || {}
  const names = [active.summonerName, active.riotId, active.riotIdGameName].filter(Boolean).map(norm)
  if (names.length) {
    const hit = players.find((p) => p && (
      names.includes(norm(p.summonerName)) ||
      names.includes(norm(p.riotId)) ||
      names.includes(norm(p.riotIdGameName))
    ))
    if (hit) return hit
  }
  return players.length === 1 ? players[0] : null
}

function normalizeLiveGameData(raw, catalog, options = {}) {
  const data = raw && typeof raw === 'object' ? raw : {}
  const cat = catalog || loadLiveCatalog()
  const scope = options.scope || cat.scope || DEFAULT_SCOPE
  const gameData = data.gameData || {}
  const activePlayer = data.activePlayer || {}
  const selfPlayer = findSelfPlayer(activePlayer, data.allPlayers)
  const rawChampionName = (selfPlayer && selfPlayer.championName) || activePlayer.championName || ''
  const rawChampionKey = (selfPlayer && selfPlayer.rawChampionName) || activePlayer.rawChampionName || ''
  let champion = resolveChampion(cat, [rawChampionKey, rawChampionName])
  if (!champion && options.fallbackChampionId) {
    const fallback = Number(options.fallbackChampionId)
    if (Number.isFinite(fallback) && fallback > 0) {
      champion = cat.champions.byId.get(fallback) || { id: fallback, name: '' }
    }
  }
  const rawItems = Array.isArray(selfPlayer && selfPlayer.items)
    ? selfPlayer.items
    : Array.isArray(activePlayer.items)
      ? activePlayer.items
      : []
  const items = rawItems.map((item) => resolveItem(cat, item))
  const gameMode = String(gameData.gameMode || '')
  const allowedModes = (scope.gameModes || DEFAULT_SCOPE.gameModes).map((m) => String(m).toUpperCase())
  const inScope = allowedModes.includes(gameMode.toUpperCase())

  return {
    connected: true,
    inScope,
    game: {
      mode: gameMode,
      time: Number(gameData.gameTime) || 0,
      mapName: gameData.mapName || '',
      mapNumber: Number(gameData.mapNumber) || 0,
    },
    self: {
      summonerName: activePlayer.summonerName || (selfPlayer && selfPlayer.summonerName) || '',
      championId: champion ? champion.id : null,
      championName: champion && champion.name ? champion.name : rawChampionName,
      championNameRaw: rawChampionName,
      rawChampionKey,
      level: Number((selfPlayer && selfPlayer.level) ?? activePlayer.level) || 0,
      currentGold: Number(activePlayer.currentGold) || 0,
      items,
      augmentIds: [],
    },
  }
}

function defaultRequestJson(url, timeout = 2000) {
  // Riot 官方文档要求对本地游戏客户端自签 HTTPS 忽略校验证书；这里额外锁死只允许 loopback，避免误用普通远程地址。
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    return Promise.resolve(null)
  }
  if (parsed.protocol !== 'https:' || !['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname)) {
    return Promise.resolve(null)
  }
  return new Promise((resolve) => {
    let settled = false
    const finish = (value) => {
      if (settled) return
      settled = true
      resolve(value)
    }
    let req
    try {
      req = https.get(url, { rejectUnauthorized: false, timeout }, (res) => {
        if (res.statusCode !== 200) {
          res.resume()
          finish(null)
          return
        }
        const chunks = []
        res.on('data', (chunk) => chunks.push(chunk))
        res.on('end', () => {
          try {
            finish(JSON.parse(Buffer.concat(chunks).toString('utf8')))
          } catch {
            finish(null)
          }
        })
        res.on('error', () => finish(null))
      })
    } catch {
      finish(null)
      return
    }
    req.on('timeout', () => {
      try { req.destroy(new Error('timeout')) } catch { /* ignore */ }
      finish(null)
    })
    req.on('error', () => finish(null))
  })
}

async function fetchLiveGameData(options = {}) {
  const host = options.host || LIVE_HOST
  const port = Number(options.port) || LIVE_PORT
  const pathname = options.path || LIVE_PATH
  const timeout = Number(options.timeout) || 2000
  const requester = typeof options.requestJson === 'function' ? options.requestJson : defaultRequestJson
  try {
    const raw = await requester(`https://${host}:${port}${pathname}`, timeout)
    return raw && typeof raw === 'object' ? raw : null
  } catch {
    return null
  }
}

module.exports = {
  DATA_DIR,
  LIVE_HOST,
  LIVE_PORT,
  LIVE_PATH,
  DEFAULT_SCOPE,
  loadLiveCatalog,
  normalizeLiveGameData,
  fetchLiveGameData,
  resolveAugment,
  resolveChampion,
  resolveItem,
  findSelfPlayer,
}
