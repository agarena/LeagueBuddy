'use strict'

// 对局数据同步：拉取 SGP 战绩摘要（含全量玩家数据）→ 归一化 → 本地存储 upsert。
// 增量：已有 gameId 直接覆盖更新（数据可能补全），存储层按主键 upsert。

const connection = require('../lcu/connection')
const { lcuRequest } = require('../lcu/api')
const { fetchMatchSummaries, createMatchContext } = require('./service')
const storeMod = require('./store')
const { normalizeSummary } = require('./normalize')
const { fetchRankedSeeds, applyLpSeeds } = require('./lp')

const ALLOWED_COUNTS = [300, 500, 750, 1000]

function normalizeCount(count) {
  const value = Number(count == null ? 1000 : count)
  if (!ALLOWED_COUNTS.includes(value)) {
    throw Object.assign(new Error(`count 仅支持 ${ALLOWED_COUNTS.join('/')}`), { code: 'BAD_COUNT' })
  }
  return value
}

async function syncMatchStore(options = {}, dependencies = {}) {
  const count = normalizeCount(options.count)
  const now = dependencies.now || Date.now
  const getConnection = dependencies.getConnection || connection.discover
  const diagnose = dependencies.diagnose || connection.diagnose
  const request = dependencies.request || lcuRequest
  const createHttpClient = dependencies.createHttpClient || ((config) => axiosCreate(config))
  const dataDir = options.dataDir || storeDataDir()

  const conn = await getConnection({ force: false })
  if (!conn) {
    const diagnostic = diagnose()
    const error = new Error(diagnostic.reason || '未检测到客户端')
    error.code = diagnostic.needsElevation ? 'NEEDS_ELEVATION' : 'NO_CLIENT'
    error.diagnose = diagnostic
    throw error
  }

  const ctx = await createMatchContext({ conn, serverId: options.serverId, request, createHttpClient })
  const onProgress = typeof dependencies.onProgress === 'function' ? dependencies.onProgress : null
  if (onProgress) onProgress({ stage: 'connect', puuid: ctx.puuid, serverId: ctx.serverId })

  const { store, file } = storeMod.loadStore({ puuid: ctx.puuid, serverId: ctx.serverId, dataDir })
  if (!store.puuid) store.puuid = ctx.puuid
  if (!store.serverId) store.serverId = ctx.serverId

  const summaries = await fetchMatchSummaries({ puuid: ctx.puuid, serverId: ctx.serverId, count, http: ctx.http })
  if (onProgress) onProgress({ stage: 'fetch', fetched: summaries.length })

  const normalized = []
  for (const raw of summaries) {
    const item = normalizeSummary(raw, ctx.puuid)
    if (item) normalized.push(item)
  }
  const upsert = storeMod.upsertGames(store, normalized)

  const seeds = dependencies.fetchRankedSeeds
    ? await dependencies.fetchRankedSeeds(conn, request, { puuid: ctx.puuid, now: now() })
    : await fetchRankedSeeds(conn, request, { puuid: ctx.puuid, now: now() })
  let seedCount = 0
  for (const seed of Object.values(seeds)) {
    if (storeMod.addLpSample(store, seed)) seedCount += 1
  }
  const lpAssigned = applyLpSeeds(store, ctx.puuid)

  storeMod.saveStore(store, { file })

  const result = {
    puuid: ctx.puuid,
    serverId: ctx.serverId,
    file,
    fetched: summaries.length,
    added: upsert.added,
    updated: upsert.updated,
    stored: Object.keys(store.games).length,
    lpSamplesAdded: seedCount,
    lpAssigned,
    syncedAt: new Date(now()).toISOString()
  }
  if (onProgress) onProgress({ stage: 'done', ...result })
  return result
}

let _dataDir = null
function storeDataDir() {
  return _dataDir
}
function configureStore({ dataDir } = {}) {
  if (dataDir) {
    _dataDir = dataDir
    storeMod.configure({ dataDir })
  }
}

function axiosCreate(config) {
  return require('axios').create(config)
}

module.exports = { syncMatchStore, configureStore, normalizeCount, ALLOWED_COUNTS }
