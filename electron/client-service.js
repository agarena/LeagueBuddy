'use strict'

// 主窗口「客户端」页面的数据服务：监听 LCU 阶段事件并整理房间 / 匹配 / BP / 结算状态，
// 同时提供页面按钮对应的 LCU 操作（建房、邀请、准备、排队、接受对局、选人禁用等）。

const fs = require('node:fs')
const path = require('node:path')
const { lcuRequest } = require('../core/lcu/api')
const connection = require('../core/lcu/connection')
const { createLcuWatch, DEFAULT_SUBSCRIPTIONS } = require('../core/in-game/lcu-watch')
const { createBenchHoldTracker } = require('../core/client/bench-hold')
const { createBenchDisguiseTracker, DISGUISE_LEAD_MS } = require('../core/client/bench-disguise')
const { getAutoStartPause, clearAutoStartPause } = require('../core/in-game/auto-start-pause')
const { createEventEmitter } = require('../core/ai/event-log')
const { readyCheckDeclinedBySelf } = require('../core/in-game/lobby-automation')
const {
  MODE_GROUPS,
  getQueueCatalog,
  setQueueCatalog,
  queueCatalogFromClient,
  resetQueueCatalog,
  describeLcuError,
  normalizeCustomGames,
  normalizeChampChat,
  stageForPhase,
  normalizeLobby,
  normalizeFriends,
  normalizeReadyCheck,
  normalizeSearch,
  buildChampSelectView,
  customQueuesFromClient,
  setCustomQueues,
  getCustomQueues,
  CUSTOM_PRESETS,
  autoCreatePlanForLastGame,
  botFillPlan,
  planAction,
} = require('../core/client/room')

const FRIENDS_TTL_MS = 5 * 1000
const QUEUE_CATALOG_TTL_MS = 5 * 60 * 1000
// 模式目录单独在后台读取：这个接口一次返回几百个队列，客户端繁忙时要好几秒，不能卡住状态刷新
const QUEUE_CATALOG_TIMEOUT_MS = 15 * 1000
const QUEUE_CATALOG_RETRY_MS = 20 * 1000
const SUMMONER_TTL_MS = 60 * 1000
const ACTIVE_PHASES = new Set(['Lobby', 'Matchmaking', 'ReadyCheck', 'ChampSelect'])
const RETURN_TO_LOBBY_PHASES = new Set(['Matchmaking', 'ReadyCheck', 'ChampSelect', 'GameStart', 'InProgress', 'Reconnect', 'WaitingForStats', 'PreEndOfGame', 'EndOfGame'])
const POST_GAME_PHASES = new Set(['GameStart', 'InProgress', 'Reconnect', 'WaitingForStats', 'PreEndOfGame', 'EndOfGame'])
// 进行时应急工具只在对应阶段生效，阶段不符时不发请求，避免无效调用把客户端留在异常状态
const EMERGENCY_TOOL_PHASES = {
  playAgain: { phases: ['WaitingForStats', 'PreEndOfGame', 'EndOfGame'], reason: '当前不在结算阶段，无法退出结算页面' },
  'lobby:leave': { phases: ['Lobby'], reason: '当前不在房间中，无法退出房间' },
  'champSelect:exit': { phases: ['ChampSelect'], reason: '当前不在选人阶段，无法退出选人' },
  'champSelect:dodge': { phases: ['ChampSelect'], reason: '当前不在选人阶段，无法选人秒退' },
}
const EVENT_SOURCE = 'client-service'

let championNames = null
function loadChampionNames() {
  if (championNames) return championNames
  championNames = {}
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'champion-names.json'), 'utf8'))
    if (raw && raw.names && typeof raw.names === 'object') championNames = raw.names
  } catch { /* 读不到英雄名表时留空，事件里只记 ID */ }
  return championNames
}

function championNameOf(id) {
  const key = String(Number(id) || 0)
  if (!key || key === '0') return ''
  return String(loadChampionNames()[key] || '')
}

// 操作失败日志里的请求体摘要：截断并隐藏房间密码
function bodySummary(body) {
  if (body == null) return ''
  try {
    const text = JSON.stringify(body).replace(/("(?:lobbyPassword|password)"\s*:\s*)"[^"]*"/g, '$1"***"')
    return ` 请求体=${text.length > 500 ? `${text.slice(0, 500)}…` : text}`
  } catch {
    return ''
  }
}

function createClientService(options = {}) {
  const request = options.request || lcuRequest
  const discover = options.discover || connection.discover
  const broadcast = typeof options.broadcast === 'function' ? options.broadcast : () => {}
  const now = typeof options.now === 'function' ? options.now : Date.now
  const log = typeof options.log === 'function' ? options.log : () => {}
  const getSettings = typeof options.getSettings === 'function' ? options.getSettings : null
  const eventLog = options.eventLog || options.aiEventLog || null
  const events = createEventEmitter({ eventLog, now })

  let stopped = true
  let ticking = false
  let pendingTick = false
  let tickTimer = null
  let heartbeatTimer = null
  let watch = null
  let ownsWatch = false

  let state = null
  let lastJson = ''
  let summonerCache = { at: 0, value: null }
  let friendsCache = { at: 0, value: [] }
  let lobbyCache = { at: 0, value: null }
  let searchStartedAt = 0
  let readyDeadlineAt = 0
  const benchHold = options.benchHoldTracker || createBenchHoldTracker({ now })
  let benchHoldSessionActive = false
  let benchHoldTimer = null
  let benchHoldBusy = false
  const benchDisguise = options.benchDisguiseTracker || createBenchDisguiseTracker({ now })
  let benchDisguiseTimer = null
  let benchDisguiseBusy = false
  let queueCatalogAt = 0
  let queueCatalogRetryAt = 0
  let queueCatalogTask = null
  let queueGeneration = 0
  let queueFailures = 0
  let lastQueueLogKey = ''
  // 模式目录的来源与最近一次读取结果：读不到客户端列表时页面必须能看出当前显示的是内置列表
  let queueStatus = { source: 'fallback', loading: false, error: '', status: 0, ms: 0, at: 0, rawCount: 0 }
  // 选人聊天的房间成员表：同一个房间 60 秒内不重复读取
  const CHAT_PARTICIPANTS_TTL_MS = 60 * 1000
  let chatPeopleCache = { room: '', at: 0, value: null }
  // 选人会话里没带聊天房间时，从会话列表里找；5 秒内不重复找
  const CHAT_ROOM_PROBE_MS = 5 * 1000
  let chatRoomProbe = { at: 0, room: '' }
  let autoCreateAttempted = false
  let autoCreateBusy = false
  // 自动建房开关上一轮的状态：从关闭拨到打开时重新给一次自动建房机会
  let autoCreateWasEnabled = (() => {
    try {
      const s = getSettings ? getSettings() : null
      return !!(s && s.automation && s.automation.autoCreateRoom === true)
    } catch {
      return false
    }
  })()

  async function lcu(conn, apiPath, reqOptions = {}) {
    try {
      const res = await request(conn, apiPath, { timeout: 4500, ...reqOptions })
      if (!res || res.status < 200 || res.status >= 300) return null
      return res.json
    } catch {
      return null
    }
  }

  // OP.GG 装备方案：按阿卡丽的方式写入客户端 Recommended 目录（LCU 的 item-sets POST 在国服返回 204 但不落盘）
  const OPGG_ITEM_SET_PREFIX = 'lbopgg-'
  let opggItemSetDir = ''
  function removeOpggItemSets(dir) {
    if (!dir) return 0
    let removed = 0
    try {
      if (!fs.existsSync(dir)) return 0
      for (const name of fs.readdirSync(dir)) {
        if (!name.startsWith(OPGG_ITEM_SET_PREFIX)) continue
        try {
          fs.unlinkSync(path.join(dir, name))
          removed += 1
        } catch { /* 单个文件删除失败不影响其余 */ }
      }
    } catch { /* 目录不可读时忽略 */ }
    return removed
  }
  function opggItemSetTargetDir(conn, installDir) {
    const region = String((conn && conn.region) || '').toUpperCase()
    const dir = region === 'TENCENT'
      ? path.join(installDir, '..', 'Game', 'Config', 'Global', 'Recommended')
      : path.join(installDir, 'Config', 'Global', 'Recommended')
    return path.resolve(dir)
  }

  function scheduleHeartbeat() {
    if (stopped || heartbeatTimer) return
    heartbeatTimer = setTimeout(() => {
      heartbeatTimer = null
      scheduleTick(0)
    }, 1000)
    if (heartbeatTimer && typeof heartbeatTimer.unref === 'function') heartbeatTimer.unref()
  }

  function scheduleTick(delay = 60) {
    if (stopped) return
    if (ticking) {
      pendingTick = true
      return
    }
    if (tickTimer) clearTimeout(tickTimer)
    tickTimer = setTimeout(() => {
      tickTimer = null
      tick().catch(() => {})
    }, Math.max(0, delay))
    if (tickTimer && typeof tickTimer.unref === 'function') tickTimer.unref()
  }

  // ---- AI 事件上报：只在状态前后变化时写事实，未注入 eventLog 时 emitter 自动跳过 ----
  let matchmakingStartedAt = 0
  let lastDeclineAt = 0
  let lockedCells = new Map()
  let lastTurnKey = ''

  function emitEvent(type, facts, meta = {}) {
    try {
      return events.emit(type, facts, { source: EVENT_SOURCE, ...meta })
    } catch {
      return null
    }
  }

  function memberKey(member) {
    if (!member) return ''
    return String(member.puuid || `sid:${member.summonerId || ''}`)
  }

  function selectCellKey(member, tag) {
    if (!member) return ''
    if (member.cellId != null) return `${tag}:${member.cellId}`
    if (member.puuid) return `${tag}:${member.puuid}`
    return ''
  }

  function readyCheckIdOf(readyCheck, ctx, at) {
    const raw = ctx && ctx.readyCheckRaw && typeof ctx.readyCheckRaw === 'object' ? ctx.readyCheckRaw : null
    const rawId = raw ? (raw.id != null ? raw.id : (raw.readyCheckId != null ? raw.readyCheckId : (raw.readyCheck && raw.readyCheck.id))) : ''
    if (rawId != null && rawId !== '') return String(rawId)
    if (ctx && ctx.readyCheckId) return String(ctx.readyCheckId)
    const deadline = Number(readyCheck && readyCheck.deadlineAt) || 0
    return deadline ? `deadline-${deadline}` : `ready-check-${at}`
  }

  function declineSignature(readyCheck) {
    if (!readyCheck || !readyCheck.active) return ''
    const ids = Array.isArray(readyCheck.declinerIds) ? readyCheck.declinerIds.filter((id) => Number(id) > 0) : []
    const declined = readyCheck.declined === true || String(readyCheck.playerResponse || '') === 'Declined'
    if (!declined && !ids.length) return ''
    return `${declined ? 'declined' : 'ids'}|${ids.join(',')}`
  }

  function resetEventTracking() {
    matchmakingStartedAt = 0
    lockedCells = new Map()
    lastTurnKey = ''
  }

  function trackStateEvents(before, next, ctx = {}) {
    const at = now()
    const prev = before && typeof before === 'object' ? before : {}
    const prevConnected = prev.connected === true
    const nextConnected = next && next.connected === true
    const prevPhase = String(prev.phase || '')
    const nextPhase = String(next && next.phase || '')

    if (!prevConnected && nextConnected) {
      const conn = ctx.conn || {}
      const summoner = (next && next.summoner) || {}
      emitEvent('connection.lcu_established', {
        at,
        port: Number(conn.port) || 0,
        source: String(conn.source || ''),
        summonerName: String(summoner.gameName || summoner.displayName || ''),
        summonerTag: String(summoner.tagLine || ''),
      })
    } else if (prevConnected && !nextConnected) {
      resetEventTracking()
      const facts = {
        at,
        reason: String(ctx.reason || '与英雄联盟客户端的连接已断开'),
        code: String(ctx.code || 'LCU_CONNECT_FAILED'),
      }
      if (typeof ctx.clientRunning === 'boolean') facts.clientRunning = ctx.clientRunning
      emitEvent('connection.lcu_lost', facts, { severity: 'warn' })
    }

    if (!nextConnected) return

    // 对局结束：清掉本局写进客户端的 OP.GG 装备方案文件（与阿卡丽一致）
    if (prevPhase !== 'EndOfGame' && nextPhase === 'EndOfGame' && opggItemSetDir) {
      removeOpggItemSets(opggItemSetDir)
      opggItemSetDir = ''
    }

    const prevLobby = prev.lobby && prev.lobby.exists ? prev.lobby : null
    const nextLobby = next.lobby && next.lobby.exists ? next.lobby : null
    const lobby = nextLobby || prevLobby || {}

    // 房间成员：只在同一个房间内比较，换房不报全员进出
    if (prevLobby && nextLobby) {
      const prevParty = String(prevLobby.partyId || prevLobby.lobbyId || '')
      const nextParty = String(nextLobby.partyId || nextLobby.lobbyId || '')
      if (!prevParty || !nextParty || prevParty === nextParty) {
        const partyId = nextParty || prevParty
        const prevMembers = new Map((Array.isArray(prevLobby.members) ? prevLobby.members : []).map((m) => [memberKey(m), m]))
        const nextMembers = new Map((Array.isArray(nextLobby.members) ? nextLobby.members : []).map((m) => [memberKey(m), m]))
        const memberCount = nextMembers.size
        for (const [key, member] of nextMembers) {
          if (!key || prevMembers.has(key)) continue
          emitEvent('room.member_joined', {
            at,
            summonerId: Number(member.summonerId) || 0,
            puuid: String(member.puuid || ''),
            name: String(member.name || ''),
            gameName: String(member.gameName || ''),
            tagLine: String(member.tagLine || ''),
            isLeader: member.isLeader === true,
            partyId,
            memberCount,
          })
        }
        for (const [key, member] of prevMembers) {
          if (!key || nextMembers.has(key)) continue
          emitEvent('room.member_left', {
            at,
            summonerId: Number(member.summonerId) || 0,
            puuid: String(member.puuid || ''),
            name: String(member.name || ''),
            partyId,
            memberCount,
          })
        }
      }
    }

    // 匹配开始 / 取消（匹配成功进入准备确认或选人算找到，不算取消）
    if (prevPhase !== 'Matchmaking' && nextPhase === 'Matchmaking') {
      matchmakingStartedAt = at
      emitEvent('lobby.matchmaking_started', {
        at,
        queueId: Number(lobby.queueId) || 0,
        queueName: String(lobby.queueName || ''),
        partyId: String(lobby.partyId || ''),
        memberCount: Array.isArray(lobby.members) ? lobby.members.length : 0,
      })
    } else if (prevPhase === 'Matchmaking' && nextPhase !== 'Matchmaking') {
      const found = nextPhase === 'ReadyCheck' || nextPhase === 'ChampSelect'
      if (!found) {
        const startedAt = matchmakingStartedAt || Number(next && next.search && next.search.startedAt) || 0
        emitEvent('lobby.matchmaking_cancelled', {
          at,
          queueId: Number(lobby.queueId) || 0,
          elapsedSec: startedAt ? Math.max(0, Math.round((at - startedAt) / 1000)) : 0,
        })
      }
      matchmakingStartedAt = 0
    }

    // 确认对局：出现 / 接受 / 拒绝
    const prevReady = prev.readyCheck && typeof prev.readyCheck === 'object' ? prev.readyCheck : {}
    const nextReady = next.readyCheck && typeof next.readyCheck === 'object' ? next.readyCheck : {}
    const readyId = readyCheckIdOf(nextReady, ctx, at)
    if (!prevReady.active && nextReady.active) {
      emitEvent('lobby.ready_check_shown', {
        at,
        readyCheckId: readyId,
        deadlineAt: Number(nextReady.deadlineAt) || 0,
        queueId: Number(lobby.queueId) || 0,
      })
    }
    if (nextReady.active && nextReady.accepted === true && prevReady.accepted !== true) {
      const raw = ctx.readyCheckRaw && typeof ctx.readyCheckRaw === 'object' ? ctx.readyCheckRaw : {}
      const acceptedRaw = raw.acceptedCount != null ? raw.acceptedCount : raw.numAccepted
      emitEvent('lobby.ready_check_accepted', {
        at,
        readyCheckId: readyId,
        bySelf: true,
        acceptedCount: Number.isFinite(Number(acceptedRaw)) ? Number(acceptedRaw) : 0,
      })
    }
    const prevDecline = declineSignature(prevReady)
    const nextDecline = declineSignature(nextReady)
    if (nextDecline && nextDecline !== prevDecline) {
      const ids = Array.isArray(nextReady.declinerIds) ? nextReady.declinerIds.filter((id) => Number(id) > 0) : []
      const selfSummonerId = Number((next.summoner && next.summoner.summonerId) || ctx.selfSummonerId) || 0
      const bySelf = readyCheckDeclinedBySelf({ readyCheck: nextReady, selfSummonerId })
      const declinerId = ids.length ? Number(ids[0]) : (bySelf ? selfSummonerId : 0)
      const member = nextLobby && Array.isArray(nextLobby.members)
        ? nextLobby.members.find((m) => m && Number(m.summonerId) === declinerId)
        : null
      lastDeclineAt = at
      emitEvent('lobby.ready_check_declined', {
        at,
        readyCheckId: readyId,
        bySelf,
        declinerSummonerId: declinerId,
        declinerName: member ? String(member.name || '') : (bySelf && next.summoner ? String(next.summoner.gameName || '') : ''),
      })
    }

    // 回到大厅：从匹配 / 准备确认 / 选人 / 对局返回
    if (nextPhase === 'Lobby' && prevPhase !== 'Lobby' && RETURN_TO_LOBBY_PHASES.has(prevPhase)) {
      let reason = 'other'
      if (prevPhase === 'Matchmaking') reason = 'matchmaking-cancelled'
      else if (prevPhase === 'ChampSelect') reason = 'dodge'
      else if (prevPhase === 'ReadyCheck') {
        const declined = declineSignature(prevReady) !== '' || (lastDeclineAt > 0 && at - lastDeclineAt <= 15000)
        reason = declined ? 'ready-check-declined' : 'other'
      } else if (POST_GAME_PHASES.has(prevPhase)) reason = 'post-game'
      emitEvent('lobby.returned_to_lobby', {
        at,
        queueId: Number(nextLobby && nextLobby.queueId) || Number(prevLobby && prevLobby.queueId) || 0,
        reason,
      })
      lastDeclineAt = 0
    }

    // 选人阶段：进入选人 / 轮到我 / 英雄锁定
    const prevSelect = prev.champSelect && prev.champSelect.active ? prev.champSelect : null
    const nextSelect = next.champSelect && next.champSelect.active ? next.champSelect : null
    if (!nextSelect) {
      lockedCells = new Map()
      lastTurnKey = ''
    } else {
      const myTeam = Array.isArray(nextSelect.myTeam) ? nextSelect.myTeam : []
      const theirTeam = Array.isArray(nextSelect.theirTeam) ? nextSelect.theirTeam : []
      const teamRows = [
        ...myTeam.map((member) => ({ member, tag: 'ally' })),
        ...theirTeam.map((member) => ({ member, tag: 'enemy' })),
      ]
      if (!prevSelect) {
        emitEvent('champSelect.started', {
          at,
          queueId: Number(nextSelect.queueId) || 0,
          gameMode: String(nextSelect.gameMode || ''),
          side: String(nextSelect.side || 'unknown'),
          localCellId: Number(nextSelect.localCellId) || 0,
          teamChampionIds: myTeam.map((member) => Number(member && member.championId) || 0).filter((id) => id > 0),
          enemyChampionIds: theirTeam.map((member) => Number(member && member.championId) || 0).filter((id) => id > 0),
          role: String((nextSelect.localMember && nextSelect.localMember.assignedPosition) || ''),
          summonerId: Number(next.summoner && next.summoner.summonerId) || 0,
        })
        lockedCells = new Map()
        lastTurnKey = ''
        // 中途接入（客户端已在选人）时把已锁定的格子记为基线，不补报「刚刚锁定」
        for (const row of teamRows) {
          if (row.member && row.member.isLocked && Number(row.member.championId) > 0) {
            const cellKey = selectCellKey(row.member, row.tag)
            if (cellKey) lockedCells.set(cellKey, Number(row.member.championId))
          }
        }
      }
      const localAction = nextSelect.localAction ||
        (Array.isArray(nextSelect.actions) ? nextSelect.actions.find((a) => a && a.isLocal && a.isInProgress) : null) || null
      const turnKey = localAction ? `${localAction.id}|${localAction.type}` : ''
      if (turnKey && turnKey !== lastTurnKey) {
        emitEvent('champSelect.my_turn', {
          at,
          actionId: Number(localAction.id) || 0,
          actionType: String(localAction.type || 'pick'),
          championId: Number(localAction.championId) || Number(nextSelect.currentChampion) || 0,
          remainingMs: Math.max(0, Number(nextSelect.timer && nextSelect.timer.leftMs) || 0),
          teamChampionIds: myTeam.map((member) => Number(member && member.championId) || 0).filter((id) => id > 0),
          enemyChampionIds: theirTeam.map((member) => Number(member && member.championId) || 0).filter((id) => id > 0),
          bannedIds: [
            ...((nextSelect.bans && nextSelect.bans.myTeam) || []),
            ...((nextSelect.bans && nextSelect.bans.theirTeam) || []),
          ].map((id) => Number(id) || 0).filter((id) => id > 0),
          role: String((nextSelect.localMember && nextSelect.localMember.assignedPosition) || ''),
          summonerId: Number(next.summoner && next.summoner.summonerId) || 0,
        })
      }
      lastTurnKey = turnKey
      const actions = Array.isArray(nextSelect.actions) ? nextSelect.actions : []
      for (const row of teamRows) {
        const member = row.member
        if (!member || !member.isLocked || !(Number(member.championId) > 0)) continue
        const cellKey = selectCellKey(member, row.tag)
        if (!cellKey || lockedCells.has(cellKey)) continue
        lockedCells.set(cellKey, Number(member.championId))
        const championId = Number(member.championId) || 0
        const action = actions.find((a) => a && a.type === 'pick' && a.completed &&
          Number(a.actorCellId) === Number(member.cellId) && Number(a.championId) === championId)
        emitEvent('champSelect.champion_locked', {
          at,
          actionId: Number(action && action.id) || 0,
          championId,
          championName: String(member.championName || championNameOf(championId) || ''),
          bySelf: member.isSelf === true,
        })
      }
    }
  }

  function publish(next, ctx) {
    const json = JSON.stringify(next)
    if (json === lastJson) {
      state = next
      return
    }
    try {
      trackStateEvents(state, next, ctx || {})
    } catch { /* 事件上报失败不影响状态发布 */ }
    state = next
    lastJson = json
    broadcast('client:state', next)
  }

  function disconnectedState() {
    return {
      connected: false,
      phase: '',
      stage: 'lobby',
      summoner: null,
      lobby: { exists: false },
      search: { searching: false, state: '', startedAt: 0 },
      readyCheck: { active: false, state: '', playerResponse: 'None', accepted: false, declined: false, deadlineAt: 0, declinerIds: [] },
      champSelect: null,
      chat: [],
      friends: [],
      queues: getQueueCatalog(),
      queueGroups: MODE_GROUPS,
      queueCatalog: { ...queueStatus },
      autoStartPause: null,
    }
  }

  function markDisconnected() {
    resetBenchHoldSession()
    summonerCache = { at: 0, value: null }
    lobbyCache = { at: 0, value: null }
    // 断开后模式目录作废：下次连上重新读取，进行中的读取结果不再采用
    queueGeneration += 1
    resetQueueCatalog()
    queueCatalogAt = 0
    queueCatalogRetryAt = 0
    queueStatus = { source: 'fallback', loading: false, error: '', status: 0, ms: 0, at: 0, rawCount: 0 }
  }

  function describeQueueFailure(res) {
    if (res && res.error === 'timeout') return `客户端 ${Math.round(QUEUE_CATALOG_TIMEOUT_MS / 1000)} 秒内没有响应`
    if (res && res.error) return `连接客户端失败（${res.error}）`
    return `客户端返回 HTTP ${res ? res.status : 0}`
  }

  // 在后台读取客户端模式目录，不阻塞状态刷新；读到的来源与失败原因写进状态并发布。
  // 返回进行中的任务，或者 null（缓存有效 / 还在重试间隔内）。
  function requestQueueCatalog(conn, force = false) {
    if (queueCatalogTask) return queueCatalogTask
    const t = now()
    if (!force) {
      if (queueCatalogAt && t - queueCatalogAt < QUEUE_CATALOG_TTL_MS) return null
      if (t < queueCatalogRetryAt) return null
    }
    queueStatus = { ...queueStatus, loading: true }
    const generation = queueGeneration
    queueCatalogTask = (async () => {
      const startedAt = now()
      let outcome
      try {
        const res = await request(conn, '/lol-game-queues/v1/queues', { timeout: QUEUE_CATALOG_TIMEOUT_MS })
        if (!res || res.status < 200 || res.status >= 300) {
          outcome = { ok: false, status: res ? res.status : 0, error: describeQueueFailure(res) }
        } else if (!Array.isArray(res.json)) {
          outcome = { ok: false, status: res.status, error: '客户端返回的内容不是模式列表' }
        } else {
          const built = queueCatalogFromClient(res.json)
          outcome = built.source === 'client'
            ? { ok: true, status: res.status, rawCount: built.rawCount, catalog: built.catalog, customQueues: built.customQueues }
            : { ok: false, status: res.status, rawCount: built.rawCount, customQueues: built.customQueues, error: built.reason }
        }
      } catch (error) {
        outcome = { ok: false, status: 0, error: `读取失败（${(error && error.message) || '未知错误'}）` }
      }
      queueCatalogTask = null
      if (generation !== queueGeneration) return { ...outcome, discarded: true }
      const ms = now() - startedAt
      const fresh = !outcome.ok && queueCatalogAt > 0
      if (outcome.customQueues) setCustomQueues(outcome.customQueues)
      if (outcome.ok) {
        setQueueCatalog(outcome.catalog)
        queueCatalogAt = now()
        queueFailures = 0
        queueStatus = { source: 'client', loading: false, error: '', status: outcome.status, ms, at: now(), rawCount: outcome.rawCount }
      } else {
        // 读不到就过一阵再试；之前读到过客户端列表时继续用它，但要标出这是旧列表
        queueCatalogRetryAt = now() + QUEUE_CATALOG_RETRY_MS
        if (!queueCatalogAt) setQueueCatalog(null)
        queueFailures += 1
        queueStatus = {
          source: queueCatalogAt ? 'client' : 'fallback',
          loading: false,
          error: outcome.error,
          status: outcome.status,
          ms,
          at: now(),
          rawCount: outcome.rawCount || 0,
          stale: fresh,
        }
      }
      const line = outcome.ok
        ? `模式目录：已读取客户端列表（${outcome.rawCount} 个队列，${ms}ms）`
        : `模式目录：读取客户端列表失败，${queueCatalogAt ? '沿用上次读到的列表' : '显示内置模式'}（${outcome.error}，HTTP ${outcome.status}，${ms}ms，连续第 ${queueFailures} 次）`
      // 同一个原因不反复刷日志：原因变了、第 1 次、之后每 10 次记一条
      const key = outcome.ok ? 'ok' : `fail|${outcome.error}`
      if (key !== lastQueueLogKey || (!outcome.ok && (queueFailures === 1 || queueFailures % 10 === 0))) {
        lastQueueLogKey = key
        log(line)
      }
      if (!stopped) scheduleTick(0)
      return outcome
    })()
    return queueCatalogTask
  }

  async function fetchSummoner(conn) {
    if (summonerCache.value && now() - summonerCache.at < SUMMONER_TTL_MS) return summonerCache.value
    const json = await lcu(conn, '/lol-summoner/v1/current-summoner')
    if (json && typeof json === 'object') {
      const value = {
        summonerId: Number(json.summonerId) || null,
        puuid: String(json.puuid || ''),
        gameName: String(json.gameName || json.displayName || ''),
        tagLine: String(json.tagLine || ''),
        displayName: String(json.displayName || ''),
        level: Number(json.summonerLevel) || null,
        iconId: Number(json.profileIconId) || 0,
      }
      summonerCache = { at: now(), value }
      return value
    }
    return summonerCache.value
  }

  async function fetchFriends(conn, force = false) {
    if (!force && now() - friendsCache.at < FRIENDS_TTL_MS) return friendsCache.value
    const list = await lcu(conn, '/lol-chat/v1/friends')
    if (Array.isArray(list)) {
      friendsCache = { at: now(), value: normalizeFriends(list) }
      return friendsCache.value
    }
    if (!friendsCache.value.length) friendsCache = { at: now(), value: [] }
    return friendsCache.value
  }

  function selfInfo(conn) {
    return {
      selfSummonerId: (summonerCache.value && summonerCache.value.summonerId) || (conn && conn.summoner && conn.summoner.summonerId) || 0,
      selfPuuid: (summonerCache.value && summonerCache.value.puuid) || (conn && conn.summoner && conn.summoner.puuid) || (conn && conn.puuid) || '',
    }
  }

  async function fetchLobby(conn) {
    const raw = await lcu(conn, '/lol-lobby/v2/lobby')
    if (!raw) {
      lobbyCache = { at: now(), value: { exists: false } }
      return lobbyCache.value
    }
    const lobby = normalizeLobby(raw, selfInfo(conn))
    lobbyCache = { at: now(), value: lobby }
    return lobby
  }

  function stopBenchHoldLoop() {
    if (benchHoldTimer) clearTimeout(benchHoldTimer)
    benchHoldTimer = null
  }

  function stopBenchDisguiseTimer() {
    if (benchDisguiseTimer) clearTimeout(benchDisguiseTimer)
    benchDisguiseTimer = null
  }

  function resetBenchHoldSession() {
    stopBenchHoldLoop()
    stopBenchDisguiseTimer()
    benchHold.reset()
    benchDisguise.reset()
    benchHoldSessionActive = false
  }

  function settingsChampSelect() {
    try {
      const s = getSettings ? getSettings() : null
      return (s && s.champSelect) || {}
    } catch {
      return {}
    }
  }

  function benchDisguiseEnabled() {
    return settingsChampSelect().benchDisguise === true
  }

  function benchHoldEnabled() {
    return settingsChampSelect().benchHoldEnabled !== false
  }

  function benchDisguiseView() {
    const pending = benchDisguise.getState().pending
    return {
      enabled: benchDisguiseEnabled(),
      leadMs: DISGUISE_LEAD_MS,
      pending: pending ? { championId: pending.championId, deadline: pending.deadline } : null,
    }
  }

  function publishBenchHold() {
    if (!state || !state.champSelect) return
    if (!stopped) {
      publish({
        ...state,
        champSelect: {
          ...state.champSelect,
          benchHold: benchHold.getState(),
          benchDisguise: benchDisguiseView(),
        },
      })
    }
  }

  function scheduleBenchDisguiseTimer(delay) {
    if (stopped) return
    stopBenchDisguiseTimer()
    benchDisguiseTimer = setTimeout(() => {
      benchDisguiseTimer = null
      benchDisguiseFire().catch(() => {})
    }, Math.max(0, Math.min(Number(delay) || 0, 5000)))
    if (benchDisguiseTimer && typeof benchDisguiseTimer.unref === 'function') benchDisguiseTimer.unref()
  }

  // 会话推送比轮询更早：直接用事件里的会话更新冷却基准（自己换人 / 备选席新增英雄）
  function handleClientWatchEvent(uri, data) {
    if (uri !== '/lol-champ-select/v1/session' || !data || typeof data !== 'object') return
    try {
      const localCellId = Number(data.localPlayerCellId)
      const team = Array.isArray(data.myTeam) ? data.myTeam : []
      const self = team.find((member) => member && Number(member.cellId) === localCellId) || null
      const currentId = Number(self && self.championId) || 0
      const benchIds = (Array.isArray(data.benchChampions) ? data.benchChampions : [])
        .map((item) => Number(item && item.championId) || 0)
        .filter(Boolean)
      if (data.benchEnabled !== true && !benchIds.length && !currentId) return
      benchDisguise.observe({ currentId, benchIds, at: now() })
      if (!benchDisguise.getState().pending) stopBenchDisguiseTimer()
    } catch {
      /* 事件数据异常时忽略，下一次轮询仍会更新 */
    }
  }

  async function benchDisguiseFire(attempt = 0) {
    if (stopped || benchDisguiseBusy) return
    if (!state || state.phase !== 'ChampSelect' || !state.champSelect) {
      benchDisguise.cancel()
      publishBenchHold()
      return
    }
    if (!benchDisguiseEnabled()) {
      benchDisguise.cancel()
      publishBenchHold()
      return
    }
    const pending = benchDisguise.getState().pending
    if (!pending) return
    const at = now()
    if (at < pending.deadline) {
      scheduleBenchDisguiseTimer(pending.deadline - at)
      return
    }
    benchDisguiseBusy = true
    try {
      const conn = await discover({ force: false })
      if (!conn) {
        benchDisguise.cancel()
        publishBenchHold()
        return
      }
      const [sessionRaw, currentRaw, pickableRaw] = await Promise.all([
        lcu(conn, '/lol-champ-select/v1/session'),
        lcu(conn, '/lol-champ-select/v1/current-champion'),
        lcu(conn, '/lol-champ-select/v1/pickable-champion-ids'),
      ])
      if (!sessionRaw) {
        benchDisguise.cancel()
        publishBenchHold()
        return
      }
      const benchIds = (Array.isArray(sessionRaw.benchChampions) ? sessionRaw.benchChampions : [])
        .map((item) => Number(item && item.championId) || 0)
        .filter(Boolean)
      const currentId = Number(currentRaw && typeof currentRaw === 'object' ? (currentRaw.championId != null ? currentRaw.championId : currentRaw.id) : currentRaw) || 0
      benchDisguise.observe({ currentId, benchIds, at: now() })
      const stillPending = benchDisguise.getState().pending
      const target = Number(pending.championId) || 0
      const pickable = Array.isArray(pickableRaw) ? pickableRaw.map((id) => Number(id) || 0).filter(Boolean) : []
      if (!stillPending || stillPending.championId !== target || !target || target === currentId || (pickable.length && !pickable.includes(target))) {
        benchDisguise.cancel()
        publishBenchHold()
        return
      }
      let ok = false
      try {
        const res = await request(conn, `/lol-champ-select/v1/session/bench/swap/${target}`, { method: 'POST', timeout: 3000 })
        ok = !!res && res.status >= 200 && res.status < 300
      } catch {
        ok = false
      }
      if (ok) {
        benchDisguise.noteOwnSwap(now(), target)
        benchDisguise.cancel()
        publishBenchHold()
        if (!stopped) scheduleTick(80)
        return
      }
      // 极少数情况服务器还差一点点才放行：短间隔重试，仍失败就放弃这次等待
      if (attempt < 4 && !stopped) {
        benchDisguiseBusy = false
        scheduleBenchDisguiseTimer(60)
        return
      }
      benchDisguise.cancel()
      publishBenchHold()
    } finally {
      benchDisguiseBusy = false
    }
  }

  function ensureBenchHoldLoop(delay = 240) {
    if (stopped || benchHoldTimer) return
    benchHoldTimer = setTimeout(() => {
      benchHoldTimer = null
      benchHoldStep().catch(() => {})
    }, Math.max(0, delay))
    if (benchHoldTimer && typeof benchHoldTimer.unref === 'function') benchHoldTimer.unref()
  }

  async function benchHoldStep() {
    if (stopped || benchHoldBusy) return
    if (!state || state.phase !== 'ChampSelect' || !state.champSelect) return
    if (!benchHold.getState().active) return
    if (!benchHoldEnabled() || benchDisguiseEnabled()) {
      benchHold.cancel()
      stopBenchHoldLoop()
      publishBenchHold()
      return
    }
    benchHoldBusy = true
    let keepGoing = true
    try {
      const conn = await discover({ force: false })
      if (!conn) return
      const [currentRaw, pickableRaw, sessionRaw] = await Promise.all([
        lcu(conn, '/lol-champ-select/v1/current-champion'),
        lcu(conn, '/lol-champ-select/v1/pickable-champion-ids'),
        lcu(conn, '/lol-champ-select/v1/session'),
      ])
      if (!sessionRaw) { keepGoing = false; return }
      const currentId = Number(currentRaw && typeof currentRaw === 'object' ? (currentRaw.championId != null ? currentRaw.championId : currentRaw.id) : currentRaw) || 0
      const at = now()
      if (currentId) benchHold.observe({ currentId, at })
      if (!benchHold.getState().active) { keepGoing = false; return }
      const timerRaw = sessionRaw.timer && typeof sessionRaw.timer === 'object' ? sessionRaw.timer : {}
      const timerPhase = String(timerRaw.phase || '')
      const remainingMs = Math.max(0, Number(timerRaw.adjustedTimeLeftInPhase) || 0)
      const pickable = Array.isArray(pickableRaw) ? pickableRaw.map((id) => Number(id) || 0).filter(Boolean) : null
      const decision = benchHold.plan({ currentId, timerPhase, remainingMs, pickable, at })
      if (decision && decision.swapTo) {
        benchHold.noteAutoSwap(decision.swapTo, at)
        let ok = false
        try {
          const res = await request(conn, `/lol-champ-select/v1/session/bench/swap/${decision.swapTo}`, { method: 'POST', timeout: 3000 })
          ok = !!res && res.status >= 200 && res.status < 300
        } catch {
          ok = false
        }
        if (!ok) benchHold.noteAutoSwapFailed(decision.swapTo)
        else benchDisguise.noteOwnSwap(now(), decision.swapTo)
        publishBenchHold()
        if (!stopped) scheduleTick(110)
      }
    } catch {
      /* 卡英雄循环失败不影响页面状态 */
    } finally {
      benchHoldBusy = false
      const after = benchHold.getState()
      if (!stopped && keepGoing && after.active) ensureBenchHoldLoop(after.locked ? 600 : 220)
    }
  }

  async function tick() {
    if (ticking || stopped) return state
    ticking = true
    try {
      let conn = await discover({ force: false })
      if (!conn) {
        markDisconnected()
        publish(disconnectedState(), { reason: '未发现可用的客户端连接（客户端已关闭或尚未就绪）', code: 'CLIENT_NOT_RUNNING' })
        return state
      }

      // 模式目录在后台读，不在这里等它
      const queueLoad = requestQueueCatalog(conn)
      if (queueLoad) queueLoad.catch(() => {})
      let phaseRaw = await lcu(conn, '/lol-gameflow/v1/gameflow-phase')
      if (phaseRaw == null) {
        // 可能是缓存里的旧连接（客户端刚关闭）：强制重新探测一次，拿不到就直接切未连接
        const fresh = await discover({ force: true }).catch(() => null)
        if (!fresh) {
          markDisconnected()
          publish(disconnectedState(), { reason: '客户端未响应游戏流程状态查询，连接已断开', code: 'LCU_CONNECT_FAILED' })
          return state
        }
        phaseRaw = await lcu(fresh, '/lol-gameflow/v1/gameflow-phase')
        if (phaseRaw == null) {
          markDisconnected()
          publish(disconnectedState(), { reason: '客户端未响应游戏流程状态查询，连接已断开', code: 'LCU_CONNECT_FAILED' })
          return state
        }
        conn = fresh
      }
      const phase = typeof phaseRaw === 'string' ? phaseRaw : (phaseRaw && phaseRaw.phase) || ''
      // 重新开始匹配（自己点开始或从客户端开始）后恢复自动匹配
      if (phase === 'Matchmaking') clearAutoStartPause()
      const summoner = await fetchSummoner(conn)
      const stage = stageForPhase(phase)
      if (phase === 'ChampSelect') {
        benchHoldSessionActive = true
      } else if (benchHoldSessionActive) {
        resetBenchHoldSession()
      }
      if (phase !== 'ChampSelect') {
        chatRoomProbe = { at: 0, room: '' }
        chatPeopleCache = { room: '', at: 0, value: null }
      }

      if (phase === 'Matchmaking') {
        if (!searchStartedAt) searchStartedAt = now()
      } else {
        searchStartedAt = 0
      }

      let lobby = { exists: false }
      let searchRaw = ''
      let readyRaw = null
      if (ACTIVE_PHASES.has(phase)) {
        const [lobbyValue, searchValue, readyValue] = await Promise.all([
          fetchLobby(conn),
          (phase === 'Matchmaking' || phase === 'ReadyCheck') ? lcu(conn, '/lol-lobby/v2/lobby/matchmaking/search/state') : Promise.resolve(''),
          phase === 'ReadyCheck' ? lcu(conn, '/lol-matchmaking/v1/ready-check') : Promise.resolve(null),
        ])
        lobby = lobbyValue
        searchRaw = searchValue || ''
        readyRaw = readyValue
      }

      const readyCheck = normalizeReadyCheck(readyRaw, phase, now())
      if (readyCheck.active) {
        if (readyDeadlineAt && readyCheck.deadlineAt) {
          // 客户端没给剩余时间时沿用上次的截止时间，避免每次轮询都刷新
          readyCheck.deadlineAt = readyRaw && Number(readyRaw.timer) > 0 ? readyCheck.deadlineAt : readyDeadlineAt
        }
        readyDeadlineAt = readyCheck.deadlineAt
      } else {
        readyDeadlineAt = 0
      }

      let champSelect = null
      if (phase === 'ChampSelect') {
        const [session, gameflow] = await Promise.all([
          lcu(conn, '/lol-champ-select/v1/session'),
          lcu(conn, '/lol-gameflow/v1/session'),
        ])
        if (session) {
          const selfPuuid = (summoner && summoner.puuid) || (conn.summoner && conn.summoner.puuid) || conn.puuid || ''
          const benchLike = session.benchEnabled === true || session.allowSubsetChampionPicks === true
          const [pickableChampionIds, currentChampion, subsetChampionList, ongoingChampionSwap] = benchLike
            ? await Promise.all([
                lcu(conn, '/lol-champ-select/v1/pickable-champion-ids'),
                lcu(conn, '/lol-champ-select/v1/current-champion'),
                lcu(conn, '/lol-lobby-team-builder/champ-select/v1/subset-champion-list'),
                lcu(conn, '/lol-champ-select/v1/ongoing-champion-swap'),
              ])
            : [null, null, null, null]
          champSelect = buildChampSelectView({
            session, gameflow, selfPuuid, phase,
            pickableChampionIds, currentChampion, subsetChampionList, ongoingChampionSwap,
          })
        }
      }

      // 选人阶段读取队伍聊天（消息 + 房间成员，用来标出每句话是谁说的）
      let chat = []
      let chatRoom = champSelect && champSelect.chatRoom ? String(champSelect.chatRoom) : ''
      if (champSelect && !chatRoom) {
        if (now() - chatRoomProbe.at > CHAT_ROOM_PROBE_MS) {
          const conversations = await lcu(conn, '/lol-chat/v1/conversations')
          const hit = (Array.isArray(conversations) ? conversations : []).find((item) => item && item.type === 'championSelect' && item.id) || null
          chatRoomProbe = { at: now(), room: hit ? String(hit.id) : '' }
        }
        chatRoom = chatRoomProbe.room
        if (chatRoom) champSelect = { ...champSelect, chatRoom }
      }
      if (chatRoom) {
        const roomPath = `/lol-chat/v1/conversations/${chatRoom}`
        const peopleFresh = chatPeopleCache.room === chatRoom && now() - chatPeopleCache.at < CHAT_PARTICIPANTS_TTL_MS
        const [messagesRaw, peopleRaw] = await Promise.all([
          lcu(conn, `${roomPath}/messages`),
          peopleFresh ? Promise.resolve(chatPeopleCache.value) : lcu(conn, `${roomPath}/participants`),
        ])
        if (!peopleFresh && peopleRaw) chatPeopleCache = { room: chatRoom, at: now(), value: peopleRaw }
        const selfSummonerId = Number(summoner && summoner.summonerId) || 0
        // 消息读取失败时沿用上一轮的结果，不让聊天区闪空
        chat = messagesRaw == null
          ? ((state && Array.isArray(state.chat)) || [])
          : normalizeChampChat(messagesRaw, peopleFresh ? chatPeopleCache.value : peopleRaw, selfSummonerId)
      }

      let friends = friendsCache.value
      if (stage === 'lobby' || stage === 'searching' || stage === 'found') {
        friends = await fetchFriends(conn)
      }

      if (champSelect && phase === 'ChampSelect') {
        const currentId = Number(champSelect.currentChampion) || 0
        const benchIds = (Array.isArray(champSelect.benchChampions) ? champSelect.benchChampions : [])
          .map((item) => Number(item && item.championId) || 0)
          .filter(Boolean)
        try {
          benchDisguise.observe({ currentId, benchIds, at: now() })
        } catch { /* ignore */ }
        // 伪装模式：等待中的目标失效就取消；已到点就立刻触发
        if (!benchDisguiseEnabled()) {
          if (benchDisguise.getState().pending) {
            benchDisguise.cancel()
            stopBenchDisguiseTimer()
          }
        } else {
          const pendingNow = benchDisguise.getState().pending
          if (!pendingNow) {
            stopBenchDisguiseTimer()
          } else if (!benchIds.includes(pendingNow.championId) || pendingNow.championId === currentId) {
            benchDisguise.cancel()
            stopBenchDisguiseTimer()
          } else if (now() >= pendingNow.deadline) {
            scheduleBenchDisguiseTimer(0)
          } else if (!benchDisguiseTimer) {
            scheduleBenchDisguiseTimer(pendingNow.deadline - now())
          }
        }
        const holdOn = benchHoldEnabled() && !benchDisguiseEnabled()
        if (holdOn) {
          try {
            benchHold.observe({ currentId, at: now() })
          } catch { /* ignore */ }
          if (benchHold.getState().active) ensureBenchHoldLoop(140)
        } else {
          if (benchHold.getState().active) {
            benchHold.cancel()
            stopBenchHoldLoop()
          }
          benchHold.reset()
        }
        champSelect = { ...champSelect, benchHold: benchHold.getState(), benchDisguise: benchDisguiseView() }
      }

      publish({
        connected: true,
        phase,
        stage,
        summoner,
        lobby,
        search: { ...normalizeSearch(searchRaw, phase), startedAt: searchStartedAt },
        readyCheck,
        champSelect,
        chat,
        friends,
        queues: getQueueCatalog(),
        queueGroups: MODE_GROUPS,
        queueCatalog: { ...queueStatus },
        autoStartPause: getAutoStartPause(),
      }, {
        conn,
        readyCheckRaw: readyRaw,
        selfSummonerId: (summoner && summoner.summonerId) || (conn.summoner && conn.summoner.summonerId) || 0,
      })

      if (phase === 'Lobby' || phase === 'None') {
        const autoCreateNow = (() => {
          try {
            const s = getSettings ? getSettings() : null
            return !!(s && s.automation && s.automation.autoCreateRoom === true)
          } catch {
            return false
          }
        })()
        if (autoCreateNow && !autoCreateWasEnabled) autoCreateAttempted = false
        autoCreateWasEnabled = autoCreateNow
        try { await maybeAutoCreateRoom(conn, phase, lobby) } catch { /* 自动建房失败不影响正常状态刷新 */ }
      }

      if (ACTIVE_PHASES.has(phase)) scheduleHeartbeat()
    } finally {
      ticking = false
      if (pendingTick && !stopped) {
        pendingTick = false
        scheduleTick(30)
      }
    }
    return state
  }

  function isCustomLobbyState() {
    const lobby = state && state.lobby
    if (!lobby || !lobby.exists) return false
    if (lobby.isCustom === true) return true
    return String(lobby.gameMode || '').toUpperCase() === 'PRACTICETOOL'
  }

  // 离开房间后轮询确认房间已经消失，最多等 1.2 秒
  async function waitLobbyGone(conn) {
    for (let i = 0; i < 12; i += 1) {
      let res = null
      try {
        res = await request(conn, '/lol-lobby/v2/lobby', { timeout: 1500 })
      } catch {
        return true
      }
      if (!res || res.status < 200 || res.status >= 300) return true
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    return false
  }

  // 退出选人后轮询确认 gameflow 已经离开 ChampSelect，最多等 1.2 秒，避免界面继续停留在选人页
  async function waitChampSelectGone(conn) {
    for (let i = 0; i < 12; i += 1) {
      const res = await lcu(conn, '/lol-gameflow/v1/gameflow-phase', { timeout: 1500 })
      const current = typeof res === 'string' ? res : (res && res.phase) || ''
      if (current && current !== 'ChampSelect') return true
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    return false
  }

  async function fetchLastGame(conn) {
    let res = null
    try {
      res = await request(conn, '/lol-match-history/v1/products/lol/current-summoner/matches?begIndex=0&endIndex=1', { timeout: 8000 })
    } catch (error) {
      return { error: (error && error.message) || '读取上一局记录失败' }
    }
    if (!res || res.status < 200 || res.status >= 300) return { error: `读取上一局记录失败（HTTP ${res ? res.status : 0}）` }
    const games = res.json && res.json.games && res.json.games.games
    const game = Array.isArray(games) ? games.find(Boolean) : null
    return game ? { game } : { error: '没有读取到上一局对局记录' }
  }

  async function executeAutoPlan(conn, plan) {
    for (const step of plan.requests) {
      const attempts = [step, ...(Array.isArray(step.alternates) ? step.alternates : [])]
      let ok = false
      let status = 0
      let message = ''
      for (let index = 0; index < attempts.length; index += 1) {
        const current = attempts[index] === step ? step : { method: step.method, path: step.path, ...attempts[index] }
        let res = null
        try {
          res = await request(conn, current.path, { method: current.method, body: current.body == null ? null : current.body, timeout: current.timeout || 6000 })
        } catch (error) {
          message = (error && error.message) || '请求失败'
          continue
        }
        if (res && res.status >= 200 && res.status < 300) {
          ok = true
          break
        }
        status = res ? res.status : 0
        try {
          if (res && res.json && (res.json.message || res.json.errorCode)) message = String(res.json.message || res.json.errorCode)
          else if (res && typeof res.text === 'string' && res.text) message = res.text.slice(0, 120)
        } catch {
          message = ''
        }
        log(`自动建房重试：${current.method} ${current.path} → HTTP ${status} ${message || '无响应'}`)
      }
      if (!ok) return { ok: false, status, error: describeLcuError(message, message || `客户端返回 ${status || '无响应'}`) }
    }
    return { ok: true }
  }

  async function maybeAutoCreateRoom(conn, phase, lobby) {
    if (autoCreateAttempted || autoCreateBusy) return
    if (phase !== 'Lobby' && phase !== 'None') return
    const settings = getSettings ? getSettings() : null
    const auto = settings && settings.automation
    if (!auto || auto.autoCreateRoom !== true) return
    autoCreateAttempted = true
    if (lobby && lobby.exists) return
    autoCreateBusy = true
    try {
      const last = await fetchLastGame(conn)
      if (last.error) {
        log(`自动建房跳过：${last.error}`)
        return
      }
      const planInfo = autoCreatePlanForLastGame(last.game)
      if (planInfo.error) {
        log(`自动建房跳过：${planInfo.error}`)
        broadcast('ingame:notice', { type: 'auto-create', ok: false, text: `自动建房失败：${planInfo.error}` })
        return
      }
      let planPayload
      if (planInfo.kind === 'custom') {
        const preset = CUSTOM_PRESETS.find((item) => item.key === planInfo.preset) || null
        if (!preset) {
          log(`自动建房跳过：未找到自定义模式预设 ${planInfo.preset}`)
          return
        }
        if (!getCustomQueues().length) {
          try {
            const queuesRes = await request(conn, '/lol-game-queues/v1/queues', { timeout: 8000 })
            if (queuesRes && queuesRes.status >= 200 && queuesRes.status < 300 && Array.isArray(queuesRes.json)) {
              const customQueues = customQueuesFromClient(queuesRes.json)
              if (customQueues.length) setCustomQueues(customQueues)
            }
          } catch { /* 下面 planAction 会给出明确错误 */ }
        }
        planPayload = { type: 'lobby:createCustom', preset: preset.key, name: preset.name, replace: false }
      } else {
        planPayload = { type: 'lobby:create', queueId: planInfo.queueId, auto: true, replace: false }
      }
      const plan = planAction(planPayload)
      if (plan.error) {
        log(`自动建房失败：${plan.error}`)
        broadcast('ingame:notice', { type: 'auto-create', ok: false, text: `自动建房失败：${plan.error}` })
        return
      }
      const result = await executeAutoPlan(conn, plan)
      if (!result.ok) {
        log(`自动建房失败：上一局队列=${planInfo.queueId || ''} ${result.error}`)
        broadcast('ingame:notice', { type: 'auto-create', ok: false, text: `自动建房失败：${result.error}` })
        return
      }
      log(`自动建房成功：上一局队列=${planInfo.queueId || ''}，已创建「${planInfo.label}」房间`)
      broadcast('ingame:notice', { type: 'auto-create', ok: true, text: `已自动创建「${planInfo.label}」房间` })
      scheduleTick(80)
    } catch (error) {
      const message = (error && error.message) || '未知错误'
      log(`自动建房失败：${message}`)
      broadcast('ingame:notice', { type: 'auto-create', ok: false, text: `自动建房失败：${message}` })
    } finally {
      autoCreateBusy = false
    }
  }

  async function fillLobbyWithBots(conn) {
    const phaseRaw = await lcu(conn, '/lol-gameflow/v1/gameflow-phase')
    const phase = typeof phaseRaw === 'string' ? phaseRaw : (phaseRaw && phaseRaw.phase) || ''
    if (phase !== 'Lobby') return { ok: false, type: 'lobby:fillBots', error: '当前不在房间中，无法一键加满' }
    const lobbyRes = await request(conn, '/lol-lobby/v2/lobby', { timeout: 6000 })
    if (!lobbyRes || lobbyRes.status < 200 || lobbyRes.status >= 300 || !lobbyRes.json) {
      return { ok: false, type: 'lobby:fillBots', error: '当前没有房间' }
    }
    const raw = lobbyRes.json
    const config = raw.gameConfig && typeof raw.gameConfig === 'object' ? raw.gameConfig : {}
    const isCustom = config.isCustom === true || raw.isCustom === true
    if (!isCustom) return { ok: false, type: 'lobby:fillBots', error: '只有自定义房间或训练模式可以一键加满' }
    const local = raw.localMember && typeof raw.localMember === 'object'
      ? raw.localMember
      : (Array.isArray(raw.members) ? raw.members.find((m) => m && m.isLocalPlayer) : null)
    const isLeader = raw.isLeader === true || config.isLeader === true || !!(local && (local.isLeader === true || local.isOwner === true))
    if (!isLeader) return { ok: false, type: 'lobby:fillBots', error: '只有房主可以添加人机' }
    const [enabledRes, botsRes] = await Promise.all([
      request(conn, '/lol-lobby/v2/lobby/custom/bots-enabled', { timeout: 5000 }),
      request(conn, '/lol-lobby/v2/lobby/custom/available-bots', { timeout: 6000 }),
    ])
    if (enabledRes && enabledRes.status >= 200 && enabledRes.status < 300 && enabledRes.json === false) {
      return { ok: false, type: 'lobby:fillBots', error: '当前房间不允许添加人机' }
    }
    if (!botsRes || botsRes.status < 200 || botsRes.status >= 300 || !Array.isArray(botsRes.json)) {
      return { ok: false, type: 'lobby:fillBots', error: '读取可用人机列表失败，请稍后再试' }
    }
    const plan = botFillPlan({ lobby: raw, availableBots: botsRes.json })
    if (plan.error) return { ok: false, type: 'lobby:fillBots', error: plan.error }
    if (plan.full) return { ok: true, type: 'lobby:fillBots', added: 0, failed: 0, planned: 0, full: true, message: '房间已经满了，不需要加人' }
    if (!plan.bots.length) return { ok: false, type: 'lobby:fillBots', error: '客户端暂时没有可用人机' }
    let added = 0
    let failed = 0
    let lastError = ''
    for (const bot of plan.bots) {
      let res = null
      try {
        res = await request(conn, '/lol-lobby/v1/lobby/custom/bots', {
          method: 'POST',
          body: { botDifficulty: bot.botDifficulty, championId: bot.championId, teamId: bot.teamId, position: bot.position },
          timeout: 5000,
        })
      } catch (error) {
        lastError = (error && error.message) || '请求失败'
      }
      if (res && res.status >= 200 && res.status < 300) {
        added += 1
        continue
      }
      failed += 1
      let code = lastError
      try {
        if (res && res.json && (res.json.message || res.json.errorCode)) code = String(res.json.message || res.json.errorCode)
        else if (res) code = `HTTP ${res.status}`
      } catch { /* ignore */ }
      lastError = code || '添加人机失败'
      log(`客户端操作失败：lobby:fillBots POST /lol-lobby/v1/lobby/custom/bots → ${lastError}`)
    }
    if (!added && failed) return { ok: false, type: 'lobby:fillBots', error: describeLcuError(lastError, lastError || '添加人机失败'), added, failed, planned: plan.bots.length }
    log(`客户端操作成功：lobby:fillBots 添加 ${added}/${plan.bots.length} 个人机`)
    return {
      ok: true,
      type: 'lobby:fillBots',
      added,
      failed,
      planned: plan.bots.length,
      remaining: plan.remaining,
      message: failed ? `已添加 ${added} 个人机，${failed} 个添加失败` : `已添加 ${added} 个人机`,
    }
  }

  async function runAction(payload) {
    const p = payload && typeof payload === 'object' ? payload : {}
    const type = String(p.type || '')
    // 发言需要的房间与自己的编号由服务端补齐，页面只传文本
    if (type === 'chat:send') {
      p.chatRoom = String((state && state.champSelect && state.champSelect.chatRoom) || p.chatRoom || '')
      p.summonerId = Number((state && state.summoner && state.summoner.summonerId)) || Number(p.summonerId) || 0
    }
    if (type === 'champSelect:benchHoldFinal') {
      const ok = benchHold.setFinal(Number(p.championId) || 0)
      if (!ok) return { ok: false, error: '当前没有可切换的卡英雄目标' }
      publishBenchHold()
      ensureBenchHoldLoop(80)
      return { ok: true, type, benchHold: benchHold.getState() }
    }
    if (type === 'champSelect:benchHoldCancel') {
      benchHold.cancel()
      stopBenchHoldLoop()
      publishBenchHold()
      return { ok: true, type, benchHold: benchHold.getState() }
    }
    const conn = await discover({ force: false })
    if (!conn) return { ok: false, error: '客户端未连接' }

    if (type === 'lobby:fillBots') {
      const result = await fillLobbyWithBots(conn)
      if (result.ok && p.refresh !== false) {
        await tick().catch(() => {})
        scheduleTick(80)
      }
      return result
    }

    // 自己开始匹配 / 建房 / 离开房间：清掉「手动拒绝」导致的自动匹配临时暂停
    if (type === 'queue:start' || type === 'lobby:create' || type === 'lobby:createCustom' || type === 'lobby:leave' || type === 'customGames:join') {
      clearAutoStartPause()
    }

    // 页面「重新读取」：不等结果，读取状态随 client:state 下发
    if (type === 'queues:refresh') {
      queueCatalogRetryAt = 0
      const queueLoad = requestQueueCatalog(conn, true)
      if (queueLoad) queueLoad.catch(() => {})
      publish({ ...(state || disconnectedState()), queueCatalog: { ...queueStatus } })
      return { ok: true, type }
    }
    // 建自定义房 / 训练房需要客户端当前启用的自定义队列 id（如训练模式 3140）；列表还没读到时先读一次
    if (type === 'lobby:createCustom' && !getCustomQueues().length) {
      const rawQueues = await lcu(conn, '/lol-game-queues/v1/queues', { timeout: 8000 })
      if (Array.isArray(rawQueues)) setCustomQueues(customQueuesFromClient(rawQueues))
    }

    // 进行时应急工具按当前阶段生效：阶段不符直接说明原因，避免发出无效请求
    const toolRule = EMERGENCY_TOOL_PHASES[type]
    if (toolRule) {
      const phaseRes = await lcu(conn, '/lol-gameflow/v1/gameflow-phase')
      const currentPhase = typeof phaseRes === 'string' ? phaseRes : (phaseRes && phaseRes.phase) || ''
      if (!currentPhase) return { ok: false, error: '暂时读不到客户端当前阶段，请稍后再试', type }
      if (!toolRule.phases.includes(currentPhase)) {
        log(`客户端操作跳过：${type} 当前阶段=${currentPhase}（${toolRule.reason}）`)
        return { ok: false, error: toolRule.reason, type, skipped: true, phase: currentPhase }
      }
    }

    // 禁用/锁定提交前用实时会话再校验一次阶段与动作归属：准备阶段（PLANNING）不能提交
    if (type === 'champSelect:commit') {
      const [phaseRes, sessionRes] = await Promise.all([
        lcu(conn, '/lol-gameflow/v1/gameflow-phase'),
        lcu(conn, '/lol-champ-select/v1/session'),
      ])
      const currentPhase = typeof phaseRes === 'string' ? phaseRes : (phaseRes && phaseRes.phase) || ''
      if (!currentPhase) return { ok: false, error: '暂时读不到客户端当前阶段，请稍后再试', type }
      if (currentPhase !== 'ChampSelect') {
        log(`客户端操作跳过：${type} 当前阶段=${currentPhase}（不在选人阶段）`)
        return { ok: false, error: '当前不在选人阶段，无法提交禁用或锁定', type, skipped: true, phase: currentPhase }
      }
      if (!sessionRes) return { ok: false, error: '读取当前选人会话失败，请稍后再试', type }
      const timerPhase = String((sessionRes.timer && sessionRes.timer.phase) || '')
      if (timerPhase === 'PLANNING' || sessionRes.isPlanningPhase === true) {
        log(`客户端操作跳过：${type} 当前阶段=PLANNING（准备阶段只能预选，不能禁用或锁定）`)
        return { ok: false, error: '准备阶段只能预选英雄，请等待禁用/选择阶段开始', type, code: 'PLANNING_PHASE', skipped: true, phase: timerPhase }
      }
      const actionId = Number(p.actionId)
      const flatActions = (Array.isArray(sessionRes.actions) ? sessionRes.actions : []).flat().filter(Boolean)
      const targetAction = flatActions.find((a) => Number(a.id) === actionId) || null
      if (!targetAction) return { ok: false, error: '没有找到当前选人动作，请刷新后重试', type }
      const localCellId = Number(sessionRes.localPlayerCellId)
      if (Number.isFinite(localCellId) && Number(targetAction.actorCellId) !== localCellId) {
        return { ok: false, error: '还没轮到你操作，请等待你的回合', type }
      }
      if (targetAction.completed === true) return { ok: false, error: '这个动作已经完成，请勿重复提交', type }
      if (targetAction.type !== 'ban' && targetAction.type !== 'pick') {
        return { ok: false, error: '当前动作不能提交禁用或锁定', type }
      }
    }

    // 伪装模式：手动换英雄先等到真实冷却结束前 0.2 秒再发请求；未开启时完全不经过这里
    if (type === 'champSelect:benchSwap' && benchDisguiseEnabled()) {
      const targetId = Number(p.championId) || 0
      const cs = state && state.champSelect
      if (targetId && cs && cs.benchEnabled) {
        const pendingNow = benchDisguise.getState().pending
        if (pendingNow && Number(pendingNow.championId) === targetId) {
          benchDisguise.cancel()
          stopBenchDisguiseTimer()
          publishBenchHold()
          return { ok: true, type, pending: false, cancelled: true, benchDisguise: benchDisguiseView() }
        }
        const decision = benchDisguise.requestSwap(targetId, now())
        if (!decision.immediate) {
          publishBenchHold()
          scheduleBenchDisguiseTimer(decision.pending.deadline - now())
          return { ok: true, type, pending: true, benchDisguise: benchDisguiseView() }
        }
        stopBenchDisguiseTimer()
        benchDisguise.cancel()
        publishBenchHold()
      }
    }

    // OP.GG「应用符文配法」：按页名找到或新建符文页，写入并切为当前页
    if (type === 'champSelect:applyRunePage') {
      const primaryStyleId = Number(p.primaryStyleId) || 0
      const subStyleId = Number(p.subStyleId) || 0
      const selectedPerkIds = (Array.isArray(p.selectedPerkIds) ? p.selectedPerkIds : [])
        .map((id) => Number(id) || 0)
        .filter((id) => id > 0)
      if (!primaryStyleId || !subStyleId || !selectedPerkIds.length) return { ok: false, error: '缺少符文页信息', type }
      const pageName = String(p.pageName || 'LeagueBuddy OP.GG').trim().slice(0, 40) || 'LeagueBuddy OP.GG'
      const pagesRaw = await lcu(conn, '/lol-perks/v1/pages')
      const pages = Array.isArray(pagesRaw) ? pagesRaw : (pagesRaw && Array.isArray(pagesRaw.pages) ? pagesRaw.pages : [])
      const existing = pages.find((pg) => pg && pg.isDeletable !== false && String(pg.name || '') === pageName && Number(pg.id) > 0) || null
      const body = { name: pageName, primaryStyleId, subStyleId, selectedPerkIds, current: true }
      let saved = null
      if (existing) {
        saved = await lcu(conn, `/lol-perks/v1/pages/${Number(existing.id)}`, { method: 'PUT', body: { ...body, id: Number(existing.id) } })
      } else {
        saved = await lcu(conn, '/lol-perks/v1/pages', { method: 'POST', body })
        if (!saved) {
          const editable = pages.find((pg) => pg && pg.isDeletable !== false && Number(pg.id) > 0) || null
          if (editable) saved = await lcu(conn, `/lol-perks/v1/pages/${Number(editable.id)}`, { method: 'PUT', body: { ...body, id: Number(editable.id) } })
        }
      }
      if (!saved) {
        log(`应用符文失败：${type} page=${pageName}`)
        return { ok: false, error: '应用符文失败，请在客户端确认符文页是否可编辑', type }
      }
      const pageId = Number(saved.id || (existing && existing.id)) || 0
      if (pageId > 0) await lcu(conn, '/lol-perks/v1/currentpage', { method: 'PUT', body: { id: pageId } })
      scheduleTick(80)
      return { ok: true, type, pageId }
    }

    // OP.GG「导入当前装备方案」：把方案写进客户端装备方案（带召唤师编号）
    if (type === 'champSelect:applyItemSet') {
      let summonerId = Number((state && state.summoner && state.summoner.summonerId) || (conn && conn.summoner && conn.summoner.summonerId)) || 0
      if (!summonerId) {
        const me = await lcu(conn, '/lol-summoner/v1/current-summoner')
        summonerId = Number(me && me.summonerId) || 0
      }
      if (!summonerId) return { ok: false, error: '暂时读不到召唤师信息，无法写入装备方案', type }
      const title = String(p.title || 'OP.GG 出装').trim().slice(0, 60) || 'OP.GG 出装'
      const blocks = (Array.isArray(p.blocks) ? p.blocks : [])
        .map((block) => ({
          type: String((block && block.type) || '').trim() || '装备',
          items: (Array.isArray(block && block.items) ? block.items : [])
            .map((item) => ({ id: String(item && item.id != null ? item.id : item), count: Number(item && item.count) || 1 }))
            .filter((item) => item.id && item.id !== '0'),
        }))
        .filter((block) => block.items.length)
      if (!blocks.length) return { ok: false, error: '当前没有可导入的装备方案', type }
      const championId = Number(p.championId) || 0
      const uid = `lbopgg-${championId}-${Date.now()}`
      const itemSet = {
        uid,
        title,
        sortrank: 0,
        type: 'global',
        map: 'any',
        mode: 'any',
        blocks,
        associatedChampions: [],
        associatedMaps: [],
        preferredItemSlots: [],
      }
      let writtenFile = ''
      try {
        const dirRes = await request(conn, '/data-store/v1/install-dir', { timeout: 4000 })
        const installDir = dirRes && dirRes.status === 200 && typeof dirRes.json === 'string' ? dirRes.json : ''
        if (!installDir) throw new Error(`读不到客户端安装目录（HTTP ${dirRes ? dirRes.status : 0}）`)
        const targetDir = opggItemSetTargetDir(conn, installDir)
        fs.mkdirSync(targetDir, { recursive: true })
        removeOpggItemSets(targetDir)
        const file = path.join(targetDir, `${uid}.json`)
        fs.writeFileSync(file, JSON.stringify(itemSet), 'utf8')
        opggItemSetDir = targetDir
        writtenFile = file
      } catch (error) {
        log(`写入装备方案文件失败：${type} ${(error && error.message) || error}`)
      }
      if (!writtenFile) {
        // 兜底：部分客户端版本 LCU 接口可用（成功返回 204 空响应）
        const res = await request(conn, `/lol-item-sets/v1/item-sets/${summonerId}/sets`, { method: 'POST', body: itemSet, timeout: 4500 })
        if (!res || res.status < 200 || res.status >= 300) {
          log(`导入装备方案失败：${type} summoner=${summonerId} status=${res ? res.status : 0}`)
          return { ok: false, error: '导入装备方案失败：无法写入客户端装备方案目录，请确认客户端安装目录可写', type }
        }
      }
      scheduleTick(80)
      return { ok: true, type, file: writtenFile }
    }

    // 自定义对局 / 训练房「开始」不走匹配队列：根据当前房间状态告诉规划层改用开始选人接口
    const planPayload = type === 'queue:start' && isCustomLobbyState() ? { ...p, custom: true } : p
    const plan = planAction(planPayload)
    if (plan.error) return { ok: false, error: plan.error }

    const outcomes = []
    let captured = null
    for (const step of plan.requests) {
      const attempts = [step, ...(Array.isArray(step.alternates) ? step.alternates : [])]
      let res = null
      let failed = null
      for (let index = 0; index < attempts.length; index += 1) {
        const current = attempts[index] === step ? step : { method: step.method, path: step.path, ...attempts[index] }
        const label = `${current.method} ${current.path}`
        try {
          res = await request(conn, current.path, {
            method: current.method,
            body: current.body == null ? null : current.body,
            timeout: current.timeout || 5000,
          })
        } catch (error) {
          const reason = (error && error.message) || '请求失败'
          log(`客户端操作失败：${type} ${label} 请求异常：${reason}${bodySummary(current.body)}`)
          if (current.optional) { outcomes.push({ method: current.method, path: current.path, status: 0, ok: false, optional: true }); res = null; failed = null; break }
          if (index < attempts.length - 1) {
            log(`客户端操作重试：${type} 改用备用方式 ${attempts[index + 1].method} ${attempts[index + 1].path}`)
            continue
          }
          return { ok: false, error: reason, outcomes, type }
        }
        const ok = !!res && res.status >= 200 && res.status < 300
        if (ok) {
          outcomes.push({ method: current.method, path: current.path, status: res.status, ok: true })
          if (index > 0) log(`客户端操作成功：${type} ${label}（第 ${index + 1} 种请求方式，HTTP ${res.status}）${bodySummary(current.body)}`)
          else log(`客户端操作成功：${type} ${label}（HTTP ${res.status}）${bodySummary(current.body)}`)
          if (step.capture && res.json !== undefined) captured = res.json
          break
        }
        const status = res ? res.status : 0
        let message = ''
        try {
          if (res && res.json && (res.json.message || res.json.errorCode)) message = String(res.json.message || res.json.errorCode)
          else if (res && typeof res.text === 'string' && res.text) message = res.text.slice(0, 120)
        } catch {
          message = ''
        }
        outcomes.push({ method: current.method, path: current.path, status, ok: false, errorCode: message })
        if (current.optional) { res = null; failed = null; break }
        log(`客户端操作失败：${type} ${label} → HTTP ${status} ${message || '无响应'}${bodySummary(current.body)}`)
        if (index < attempts.length - 1) {
          log(`客户端操作重试：${type} 改用备用方式 ${attempts[index + 1].method} ${attempts[index + 1].path}`)
          continue
        }
        failed = { status, message }
      }
      if (res && res.status >= 200 && res.status < 300 && step.waitGone === true) {
        // 离开旧房间后等客户端真正清掉房间，再发下一个请求（否则立刻建房可能返回 INVALID_LOBBY）
        await waitLobbyGone(conn)
      }
      if (failed) {
        const { status, message } = failed
        if (type === 'lobby:create' || type === 'lobby:createCustom' || type === 'customGames:join') {
          // 模式或自定义房间可能刚变化 / 房间目录过期：清掉缓存并尽快重新拉取
          if (type === 'lobby:create') {
            // 模式可能刚变化：清掉缓存，紧接着的状态刷新会重新读取
            resetQueueCatalog()
            queueCatalogAt = 0
            queueCatalogRetryAt = 0
            queueStatus = { source: 'fallback', loading: true, error: '', status: 0, ms: 0, at: 0, rawCount: 0 }
          }
          scheduleTick(200)
        }
        return { ok: false, error: describeLcuError(message, message || `客户端返回 ${status || '无响应'}`), code: message, status, outcomes, type }
      }
    }

    if (type === 'champSelect:benchSwap') {
      try {
        benchDisguise.noteOwnSwap(now(), Number(p.championId) || 0)
      } catch { /* ignore */ }
    }

    if (type === 'customGames:list') {
      return { ok: true, type, outcomes, customGames: normalizeCustomGames(captured) }
    }

    if (p.refresh !== false) {
      if (type === 'champSelect:exit' || type === 'champSelect:dodge') {
        await waitChampSelectGone(conn)
      }
      await tick().catch(() => {})
      scheduleTick(type === 'champSelect:exit' ? 300 : 80)
    }
    return { ok: true, type, outcomes }
  }

  function start() {
    if (!stopped) return
    stopped = false
    if (options.watch !== false) {
      if (options.watch) {
        watch = options.watch
      } else {
        watch = createLcuWatch({
          discover,
          request,
          fallbackMs: 2500,
          reconnectMs: 800,
          subscriptions: DEFAULT_SUBSCRIPTIONS,
          onEvent: (uri, data) => {
            handleClientWatchEvent(uri, data)
            scheduleTick(90)
          },
          onPhase: () => scheduleTick(60),
          onFallback: () => scheduleTick(0),
          onDisconnected: () => scheduleTick(0),
          onConnected: () => {
            summonerCache = { at: 0, value: null }
            friendsCache = { at: 0, value: [] }
            // 新连接：模式目录重新读取
            queueGeneration += 1
            resetQueueCatalog()
            queueCatalogAt = 0
            queueCatalogRetryAt = 0
            queueStatus = { source: 'fallback', loading: false, error: '', status: 0, ms: 0, at: 0, rawCount: 0 }
            scheduleTick(0)
          },
          log: () => {},
        })
        ownsWatch = true
      }
      if (typeof watch.start === 'function') {
        try { watch.start() } catch { /* ignore */ }
      }
    }
    scheduleTick(0)
  }

  function stop() {
    stopped = true
    pendingTick = false
    resetBenchHoldSession()
    queueGeneration += 1
    if (tickTimer) clearTimeout(tickTimer)
    tickTimer = null
    if (heartbeatTimer) clearTimeout(heartbeatTimer)
    heartbeatTimer = null
    if (watch && ownsWatch && typeof watch.stop === 'function') {
      try { watch.stop() } catch { /* ignore */ }
    }
    watch = null
    ownsWatch = false
  }

  function refresh() {
    summonerCache = { at: 0, value: summonerCache.value }
    scheduleTick(0)
  }

  return {
    start,
    stop,
    refresh,
    tick,
    getState: () => state || disconnectedState(),
    runAction,
  }
}

module.exports = { createClientService, ACTIVE_PHASES, FRIENDS_TTL_MS, QUEUE_CATALOG_TTL_MS, QUEUE_CATALOG_TIMEOUT_MS, QUEUE_CATALOG_RETRY_MS }
