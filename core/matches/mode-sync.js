'use strict'

// 每模式窗口同步：按队列标签优先抓取，标签不可用时回退到全量分页 + 本地模式过滤。
// 所有结果再过一遍归一化、有效性与 primaryModeOf 校验，按 gameId 去重后写入模式库。

const { normalizeSummary } = require('./normalize')
const { primaryModeOf } = require('./duo')
const { fetchMatchSummaryPage } = require('./service')
const storeMod = require('./mode-store')

const PRIMARY_MODES = ['solo', 'flex', 'normal', 'aram']
const MODE_QUEUES = {
  solo: [420],
  flex: [440],
  normal: [430, 480],
  aram: [450, 2400, 2410, 2450]
}

function queueTag(queueId) {
  return `q_${queueId}`
}

async function collectStreams({
  streams,
  mode,
  puuid,
  existingIds,
  limit,
  pageSize,
  maxPages,
  fetchPage,
  http,
  serverId
}) {
  const collected = new Map()
  const newIds = new Set()
  let requests = 0
  let rawCount = 0
  let validCount = 0
  let modeValidCount = 0

  const applyPage = (pageResult) => {
    rawCount += pageResult.rawCount || (pageResult.page ? pageResult.page.length : 0)
    for (const raw of pageResult.wrapped || []) {
      const item = normalizeSummary(raw, puuid)
      if (!item || !storeMod.isValidOwnItem(item, puuid, mode)) continue
      modeValidCount += 1
      const id = String(item.game.gameId)
      collected.set(id, item)
      if (!existingIds.has(id)) newIds.add(id)
    }
  }

  const unionCount = () => existingIds.size + newIds.size
  let hitLimit = false
  const hasTagged = streams.some((s) => s.tag)

  for (let round = 0; round < maxPages; round += 1) {
    let active = false
    for (const stream of streams) {
      if (stream.exhausted) continue
      if (stream.pages >= maxPages) continue
      active = true
      const pageResult = await fetchPage({
        puuid,
        serverId,
        http,
        startIndex: stream.cursor,
        count: pageSize,
        tag: stream.tag || null
      })
      requests += 1
      stream.pages += 1
      const rawCountOnPage = pageResult.rawCount != null ? pageResult.rawCount : (pageResult.page ? pageResult.page.length : 0)
      if (!rawCountOnPage) {
        stream.exhausted = true
        continue
      }
      stream.cursor += rawCountOnPage
      applyPage(pageResult)
    }
    if (!active) break
    if (unionCount() >= limit) {
      hitLimit = true
      break
    }
    if (streams.every((s) => s.exhausted)) break
  }

  const exhausted = streams.every((s) => s.exhausted)
  const capped = hitLimit || unionCount() >= limit
  const partial = !capped && !exhausted
  return {
    collected,
    newIds,
    validCount,
    modeValidCount,
    rawCount,
    requests,
    capped,
    exhausted,
    partial,
    tagged: hasTagged,
    unionCount: unionCount()
  }
}

function isTagRejected(error) {
  const status = error && (error.status || (error.response && error.response.status))
  if ([400, 404, 405, 409, 422].includes(Number(status))) return true
  if (error && error.code === 'BAD_TAG') return true
  return false
}

async function syncModeStore(options = {}, dependencies = {}) {
  const mode = String(options.mode || '').toLowerCase()
  if (!PRIMARY_MODES.includes(mode)) {
    throw Object.assign(new Error(`不支持的模式 ${options.mode}`), { code: 'BAD_MODE' })
  }
  const puuid = options.puuid
  if (!puuid) throw Object.assign(new Error('缺少 puuid'), { code: 'NO_PUUID' })
  const limit = Number.isInteger(options.limit) && options.limit > 0 ? options.limit : storeMod.MODE_LIMIT
  const pageSize = Number.isInteger(options.pageSize) && options.pageSize > 0 ? options.pageSize : 1000
  const maxPages = Number.isInteger(options.maxPages) && options.maxPages > 0 ? options.maxPages : 60
  const now = dependencies.now || options.now || Date.now
  const fetchPage = dependencies.fetchPage || options.fetchPage || fetchMatchSummaryPage
  const onProgress = typeof dependencies.onProgress === 'function' ? dependencies.onProgress : null
  const serverId = options.serverId || null
  const dataDir = options.dataDir
  const http = options.http

  if (onProgress) onProgress({ stage: 'mode-start', mode, limit })

  const { store, file } = storeMod.loadModeStore({ puuid, serverId, mode, dataDir, limit })
  if (!store.puuid) store.puuid = puuid
  if (!store.serverId && serverId) store.serverId = serverId
  const existingIds = new Set(Object.keys(store.games))
  const queues = MODE_QUEUES[mode] || []

  let result = null
  let tagSupported = null
  let source = 'sgp-scan'
  let tagError = null

  try {
    result = await collectStreams({
      streams: queues.map((queueId) => ({ key: String(queueId), tag: queueTag(queueId), cursor: 0, pages: 0, exhausted: false })),
      mode,
      puuid,
      existingIds,
      limit,
      pageSize,
      maxPages,
      fetchPage,
      http,
      serverId
    })
    tagSupported = true
    source = 'sgp-tag'
  } catch (error) {
    tagError = error
    if (!isTagRejected(error)) {
      // 网络或认证失败时直接用未过滤分页再试一次；仍失败则抛出未过滤请求的错误
      result = null
    }
    tagSupported = false
    source = 'sgp-scan'
  }

  if (!result) {
    result = await collectStreams({
      streams: [{ key: 'all', tag: null, cursor: 0, pages: 0, exhausted: false }],
      mode,
      puuid,
      existingIds,
      limit,
      pageSize,
      maxPages,
      fetchPage,
      http,
      serverId
    })
    if (tagError && !isTagRejected(tagError)) {
      // 未过滤分页成功即视为标签不可用，走回退口径；若未过滤失败会在上面直接抛出
      tagError = null
    }
  }

  const normalized = [...result.collected.values()]
  const upsert = storeMod.upsertModeGames(store, normalized, { limit })
  const syncedAt = now()
  storeMod.updateModeMeta(store, {
    source,
    capped: result.capped,
    exhausted: result.exhausted,
    partial: result.partial,
    tagSupported,
    lastFetched: normalized.length,
    lastAdded: upsert.added,
    lastUpdated: upsert.updated,
    lastRequests: result.requests,
    syncedAt
  })
  store.syncedAt = syncedAt
  storeMod.saveModeStore(store, { file, now: syncedAt })

  const summary = {
    mode,
    file,
    fetched: normalized.length,
    raw: result.rawCount,
    pages: result.requests,
    added: upsert.added,
    updated: upsert.updated,
    stored: upsert.stored,
    trimmed: upsert.trimmed,
    capped: result.capped,
    exhausted: result.exhausted,
    partial: result.partial,
    source,
    tagSupported,
    syncedAt: new Date(syncedAt).toISOString()
  }
  if (onProgress) onProgress({ stage: 'mode-done', ...summary })
  return summary
}

module.exports = {
  PRIMARY_MODES,
  MODE_QUEUES,
  queueTag,
  isTagRejected,
  collectStreams,
  syncModeStore
}
