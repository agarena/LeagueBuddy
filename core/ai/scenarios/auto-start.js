'use strict'

// 自动开局场景（A3-2）：按 userdata/ai/coach-rules.json 的 autoStart 配置，
// 把房间成员加入、确认对局出现、回到大厅三类事件映射为已预授权的写能力调用。
// 只负责判断与调用注入的 execute，不直接访问 LCU；所有异常在内部吞掉，不抛到主流程。

const DEFAULT_CONFIG = Object.freeze({
  enabled: false,
  friendIds: [],
  restartOnDecline: true,
})

const DEDUPE_MS = 2000

const RULE_FRIEND_JOINED = 'auto-start.friend-joined'
const RULE_READY_ACCEPT = 'auto-start.ready-accept'
const RULE_RESTART_AFTER_DECLINE = 'auto-start.restart-after-decline'

const RESTART_REASONS = new Set(['ready-check-declined', 'matchmaking-cancelled', 'other'])
const FRIEND_ID_FIELDS = ['friendId', 'summonerId', 'puuid']

function errorText(error) {
  return (error && error.message) || String(error || '未知错误')
}

function normalizeConfig(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const ids = Array.isArray(source.friendIds) ? source.friendIds : []
  const friendIds = []
  for (const id of ids) {
    if (id == null) continue
    const value = String(id)
    if (value && !friendIds.includes(value)) friendIds.push(value)
  }
  return {
    enabled: source.enabled === true,
    friendIds,
    restartOnDecline: source.restartOnDecline !== false,
  }
}

function friendIdSet(friendIds) {
  return new Set(friendIds)
}

function matchFriend(facts, friendIds) {
  if (!facts || typeof facts !== 'object') return false
  if (!friendIds.length) return false
  const ids = friendIdSet(friendIds)
  for (const field of FRIEND_ID_FIELDS) {
    const value = facts[field]
    if (value == null || value === '') continue
    if (ids.has(String(value))) return true
  }
  return false
}

function displayName(facts) {
  const source = facts && typeof facts === 'object' ? facts : {}
  const name = source.name || source.gameName || source.friendId || source.puuid || source.summonerId
  return name == null || name === '' ? '好友' : String(name)
}

function createAutoStartScenario(options = {}) {
  const getConfig = typeof options.getConfig === 'function' ? options.getConfig : () => null
  const execute = typeof options.execute === 'function' ? options.execute : null
  const notify = typeof options.notify === 'function' ? options.notify : null
  const gate = options.gate || null
  const now = typeof options.now === 'function' ? options.now : Date.now

  const lastRunAt = new Map()
  let lastActionAt = null
  let lastRuleId = ''
  let lastError = ''
  let count = 0

  function currentTime() {
    try {
      const value = now()
      if (Number.isFinite(value)) return value
    } catch { /* 回退系统时间 */ }
    return Date.now()
  }

  function readConfig() {
    try {
      const raw = getConfig()
      const autoStart = raw && typeof raw === 'object' ? raw.autoStart : null
      return normalizeConfig(autoStart)
    } catch {
      return { ...DEFAULT_CONFIG, friendIds: [] }
    }
  }

  function say(message) {
    if (!notify) return
    try {
      notify(message)
    } catch { /* 通知失败不影响主流程 */ }
  }

  function writeAllowed() {
    if (!gate || typeof gate.isWriteAllowed !== 'function') return true
    try {
      return gate.isWriteAllowed('write') === true
    } catch {
      return false
    }
  }

  function isDuplicate(ruleId, at) {
    const last = lastRunAt.get(ruleId)
    if (last != null && at - last < DEDUPE_MS) return true
    lastRunAt.set(ruleId, at)
    return false
  }

  function finalize(ruleId, label, name, result) {
    let ok = true
    let error = ''
    if (result && typeof result === 'object' && result.ok === false) {
      ok = false
      error = errorText(result.error || '操作失败')
    }
    if (ok) {
      lastError = ''
      if (label) say(label)
      return { ruleId, action: 'executed', ok: true }
    }
    lastError = error
    say(name ? `${name}，${error}` : error)
    return { ruleId, action: 'executed', ok: false, error }
  }

  function run(ruleId, capability, event, messages) {
    if (!execute) return { ruleId, action: 'skipped', reason: 'no-executor' }
    if (!writeAllowed()) {
      say('自动操作被拦截：请先打开 AI 写能力总开关，或当前处于一键停止状态')
      return { ruleId, action: 'blocked' }
    }
    const at = currentTime()
    if (isDuplicate(ruleId, at)) return { ruleId, action: 'skipped', reason: 'duplicate' }
    lastActionAt = at
    lastRuleId = ruleId
    count += 1
    let result
    try {
      result = execute(capability, {}, { ruleId, level: 'pre-authorized', event })
    } catch (error) {
      result = { ok: false, error: errorText(error) }
    }
    if (result && typeof result.then === 'function') {
      const context = { ruleId, label: messages && messages.ok, name: messages && messages.name }
      try {
        result.then(
          (resolved) => {
            try { finalize(context.ruleId, context.label, context.name, resolved) } catch { /* ignore */ }
          },
          (error) => {
            try { finalize(context.ruleId, context.label, context.name, { ok: false, error: errorText(error) }) } catch { /* ignore */ }
          }
        )
      } catch { /* ignore */ }
      return { ruleId, action: 'executed', pending: true }
    }
    return finalize(ruleId, messages && messages.ok, messages && messages.name, result)
  }

  function handleMemberJoined(config, event, facts) {
    if (!matchFriend(facts, config.friendIds)) return { action: 'ignored', reason: 'not-friend' }
    const name = displayName(facts)
    return run(RULE_FRIEND_JOINED, 'lobby.startMatchmaking', event, {
      ok: `${name}进房，已开始匹配`,
      name: `${name}进房，自动开始匹配失败`,
    })
  }

  function handleReadyCheckShown(config, event) {
    return run(RULE_READY_ACCEPT, 'ready.accept', event, {
      ok: '已自动接受对局',
      name: '自动接受对局失败',
    })
  }

  function handleReturnedToLobby(config, event, facts) {
    if (!config.restartOnDecline) return { action: 'ignored', reason: 'restart-disabled' }
    const reason = facts && facts.reason != null ? String(facts.reason) : ''
    if (!RESTART_REASONS.has(reason)) return { action: 'ignored', reason: 'reason' }
    return run(RULE_RESTART_AFTER_DECLINE, 'lobby.startMatchmaking', event, {
      ok: '已自动重新开始匹配',
      name: '自动重新开始匹配失败',
    })
  }

  function dispatch(event) {
    if (!event || typeof event !== 'object') return { action: 'ignored', reason: 'invalid-event' }
    const type = typeof event.type === 'string' ? event.type : ''
    if (!type) return { action: 'ignored', reason: 'invalid-event' }
    const config = readConfig()
    if (!config.enabled) return { action: 'ignored', reason: 'disabled' }
    const facts = event.facts && typeof event.facts === 'object' ? event.facts : {}
    if (type === 'room.member_joined') return handleMemberJoined(config, event, facts)
    if (type === 'lobby.ready_check_shown') return handleReadyCheckShown(config, event)
    if (type === 'lobby.returned_to_lobby') return handleReturnedToLobby(config, event, facts)
    return { action: 'ignored', reason: 'unhandled-type' }
  }

  function onEvent(event) {
    try {
      return dispatch(event)
    } catch (error) {
      lastError = errorText(error)
      return { action: 'error', error: lastError }
    }
  }

  function getState() {
    const config = readConfig()
    return {
      enabled: config.enabled,
      lastActionAt,
      lastRuleId,
      lastError,
      count,
    }
  }

  return { onEvent, getState }
}

module.exports = {
  createAutoStartScenario,
  DEFAULT_CONFIG,
  DEDUPE_MS,
  RULE_FRIEND_JOINED,
  RULE_READY_ACCEPT,
  RULE_RESTART_AFTER_DECLINE,
  RESTART_REASONS,
}
