'use strict'

// 公开战绩玩家页：按 puuid 分页拉取 SGP SUMMARY（最多 1000 场），
// 以及同区 LCU 可读的召唤师资料 / 段位 / 英雄点数。
// 拉取与评分口径对齐 LeagueAkari（MIT，见 THIRD_PARTY_NOTICES.md）。

const connection = require('../lcu/connection')
const { lcuRequest } = require('../lcu/api')
const masteryMod = require('../lcu/mastery')
const { getSgpServerId, BUILTIN_SGP_LEAGUE_SERVERS_CONFIG } = require('../vendor/akari/sgp')
const { createMatchContext, fetchMatchSummaryPage } = require('./service')
const { normalizeSummary } = require('./normalize')
const { computeStatsFromStore, listGamesFromStore, gameDetailFromStore, recentGamesFromStore } = require('./analysis')
const {
  collectValidGames,
  buildOverviewFromStore,
  buildModeOverviewFromStore,
  buildWindowFromGames,
  PRIMARY_WINDOW_LIMIT,
} = require('./overview')
const cache = require('./cache')

const PLAYER_COUNT = 1000
const PAGE_SIZE = 200
const MAX_PAGES = 20
const MEMORY_LIMIT = 6
const HISTORY_ROW_LIMIT = 20
const CACHE_TTL_MS = 10 * 60 * 1000

const TIER_LABELS = {
  IRON: '黑铁',
  BRONZE: '青铜',
  SILVER: '白银',
  GOLD: '黄金',
  PLATINUM: '铂金',
  EMERALD: '翡翠',
  DIAMOND: '钻石',
  MASTER: '大师',
  GRANDMASTER: '宗师',
  CHALLENGER: '王者',
}

const memory = new Map()
const summonerMemory = new Map()
const inflight = new Map()

function fail(code, message) {
  throw Object.assign(new Error(message), { code })
}

function normalizePlayerCount(value) {
  const count = Number(value == null ? PLAYER_COUNT : value)
  if (!Number.isFinite(count) || count <= 0) return PLAYER_COUNT
  return Math.min(PLAYER_COUNT, Math.floor(count))
}

function normalizePlayerMode(mode) {
  const value = String(mode || 'all').toLowerCase()
  if (!['all', 'solo', 'flex', 'normal', 'aram'].includes(value)) return 'all'
  return value
}

function rememberArchive(key, archive) {
  memory.delete(key)
  memory.set(key, archive)
  while (memory.size > MEMORY_LIMIT) {
    const oldest = memory.keys().next().value
    memory.delete(oldest)
  }
}

function clearPlayerCaches() {
  memory.clear()
  summonerMemory.clear()
  inflight.clear()
}

function buildStoreFromWrapped(wrapped, puuid) {
  const store = {
    puuid,
    serverId: null,
    mode: 'all',
    limit: PLAYER_COUNT,
    updatedAt: 0,
    syncedAt: 0,
    meta: {},
    games: {},
    participants: {},
  }
  for (const item of wrapped || []) {
    let normalized = null
    try {
      normalized = normalizeSummary(item, puuid)
    } catch {
      normalized = null
    }
    if (!normalized || !normalized.game) continue
    const id = String(normalized.game.gameId)
    if (store.games[id]) continue
    store.games[id] = normalized.game
    store.participants[id] = normalized.participants
  }
  return store
}

async function fetchPlayerSummaries(options = {}) {
  const {
    puuid,
    serverId,
    http,
    startIndex = 0,
    count = PLAYER_COUNT,
    pageSize = PAGE_SIZE,
    maxPages = MAX_PAGES,
    fetchPage = fetchMatchSummaryPage,
  } = options
  if (!puuid) fail('BAD_PUUID', '缺少玩家 puuid')
  const target = normalizePlayerCount(count)
  const size = Math.min(200, Math.max(1, Number(pageSize) || PAGE_SIZE))
  const wrapped = []
  const seen = new Set()
  let nextIndex = Math.max(0, Number(startIndex) || 0)
  let exhausted = false
  let pages = 0
  for (let pageNumber = 0; pageNumber < maxPages && wrapped.length < target; pageNumber += 1) {
    const askCount = Math.min(size, target - wrapped.length)
    const result = await fetchPage({ puuid, serverId, startIndex: nextIndex, count: askCount, http })
    const page = (result && result.page) || []
    const items = (result && result.wrapped) || []
    pages += 1
    if (!page.length) {
      exhausted = true
      break
    }
    for (const item of items) {
      if (!item || !item.gameId || seen.has(item.gameId)) continue
      seen.add(item.gameId)
      wrapped.push(item)
      if (wrapped.length >= target) break
    }
    nextIndex += page.length
    if (page.length < askCount) {
      exhausted = true
      break
    }
  }
  return { wrapped, exhausted, pages, requested: target, nextIndex }
}

function resolveServerId(conn, explicitServerId) {
  const serverId = explicitServerId || conn.sgpServerId || getSgpServerId(conn.region, conn.rsoPlatformId)
  const config = serverId && BUILTIN_SGP_LEAGUE_SERVERS_CONFIG.servers[serverId]
  if (!serverId || !config || !config.matchHistory) {
    fail('SGP_SERVER_UNSUPPORTED', `无法确定受支持的 SGP 服务器${serverId ? `：${serverId}` : ''}`)
  }
  return serverId
}

function mergeGames(base, extra) {
  const seen = new Set()
  const merged = []
  for (const item of [...(base || []), ...(extra || [])]) {
    if (!item || !item.gameId || seen.has(item.gameId)) continue
    seen.add(item.gameId)
    merged.push(item)
  }
  return merged
}

function makeArchive({
  puuid,
  serverId,
  count,
  wrapped,
  fetchedAt,
  cached = false,
  stale = false,
  exhausted = true,
  cacheDir,
  writeCache = false,
  remember = true,
}) {
  const games = Array.isArray(wrapped) ? wrapped : []
  const store = buildStoreFromWrapped(games, puuid)
  store.serverId = serverId || null
  store.syncedAt = fetchedAt || 0
  const archive = {
    puuid,
    serverId: serverId || null,
    count,
    loaded: games.length,
    wrapped: games,
    store,
    fetchedAt: fetchedAt || 0,
    cached,
    stale,
    exhausted,
  }
  if (writeCache && archive.fetchedAt && !stale) {
    cache.writePlayerCache({
      puuid,
      serverId,
      games,
      fetchedAt: archive.fetchedAt,
      exhausted: archive.exhausted,
      cacheDir,
    })
  }
  if (remember) rememberArchive(puuid, archive)
  return archive
}

function archiveFromCacheData(fresh, { count, cached, stale, cacheDir, writeCache = false, nowValue = Date.now(), serverId = null }) {
  return makeArchive({
    puuid: fresh.puuid,
    serverId: serverId || fresh.serverId || null,
    count,
    wrapped: fresh.games,
    fetchedAt: Number(fresh.fetchedAt) || nowValue,
    cached,
    stale,
    exhausted: fresh.exhausted !== false,
    cacheDir,
    writeCache,
  })
}

function loadPlayerArchive(options = {}, dependencies = {}) {
  if (options.force === true) return loadPlayerArchiveInner(options, dependencies)
  const puuid = String(options.puuid || '').trim()
  if (!puuid) return Promise.reject(Object.assign(new Error('缺少玩家 puuid'), { code: 'BAD_PUUID' }))
  const count = normalizePlayerCount(options.count)
  const key = `${puuid}|${count}`
  const pending = inflight.get(key)
  if (pending) return pending
  const task = loadPlayerArchiveInner(options, dependencies)
  inflight.set(key, task)
  task.finally(() => {
    if (inflight.get(key) === task) inflight.delete(key)
  }).catch(() => {})
  return task
}

async function loadPlayerArchiveInner(options = {}, dependencies = {}) {
  const puuid = String(options.puuid || '').trim()
  if (!puuid) fail('BAD_PUUID', '缺少玩家 puuid')
  const count = normalizePlayerCount(options.count)
  const now = dependencies.now || Date.now
  const currentTime = now()
  const ttlMs = options.ttlMs == null ? CACHE_TTL_MS : options.ttlMs
  const force = options.force === true
  const refresh = options.refresh === true && !force
  const persist = options.persist !== false

  // 先找可复用的数据：同进程内存（10 分钟）→ 磁盘缓存（10 分钟）
  let base = null
  if (!force && persist) {
    const mem = memory.get(puuid)
    if (mem && (refresh || currentTime - mem.fetchedAt < ttlMs)) {
      if (mem.wrapped.length >= count || mem.exhausted || refresh) {
        rememberArchive(puuid, mem)
        if (!refresh) return { ...mem, count, cached: true, stale: false, fromMemory: true }
        base = {
          wrapped: mem.wrapped,
          fetchedAt: mem.fetchedAt,
          serverId: mem.serverId || null,
          exhausted: !!mem.exhausted,
          refreshing: true,
        }
      } else {
        base = {
          wrapped: mem.wrapped,
          fetchedAt: mem.fetchedAt,
          serverId: mem.serverId || null,
          exhausted: false,
        }
      }
    } else {
      const fresh = cache.readPlayerCache({ puuid, cacheDir: options.cacheDir, now: currentTime, ttlMs })
      if (fresh) {
        if (fresh.games.length >= count || fresh.exhausted !== false) {
          if (!refresh) {
            return archiveFromCacheData({ ...fresh, puuid }, {
              count,
              cached: true,
              stale: false,
              cacheDir: options.cacheDir,
              nowValue: currentTime,
            })
          }
          base = {
            wrapped: fresh.games,
            fetchedAt: Number(fresh.fetchedAt) || currentTime,
            serverId: fresh.serverId || null,
            exhausted: fresh.exhausted !== false,
            refreshing: true,
          }
        } else {
          base = {
            wrapped: fresh.games,
            fetchedAt: Number(fresh.fetchedAt) || currentTime,
            serverId: fresh.serverId || null,
            exhausted: false,
          }
        }
      }
    }
  }

  const staleCache = force || !persist ? null : cache.readPlayerCache({ puuid, cacheDir: options.cacheDir, now: currentTime, ttlMs: Number.MAX_SAFE_INTEGER })
  const fallback = (serverIdHint) => {
    if (base) {
      return makeArchive({
        puuid,
        serverId: base.serverId || serverIdHint || null,
        count,
        wrapped: base.wrapped,
        fetchedAt: base.fetchedAt,
        cached: true,
        stale: false,
        exhausted: base.exhausted,
        cacheDir: options.cacheDir,
      })
    }
    if (staleCache) {
      return archiveFromCacheData({ ...staleCache, puuid }, {
        count,
        cached: true,
        stale: true,
        cacheDir: options.cacheDir,
        nowValue: currentTime,
        serverId: staleCache.serverId || serverIdHint || null,
      })
    }
    return null
  }

  const getConnection = dependencies.getConnection || connection.discover
  const createContext = dependencies.createMatchContext || createMatchContext
  const request = dependencies.request || lcuRequest
  const createHttpClient = dependencies.createHttpClient

  let conn = null
  try {
    conn = await getConnection({ force: false })
  } catch {
    conn = null
  }

  if (conn) {
    let serverId = null
    try {
      serverId = resolveServerId(conn, options.serverId)
      const ctx = await createContext({ conn, serverId, request, createHttpClient })
      const existing = base ? base.wrapped : []
      const refreshing = !!(base && base.refreshing)
      const fetched = await fetchPlayerSummaries({
        puuid,
        serverId: ctx.serverId || serverId,
        http: ctx.http,
        startIndex: refreshing ? 0 : existing.length,
        count: refreshing ? Math.min(100, count) : Math.max(1, count - existing.length),
        pageSize: refreshing ? Math.min(100, count) : options.pageSize,
        maxPages: refreshing ? 1 : options.maxPages,
        fetchPage: dependencies.fetchPage || fetchMatchSummaryPage,
      })
      const merged = refreshing ? mergeGames(fetched.wrapped, existing).slice(0, count) : mergeGames(existing, fetched.wrapped)
      return makeArchive({
        puuid,
        serverId: ctx.serverId || serverId,
        count,
        wrapped: merged,
        fetchedAt: now(),
        cached: false,
        stale: false,
        exhausted: refreshing ? !!(base && base.exhausted) : fetched.exhausted,
        cacheDir: options.cacheDir,
        writeCache: persist,
        remember: persist,
      })
    } catch (error) {
      const found = fallback(serverId)
      if (found) return found
      throw error
    }
  }

  const found = fallback(null)
  if (found) return found
  fail('NO_CLIENT', '未检测到客户端，无法拉取玩家公开战绩')
}

function statsWindow(archive, puuid, mode, count) {
  const valid = collectValidGames(archive.store, puuid, { mode })
  return buildWindowFromGames(valid, {
    mode,
    count,
    source: 'sgp-player',
    syncedAt: archive.fetchedAt,
    exhausted: archive.exhausted !== false,
    partial: false,
  })
}

async function getPlayerStats(options = {}, dependencies = {}) {
  const puuid = String(options.puuid || '').trim()
  const mode = normalizePlayerMode(options.mode)
  const count = normalizePlayerCount(options.count)
  const minimumSample = Number(options.minimumSample == null ? 5 : options.minimumSample)
  const archive = await loadPlayerArchive({ ...options, count }, dependencies)
  const base = computeStatsFromStore(archive.store, {
    selfPuuid: puuid,
    mode,
    count,
    minimumSample,
    now: dependencies.now ? dependencies.now() : options.now,
  })
  const overview = buildOverviewFromStore(archive.store, puuid, { mode, limit: count })
  const recentGames = recentGamesFromStore(archive.store, { selfPuuid: puuid, mode, count: 50 })
  const recentGamesAll = mode === 'all' ? recentGames : recentGamesFromStore(archive.store, { selfPuuid: puuid, mode: 'all', count: 50 })
  const modeOverview = buildModeOverviewFromStore(archive.store, puuid, {
    count,
    syncedAt: archive.fetchedAt,
    source: 'sgp-player',
  })
  return {
    ...base,
    source: 'sgp-player',
    mode,
    modeLabel: mode === 'all' ? '全部' : mode,
    window: statsWindow(archive, puuid, mode, count),
    overview,
    recentGames,
    recentGamesAll,
    modeOverview,
    isOther: true,
    cached: !!archive.cached,
    stale: !!archive.stale,
    fetchedAt: archive.fetchedAt,
  }
}

async function getPlayerGames(options = {}, dependencies = {}) {
  const puuid = String(options.puuid || '').trim()
  const mode = normalizePlayerMode(options.mode)
  const count = normalizePlayerCount(options.count)
  const archive = await loadPlayerArchive({ ...options, count }, dependencies)
  const base = listGamesFromStore(archive.store, {
    selfPuuid: puuid,
    viewerPuuid: options.viewerPuuid || null,
    mode,
    count,
  })
  return {
    ...base,
    source: 'sgp-player',
    mode,
    modeLabel: mode === 'all' ? '全部' : mode,
    window: statsWindow(archive, puuid, mode, count),
    isOther: true,
    cached: !!archive.cached,
    stale: !!archive.stale,
  }
}

async function getPlayerGameDetail(options = {}, dependencies = {}) {
  const puuid = String(options.puuid || '').trim()
  if (!puuid) fail('BAD_PUUID', '缺少玩家 puuid')
  const count = normalizePlayerCount(options.count)
  const archive = await loadPlayerArchive({ ...options, count }, dependencies)
  const gameId = Number(options.gameId)
  if (!archive.store.games[String(gameId)]) {
    fail('NOT_FOUND', `玩家公开战绩中没有对局 ${options.gameId}`)
  }
  return gameDetailFromStore(archive.store, { selfPuuid: puuid, gameId })
}

// 结算页用：从服务器战绩里找自己最近结束的一局，不限模式（人机、轮换等同样记录在服务器战绩里）。
// 每次都向服务器重新读取（刚打完的对局还没进缓存）；minCreationMs 之前开局的不算，避免把上一局认成这一局。
async function getSelfRecentGame(options = {}, dependencies = {}) {
  const puuid = String(options.puuid || '').trim()
  if (!puuid) fail('BAD_PUUID', '缺少玩家 puuid')
  const count = Math.min(normalizePlayerCount(options.count), 20)
  const minCreationMs = Number.isFinite(Number(options.minCreationMs)) ? Number(options.minCreationMs) : 0
  const archive = await loadPlayerArchive({ ...options, puuid, count, refresh: true }, dependencies)
  // 已经要求重新读取，拿到的仍是缓存：说明这次没连上服务器，退回了之前的数据
  const offline = archive.cached === true
  const games = Object.values(archive.store.games)
    .filter((game) => game && Number.isFinite(Number(game.creation)))
    .sort((a, b) => Number(b.creation) - Number(a.creation))
  const game = games.find((item) => Number(item.creation) >= minCreationMs) || null
  if (!game) {
    return {
      found: false,
      offline,
      latest: games.slice(0, 5).map((item) => ({ gameId: item.gameId, creation: item.creation, queueId: item.queueId, kind: item.kind })),
    }
  }
  const rows = archive.store.participants[String(game.gameId)] || []
  const self = rows.find((p) => p.puuid === puuid) || null
  return {
    found: true,
    offline,
    source: 'sgp-player',
    generatedAt: new Date().toISOString(),
    puuid,
    gameId: game.gameId,
    // 胜负与投降取自自己这一行：对局本身不带这两个字段
    game: { ...game, win: !!(self && self.win), isSurrender: !!(self && self.isSurrender), selfFound: !!self },
    participants: rows,
  }
}

function normalizePlayerRankedEntry(entry) {
  if (!entry) return null
  const tier = String(entry.tier || '').trim().toUpperCase()
  if (!tier || tier === 'NA' || tier === 'NONE' || tier === 'UNRANKED') return null
  const division = entry.division && entry.division !== 'NA' ? String(entry.division).toUpperCase() : ''
  const lp = Number(entry.leaguePoints != null ? entry.leaguePoints : entry.lp) || 0
  const label = `${TIER_LABELS[tier] || tier}${division ? ` ${division}` : ''}`
  const peakTier = String(entry.highestTier || '').trim().toUpperCase()
  const peakDivision = entry.highestDivision && entry.highestDivision !== 'NA' ? String(entry.highestDivision).toUpperCase() : ''
  const peakValid = peakTier && TIER_LABELS[peakTier]
  const peakLabel = peakValid ? `${TIER_LABELS[peakTier]}${peakDivision ? ` ${peakDivision}` : ''}` : label
  return {
    tier,
    division,
    lp,
    label,
    text: `${label} ${lp}`,
    wins: Number(entry.wins) || 0,
    losses: Number(entry.losses) || 0,
    highestTier: peakValid ? peakTier : tier,
    highestDivision: peakValid ? peakDivision : division,
    peakLabel,
  }
}

function normalizePlayerRanked(json) {
  const queueMap = (json && (json.queueMap || json.queues)) || {}
  const queues = Array.isArray(json && json.queues) ? json.queues : []
  const pick = (type, id) => queueMap[type] || queueMap[id] || queues.find((q) => q && q.queueType === type) || null
  return {
    solo: normalizePlayerRankedEntry(pick('RANKED_SOLO_5x5', '420')),
    flex: normalizePlayerRankedEntry(pick('RANKED_FLEX_SR', '440')),
  }
}

function pickPlayerSummoner(json, fallbackPuuid) {
  if (!json || typeof json !== 'object') return null
  const gameName = json.gameName || json.displayName || ''
  const tagLine = json.tagLine || ''
  return {
    puuid: json.puuid || fallbackPuuid || '',
    gameName,
    tagLine,
    level: Number(json.summonerLevel) || null,
    profileIconId: Number(json.profileIconId) || 0,
  }
}

async function requestJson(request, conn, apiPath, options = {}) {
  try {
    const res = await request(conn, apiPath, { timeout: 6000, ...options })
    return res && res.status === 200 ? res.json : null
  } catch {
    return null
  }
}

function parseMasteryEntries(json) {
  const list = Array.isArray(json) ? json : (json && Array.isArray(json.masteries) ? json.masteries : [])
  return list
    .filter((entry) => entry && Number(entry.championId) > 0)
    .map((entry) => ({
      championId: Number(entry.championId),
      level: Number(entry.championLevel) || 0,
      points: Number(entry.championPoints) || 0,
      lastPlayTime: Number(entry.lastPlayTime) || 0,
      highestGrade: entry.highestGrade || '',
      tokens: Number(entry.tokensEarned) || 0,
    }))
    .sort((a, b) => b.points - a.points || a.championId - b.championId)
}

async function loadPlayerMastery(conn, targetPuuid, isSelf, request, limit = 6) {
  if (isSelf) {
    try {
      const data = await masteryMod.getMastery(conn)
      if (data && data.available && Array.isArray(data.entries)) {
        const total = data.entries.reduce((sum, row) => sum + (Number(row.points) || 0), 0)
        return {
          available: true,
          entries: data.entries.slice(0, limit).map((row) => ({ ...row })),
          totalPoints: total,
          score: total,
        }
      }
    } catch {
      /* 回退到 top 接口 */
    }
  }
  const json = await requestJson(
    request,
    conn,
    `/lol-champion-mastery/v1/${encodeURIComponent(targetPuuid)}/champion-mastery/top?count=${limit}`,
    { method: 'POST', body: { skipCache: true }, timeout: 8000 }
  )
  const entries = parseMasteryEntries(json)
  if (!entries.length && !json) {
    return { available: false, entries: [], totalPoints: null, score: null }
  }
  const score = Number(json && json.score)
  const totalPoints = Number.isFinite(score) && score > 0
    ? score
    : entries.reduce((sum, row) => sum + (Number(row.points) || 0), 0)
  return { available: true, entries: entries.slice(0, limit), totalPoints, score: totalPoints }
}

async function getPlayerProfile(options = {}, dependencies = {}) {
  const targetInput = String(options.puuid || '').trim()
  const getConnection = dependencies.getConnection || connection.discover
  const request = dependencies.request || lcuRequest
  const now = dependencies.now || Date.now
  let conn = null
  try {
    conn = await getConnection({ force: false })
  } catch {
    conn = null
  }
  if (!conn) {
    return {
      available: false,
      reason: 'NO_CLIENT',
      isSelf: !targetInput,
      puuid: targetInput || null,
      summoner: null,
      ranked: { solo: null, flex: null },
      mastery: { available: false, entries: [], totalPoints: null, score: null },
      fetchedAt: now(),
    }
  }
  const selfPuuid = (conn.summoner && conn.summoner.puuid) || conn.puuid || null
  const isSelf = !targetInput || (selfPuuid && targetInput === selfPuuid)
  const targetPuuid = isSelf ? selfPuuid : targetInput
  if (!targetPuuid) {
    return {
      available: false,
      reason: 'NO_PUUID',
      isSelf: true,
      puuid: null,
      summoner: null,
      ranked: { solo: null, flex: null },
      mastery: { available: false, entries: [], totalPoints: null, score: null },
      fetchedAt: now(),
    }
  }
  const [summonerJson, rankedJson, mastery] = await Promise.all([
    (async () => {
      const json = await requestJson(request, conn, `/lol-summoner/v2/summoners/puuid/${encodeURIComponent(targetPuuid)}`)
      if (json) return json
      if (isSelf) return requestJson(request, conn, '/lol-summoner/v1/current-summoner')
      return null
    })(),
    (async () => {
      const json = await requestJson(request, conn, `/lol-ranked/v1/ranked-stats/${encodeURIComponent(targetPuuid)}`)
      if (json) return json
      if (isSelf) return requestJson(request, conn, '/lol-ranked/v1/current-ranked-stats')
      return null
    })(),
    loadPlayerMastery(conn, targetPuuid, isSelf, request, 6),
  ])
  return {
    available: true,
    isSelf: !!isSelf,
    puuid: targetPuuid,
    summoner: pickPlayerSummoner(summonerJson, targetPuuid),
    ranked: normalizePlayerRanked(rankedJson),
    mastery,
    fetchedAt: now(),
  }
}

async function getPlayerSummoners(options = {}, dependencies = {}) {
  const puuids = [...new Set((Array.isArray(options.puuids) ? options.puuids : []).map((value) => String(value || '').trim()).filter(Boolean))].slice(0, 30)
  const players = {}
  const now = dependencies.now || Date.now
  const missing = []
  for (const puuid of puuids) {
    const hit = summonerMemory.get(puuid)
    if (hit && now() - hit.at < CACHE_TTL_MS) players[puuid] = hit.value
    else missing.push(puuid)
  }
  if (!missing.length) return { available: true, players }
  const getConnection = dependencies.getConnection || connection.discover
  const request = dependencies.request || lcuRequest
  let conn = null
  try {
    conn = await getConnection({ force: false })
  } catch {
    conn = null
  }
  if (!conn) return { available: false, players }
  for (const puuid of missing) {
    const json = await requestJson(request, conn, `/lol-summoner/v2/summoners/puuid/${encodeURIComponent(puuid)}`, { timeout: 4000 })
    const value = pickPlayerSummoner(json, puuid)
    if (!value) continue
    summonerMemory.set(puuid, { at: now(), value })
    players[puuid] = value
  }
  return { available: true, players }
}

async function getPlayerHistoryWithMe(options = {}) {
  const modeAnalysis = require('./mode-analysis')
  const targetPuuid = String(options.puuid || '').trim()
  const union = modeAnalysis.loadFullUnionStore({ dataDir: options.dataDir, puuid: options.selfPuuid || undefined })
  const store = union.store || { games: {}, participants: {} }
  const selfPuuid = options.selfPuuid || union.puuid || store.puuid || null
  const empty = {
    isSelf: true,
    puuid: targetPuuid || null,
    count: 0,
    sameTeam: { games: 0, wins: 0, losses: 0 },
    versus: { games: 0, wins: 0, losses: 0 },
    games: [],
  }
  if (!targetPuuid || !selfPuuid || targetPuuid === selfPuuid) return empty
  const sameTeam = { games: 0, wins: 0, losses: 0 }
  const versus = { games: 0, wins: 0, losses: 0 }
  const rows = []
  const games = Object.values(store.games || {})
    .filter((game) => game && game.kind === 'matched')
    .sort((a, b) => Number(b.creation) - Number(a.creation) || Number(b.gameId) - Number(a.gameId))
  for (const game of games) {
    const participants = (store.participants || {})[String(game.gameId)] || []
    const me = participants.find((p) => p && p.puuid === selfPuuid)
    const him = participants.find((p) => p && p.puuid === targetPuuid)
    if (!me || !him) continue
    if (me.remake || me.abort) continue
    const teamOf = (player) => (game.isCherrySubteam ? `S${player.playerSubteamId ?? 0}` : `T${player.teamId}`)
    const same = teamOf(me) === teamOf(him)
    const myWin = me.win === true
    const bucket = same ? sameTeam : versus
    bucket.games += 1
    if (myWin) bucket.wins += 1
    else bucket.losses += 1
    if (rows.length < HISTORY_ROW_LIMIT) {
      rows.push({
        gameId: game.gameId,
        creation: game.creation,
        durationSec: game.durationSec,
        queueId: game.queueId,
        gameMode: game.gameMode,
        sameTeam: same,
        myWin,
        myChampionId: me.championId,
        hisChampionId: him.championId,
        hisKills: Number(him.kills) || 0,
        hisDeaths: Number(him.deaths) || 0,
        hisAssists: Number(him.assists) || 0,
        hisWin: him.win === true,
      })
    }
  }
  return {
    isSelf: false,
    puuid: targetPuuid,
    selfPuuid,
    count: sameTeam.games + versus.games,
    total: sameTeam.games + versus.games,
    sameTeam,
    versus,
    games: rows,
  }
}

module.exports = {
  PLAYER_COUNT,
  PAGE_SIZE,
  CACHE_TTL_MS,
  normalizePlayerCount,
  normalizePlayerMode,
  clearPlayerCaches,
  buildStoreFromWrapped,
  fetchPlayerSummaries,
  loadPlayerArchive,
  getPlayerStats,
  getPlayerGames,
  getPlayerGameDetail,
  getSelfRecentGame,
  getPlayerProfile,
  getPlayerSummoners,
  getPlayerHistoryWithMe,
  normalizePlayerRanked,
  normalizePlayerRankedEntry,
  parseMasteryEntries,
}
