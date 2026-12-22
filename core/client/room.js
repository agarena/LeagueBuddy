'use strict'

// 客户端页面（房间 / 匹配 / BP / 结算）的纯数据整理与 LCU 请求规划。
// 只做数据规整，不发请求；electron/client-service.js 负责连接 LCU 并调用这里。

const { parseChampSelectState } = require('../in-game/champ-select')

const QUEUES = Object.freeze([
  {
    key: 'flex',
    queueId: 440,
    name: '灵活组排',
    mode: '召唤师峡谷 · 5v5 · 排位',
    detail: '与 1–5 名好友组队，按段位匹配',
    maxParty: 5,
    estimate: '约 1:40',
  },
  {
    key: 'solo',
    queueId: 420,
    name: '单双排',
    mode: '召唤师峡谷 · 5v5 · 竞技',
    detail: '单人或双人排队，最多 2 人',
    maxParty: 2,
    estimate: '约 2:10',
  },
  {
    key: 'normal',
    queueId: 400,
    name: '匹配模式',
    mode: '召唤师峡谷 · 5v5 · 匹配',
    detail: '轻松组队，不计算排位胜点',
    maxParty: 5,
    estimate: '约 1:20',
  },
  {
    key: 'aram',
    queueId: 450,
    name: '极地大乱斗',
    mode: '嚎哭深渊 · 5v5 · 娱乐',
    detail: '随机英雄，快速开团',
    maxParty: 5,
    estimate: '约 0:50',
  },
])

const QUEUE_BY_KEY = new Map(QUEUES.map((item) => [item.key, item]))
const QUEUE_BY_ID = new Map(QUEUES.map((item) => [item.queueId, item]))

const ROLE_ORDER = { top: 0, jungle: 1, mid: 2, bottom: 3, utility: 4 }

const STAGE_BY_PHASE = Object.freeze({
  Lobby: 'lobby',
  Matchmaking: 'searching',
  ReadyCheck: 'found',
  ChampSelect: 'bp',
  GameStart: 'ingame',
  InProgress: 'ingame',
  Reconnect: 'ingame',
  WaitingForStats: 'result',
  PreEndOfGame: 'result',
  EndOfGame: 'result',
})

function queueByKey(key) {
  return QUEUE_BY_KEY.get(String(key || '')) || null
}

function queueById(id) {
  return QUEUE_BY_ID.get(Number(id)) || null
}

function queueNameOf(id) {
  const hit = queueById(id)
  return hit ? hit.name : (id ? `队列 ${id}` : '')
}

function stageForPhase(phase) {
  return STAGE_BY_PHASE[String(phase || '')] || 'lobby'
}

function memberName(raw) {
  if (!raw || typeof raw !== 'object') return ''
  if (raw.gameName && raw.tagLine) return `${raw.gameName}#${raw.tagLine}`
  if (raw.gameName) return String(raw.gameName)
  if (raw.displayName) return String(raw.displayName)
  if (raw.summonerName) return String(raw.summonerName)
  return ''
}

function normalizeLobbyMember(raw, self = {}) {
  if (!raw || typeof raw !== 'object') return null
  const summonerId = Number(raw.summonerId != null ? raw.summonerId : raw.id) || null
  const puuid = raw.puuid ? String(raw.puuid) : ''
  const selfSummonerId = Number(self.selfSummonerId) || 0
  const selfPuuid = self.selfPuuid ? String(self.selfPuuid) : ''
  const isSelf = raw.isLocalPlayer === true ||
    (selfSummonerId > 0 && summonerId === selfSummonerId) ||
    (!!selfPuuid && puuid === selfPuuid)
  const position = String(raw.firstPositionPreference || '').toLowerCase()
  return {
    summonerId,
    puuid,
    name: memberName(raw),
    gameName: raw.gameName ? String(raw.gameName) : '',
    tagLine: raw.tagLine ? String(raw.tagLine) : '',
    level: Number(raw.summonerLevel) || null,
    iconId: Number(raw.summonerIconId) || 0,
    isSelf,
    isLeader: raw.isLeader === true || raw.isOwner === true,
    ready: raw.ready !== false,
    allowedStartActivity: raw.allowedStartActivity !== false,
    teamId: Number(raw.teamId) || 0,
    position,
  }
}

function normalizeLobby(raw, self = {}) {
  if (!raw || typeof raw !== 'object' || raw.errorCode) return { exists: false }
  const config = raw.gameConfig && typeof raw.gameConfig === 'object' ? raw.gameConfig : {}
  const queueId = Number(config.queueId || raw.queueId) || 0
  const queue = queueById(queueId)
  const localRaw = raw.localMember && typeof raw.localMember === 'object' ? raw.localMember : null
  const memberRows = Array.isArray(raw.members) && raw.members.length ? raw.members : (localRaw ? [localRaw] : [])
  const members = []
  const seen = new Set()
  for (const row of memberRows) {
    const member = normalizeLobbyMember(row, self)
    if (!member) continue
    const key = member.puuid || `sid:${member.summonerId || ''}`
    if (seen.has(key)) continue
    seen.add(key)
    members.push(member)
  }
  if (localRaw) {
    const local = normalizeLobbyMember(localRaw, self)
    if (local) {
      const key = local.puuid || `sid:${local.summonerId || ''}`
      if (!seen.has(key)) members.unshift({ ...local, isSelf: true })
    }
  }
  members.sort((a, b) => Number(b.isLeader) - Number(a.isLeader) || Number(b.isSelf) - Number(a.isSelf))
  const localMember = members.find((m) => m.isSelf) || null
  const isLeader = raw.isLeader === true || config.isLeader === true || !!(localMember && localMember.isLeader)
  const invitations = (Array.isArray(raw.invitations) ? raw.invitations : [])
    .filter((row) => row && typeof row === 'object')
    .map((row) => ({
      invitationId: String(row.invitationId || ''),
      toSummonerId: Number(row.toSummonerId) || null,
      toSummonerName: String(row.toSummonerName || ''),
      state: String(row.state || ''),
    }))
  return {
    exists: true,
    lobbyId: String(raw.lobbyId || raw.partyId || ''),
    partyId: String(raw.partyId || ''),
    queueId,
    queueKey: queue ? queue.key : '',
    queueName: queue ? queue.name : queueNameOf(queueId),
    isCustom: config.isCustom === true,
    gameMode: String(config.gameMode || ''),
    maxLobbySize: Number(config.maxLobbySize) || (queue ? queue.maxParty : 5),
    isLeader,
    canStartActivity: raw.canStartActivity === true && (isLeader || (localMember ? localMember.allowedStartActivity : false)),
    localReady: localMember ? localMember.ready !== false : false,
    members,
    invitations,
  }
}

function normalizeFriends(list) {
  const out = []
  const seen = new Set()
  for (const raw of Array.isArray(list) ? list : []) {
    if (!raw || typeof raw !== 'object') continue
    const summonerId = Number(raw.summonerId != null ? raw.summonerId : raw.id) || null
    const puuid = raw.puuid ? String(raw.puuid) : ''
    if (!summonerId && !puuid) continue
    const key = puuid || `sid:${summonerId}`
    if (seen.has(key)) continue
    seen.add(key)
    let gameName = String(raw.gameName || '').trim()
    let tagLine = String(raw.tagLine || '').trim()
    const displayName = String(raw.displayName || raw.name || '').trim()
    if (!gameName && displayName) {
      const hash = displayName.lastIndexOf('#')
      if (hash > 0) {
        gameName = displayName.slice(0, hash).trim()
        tagLine = tagLine || displayName.slice(hash + 1).trim()
      } else {
        gameName = displayName
      }
    }
    const availability = String(raw.availability || 'offline').toLowerCase()
    const lol = raw.lol && typeof raw.lol === 'object' ? raw.lol : {}
    const online = availability !== 'offline' && availability !== 'mobile' ? true : availability === 'mobile'
    out.push({
      summonerId,
      puuid,
      gameName,
      tagLine,
      name: gameName ? (tagLine ? `${gameName}#${tagLine}` : gameName) : (displayName || `好友 ${summonerId || ''}`),
      availability,
      online,
      inGame: lol.gameStatus === 'inGame' || availability === 'dnd' || availability === 'away',
      status: String(lol.gameStatus || ''),
      iconId: Number(raw.icon) || 0,
      groupName: String(raw.groupName || raw.displayGroupName || ''),
    })
  }
  out.sort((a, b) => Number(b.online) - Number(a.online))
  return out
}

function readyTimerMs(rawTimer) {
  const value = Number(rawTimer)
  if (!Number.isFinite(value) || value <= 0) return 0
  // 客户端不同版本分别返回秒（约 10 以内）或毫秒
  return value > 60 ? value : value * 1000
}

function normalizeReadyCheck(raw, phase, now = Date.now()) {
  const active = phase === 'ReadyCheck'
  if (!active) {
    return { active: false, state: '', playerResponse: 'None', accepted: false, declined: false, deadlineAt: 0, declinerIds: [] }
  }
  const data = raw && typeof raw === 'object' ? raw : {}
  const response = String(data.playerResponse || 'None')
  const timerMs = readyTimerMs(data.timer)
  return {
    active: true,
    state: String(data.state || 'InProgress'),
    playerResponse: response,
    accepted: response === 'Accepted',
    declined: response === 'Declined',
    deadlineAt: now + (timerMs > 0 ? timerMs : 10000),
    declinerIds: Array.isArray(data.declinerIds) ? data.declinerIds.map((n) => Number(n) || 0).filter(Boolean) : [],
  }
}

function normalizeSearch(searchRaw, phase) {
  const state = typeof searchRaw === 'string'
    ? searchRaw
    : (searchRaw && typeof searchRaw === 'object' ? String(searchRaw.searchState || searchRaw.state || '') : '')
  return {
    searching: phase === 'Matchmaking',
    state,
  }
}

function sortTeamByRole(team) {
  return (Array.isArray(team) ? team : []).slice().sort((a, b) => {
    const ra = ROLE_ORDER[a.roleKey] != null ? ROLE_ORDER[a.roleKey] : 9
    const rb = ROLE_ORDER[b.roleKey] != null ? ROLE_ORDER[b.roleKey] : 9
    return ra - rb || (Number(a.cellId) || 0) - (Number(b.cellId) || 0)
  })
}

function cleanChampionIds(list) {
  const out = []
  for (const raw of Array.isArray(list) ? list : []) {
    const id = Number(raw) || 0
    if (id > 0) out.push(id)
  }
  return out
}

function buildChampSelectView({ session, gameflow, selfPuuid = '', phase = 'ChampSelect' } = {}) {
  const base = parseChampSelectState({ session, gameflow, phase: phase || 'ChampSelect', selfPuuid })
  if (!base || !base.active) return null
  const localCellId = Number(session.localPlayerCellId)
  const teamCellIds = new Set((base.myTeam || []).map((m) => Number(m.cellId)))
  const actions = []
  const groups = Array.isArray(session.actions) ? session.actions : []
  for (const group of groups) {
    const list = Array.isArray(group) ? group : [group]
    for (const action of list) {
      if (!action || typeof action !== 'object') continue
      const actorCellId = Number(action.actorCellId)
      const rawType = String(action.type || action.kind || 'pick').toLowerCase()
      const type = rawType === 'ban' ? 'ban' : 'pick'
      const championId = Number(action.championId) || 0
      const completed = action.completed === true
      const isInProgress = action.isInProgress === true
      if (!Number.isFinite(actorCellId)) continue
      actions.push({
        id: Number(action.id),
        actorCellId,
        type,
        championId,
        completed,
        isInProgress,
        isAlly: teamCellIds.has(actorCellId),
        isLocal: Number.isFinite(localCellId) && actorCellId === localCellId,
      })
    }
  }
  const currentAction = actions.find((a) => a.isInProgress) || null
  const localAction = actions.find((a) => a.isLocal && a.isInProgress) || null
  const bansRaw = session.bans && typeof session.bans === 'object' ? session.bans : {}
  const timerRaw = session.timer && typeof session.timer === 'object' ? session.timer : {}
  const timer = base.timer ? {
    ...base.timer,
    phase: String(timerRaw.phase || ''),
  } : null
  const myTeam = sortTeamByRole(base.myTeam).map((m) => ({
    ...m,
    isActing: !!currentAction && Number(currentAction.actorCellId) === Number(m.cellId),
  }))
  const theirTeam = (base.theirTeam || []).map((m) => ({
    ...m,
    isActing: !!currentAction && Number(currentAction.actorCellId) === Number(m.cellId),
  }))
  const localMember = myTeam.find((m) => m.isSelf) || null
  const chatRoom = String(session.chatRoomName || session.chatRoomId || '')
  return {
    active: true,
    queueId: base.queueId,
    gameMode: base.gameMode,
    side: base.side,
    sideLabel: base.sideLabel,
    localCellId: Number.isFinite(localCellId) ? localCellId : null,
    myTeam,
    theirTeam,
    localMember,
    bans: {
      myTeam: cleanChampionIds(bansRaw.myTeamBans),
      theirTeam: cleanChampionIds(bansRaw.theirTeamBans),
    },
    actions,
    currentAction,
    localAction,
    turn: currentAction ? {
      active: true,
      type: currentAction.type,
      side: currentAction.isAlly ? 'ally' : 'enemy',
      actorCellId: currentAction.actorCellId,
      isLocal: !!localAction,
      championId: currentAction.championId,
    } : { active: false, type: '', side: '', actorCellId: null, isLocal: false, championId: 0 },
    timer: timer ? {
      phase: timer.phase,
      leftMs: Math.max(0, Number(timer.adjustedTimeLeftInPhase) || 0),
      totalMs: Math.max(0, Number(timer.totalTimeInPhase) || 0),
      isInfinite: !!timer.isInfinite,
    } : null,
    chatRoom,
    isAram: base.queueId === 450 || base.gameMode === 'ARAM' || base.gameMode === 'KIWI',
  }
}

function planAction(payload) {
  const p = payload && typeof payload === 'object' ? payload : {}
  const type = String(p.type || '')
  switch (type) {
    case 'lobby:create': {
      const queue = queueByKey(p.queueKey) || queueById(p.queueId)
      if (!queue) return { error: '未知的排队模式' }
      return { requests: [{ method: 'POST', path: '/lol-lobby/v2/lobby', body: { queueId: queue.queueId } }] }
    }
    case 'lobby:leave':
      return { requests: [{ method: 'DELETE', path: '/lol-lobby/v2/lobby' }] }
    case 'lobby:invite': {
      const summonerId = Number(p.summonerId) || 0
      if (!summonerId) return { error: '缺少好友编号' }
      return { requests: [{ method: 'POST', path: '/lol-lobby/v2/lobby/invitations', body: [{ toSummonerId: summonerId }] }] }
    }
    case 'lobby:ready':
      return { requests: [{ method: 'POST', path: '/lol-lobby/v2/lobby/members/localMember/ready', body: { ready: p.ready !== false } }] }
    case 'queue:start':
      return { requests: [{ method: 'POST', path: '/lol-lobby/v2/lobby/matchmaking/search' }] }
    case 'queue:cancel':
      return { requests: [{ method: 'DELETE', path: '/lol-lobby/v2/lobby/matchmaking/search' }] }
    case 'ready:accept':
      return { requests: [{ method: 'POST', path: '/lol-matchmaking/v1/ready-check/accept' }] }
    case 'ready:decline':
      return { requests: [{ method: 'POST', path: '/lol-matchmaking/v1/ready-check/decline' }] }
    case 'playAgain':
      return { requests: [{ method: 'POST', path: '/lol-lobby/v2/play-again' }] }
    case 'champSelect:hover': {
      const actionId = Number(p.actionId) || 0
      const championId = Number(p.championId) || 0
      if (!actionId || !championId) return { error: '缺少选人或英雄信息' }
      return { requests: [{ method: 'PATCH', path: `/lol-champ-select/v1/session/actions/${actionId}`, body: { championId } }] }
    }
    case 'champSelect:commit': {
      const actionId = Number(p.actionId) || 0
      const championId = Number(p.championId) || 0
      if (!actionId || !championId) return { error: '缺少选人或英雄信息' }
      return {
        requests: [
          { method: 'PATCH', path: `/lol-champ-select/v1/session/actions/${actionId}`, body: { championId } },
          { method: 'POST', path: `/lol-champ-select/v1/session/actions/${actionId}/complete`, body: {} },
        ],
      }
    }
    case 'champSelect:exit':
      return { requests: [{ method: 'DELETE', path: '/lol-lobby/v2/lobby' }] }
    default:
      return { error: '不支持的操作' }
  }
}

module.exports = {
  QUEUES,
  STAGE_BY_PHASE,
  queueByKey,
  queueById,
  queueNameOf,
  stageForPhase,
  normalizeLobby,
  normalizeFriends,
  normalizeReadyCheck,
  normalizeSearch,
  readyTimerMs,
  buildChampSelectView,
  planAction,
}
