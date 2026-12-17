'use strict'

// 每模式独立对局库：每个 puuid × 模式 一个文件，按 gameId 去重，只保留最近 1000 场有效对局。
// 旧的全局 store 仍由 store.js 维护，供 Elo / 报告 / 导出兼容读取。

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { primaryModeOf } = require('./duo')

const STORE_VERSION = 1
const MODE_LIMIT = 1000
const PRIMARY_MODES = ['solo', 'flex', 'normal', 'aram']
let dataDir = path.join(os.homedir(), '.leaguebuddy')
const memory = new Map() // filePath -> { store, mtimeMs }

function configure({ dataDir: dir } = {}) {
  if (dir) {
    dataDir = dir
    memory.clear()
  }
}

function sanitizeName(puuid) {
  return String(puuid || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'unknown'
}

function fileFor({ puuid, mode, dataDir: dir } = {}) {
  return path.join(dir || dataDir, `lol-matches-mode-${sanitizeName(puuid)}-${String(mode)}.json`)
}

function createEmptyModeStore({ puuid = null, serverId = null, mode = null, limit = MODE_LIMIT } = {}) {
  return {
    version: STORE_VERSION,
    puuid: puuid || null,
    serverId: serverId || null,
    mode: mode || null,
    limit,
    updatedAt: 0,
    syncedAt: 0,
    meta: {
      source: null,
      capped: false,
      exhausted: false,
      tagSupported: null,
      lastFetched: 0,
      lastAdded: 0,
      lastUpdated: 0,
      tagExhausted: false
    },
    games: {},
    participants: {}
  }
}

function readRaw(file) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (!data || data.version !== STORE_VERSION) return null
  if (!data.games || typeof data.games !== 'object') return null
  if (!data.participants || typeof data.participants !== 'object') return null
  if (!data.meta || typeof data.meta !== 'object') data.meta = createEmptyModeStore().meta
  return data
}

function loadModeStore({ puuid, serverId, mode, dataDir: dir, limit = MODE_LIMIT } = {}) {
  const file = fileFor({ puuid, mode, dataDir: dir })
  let stat = null
  try {
    stat = fs.statSync(file)
  } catch {
    return { store: createEmptyModeStore({ puuid, serverId, mode, limit }), file, existed: false }
  }
  const cached = memory.get(file)
  if (cached && cached.mtimeMs === stat.mtimeMs) {
    return { store: cached.store, file, existed: true }
  }
  let store = null
  try {
    store = readRaw(file)
  } catch {
    store = null
  }
  if (!store) store = createEmptyModeStore({ puuid, serverId, mode, limit })
  if (!store.puuid) store.puuid = puuid || null
  if (!store.serverId && serverId) store.serverId = serverId
  if (!store.mode) store.mode = mode || null
  if (!Number.isInteger(store.limit) || store.limit <= 0) store.limit = limit
  memory.set(file, { store, mtimeMs: stat.mtimeMs })
  return { store, file, existed: true }
}

function saveModeStore(store, { file, dataDir: dir, now = Date.now() } = {}) {
  const target = file || fileFor({ puuid: store.puuid, mode: store.mode, dataDir: dir })
  fs.mkdirSync(path.dirname(target), { recursive: true })
  store.updatedAt = now
  const tmp = `${target}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(store), 'utf8')
  fs.renameSync(tmp, target)
  memory.set(target, { store, mtimeMs: fs.statSync(target).mtimeMs })
  return target
}

function isValidOwnItem(item, puuid, mode) {
  if (!item || !item.game || !Array.isArray(item.participants)) return false
  if (item.game.kind !== 'matched') return false
  if (mode && primaryModeOf(item.game) !== mode) return false
  const self = item.participants.find((p) => p.puuid === puuid)
  if (!self || self.remake || self.abort) return false
  return Number.isFinite(Number(item.game.creation))
}

function upsertModeGames(store, normalizedList, { limit = store.limit || MODE_LIMIT } = {}) {
  let added = 0
  let updated = 0
  let rejected = 0
  const puuid = store.puuid
  const mode = PRIMARY_MODES.includes(store.mode) ? store.mode : null
  for (const item of normalizedList || []) {
    if (!isValidOwnItem(item, puuid, mode)) {
      rejected += 1
      continue
    }
    const gameId = String(item.game.gameId)
    if (Object.hasOwn(store.games, gameId)) updated += 1
    else added += 1
    store.games[gameId] = item.game
    store.participants[gameId] = item.participants
  }

  const sorted = Object.values(store.games).sort((a, b) => b.creation - a.creation || Number(b.gameId) - Number(a.gameId))
  let trimmed = 0
  for (let i = Math.max(0, limit); i < sorted.length; i += 1) {
    const id = String(sorted[i].gameId)
    delete store.games[id]
    delete store.participants[id]
    trimmed += 1
  }
  return { added, updated, rejected, trimmed, stored: Object.keys(store.games).length }
}

function updateModeMeta(store, patch = {}) {
  store.meta = { ...createEmptyModeStore().meta, ...(store.meta || {}), ...patch }
  if (patch.syncedAt != null) store.syncedAt = patch.syncedAt
  return store.meta
}

function listModeGames(store, { limit = store.limit || MODE_LIMIT } = {}) {
  return Object.values(store.games || {})
    .sort((a, b) => b.creation - a.creation || Number(b.gameId) - Number(a.gameId))
    .slice(0, limit)
}

function modeStoreStats(store) {
  const games = Object.keys((store && store.games) || {}).length
  return {
    mode: store ? store.mode : null,
    games,
    limit: store ? store.limit || MODE_LIMIT : MODE_LIMIT,
    syncedAt: store ? store.syncedAt || 0 : 0,
    meta: (store && store.meta) || createEmptyModeStore().meta
  }
}

module.exports = {
  STORE_VERSION,
  MODE_LIMIT,
  PRIMARY_MODES,
  configure,
  getDataDir: () => dataDir,
  fileFor,
  createEmptyModeStore,
  loadModeStore,
  saveModeStore,
  upsertModeGames,
  updateModeMeta,
  isValidOwnItem,
  listModeGames,
  modeStoreStats
}
