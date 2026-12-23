'use strict'

const PLAY_AGAIN_DELAYS = Object.freeze({
  WaitingForStats: 10000,
  PreEndOfGame: 3250,
  EndOfGame: 1575,
})

function playAgainDelayFor(phase) {
  return Number.isFinite(PLAY_AGAIN_DELAYS[phase]) ? PLAY_AGAIN_DELAYS[phase] : 0
}

function readyCheckDecision({ readyCheck, settings, acceptedKey = null } = {}) {
  if (!settings || !settings.automation || !settings.automation.autoAccept) return null
  if (!readyCheck || typeof readyCheck !== 'object') return null
  const state = String(readyCheck.state || '')
  if (state !== 'InProgress') return null
  const response = readyCheck.playerResponse
  if (response && response !== 'None' && response !== 'Pending') return null
  const key = String(readyCheck.id || readyCheck.declinerId || readyCheck.startedAt || `${state}:${response || ''}`)
  if (acceptedKey === key) return null
  const delaySec = Math.max(0, Math.min(30, Number(settings.automation.autoAcceptDelaySec) || 0))
  if (delaySec > 0) return { action: 'accept', key, delayMs: Math.round(delaySec * 1000) }
  return { action: 'accept', key }
}

function isLobbyLeader(lobby) {
  if (!lobby || typeof lobby !== 'object') return false
  if (typeof lobby.isLeader === 'boolean') return lobby.isLeader
  if (lobby.gameConfig && typeof lobby.gameConfig.isLeader === 'boolean') return lobby.gameConfig.isLeader
  const localMember = Array.isArray(lobby.members)
    ? lobby.members.find((member) => member && (member.isLeader || member.isLocalPlayer))
    : null
  if (localMember && typeof localMember.isLeader === 'boolean') return localMember.isLeader
  return false
}

// 准备确认是否由本人手动拒绝（playerResponse 为 Declined，或 declinerIds 包含自己）
function readyCheckDeclinedBySelf({ readyCheck, selfSummonerId = 0 } = {}) {
  if (!readyCheck || typeof readyCheck !== 'object') return false
  if (String(readyCheck.playerResponse || '') === 'Declined') return true
  const ids = Array.isArray(readyCheck.declinerIds) ? readyCheck.declinerIds : []
  const selfId = Number(selfSummonerId) || 0
  return selfId > 0 && ids.some((id) => Number(id) === selfId)
}

function autoStartDecision({ phase, lobby, settings, searching = false, startedLobbyKey = null, paused = false } = {}) {
  if (!settings || !settings.automation || !settings.automation.autoStartMatchmaking) return null
  if (phase !== 'Lobby') return null
  if (searching) return null
  if (paused) return null
  if (!lobby || typeof lobby !== 'object') return null
  if (!isLobbyLeader(lobby)) return null
  if (lobby.canStartActivity !== true) return null
  const key = String(lobby.partyId || lobby.lobbyId || lobby.id || 'lobby')
  if (startedLobbyKey === key) return null
  return { action: 'search', key }
}

function playAgainDecision({ phase, settings, gameKey, handledGameKey = null } = {}) {
  if (!settings || !settings.automation || !settings.automation.autoReturnToLobby) return null
  const delayMs = playAgainDelayFor(phase)
  if (!delayMs) return null
  if (!gameKey || handledGameKey === gameKey) return null
  return { action: 'play-again', delayMs, key: gameKey }
}

// 断线重连（照 Akari auto-gameflow：Reconnect 阶段等待 10 秒后 POST /lol-gameflow/v1/reconnect）
const RECONNECT_DELAY_MS = 10000

function reconnectDecision({ phase, settings, handledKey = null, phaseKey = '' } = {}) {
  if (!settings || !settings.automation || !settings.automation.autoReconnect) return null
  if (phase !== 'Reconnect') return null
  const key = String(phaseKey || 'reconnect')
  if (handledKey === key) return null
  return { action: 'reconnect', delayMs: RECONNECT_DELAY_MS, key }
}

// 结算前任务庆祝动画：PreEndOfGame 的 currentSequenceEvent 为 missions-celebration 时直接完成跳过
const MISSION_SEQUENCE_NAME = 'missions-celebration'

function preEndMissionDecision({ seq, handledKey = null } = {}) {
  if (!seq || typeof seq !== 'object') return null
  const name = String(seq.name || seq.eventName || seq.sequenceEventName || '')
  if (name !== MISSION_SEQUENCE_NAME) return null
  const key = `${name}|${seq.id != null ? seq.id : ''}|${seq.startTime != null ? seq.startTime : ''}|${seq.counter != null ? seq.counter : ''}`
  if (handledKey === key) return null
  return { action: 'complete-mission', name, key }
}

module.exports = {
  PLAY_AGAIN_DELAYS,
  RECONNECT_DELAY_MS,
  MISSION_SEQUENCE_NAME,
  playAgainDelayFor,
  readyCheckDecision,
  readyCheckDeclinedBySelf,
  isLobbyLeader,
  autoStartDecision,
  playAgainDecision,
  reconnectDecision,
  preEndMissionDecision,
}
