'use strict'

const { isLobbyLeader } = require('./lobby-automation')

const CAPSULE_PHASES = Object.freeze(['Lobby', 'Matchmaking', 'ReadyCheck', 'ChampSelect'])
const IN_GAME_PHASES = Object.freeze(['GameStart', 'InProgress', 'Reconnect'])

const PHASE_LABELS = Object.freeze({
  None: '未连接',
  Lobby: '大厅',
  Matchmaking: '匹配中',
  ReadyCheck: '等待接受',
  ChampSelect: '英雄选择',
  GameStart: '进入对局',
  InProgress: '对局中',
  Reconnect: '重新连接',
  WaitingForStats: '结算中',
  PreEndOfGame: '结算中',
  EndOfGame: '结算',
})

const ROLE_LABELS = Object.freeze({
  top: '上路',
  jungle: '打野',
  mid: '中路',
  bottom: '下路',
  utility: '辅助',
})

const MODE_LABELS = Object.freeze({
  'just-show': '只展示',
  'show-and-lock-in': '展示并锁定',
  'lock-in-immediately': '立即锁定',
})

function phaseLabel(phase) {
  return PHASE_LABELS[phase] || (phase ? String(phase) : '未连接')
}

function isCapsulePhase(phase) {
  return CAPSULE_PHASES.includes(phase) || IN_GAME_PHASES.includes(phase)
}

function isInGamePhase(phase) {
  return IN_GAME_PHASES.includes(phase)
}

function remainingSeconds(timer, now = Date.now()) {
  if (!timer) return 0
  const adjusted = Number(timer.adjustedTimeLeftInPhase) || 0
  const internalNow = Number(timer.internalNowInEpochMs) || 0
  const drift = internalNow > 0 ? Math.max(0, Number(now) - internalNow) : 0
  return Math.max(0, Math.ceil((adjusted - drift) / 1000))
}

function championLabel(id, names) {
  const key = String(Number(id) || 0)
  if (names && names.names && names.names[key]) return names.names[key]
  if (names && names[key]) return names[key]
  return Number(id) > 0 ? `英雄 ${id}` : ''
}

function pickBanSummary(settings, names) {
  const config = (settings && settings.autoPickBan) || {}
  const picks = config.picks || {}
  const pickRows = []
  for (const role of ['top', 'jungle', 'mid', 'bottom', 'utility']) {
    const list = Array.isArray(picks[role]) ? picks[role].map((id) => championLabel(id, names)).filter(Boolean) : []
    if (list.length) pickRows.push({ role, roleLabel: ROLE_LABELS[role], champions: list })
  }
  const bans = Array.isArray(config.bans) ? config.bans.map((id) => championLabel(id, names)).filter(Boolean) : []
  return {
    enabled: !!config.enabled,
    mode: config.mode || 'just-show',
    modeLabel: MODE_LABELS[config.mode] || MODE_LABELS['just-show'],
    picks: pickRows,
    bans,
  }
}

function buildCapsuleState({
  phase = '',
  connected = true,
  readyCheck = null,
  lobby = null,
  searching = false,
  settings = {},
  timer = null,
  sideLabel = '',
  queueSec = 0,
  inGame = null,
  names = null,
  now = Date.now(),
} = {}) {
  const automation = (settings && settings.automation) || {}
  const inProgress = !!(readyCheck && typeof readyCheck === 'object' && String(readyCheck.state || '') === 'InProgress')
  const response = readyCheck && readyCheck.playerResponse
  const pendingAccept = inProgress && (!response || response === 'None' || response === 'Pending')
  const leader = isLobbyLeader(lobby)
  const canStart = !!(lobby && typeof lobby === 'object' && lobby.canStartActivity === true)
  const inGamePhase = isInGamePhase(phase)
  const cs = (settings && settings.champSelect) || {}
  const visible = !!connected && isCapsulePhase(phase) && (!inGamePhase || cs.inGameCapsule !== false)
  return {
    connected: !!connected,
    phase: phase || '',
    phaseLabel: phaseLabel(phase),
    visible,
    countdownSec: phase === 'ChampSelect' ? remainingSeconds(timer, now) : 0,
    sideLabel: phase === 'ChampSelect' ? sideLabel || '' : '',
    queueSec: phase === 'Matchmaking' || phase === 'ReadyCheck' ? Math.max(0, Math.round(Number(queueSec) || 0)) : 0,
    inGame: inGamePhase ? inGame : null,
    readyCheckPending: pendingAccept,
    autoAccept: {
      enabled: !!automation.autoAccept,
      pending: pendingAccept,
    },
    autoStart: {
      enabled: !!automation.autoStartMatchmaking,
      leader,
      canStart,
      searching: !!searching,
    },
    pickBan: pickBanSummary(settings, names),
    updatedAt: now,
  }
}

module.exports = {
  CAPSULE_PHASES,
  IN_GAME_PHASES,
  PHASE_LABELS,
  ROLE_LABELS,
  MODE_LABELS,
  phaseLabel,
  isCapsulePhase,
  isInGamePhase,
  remainingSeconds,
  championLabel,
  pickBanSummary,
  buildCapsuleState,
}
