'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { lcuRequest } = require('../core/lcu/api')
const connection = require('../core/lcu/connection')
const { parseChampSelectState, mergeOverlayPayload, roleKeyForPosition } = require('../core/in-game/champ-select')
const { modeForQueue, loadTeammateStore, summarizeTeammateSample } = require('../core/in-game/teammate-sample')
const opgg = require('../core/in-game/opgg-kr')
const { buildSuggestionLines, championName } = require('../core/in-game/suggestion')
const { planAutoPickBan } = require('../core/in-game/auto-pick-ban')
const { buildCapsuleState, pickBanSummary } = require('../core/in-game/capsule')
const { createLcuWatch } = require('../core/in-game/lcu-watch')
const {
  PLAY_AGAIN_DELAYS,
  readyCheckDecision,
  autoStartDecision,
  playAgainDecision,
} = require('../core/in-game/lobby-automation')

const FALLBACK_MS = 4000
const OPGG_MODE_BY_QUEUE = (queueId) => (modeForQueue(queueId) === 'aram' ? 'aram' : 'ranked')
const STORE_TTL_MS = 30 * 60 * 1000

function loadNames() {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'champion-names.json'), 'utf8'))
  } catch {
    return { names: {} }
  }
}

function createInGameService(options = {}) {
  const request = options.request || lcuRequest
  const discover = options.discover || connection.discover
  const settingsStore = options.settingsStore
  const broadcast = typeof options.broadcast === 'function' ? options.broadcast : () => {}
  const chatService = options.chatService || null
  let floatWindow = options.floatWindow || null
  const now = typeof options.now === 'function' ? options.now : Date.now
  const names = loadNames()
  if (options.dataDir) opgg.configure({ dataDir: options.dataDir })

  let stopped = true
  let ticking = false
  let tickTimer = null
  let currentPhase = ''
  let connected = false
  let overlayState = null
  let panelExpanded = false

  let lastCapsuleJson = ''
  let lastPanelJson = ''
  let lastMainStateJson = ''

  const storeCache = new Map()
  const opggByChampion = new Map()
  let opggLoadedMode = null
  let opggLoading = null
  let opggFailedMode = null
  let opggFailedAt = 0

  let sideHintSentKey = null
  let sentPickBanKey = null
  let pendingPickBanKey = null
  let pendingPickBanTimer = null
  let readyCheckAcceptedKey = null
  let lobbyEnteredAt = 0
  let lobbyPhaseActive = false
  let startedLobbyKey = null
  let lastReadyCheck = null
  let lastLobby = null
  let lastSearching = false
  let playAgainTimer = null
  let playAgainScheduledKey = null
  let handledGameKey = null
  let lastSuggestion = null
  let lastSelfChampionId = 0
  let lastRoster = null
  const ROSTER_TTL_MS = 60 * 60 * 1000

  if (settingsStore) {
    const cs = settingsStore.get().champSelect || {}
    panelExpanded = cs.floatExpanded === true
  }

  function settings() {
    return settingsStore ? settingsStore.get() : {}
  }

  async function lcu(conn, apiPath, reqOptions = {}) {
    try {
      const res = await request(conn, apiPath, { timeout: 3500, ...reqOptions })
      if (!res || res.status < 200 || res.status >= 300) return null
      return res.json
    } catch {
      return null
    }
  }

  function captureRoster(state) {
    if (!state || !state.active) return
    const toEntry = (member, team) => {
      const id = Number(member && (member.championId || member.pickIntentId || member.championForStats)) || 0
      if (!id) return null
      const official = (names.names && names.names[String(id)]) || ''
      return { championId: id, championName: official || member.currentChampionName || '', team }
    }
    const myTeam = Array.isArray(state.myTeam) ? state.myTeam : []
    const selfMember = myTeam.find((m) => m && m.isSelf) || null
    const entries = []
    if (selfMember) {
      const row = toEntry(selfMember, 'self')
      if (row) entries.push(row)
    }
    for (const member of myTeam) {
      if (!member || member === selfMember) continue
      const row = toEntry(member, 'ally')
      if (row) entries.push(row)
    }
    for (const member of (Array.isArray(state.theirTeam) ? state.theirTeam : []).slice(0, 5)) {
      const row = toEntry(member, 'enemy')
      if (row) entries.push(row)
    }
    if (!entries.length) return
    lastRoster = {
      active: !!state.active,
      at: now(),
      phase: state.phase || '',
      queueId: Number(state.queueId) || 0,
      entries: entries.slice(0, 10),
    }
  }

  function getRoster() {
    if (!lastRoster) return { active: false, at: 0, phase: '', queueId: 0, entries: [] }
    if (!overlayState?.active && lastRoster.at && now() - lastRoster.at > ROSTER_TTL_MS) {
      lastRoster = null
      return { active: false, at: 0, phase: '', queueId: 0, entries: [] }
    }
    return { ...lastRoster, entries: lastRoster.entries.map((row) => ({ ...row })) }
  }

  function resetChampSelectState() {
    overlayState = null
    sideHintSentKey = null
    sentPickBanKey = null
    pendingPickBanKey = null
    if (pendingPickBanTimer) clearTimeout(pendingPickBanTimer)
    pendingPickBanTimer = null
    lastPanelJson = ''
  }

  function storeKey(puuid, mode, limit) {
    return `${puuid}|${mode}|${limit}`
  }

  function ensureTeammateStore(member, mode, limit) {
    if (!member || !member.puuid) return
    const key = storeKey(member.puuid, mode, limit)
    const existing = storeCache.get(key)
    if (existing && (existing.loading || existing.store)) return
    const entry = { store: null, loading: true, error: null, at: now() }
    storeCache.set(key, entry)
    if (storeCache.size > 60) {
      const first = storeCache.keys().next().value
      if (first && first !== key) storeCache.delete(first)
    }
    loadTeammateStore({ puuid: member.puuid, mode, limit })
      .then((loaded) => {
        entry.store = loaded.store
        entry.loading = false
        entry.at = now()
        scheduleTick(30)
      })
      .catch((error) => {
        entry.loading = false
        entry.error = (error && error.message) || '读取失败'
        entry.at = now()
        scheduleTick(30)
      })
  }

  function ensureOpgg(mode) {
    const targetMode = mode === 'aram' ? 'aram' : 'ranked'
    if (opggLoadedMode === targetMode) return Promise.resolve(true)
    if (opggLoading) return opggLoading
    if (opggFailedMode === targetMode && now() - opggFailedAt < 30000) return Promise.resolve(false)
    const load = opgg.getModeData(targetMode, { dataDir: options.dataDir })
      .then((result) => {
        if (!result || !result.list || !result.list.length) {
          opggFailedMode = targetMode
          opggFailedAt = now()
          return false
        }
        opggByChampion.clear()
        for (const entry of result.list) {
          const rows = opgg.selectRoleRows(entry).map((row) => ({
            role: row.role,
            roleLabel: opgg.roleLabel(row.role),
            tier: row.tier,
            roleRate: row.roleRate,
            play: row.play,
            winRate: row.winRate,
            counters: row.counters.slice(0, 3).map((counter) => ({
              championId: counter.championId,
              play: counter.play,
              win: counter.win,
              name: championName(counter.championId, names),
            })),
          }))
          opggByChampion.set(entry.championId, { entry, roles: rows, stale: !!result.stale })
        }
        opggLoadedMode = targetMode
        opggFailedMode = null
        return true
      })
      .catch(() => {
        opggFailedMode = targetMode
        opggFailedAt = now()
        return false
      })
      .finally(() => {
        if (opggLoading === load) opggLoading = null
        scheduleTick(40)
      })
    opggLoading = load
    return load
  }

  function buildPanelPayload() {
    const state = overlayState
    if (!state || !state.active) return null
    const s = settings()
    const mode = modeForQueue(state.queueId)
    const limit = Math.max(1, Number(s.defaultLoadCount) || 50)
    const opggMap = {}
    for (const member of state.theirTeam) {
      if (member.championId && opggByChampion.has(member.championId)) {
        const hit = opggByChampion.get(member.championId)
        opggMap[member.championId] = { roles: hit.roles, stale: hit.stale }
      }
    }
    const samplesByPuuid = {}
    for (const member of state.myTeam) {
      if (!member.puuid) continue
      const entry = storeCache.get(storeKey(member.puuid, mode, limit))
      if (!entry || !entry.store) continue
      if (entry.at && now() - entry.at > STORE_TTL_MS) {
        storeCache.delete(storeKey(member.puuid, mode, limit))
        continue
      }
      samplesByPuuid[member.puuid] = summarizeTeammateSample({
        store: entry.store,
        puuid: member.puuid,
        mode,
        limit,
        currentChampionId: member.championForStats || 0,
      })
    }
    return mergeOverlayPayload({ state, samplesByPuuid, names, opggByChampion: opggMap, settings: s })
  }

  function publishPanel(force = false) {
    if (!floatWindow || !panelExpanded) return
    const payload = buildPanelPayload()
    if (!payload) return
    const json = JSON.stringify(payload)
    if (!force && json === lastPanelJson) return
    lastPanelJson = json
    if (typeof floatWindow.sendPanel === 'function') floatWindow.sendPanel(payload)
  }

  function publishCapsule({ phase, readyCheck, lobby, searching, force = false } = {}) {
    const s = settings()
    const cs = s.champSelect || {}
    const capsule = buildCapsuleState({
      phase,
      connected,
      readyCheck,
      lobby,
      searching,
      settings: s,
      timer: overlayState && overlayState.active ? overlayState.timer : null,
      sideLabel: overlayState && overlayState.active ? overlayState.sideLabel : '',
      names,
      now: now(),
    })
    const visible = !!capsule.visible && cs.overlayEnabled !== false
    const payload = { ...capsule, visible, expanded: panelExpanded }
    const json = JSON.stringify(payload)
    if (force || json !== lastCapsuleJson) {
      lastCapsuleJson = json
      if (floatWindow && typeof floatWindow.sendState === 'function') floatWindow.sendState(payload)
      const mainState = { active: phase === 'ChampSelect', phase, sideLabel: payload.sideLabel, capsule: payload }
      const mainJson = JSON.stringify(mainState)
      if (force || mainJson !== lastMainStateJson) {
        lastMainStateJson = mainJson
        broadcast('ingame:state', mainState)
      }
    }
    if (floatWindow) {
      if (visible) {
        if (typeof floatWindow.show === 'function') floatWindow.show(payload)
      } else if (typeof floatWindow.hide === 'function') {
        floatWindow.hide()
        lastPanelJson = ''
      }
    }
    return payload
  }

  async function handleSideHint(conn, state) {
    const s = settings()
    if (!s.champSelect || !s.champSelect.sendSideHint) return
    if (!state.sideHint) return
    const key = `${state.queueId}|${state.myTeam.map((m) => m.puuid || m.cellId).join('|')}`
    if (sideHintSentKey === key) return
    sideHintSentKey = key
    try {
      if (chatService && typeof chatService.sendSuggestionLines === 'function') {
        await chatService.sendSuggestionLines([state.sideHint])
        broadcast('ingame:notice', { type: 'side-hint', ok: true, text: state.sideHint })
      }
    } catch (error) {
      sideHintSentKey = null
      broadcast('ingame:notice', { type: 'side-hint', ok: false, text: (error && error.message) || '阵营提示发送失败' })
    }
  }

  async function runPickBanPatch(conn, plan) {
    if (!conn || !plan) return false
    const res = await request(conn, `/lol-champ-select/v1/session/actions/${plan.actionId}`, {
      method: 'PATCH',
      body: plan.body,
      timeout: 4000,
    })
    const ok = res && res.status >= 200 && res.status < 300
    if (ok) sentPickBanKey = plan.key
    return ok
  }

  async function handleAutoPickBan(conn, session) {
    const s = settings()
    const config = s.autoPickBan || {}
    if (!config.enabled) return
    const plan = planAutoPickBan({ session, config, now: now(), lastRequest: sentPickBanKey })
    if (!plan) return
    if (plan.delayMs > 0 && String(plan.kind).startsWith('wait-then-complete')) {
      if (pendingPickBanKey === plan.key) return
      pendingPickBanKey = plan.key
      if (pendingPickBanTimer) clearTimeout(pendingPickBanTimer)
      pendingPickBanTimer = setTimeout(async () => {
        pendingPickBanTimer = null
        pendingPickBanKey = null
        if (stopped) return
        try {
          const currentConn = await discover({ force: false })
          if (!currentConn) return
          const freshSession = await lcu(currentConn, '/lol-champ-select/v1/session')
          if (!freshSession) return
          const actions = Array.isArray(freshSession.actions) ? freshSession.actions : []
          let stillValid = false
          for (const group of actions) {
            if (!Array.isArray(group)) continue
            const hit = group.find((a) => a && Number(a.id) === Number(plan.actionId))
            if (hit && hit.isInProgress && !hit.completed) stillValid = true
          }
          if (stillValid) {
            await runPickBanPatch(currentConn, { ...plan, body: plan.body, kind: String(plan.kind).replace(/^wait-then-/, ''), delayMs: 0 })
            scheduleTick(40)
          }
        } catch {
          /* ignore */
        }
      }, Math.max(0, plan.delayMs))
      return
    }
    await runPickBanPatch(conn, plan)
  }

  async function tick() {
    if (ticking || stopped) return
    ticking = true
    try {
      const conn = await discover({ force: false })
      if (!conn) {
        connected = false
        if (overlayState) resetChampSelectState()
        lastReadyCheck = null
        lastLobby = null
        lastSearching = false
        publishCapsule({ phase: '', readyCheck: null, lobby: null, searching: false })
        return
      }
      connected = true
      const phaseRaw = await lcu(conn, '/lol-gameflow/v1/gameflow-phase')
      const phase = typeof phaseRaw === 'string' ? phaseRaw.replace(/"/g, '') : (phaseRaw && phaseRaw.phase) || ''
      currentPhase = phase
      if (watch && typeof watch.setPhase === 'function') watch.setPhase(phase)
      const s = settings()

      // 自动接受准备（只在大厅/匹配/准备确认阶段查询）
      let readyCheck = null
      if (phase === 'Lobby' || phase === 'Matchmaking' || phase === 'ReadyCheck') {
        readyCheck = await lcu(conn, '/lol-matchmaking/v1/ready-check')
        const accept = readyCheckDecision({ readyCheck, settings: s, acceptedKey: readyCheckAcceptedKey })
        if (accept) {
          const res = await request(conn, '/lol-matchmaking/v1/ready-check/accept', { method: 'POST' })
          if (res && res.status >= 200 && res.status < 300) {
            readyCheckAcceptedKey = accept.key
            broadcast('ingame:notice', { type: 'auto-accept', ok: true, text: '已自动接受对局' })
            scheduleTick(150)
          }
        } else if (!readyCheck || readyCheck.state !== 'InProgress') {
          readyCheckAcceptedKey = null
        }
      } else {
        readyCheckAcceptedKey = null
      }
      lastReadyCheck = readyCheck

      // 自动开始匹配
      let lobby = null
      let searching = false
      if (phase === 'Lobby') {
        if (!lobbyPhaseActive) {
          lobbyPhaseActive = true
          lobbyEnteredAt = now()
          startedLobbyKey = null
        }
        lobby = await lcu(conn, '/lol-lobby/v2/lobby')
        const searchState = await lcu(conn, '/lol-lobby/v2/lobby/matchmaking/search/state')
        searching = ['Searching', 'Found', 'InProgress', 'ReadyCheck'].includes(String(searchState && (searchState.state || searchState)))
        if (now() - lobbyEnteredAt >= 1500) {
          const decision = autoStartDecision({ phase, lobby, settings: s, searching, startedLobbyKey })
          if (decision) {
            const res = await request(conn, '/lol-lobby/v2/lobby/matchmaking/search', { method: 'POST' })
            if (res && res.status >= 200 && res.status < 300) {
              startedLobbyKey = decision.key
              searching = true
              broadcast('ingame:notice', { type: 'auto-start', ok: true, text: '已自动开始匹配' })
              scheduleTick(150)
            }
          }
        }
      } else {
        lobbyPhaseActive = false
        lobbyEnteredAt = 0
        startedLobbyKey = null
      }
      lastLobby = lobby
      lastSearching = searching

      // 自动返回房间
      if (PLAY_AGAIN_DELAYS[phase]) {
        const flow = await lcu(conn, '/lol-gameflow/v1/session')
        const gameId = flow && flow.gameData && flow.gameData.gameId
        const gameKey = String(gameId || 'current')
        const decision = playAgainDecision({ phase, settings: s, gameKey, handledGameKey })
        if (decision) {
          const scheduleKey = `${gameKey}:${phase}`
          if (playAgainScheduledKey !== scheduleKey) {
            if (playAgainTimer) clearTimeout(playAgainTimer)
            playAgainScheduledKey = scheduleKey
            playAgainTimer = setTimeout(async () => {
              playAgainTimer = null
              if (stopped) return
              try {
                const currentConn = await discover({ force: false })
                if (!currentConn) return
                const currentPhaseRaw = await lcu(currentConn, '/lol-gameflow/v1/gameflow-phase')
                const currentPhaseNow = typeof currentPhaseRaw === 'string' ? currentPhaseRaw.replace(/"/g, '') : ''
                if (!PLAY_AGAIN_DELAYS[currentPhaseNow]) return
                const res = await request(currentConn, '/lol-lobby/v2/play-again', { method: 'POST' })
                if (res && res.status >= 200 && res.status < 300) {
                  handledGameKey = gameKey
                  broadcast('ingame:notice', { type: 'auto-play-again', ok: true, text: '已自动返回房间' })
                }
              } catch {
                /* ignore */
              }
            }, decision.delayMs)
          }
        }
      } else if (playAgainTimer) {
        clearTimeout(playAgainTimer)
        playAgainTimer = null
        playAgainScheduledKey = null
      }

      // 选人阶段
      if (phase === 'ChampSelect') {
        const [session, gameflow] = await Promise.all([
          lcu(conn, '/lol-champ-select/v1/session'),
          lcu(conn, '/lol-gameflow/v1/session'),
        ])
        if (session && Array.isArray(session.myTeam)) {
          const selfPuuid = (conn.summoner && conn.summoner.puuid) || conn.puuid || ''
          const next = parseChampSelectState({ session, gameflow, phase, selfPuuid })
          overlayState = next
          captureRoster(next)
          const selfMember = next.myTeam.find((m) => m.isSelf)
          if (selfMember && selfMember.championForStats) lastSelfChampionId = Number(selfMember.championForStats) || 0
          try { await handleAutoPickBan(conn, session) } catch { /* ignore */ }
          await handleSideHint(conn, next)
          if (panelExpanded) {
            const mode = modeForQueue(next.queueId)
            const limit = Math.max(1, Number(s.defaultLoadCount) || 50)
            for (const member of next.myTeam) ensureTeammateStore(member, mode, limit)
            ensureOpgg(OPGG_MODE_BY_QUEUE(next.queueId))
          }
        } else if (overlayState && overlayState.active) {
          resetChampSelectState()
        }
      } else if (overlayState && overlayState.active) {
        resetChampSelectState()
      }

      publishCapsule({ phase, readyCheck, lobby, searching })
      if (panelExpanded && overlayState && overlayState.active) publishPanel()
      else lastPanelJson = ''
    } catch (error) {
      /* 轮询失败不中断监听 */
    } finally {
      ticking = false
    }
  }

  function scheduleTick(delay = 80) {
    if (stopped) return
    if (tickTimer) clearTimeout(tickTimer)
    tickTimer = setTimeout(() => {
      tickTimer = null
      tick()
    }, Math.max(0, delay))
    if (tickTimer && typeof tickTimer.unref === 'function') tickTimer.unref()
  }

  const watch = options.watch || createLcuWatch({
    discover,
    request,
    fallbackMs: FALLBACK_MS,
    onEvent: () => scheduleTick(80),
    onPhase: (phase) => {
      currentPhase = phase
      scheduleTick(50)
    },
    onFallback: () => scheduleTick(0),
    onConnected: () => scheduleTick(0),
    log: (message) => console.log(message),
  })

  function start() {
    if (!stopped) return
    stopped = false
    watch.start()
    scheduleTick(0)
    broadcast('ingame:service', { running: true })
  }

  function stop() {
    stopped = true
    if (tickTimer) clearTimeout(tickTimer)
    tickTimer = null
    if (pendingPickBanTimer) clearTimeout(pendingPickBanTimer)
    if (playAgainTimer) clearTimeout(playAgainTimer)
    pendingPickBanTimer = null
    playAgainTimer = null
    try { watch.stop() } catch { /* ignore */ }
    if (floatWindow && typeof floatWindow.hide === 'function') floatWindow.hide()
  }

  function refresh() {
    scheduleTick(0)
  }

  function setExpanded(flag) {
    const next = !!flag
    if (panelExpanded === next) return
    panelExpanded = next
    lastPanelJson = ''
    scheduleTick(0)
  }

  function getState() {
    const s = settings()
    const capsule = buildCapsuleState({
      phase: currentPhase,
      connected,
      readyCheck: lastReadyCheck,
      lobby: lastLobby,
      searching: lastSearching,
      settings: s,
      timer: overlayState && overlayState.active ? overlayState.timer : null,
      sideLabel: overlayState && overlayState.active ? overlayState.sideLabel : '',
      names,
      now: now(),
    })
    const cs = s.champSelect || {}
    return { ...capsule, visible: !!capsule.visible && cs.overlayEnabled !== false, expanded: panelExpanded }
  }

  function getPanel() {
    return buildPanelPayload()
  }

  async function sendSuggestion(championId) {
    const state = overlayState
    if (!state || !state.active) return { ok: false, error: '当前不在选人阶段' }
    const targetId = Number(championId) || 0
    const member = state.theirTeam.find((m) => (targetId ? Number(m.championId) === targetId : m.championId > 0))
    if (!member || !member.championId) return { ok: false, error: '敌方还没有选择英雄' }
    await ensureOpgg(OPGG_MODE_BY_QUEUE(state.queueId))
    const hit = opggByChampion.get(member.championId)
    if (!hit || !hit.entry) return { ok: false, error: '暂无该英雄的韩服数据' }
    const lines = buildSuggestionLines({ championId: member.championId, entry: hit.entry, names })
    if (!lines.length || lines[0].includes('暂无韩服数据')) return { ok: false, error: '暂无该英雄的韩服数据' }
    if (!chatService || typeof chatService.sendSuggestionLines !== 'function') {
      return { ok: false, error: '聊天服务不可用' }
    }
    try {
      const sent = await chatService.sendSuggestionLines(lines)
      lastSuggestion = { ok: true, lines, championId: member.championId, at: now() }
      broadcast('ingame:suggest:result', lastSuggestion)
      return { ok: true, lines, transport: sent && sent.transport }
    } catch (error) {
      const failure = { ok: false, error: (error && error.message) || '发送建议失败', lines, championId: member.championId, at: now() }
      lastSuggestion = failure
      broadcast('ingame:suggest:result', failure)
      return failure
    }
  }

  return {
    start,
    stop,
    tick,
    refresh,
    setExpanded,
    getState,
    getPanel,
    getRoster,
    sendSuggestion,
    scheduleTick,
    getLastSuggestion: () => lastSuggestion,
    getSelfChampionId: () => lastSelfChampionId,
    getExpanded: () => panelExpanded,
    setFloatWindow: (next) => { floatWindow = next },
  }
}

module.exports = { createInGameService, FALLBACK_MS, pickBanSummary, roleKeyForPosition }
