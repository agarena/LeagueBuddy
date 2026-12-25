'use strict'

// 表现评分 / 打野偏好的真实战绩数据提供器：
// - 摘要经 core/matches/service 的 createMatchContext + fetchMatchSummaryPage 拉取（带限流与重试）；
// - 直接调用项目内置的阿卡丽 analyzeGames 计算 summary/winLoss/positions/champions；
// - 打野模块额外拉取峡谷打野对局的 DETAILS 时间线并缓存，得到 analysis.jungle 与 champions[cid].jungle。
// 任何玩家拉取失败都不编造数据，该玩家 analysis 记为 null（脚本按原版输出「近期没有对局记录」等）。

const connection = require('../lcu/connection')
const { createMatchContext, fetchMatchSummaryPage } = require('../matches/service')
const { MatchHistoryQueryHttpApi, URL_PLACEHOLDER_SUB_ID } = require('../vendor/akari/sgp')
const {
  analyzeGames,
  toBasicInfo,
  toParticipants,
  isPveGame,
  isRemake,
  isAbort,
} = require('../vendor/akari/analysis')

const SUMMARY_COUNT = 30
const JUNGLE_MAX_GAMES = 15
const SUMMARY_TTL_MS = 5 * 60 * 1000
const JUNGLE_TTL_MS = 10 * 60 * 1000
const SUMMONER_RIFT_MAP_ID = 11
const SMITE_SPELL_ID = 11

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
      const nextUrl = typeof url === 'string' && url.includes(URL_PLACEHOLDER_SUB_ID)
        ? url.split(URL_PLACEHOLDER_SUB_ID).join(subId)
        : url
      return http.get(nextUrl, requestConfig)
    },
  }
}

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
    if (current.json && typeof current.json === 'object') { current = current.json; continue }
    if (current.data && typeof current.data === 'object') { current = current.data; continue }
    return null
  }
  return null
}

function wrapDetails(raw) {
  const json = findTimelineJson(raw)
  if (!json) return null
  return { source: 'sgp', data: { json } }
}

function isJungleGameForPlayer(wrappedSummary, puuid) {
  try {
    const basic = toBasicInfo(wrappedSummary)
    if (basic.mapId !== SUMMONER_RIFT_MAP_ID || basic.gameType !== 'MATCHED_GAME') return null
    const scope = { basicInfo: basic }
    if (isPveGame()(scope)) return null
    const participants = toParticipants(wrappedSummary, basic)
    const p = participants.find((x) => x && x.puuid === puuid)
    if (!p) return null
    if (isRemake()({ participant: p }) || isAbort()({ participant: p })) return null
    const isJungler = p.position === 'JUNGLE' || (Array.isArray(p.spells) && p.spells.includes(SMITE_SPELL_ID))
    if (!isJungler) return null
    return Number(p.championId) || 0
  } catch {
    return null
  }
}

async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length)
  let index = 0
  const runners = new Array(Math.min(limit, items.length)).fill(0).map(async () => {
    while (index < items.length) {
      const i = index++
      results[i] = await worker(items[i], i)
    }
  })
  await Promise.all(runners)
  return results
}

function createPlayerAnalysisProvider(options = {}) {
  const getConnection = options.getConnection || ((opts) => connection.discover(opts))
  const createContext = options.createContext || ((params) => createMatchContext(params))
  const fetchSummaries = options.fetchSummaries || ((params) => fetchMatchSummaryPage(params))
  const fetchDetails = options.fetchDetails || defaultFetchDetails
  const now = options.now || Date.now
  const summaryTtlMs = options.summaryTtlMs || SUMMARY_TTL_MS

  async function defaultFetchDetails({ gameId, http, serverId, config }) {
    const api = new MatchHistoryQueryHttpApi(withSubIdReplacement(http, serverId, config))
    return api.getGameDetailsByGameId(gameId, { __sgpServerId: serverId })
  }

  const summaryCache = new Map()
  const summaryInflight = new Map()
  const timelineCache = new Map() // gameId -> wrappedDetails
  const jungleCache = new Map() // puuid -> { at, jungle, byChampion }

  function rememberTimeline(gameId, details) {
    if (timelineCache.size >= 600) {
      const oldest = timelineCache.keys().next().value
      timelineCache.delete(oldest)
    }
    timelineCache.set(gameId, details)
  }

  async function getContextBundle({ force = false } = {}) {
    const conn = await getConnection({ force: false })
    if (!conn) return null
    try {
      return await createContext({ conn, timeoutMs: 15000 })
    } catch {
      return null
    }
  }

  async function getGeneralAnalysisMap(puuids, { force = false, ctxBundle = null } = {}) {
    const list = [...new Set((puuids || []).filter(Boolean))]
    const out = {}
    const needFetch = []
    const tNow = now()
    for (const puuid of list) {
      const hit = summaryCache.get(puuid)
      if (!force && hit && tNow - hit.at < summaryTtlMs) {
        out[puuid] = { analysis: hit.analysis, summaries: hit.summaries }
      } else if (!force && summaryInflight.has(puuid)) {
        // 由并发调用复用同一个 Promise
        summaryInflight.get(puuid).then((val) => { out[puuid] = val })
        needFetch.push(puuid) // 仍在下面统一 await 所有 inflight
      } else {
        needFetch.push(puuid)
      }
    }

    // 等待上面挂到 inflight 上的结果先完成
    if (summaryInflight.size) {
      await Promise.allSettled([...summaryInflight.values()])
    }
    for (const puuid of list) {
      if (!out[puuid] && summaryCache.has(puuid)) {
        const hit = summaryCache.get(puuid)
        out[puuid] = { analysis: hit.analysis, summaries: hit.summaries }
      }
    }

    const toFetch = [...new Set(list)].filter((p) => !out[p] || force)
    if (!toFetch.length) return out

    const ctx = ctxBundle || await getContextBundle({ force })
    if (!ctx || !ctx.http) {
      for (const p of toFetch) out[p] = out[p] || { analysis: null, summaries: [] }
      return out
    }

    await mapWithConcurrency(toFetch, 3, async (puuid) => {
      if (summaryInflight.has(puuid)) {
        out[puuid] = await summaryInflight.get(puuid)
        return
      }
      const task = (async () => {
        try {
          const res = await fetchSummaries({
            puuid,
            serverId: ctx.serverId,
            http: ctx.http,
            api: ctx.api,
            startIndex: 0,
            count: SUMMARY_COUNT,
          })
          const wrappedList = Array.isArray(res && res.wrapped) ? res.wrapped.filter(Boolean) : []
          const games = wrappedList.map((summary) => ({ gameId: summary.gameId, summary, details: null }))
          const analysis = games.length ? analyzeGames(games, puuid) : null
          const value = { analysis, summaries: wrappedList }
          summaryCache.set(puuid, { at: now(), ...value })
          return value
        } catch {
          return { analysis: null, summaries: [] }
        }
      })()
      summaryInflight.set(puuid, task)
      try {
        out[puuid] = await task
      } finally {
        summaryInflight.delete(puuid)
      }
    })

    return out
  }

  async function getJungleOverlay(puuid, summaries, ctx) {
    const cached = jungleCache.get(puuid)
    const tNow = now()
    if (cached && tNow - cached.at < JUNGLE_TTL_MS) {
      // 缓存有效期内直接复用；新对局会在 TTL 到期后自动纳入
      return cached
    }
    const candidates = []
    for (const summary of summaries || []) {
      const champ = isJungleGameForPlayer(summary, puuid)
      if (champ != null) candidates.push({ gameId: summary.gameId, summary, championId: champ })
      if (candidates.length >= JUNGLE_MAX_GAMES) break
    }
    if (!candidates.length || !ctx || !ctx.http) {
      return { jungle: null, byChampion: {} }
    }

    const jungleGames = await mapWithConcurrency(candidates, 4, async (cand) => {
      let details = timelineCache.get(cand.gameId) || null
      if (!details) {
        try {
          const raw = await fetchDetails({
            gameId: cand.gameId,
            http: ctx.http,
            api: ctx.api,
            serverId: ctx.serverId,
            config: ctx.config,
            summary: cand.summary,
          })
          details = wrapDetails(raw)
          if (details) rememberTimeline(cand.gameId, details)
        } catch {
          details = null
        }
      }
      return details ? { gameId: cand.gameId, summary: cand.summary, details } : null
    })
    const valid = jungleGames.filter(Boolean)
    let jungleAnalysis = null
    try {
      jungleAnalysis = valid.length ? analyzeGames(valid, puuid) : null
    } catch {
      jungleAnalysis = null
    }
    const result = {
      jungle: jungleAnalysis ? jungleAnalysis.jungle : null,
      byChampion: jungleAnalysis && jungleAnalysis.champions ? jungleAnalysis.champions : {},
      at: tNow,
    }
    jungleCache.set(puuid, result)
    return result
  }

  /**
   * 为一批玩家构建完整 analysis：
   * - mode='rating'：使用通用近 N 场摘要分析（含 9 项指标、主玩英雄/位置、按当前英雄统计）；
   * - mode='jungle'：在通用 analysis 基础上合入打野时间线的 jungle 与 champions[cid].jungle。
   */
  async function getAnalysisForPlayers(players, { mode = 'rating', force = false } = {}) {
    const list = (Array.isArray(players) ? players : []).filter((p) => p && p.puuid)
    if (!list.length) return {}
    const puuids = list.map((p) => p.puuid)
    const ctxBundle = await getContextBundle({ force })
    const general = await getGeneralAnalysisMap(puuids, { force, ctxBundle })

    if (mode !== 'jungle') {
      const out = {}
      for (const p of list) out[p.puuid] = (general[p.puuid] && general[p.puuid].analysis) || null
      return out
    }

    const overlays = await mapWithConcurrency(list, 3, async (p) => {
      const summaries = (general[p.puuid] && general[p.puuid].summaries) || []
      return { puuid: p.puuid, overlay: await getJungleOverlay(p.puuid, summaries, ctxBundle) }
    })
    const overlayByPuuid = {}
    for (const entry of overlays) overlayByPuuid[entry.puuid] = entry.overlay

    const out = {}
    for (const p of list) {
      const base = (general[p.puuid] && general[p.puuid].analysis) || null
      if (!base) { out[p.puuid] = null; continue }
      const overlay = overlayByPuuid[p.puuid] || { jungle: null, byChampion: {} }
      const champions = {}
      for (const [cid, row] of Object.entries(base.champions || {})) {
        champions[cid] = { ...row, jungle: (overlay.byChampion[cid] && overlay.byChampion[cid].jungle) || null }
      }
      out[p.puuid] = { ...base, jungle: overlay.jungle || null, champions }
    }
    return out
  }

  return {
    getGeneralAnalysisMap,
    getAnalysisForPlayers,
    clearCaches() {
      summaryCache.clear()
      timelineCache.clear()
      jungleCache.clear()
    },
  }
}

module.exports = {
  createPlayerAnalysisProvider,
  SUMMARY_COUNT,
  JUNGLE_MAX_GAMES,
}
