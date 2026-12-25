'use strict'

// 大乱斗备选席「伪装模式」：把换人延后到 3 秒冷却结束前 0.2 秒再发请求。
// 普通模式（未开启）不经过这里，保证原有换人逻辑不受影响。
// 冷却基准（真实时间，不是点击时间）：
// 1) 自己换人成功：之后 3 秒内换任何英雄都要等；
// 2) 备选席新增英雄（别人放上来 / 自己换下来）：这个英雄 3 秒后才能被选；
// 3) 开局把英雄放进备选池：池里所有英雄从那一刻起算 3 秒。
// 别人之间的英雄互换不影响备选席，不记冷却。

const BENCH_COOLDOWN_MS = 3000
const DISGUISE_LEAD_MS = 200
// 同一次自己换人会被请求返回、会话推送、下一次轮询重复看到，只认最早的时刻
const OWN_SWAP_DEDUPE_MS = 800

function createBenchDisguiseTracker(options = {}) {
  const now = typeof options.now === 'function' ? options.now : Date.now
  const cooldownMs = Number.isFinite(Number(options.cooldownMs)) ? Math.max(0, Number(options.cooldownMs)) : BENCH_COOLDOWN_MS
  const leadMs = Number.isFinite(Number(options.leadMs)) ? Math.max(0, Number(options.leadMs)) : DISGUISE_LEAD_MS

  function fresh() {
    return {
      started: false,
      lastCurrentId: 0,
      ownSwapAt: 0,
      bench: new Map(),
      pending: null,
    }
  }

  let state = fresh()

  function reset() {
    state = fresh()
  }

  function atOf(value) {
    return Number.isFinite(Number(value)) ? Number(value) : now()
  }

  function markOwnSwap(t, championId) {
    const id = Number(championId) || 0
    if (id) state.lastCurrentId = id
    if (!state.ownSwapAt || t - state.ownSwapAt > OWN_SWAP_DEDUPE_MS) state.ownSwapAt = t
  }

  function getState() {
    return {
      started: state.started,
      ownSwapAt: state.ownSwapAt,
      pending: state.pending ? { ...state.pending } : null,
      benchIds: [...state.bench.keys()],
    }
  }

  function observe(input = {}) {
    const t = atOf(input.at)
    const currentId = Number(input.currentId) || 0
    const benchIds = Array.isArray(input.benchIds)
      ? input.benchIds.map((n) => Number(n) || 0).filter((n) => n > 0)
      : []
    if (!state.started) {
      state.started = true
      if (currentId) state.lastCurrentId = currentId
      // 第一次看到会话时备选席已经有英雄：中途才接入，摆放时间未知，按已可换处理
      for (const id of benchIds) state.bench.set(id, 0)
      return getState()
    }
    if (currentId) {
      const prev = state.lastCurrentId
      if (prev && currentId !== prev) markOwnSwap(t, currentId)
      state.lastCurrentId = currentId
    }
    const next = new Map()
    for (const id of benchIds) {
      if (state.bench.has(id)) next.set(id, state.bench.get(id))
      else next.set(id, t)
    }
    state.bench = next
    if (state.pending && !next.has(state.pending.championId)) state.pending = null
    return getState()
  }

  function noteOwnSwap(value, championId) {
    markOwnSwap(atOf(value), championId)
    return getState()
  }

  function deadlineFor(championId) {
    const id = Number(championId) || 0
    const placedAt = state.bench.get(id) || 0
    const base = Math.max(state.ownSwapAt || 0, placedAt)
    return base + cooldownMs - leadMs
  }

  function requestSwap(championId, value) {
    const id = Number(championId) || 0
    if (!id) return { immediate: true, deadline: 0 }
    const t = atOf(value)
    const deadline = deadlineFor(id)
    if (t >= deadline) {
      state.pending = null
      return { immediate: true, deadline }
    }
    state.pending = { championId: id, requestedAt: t, deadline }
    return { immediate: false, deadline, pending: { ...state.pending } }
  }

  function due(value) {
    if (!state.pending) return null
    const t = atOf(value)
    if (t < state.pending.deadline) return null
    return { ...state.pending }
  }

  function cancel() {
    state.pending = null
    return true
  }

  return { reset, observe, noteOwnSwap, deadlineFor, requestSwap, due, cancel, getState }
}

module.exports = {
  BENCH_COOLDOWN_MS,
  DISGUISE_LEAD_MS,
  OWN_SWAP_DEDUPE_MS,
  createBenchDisguiseTracker,
}
