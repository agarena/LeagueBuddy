'use strict'

// 大乱斗备选席「卡英雄」状态机：
// 1) 观察本地当前英雄变化；用户在两个英雄之间快速来回切换（3 秒内来回 4 次，两个英雄各点两次）时自动进入卡英雄状态。
// 2) 卡英雄期间不停在这两个英雄之间来回换（对方拿不到被卡住的那个），最后几秒（默认 2 秒）不再来回换，
//    落回「最终锁定」的英雄。
// 纯状态机，不直接发 LCU 请求：由 client-service 每轮把当前英雄与可换列表喂进来。

const DEFAULT_FINAL_LOCK_MS = 2000
const DETECT_SWITCH_COUNT = 4
const DETECT_WINDOW_MS = 3000
const MAX_SWITCH_GAP_MS = 3000
const AUTO_SWAP_TTL_MS = 5000
const SWAP_RETRY_MS = 350

function createBenchHoldTracker(options = {}) {
  const now = typeof options.now === 'function' ? options.now : Date.now
  const finalLockMs = Number.isFinite(Number(options.finalLockMs)) ? Math.max(0, Number(options.finalLockMs)) : DEFAULT_FINAL_LOCK_MS
  const detectCount = Number.isInteger(options.detectCount) && options.detectCount >= 2 ? options.detectCount : DETECT_SWITCH_COUNT
  const detectWindowMs = Number.isFinite(Number(options.detectWindowMs)) ? Number(options.detectWindowMs) : DETECT_WINDOW_MS

  function fresh() {
    return {
      lastCurrentId: 0,
      switches: [],
      hold: null,
      autoTarget: 0,
      autoTargetAt: 0,
      pendingSwap: 0,
      pendingSwapAt: 0,
    }
  }

  let state = fresh()

  function reset() {
    state = fresh()
  }

  function getState() {
    const hold = state.hold
    if (!hold) {
      return { active: false, pair: [], finalId: 0, denyId: 0, locked: false, autoSwaps: 0, startedAt: 0, lastSwapAt: 0 }
    }
    return {
      active: true,
      pair: [...hold.pair],
      finalId: hold.finalId,
      denyId: hold.denyId,
      locked: !!hold.locked,
      autoSwaps: hold.autoSwaps,
      startedAt: hold.startedAt,
      lastSwapAt: hold.lastSwapAt || 0,
    }
  }

  function pruneSwitches(at) {
    state.switches = state.switches.filter((sw) => at - sw.at <= detectWindowMs)
  }

  function maybeDetect() {
    const list = state.switches
    if (list.length < detectCount) return
    const recent = list.slice(-detectCount)
    const first = recent[0]
    const pair = [first.from, first.to]
    if (!pair[0] || !pair[1] || pair[0] === pair[1]) return
    for (let index = 0; index < recent.length; index += 1) {
      const sw = recent[index]
      if (!pair.includes(sw.from) || !pair.includes(sw.to) || sw.from === sw.to) return
      if (index > 0) {
        const prev = recent[index - 1]
        if (sw.from !== prev.to) return
        if (sw.at - prev.at > MAX_SWITCH_GAP_MS) return
      }
    }
    if (recent[recent.length - 1].at - first.at > detectWindowMs) return
    // 最终锁定 = 开始来回切换前手上的英雄；被卡住的是备选席上的另一个
    const finalId = first.from
    const denyId = first.to
    state.hold = {
      pair: [finalId, denyId],
      finalId,
      denyId,
      startedAt: first.at,
      autoSwaps: 0,
      locked: false,
      lastSwapAt: 0,
    }
    state.switches = []
  }

  function observe(input = {}) {
    const currentId = Number(input.currentId) || 0
    const at = Number.isFinite(Number(input.at)) ? Number(input.at) : now()
    if (!currentId) return getState()
    const prev = state.lastCurrentId
    state.lastCurrentId = currentId
    if (!prev || prev === currentId) return getState()

    const autoFresh = state.autoTarget === currentId && at - state.autoTargetAt <= AUTO_SWAP_TTL_MS
    if (autoFresh) {
      state.autoTarget = 0
      state.autoTargetAt = 0
      if (state.pendingSwap === currentId) state.pendingSwap = 0
      if (state.hold) {
        state.hold.autoSwaps += 1
        state.hold.lastSwapAt = at
      }
      return getState()
    }

    state.autoTarget = 0
    state.autoTargetAt = 0
    if (state.pendingSwap) state.pendingSwap = 0
    const sw = { from: prev, to: currentId, at }
    state.switches.push(sw)
    pruneSwitches(at)
    if (state.hold) {
      // 用户手动切到了这对之外的英雄：退出卡英雄
      if (!state.hold.pair.includes(currentId)) state.hold = null
      return getState()
    }
    maybeDetect()
    return getState()
  }

  function noteAutoSwap(targetId, at) {
    const id = Number(targetId) || 0
    if (!id) return
    state.autoTarget = id
    state.autoTargetAt = Number.isFinite(Number(at)) ? Number(at) : now()
  }

  function noteAutoSwapFailed(targetId) {
    const id = Number(targetId) || 0
    if (state.autoTarget === id) {
      state.autoTarget = 0
      state.autoTargetAt = 0
    }
    if (state.pendingSwap === id) state.pendingSwap = 0
  }

  function setFinal(championId) {
    const id = Number(championId) || 0
    if (!state.hold || !state.hold.pair.includes(id)) return false
    state.hold.finalId = id
    state.hold.denyId = id === state.hold.pair[0] ? state.hold.pair[1] : state.hold.pair[0]
    state.hold.locked = false
    return true
  }

  function cancel() {
    state.hold = null
    state.switches = []
    return true
  }

  function decideSwap(want, current, pickable, at, lockMs) {
    if (!want || want === current) return { active: true, swapTo: 0 }
    if (Array.isArray(pickable) && !pickable.map(Number).includes(want)) {
      return { active: true, swapTo: 0 }
    }
    const last = state.hold && state.hold.lastRequest
    if (last && last.target === want && at - last.at < Math.min(SWAP_RETRY_MS, Math.max(120, lockMs / 4))) {
      return { active: true, swapTo: 0 }
    }
    if (state.hold) state.hold.lastRequest = { target: want, at }
    state.pendingSwap = want
    state.pendingSwapAt = at
    return { active: true, swapTo: want }
  }

  // 快轮询调用：根据当前英雄、倒计时阶段/剩余时间与可换列表，给出本轮要换的目标
  function plan(input = {}) {
    const hold = state.hold
    if (!hold) return { active: false, swapTo: 0 }
    const current = Number(input.currentId) || 0
    if (!current) return { active: true, swapTo: 0 }
    if (!hold.pair.includes(current)) {
      state.hold = null
      return { active: false, swapTo: 0 }
    }
    const at = Number.isFinite(Number(input.at)) ? Number(input.at) : now()
    const lockMs = Number.isFinite(Number(input.finalLockMs)) ? Math.max(0, Number(input.finalLockMs)) : finalLockMs
    const timerPhase = String(input.timerPhase || '')
    const hasRemaining = input.remainingMs != null && Number.isFinite(Number(input.remainingMs))
    const remainingMs = hasRemaining ? Math.max(0, Number(input.remainingMs)) : null
    const inFinal = timerPhase
      ? (timerPhase === 'FINALIZATION' && remainingMs != null && remainingMs <= lockMs)
      : (remainingMs != null && remainingMs <= lockMs)
    if (inFinal) {
      if (current === hold.finalId) {
        hold.locked = true
        return { active: true, swapTo: 0, locked: true, finishing: true }
      }
      hold.locked = false
      return { ...decideSwap(hold.finalId, current, input.pickable, at, remainingMs), finishing: true }
    }
    hold.locked = false
    const want = current === hold.finalId ? hold.denyId : hold.finalId
    return decideSwap(want, current, input.pickable, at, remainingMs == null ? 1000 : Math.max(400, remainingMs))
  }

  return { observe, plan, noteAutoSwap, noteAutoSwapFailed, setFinal, cancel, reset, getState }
}

module.exports = {
  DEFAULT_FINAL_LOCK_MS,
  DETECT_SWITCH_COUNT,
  DETECT_WINDOW_MS,
  MAX_SWITCH_GAP_MS,
  SWAP_RETRY_MS,
  createBenchHoldTracker,
}
