'use strict'

// 敌方打野真实对局数据接入（A4-5）：按 puuid 拉取最近若干场召唤师峡谷打野对局的
// SUMMARY + DETAILS（时间线），组装成 analyzeGames / extractJungleTendency 可消费的
// { analysis, games, puuid }。任何环节失败返回 null 并记录 lastError，不抛错、不编造。

const connection = require('../lcu/connection')
const { createMatchContext, fetchMatchSummaryPage } = require('../matches/service')
const { MatchHistoryQueryHttpApi, URL_PLACEHOLDER_SUB_ID } = require('../vendor/akari/sgp')
const {
  analyzeGames,
  toBasicInfo,
  toParticipants,
  isPveGame,
  isRemake,
  isAbort
} = require('../vendor/akari/analysis')

const DEFAULT_LIMIT = 5
const MIN_SAMPLE_GAMES = 3
const SUMMONER_RIFT_MAP_ID = 11
const SMITE_SPELL_ID = 11

let lastError = null

function getLastError() {
  return lastError
}

function errorText(error) {
  return (error && error.message) || String(error || '未知错误')
}

function normalizeSummaryList(result) {
  if (!result) return []
  if (Array.isArray(result)) return result
  if (typeof result !== 'object') return []
  for (const key of ['wrapped', 'page', 'games', 'summaries', 'items']) {
    if (Array.isArray(result[key])) return result[key]
  }
  return []
}

function unwrapSummaryJson(item) {
  if (!item || typeof item !== 'object') return null
  if (item.source === 'sgp' && item.data && typeof item.data === 'object') {
    return item.data.json && typeof item.data.json === 'object' ? item.data.json : null
  }
  if (item.json && typeof item.json === 'object') return item.json
  if (item.data && typeof item.data === 'object') {
    if (item.data.json && typeof item.data.json === 'object') return item.data.json
    if (Array.isArray(item.data.participants)) return item.data
  }
  if (Array.isArray(item.participants)) return item
  return null
}

function wrapSummary(item) {
  const json = unwrapSummaryJson(item)
  if (!json) return null
  const gameId = Number(json.gameId)
  if (!Number.isFinite(gameId) || gameId <= 0) return null
  if (item.source === 'sgp' && item.data && item.data.json === json) {
    return { gameId, source: 'sgp', data: item.data }
  }
  return { gameId, source: 'sgp', data: { json } }
}

// SGP DETAILS 响应可能是 axios 响应（{ data: { json } }）、{ json } 或已解包的 { frames }，
// 统一成 analysis.js 的 toFrames 期望的 { source: 'sgp', data: { json: { frames } } }。
function findTimelineJson(raw) {
  let current = raw
  const seen = new Set()
  for (let depth = 0; depth < 5; depth += 1) {
    if (!current || typeof current !== 'object' || seen.has(current)) return null
    seen.add(current)
    if (Array.isArray(current.frames) && current.frames.length > 0) return current
    if (current.info && typeof current.info === 'object' && Array.isArray(current.info.frames) && current.info.frames.length > 0) {
      return current.info
    }
    if (current.json && typeof current.json === 'object') {
      current = current.json
      continue
    }
    if (current.data && typeof current.data === 'object') {
      current = current.data
      continue
    }
    return null
  }
  return null
}

function wrapDetails(raw) {
  const json = findTimelineJson(raw)
  if (!json) return null
  return { source: 'sgp', data: { json } }
}

function selectJunglerGame(wrappedSummary, enemyPuuid) {
  let basic = null
  let participants = null
  try {
    basic = toBasicInfo(wrappedSummary)
    if (basic.mapId !== SUMMONER_RIFT_MAP_ID) return null
    if (basic.gameType !== 'MATCHED_GAME') return null
    if (isPveGame()({ basicInfo: basic })) return null
    participants = toParticipants(wrappedSummary, basic)
  } catch {
    return null
  }
  const participant = participants.find((p) => p && p.puuid === enemyPuuid)
  if (!participant) return null
  if (isRemake()({ participant }) || isAbort()({ participant })) return null
  const isJungler =
    participant.position === 'JUNGLE' ||
    (Array.isArray(participant.spells) && participant.spells.includes(SMITE_SPELL_ID))
  if (!isJungler) return null
  return { gameId: wrappedSummary.gameId, summary: wrappedSummary }
}

// 与 Akari SGP http 客户端一致：regionPathParam 优先，腾讯服取 TENCENT_ 后的平台号
function resolveServerSubId(serverId, config) {
  if (config && typeof config.regionPathParam === 'string' && config.regionPathParam) return config.regionPathParam
  const id = String(serverId || '').toUpperCase()
  if (id.startsWith('TENCENT_')) return id.slice('TENCENT_'.length)
  return id
}

function withSubIdReplacement(http, serverId, config) {
  const subId = resolveServerSubId(serverId, config)
  if (!subId || !http || typeof http.get !== 'function') return http
  return {
    get(url, requestConfig) {
      const nextUrl =
        typeof url === 'string' && url.includes(URL_PLACEHOLDER_SUB_ID)
          ? url.split(URL_PLACEHOLDER_SUB_ID).join(subId)
          : url
      return http.get(nextUrl, requestConfig)
    }
  }
}

function defaultFetchSummaries({ puuid, serverId, http, count }) {
  return fetchMatchSummaryPage({ puuid, serverId, http, startIndex: 0, count })
}

function defaultFetchDetails({ gameId, http, serverId, config }) {
  const api = new MatchHistoryQueryHttpApi(withSubIdReplacement(http, serverId, config))
  return api.getGameDetailsByGameId(gameId, { __sgpServerId: serverId })
}

async function fetchEnemyJunglerAnalysis(options = {}) {
  lastError = null
  try {
    const source = options && typeof options === 'object' ? options : {}
    const enemyPuuid = typeof source.enemyPuuid === 'string' ? source.enemyPuuid.trim() : ''
    if (!enemyPuuid) {
      lastError = '缺少敌方打野 puuid'
      return null
    }
    const requested = Number(source.limit)
    const limit =
      Number.isFinite(requested) && requested > 0
        ? Math.min(DEFAULT_LIMIT, Math.max(1, Math.floor(requested)))
        : DEFAULT_LIMIT
    const deps = source.deps && typeof source.deps === 'object' ? source.deps : {}
    const getConnection = typeof deps.getConnection === 'function' ? deps.getConnection : connection.discover
    const createContext = typeof deps.createContext === 'function' ? deps.createContext : createMatchContext
    const fetchSummaries = typeof deps.fetchSummaries === 'function' ? deps.fetchSummaries : defaultFetchSummaries
    const fetchDetails = typeof deps.fetchDetails === 'function' ? deps.fetchDetails : defaultFetchDetails
    const analyze = typeof deps.analyzeGames === 'function' ? deps.analyzeGames : analyzeGames

    let conn = null
    try {
      conn = await getConnection({ force: false })
    } catch (error) {
      lastError = `读取客户端连接失败：${errorText(error)}`
      return null
    }
    if (!conn) {
      lastError = '未检测到客户端连接'
      return null
    }

    let ctx = null
    try {
      ctx = await createContext({
        conn,
        serverId: deps.serverId,
        request: deps.request,
        createHttpClient: deps.createHttpClient
      })
    } catch (error) {
      lastError = `创建 SGP 查询上下文失败：${errorText(error)}`
      return null
    }
    if (!ctx || !ctx.http) {
      lastError = 'SGP 查询上下文缺少 http 客户端'
      return null
    }

    let summaryResult = null
    try {
      summaryResult = await fetchSummaries({
        puuid: enemyPuuid,
        serverId: ctx.serverId,
        http: ctx.http,
        api: ctx.api,
        startIndex: 0,
        count: limit
      })
    } catch (error) {
      lastError = `拉取对局摘要失败：${errorText(error)}`
      return null
    }

    const candidates = []
    const seen = new Set()
    for (const item of normalizeSummaryList(summaryResult)) {
      const wrapped = wrapSummary(item)
      if (!wrapped || seen.has(wrapped.gameId)) continue
      seen.add(wrapped.gameId)
      const selected = selectJunglerGame(wrapped, enemyPuuid)
      if (!selected) continue
      candidates.push(selected)
      if (candidates.length >= limit) break
    }
    if (!candidates.length) {
      lastError = '近期没有符合条件的召唤师峡谷打野对局'
      return null
    }

    const games = []
    for (const candidate of candidates) {
      let rawDetails = null
      try {
        rawDetails = await fetchDetails({
          gameId: candidate.gameId,
          http: ctx.http,
          api: ctx.api,
          serverId: ctx.serverId,
          config: ctx.config,
          summary: candidate.summary
        })
      } catch (error) {
        lastError = `拉取对局详情失败（${candidate.gameId}）：${errorText(error)}`
        continue
      }
      const details = wrapDetails(rawDetails)
      if (!details) {
        lastError = `对局详情缺少时间线（${candidate.gameId}）`
        continue
      }
      games.push({ gameId: candidate.gameId, summary: candidate.summary, details })
    }
    if (!games.length) {
      if (!lastError) lastError = '没有可用的对局时间线'
      return null
    }

    let analysis = null
    try {
      analysis = analyze(games, enemyPuuid)
    } catch (error) {
      lastError = `对局分析失败：${errorText(error)}`
      return null
    }
    if (!analysis || typeof analysis !== 'object') {
      lastError = '对局分析没有结果'
      return null
    }
    const samples = Math.max(0, Math.floor(Number(analysis.jungle && analysis.jungle.gamesAnalyzed) || 0))
    if (samples < MIN_SAMPLE_GAMES) {
      lastError = `有效打野样本不足（${samples}/${MIN_SAMPLE_GAMES}）`
      return null
    }
    lastError = null
    return { analysis, games, puuid: enemyPuuid }
  } catch (error) {
    lastError = `敌方打野数据分析失败：${errorText(error)}`
    return null
  }
}

function summarizeJungleAnalysis(result) {
  if (!result || typeof result !== 'object') return '无可用对局数据'
  const games = Array.isArray(result.games) ? result.games.length : 0
  const jungle = result.analysis && typeof result.analysis === 'object' ? result.analysis.jungle : null
  if (!jungle || typeof jungle !== 'object') return `已取 ${games} 场对局，暂无打野分析数据`
  const sampleCount = Math.max(0, Math.floor(Number(jungle.gamesAnalyzed) || 0))
  const laneCounts = { top: 0, mid: 0, bot: 0 }
  for (const position of Array.isArray(jungle.gankPositions) ? jungle.gankPositions : []) {
    const lane = position && position.lane
    if (lane === 'top' || lane === 'mid' || lane === 'bot') laneCounts[lane] += 1
  }
  return `敌方打野近 ${games} 场对局（有效样本 ${sampleCount} 场）：前期抓人点位 top ${laneCounts.top} / mid ${laneCounts.mid} / bot ${laneCounts.bot}`
}

module.exports = {
  DEFAULT_LIMIT,
  MIN_SAMPLE_GAMES,
  fetchEnemyJunglerAnalysis,
  summarizeJungleAnalysis,
  getLastError
}
