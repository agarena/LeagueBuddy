'use strict'

const { collectValidGames, gameContribution, computeAkariScore } = require('../matches/overview')
const { computeBuildTendency } = require('./build-tendency')

const POSITION_LABELS = {
  TOP: '上路',
  JUNGLE: '打野',
  MIDDLE: '中路',
  BOTTOM: '下路',
  UTILITY: '辅助',
}

const POSITION_ALIASES = {
  TOP: 'TOP',
  JUNGLE: 'JUNGLE',
  MIDDLE: 'MIDDLE',
  MID: 'MIDDLE',
  BOTTOM: 'BOTTOM',
  BOT: 'BOTTOM',
  ADC: 'BOTTOM',
  UTILITY: 'UTILITY',
  SUPPORT: 'UTILITY',
  SUP: 'UTILITY',
}

const OVERLAY_MODES = {
  420: 'solo',
  440: 'flex',
  430: 'normal',
  480: 'normal',
  450: 'aram',
  2400: 'aram',
  2410: 'aram',
  2450: 'aram',
}

function modeForQueue(queueId) {
  return OVERLAY_MODES[Number(queueId)] || 'all'
}

function canonicalPosition(value) {
  const raw = String(value || '').trim().toUpperCase()
  return POSITION_ALIASES[raw] || ''
}

function positionLabel(position) {
  return POSITION_LABELS[canonicalPosition(position)] || ''
}

function averageKdaOf(rows) {
  const kills = rows.reduce((sum, row) => sum + row.kills, 0)
  const deaths = rows.reduce((sum, row) => sum + row.deaths, 0)
  const assists = rows.reduce((sum, row) => sum + row.assists, 0)
  return (kills + assists) / Math.max(1, deaths)
}

function summarizeRows(rows) {
  const games = rows.length
  const wins = rows.filter((row) => row.win).length
  return {
    games,
    wins,
    losses: games - wins,
    winRate: games ? wins / games : 0,
    avgKda: averageKdaOf(rows),
    akariScore: games ? computeAkariScore(rows, { avgKda: averageKdaOf(rows), winRate: games ? wins / games : 0 }) : 0,
  }
}

function summarizeTeammateSample({
  store,
  puuid,
  mode = 'all',
  limit = 50,
  currentChampionId = 0,
  buildOptions = {},
} = {}) {
  const sampleLimit = Math.max(1, Number(limit) || 50)
  const valid = collectValidGames(store, puuid, { mode })
  const slice = valid.slice(0, sampleLimit)
  const rows = slice.map(({ game, self, participants }) => gameContribution(game, self, participants))
  const overall = summarizeRows(rows)

  const positionCounts = new Map()
  for (const row of rows) {
    const pos = canonicalPosition(row.position)
    if (!pos) continue
    positionCounts.set(pos, (positionCounts.get(pos) || 0) + 1)
  }
  const positions = [...positionCounts.entries()]
    .map(([position, games]) => ({
      position,
      label: POSITION_LABELS[position],
      games,
      share: overall.games ? games / overall.games : 0,
    }))
    .sort((a, b) => b.games - a.games || a.position.localeCompare(b.position))
    .slice(0, 2)

  const championRows = []
  const commonMap = new Map()
  for (let i = 0; i < slice.length; i += 1) {
    const self = slice[i].self
    const championId = Number(self.championId) || 0
    if (championId <= 0) continue
    const entry = commonMap.get(championId) || { championId, games: 0, wins: 0 }
    entry.games += 1
    if (rows[i] && rows[i].win) entry.wins += 1
    commonMap.set(championId, entry)
    if (Number(currentChampionId) > 0 && championId === Number(currentChampionId)) championRows.push(rows[i])
  }
  const targetChampionId = Number(currentChampionId) || 0
  let currentChampion = null
  if (targetChampionId > 0) {
    const stats = summarizeRows(championRows)
    currentChampion = { championId: targetChampionId, ...stats }
  }
  const commonChampions = [...commonMap.values()]
    .map((row) => ({ ...row, winRate: row.games ? row.wins / row.games : 0 }))
    .sort((a, b) => b.games - a.games || b.winRate - a.winRate || a.championId - b.championId)
    .slice(0, 3)

  // 出装倾向只看当前英雄近 N 场的出装；没玩过这个英雄就不统计，不回退到全部英雄
  const hasChampionGames = targetChampionId > 0 && championRows.length > 0
  const championItems = hasChampionGames
    ? slice.filter(({ self }) => Number(self.championId) === targetChampionId).map(({ self }) => self.items || [])
    : []
  const tendency = computeBuildTendency(championItems, buildOptions)

  return {
    puuid,
    mode,
    limit: sampleLimit,
    ...overall,
    positions,
    currentChampion,
    buildTendency: { ...tendency, basis: tendency.empty ? 'none' : 'champion' },
    commonChampions,
    available: true,
  }
}

function emptySample({ puuid, mode, limit, error = null } = {}) {
  return {
    puuid,
    mode,
    limit: Number(limit) || 50,
    games: 0,
    wins: 0,
    losses: 0,
    winRate: 0,
    avgKda: 0,
    akariScore: 0,
    positions: [],
    currentChampion: null,
    buildTendency: { ad: 0, ap: 0, tank: 0, samples: 0, empty: true, basis: 'none' },
    commonChampions: [],
    available: false,
    error,
  }
}

async function loadTeammateStore(options = {}, dependencies = {}) {
  const puuid = String(options.puuid || '').trim()
  const mode = options.mode || 'all'
  const limit = Math.max(1, Number(options.limit) || 50)
  if (!puuid) throw Object.assign(new Error('缺少玩家标识'), { code: 'BAD_PUUID' })
  const loadArchive = dependencies.loadArchive || require('../matches/player').loadPlayerArchive
  const cacheMod = dependencies.cache || require('../matches/cache')
  const now = dependencies.now || Date.now
  const ttlMs = options.ttlMs != null ? Number(options.ttlMs) : cacheMod.DEFAULT_TTL_MS

  if (!options.force) {
    const cached = cacheMod.readTeammateStoreCache({ puuid, cacheDir: options.cacheDir, now: now(), ttlMs })
    if (cached && cached.store) {
      const valid = collectValidGames(cached.store, puuid, { mode })
      if (valid.length >= limit || cached.exhausted) {
        return { store: cached.store, count: cached.count || Object.keys(cached.store.games || {}).length, mode, limit, cached: true }
      }
    }
  }

  // 队友面板只保留归一化后的紧凑 store；直接一次拉够（默认 200 场），避免分阶段多跑一轮网络与重复写大缓存
  const targetCount = Math.max(limit, Math.min(400, Number(options.maxFetch) || 200))
  let lastError = null
  try {
    const archive = await loadArchive({ ...options, puuid, count: targetCount, mode: 'all', persist: false })
    const store = archive && archive.store
    cacheMod.writeTeammateStoreCache({
      puuid,
      store,
      count: targetCount,
      exhausted: archive.exhausted,
      cacheDir: options.cacheDir,
      fetchedAt: now(),
    })
    return { store, count: targetCount, mode, limit }
  } catch (error) {
    lastError = error
  }
  const stale = !options.force
    ? cacheMod.readTeammateStoreCache({ puuid, cacheDir: options.cacheDir, now: now(), ttlMs: Number.MAX_SAFE_INTEGER })
    : null
  if (stale && stale.store) {
    return { store: stale.store, count: stale.count || Object.keys(stale.store.games || {}).length, mode, limit, cached: true, stale: true }
  }
  throw lastError || Error('公开战绩读取失败')
}

async function loadTeammateSample(options = {}, dependencies = {}) {
  const puuid = String(options.puuid || '').trim()
  const mode = options.mode || 'all'
  const limit = Math.max(1, Number(options.limit) || 50)
  if (!puuid) return emptySample({ puuid, mode, limit, error: '缺少玩家标识' })
  try {
    const loaded = await loadTeammateStore({ ...options, puuid, mode, limit }, dependencies)
    return summarizeTeammateSample({
      store: loaded.store,
      puuid,
      mode,
      limit,
      currentChampionId: options.currentChampionId,
      buildOptions: options.buildOptions,
    })
  } catch (error) {
    return emptySample({ puuid, mode, limit, error: (error && error.message) || '公开战绩读取失败' })
  }
}

module.exports = {
  POSITION_LABELS,
  modeForQueue,
  canonicalPosition,
  positionLabel,
  summarizeRows,
  summarizeTeammateSample,
  emptySample,
  loadTeammateStore,
  loadTeammateSample,
}
