'use strict'

// 按模式窗口读取与统计：战绩页所有模块的数据入口。
// 旧全局 store 只负责 Elo 实验室兼容；报告/导出使用四模式并集的完整本地库。

const fs = require('node:fs')
const legacyStore = require('./store')
const modeStore = require('./mode-store')
const { computeStatsFromStore, listGamesFromStore, gameDetailFromStore, recentGamesFromStore } = require('./analysis')
const { primaryModeOf, PRIMARY_MODES } = require('./duo')
const { buildOverviewFromStore } = require('./overview')

const MODE_LABELS = { all: '全部', solo: '单排/双排', flex: '灵活组排', normal: '匹配', aram: '大乱斗' }

function isPrimaryMode(mode) {
  return PRIMARY_MODES.includes(String(mode || '').toLowerCase())
}

function resolveSelfPuuid({ puuid, dataDir } = {}) {
  if (puuid) return puuid
  const { store } = legacyStore.loadLatestStore({ dataDir })
  return store && store.puuid ? store.puuid : null
}

function migrateLegacyForPuuid({ puuid, dataDir, serverId } = {}) {
  if (!puuid) return
  const legacy = legacyStore.loadStore({ puuid, serverId, dataDir })
  if (!legacy.existed) return
  for (const mode of PRIMARY_MODES) {
    const file = modeStore.fileFor({ puuid, mode, dataDir })
    if (fs.existsSync(file)) continue
    const store = modeStore.createEmptyModeStore({ puuid, serverId: legacy.store.serverId || serverId, mode })
    const items = []
    for (const game of Object.values(legacy.store.games || {})) {
      if (game.kind !== 'matched') continue
      if (primaryModeOf(game) !== mode) continue
      const participants = legacy.store.participants[String(game.gameId)]
      if (!participants) continue
      items.push({ game, participants })
    }
    if (!items.length) continue
    modeStore.upsertModeGames(store, items)
    modeStore.updateModeMeta(store, {
      source: 'legacy-migration',
      capped: false,
      exhausted: false,
      partial: true,
      tagSupported: null,
      syncedAt: Number(legacy.store.updatedAt) || 0
    })
    store.syncedAt = Number(legacy.store.updatedAt) || 0
    store.serverId = legacy.store.serverId || serverId || null
    modeStore.saveModeStore(store, { file })
  }
}

function loadModeStoreReady({ mode, dataDir, puuid, serverId } = {}) {
  const selfPuuid = resolveSelfPuuid({ puuid, dataDir })
  if (!selfPuuid) {
    return {
      store: modeStore.createEmptyModeStore({ puuid: null, serverId, mode }),
      file: null,
      existed: false,
      puuid: null
    }
  }
  migrateLegacyForPuuid({ puuid: selfPuuid, dataDir, serverId })
  const loaded = modeStore.loadModeStore({ puuid: selfPuuid, serverId, mode, dataDir })
  return { ...loaded, puuid: selfPuuid }
}

function getModeWindow(store, { count = store.limit || modeStore.MODE_LIMIT } = {}) {
  const games = modeStore.listModeGames(store)
  const oldest = games.length ? games[games.length - 1].creation : null
  const latest = games.length ? games[0].creation : null
  const limit = store.limit || modeStore.MODE_LIMIT
  const meta = store.meta || {}
  return {
    mode: store.mode,
    count: games.length,
    limit,
    requested: count,
    start: oldest,
    end: latest,
    syncedAt: store.syncedAt || 0,
    source: meta.source || null,
    capped: meta.capped === true || games.length >= limit,
    exhausted: meta.exhausted === true,
    partial: meta.partial === true,
    tagSupported: meta.tagSupported == null ? null : meta.tagSupported === true
  }
}

// 四模式并集：用于“全部”模式视图与跨模式聚合。只读取四个主模式库，已存在旧全局库时先迁移。
function loadUnionModeStore({ dataDir, puuid, serverId } = {}) {
  const selfPuuid = resolveSelfPuuid({ puuid, dataDir })
  if (selfPuuid) migrateLegacyForPuuid({ puuid: selfPuuid, serverId, dataDir })
  const unionLimit = modeStore.MODE_LIMIT * PRIMARY_MODES.length
  const store = modeStore.createEmptyModeStore({
    puuid: selfPuuid,
    serverId: serverId || null,
    mode: 'all',
    limit: unionLimit
  })
  if (!selfPuuid) return { store, file: null, existed: false, puuid: null }
  let existed = false
  let syncedAt = 0
  for (const mode of PRIMARY_MODES) {
    const loaded = modeStore.loadModeStore({ puuid: selfPuuid, serverId, mode, dataDir })
    if (!loaded.existed) continue
    existed = true
    syncedAt = Math.max(syncedAt, Number(loaded.store.syncedAt) || 0)
    for (const [id, game] of Object.entries(loaded.store.games || {})) {
      if (store.games[id]) continue
      const participants = loaded.store.participants && loaded.store.participants[id]
      if (!participants) continue
      store.games[id] = game
      store.participants[id] = participants
    }
  }
  store.syncedAt = syncedAt
  return { store, file: null, existed, puuid: selfPuuid }
}

function getAllModeWindow(store, { count } = {}) {
  const requested = Number.isInteger(count) && count > 0 ? count : modeStore.MODE_LIMIT
  const all = modeStore.listModeGames(store, { limit: store.limit || modeStore.MODE_LIMIT * PRIMARY_MODES.length })
  const windowGames = all.slice(0, requested)
  const modes = {}
  for (const mode of PRIMARY_MODES) modes[mode] = 0
  for (const game of all) {
    const key = primaryModeOf(game)
    if (key) modes[key] = (modes[key] || 0) + 1
  }
  return {
    mode: 'all',
    count: windowGames.length,
    totalStored: all.length,
    limit: requested,
    requested,
    start: windowGames.length ? windowGames[windowGames.length - 1].creation : null,
    end: windowGames.length ? windowGames[0].creation : null,
    syncedAt: store.syncedAt || 0,
    source: 'mode-store-union',
    capped: windowGames.length >= requested,
    exhausted: true,
    partial: false,
    tagSupported: true,
    modes
  }
}

function summarizeModeStore(store) {
  const games = Object.values((store && store.games) || {})
  let wins = 0
  for (const game of games) {
    const self = ((store.participants || {})[String(game.gameId)] || []).find((p) => p.puuid === store.puuid)
    if (self && self.win === true) wins += 1
  }
  const count = games.length
  return {
    mode: store.mode,
    label: MODE_LABELS[store.mode] || store.mode,
    games: count,
    wins,
    losses: count - wins,
    winRate: count ? wins / count : 0,
    window: getModeWindow(store)
  }
}

function buildModeOverview({ dataDir, puuid, serverId } = {}) {
  const selfPuuid = resolveSelfPuuid({ puuid, dataDir })
  if (selfPuuid) migrateLegacyForPuuid({ puuid: selfPuuid, dataDir, serverId })
  const overview = {}
  for (const mode of PRIMARY_MODES) {
    const { store } = modeStore.loadModeStore({ puuid: selfPuuid, serverId, mode, dataDir })
    overview[mode] = summarizeModeStore(store)
  }
  return { overview, puuid: selfPuuid }
}

function computeModeOrder({ dataDir, puuid, serverId, now = Date.now() } = {}) {
  const { overview } = buildModeOverview({ dataDir, puuid, serverId })
  const recentCutoff = now - 7 * 24 * 60 * 60 * 1000
  const modeCounts7d = Object.fromEntries(PRIMARY_MODES.map((mode) => [mode, 0]))
  const selfPuuid = puuid || resolveSelfPuuid({ dataDir })
  for (const mode of PRIMARY_MODES) {
    const { store } = modeStore.loadModeStore({ puuid: selfPuuid, dataDir, mode })
    for (const game of Object.values(store.games || {})) {
      if (Number(game.creation) >= recentCutoff) modeCounts7d[mode] += 1
    }
  }
  const modeOrder = [...PRIMARY_MODES].sort(
    (a, b) => (modeCounts7d[b] - modeCounts7d[a]) || (PRIMARY_MODES.indexOf(a) - PRIMARY_MODES.indexOf(b))
  )
  return { modeOrder, modeCounts7d, overview }
}

function computeModeStatsData(options = {}) {
  const mode = String(options.mode || 'normal').toLowerCase()
  const count = Number.isInteger(options.count) && options.count > 0 ? options.count : modeStore.MODE_LIMIT
  const { store, puuid, existed } = loadModeStoreReady({ mode, dataDir: options.dataDir, puuid: options.puuid, serverId: options.serverId })
  const base = computeStatsFromStore(store, {
    selfPuuid: puuid || store.puuid,
    mode: 'all',
    count,
    minimumSample: options.minimumSample,
    now: options.now
  })
  const ordering = computeModeOrder({ dataDir: options.dataDir, puuid: puuid || options.puuid, serverId: options.serverId, now: options.now })
  const overview = buildOverviewFromStore(store, puuid || store.puuid, { mode: 'all', limit: count })
  const selfPuuid = puuid || store.puuid
  const recentGames = recentGamesFromStore(store, { selfPuuid, mode: 'all', count: 50 })
  let recentGamesAll = recentGames
  if (mode !== 'all') {
    try {
      const union = loadUnionModeStore({ dataDir: options.dataDir, puuid: options.puuid, serverId: options.serverId })
      recentGamesAll = recentGamesFromStore(union.store, { selfPuuid: selfPuuid || union.puuid, mode: 'all', count: 50 })
    } catch {
      recentGamesAll = recentGames
    }
  }
  return {
    ...base,
    source: 'mode-store',
    mode,
    modeLabel: MODE_LABELS[mode] || mode,
    existed,
    window: getModeWindow(store, { count }),
    modeOrder: ordering.modeOrder,
    modeCounts7d: ordering.modeCounts7d,
    modeOverview: ordering.overview,
    overview,
    recentGames,
    recentGamesAll,
    minimumSample: base.minimumSample || options.minimumSample || 5
  }
}

function listModeGamesData(options = {}) {
  const mode = String(options.mode || 'normal').toLowerCase()
  const count = Number.isInteger(options.count) && options.count > 0 ? options.count : modeStore.MODE_LIMIT
  const { store, puuid, existed } = loadModeStoreReady({ mode, dataDir: options.dataDir, puuid: options.puuid, serverId: options.serverId })
  const base = listGamesFromStore(store, {
    selfPuuid: puuid || store.puuid,
    mode: 'all',
    count
  })
  return {
    ...base,
    source: 'mode-store',
    mode,
    existed,
    window: getModeWindow(store, { count })
  }
}

function computeAllModeStatsData(options = {}) {
  const count = Number.isInteger(options.count) && options.count > 0 ? options.count : modeStore.MODE_LIMIT
  const { store, puuid, existed } = loadUnionModeStore({
    dataDir: options.dataDir,
    puuid: options.puuid,
    serverId: options.serverId
  })
  const base = computeStatsFromStore(store, {
    selfPuuid: puuid || store.puuid,
    mode: 'all',
    count,
    minimumSample: options.minimumSample,
    now: options.now
  })
  const ordering = computeModeOrder({
    dataDir: options.dataDir,
    puuid: puuid || options.puuid,
    serverId: options.serverId,
    now: options.now
  })
  const overview = buildOverviewFromStore(store, puuid || store.puuid, { mode: 'all', limit: count })
  const recentGames = recentGamesFromStore(store, { selfPuuid: puuid || store.puuid, mode: 'all', count: 50 })
  return {
    ...base,
    source: 'mode-store-all',
    mode: 'all',
    modeLabel: MODE_LABELS.all || '全部',
    existed,
    window: getAllModeWindow(store, { count }),
    modeOrder: ordering.modeOrder,
    modeCounts7d: ordering.modeCounts7d,
    modeOverview: ordering.overview,
    overview,
    recentGames,
    recentGamesAll: recentGames,
    minimumSample: base.minimumSample || options.minimumSample || 5
  }
}

function listAllModeGamesData(options = {}) {
  const count = Number.isInteger(options.count) && options.count > 0 ? options.count : modeStore.MODE_LIMIT
  const { store, puuid, existed } = loadUnionModeStore({
    dataDir: options.dataDir,
    puuid: options.puuid,
    serverId: options.serverId
  })
  const base = listGamesFromStore(store, {
    selfPuuid: puuid || store.puuid,
    mode: 'all',
    count
  })
  return {
    ...base,
    source: 'mode-store-all',
    mode: 'all',
    existed,
    window: getAllModeWindow(store, { count })
  }
}

function findModeGameDetail(options = {}) {
  const selfPuuid = resolveSelfPuuid({ puuid: options.puuid, dataDir: options.dataDir })
  const gameId = Number(options.gameId)
  if (!Number.isFinite(gameId)) throw Object.assign(new Error('缺少 gameId'), { code: 'BAD_GAME_ID' })
  if (!selfPuuid) throw Object.assign(new Error('缺少 selfPuuid'), { code: 'NO_SELF' })
  migrateLegacyForPuuid({ puuid: selfPuuid, dataDir: options.dataDir, serverId: options.serverId })
  for (const mode of PRIMARY_MODES) {
    const { store } = modeStore.loadModeStore({ puuid: selfPuuid, dataDir: options.dataDir, mode })
    if (store.games[String(gameId)]) {
      return { ...gameDetailFromStore(store, { selfPuuid, gameId }), mode }
    }
  }
  const legacy = legacyStore.loadStore({ puuid: selfPuuid, dataDir: options.dataDir })
  return gameDetailFromStore(legacy.store, { selfPuuid, gameId })
}

// 四模式并集的完整本地库（每模式各自最多 1000 场，合计最多 4000 场）：
// 供导出 JSON 与生涯报告使用，避免旧的全局 1000 场视图截断已收录的其他模式对局。
// 保留旧全局库中的 LP 推算字段与 lpSamples；若还没有模式库文件则退回旧全局库。
function loadFullUnionStore({ puuid, dataDir, serverId } = {}) {
  const selfPuuid = resolveSelfPuuid({ puuid, dataDir })
  if (!selfPuuid) {
    const latest = legacyStore.loadLatestStore({ dataDir })
    return { store: latest.store, puuid: latest.store ? latest.store.puuid || null : null, source: 'legacy', file: latest.file }
  }
  migrateLegacyForPuuid({ puuid: selfPuuid, dataDir, serverId })
  const legacy = legacyStore.loadStore({ puuid: selfPuuid, dataDir, serverId })
  const hasModeStores = PRIMARY_MODES.some((mode) => fs.existsSync(modeStore.fileFor({ puuid: selfPuuid, mode, dataDir })))
  if (!hasModeStores) {
    return { store: legacy.store, puuid: selfPuuid, source: 'legacy', file: legacy.file }
  }
  const games = {}
  const participants = {}
  for (const mode of PRIMARY_MODES) {
    const { store } = modeStore.loadModeStore({ puuid: selfPuuid, serverId, mode, dataDir })
    for (const game of Object.values(store.games || {})) {
      const id = String(game.gameId)
      if (games[id] || !store.participants[id]) continue
      const legacyGame = legacy.store.games && legacy.store.games[id]
      games[id] = legacyGame && legacyGame.selfLp && !game.selfLp ? { ...game, selfLp: legacyGame.selfLp } : game
      participants[id] = store.participants[id]
    }
  }
  return {
    store: {
      ...legacy.store,
      puuid: selfPuuid,
      serverId: legacy.store.serverId || serverId || null,
      games,
      participants,
      lpSamples: Array.isArray(legacy.store.lpSamples) ? legacy.store.lpSamples : []
    },
    puuid: selfPuuid,
    source: 'modes-union',
    file: legacy.file
  }
}

module.exports = {
  MODE_LABELS,
  isPrimaryMode,
  resolveSelfPuuid,
  migrateLegacyForPuuid,
  loadModeStoreReady,
  getModeWindow,
  summarizeModeStore,
  buildModeOverview,
  computeModeOrder,
  computeModeStatsData,
  computeAllModeStatsData,
  listAllModeGamesData,
  loadUnionModeStore,
  getAllModeWindow,
  listModeGamesData,
  findModeGameDetail,
  loadFullUnionStore
}
