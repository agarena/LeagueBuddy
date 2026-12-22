'use strict'

// 客户端页面（房间 / 匹配 / BP / 结算）的纯数据整理与 LCU 请求规划。
// 只做数据规整，不发请求；electron/client-service.js 负责连接 LCU 并调用这里。

const { parseChampSelectState } = require('../in-game/champ-select')

const MODE_GROUPS = Object.freeze([
  { key: 'sr', name: '召唤师峡谷', en: "SUMMONER'S RIFT", badge: '5v5', desc: '五人一队，在核心竞技模式中战胜对手并摧毁敌方水晶枢纽。' },
  { key: 'aram', name: '极地大乱斗', en: 'ARAM', badge: '5v5', desc: '随机英雄，单线团战，节奏更快。' },
  { key: 'arena', name: '斗魂竞技场', en: 'ARENA', badge: '2v2v2v2', desc: '双人小队多轮对决，用强化符文搭配出最强组合。' },
  { key: 'tft', name: '云顶之弈', en: 'TEAMFIGHT TACTICS', badge: '8 人', desc: '招兵买马、组合羁绊，最后站着的人获胜。' },
])

// 常用模式的展示资料（真实开放情况以客户端 /lol-game-queues/v1/queues 返回为准）
const QUEUE_META = {
  430: { key: 'blind', name: '自选模式', mode: '召唤师峡谷 · 5v5 · 匹配', detail: '双方同时选择英雄，互相看不见对方阵容', group: 'sr', maxParty: 5, estimate: '约 1:10' },
  480: { key: 'swift', name: '快速模式', mode: '召唤师峡谷 · 5v5 · 匹配', detail: '节奏更快，约 20 分钟一局，开局前预设英雄与分路', group: 'sr', maxParty: 5, estimate: '约 1:00' },
  490: { key: 'quick', name: '快速游戏', mode: '召唤师峡谷 · 5v5 · 匹配', detail: '开局前预设英雄与分路，跳过选人阶段', group: 'sr', maxParty: 5, estimate: '约 1:00' },
  400: { key: 'normal', name: '匹配模式（征召）', mode: '召唤师峡谷 · 5v5 · 匹配', detail: '带禁用与轮选的人机/匹配征召模式', group: 'sr', maxParty: 5, estimate: '约 1:20' },
  420: { key: 'solo', name: '排位赛 单排/双排', mode: '召唤师峡谷 · 5v5 · 竞技', detail: '单人或双人排队，最多 2 人', group: 'sr', maxParty: 2, estimate: '约 2:10' },
  440: { key: 'flex', name: '排位赛 灵活排位', mode: '召唤师峡谷 · 5v5 · 排位', detail: '与 1–5 名好友组队（不能 4 人），按段位匹配', group: 'sr', maxParty: 5, estimate: '约 1:40' },
  450: { key: 'aram', name: '极地大乱斗', mode: '嚎哭深渊 · 5v5 · 娱乐', detail: '随机英雄，单线团战', group: 'aram', maxParty: 5, estimate: '约 0:50' },
  2400: { key: 'hx-aram', name: '海克斯大乱斗', mode: '嚎哭深渊 · 5v5 · 娱乐', detail: '极地大乱斗 + 海克斯强化符文', group: 'aram', maxParty: 5, estimate: '约 0:50' },
  1700: { key: 'arena', name: '斗魂竞技场', mode: '斗魂竞技场 · 2v2v2v2 · 轮换', detail: '双人小队多轮对决，强化符文搭配', group: 'arena', maxParty: 2, estimate: '约 1:30' },
  1090: { key: 'tft-normal', name: '云顶之弈（匹配）', mode: '云顶之弈 · 8 人 · 匹配', detail: '8 人各自为战，不计算排位胜点', group: 'tft', maxParty: 8, estimate: '约 0:40' },
  1100: { key: 'tft-ranked', name: '云顶之弈（排位）', mode: '云顶之弈 · 8 人 · 排位', detail: '8 人各自为战，计算排位胜点', group: 'tft', maxParty: 8, estimate: '约 0:40' },
}
const QUEUE_ORDER = [430, 480, 490, 400, 420, 440, 450, 2400, 1700, 1090, 1100]
const FALLBACK_QUEUE_IDS = [430, 480, 420, 440, 450, 1700, 1090, 1100]

function catalogEntry(queueId, extra = {}) {
  const meta = QUEUE_META[queueId]
  return {
    key: meta.key,
    queueId,
    name: meta.name,
    mode: meta.mode,
    detail: meta.detail,
    group: meta.group,
    maxParty: meta.maxParty,
    estimate: meta.estimate,
    available: true,
    curated: true,
    ...extra,
  }
}

function fallbackQueues() {
  return FALLBACK_QUEUE_IDS.map((id) => catalogEntry(id))
}

function availabilityOk(value) {
  const text = String(value == null ? 'Available' : value).trim()
  if (!text) return true
  return /^(available|upcoming)$/i.test(text)
}

function groupForRawQueue(raw) {
  const gameMode = String((raw && raw.gameMode) || '').toUpperCase()
  const mapId = Number(raw && raw.mapId) || 0
  const type = String((raw && (raw.type || raw.queueType)) || '').toUpperCase()
  if (/BOT|TUTORIAL|PRACTICETOOL|CLASH/i.test(`${gameMode} ${type}`)) return ''
  if (gameMode === 'TFT' || mapId === 22) return 'tft'
  if (gameMode === 'CHERRY' || mapId === 30) return 'arena'
  if (gameMode === 'ARAM' || mapId === 12) return 'aram'
  if (gameMode === 'CLASSIC' && mapId === 11) return 'sr'
  return ''
}

function buildQueueCatalog(rawList) {
  const rawItems = Array.isArray(rawList) ? rawList : []
  if (!rawItems.length) return fallbackQueues()
  const byId = new Map()
  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') continue
    const id = Number(raw.id != null ? raw.id : raw.queueId) || 0
    if (!id || byId.has(id)) continue
    byId.set(id, raw)
  }
  const curated = QUEUE_ORDER.map((id) => {
    const raw = byId.get(id) || null
    const available = raw ? availabilityOk(raw.queueAvailability || raw.availability) : false
    const meta = QUEUE_META[id]
    const name = meta.name
    return catalogEntry(id, {
      available,
      name,
      detail: available ? meta.detail : `${meta.detail}（当前客户端暂未开放）`,
    })
  })
  const extras = []
  const curatedIds = new Set(QUEUE_ORDER)
  for (const [id, raw] of byId) {
    if (curatedIds.has(id)) continue
    const group = groupForRawQueue(raw)
    if (!group) continue
    if (!availabilityOk(raw.queueAvailability || raw.availability)) continue
    const groupMeta = MODE_GROUPS.find((g) => g.key === group)
    const sizes = Array.isArray(raw.allowablePremadeSizes) ? raw.allowablePremadeSizes.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0) : []
    const maxParty = sizes.length ? Math.max(...sizes) : (group === 'tft' ? 8 : group === 'arena' ? 2 : 5)
    let name = String(raw.name || raw.shortName || '').trim()
    if (!name || /^(game_queues_|lol_)/i.test(name)) name = `队列 ${id}`
    extras.push({
      key: `q-${id}`,
      queueId: id,
      name,
      mode: `${groupMeta ? groupMeta.name : ''} · ${maxParty} 人`,
      detail: String(raw.description || '').trim() || '客户端当前开放的限时 / 轮换模式',
      group,
      maxParty,
      estimate: '',
      available: true,
      curated: false,
    })
  }
  extras.sort((a, b) => a.queueId - b.queueId)
  return curated.concat(extras)
}

let activeCatalog = null

function setQueueCatalog(list) {
  activeCatalog = Array.isArray(list) && list.length ? list.map((item) => ({ ...item })) : null
  return activeCatalog || fallbackQueues()
}

function resetQueueCatalog() {
  activeCatalog = null
}

function getQueueCatalog() {
  return activeCatalog || fallbackQueues()
}

const QUEUES = fallbackQueues()

function queueByKey(key) {
  const target = String(key || '')
  return getQueueCatalog().find((item) => item.key === target) || null
}

function queueById(id) {
  const target = Number(id) || 0
  if (!target) return null
  return getQueueCatalog().find((item) => Number(item.queueId) === target) || null
}

function queueNameOf(id) {
  const hit = queueById(id)
  return hit ? hit.name : (id ? `队列 ${id}` : '')
}

function describeLcuError(code, fallback) {
  const text = String(code || '').trim()
  if (/^INVALID_LOBBY$/i.test(text)) return '客户端当前不支持这个模式或房间设置，请先选一个显示为可用的模式'
  if (/^NOT_LOBBY_LEADER$/i.test(text)) return '只有房主可以开始匹配或切换模式'
  if (/^RPC_ERROR$/i.test(text)) return fallback || '客户端暂时无法完成这个操作，请稍后再试'
  return fallback || text || '操作失败'
}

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
      const queue = (p.queueId != null && queueById(p.queueId)) || queueByKey(p.queueKey)
      const queueId = Number(p.queueId) || (queue ? Number(queue.queueId) : 0) || 0
      if (!queueId) return { error: '未知的排队模式' }
      if (queue && queue.available === false) return { error: '这个模式当前客户端暂未开放，请换一个可用的模式' }
      return { requests: [{ method: 'POST', path: '/lol-lobby/v2/lobby', body: { queueId } }] }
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
  MODE_GROUPS,
  QUEUE_META,
  STAGE_BY_PHASE,
  buildQueueCatalog,
  fallbackQueues,
  setQueueCatalog,
  resetQueueCatalog,
  getQueueCatalog,
  queueByKey,
  queueById,
  queueNameOf,
  describeLcuError,
  stageForPhase,
  normalizeLobby,
  normalizeFriends,
  normalizeReadyCheck,
  normalizeSearch,
  readyTimerMs,
  buildChampSelectView,
  planAction,
}
