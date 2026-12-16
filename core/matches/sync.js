'use strict'

// 对局数据同步：按四个模式分别抓取最近 N 场有效对局写入模式库，再重建旧全局库的最近 1000 场视图，
// 供 Elo / 报告 / 导出继续按原接口读取。旧全局库结构保持不变。

const connection = require('../lcu/connection')
const { lcuRequest } = require('../lcu/api')
const { createMatchContext } = require('./service')
const storeMod = require('./store')
const modeStore = require('./mode-store')
const { syncModeStore } = require('./mode-sync')
const { PRIMARY_MODES } = require('./mode-sync')
const { fetchRankedSeeds, applyLpSeeds } = require('./lp')

const ALLOWED_COUNTS = [300, 500, 750, 1000]
let _syncing = false

function normalizeCount(count) {
  const value = Number(count == null ? 1000 : count)
  if (!ALLOWED_COUNTS.includes(value)) {
    throw Object.assign(new Error(`count 仅支持 ${ALLOWED_COUNTS.join('/')}`), { code: 'BAD_COUNT' })
  }
  return value
}

function buildLegacyFromModes({ puuid, dataDir, serverId } = {}) {
  const all = []
  for (const mode of PRIMARY_MODES) {
    const { store } = modeStore.loadModeStore({ puuid, mode, dataDir })
    for (const game of Object.values(store.games || {})) {
      const participants = store.participants[String(game.gameId)]
      if (!participants) continue
      all.push({ game, participants })
    }
  }
  all.sort((a, b) => b.game.creation - a.game.creation || Number(b.game.gameId) - Number(a.game.gameId))
  const kept = all.slice(0, 1000)
  const games = {}
  const participants = {}
  for (const item of kept) {
    const id = String(item.game.gameId)
    games[id] = item.game
    participants[id] = item.participants
  }
  return { games, participants, puuid, serverId: serverId || null }
}

async function syncMatchStore(options = {}, dependencies = {}) {
  const count = normalizeCount(options.count)
  const now = dependencies.now || Date.now
  const getConnection = dependencies.getConnection || connection.discover
  const diagnose = dependencies.diagnose || connection.diagnose
  const request = dependencies.request || lcuRequest
  const createHttpClient = dependencies.createHttpClient || ((config) => axiosCreate(config))
  const dataDir = options.dataDir || storeDataDir()
  const onProgress = typeof dependencies.onProgress === 'function' ? dependencies.onProgress : null
  const emit = (payload) => {
    if (onProgress) onProgress(payload)
  }

  if (_syncing) {
    throw Object.assign(new Error('对局同步正在进行中，请稍候'), { code: 'SYNC_BUSY' })
  }
  _syncing = true
  try {
    const conn = await getConnection({ force: false })
    if (!conn) {
      const diagnostic = diagnose()
      const error = new Error(diagnostic.reason || '未检测到客户端')
      error.code = diagnostic.needsElevation ? 'NEEDS_ELEVATION' : 'NO_CLIENT'
      error.diagnose = diagnostic
      throw error
    }

    const ctx = await createMatchContext({ conn, serverId: options.serverId, request, createHttpClient })
    emit({ stage: 'connect', puuid: ctx.puuid, serverId: ctx.serverId })

    const { store, file } = storeMod.loadStore({ puuid: ctx.puuid, serverId: ctx.serverId, dataDir })
    if (!store.puuid) store.puuid = ctx.puuid
    if (!store.serverId) store.serverId = ctx.serverId

    const requestedModes = Array.isArray(options.modes) && options.modes.length
      ? options.modes.filter((mode) => PRIMARY_MODES.includes(mode))
      : PRIMARY_MODES

    const perMode = {}
    const errors = []
    const syncMode = dependencies.syncModeStore || syncModeStore
    for (const mode of requestedModes) {
      try {
        perMode[mode] = await syncMode({
          puuid: ctx.puuid,
          serverId: ctx.serverId,
          mode,
          limit: count,
          dataDir,
          http: ctx.http,
          now
        }, {
          fetchPage: dependencies.fetchPage,
          onProgress: (progress) => {
            emit(progress)
            if (progress.stage === 'mode-done') {
              emit({ stage: 'fetch', mode, fetched: progress.fetched, stored: progress.stored, added: progress.added })
            }
          }
        })
      } catch (error) {
        errors.push({ mode, message: (error && error.message) || String(error), code: (error && error.code) || 'SYNC_FAILED' })
        emit({ stage: 'mode-error', mode, error: (error && error.message) || String(error) })
      }
    }

    if (errors.length && errors.length === requestedModes.length) {
      const first = errors[0]
      throw Object.assign(new Error(first.message || '同步失败'), { code: first.code || 'SYNC_FAILED', errors })
    }

    // 重建旧全局库（最近 1000 场有效对局）并保留 LP 种子逻辑
    const legacyView = buildLegacyFromModes({ puuid: ctx.puuid, dataDir, serverId: ctx.serverId })
    store.games = legacyView.games
    store.participants = legacyView.participants
    const seeds = dependencies.fetchRankedSeeds
      ? await dependencies.fetchRankedSeeds(conn, request, { puuid: ctx.puuid, now: now() })
      : await fetchRankedSeeds(conn, request, { puuid: ctx.puuid, now: now() })
    let seedCount = 0
    for (const seed of Object.values(seeds)) {
      if (storeMod.addLpSample(store, seed)) seedCount += 1
    }
    const lpAssigned = applyLpSeeds(store, ctx.puuid)
    storeMod.saveStore(store, { file })

    const modeValues = Object.values(perMode)
    const totalStored = modeValues.reduce((sum, item) => sum + (item.stored || 0), 0)
    const result = {
      puuid: ctx.puuid,
      serverId: ctx.serverId,
      file,
      fetched: modeValues.reduce((sum, item) => sum + (item.fetched || 0), 0),
      added: modeValues.reduce((sum, item) => sum + (item.added || 0), 0),
      updated: modeValues.reduce((sum, item) => sum + (item.updated || 0), 0),
      stored: totalStored,
      legacyStored: Object.keys(store.games).length,
      modes: perMode,
      errors,
      lpSamplesAdded: seedCount,
      lpAssigned,
      syncedAt: new Date(now()).toISOString()
    }
    emit({ stage: 'done', ...result })
    return result
  } finally {
    _syncing = false
  }
}

let _dataDir = null
function storeDataDir() {
  return _dataDir
}
function configureStore({ dataDir } = {}) {
  if (dataDir) {
    _dataDir = dataDir
    storeMod.configure({ dataDir })
    modeStore.configure({ dataDir })
  }
}

function axiosCreate(config) {
  return require('axios').create(config)
}

module.exports = {
  syncMatchStore,
  configureStore,
  normalizeCount,
  ALLOWED_COUNTS,
  buildLegacyFromModes
}
