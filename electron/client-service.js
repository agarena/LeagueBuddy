'use strict'

// 主窗口「客户端」页面的数据服务：监听 LCU 阶段事件并整理房间 / 匹配 / BP / 结算状态，
// 同时提供页面按钮对应的 LCU 操作（建房、邀请、准备、排队、接受对局、选人禁用等）。

const { lcuRequest } = require('../core/lcu/api')
const connection = require('../core/lcu/connection')
const { createLcuWatch, DEFAULT_SUBSCRIPTIONS } = require('../core/in-game/lcu-watch')
const { createBenchHoldTracker } = require('../core/client/bench-hold')
const { getAutoStartPause, clearAutoStartPause } = require('../core/in-game/auto-start-pause')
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
  planAction,
} = require('../core/client/room')

const FRIENDS_TTL_MS = 15 * 1000
const QUEUE_CATALOG_TTL_MS = 5 * 60 * 1000
// 模式目录单独在后台读取：这个接口一次返回几百个队列，客户端繁忙时要好几秒，不能卡住状态刷新
const QUEUE_CATALOG_TIMEOUT_MS = 15 * 1000
const QUEUE_CATALOG_RETRY_MS = 20 * 1000
const SUMMONER_TTL_MS = 60 * 1000
const REJOIN_TTL_MS = 12 * 1000
const ACTIVE_PHASES = new Set(['Lobby', 'Matchmaking', 'ReadyCheck', 'ChampSelect'])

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
  let pendingRejoin = null
  const benchHold = options.benchHoldTracker || createBenchHoldTracker({ now })
  let benchHoldSessionActive = false
  let benchHoldTimer = null
  let benchHoldBusy = false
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

  async function lcu(conn, apiPath, reqOptions = {}) {
    try {
      const res = await request(conn, apiPath, { timeout: 4500, ...reqOptions })
      if (!res || res.status < 200 || res.status >= 300) return null
      return res.json
    } catch {
      return null
    }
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

  function publish(next) {
    state = next
    const json = JSON.stringify(next)
    if (json === lastJson) return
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
      pendingRejoin: false,
      autoStartPause: null,
    }
  }

  function markDisconnected() {
    resetBenchHoldSession()
    summonerCache = { at: 0, value: null }
    lobbyCache = { at: 0, value: null }
    pendingRejoin = null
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

  async function handlePendingRejoin(conn, phase, lobby) {
    if (!pendingRejoin) return
    if (now() > pendingRejoin.expireAt) {
      pendingRejoin = null
      return
    }
    if (phase === 'ChampSelect') return
    if (phase === 'Lobby' && lobby && lobby.exists) {
      pendingRejoin = null
      return
    }
    if (phase === 'Lobby' || phase === 'None' || phase === 'Matchmaking' || phase === 'ReadyCheck' || !phase) {
      if (lobby && lobby.exists) {
        pendingRejoin = null
        return
      }
      const target = pendingRejoin
      pendingRejoin = null
      const created = await lcu(conn, '/lol-lobby/v2/lobby', { method: 'POST', body: { queueId: target.queueId } })
      if (created && typeof created === 'object') {
        lobbyCache = { at: now(), value: normalizeLobby(created, selfInfo(conn)) }
      } else {
        lobbyCache = { at: 0, value: null }
      }
      scheduleTick(300)
    }
  }

  function stopBenchHoldLoop() {
    if (benchHoldTimer) clearTimeout(benchHoldTimer)
    benchHoldTimer = null
  }

  function resetBenchHoldSession() {
    stopBenchHoldLoop()
    benchHold.reset()
    benchHoldSessionActive = false
  }

  function publishBenchHold() {
    if (!state || !state.champSelect) return
    if (!stopped) publish({ ...state, champSelect: { ...state.champSelect, benchHold: benchHold.getState() } })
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
        publish(disconnectedState())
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
          publish(disconnectedState())
          return state
        }
        phaseRaw = await lcu(fresh, '/lol-gameflow/v1/gameflow-phase')
        if (phaseRaw == null) {
          markDisconnected()
          publish(disconnectedState())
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

      if (phase === 'Matchmaking') {
        if (!searchStartedAt) searchStartedAt = now()
      } else {
        searchStartedAt = 0
      }

      let lobby = { exists: false }
      let searchRaw = ''
      let readyRaw = null
      if (ACTIVE_PHASES.has(phase) || pendingRejoin) {
        const [lobbyValue, searchValue, readyValue] = await Promise.all([
          fetchLobby(conn),
          (phase === 'Matchmaking' || phase === 'ReadyCheck') ? lcu(conn, '/lol-lobby/v2/lobby/matchmaking/search/state') : Promise.resolve(''),
          phase === 'ReadyCheck' ? lcu(conn, '/lol-matchmaking/v1/ready-check') : Promise.resolve(null),
        ])
        lobby = lobbyValue
        searchRaw = searchValue || ''
        readyRaw = readyValue
      }
      if (pendingRejoin) {
        await handlePendingRejoin(conn, phase, lobby)
        if (lobbyCache.value) lobby = lobbyCache.value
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
        try {
          benchHold.observe({ currentId: Number(champSelect.currentChampion) || 0, at: now() })
        } catch { /* ignore */ }
        champSelect = { ...champSelect, benchHold: benchHold.getState() }
        if (benchHold.getState().active) ensureBenchHoldLoop(140)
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
        pendingRejoin: !!pendingRejoin,
        autoStartPause: getAutoStartPause(),
      })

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

    // 自定义对局 / 训练房「开始」不走匹配队列：根据当前房间状态告诉规划层改用开始选人接口
    const planPayload = type === 'queue:start' && isCustomLobbyState() ? { ...p, custom: true } : p
    const plan = planAction(planPayload)
    if (plan.error) return { ok: false, error: plan.error }

    if (type === 'champSelect:exit' && p.returnToRoom !== false) {
      const prev = state && state.champSelect
      const queueId = Number(prev && prev.queueId) || Number(state && state.lobby && state.lobby.queueId) || 0
      if (queueId) pendingRejoin = { queueId, at: now(), expireAt: now() + REJOIN_TTL_MS }
    }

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
          if (index > 0) log(`客户端操作成功：${type} ${label}（第 ${index + 1} 种请求方式，HTTP ${res.status}）`)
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

    if (type === 'customGames:list') {
      return { ok: true, type, outcomes, customGames: normalizeCustomGames(captured) }
    }

    if (p.refresh !== false) {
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
          onEvent: () => scheduleTick(90),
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
