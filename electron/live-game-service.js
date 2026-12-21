'use strict'

const {
  loadLiveCatalog,
  normalizeLiveGameData,
  fetchLiveGameData,
  resolveAugment,
} = require('../core/in-game/live-client')

const DEFAULT_INTERVAL_MS = 1000

function normalizeAugmentInput(values, catalog) {
  const list = Array.isArray(values) ? values : values == null ? [] : [values]
  const ids = []
  for (const value of list) {
    const hit = resolveAugment(catalog, value)
    if (hit && !ids.includes(hit.id)) ids.push(hit.id)
  }
  return ids
}

function emptyState() {
  return {
    connected: false,
    inGame: false,
    inScope: false,
    fetchedAt: null,
    game: null,
    self: null,
    rules: [],
    ruleCount: 0,
    changes: null,
  }
}

function createLiveGameService(options = {}) {
  const knowledge = options.knowledge || null
  const emit = typeof options.emit === 'function' ? options.emit : () => {}
  const log = typeof options.log === 'function' ? options.log : () => {}
  const now = typeof options.now === 'function' ? options.now : Date.now
  const intervalMs = Number(options.intervalMs) || DEFAULT_INTERVAL_MS
  const timers = options.timers || { setInterval, clearInterval }
  const fetchRaw = typeof options.fetchRaw === 'function'
    ? options.fetchRaw
    : () => fetchLiveGameData(options.fetchOptions || {})
  const catalog = options.catalog || loadLiveCatalog()
  if (!options.catalog && knowledge && typeof knowledge.getMeta === 'function') {
    const meta = knowledge.getMeta()
    if (meta && meta.scope) catalog.scope = meta.scope
  }

  let timer = null
  let stopped = true
  let polling = false
  let state = emptyState()
  let stateSignature = ''
  let lastNormalized = null
  let activeAugmentIds = []
  let previousItemIds = new Set()
  let wasConnected = false

  function signatureFor(next) {
    return JSON.stringify({
      connected: next.connected,
      inScope: next.inScope,
      mode: next.game && next.game.mode,
      championId: next.self && next.self.championId,
      items: next.self ? next.self.items.map((item) => item.canonical_item_id || item.itemId) : [],
      augments: next.self ? next.self.augmentIds : activeAugmentIds,
      rules: next.rules.map((fact) => fact.uid),
      changes: next.changes
        ? { added: next.changes.itemsAdded.map((item) => item.canonical_item_id || item.itemId), removed: next.changes.itemsRemoved }
        : null,
    })
  }

  function publish(next, { force = false } = {}) {
    state = next
    const sig = signatureFor(next)
    if (force || sig !== stateSignature) {
      stateSignature = sig
      emit('knowledge:live', state)
    }
  }

  function resetToDisconnected() {
    lastNormalized = null
    activeAugmentIds = []
    previousItemIds = new Set()
    const next = emptyState()
    const changed = wasConnected || state.connected || state.rules.length > 0
    wasConnected = false
    if (changed) publish(next, { force: true })
    else state = next
  }

  function applyNormalized(normalized) {
    if (lastNormalized && normalized.game.time + 5 < lastNormalized.game.time) {
      activeAugmentIds = []
      previousItemIds = new Set()
      wasConnected = false
    }
    const items = (normalized.self && normalized.self.items) || []
    const currentIds = new Set(items.map((item) => item.itemId).filter((id) => id != null))
    const itemsAdded = items.filter((item) => !previousItemIds.has(item.itemId))
    const itemsRemoved = [...previousItemIds].filter((id) => !currentIds.has(id))
    previousItemIds = currentIds
    const at = now()
    const changes = { at, itemsAdded, itemsRemoved }

    const self = {
      ...normalized.self,
      augmentIds: [...activeAugmentIds],
    }
    let rules = []
    if (normalized.inScope && knowledge && typeof knowledge.query === 'function') {
      const itemIds = items.map((item) => item.canonical_item_id).filter(Boolean)
      const result = knowledge.query({
        championId: self.championId || undefined,
        augmentIds: activeAugmentIds,
        itemIds,
      })
      rules = (result && result.facts) || []
    }

    const next = {
      connected: true,
      inGame: true,
      inScope: !!normalized.inScope,
      fetchedAt: at,
      game: normalized.game,
      self,
      rules,
      ruleCount: rules.length,
      changes,
    }
    lastNormalized = normalized
    const reconnect = !wasConnected
    wasConnected = true
    publish(next, { force: reconnect })
    return state
  }

  async function poll() {
    if (polling) return state
    polling = true
    try {
      let raw = null
      try {
        raw = await fetchRaw()
      } catch (error) {
        log('[live-client] 读取失败：' + ((error && error.message) || error))
        raw = null
      }
      if (!raw) {
        resetToDisconnected()
        return state
      }
      const normalized = normalizeLiveGameData(raw, catalog, { scope: catalog.scope })
      return applyNormalized(normalized)
    } finally {
      polling = false
    }
  }

  function refresh() {
    return poll()
  }

  function start() {
    if (!stopped) return
    stopped = false
    poll().catch(() => {})
    timer = timers.setInterval(() => {
      poll().catch(() => {})
    }, intervalMs)
    if (timer && typeof timer.unref === 'function') timer.unref()
  }

  function stop() {
    stopped = true
    if (timer) {
      try { timers.clearInterval(timer) } catch { /* ignore */ }
      timer = null
    }
  }

  function getState() {
    return state
  }

  function setAugments(values) {
    const nextIds = normalizeAugmentInput(values, catalog)
    const changed = nextIds.length !== activeAugmentIds.length || nextIds.some((id, i) => id !== activeAugmentIds[i])
    activeAugmentIds = nextIds
    if (changed && lastNormalized) {
      const applied = applyNormalized(lastNormalized)
      return { augmentIds: [...activeAugmentIds], state: applied }
    }
    return { augmentIds: [...activeAugmentIds], state }
  }

  return { start, stop, refresh, getState, setAugments }
}

module.exports = { createLiveGameService, normalizeAugmentInput, DEFAULT_INTERVAL_MS }
