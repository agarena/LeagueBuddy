'use strict'

// 投降投票手动记录：按本局标识保存「同意人数 + 每人历史投降率与标记结果」到本机 userData。

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const STORE_VERSION = 1
const STORE_FILE = 'surrender-votes.json'
let dataDir = path.join(os.homedir(), '.leaguebuddy')

function configure(options = {}) {
  if (options.dataDir) dataDir = options.dataDir
}

function storeFile() {
  return path.join(dataDir, STORE_FILE)
}

function createEmptyStore() {
  return { version: STORE_VERSION, records: {} }
}

function loadStore() {
  try {
    const raw = JSON.parse(fs.readFileSync(storeFile(), 'utf8'))
    return {
      version: STORE_VERSION,
      records: raw && raw.records && typeof raw.records === 'object' ? raw.records : {},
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
}

function normalizeKey(key) {
  return String(key == null ? '' : key).trim().slice(0, 80)
}

function normalizeRecord(key, input) {
  const src = input && typeof input === 'object' ? input : {}
  const players = Array.isArray(src.players)
    ? src.players.slice(0, 10).map((p) => ({
        puuid: String((p && p.puuid) || ''),
        name: String((p && p.name) || ''),
        championId: Number(p && p.championId) || 0,
        rate: p && p.rate != null && Number.isFinite(Number(p.rate)) ? Number(p.rate) : null,
        games: Number(p && p.games) || 0,
        surrenders: Number(p && p.surrenders) || 0,
        marked: p && p.marked === 'agree' ? 'agree' : (p && p.marked === 'not_surrender' ? 'not_surrender' : ''),
      }))
    : []
  return {
    key: normalizeKey(key),
    agreedCount: Math.max(0, Math.min(5, Math.round(Number(src.agreedCount) || 0))),
    source: src.source === 'auto' ? 'auto' : 'manual',
    players,
    savedAt: Number(src.savedAt) || Date.now(),
  }
}

function getRecord(key) {
  const normalized = normalizeKey(key)
  if (!normalized) return null
  const store = loadStore()
  return store.records[normalized] || null
}

function saveRecord(key, record) {
  const normalized = normalizeKey(key)
  if (!normalized) throw Object.assign(new Error('缺少本局标识'), { code: 'BAD_KEY' })
  const next = normalizeRecord(normalized, { ...(record || {}), savedAt: (record && record.savedAt) || Date.now() })
  const store = loadStore()
  store.records[normalized] = next
  saveStore(store)
  return next
}

module.exports = {
  STORE_FILE,
  configure,
  getRecord,
  saveRecord,
}
