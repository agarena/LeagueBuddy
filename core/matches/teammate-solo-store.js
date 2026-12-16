'use strict'

// 常驻队友单排样本缓存：每个自己 puuid 一个文件，按模式与队友 puuid 保存紧凑记录。
// 记录只包含判定所需字段，不保存整局玩家数组，避免 1000 场 × 多队友撑爆磁盘。

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const STORE_VERSION = 1
const SOLO_LIMIT = 1000
const SOLO_TTL_MS = 24 * 60 * 60 * 1000
let dataDir = path.join(os.homedir(), '.leaguebuddy')
const memory = new Map()

function configure({ dataDir: dir } = {}) {
  if (dir) {
    dataDir = dir
    memory.clear()
  }
}

function sanitizeName(puuid) {
  return String(puuid || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'unknown'
}

function fileFor({ selfPuuid, dataDir: dir } = {}) {
  return path.join(dir || dataDir, `lol-teammate-solo-${sanitizeName(selfPuuid)}.json`)
}

function createEmptySoloStore({ selfPuuid = null } = {}) {
  return { version: STORE_VERSION, selfPuuid: selfPuuid || null, updatedAt: 0, modes: {} }
}

function readRaw(file) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (!data || data.version !== STORE_VERSION || !data.modes || typeof data.modes !== 'object') return null
  return data
}

function loadSoloStore({ selfPuuid, dataDir: dir } = {}) {
  const file = fileFor({ selfPuuid, dataDir: dir })
  let stat = null
  try {
    stat = fs.statSync(file)
  } catch {
    return { store: createEmptySoloStore({ selfPuuid }), file, existed: false }
  }
  const cached = memory.get(file)
  if (cached && cached.mtimeMs === stat.mtimeMs) return { store: cached.store, file, existed: true }
  let store = null
  try {
    store = readRaw(file)
  } catch {
    store = null
  }
  if (!store) store = createEmptySoloStore({ selfPuuid })
  memory.set(file, { store, mtimeMs: stat.mtimeMs })
  return { store, file, existed: true }
}

function saveSoloStore(store, { file, dataDir: dir, now = Date.now() } = {}) {
  const target = file || fileFor({ selfPuuid: store.selfPuuid, dataDir: dir })
  fs.mkdirSync(path.dirname(target), { recursive: true })
  store.updatedAt = now
  const tmp = `${target}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(store), 'utf8')
  fs.renameSync(tmp, target)
  memory.set(target, { store, mtimeMs: fs.statSync(target).mtimeMs })
  return target
}

function getSoloEntry(store, mode, puuid) {
  const modeBucket = store && store.modes && store.modes[mode]
  return modeBucket && modeBucket.players ? modeBucket.players[puuid] || null : null
}

function setSoloEntry(store, mode, puuid, entry) {
  if (!store.modes[mode]) store.modes[mode] = { players: {} }
  if (!store.modes[mode].players) store.modes[mode].players = {}
  store.modes[mode].players[puuid] = entry
}

function compactRecord(record) {
  return {
    gameId: Number(record.gameId),
    creation: Number(record.creation),
    queueId: Number(record.queueId) || 0,
    gameMode: record.gameMode || null,
    win: record.win === true,
    selfPresent: record.selfPresent === true
  }
}

function mergeSoloRecords(existing, incoming, { limit = SOLO_LIMIT } = {}) {
  const byId = new Map()
  for (const raw of existing || []) {
    const item = compactRecord(raw)
    if (Number.isFinite(item.gameId) && Number.isFinite(item.creation)) byId.set(String(item.gameId), item)
  }
  for (const raw of incoming || []) {
    const item = compactRecord(raw)
    if (Number.isFinite(item.gameId) && Number.isFinite(item.creation)) byId.set(String(item.gameId), item)
  }
  return [...byId.values()]
    .sort((a, b) => b.creation - a.creation || b.gameId - a.gameId)
    .slice(0, limit)
}

function isEntryFresh(entry, now = Date.now(), ttlMs = SOLO_TTL_MS) {
  return !!(entry && entry.status === 'ok' && Number.isFinite(Number(entry.fetchedAt)) && now - Number(entry.fetchedAt) < ttlMs)
}

module.exports = {
  STORE_VERSION,
  SOLO_LIMIT,
  SOLO_TTL_MS,
  configure,
  getDataDir: () => dataDir,
  fileFor,
  createEmptySoloStore,
  loadSoloStore,
  saveSoloStore,
  getSoloEntry,
  setSoloEntry,
  compactRecord,
  mergeSoloRecords,
  isEntryFresh
}
