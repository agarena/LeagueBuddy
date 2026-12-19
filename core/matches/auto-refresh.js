'use strict'

// 对局结束自动刷新：监听 LCU 阶段变化，进入结算阶段或回到大厅/匹配时触发一次增量同步。
// 阶段判定与调度拆成纯逻辑，方便单测；同步失败不抛出到事件回调，冷却时间从成功同步开始计算。

const IN_GAME_PHASES = new Set([
  'GameStart',
  'InProgress',
  'Reconnect',
  'WaitingForStats',
  'PreEndOfGame',
  'EndOfGame'
])

const END_PHASES = new Set(['WaitingForStats', 'PreEndOfGame', 'EndOfGame'])

function createPhaseTracker() {
  let last = null
  return {
    get last() {
      return last
    },
    push(phase) {
      const next = phase == null ? null : String(phase)
      const prev = last
      last = next
      let trigger = null
      if (prev && next && prev !== next) {
        if (IN_GAME_PHASES.has(prev) && !IN_GAME_PHASES.has(next)) {
          trigger = END_PHASES.has(prev) ? 'returned-after-end' : 'returned-to-lobby'
        } else if ((prev === 'InProgress' || prev === 'Reconnect' || prev === 'GameStart') && END_PHASES.has(next)) {
          trigger = 'end-of-game'
        }
      }
      return { prev, phase: next, trigger }
    },
    reset() {
      last = null
    }
  }
}

function createAutoRefreshController(options = {}) {
  const sync = options.sync
  const emit = typeof options.emit === 'function' ? options.emit : () => {}
  const now = options.now || Date.now
  const debounceMs = Number.isFinite(options.debounceMs) ? options.debounceMs : 1500
  const minIntervalMs = Number.isFinite(options.minIntervalMs) ? options.minIntervalMs : 15000
  const schedule = options.setTimeout || ((fn, ms) => setTimeout(fn, ms))
  const cancel = options.clearTimeout || ((id) => clearTimeout(id))
  const tracker = createPhaseTracker()

  let timer = null
  let running = false
  let lastSyncAt = 0
  let reason = ''

  async function runSync() {
    timer = null
    if (running) return { skipped: 'busy' }
    if (lastSyncAt && now() - lastSyncAt < minIntervalMs) {
      emit({ stage: 'auto-sync-skip', reason, skipReason: 'cooldown', at: now() })
      return { skipped: 'cooldown' }
    }
    running = true
    const startedAt = now()
    emit({ stage: 'auto-sync-start', reason, at: startedAt })
    try {
      const result = await sync({ reason, auto: true })
      lastSyncAt = now()
      emit({ stage: 'auto-sync-done', reason, result, at: lastSyncAt })
      return { ok: true, result }
    } catch (error) {
      if (error && (error.code === 'SYNC_BUSY' || /正在进行中/.test(String(error.message || '')))) {
        emit({ stage: 'auto-sync-skip', reason, skipReason: 'busy', at: now() })
        return { skipped: 'busy' }
      }
      emit({
        stage: 'auto-sync-error',
        reason,
        error: (error && error.message) || String(error),
        code: (error && error.code) || 'ERROR',
        at: now()
      })
      return { ok: false, error }
    } finally {
      running = false
    }
  }

  function scheduleSync(nextReason = 'manual') {
    reason = nextReason
    if (timer != null) return false
    timer = schedule(runSync, debounceMs)
    return true
  }

  return {
    handlePhase(phase) {
      const change = tracker.push(phase)
      if (change.trigger) scheduleSync(change.trigger)
      return change
    },
    scheduleSync,
    dispose() {
      if (timer != null) {
        cancel(timer)
        timer = null
      }
    },
    get lastPhase() {
      return tracker.last
    },
    get running() {
      return running
    },
    get lastSyncAt() {
      return lastSyncAt
    }
  }
}

module.exports = {
  IN_GAME_PHASES,
  END_PHASES,
  createPhaseTracker,
  createAutoRefreshController
}
