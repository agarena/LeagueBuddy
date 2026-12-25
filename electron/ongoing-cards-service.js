'use strict'

// 阿卡丽风格玩家卡（当前模式战绩）主进程数据服务：
// - 按当前队列 queueId 请求 SGP `tag: q_${queueId}`（默认 50 场，对齐阿卡丽 matchHistoryTagPreference: 'current' 与 matchHistoryLoadCount: 50）；
// - 用项目内置的 analyzeGames 计算当前模式聚合（默认剔除重开/中止/非正式局），下方列表保留重开/中止行原样展示；
// - 队列中文名从 LCU /lol-game-queues/v1/queues 动态读取并缓存，不再用写死的小表；
// - SGP 不可用时回退 LCU 战绩接口并在本地按 queueId 过滤；纯 Node 模块，所有外部请求均可注入测试替身。

const connection = require('../core/lcu/connection')
const apiModule = require('../core/lcu/api')
const { createMatchContext, fetchMatchSummaryPage } = require('../core/matches/service')
const { analyzeGames, toBasicInfo, toParticipants } = require('../core/vendor/akari/analysis')

const DEFAULT_LOAD_COUNT = 50
const MAX_LOAD_COUNT = 100
const SUMMARY_TTL_MS = 3 * 60 * 1000
const SUMMONER_TTL_MS = 5 * 60 * 1000
const RANKED_TTL_MS = 5 * 60 * 1000
const QUEUES_TTL_MS = 30 * 60 * 1000
const BATCH_CONCURRENCY = 3

const SHORT_TIER_LABELS = {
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

async function mapLimit(items, limit, worker) {
  const list = Array.isArray(items) ? items : []
  const results = new Array(list.length)
  let cursor = 0
  async function run() {
    while (cursor < list.length) {
      const index = cursor
      cursor += 1
      results[index] = await worker(list[index], index)
    }
  }
  const workers = Array.from({ length: Math.min(limit, list.length) }, () => run())
  await Promise.all(workers)
  return results
}

function readLcuData(res) {
  if (!res || res.status < 200 || res.status >= 300 || !res.json) return null
  return res.json
}

function normalizeRankedQueueEntry(entry) {
  if (!entry || typeof entry !== 'object') return null
  const tier = String(entry.tier || '').trim().toUpperCase()
  if (!tier || tier === 'NA' || tier === 'NONE' || tier === 'UNRANKED') return null
  const division = entry.division && entry.division !== 'NA' ? String(entry.division).toUpperCase() : ''
  const lp = Number(entry.leaguePoints != null ? entry.leaguePoints : entry.lp) || 0
  const shortTier = SHORT_TIER_LABELS[tier] || tier
  const text = `${division ? `${shortTier} ${division}` : shortTier} ${lp}`
  return {
    tier,
    division,
    lp,
    medal: tier.toLowerCase(),
    text,
    wins: Number(entry.wins) || 0,
    losses: Number(entry.losses) || 0,
  }
}

function createOngoingCardsService(options = {}) {
  const getConnection = options.getConnection || ((opts) => connection.discover(opts))
  const lcuRequest = options.lcuRequest || ((conn, p, opts) => apiModule.lcuRequest(conn, p, opts))
  const createContext = options.createContext || ((params) => createMatchContext(params))
  const fetchSummaries = options.fetchSummaries || ((params, retry) => fetchMatchSummaryPage(params, retry))
  const now = options.now || (() => Date.now())

  const summaryCache = new Map()
  const summaryInflight = new Map()
  const summonerCache = new Map()
  const rankedCache = new Map()
  let queuesCache = { at: 0, value: {} }

  async function getQueueInfo(conn) {
    if (queuesCache.value && Object.keys(queuesCache.value).length && now() - queuesCache.at < QUEUES_TTL_MS) {
      return queuesCache.value
    }
    try {
      const res = await lcuRequest(conn, '/lol-game-queues/v1/queues', { method: 'GET', timeout: 6000 })
      const list = readLcuData(res)
      if (Array.isArray(list) && list.length) {
        const map = {}
        for (const q of list) {
          const id = Number(q && q.id)
          if (Number.isInteger(id) && id > 0) {
            map[id] = { name: String(q.name || '').trim() || `队列 ${id}`, gameMode: String(q.gameMode || ''), mapId: Number(q.mapId) || 0 }
          }
        }
        queuesCache = { at: now(), value: map }
      }
    } catch { /* 读取失败时沿用旧缓存或空表 */ }
    return queuesCache.value || {}
  }

  async function loadSummoner(conn, puuid) {
    const hit = summonerCache.get(puuid)
    if (hit && now() - hit.at < SUMMONER_TTL_MS) return hit.value
    let value = { level: 0, profileIconId: 0, gameName: '', tagLine: '', privacy: '' }
    try {
      const res = await lcuRequest(conn, `/lol-summoner/v2/summoners/puuid/${encodeURIComponent(puuid)}`, { method: 'GET', timeout: 5000 })
      const json = readLcuData(res)
      if (json) {
        value = {
          level: Number(json.summonerLevel) || 0,
          profileIconId: Number(json.profileIconId) || 0,
          gameName: String(json.gameName || json.displayName || ''),
          tagLine: String(json.tagLine || ''),
          privacy: String(json.privacy || (json.profileVisibility === 'PRIVATE' ? 'PRIVATE' : '') || ''),
        }
      }
    } catch { /* 保持默认值 */ }
    summonerCache.set(puuid, { at: now(), value })
    return value
  }

  async function loadRanked(conn, puuid) {
    const hit = rankedCache.get(puuid)
    if (hit && now() - hit.at < RANKED_TTL_MS) return hit.value
    let value = { solo: null, flex: null }
    try {
      const res = await lcuRequest(conn, `/lol-ranked/v1/ranked-stats/${encodeURIComponent(puuid)}`, { method: 'GET', timeout: 5000 })
      const json = readLcuData(res)
      const queueMap = json && (json.queueMap || json.queues) || {}
      const rawSolo = queueMap.RANKED_SOLO_5x5 || queueMap['420'] || null
      const rawFlex = queueMap.RANKED_FLEX_SR || queueMap['440'] || null
      value = { solo: normalizeRankedQueueEntry(rawSolo), flex: normalizeRankedQueueEntry(rawFlex) }
    } catch { /* 保持默认空段位 */ }
    rankedCache.set(puuid, { at: now(), value })
    return value
  }

  // 从 SGP 或 LCU 包装摘要生成下方列表行与上方聚合指标（与原版一致：列表保留重开/中止行，聚合剔除重开/中止/非正式局）
  function buildHistoryResult(wrappedList, puuid, queueId) {
    const games = []
    for (const w of wrappedList) {
      if (!w || !w.data) continue
      try {
        const basic = toBasicInfo(w)
        const participants = toParticipants(w, basic) || []
        const p = participants.find((it) => it && it.puuid === puuid)
        if (!p) continue
        games.push({
          gameId: Number(basic.gameId) || Number(w.gameId) || 0,
          creation: Number(basic.gameCreation) || 0,
          durationSec: Number(basic.gameDuration) || 0,
          queueId: Number(basic.queueId) || 0,
          gameMode: String(basic.gameMode || ''),
          championId: Number(p.championId) || 0,
          kills: Number(p.kills) || 0,
          deaths: Number(p.deaths) || 0,
          assists: Number(p.assists) || 0,
          win: p.winResult === 'win',
          winResult: p.winResult || (p.win ? 'win' : 'loss'),
          isSurrender: p.isSurrender === true,
          subteamPlacement: Number(p.subteamPlacement) || 0,
          remake: p.winResult === 'remake',
          abort: p.winResult === 'abort',
        })
      } catch { /* 跳过无法解析的单局 */ }
    }

    let analysis = null
    try {
      const inputs = wrappedList
        .filter(Boolean)
        .map((summary) => ({ gameId: summary.gameId, summary, details: null }))
      const raw = inputs.length
        ? analyzeGames(inputs, puuid, { filterAbortedOrRemadeGames: true, filterPveAndNonMatchedGames: true })
        : null
      if (raw && raw.count > 0) {
        const { map: _dropMap, ...rest } = raw
        analysis = rest
      }
    } catch { analysis = null }

    return { analysis, games, queueId }
  }

  async function loadPlayerHistory(conn, getSgpContext, puuid, queueId, count) {
    const cacheKey = `${puuid}|${queueId}|${count}`
    const hit = summaryCache.get(cacheKey)
    if (hit && now() - hit.at < SUMMARY_TTL_MS) return hit.value
    if (summaryInflight.has(cacheKey)) return summaryInflight.get(cacheKey)

    const task = (async () => {
      try {
        const ctx = await getSgpContext()
        if (!ctx) throw new Error('SGP 上下文不可用')
        const params = { puuid, serverId: ctx.serverId, http: ctx.http, startIndex: 0, count }
        if (queueId > 0) params.tag = `q_${queueId}`
        const res = await fetchSummaries(params, { maxRetries: 1 })
        const wrapped = Array.isArray(res && res.wrapped) ? res.wrapped.filter(Boolean) : []
        const built = buildHistoryResult(wrapped, puuid, queueId)
        const value = { ok: true, error: '', source: 'sgp', ...built }
        summaryCache.set(cacheKey, { at: now(), value })
        return value
      } catch (sgpError) {
        // LCU 回退：本地按 queueId 过滤，避免把训练模式/其他队列混进当前模式战绩
        try {
          const lcuRes = await lcuRequest(conn, `/lol-match-history/v1/products/lol/${encodeURIComponent(puuid)}/matches?begIndex=0&endIndex=${count - 1}`, { method: 'GET', timeout: 6000 })
          const json = readLcuData(lcuRes)
          const rawList = Array.isArray(json && json.games && json.games.games)
            ? json.games.games
            : (Array.isArray(json && json.games) ? json.games : (Array.isArray(json) ? json : []))
          const filtered = (queueId > 0 ? rawList.filter((raw) => Number(raw && raw.queueId) === queueId) : rawList).slice(0, count)
          const wrapped = filtered
            .filter((raw) => raw && Number(raw.gameId) > 0)
            .map((raw) => ({ gameId: Number(raw.gameId), source: 'lcu', data: raw }))
          const built = buildHistoryResult(wrapped, puuid, queueId)
          const value = { ok: true, error: '', source: 'lcu', ...built }
          summaryCache.set(cacheKey, { at: now(), value })
          return value
        } catch (lcuError) {
          return {
            ok: false,
            error: (lcuError && lcuError.message) || (sgpError && sgpError.message) || '战绩加载失败',
            source: '',
            analysis: null,
            games: [],
            queueId,
          }
        }
      }
    })()

    summaryInflight.set(cacheKey, task)
    try {
      return await task
    } finally {
      if (summaryInflight.get(cacheKey) === task) summaryInflight.delete(cacheKey)
    }
  }

  async function loadCards(input = {}) {
    const puuids = [...new Set((Array.isArray(input.puuids) ? input.puuids : []).map((p) => String(p || '').trim()).filter(Boolean))].slice(0, 10)
    const queueId = Math.max(0, Math.floor(Number(input.queueId) || 0))
    const count = Math.min(MAX_LOAD_COUNT, Math.max(1, Math.floor(Number(input.count) || DEFAULT_LOAD_COUNT)))

    const conn = await getConnection({ force: false })
    if (!conn || !conn.port) throw new Error('未连接到游戏客户端')

    let sgpPromise = null
    const getSgpContext = () => {
      if (!sgpPromise) sgpPromise = Promise.resolve().then(() => createContext({ conn, request: lcuRequest })).catch(() => null)
      return sgpPromise
    }

    const [queueInfo, entries] = await Promise.all([
      getQueueInfo(conn),
      mapLimit(puuids, BATCH_CONCURRENCY, async (puuid) => {
        const [history, ranked, summoner] = await Promise.all([
          loadPlayerHistory(conn, getSgpContext, puuid, queueId, count),
          loadRanked(conn, puuid),
          loadSummoner(conn, puuid),
        ])
        return [puuid, { ...history, ranked, summoner }]
      }),
    ])

    return { queueId, count, queueInfo, players: Object.fromEntries(entries) }
  }

  return { loadCards, DEFAULT_LOAD_COUNT }
}

module.exports = { createOngoingCardsService, DEFAULT_LOAD_COUNT, normalizeRankedQueueEntry }
