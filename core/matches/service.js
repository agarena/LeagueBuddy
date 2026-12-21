'use strict'

const axios = require('axios')
const connection = require('../lcu/connection')
const { lcuRequest } = require('../lcu/api')
const {
  MatchHistoryQueryHttpApi,
  BUILTIN_SGP_LEAGUE_SERVERS_CONFIG,
  getSgpServerId
} = require('../vendor/akari/sgp')
const {
  analyzeGames,
  toBasicInfo,
  toParticipants,
  toTeams,
  isAbort,
  isMatchedGame,
  isPveGame,
  isQueue,
  isRemake,
  isWin
} = require('../vendor/akari/analysis')
const cache = require('./cache')
const { buildTeammateStats } = require('./relationship')
const { aggregateTimeGrid, recommendTimeSlot } = require('./time-buckets')

const ALLOWED_COUNTS = [300, 500, 750, 1000]
const MODE_LABELS = {
  all: '全部',
  classic: '经典',
  ranked: '排位',
  normal: '匹配',
  aram: '大乱斗',
  cherry: '斗魂竞技场',
  urf: '无限火力',
  oneforall: '克隆',
  ultbook: '终极魔典'
}
const RANKED_QUEUES = new Set([420, 440])

function fail(code, message) {
  throw Object.assign(new Error(message), { code })
}

function normalizeMode(mode) {
  const value = String(mode || 'all').toLowerCase()
  const normalized = value === 'arena' ? 'cherry' : value
  if (!Object.hasOwn(MODE_LABELS, normalized)) fail('BAD_MODE', `不支持的模式 ${mode}`)
  return normalized
}

function normalizeOptions(options = {}) {
  const count = Number(options.count == null ? 300 : options.count)
  if (!ALLOWED_COUNTS.includes(count)) {
    fail('BAD_COUNT', `count 仅支持 ${ALLOWED_COUNTS.join('/')}`)
  }
  const mode = normalizeMode(options.mode)
  const queue = options.queue == null || options.queue === '' ? null : Number(options.queue)
  if (queue != null && (!Number.isInteger(queue) || queue < 0)) {
    fail('BAD_QUEUE', 'queue 必须是非负整数')
  }
  const minimumSample = Number(options.minimumSample == null ? 5 : options.minimumSample)
  if (!Number.isInteger(minimumSample) || minimumSample < 1) {
    fail('BAD_MINIMUM_SAMPLE', 'minimumSample 必须是正整数')
  }
  return {
    mode,
    count,
    queue,
    minimumSample,
    force: !!options.force,
    cacheDir: options.cacheDir,
    ttlMs: options.ttlMs,
    serverId: options.serverId ? String(options.serverId).toUpperCase() : null
  }
}

function toWrappedGame(raw) {
  const json = raw && raw.json
  const gameId = Number(json && json.gameId)
  if (!json || !Number.isFinite(gameId)) return null
  return { gameId, source: 'sgp', data: raw }
}

function makeScope(summary) {
  const basicInfo = toBasicInfo(summary)
  const participants = toParticipants(summary, basicInfo)
  const teams = toTeams(summary, basicInfo, participants)
  return { summary, basicInfo, participants, teams }
}

function modeMatches(mode, scope) {
  if (mode === 'all') return true
  if (mode === 'classic') return scope.basicInfo.gameMode === 'CLASSIC'
  if (mode === 'ranked') {
    return scope.basicInfo.gameMode === 'CLASSIC' && RANKED_QUEUES.has(scope.basicInfo.queueId)
  }
  if (mode === 'normal') return scope.basicInfo.gameMode === 'CLASSIC' && scope.basicInfo.queueId === 430
  const gameModes = {
    aram: 'ARAM',
    cherry: 'CHERRY',
    urf: 'URF',
    oneforall: 'ONEFORALL',
    ultbook: 'ULTBOOK'
  }
  return scope.basicInfo.gameMode === gameModes[mode]
}

function filterGames(rawGames, { mode = 'all', queue = null, puuid } = {}) {
  const normalizedMode = normalizeMode(mode)
  const excluded = { pve: 0, nonMatched: 0, remake: 0, abort: 0, missingSelf: 0, queue: 0, mode: 0 }
  const games = []
  for (const raw of rawGames || []) {
    const summary = toWrappedGame(raw)
    if (!summary) {
      excluded.missingSelf += 1
      continue
    }
    let scope
    try {
      scope = makeScope(summary)
    } catch {
      excluded.missingSelf += 1
      continue
    }
    const self = scope.participants.find((participant) => participant.puuid === puuid)
    if (!self) {
      excluded.missingSelf += 1
      continue
    }
    if (isPveGame()(scope)) {
      excluded.pve += 1
      continue
    }
    if (!isMatchedGame()(scope)) {
      excluded.nonMatched += 1
      continue
    }
    if (isRemake()({ participant: self })) {
      excluded.remake += 1
      continue
    }
    if (isAbort()({ participant: self })) {
      excluded.abort += 1
      continue
    }
    if (queue != null && !isQueue(queue)(scope)) {
      excluded.queue += 1
      continue
    }
    if (!modeMatches(normalizedMode, scope)) {
      excluded.mode += 1
      continue
    }
    games.push(summary)
  }
  return { games, excluded }
}

function summarizeGames(games, puuid) {
  const analysis = analyzeGames(
    games.map((summary) => ({ gameId: summary.gameId, summary })),
    puuid
  )
  if (!analysis) return { games: 0, wins: 0, losses: 0, winRate: 0 }
  const { count, wins, losses, winRate } = analysis.winLoss.all
  return { games: count, wins, losses, winRate }
}

function buildModeBreakdown(games, puuid) {
  const byMode = new Map()
  for (const summary of games) {
    const scope = makeScope(summary)
    const self = scope.participants.find((participant) => participant.puuid === puuid)
    if (!self) continue
    const mode = scope.basicInfo.gameMode
    const row = byMode.get(mode) || { mode, label: MODE_LABELS[mode.toLowerCase()] || mode, games: 0, wins: 0, losses: 0, winRate: 0 }
    row.games += 1
    if (isWin()({ participant: self })) row.wins += 1
    else row.losses += 1
    row.winRate = row.wins / row.games
    byMode.set(mode, row)
  }
  return [...byMode.values()].sort((a, b) => b.games - a.games || a.mode.localeCompare(b.mode))
}

function buildTimeRecords(games, puuid) {
  return games.map((summary) => {
    const scope = makeScope(summary)
    const self = scope.participants.find((participant) => participant.puuid === puuid)
    return { gameCreation: scope.basicInfo.gameCreation, win: isWin()({ participant: self }) }
  })
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const RETRYABLE_SUMMARY_STATUS = new Set([408, 425, 429, 500, 502, 503, 504])
const RETRYABLE_SUMMARY_CODES = new Set([
  'ECONNABORTED',
  'ECONNRESET',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ETIMEDOUT',
  'ERR_NETWORK',
  'ERR_BAD_RESPONSE',
  'SGP_BAD_RESPONSE'
])

function isRetryableSummaryError(error) {
  if (!error) return false
  const status = Number(error.status || (error.response && error.response.status))
  if (RETRYABLE_SUMMARY_STATUS.has(status)) return true
  if (error.code && RETRYABLE_SUMMARY_CODES.has(String(error.code))) return true
  // 网络层错误（无响应）通常是瞬时失败
  if (error.isAxiosError && !error.response && error.code !== 'ERR_CANCELED') return true
  return false
}

// 同一进程内所有 SGP SUMMARY 请求共用一个并发闸门：最多 5 个同时进行，
// 相邻请求的启动时间保持最小间隔；既能让选人 5 名队友并发出结果，又避免瞬时突发被 503 限流。
const SUMMARY_MAX_CONCURRENT = 5
let summarySlots = SUMMARY_MAX_CONCURRENT
const summarySlotWaiters = []
function acquireSummarySlot() {
  if (summarySlots > 0) {
    summarySlots -= 1
    return Promise.resolve()
  }
  return new Promise((resolve) => summarySlotWaiters.push(resolve))
}
function releaseSummarySlot() {
  const next = summarySlotWaiters.shift()
  if (next) next()
  else summarySlots += 1
}
let summaryLastStartedAt = 0
async function scheduleSummaryCall(task, minIntervalMs = 50) {
  await acquireSummarySlot()
  try {
    if (minIntervalMs > 0) {
      const nowMs = Date.now()
      const wait = minIntervalMs - (nowMs - summaryLastStartedAt)
      summaryLastStartedAt = Math.max(nowMs, summaryLastStartedAt + minIntervalMs)
      if (wait > 0) await sleep(wait)
    } else {
      summaryLastStartedAt = Date.now()
    }
    return await task()
  } finally {
    releaseSummarySlot()
  }
}

async function fetchMatchSummaryPage(params, retryOptions = {}) {
  const { puuid, serverId, startIndex = 0, count = 100, tag = null, tagsQueryType = null, http } = params || {}
  const opts = { ...((params && params.__retryOptions) || {}), ...(retryOptions || {}) }
  const maxRetries = Number.isInteger(opts.maxRetries) && opts.maxRetries >= 0 ? opts.maxRetries : 3
  const baseDelayMs = Number.isFinite(opts.baseDelayMs) ? opts.baseDelayMs : 400
  const maxDelayMs = Number.isFinite(opts.maxDelayMs) ? opts.maxDelayMs : 3000
  const minIntervalMs = Number.isFinite(opts.minIntervalMs) ? opts.minIntervalMs : 50
  const api = new MatchHistoryQueryHttpApi(http)
  const options = { startIndex, count, __sgpServerId: serverId }
  if (tag) {
    options.tag = tag
    if (tagsQueryType) options.tagsQueryType = tagsQueryType
  }
  const doFetch = async () => {
    const response = await api.getMatchHistorySummaryByPlayerPuuid(puuid, options)
    const page = response && response.data && Array.isArray(response.data.games) ? response.data.games : null
    if (!page) fail('SGP_BAD_RESPONSE', 'SGP SUMMARY 响应缺少 games 数组')
    return { page, wrapped: page.map(toWrappedGame).filter(Boolean), rawCount: page.length }
  }
  let lastError = null
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      return await scheduleSummaryCall(doFetch, minIntervalMs)
    } catch (error) {
      lastError = error
      if (attempt >= maxRetries || !isRetryableSummaryError(error)) throw error
      const retryAfterHeader = error && error.response && error.response.headers
        ? Number(error.response.headers['retry-after'])
        : NaN
      const delay = Number.isFinite(retryAfterHeader) && retryAfterHeader > 0
        ? Math.min(maxDelayMs * 2, retryAfterHeader * 1000)
        : Math.min(maxDelayMs, baseDelayMs * (2 ** attempt)) + Math.floor(Math.random() * 120)
      await sleep(delay)
    }
  }
  throw lastError
}

async function fetchMatchSummaries({ puuid, serverId, count, http, tag = null, tagsQueryType = null, maxPages = 20 }) {
  const games = []
  const seen = new Set()
  let startIndex = 0
  for (let pageNumber = 0; pageNumber < maxPages && games.length < count; pageNumber += 1) {
    const { page, wrapped } = await fetchMatchSummaryPage({ puuid, serverId, startIndex, count, tag, tagsQueryType, http })
    if (!page.length) break
    for (const summary of wrapped) {
      if (seen.has(summary.gameId)) continue
      seen.add(summary.gameId)
      games.push(summary)
      if (games.length >= count) break
    }
    startIndex += page.length
  }
  return games
}

function resolveServer(conn, explicitServerId) {
  const serverId = explicitServerId || conn.sgpServerId || getSgpServerId(conn.region, conn.rsoPlatformId)
  const config = serverId && BUILTIN_SGP_LEAGUE_SERVERS_CONFIG.servers[serverId]
  if (!serverId || !config || !config.matchHistory) {
    fail('SGP_SERVER_UNSUPPORTED', `无法确定受支持的 SGP 服务器${serverId ? `：${serverId}` : ''}`)
  }
  return { serverId, config }
}

// 解析 SGP 查询身份（puuid / serverId / config），无需 token，供缓存命中前的轻量判断复用
function resolveMatchIdentity(conn, explicitServerId) {
  const puuid = (conn.summoner && conn.summoner.puuid) || conn.puuid
  if (!puuid) fail('NO_PUUID', '连接信息中缺少 puuid')
  const { serverId, config } = resolveServer(conn, explicitServerId)
  return { puuid, serverId, config }
}

// 构造 SGP 战绩查询上下文（puuid / serverId / http / api），供 loadMatchStats 与 sync 复用
async function createMatchContext({ conn, serverId: explicitServerId, request, createHttpClient, timeoutMs = 20000 } = {}) {
  const { puuid, serverId, config } = resolveMatchIdentity(conn, explicitServerId)
  const requestFn = request || lcuRequest
  const tokenResponse = await requestFn(conn, '/entitlements/v1/token', { timeout: 8000 })
  const token = tokenResponse && tokenResponse.status === 200 && tokenResponse.json &&
    (tokenResponse.json.accessToken || tokenResponse.json.token)
  if (!token) fail('SGP_TOKEN_UNAVAILABLE', '无法从 LCU 获取 entitlements token')
  const createFn = createHttpClient || ((cfg) => axios.create(cfg))
  const http = createFn({
    baseURL: config.matchHistory,
    headers: { Authorization: `Bearer ${token}` },
    timeout: timeoutMs,
    proxy: false
  })
  return { puuid, serverId, config, http, api: new MatchHistoryQueryHttpApi(http) }
}

async function loadMatchStats(options = {}, dependencies = {}) {
  const opts = normalizeOptions(options)
  const getConnection = dependencies.getConnection || connection.discover
  const diagnose = dependencies.diagnose || connection.diagnose
  const request = dependencies.request || lcuRequest
  const createHttpClient = dependencies.createHttpClient || ((config) => axios.create(config))
  const now = dependencies.now || Date.now
  const conn = await getConnection({ force: false })
  if (!conn) {
    const diagnostic = diagnose()
    const error = new Error(diagnostic.reason || '未检测到客户端')
    error.code = diagnostic.needsElevation ? 'NEEDS_ELEVATION' : 'NO_CLIENT'
    error.diagnose = diagnostic
    throw error
  }
  const { puuid, serverId } = resolveMatchIdentity(conn, opts.serverId)
  const cacheOptions = {
    cacheDir: opts.cacheDir,
    puuid,
    serverId,
    count: opts.count,
    now: now(),
    ttlMs: opts.ttlMs
  }
  const cached = opts.force ? null : cache.readCache(cacheOptions)
  let fetched
  let rawGames
  if (cached) {
    fetched = cached.games.map(toWrappedGame).filter(Boolean)
    rawGames = cached.games
  } else {
    const { http } = await createMatchContext({
      conn,
      serverId: opts.serverId,
      request,
      createHttpClient
    })
    fetched = await fetchMatchSummaries({ puuid, serverId, count: opts.count, http })
    rawGames = fetched.map((summary) => summary.data)
    cache.writeCache({ ...cacheOptions, games: rawGames, fetchedAt: now() })
  }

  const filtered = filterGames(rawGames, { mode: opts.mode, queue: opts.queue, puuid })
  const summary = {
    requestedCount: opts.count,
    fetchedCount: fetched.length,
    filteredCount: filtered.games.length,
    ...summarizeGames(filtered.games, puuid),
    excluded: filtered.excluded
  }
  const timeGrid = aggregateTimeGrid(buildTimeRecords(filtered.games, puuid))
  return {
    source: 'sgp',
    cached: !!cached,
    generatedAt: new Date(now()).toISOString(),
    puuid,
    serverId,
    mode: opts.mode,
    queue: opts.queue,
    minimumSample: opts.minimumSample,
    summary,
    modes: buildModeBreakdown(filtered.games, puuid),
    timeGrid,
    recommendation: recommendTimeSlot(timeGrid, opts.minimumSample),
    teammates: buildTeammateStats(filtered.games, puuid, { minimumSample: opts.minimumSample })
  }
}

module.exports = {
  ALLOWED_COUNTS,
  MODE_LABELS,
  configure: cache.configure,
  normalizeMode,
  normalizeOptions,
  filterGames,
  summarizeGames,
  buildModeBreakdown,
  fetchMatchSummaryPage,
  isRetryableSummaryError,
  fetchMatchSummaries,
  createMatchContext,
  loadMatchStats
}
