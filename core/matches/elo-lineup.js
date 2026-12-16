'use strict'

// 双方近期战绩（实验性）：为指定对局的 10 名玩家整理「该局开始前」的近期胜负/表现。
// 本人用本地库；其余 9 人先读缓存（24h TTL），缺失时通过注入的 fetchPlayerMatches 按 puuid 拉取 SGP 摘要。
// 客户端不可用或无缓存时降级展示：缺数据的玩家按 50% 中性处理并标注不可用原因。

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { sigmoid, logit, mean, clamp } = require('./elo-model')

const CACHE_VERSION = 1
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000
const RECENT_LIMIT = 20
const MIN_FAMILY_SAMPLE = 5
const LAMBDA = 1.0 // 启发式：双方近期胜率 logit 差的权重（仅作实验性参考）
let dataDir = path.join(os.homedir(), '.leaguebuddy')

function configure({ dataDir: dir } = {}) {
  if (dir) dataDir = dir
}

function getDataDir() {
  return dataDir
}

function sanitizeName(puuid) {
  return String(puuid || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'unknown'
}

function cacheFileFor(puuid, dir) {
  return path.join(dir || dataDir, `elo-player-form-${sanitizeName(puuid)}.json`)
}

function createEmptyCache({ puuid = null } = {}) {
  return { version: CACHE_VERSION, puuid: puuid || null, updatedAt: 0, players: {} }
}

function loadFormCache(puuid, dir) {
  const file = cacheFileFor(puuid, dir)
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (!data || data.version !== CACHE_VERSION || !data.players || typeof data.players !== 'object') {
      return createEmptyCache({ puuid })
    }
    return data
  } catch {
    return createEmptyCache({ puuid })
  }
}

function saveFormCache(cache, { puuid, dataDir: dir } = {}) {
  const target = cacheFileFor(cache.puuid || puuid, dir)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  cache.updatedAt = Date.now()
  const tmp = `${target}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(cache), 'utf8')
  fs.renameSync(tmp, target)
  return target
}

// 队列家族：与战绩/内鬼口径一致（单排 420 / 灵活 440 / 匹配 430,480 / 大乱斗家族）
function familyOf(game) {
  if (!game) return null
  const queueId = Number(game.queueId)
  const mode = game.gameMode
  if (queueId === 420) return 'solo'
  if (queueId === 440) return 'flex'
  if (queueId === 430 || queueId === 480) return 'normal'
  if (queueId === 450 || queueId === 2400 || queueId === 2410 || queueId === 2450 || mode === 'ARAM' || mode === 'KIWI' || mode === 'KIWI_JADE') return 'aram'
  return null
}

function sanitizeMatch(match) {
  if (!match || !Number.isFinite(Number(match.creation))) return null
  return {
    gameId: Number.isFinite(Number(match.gameId)) ? Number(match.gameId) : null,
    creation: Number(match.creation),
    queueId: Number(match.queueId) || 0,
    gameMode: match.gameMode || null,
    win: match.win === true,
    kills: Number(match.kills) || 0,
    deaths: Number(match.deaths) || 0,
    assists: Number(match.assists) || 0,
    championId: Number(match.championId) || 0
  }
}

// 从 SGP 摘要列表（fetchMatchSummaries 的返回）提取指定玩家的最小对局记录
function normalizeFetchedMatches(summaries, puuid, normalizeSummary) {
  const out = []
  for (const raw of summaries || []) {
    const item = normalizeSummary(raw, puuid)
    if (!item) continue
    if (item.game.kind !== 'matched') continue
    const self = item.participants.find((p) => p.puuid === puuid)
    if (!self || self.remake || self.abort) continue
    out.push({
      gameId: item.game.gameId,
      creation: item.game.creation,
      queueId: item.game.queueId,
      gameMode: item.game.gameMode,
      win: self.win === true,
      kills: self.kills,
      deaths: self.deaths,
      assists: self.assists,
      championId: self.championId
    })
  }
  return out.sort((a, b) => b.creation - a.creation)
}

function summarizePlayerForm(matches, targetGame) {
  const all = Array.isArray(matches) ? matches.map(sanitizeMatch).filter(Boolean) : []
  const before = all.filter((m) => m.creation < targetGame.creation)
  const family = familyOf(targetGame)
  let pool = before
  if (family) {
    const same = before.filter((m) => familyOf(m) === family)
    if (same.length >= MIN_FAMILY_SAMPLE) pool = same
  }
  const recent = [...pool].sort((a, b) => b.creation - a.creation).slice(0, RECENT_LIMIT)
  const n = recent.length
  const wins = recent.filter((m) => m.win).length
  const losses = n - wins
  const shrunkWinRate = (wins + 2.5) / (n + 5)
  let avgKda = null
  if (n) {
    avgKda = mean(recent.map((m) => (m.kills + m.assists) / Math.max(1, m.deaths)))
  }
  let streak = 0
  if (n) {
    const firstWin = recent[0].win
    for (const m of recent) {
      if (m.win !== firstWin) break
      streak += 1
    }
    if (!firstWin) streak = -streak
  }
  let topChampion = null
  if (n) {
    const counts = new Map()
    for (const m of recent) {
      if (!m.championId) continue
      counts.set(m.championId, (counts.get(m.championId) || 0) + 1)
    }
    let best = null
    for (const [championId, count] of counts.entries()) {
      if (!best || count > best.count) best = { championId, count }
    }
    topChampion = best
  }
  return {
    n,
    wins,
    losses,
    winRate: n ? wins / n : null,
    shrunkWinRate: Math.round(shrunkWinRate * 10000) / 10000,
    avgKda: avgKda == null ? null : Math.round(avgKda * 100) / 100,
    streak,
    topChampion,
    lastCreation: n ? recent[0].creation : null
  }
}

function pickTargetGame(store, gameId, selfPuuid) {
  const candidates = []
  for (const game of Object.values((store && store.games) || {})) {
    if (game.kind !== 'matched') continue
    const participants = (store.participants && store.participants[String(game.gameId)]) || []
    const self = participants.find((p) => p.puuid === selfPuuid)
    if (!self || self.remake || self.abort) continue
    if (gameId != null && String(game.gameId) !== String(gameId)) continue
    if (!Number.isFinite(Number(game.creation)) || participants.length < 2) continue
    candidates.push({ game, self, participants })
  }
  if (!candidates.length) return null
  candidates.sort((a, b) => a.game.creation - b.game.creation || a.game.gameId - b.game.gameId)
  return candidates[candidates.length - 1]
}

function selfLocalMatches(store, selfPuuid, targetCreation) {
  const out = []
  for (const game of Object.values(store.games || {})) {
    if (game.kind !== 'matched') continue
    if (!(Number(game.creation) < targetCreation)) continue
    const participants = (store.participants && store.participants[String(game.gameId)]) || []
    const self = participants.find((p) => p.puuid === selfPuuid)
    if (!self || self.remake || self.abort) continue
    out.push({
      gameId: game.gameId,
      creation: Number(game.creation),
      queueId: game.queueId,
      gameMode: game.gameMode,
      win: self.win === true,
      kills: self.kills,
      deaths: self.deaths,
      assists: self.assists,
      championId: self.championId
    })
  }
  return out.sort((a, b) => b.creation - a.creation)
}

function displayName(p, selfPuuid) {
  if (p.gameName) return `${p.gameName}${p.tagLine ? `#${p.tagLine}` : ''}`
  return p.puuid === selfPuuid ? '我' : String(p.puuid || '').slice(0, 8)
}

async function getLineupForm(store, options = {}, deps = {}) {
  if (!store || !store.puuid) return { available: false, reason: 'NO_STORE' }
  const selfPuuid = options.selfPuuid || store.puuid
  const now = Number.isFinite(options.now) ? options.now : Date.now()
  const ttlMs = Number.isFinite(options.ttlMs) ? options.ttlMs : DEFAULT_TTL_MS
  const target = pickTargetGame(store, options.gameId, selfPuuid)
  if (!target) return { available: false, reason: 'NO_GAME' }
  const { game, self, participants } = target
  if (participants.length < 2) return { available: false, reason: 'NO_PARTICIPANTS' }

  const cache = loadFormCache(selfPuuid, options.dataDir)
  let dirty = false
  let fetched = 0
  let cached = 0
  let failed = 0
  let stale = 0
  let localSelf = 0
  const fetchFn = typeof deps.fetchPlayerMatches === 'function' ? deps.fetchPlayerMatches : null
  const fetchUnavailable = fetchFn ? null : options.fetchUnavailableReason || 'NO_CLIENT'

  const players = []
  for (const p of participants) {
    const isSelf = p.puuid === selfPuuid
    let matches = []
    let source = 'none'
    let fetchedAt = null
    let error = null
    if (isSelf) {
      matches = selfLocalMatches(store, selfPuuid, game.creation)
      source = 'local'
      localSelf = matches.length
    } else {
      const cachedEntry = cache.players[p.puuid]
      const cachedMatches = cachedEntry && Array.isArray(cachedEntry.matches) ? cachedEntry.matches : []
      const fresh = cachedEntry && cachedMatches.length && Number.isFinite(cachedEntry.fetchedAt) && now - cachedEntry.fetchedAt < ttlMs && !options.force
      if (fresh) {
        matches = cachedMatches
        source = 'cache'
        fetchedAt = cachedEntry.fetchedAt
        cached += 1
      } else if (fetchFn) {
        try {
          const result = await fetchFn(p.puuid, { count: RECENT_LIMIT, targetGame: game, now })
          if (!Array.isArray(result)) throw Object.assign(new Error('近期战绩数据格式无效'), { code: 'BAD_FORM_DATA' })
          matches = result.map(sanitizeMatch).filter(Boolean)
          cache.players[p.puuid] = { fetchedAt: now, matches }
          dirty = true
          source = 'fetched'
          fetchedAt = now
          fetched += 1
        } catch (err) {
          error = (err && err.code) || 'FETCH_FAILED'
          failed += 1
          matches = cachedMatches
          source = matches.length ? 'stale' : 'none'
          fetchedAt = cachedEntry ? cachedEntry.fetchedAt || null : null
          if (matches.length) stale += 1
        }
      } else {
        matches = cachedMatches
        source = matches.length ? 'cache' : 'none'
        fetchedAt = cachedEntry ? cachedEntry.fetchedAt || null : null
        error = fetchUnavailable
        if (!matches.length) failed += 1
      }
    }
    const form = summarizePlayerForm(matches, game)
    const team = p.teamId === self.teamId ? 'ally' : 'enemy'
    players.push({
      puuid: p.puuid,
      name: displayName(p, selfPuuid),
      gameName: p.gameName || '',
      tagLine: p.tagLine || '',
      isSelf,
      team,
      teamId: p.teamId,
      side: p.side || (p.teamId === 100 ? 'blue' : p.teamId === 200 ? 'red' : null),
      position: p.position || null,
      championId: Number(p.championId) || 0,
      source,
      fetchedAt,
      error,
      form
    })
  }
  if (dirty) saveFormCache(cache, { puuid: selfPuuid, dataDir: options.dataDir })

  const teams = { ally: players.filter((p) => p.team === 'ally'), enemy: players.filter((p) => p.team === 'enemy') }
  const summarizeTeam = (list) => {
    const withData = list.filter((p) => p.form.n > 0)
    const kdas = withData.map((p) => p.form.avgKda).filter((v) => v != null)
    return {
      players: list.length,
      withData: withData.length,
      avgWinRate: list.length ? Math.round(mean(list.map((p) => p.form.shrunkWinRate)) * 10000) / 10000 : null,
      avgKda: kdas.length ? Math.round(mean(kdas) * 100) / 100 : null
    }
  }
  const allySummary = summarizeTeam(teams.ally)
  const enemySummary = summarizeTeam(teams.enemy)
  const allyLogit = teams.ally.length ? mean(teams.ally.map((p) => logit(p.form.shrunkWinRate))) : 0
  const enemyLogit = teams.enemy.length ? mean(teams.enemy.map((p) => logit(p.form.shrunkWinRate))) : 0
  const deltaLogit = allyLogit - enemyLogit
  const referenceProbability = clamp(sigmoid(LAMBDA * deltaLogit), 0.05, 0.95)
  const unavailableCount = players.filter((p) => !p.isSelf && p.form.n === 0).length
  return {
    available: true,
    gameId: game.gameId,
    gameCreation: game.creation,
    queueId: game.queueId,
    gameMode: game.gameMode,
    durationSec: game.durationSec,
    actualWin: self.win === true,
    selfTeam: 'ally',
    teams,
    summary: {
      ally: allySummary,
      enemy: enemySummary,
      deltaLogit: Math.round(deltaLogit * 10000) / 10000,
      lambda: LAMBDA,
      referenceProbability: Math.round(referenceProbability * 10000) / 10000,
      experimental: true
    },
    fetch: {
      fetched,
      cached,
      failed,
      stale,
      selfLocal: localSelf,
      unavailable: unavailableCount,
      degraded: unavailableCount > 0,
      reason: unavailableCount > 0 ? fetchUnavailable || (failed ? 'FETCH_FAILED' : 'PARTIAL_DATA') : null
    },
    generatedAt: new Date(now).toISOString()
  }
}

// 默认 SGP 拉取器：按任意 puuid 取最近 count 场摘要并归一化为最小记录。
// 调用方负责传入已建立的 LCU/SGP 上下文；连接失败时在 core 层降级。
async function createSgpPlayerFetcher(deps = {}) {
  const connection = deps.connection || require('../lcu/connection')
  const { createMatchContext, fetchMatchSummaries } = require('./service')
  const { normalizeSummary } = require('./normalize')
  const conn = await (deps.getConnection || connection.discover)({ force: false })
  if (!conn) throw Object.assign(new Error('未检测到客户端'), { code: (connection.diagnose && connection.diagnose().needsElevation) ? 'NEEDS_ELEVATION' : 'NO_CLIENT' })
  const ctx = await createMatchContext({ conn, serverId: deps.serverId, request: deps.request, createHttpClient: deps.createHttpClient })
  return async function fetchPlayerMatches(puuid, options = {}) {
    const count = Number.isInteger(options.count) ? options.count : RECENT_LIMIT
    const summaries = await fetchMatchSummaries({ puuid: String(puuid), serverId: ctx.serverId, count, http: ctx.http })
    return normalizeFetchedMatches(summaries, String(puuid), normalizeSummary)
  }
}

module.exports = {
  CACHE_VERSION,
  DEFAULT_TTL_MS,
  LAMBDA,
  configure,
  getDataDir,
  cacheFileFor,
  createEmptyCache,
  loadFormCache,
  saveFormCache,
  familyOf,
  normalizeFetchedMatches,
  summarizePlayerForm,
  getLineupForm,
  createSgpPlayerFetcher
}
