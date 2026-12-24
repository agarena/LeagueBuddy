'use strict'

const { roleKeyForPosition } = require('./champ-select')

function clampDelay(value, fallback = 0) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(60000, Math.max(0, Math.round(n)))
}

// 对齐 LeagueAkari 倒计时校准：max(0, min(配置延迟, 目标时间点 - 已过时间, 剩余时间))
function computeCalibratedDelayMs({ configuredDelayMs = 0, targetOffsetMs = 0, elapsedMs = 0, remainingMs = 0 } = {}) {
  const configured = Math.max(0, Number(configuredDelayMs) || 0)
  const target = Number(targetOffsetMs) || 0
  const elapsed = Number(elapsedMs) || 0
  const remaining = Math.max(0, Number(remainingMs) || 0)
  return Math.max(0, Math.min(configured, target - elapsed, remaining))
}

function timerSnapshot(timer, now) {
  if (!timer) return { remainingMs: 0, elapsedMs: 0, totalMs: 0 }
  const adjusted = Number(timer.adjustedTimeLeftInPhase) || 0
  const internalNow = Number(timer.internalNowInEpochMs) || 0
  const total = Number(timer.totalTimeInPhase) || 0
  const drift = internalNow > 0 ? Math.max(0, Number(now) - internalNow) : 0
  const remainingMs = Math.max(0, adjusted - drift)
  const totalMs = Math.max(total, remainingMs)
  return { remainingMs, elapsedMs: Math.max(0, totalMs - remainingMs), totalMs }
}

function analyzeActions(session) {
  const groups = Array.isArray(session && session.actions) ? session.actions : []
  const flat = []
  for (const group of groups) {
    if (Array.isArray(group)) flat.push(...group.filter(Boolean))
  }
  const currentGroup = groups.find((group) => Array.isArray(group) && group.some((a) => a && !a.completed)) || []
  const isPickingNow = currentGroup.some((a) => a && a.type === 'pick' && a.isInProgress && !a.completed)
  const isBanningNow = currentGroup.some((a) => a && a.type === 'ban' && a.isInProgress && !a.completed)
  const firstUnfinishedPick = flat.find((a) => a && a.type === 'pick' && !a.completed) || null
  const timerPhase = String((session && session.timer && session.timer.phase) || '')
  // 客户端在 PLANNING 阶段仍会把第一个 ban 标成 isInProgress，必须以真实阶段为准，不能自动禁用/锁定
  const isPlanningPhase = !!session && (
    timerPhase === 'PLANNING' ||
    session.isPlanningPhase === true ||
    (!isPickingNow && !isBanningNow && !!firstUnfinishedPick)
  )
  const localCellId = Number(session && session.localPlayerCellId)
  const localGroupActions = currentGroup.filter((a) => a && Number(a.actorCellId) === localCellId)
  const localAction = isPlanningPhase
    ? null
    : (localGroupActions.find((a) => a.isInProgress && !a.completed) ||
      localGroupActions.find((a) => !a.completed) || null)
  return {
    currentGroup,
    flat,
    isPickingNow,
    isBanningNow,
    isPlanningPhase,
    firstUnfinishedPick,
    localCellId,
    localAction,
    localActionInProgress: !!(localAction && localAction.isInProgress && !localAction.completed),
  }
}

function pickDesiredChampion(session, config) {
  const localCellId = Number(session && session.localPlayerCellId)
  const self = (Array.isArray(session && session.myTeam) ? session.myTeam : [])
    .find((member) => Number(member.cellId) === localCellId) || null
  const roleKey = roleKeyForPosition(self && self.assignedPosition)
  const picks = config && config.picks ? config.picks : {}
  const roleList = Array.isArray(picks[roleKey]) ? picks[roleKey] : []
  const fallbackList = Array.isArray(picks.all) ? picks.all : []
  const taken = new Set()
  for (const group of Array.isArray(session && session.actions) ? session.actions : []) {
    for (const action of Array.isArray(group) ? group : []) {
      if (!action || Number(action.actorCellId) === localCellId) continue
      const id = Number(action.championId) || 0
      if (id > 0 && (action.completed || action.isInProgress)) taken.add(id)
    }
  }
  const pickCandidates = [...roleList, ...fallbackList].map(Number).filter((id) => id > 0)
  const pickChampion = pickCandidates.find((id) => !taken.has(id)) || 0
  const banCandidates = (config && Array.isArray(config.bans) ? config.bans : []).map(Number).filter((id) => id > 0)
  const banChampion = banCandidates.find((id) => !taken.has(id)) || 0
  return { roleKey, pickChampion, banChampion, self }
}

function planAutoPickBan({ session, config, now = Date.now(), lastRequest = null } = {}) {
  if (!config || !config.enabled) return null
  const info = analyzeActions(session)
  const desired = pickDesiredChampion(session, config)
  const mode = config.mode || 'just-show'

  // 1) 选人意向：规划阶段（或非选/禁阶段）提前亮出想玩的英雄
  if (info.isPlanningPhase && desired.pickChampion > 0) {
    const intentAction = info.localCellId != null
      ? info.flat.find((a) => a.type === 'pick' && Number(a.actorCellId) === info.localCellId && !a.completed)
      : null
    if (intentAction) {
      const already = Number(intentAction.championId) === desired.pickChampion ||
        Number(intentAction.championPickIntent) === desired.pickChampion
      if (!already && lastRequest !== `${intentAction.id}:pick-intent:${desired.pickChampion}`) {
        return {
          actionId: intentAction.id,
          kind: 'pick-intent',
          body: { championId: desired.pickChampion },
          key: `${intentAction.id}:pick-intent:${desired.pickChampion}`,
        }
      }
    }
    return null
  }

  const action = info.localAction
  if (!action || !action.isInProgress || action.completed) return null
  const timer = timerSnapshot(session.timer, now)
  const configuredDelayMs = clampDelay(action.type === 'ban' ? config.banDelayMs : config.pickDelayMs, 0)

  if (action.type === 'pick' && desired.pickChampion > 0) {
    if (mode === 'just-show') {
      const showKey = `${action.id}:show-pick:${desired.pickChampion}`
      if ((Number(action.championId) !== desired.pickChampion || action.completed) && lastRequest !== showKey) {
        return {
          actionId: action.id,
          kind: 'show-pick',
          body: { championId: desired.pickChampion, completed: false },
          key: showKey,
        }
      }
      return null
    }
    const alreadyShown = Number(action.championId) === desired.pickChampion
    if (mode === 'lock-in-immediately') {
      const key = `${action.id}:complete-pick:${desired.pickChampion}`
      if (lastRequest === key) return null
      return {
        actionId: action.id,
        kind: 'complete-pick',
        body: { championId: desired.pickChampion, completed: true },
        key,
        delayMs: 0,
      }
    }
    if (!alreadyShown) {
      const showKey = `${action.id}:show-pick:${desired.pickChampion}`
      if (lastRequest === showKey) return null
      return {
        actionId: action.id,
        kind: 'show-pick',
        body: { championId: desired.pickChampion, completed: false },
        key: showKey,
        delayMs: 0,
      }
    }
    const delayMs = computeCalibratedDelayMs({
      configuredDelayMs,
      targetOffsetMs: configuredDelayMs,
      elapsedMs: 0,
      remainingMs: timer.remainingMs,
    })
    if (delayMs <= 0) {
      const key = `${action.id}:complete-pick:${desired.pickChampion}`
      if (lastRequest === key) return null
      return {
        actionId: action.id,
        kind: 'complete-pick',
        body: { championId: desired.pickChampion, completed: true },
        key,
        delayMs: 0,
      }
    }
    return {
      actionId: action.id,
      kind: 'wait-then-complete-pick',
      body: { championId: desired.pickChampion, completed: true },
      key: `${action.id}:complete-pick:${desired.pickChampion}`,
      delayMs,
    }
  }

  if (action.type === 'ban' && desired.banChampion > 0) {
    if (mode === 'just-show') {
      const showKey = `${action.id}:show-ban:${desired.banChampion}`
      if ((Number(action.championId) !== desired.banChampion || action.completed) && lastRequest !== showKey) {
        return {
          actionId: action.id,
          kind: 'show-ban',
          body: { championId: desired.banChampion, completed: false },
          key: showKey,
        }
      }
      return null
    }
    const alreadyShown = Number(action.championId) === desired.banChampion
    if (mode === 'lock-in-immediately') {
      const key = `${action.id}:complete-ban:${desired.banChampion}`
      if (lastRequest === key) return null
      return {
        actionId: action.id,
        kind: 'complete-ban',
        body: { championId: desired.banChampion, completed: true },
        key,
        delayMs: 0,
      }
    }
    if (!alreadyShown) {
      const showKey = `${action.id}:show-ban:${desired.banChampion}`
      if (lastRequest === showKey) return null
      return {
        actionId: action.id,
        kind: 'show-ban',
        body: { championId: desired.banChampion, completed: false },
        key: showKey,
        delayMs: 0,
      }
    }
    const delayMs = computeCalibratedDelayMs({
      configuredDelayMs,
      targetOffsetMs: configuredDelayMs,
      elapsedMs: 0,
      remainingMs: timer.remainingMs,
    })
    if (delayMs <= 0) {
      const key = `${action.id}:complete-ban:${desired.banChampion}`
      if (lastRequest === key) return null
      return {
        actionId: action.id,
        kind: 'complete-ban',
        body: { championId: desired.banChampion, completed: true },
        key,
        delayMs: 0,
      }
    }
    return {
      actionId: action.id,
      kind: 'wait-then-complete-ban',
      body: { championId: desired.banChampion, completed: true },
      key: `${action.id}:complete-ban:${desired.banChampion}`,
      delayMs,
    }
  }
  return null
}

module.exports = {
  computeCalibratedDelayMs,
  timerSnapshot,
  analyzeActions,
  pickDesiredChampion,
  planAutoPickBan,
}
