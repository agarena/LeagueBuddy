'use strict'

// 本地对局存储：单文件关系型 JSON（games / participants / lpSamples）。
// 说明：原计划使用 SQLite；由于项目未引入原生 sqlite 依赖（避免为 Electron ABI
// 增加构建风险），M1 采用同构关系型的 JSON 存储，接口与 SQL 语义对齐
// （按 gameId 主键 upsert、原子写入），后续如需切换 SQLite 可平移本模块。

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const STORE_VERSION = 1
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

function fileFor(puuid) {
  return path.join(dataDir, `lol-matches-${sanitizeName(puuid)}.json`)
}

function createEmptyStore({ puuid, serverId = null } = {}) {
  return {
    version: STORE_VERSION,
    puuid: puuid || null,
    serverId: serverId || null,
    updatedAt: 0,
    games: {},
    participants: {},
    lpSamples: []
  }
}

function readRaw(file) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (!data || data.version !== STORE_VERSION) return null
  if (!data.games || typeof data.games !== 'object') return null
  if (!data.participants || typeof data.participants !== 'object') return null
  if (!Array.isArray(data.lpSamples)) data.lpSamples = []
  return data
}

function loadStore({ puuid, serverId, dataDir: dir } = {}) {
  const targetDir = dir || dataDir
  const file = path.join(targetDir, `lol-matches-${sanitizeName(puuid)}.json`)
  let stat = null
  try {
    stat = fs.statSync(file)
  } catch {
    const fresh = createEmptyStore({ puuid, serverId })
    return { store: fresh, file, existed: false }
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
  if (!store) {
    store = createEmptyStore({ puuid, serverId })
  }
  memory.set(file, { store, mtimeMs: stat.mtimeMs })
  return { store, file, existed: true }
}

// 未显式指定 puuid 时，取数据目录中最近更新的存储文件（本机单用户场景的默认档案）
function loadLatestStore({ dataDir: dir } = {}) {
  const targetDir = dir || dataDir
  let best = null
  try {
    for (const name of fs.readdirSync(targetDir)) {
      if (!/^lol-matches-.*\.json$/.test(name)) continue
      // 模式库与同步扫描游标也用 lol-matches-* 前缀，不能当作旧全局库读取
      if (/^lol-matches-(mode|scan)-/.test(name)) continue
      const file = path.join(targetDir, name)
      try {
        const stat = fs.statSync(file)
        if (!best || stat.mtimeMs > best.mtimeMs) best = { file, mtimeMs: stat.mtimeMs }
      } catch {
        /* 文件可能正被原子写替换，跳过 */
      }
    }
  } catch {
    /* 目录不存在 */
  }
  if (!best) return { store: createEmptyStore({}), file: null, existed: false }
  const cached = memory.get(best.file)
  if (cached && cached.mtimeMs === best.mtimeMs) {
    return { store: cached.store, file: best.file, existed: true }
  }
  let store = null
  try {
    store = readRaw(best.file)
  } catch {
    store = null
  }
  if (!store) store = createEmptyStore({})
  memory.set(best.file, { store, mtimeMs: best.mtimeMs })
  return { store, file: best.file, existed: true }
}

function upsertGames(store, normalizedList) {
  let added = 0
  let updated = 0
  for (const item of normalizedList || []) {
    if (!item || !item.game || !item.game.gameId) continue
    const gameId = String(item.game.gameId)
    const existing = store.games[gameId]
    if (!existing) added += 1
    else updated += 1
    store.games[gameId] = item.game
    store.participants[gameId] = item.participants
  }
  return { added, updated }
}

function addLpSample(store, sample) {
  if (!sample || !Number.isFinite(sample.lp) || !Number.isFinite(sample.t)) return false
  const queueKey = sample.queueKey || 'RANKED_SOLO_5x5'
  store.lpSamples.push({
    t: sample.t,
    queueKey,
    lp: sample.lp,
    tier: sample.tier || null,
    division: sample.division || null
  })
  store.lpSamples.sort((a, b) => a.t - b.t)
  return true
}

function saveStore(store, { file, dataDir: dir } = {}) {
  const target = file || path.join(dir || dataDir, `lol-matches-${sanitizeName(store.puuid)}.json`)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  store.updatedAt = Date.now()
  const tmp = `${target}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(store), 'utf8')
  fs.renameSync(tmp, target)
  memory.set(target, { store, mtimeMs: fs.statSync(target).mtimeMs })
  return target
}

function gamesSortedDesc(store) {
  return Object.values(store.games).sort((a, b) => b.creation - a.creation)
}

function storeStats(store) {
  const games = Object.keys(store.games).length
  let participants = 0
  for (const list of Object.values(store.participants)) participants += Array.isArray(list) ? list.length : 0
  return { games, participants, lpSamples: store.lpSamples.length, updatedAt: store.updatedAt }
}

module.exports = {
  STORE_VERSION,
  configure,
  getDataDir: () => dataDir,
  fileFor,
  createEmptyStore,
  loadStore,
  loadLatestStore,
  upsertGames,
  addLpSample,
  saveStore,
  gamesSortedDesc,
  storeStats
}
