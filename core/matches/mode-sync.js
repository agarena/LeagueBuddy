'use strict'

// 每模式窗口同步：
//   - syncModeStore：按队列标签抓取（队友单排数据等兼容路径），标签不可用时回退未过滤分页；
//   - syncAllModes：四模式共用的未过滤全局分页扫描，头部增量刷新 + 持久化游标分批补足各模式窗口。
// 所有结果再做归一化、有效性与 primaryModeOf 校验，按 gameId 去重后写入对应模式库。

const { normalizeSummary } = require('./normalize')
const { primaryModeOf } = require('./duo')
const { fetchMatchSummaryPage } = require('./service')
const storeMod = require('./mode-store')
const scanStateMod = require('./scan-state')

const SCAN_PAGE_SIZE = 200
const SCAN_HEAD_PAGES = 5
const SCAN_BACKFILL_PAGES = 40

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
  serverId,
  incremental = false,
  adaptivePageSize = false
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
      const currentCount = stream.pageSize || pageSize
      let pageResult = await fetchPage({
        puuid,
        serverId,
        http,
        startIndex: stream.cursor,
        count: currentCount,
        tag: stream.tag || null
      })
      requests += 1
      stream.pages += 1
      let rawCountOnPage = pageResult.rawCount != null ? pageResult.rawCount : (pageResult.page ? pageResult.page.length : 0)
      if (!rawCountOnPage && adaptivePageSize && currentCount > 20 && stream.cursor > 0) {
        let switched = null
        let validEmpty = false
        for (const smaller of [100, 50, 20].filter((size) => size < currentCount)) {
          try {
            const probe = await fetchPage({
              puuid,
              serverId,
              http,
              startIndex: stream.cursor,
              count: smaller,
              tag: stream.tag || null
            })
            requests += 1
            const probeCount = probe.rawCount != null ? probe.rawCount : (probe.page ? probe.page.length : 0)
            if (probeCount > 0) {
              switched = { pageResult: probe, rawCountOnPage: probeCount, smaller }
              break
            }
            validEmpty = true
          } catch {
            /* 继续探测更小页长 */
          }
        }
        if (switched) {
          pageResult = switched.pageResult
          rawCountOnPage = switched.rawCountOnPage
          stream.pageSize = switched.smaller
        } else if (validEmpty) {
          stream.exhausted = true
          continue
        }
      }
      if (!rawCountOnPage) {
        stream.exhausted = true
        continue
      }
      stream.cursor += rawCountOnPage
      const newBefore = newIds.size
      applyPage(pageResult)
      // 增量刷新：该页没有任何新对局，说明已追上本地缓存，不再继续翻旧页
      if (incremental && existingIds.size > 0 && newIds.size === newBefore) {
        stream.exhausted = true
      }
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

// 全模式共享一次未过滤分页扫描：
//   - 头部增量：从 startIndex=0 向后翻页，直到某一页没有任何新模式有效对局，后续刷新通常 1–2 个请求；
//   - 历史补足：各模式窗口独立上限（默认各 1000），未满且历史未扫描完时从持久化游标继续深挖；
//   - 边界探测：大页长返回空页时会用更小页长再验证，避免把一次空响应误判成历史结束；
//   - 标签补拉：全局历史扫完后仍不足窗口上限的模式，再按队列标签单独补拉一次；
//   - 中途页面失败会保留已拉取进度并返回 warning，不让整次同步失败。
async function syncAllModes(options = {}, dependencies = {}) {
  const inputModes = Array.isArray(options.modes) && options.modes.length
    ? options.modes.map((mode) => String(mode || '').toLowerCase()).filter((mode) => PRIMARY_MODES.includes(mode))
    : PRIMARY_MODES
  const selectedModes = inputModes.length ? [...new Set(inputModes)] : PRIMARY_MODES
  const puuid = options.puuid
  if (!puuid) throw Object.assign(new Error('缺少 puuid'), { code: 'NO_PUUID' })
  const limit = Number.isInteger(options.limit) && options.limit > 0 ? options.limit : storeMod.MODE_LIMIT
  const pageSize = Number.isInteger(options.pageSize) && options.pageSize > 0 ? options.pageSize : SCAN_PAGE_SIZE
  const headPages = Number.isInteger(options.headPages) && options.headPages > 0 ? options.headPages : SCAN_HEAD_PAGES
  const backfillPages = Number.isInteger(options.backfillPages) && options.backfillPages >= 0 ? options.backfillPages : SCAN_BACKFILL_PAGES
  const serverId = options.serverId || null
  const dataDir = options.dataDir || storeMod.getDataDir()
  const http = options.http
  const fetchPage = dependencies.fetchPage || options.fetchPage || fetchMatchSummaryPage
  const onProgress = typeof dependencies.onProgress === 'function' ? dependencies.onProgress : null
  const nowFn = typeof dependencies.now === 'function'
    ? dependencies.now
    : (() => (Number.isFinite(options.now) ? options.now : Date.now()))
  const emit = (payload) => {
    if (!onProgress) return
    try {
      onProgress(payload)
    } catch {
      /* 进度回调异常不影响同步 */
    }
  }

  const friendlyError = (error) => {
    const status = Number(error && (error.status || (error.response && error.response.status)))
    if ([408, 425, 429, 500, 502, 503, 504].includes(status)) {
      return `服务端暂时繁忙（${status}），已保留本地已拉取进度，稍后会自动重试`
    }
    if (error && error.code === 'ERR_BAD_RESPONSE') return '服务端响应异常，已保留本地已拉取进度，稍后会自动重试'
    return `部分页面拉取失败：${(error && error.message) || String(error)}`
  }

  const loadedStores = {}
  for (const mode of PRIMARY_MODES) {
    const loaded = storeMod.loadModeStore({ puuid, serverId, mode, dataDir, limit })
    if (!loaded.store.puuid) loaded.store.puuid = puuid
    if (!loaded.store.serverId && serverId) loaded.store.serverId = serverId
    if (!loaded.store.mode) loaded.store.mode = mode
    loadedStores[mode] = loaded
  }

  const existingIdsAll = new Set()
  for (const mode of PRIMARY_MODES) {
    for (const id of Object.keys(loadedStores[mode].store.games || {})) existingIdsAll.add(String(id))
  }

  const scanLoaded = scanStateMod.loadScanState({ puuid, dataDir })
  const scanState = scanLoaded.state
  const scanFile = scanLoaded.file
  const oldHeadGameId = scanState.headGameId != null ? String(scanState.headGameId) : null
  const previousExhausted = scanState.scanExhausted === true

  const seenValid = {}
  const newItems = {}
  const rawIdsSeen = new Set()
  let rawTotal = 0
  let requests = 0
  let pagesFetched = 0
  let foundOldHead = false
  let rawBeforeOldHead = 0
  let firstRawGameId = null
  let historyEnded = false
  let activePageSize = pageSize
  const warnings = []

  const rawCountOf = (pageResult) => {
    if (!pageResult) return 0
    return pageResult.rawCount != null ? pageResult.rawCount : (pageResult.page ? pageResult.page.length : 0)
  }

  const callPage = async (startIndex, count, tag = null, retryOptions = null) => {
    requests += 1
    pagesFetched += 1
    const params = { puuid, serverId, http, startIndex, count, tag }
    if (retryOptions) params.__retryOptions = retryOptions
    return fetchPage(params)
  }

  const modeCount = (mode) => {
    const store = loadedStores[mode].store
    let count = Object.keys(store.games || {}).length
    const additions = newItems[mode]
    if (additions) {
      for (const id of additions.keys()) {
        if (!Object.hasOwn(store.games, id)) count += 1
      }
    }
    return count
  }

  const modeCounts = () => Object.fromEntries(PRIMARY_MODES.map((mode) => [mode, modeCount(mode)]))

  const applyPage = (pageResult) => {
    const rawCountOnPage = rawCountOf(pageResult)
    const wrapped = Array.isArray(pageResult.wrapped) ? pageResult.wrapped : []
    let newRawOnPage = 0
    let newSelectedOnPage = 0
    for (const raw of wrapped) {
      const rawId = raw && (raw.gameId != null ? raw.gameId : (raw.data && raw.data.json && raw.data.json.gameId))
      if (rawId != null) {
        const key = String(rawId)
        if (firstRawGameId == null) firstRawGameId = key
        if (oldHeadGameId && !foundOldHead) {
          if (key === oldHeadGameId) foundOldHead = true
          else rawBeforeOldHead += 1
        }
        if (!rawIdsSeen.has(key)) {
          rawIdsSeen.add(key)
          newRawOnPage += 1
        }
      }
      const item = normalizeSummary(raw, puuid)
      if (!item) continue
      const mode = primaryModeOf(item.game)
      if (!mode || !PRIMARY_MODES.includes(mode)) continue
      if (!storeMod.isValidOwnItem(item, puuid, mode)) continue
      const id = String(item.game.gameId)
      if (!seenValid[mode]) seenValid[mode] = new Set()
      seenValid[mode].add(id)
      if (existingIdsAll.has(id)) continue
      if (newItems[mode] && newItems[mode].has(id)) continue
      if (selectedModes.includes(mode)) {
        if (!newItems[mode]) newItems[mode] = new Map()
        newItems[mode].set(id, item)
        newSelectedOnPage += 1
      }
    }
    rawTotal += rawCountOnPage
    return { rawCountOnPage, newRawOnPage, newSelectedOnPage }
  }

  // 大页长在历史边界返回空页（或持续失败）时，用更小页长复验一次；若小页长有数据则切换页长继续
  const fetchUntaggedAdaptive = async (startIndex, desiredCount) => {
    let result
    try {
      result = await callPage(startIndex, desiredCount, null)
    } catch (error) {
      if (startIndex === 0) throw error
      let validEmptyProbe = null
      for (const smaller of [100, 50, 20].filter((size) => size < desiredCount)) {
        try {
          const probe = await callPage(startIndex, smaller, null, { maxRetries: 1, baseDelayMs: 150, maxDelayMs: 300 })
          if (rawCountOf(probe) > 0) {
            return { result: probe, count: smaller, exhausted: false, switched: true }
          }
          if (!validEmptyProbe) validEmptyProbe = { result: probe, count: smaller, exhausted: true, switched: false }
        } catch {
          /* 探测继续 */
        }
      }
      if (validEmptyProbe) return validEmptyProbe
      throw error
    }
    const firstCount = rawCountOf(result)
    if (firstCount > 0 || startIndex === 0 || desiredCount <= 20) {
      return { result, count: desiredCount, exhausted: firstCount === 0, switched: false }
    }
    let validEmptyProbe = null
    for (const smaller of [100, 50, 20].filter((size) => size < desiredCount)) {
      try {
        const probe = await callPage(startIndex, smaller, null, { maxRetries: 1, baseDelayMs: 150, maxDelayMs: 300 })
        if (rawCountOf(probe) > 0) {
          return { result: probe, count: smaller, exhausted: false, switched: true }
        }
        if (!validEmptyProbe) validEmptyProbe = { result: probe, count: smaller, exhausted: true, switched: false }
      } catch {
        /* 探测失败不改变最终判定，继续试更小页长 */
      }
    }
    if (validEmptyProbe) return validEmptyProbe
    return { result, count: desiredCount, exhausted: true, switched: false }
  }

  for (const mode of selectedModes) emit({ stage: 'mode-start', mode, limit })
  emit({ stage: 'scan', phase: 'head', scanned: 0, requests: 0, modeCounts: modeCounts(), selectedModes })

  let headCursor = 0
  let headError = null
  let headFetchedAny = false
  try {
    for (let round = 0; round < headPages; round += 1) {
      const fetched = await fetchUntaggedAdaptive(headCursor, activePageSize)
      if (fetched.switched) activePageSize = fetched.count
      const pageResult = fetched.result
      const { rawCountOnPage, newRawOnPage, newSelectedOnPage } = applyPage(pageResult)
      if (!rawCountOnPage) {
        if (fetched.exhausted) historyEnded = true
        break
      }
      headFetchedAny = true
      headCursor += rawCountOnPage
      emit({ stage: 'scan', phase: 'head', scanned: rawTotal, requests, modeCounts: modeCounts(), selectedModes })
      if (newSelectedOnPage === 0 || newRawOnPage === 0) break
    }
  } catch (error) {
    headError = friendlyError(error)
    warnings.push(headError)
  }

  let scanExhausted = previousExhausted || historyEnded
  let scanIndex
  if (previousExhausted) {
    scanIndex = Number(scanState.scanNextIndex) || 0
  } else if (!oldHeadGameId) {
    scanIndex = Math.max(headCursor, Number(scanState.scanNextIndex) || 0)
  } else if (foundOldHead) {
    scanIndex = (Number(scanState.scanNextIndex) || 0) + rawBeforeOldHead
  } else {
    scanIndex = Number(scanState.scanNextIndex) || 0
  }

  let partial = false
  const needsMore = () => selectedModes.some((mode) => modeCount(mode) < limit)
  if (!headError && !scanExhausted && needsMore() && backfillPages > 0) {
    try {
      for (let round = 0; round < backfillPages; round += 1) {
        if (!needsMore()) break
        const fetched = await fetchUntaggedAdaptive(scanIndex, activePageSize)
        if (fetched.switched) activePageSize = fetched.count
        const pageResult = fetched.result
        const { rawCountOnPage, newRawOnPage } = applyPage(pageResult)
        if (!rawCountOnPage) {
          if (fetched.exhausted) scanExhausted = true
          break
        }
        scanIndex += rawCountOnPage
        emit({
          stage: 'scan',
          phase: 'backfill',
          scanned: rawTotal,
          requests,
          scanIndex,
          modeCounts: modeCounts(),
          selectedModes
        })
        if (newRawOnPage === 0) {
          // 服务端分页返回重复数据时推进游标后暂停，避免陷入死循环
          partial = true
          break
        }
      }
    } catch (error) {
      partial = true
      warnings.push(friendlyError(error))
    }
    if (!scanExhausted && needsMore()) partial = true
  } else if (headError) {
    partial = true
  }

  // 全局历史扫完后仍未满 1000 场的模式，再按队列标签单独补拉一次（每种模式只补拉一次，失败可下次重试）
  const tagTopUps = {}
  if (!headError && scanExhausted && needsMore()) {
    for (const mode of selectedModes) {
      if (modeCount(mode) >= limit) continue
      const { store } = loadedStores[mode]
      if (store.meta && store.meta.tagExhausted === true) continue
      const queues = MODE_QUEUES[mode] || []
      if (!queues.length) continue
      const existingIds = new Set(Object.keys(store.games || {}))
      if (newItems[mode]) for (const id of newItems[mode].keys()) existingIds.add(id)
      emit({ stage: 'scan', phase: 'tags', mode, modeCounts: modeCounts(), selectedModes })
      try {
        const collected = await collectStreams({
          streams: queues.map((queueId) => ({ key: String(queueId), tag: queueTag(queueId), cursor: 0, pages: 0, exhausted: false })),
          mode,
          puuid,
          existingIds,
          limit,
          pageSize: Math.min(activePageSize, 200),
          maxPages: 60,
          fetchPage,
          http,
          serverId,
          incremental: false,
          adaptivePageSize: true
        })
        requests += collected.requests || 0
        let added = 0
        for (const [id, item] of collected.collected) {
          if (existingIds.has(id)) continue
          if (!newItems[mode]) newItems[mode] = new Map()
          if (!newItems[mode].has(id)) {
            newItems[mode].set(id, item)
            added += 1
          }
        }
        tagTopUps[mode] = {
          added,
          exhausted: collected.exhausted === true || collected.capped === true,
          capped: collected.capped === true,
          rejected: false
        }
      } catch (error) {
        const status = Number(error && (error.status || (error.response && error.response.status)))
        const rejected = [400, 404, 405, 409, 422].includes(status) || (error && error.code === 'BAD_TAG')
        tagTopUps[mode] = { added: 0, exhausted: rejected, capped: false, rejected }
        if (!rejected) warnings.push(friendlyError(error))
      }
    }
  }

  const syncedAt = nowFn()
  const modesSummary = {}
  for (const mode of selectedModes) {
    const { store, file } = loadedStores[mode]
    const incoming = headError ? [] : (newItems[mode] ? [...newItems[mode].values()] : [])
    const upsert = storeMod.upsertModeGames(store, incoming, { limit })
    const stored = Object.keys(store.games || {}).length
    const full = stored >= limit
    const modeExhausted = headError ? !!(store.meta && store.meta.exhausted) : scanExhausted
    const tagTop = tagTopUps[mode]
    const tagExhausted = !!(store.meta && store.meta.tagExhausted) || !!(tagTop && tagTop.exhausted)
    const modePartial = headError || (!full && !modeExhausted) || !!(tagTop && !tagTop.exhausted && modeCount(mode) < limit)
    if (!headError) {
      storeMod.updateModeMeta(store, {
        source: 'sgp-scan',
        capped: full,
        exhausted: modeExhausted,
        partial: !full && !modeExhausted,
        tagSupported: tagTop ? !tagTop.rejected : null,
        tagExhausted,
        lastFetched: seenValid[mode] ? seenValid[mode].size : 0,
        lastAdded: upsert.added,
        lastUpdated: upsert.updated,
        lastRequests: requests,
        syncedAt
      })
      store.syncedAt = syncedAt
      storeMod.saveModeStore(store, { file, now: syncedAt })
    }
    const summary = {
      mode,
      file,
      fetched: headError ? 0 : (seenValid[mode] ? seenValid[mode].size : 0),
      raw: rawTotal,
      pages: requests,
      added: upsert.added,
      updated: upsert.updated,
      stored,
      trimmed: upsert.trimmed,
      capped: full,
      exhausted: modeExhausted,
      partial: modePartial,
      source: 'sgp-scan',
      tagSupported: tagTop ? !tagTop.rejected : null,
      syncedAt: new Date(syncedAt).toISOString()
    }
    modesSummary[mode] = summary
    emit({ stage: 'mode-done', ...summary })
  }

  if (!headError) {
    scanState.puuid = puuid
    scanState.scanNextIndex = scanIndex
    scanState.scanExhausted = scanExhausted
    scanState.headGameId = firstRawGameId || oldHeadGameId || null
    scanStateMod.saveScanState(scanState, { file: scanFile, now: syncedAt })
  }

  const values = Object.values(modesSummary)
  const sum = (key) => values.reduce((total, item) => total + (Number(item[key]) || 0), 0)
  return {
    modes: modesSummary,
    fetched: sum('fetched'),
    added: sum('added'),
    updated: sum('updated'),
    stored: sum('stored'),
    requests,
    raw: rawTotal,
    pages: pagesFetched,
    scanExhausted,
    scanNextIndex: scanIndex,
    partial: headError ? true : partial,
    warning: warnings.length ? [...new Set(warnings)].join('；') : null,
    syncedAt: new Date(syncedAt).toISOString()
  }
}

module.exports = {
  PRIMARY_MODES,
  MODE_QUEUES,
  SCAN_PAGE_SIZE,
  SCAN_HEAD_PAGES,
  SCAN_BACKFILL_PAGES,
  queueTag,
  isTagRejected,
  collectStreams,
  syncModeStore,
  syncAllModes
}
