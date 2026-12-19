'use strict'

// 常驻队友单排数据同步与视图：只抓当前模式同队 ≥5 场的客户端好友，按 TTL 增量刷新，失败逐人记录。

const modeStore = require('./mode-store')
const soloStoreMod = require('./teammate-solo-store')
const friendsMod = require('./friends')
const { loadModeStoreReady, getModeWindow, loadUnionModeStore, getAllModeWindow } = require('./mode-analysis')
const { listQualifiedTeammates, computeTeammateRows, fetchPlayerModeRecords } = require('./teammates')
const { fetchMatchSummaryPage } = require('./service')
const { PRIMARY_MODES } = require('./mode-sync')

function normalizeMode(mode) {
  const value = String(mode || '').toLowerCase()
  if (!PRIMARY_MODES.includes(value) && value !== 'all') throw Object.assign(new Error(`不支持的模式 ${mode}`), { code: 'BAD_MODE' })
  return value
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length)
  let cursor = 0
  async function run() {
    while (cursor < items.length) {
      const index = cursor
      cursor += 1
      results[index] = await worker(items[index], index)
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => run())
  await Promise.all(workers)
  return results
}

function resolveFriendSnapshot(options = {}, selfPuuid = null) {
  if (options.friendSnapshot && options.friendSnapshot.friendPuuids) {
    return {
      puuid: options.friendSnapshot.puuid || null,
      friends: Array.isArray(options.friendSnapshot.friends) ? options.friendSnapshot.friends : [],
      friendPuuids: friendsMod.toFriendPuuids(options.friendSnapshot.friendPuuids),
      fetchedAt: Number(options.friendSnapshot.fetchedAt) || 0,
      source: options.friendSnapshot.source || 'lcu',
      stale: !!options.friendSnapshot.stale
    }
  }
  if (options.friendPuuids) {
    const friends = Array.isArray(options.friends) ? options.friends : []
    return {
      puuid: selfPuuid || null,
      friends,
      friendPuuids: friendsMod.toFriendPuuids(options.friendPuuids || friends),
      fetchedAt: Number(options.friendsFetchedAt) || 0,
      source: options.friendSource || 'lcu',
      stale: options.friendStale === true
    }
  }
  return friendsMod.getFriendSnapshot({ dataDir: options.dataDir, selfPuuid })
}

function teammatesView(options = {}) {
  const mode = normalizeMode(options.mode)
  const loaded = mode === 'all'
    ? loadUnionModeStore({ dataDir: options.dataDir, puuid: options.puuid, serverId: options.serverId })
    : loadModeStoreReady({ mode, dataDir: options.dataDir, puuid: options.puuid, serverId: options.serverId })
  const window = mode === 'all'
    ? getAllModeWindow(loaded.store, { count: modeStore.MODE_LIMIT })
    : getModeWindow(loaded.store)
  const selfPuuid = loaded.puuid
  const snapshot = resolveFriendSnapshot(options, selfPuuid || options.puuid || null)
  const friendMeta = {
    friendsSource: snapshot.source,
    friendsStale: !!snapshot.stale,
    friendsFetchedAt: snapshot.fetchedAt || 0,
    friendsCount: snapshot.friendPuuids.size
  }
  if (!selfPuuid) {
    return {
      mode,
      selfPuuid: null,
      window,
      qualifiedCount: 0,
      excludedCount: 0,
      friendCount: snapshot.friendPuuids.size,
      friendsPlayedCount: 0,
      minDuoGames: 5,
      threshold: 0.01,
      ...friendMeta,
      teammates: []
    }
  }
  const { store: soloStore } = soloStoreMod.loadSoloStore({ selfPuuid, dataDir: options.dataDir })
  const rows = computeTeammateRows(loaded.store, soloStore, {
    selfPuuid,
    mode,
    minDuoGames: options.minDuoGames,
    now: options.now,
    ttlMs: options.ttlMs,
    friendPuuids: snapshot.friendPuuids,
    friends: snapshot.friends
  })
  return {
    ...rows,
    ...friendMeta,
    window
  }
}

async function syncSingleModeTeammates(options = {}, dependencies = {}) {
  const mode = normalizeMode(options.mode)
  const loaded = loadModeStoreReady({ mode, dataDir: options.dataDir, puuid: options.puuid, serverId: options.serverId })
  const selfPuuid = loaded.puuid
  if (!selfPuuid) throw Object.assign(new Error('缺少本地战绩档案'), { code: 'NO_STORE' })
  const { store: modeData } = loaded
  const minDuoGames = options.minDuoGames
  const snapshot = resolveFriendSnapshot(options, selfPuuid)
  const list = listQualifiedTeammates(modeData, {
    selfPuuid,
    mode,
    minDuoGames,
    friendPuuids: snapshot.friendPuuids,
    friends: snapshot.friends
  })
  const soloLoaded = soloStoreMod.loadSoloStore({ selfPuuid, dataDir: options.dataDir })
  const soloStore = soloLoaded.store
  const now = dependencies.now || options.now || Date.now
  const ttlMs = Number.isFinite(options.ttlMs) ? options.ttlMs : soloStoreMod.SOLO_TTL_MS
  const force = options.force === true
  const fetchPage = dependencies.fetchPage || options.fetchPage || fetchMatchSummaryPage
  const onProgress = typeof dependencies.onProgress === 'function' ? dependencies.onProgress : null
  const emit = (payload) => {
    if (onProgress) onProgress(payload)
  }
  const limit = Number.isInteger(options.limit) && options.limit > 0 ? options.limit : soloStoreMod.SOLO_LIMIT
  const pageSize = Number.isInteger(options.pageSize) && options.pageSize > 0 ? options.pageSize : 1000
  const maxPages = Number.isInteger(options.maxPages) && options.maxPages > 0 ? options.maxPages : 60

  const targets = []
  let skipped = 0
  for (const row of list.qualified) {
    const entry = soloStoreMod.getSoloEntry(soloStore, mode, row.puuid)
    if (!force && soloStoreMod.isEntryFresh(entry, now(), ttlMs)) {
      skipped += 1
      continue
    }
    targets.push(row)
  }

  emit({ stage: 'teammates-start', mode, total: targets.length, skipped, qualified: list.qualified.length })
  const startedAt = now()
  const results = await mapLimit(targets, 2, async (row) => {
    emit({ stage: 'teammate-start', mode, puuid: row.puuid, name: row.name })
    const previous = soloStoreMod.getSoloEntry(soloStore, mode, row.puuid)
    const existingRecords = previous && Array.isArray(previous.records) ? previous.records : []
    try {
      const fetched = await fetchPlayerModeRecords({
        puuid: row.puuid,
        selfPuuid,
        mode,
        serverId: options.serverId,
        http: options.http,
        fetchPage,
        existingRecords,
        limit,
        pageSize,
        maxPages
      })
      const fetchedAt = now()
      const soloRecords = fetched.records.filter((record) => record.selfPresent !== true)
      const entry = {
        status: 'ok',
        fetchedAt,
        error: null,
        errorCode: null,
        source: fetched.source,
        tagSupported: fetched.tagSupported,
        capped: fetched.capped,
        exhausted: fetched.exhausted,
        partial: fetched.partial,
        total: fetched.records.length,
        soloGames: soloRecords.length,
        soloWins: soloRecords.filter((record) => record.win === true).length,
        records: fetched.records
      }
      soloStoreMod.setSoloEntry(soloStore, mode, row.puuid, entry)
      emit({
        stage: 'teammate-done',
        mode,
        puuid: row.puuid,
        name: row.name,
        soloGames: entry.soloGames,
        soloWins: entry.soloWins,
        total: entry.total
      })
      return { puuid: row.puuid, status: 'ok', soloGames: entry.soloGames, soloWins: entry.soloWins }
    } catch (error) {
      const message = (error && error.message) || String(error)
      const code = (error && error.code) || 'FETCH_FAILED'
      soloStoreMod.setSoloEntry(soloStore, mode, row.puuid, {
        ...(previous || {}),
        status: 'error',
        error: message,
        errorCode: code,
        lastAttemptAt: now(),
        records: existingRecords
      })
      emit({ stage: 'teammate-error', mode, puuid: row.puuid, name: row.name, error: message, code })
      return { puuid: row.puuid, status: 'error', error: message, code }
    }
  })

  soloStoreMod.saveSoloStore(soloStore, { file: soloLoaded.file, now: now() })
  const summary = {
    mode,
    qualified: list.qualified.length,
    total: targets.length,
    skipped,
    fetched: results.filter((item) => item.status === 'ok').length,
    failed: results.filter((item) => item.status === 'error').length,
    results,
    startedAt,
    finishedAt: now()
  }
  emit({ stage: 'teammates-done', ...summary })
  return summary
}

// “全部”模式按四个主模式依次补齐各自队友单排缓存；单模式失败只记录在结果里，不中断其他模式。
async function syncModeTeammates(options = {}, dependencies = {}) {
  const mode = normalizeMode(options.mode)
  if (mode !== 'all') return syncSingleModeTeammates({ ...options, mode }, dependencies)
  const startedAt = Date.now()
  const modes = []
  for (const key of PRIMARY_MODES) {
    try {
      modes.push(await syncSingleModeTeammates({ ...options, mode: key }, dependencies))
    } catch (error) {
      modes.push({
        mode: key,
        qualified: 0,
        total: 0,
        skipped: 0,
        fetched: 0,
        failed: 1,
        results: [],
        error: (error && error.message) || String(error),
        code: (error && error.code) || 'ERROR'
      })
    }
  }
  const summary = {
    mode: 'all',
    qualified: modes.reduce((sum, item) => sum + (item.qualified || 0), 0),
    total: modes.reduce((sum, item) => sum + (item.total || 0), 0),
    skipped: modes.reduce((sum, item) => sum + (item.skipped || 0), 0),
    fetched: modes.reduce((sum, item) => sum + (item.fetched || 0), 0),
    failed: modes.reduce((sum, item) => sum + (item.failed || 0), 0),
    results: modes.flatMap((item) => (item.results || []).map((row) => ({ ...row, mode: item.mode }))),
    modes,
    startedAt,
    finishedAt: Date.now()
  }
  if (typeof dependencies.onProgress === 'function') dependencies.onProgress({ stage: 'teammates-done', ...summary })
  return summary
}

module.exports = {
  mapLimit,
  teammatesView,
  syncModeTeammates
}
