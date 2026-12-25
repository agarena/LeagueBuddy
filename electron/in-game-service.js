'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { lcuRequest } = require('../core/lcu/api')
const connection = require('../core/lcu/connection')
const { parseChampSelectState, mergeOverlayPayload, roleKeyForPosition, computePartyGroups } = require('../core/in-game/champ-select')
const { modeForQueue, loadTeammateStore, summarizeTeammateSample } = require('../core/in-game/teammate-sample')
const opgg = require('../core/in-game/opgg-kr')
const { buildSuggestionLines, championName } = require('../core/in-game/suggestion')
const { planAutoPickBan } = require('../core/in-game/auto-pick-ban')
const { buildCapsuleState, pickBanSummary, isInGamePhase } = require('../core/in-game/capsule')
const { buildInGameRoster, normalizeRankedStats } = require('../core/matches/live')
const { normalizeLiveGame, matchLivePlayer } = require('../core/in-game/in-game-live')
const { fetchLiveGameData } = require('../core/in-game/live-client')
const { createLcuWatch, DEFAULT_SUBSCRIPTIONS } = require('../core/in-game/lcu-watch')
const { createSurrenderProbe, PROBE_SUBSCRIPTIONS } = require('../core/in-game/surrender-probe')
const { createEventRuleEngine, extractSnapshot } = require('../core/in-game/event-rules')
const { createClipTriggerDetector } = require('../core/in-game/clip-trigger')
const { createEventEmitter } = require('../core/ai/event-log')
const { getFriendSnapshot } = require('../core/matches/friends')
const {
  PLAY_AGAIN_DELAYS,
  readyCheckDecision,
  readyCheckDeclinedBySelf,
  autoStartDecision,
  playAgainDecision,
  reconnectDecision,
  preEndMissionDecision,
} = require('../core/in-game/lobby-automation')
const {
  getAutoStartPause,
  pauseAutoStart,
  clearAutoStartPause,
  isAutoStartPaused,
} = require('../core/in-game/auto-start-pause')
const {
  normalizeHonorBallot,
  honorKey,
  normalizeEogMembers,
  buildHonorPlan,
  honorBallotRequest,
} = require('../core/in-game/honor')

const FALLBACK_MS = 4000
const OPGG_MODE_BY_QUEUE = (queueId) => (modeForQueue(queueId) === 'aram' ? 'aram' : 'ranked')
const SELECT_POSITION_ALIASES = { top: 'TOP', jungle: 'JUNGLE', middle: 'MIDDLE', mid: 'MIDDLE', bottom: 'BOTTOM', adc: 'BOTTOM', bot: 'BOTTOM', utility: 'UTILITY', support: 'UTILITY', sup: 'UTILITY' }
const SELECT_POSITION_LABELS = { TOP: '上路', JUNGLE: '打野', MIDDLE: '中路', BOTTOM: '下路', UTILITY: '辅助' }
const SELECT_POSITION_ROLE_KEYS = { TOP: 'top', JUNGLE: 'jungle', MIDDLE: 'mid', BOTTOM: 'bottom', UTILITY: 'utility' }

function normalizeSelectPosition(value) {
  const raw = String(value || '').trim().toLowerCase()
  return SELECT_POSITION_ALIASES[raw] || ''
}

function selectMemberPositionLabel(position) {
  return SELECT_POSITION_LABELS[position] || ''
}

function selectMemberRoleKey(position) {
  return SELECT_POSITION_ROLE_KEYS[position] || ''
}
const STORE_TTL_MS = 30 * 60 * 1000
const NAME_TTL_MS = 10 * 60 * 1000
const RANK_TTL_MS = 5 * 60 * 1000
const QUEUE_LABELS = { 420: '单双排位', 440: '灵活组排', 430: '匹配模式', 400: '匹配模式', 450: '极地大乱斗', 2400: '海克斯大乱斗', 2410: '海克斯大乱斗', 2450: '海克斯大乱斗' }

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
  const fetchLive = typeof options.fetchLiveGameData === 'function' ? options.fetchLiveGameData : fetchLiveGameData
  const isLowSpec = typeof options.getLowSpecMode === 'function' ? options.getLowSpecMode : () => false
  const teammateStoreLoader = typeof options.loadTeammateStore === 'function' ? options.loadTeammateStore : loadTeammateStore
  const names = loadNames()
  if (options.dataDir) opgg.configure({ dataDir: options.dataDir })
  const eventLog = options.eventLog || options.aiEventLog || null
  const events = createEventEmitter({ eventLog, now })
  const EVENT_SOURCE = 'in-game-service'

  let stopped = true
  let ticking = false
  let pendingTick = false
  let tickTimer = null
  let heartbeatTimer = null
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
  let pendingAutoAccept = null
  let lobbyEnteredAt = 0
  let lobbyPhaseActive = false
  let startedLobbyKey = null
  let lastReadyCheck = null
  let lastLobby = null
  let lastSearching = false
  let lastSelfPuuid = ''
  let lastSelfSummonerId = null
  let currentPartyPuids = []
  let playAgainTimer = null
  let playAgainScheduledKey = null
  let handledGameKey = null
  let honorBusy = false
  let honorHandledKey = ''
  let preEndHandledKey = ''
  let reconnectTimer = null
  let reconnectKey = ''
  let lastReconnectFailed = false
  let lastSuggestion = null
  let lastSelfChampionId = 0
  let liveGameSession = null
  let lastLiveSummary = null

  // 对局中状态：LCU 阵容 + Live Client Data（时间/KDA/补刀）
  let inGameRoster = null
  let inGameQueueId = 0
  let inGamePhaseActive = false
  let lastSelectRoster = null
  let liveSnapshot = null
  let liveTimer = null
  let liveFetching = false
  let queueStartedAt = 0
  let queueMusicMutedByUs = false
  const queueMusicMarker = options.dataDir ? path.join(options.dataDir, 'queue-music-muted.json') : ''
  const eventRuleEngine = options.eventRuleEngine || createEventRuleEngine()
  const clipService = options.clipService || null
  const clipDetector = options.clipTriggerDetector || createClipTriggerDetector()
  let recentRuleHits = []
  let lastRulesStateJson = ''
  let lastRuleChatAt = 0
  const nameCache = new Map()
  const rankCache = new Map()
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
    if (pendingAutoAccept && pendingAutoAccept.timer) clearTimeout(pendingAutoAccept.timer)
    pendingAutoAccept = null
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
    teammateStoreLoader({ puuid: member.puuid, mode, limit })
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

  function aliasesFor(puuid) {
    const entry = puuid ? nameCache.get(puuid) : null
    const value = entry && entry.value
    if (!value) return []
    const names = []
    if (value.gameName) names.push(value.gameName)
    if (value.gameName && value.tagLine) names.push(value.gameName + '#' + value.tagLine)
    return names
  }

  function updatePartyFromLobby(lobby) {
    if (!lobby || !Array.isArray(lobby.members)) return
    const list = lobby.members.map((m) => m && m.puuid).filter(Boolean)
    if (list.length) currentPartyPuids = [...new Set(list)]
  }

  function ensureName(conn, puuid) {
    if (!conn || !puuid) return
    const hit = nameCache.get(puuid)
    if (hit && (hit.loading || now() - hit.at < NAME_TTL_MS)) return
    const entry = { loading: true, value: hit ? hit.value : null, at: hit ? hit.at : 0 }
    nameCache.set(puuid, entry)
    lcu(conn, '/lol-summoner/v2/summoners/puuid/' + encodeURIComponent(puuid)).then((json) => {
      entry.loading = false
      entry.at = now()
      if (json) entry.value = { gameName: json.gameName || json.displayName || '', tagLine: json.tagLine || '', level: Number(json.summonerLevel) || null }
      scheduleTick(30)
    })
  }

  function ensureRank(conn, puuid) {
    if (!conn || !puuid) return
    const hit = rankCache.get(puuid)
    if (hit && (hit.loading || now() - hit.at < RANK_TTL_MS)) return
    const entry = { loading: true, value: hit ? hit.value : '', at: hit ? hit.at : 0 }
    rankCache.set(puuid, entry)
    lcu(conn, '/lol-ranked/v1/ranked-stats/' + encodeURIComponent(puuid)).then((json) => {
      entry.loading = false
      entry.at = now()
      if (json) {
        const stats = normalizeRankedStats(json)
        const best = stats.solo || stats.flex
        entry.value = best ? best.label : ''
      }
      scheduleTick(30)
    })
  }

  function buildInGameSummary() {
    const roster = inGameRoster
    const live = liveSnapshot
    const allyKey = (roster && roster.allyKey) || 'TEAM-100'
    const enemyKey = allyKey === 'TEAM-100' ? 'TEAM-200' : 'TEAM-100'
    const selfMember = roster && Array.isArray(roster.members) ? roster.members.find((member) => member.isSelf) : null
    let selfLive = null
    if (live) {
      selfLive = matchLivePlayer(selfMember, live, aliasesFor(selfMember && selfMember.puuid)) || live.self || null
    }
    return {
      time: live ? Math.max(0, Math.round(live.time)) : 0,
      allyKills: live ? (live.teamKills[allyKey] || 0) : 0,
      enemyKills: live ? (live.teamKills[enemyKey] || 0) : 0,
      allyIsBlue: allyKey === 'TEAM-100',
      queueLabel: QUEUE_LABELS[Number(inGameQueueId)] || '',
      self: selfLive ? {
        championName: (selfMember && championName(selfMember.championId, names)) || selfLive.championName || '',
        kills: selfLive.kills,
        deaths: selfLive.deaths,
        assists: selfLive.assists,
      } : null,
    }
  }

  // ---- AI 事件上报：只在进入 / 离开对局时写事实；未注入 eventLog 时 emitter 自动跳过 ----
  function emitLiveEvent(type, facts, meta = {}) {
    try {
      return events.emit(type, facts, { source: EVENT_SOURCE, ...meta })
    } catch {
      return null
    }
  }

  function emitGameStarted(roster, flow) {
    const gameId = flow && flow.gameData && flow.gameData.gameId != null ? flow.gameData.gameId : null
    const self = roster && Array.isArray(roster.members) ? roster.members.find((member) => member && member.isSelf) : null
    const selfChampionId = Number(self && self.championId) || 0
    const queueId = Number(inGameQueueId) || Number(roster && roster.gameInfo && roster.gameInfo.queueId) || 0
    const gameMode = String(
      (roster && roster.gameInfo && roster.gameInfo.gameMode) ||
      (liveSnapshot && liveSnapshot.mode) ||
      (lastSelectRoster && lastSelectRoster.state && lastSelectRoster.state.gameMode) ||
      ''
    )
    const mapName = String((liveSnapshot && liveSnapshot.mapName) || '')
    const at = now()
    liveGameSession = { at, gameId }
    emitLiveEvent('live.game_started', {
      at,
      queueId,
      gameMode,
      mapName,
      selfChampionId,
      selfChampionName: selfChampionId ? (championName(selfChampionId, names) || '') : '',
    }, { gameId })
  }

  function emitGameEnded() {
    const summary = lastLiveSummary || buildInGameSummary()
    const gameId = liveGameSession && liveGameSession.gameId != null ? liveGameSession.gameId : null
    emitLiveEvent('live.game_ended', {
      at: now(),
      queueId: Number(inGameQueueId) || 0,
      gameTime: Math.max(0, Math.round(Number(summary && summary.time) || 0)),
      result: 'unknown',
      allyKills: Number(summary && summary.allyKills) || 0,
      enemyKills: Number(summary && summary.enemyKills) || 0,
    }, { gameId })
    liveGameSession = null
    lastLiveSummary = null
  }

  function buildInGamePanelPayload() {
    const roster = inGameRoster
    if (!roster || !Array.isArray(roster.members) || !roster.members.length) return null
    const s = settings()
    const mode = modeForQueue(inGameQueueId)
    const limit = Math.max(1, Number(s.defaultLoadCount) || 50)
    const live = liveSnapshot
    const allyKey = roster.allyKey || 'TEAM-100'
    const selectMembers = []
    const selectState = lastSelectRoster && lastSelectRoster.state
    if (selectState) {
      for (const row of [...(Array.isArray(selectState.myTeam) ? selectState.myTeam : []), ...(Array.isArray(selectState.theirTeam) ? selectState.theirTeam : [])]) {
        if (row) selectMembers.push(row)
      }
    }
    const findSelectMember = (member) => {
      if (!member || !selectMembers.length) return null
      return selectMembers.find((row) => (
        (member.puuid && row.puuid && row.puuid === member.puuid) ||
        (member.cellId != null && row.cellId != null && Number(row.cellId) === Number(member.cellId))
      )) || null
    }
    const makeRow = (member, isEnemy) => {
      const puuid = member.puuid || ''
      const nameEntry = puuid ? nameCache.get(puuid) : null
      const nameValue = (nameEntry && nameEntry.value) || null
      const livePlayer = matchLivePlayer(member, live, aliasesFor(puuid))
      const entry = puuid ? storeCache.get(storeKey(puuid, mode, limit)) : null
      let sample = null
      if (entry && entry.store && (!entry.at || now() - entry.at <= STORE_TTL_MS)) {
        sample = summarizeTeammateSample({
          store: entry.store,
          puuid,
          mode,
          limit,
          currentChampionId: member.championId || 0,
        })
      }
      const rankEntry = puuid ? rankCache.get(puuid) : null
      const selectMember = findSelectMember(member)
      const assignedPosition = normalizeSelectPosition(
        member.assignedPosition ||
        (selectMember && selectMember.assignedPosition) ||
        (livePlayer && livePlayer.position) ||
        ''
      )
      const opggHit = isEnemy && member.championId ? opggByChampion.get(member.championId) : null
      return {
        cellId: member.cellId,
        puuid,
        isSelf: !!member.isSelf,
        championId: member.championId || 0,
        championName: championName(member.championId, names) || (livePlayer && livePlayer.championName) || '',
        playerName: (nameValue && (nameValue.gameName || '')) || (livePlayer && (livePlayer.riotIdGameName || livePlayer.summonerName)) || '',
        rankText: (rankEntry && rankEntry.value) || '',
        assignedPosition,
        assignedPositionLabel: selectMemberPositionLabel(assignedPosition),
        roleKey: selectMemberRoleKey(assignedPosition),
        sample,
        opgg: opggHit ? { roles: opggHit.roles, stale: !!opggHit.stale } : null,
        suggestionReady: !!(opggHit && Array.isArray(opggHit.roles) && opggHit.roles.length),
        live: livePlayer
          ? { kills: livePlayer.kills, deaths: livePlayer.deaths, assists: livePlayer.assists, cs: livePlayer.cs, level: livePlayer.level, dead: livePlayer.dead }
          : null,
        loading: !sample && !!puuid,
      }
    }
    const rows = roster.members.map((member) => ({
      row: makeRow(member, (member.teamKey || '') !== allyKey),
      teamKey: member.teamKey || '',
    }))
    const myTeam = rows.filter((item) => item.teamKey === allyKey).map((item) => item.row)
    const theirTeam = rows.filter((item) => item.teamKey !== allyKey).map((item) => item.row)
    const enemyKey = allyKey === 'TEAM-100' ? 'TEAM-200' : 'TEAM-100'
    const allyKills = live ? (live.teamKills[allyKey] || 0) : 0
    const enemyKills = live ? (live.teamKills[enemyKey] || 0) : 0
    const selfRow = myTeam.find((row) => row.isSelf) || null
    const cs = s.champSelect || {}
    return {
      active: true,
      stage: 'in-game',
      queueId: inGameQueueId,
      side: allyKey === 'TEAM-100' ? 'blue' : 'red',
      sideLabel: allyKey === 'TEAM-100' ? '蓝色方（左下侧）' : '红色方（右上侧）',
      game: {
        time: live ? Math.max(0, Math.round(live.time)) : 0,
        allyKills,
        enemyKills,
        allyIsBlue: allyKey === 'TEAM-100',
        queueLabel: QUEUE_LABELS[Number(inGameQueueId)] || '',
        self: selfRow && selfRow.live
          ? { championName: selfRow.championName, kills: selfRow.live.kills, deaths: selfRow.live.deaths, assists: selfRow.live.assists, cs: selfRow.live.cs }
          : null,
      },
      myTeam,
      theirTeam,
      settings: {
        showTeammates: cs.showTeammates !== false,
        showEnemies: cs.showEnemies !== false,
        showSide: cs.showSide !== false,
        showItems: cs.showItems !== false,
        showCommonChampions: cs.showCommonChampions !== false,
        suggestButton: cs.suggestButton !== false,
      },
    }
  }

  function rosterFromChampSelect(state) {
    if (!state || !state.active) return null
    const allyKey = state.side === 'red' ? 'TEAM-200' : 'TEAM-100'
    const enemyKey = allyKey === 'TEAM-100' ? 'TEAM-200' : 'TEAM-100'
    const mapMembers = (list, teamKey, championOf) => (Array.isArray(list) ? list : []).map((member) => ({
      cellId: member.cellId,
      puuid: member.puuid,
      isSelf: !!member.isSelf,
      teamKey,
      championId: championOf(member),
      assignedPosition: member.assignedPosition || '',
      assignedPositionLabel: member.assignedPositionLabel || '',
      roleKey: member.roleKey || '',
    }))
    const members = [
      ...mapMembers(state.myTeam, allyKey, (member) => member.championId || member.pickIntentId || 0),
      ...mapMembers(state.theirTeam, enemyKey, (member) => member.championId || 0),
    ].filter((member) => member.puuid)
    if (!members.length) return null
    return { stage: 'in-game', allyKey, handoff: true, members, gameInfo: { queueId: state.queueId || 0 } }
  }

  function publishCurrent() {
    publishCapsule({ phase: currentPhase, readyCheck: lastReadyCheck, lobby: lastLobby, searching: lastSearching })
    const hasSelect = !!(overlayState && overlayState.active)
    const hasGame = isInGamePhase(currentPhase) && !!inGameRoster
    const hasLobby = ['Lobby', 'Matchmaking', 'ReadyCheck'].includes(currentPhase) && !!(lastLobby && Array.isArray(lastLobby.members) && lastLobby.members.length)
    if (panelExpanded && (hasSelect || hasGame || hasLobby)) publishPanel()
  }

  function rulesConfig() {
    const cfg = settings() && settings().eventRules
    if (!cfg || typeof cfg !== 'object') return { enabled: false, rules: [] }
    return { enabled: !!cfg.enabled, rules: Array.isArray(cfg.rules) ? cfg.rules : [] }
  }

  function getRulesState() {
    const cfg = rulesConfig()
    let engineState = null
    try { engineState = eventRuleEngine.getState() } catch { engineState = null }
    return {
      active: !!inGamePhaseActive && !!cfg.enabled,
      enabled: !!cfg.enabled,
      gameTime: engineState ? engineState.gameTime : 0,
      mapName: engineState ? engineState.mapName : '',
      watched: engineState && Array.isArray(engineState.watched) ? engineState.watched : [],
      recent: recentRuleHits.slice(0, 8),
    }
  }

  function publishRulesState(force = false) {
    const payload = getRulesState()
    const json = JSON.stringify(payload)
    if (!force && json === lastRulesStateJson) return
    lastRulesStateJson = json
    broadcast('ingame:rules:state', payload)
  }

  function resetEventRules(forcePublish = false) {
    try { eventRuleEngine.reset() } catch { /* ignore */ }
    try { clipDetector.reset() } catch { /* ignore */ }
    recentRuleHits = []
    lastRulesStateJson = ''
    if (forcePublish) publishRulesState(true)
  }

  function sendRuleChat(text, channel) {
    if (!text || !chatService || typeof chatService.sendLines !== 'function') return
    const nowMs = now()
    if (nowMs - lastRuleChatAt < 2500) return
    lastRuleChatAt = nowMs
    Promise.resolve()
      .then(() => chatService.sendLines([text], { channel: channel === 'all' ? 'all' : 'team', purpose: 'rule' }))
      .catch(() => {})
  }

  function handleRuleHit(hit) {
    if (!hit) return
    const entry = {
      ruleId: hit.ruleId || '',
      ruleName: hit.ruleName || '',
      type: hit.type || '',
      key: hit.key || '',
      text: hit.text || '',
      gameTime: Math.round(Number(hit.gameTime) || 0),
      at: now(),
      player: hit.player || null,
      actions: [],
    }
    for (const action of Array.isArray(hit.actions) ? hit.actions : []) {
      if (!action || !action.type) continue
      if (action.type === 'notice') {
        if (action.text) broadcast('ingame:notice', { type: 'rule', ok: true, text: action.text, ruleId: hit.ruleId || '' })
        entry.actions.push({ type: 'notice', text: action.text || '' })
      } else if (action.type === 'mark') {
        entry.actions.push({ type: 'mark' })
      } else if (action.type === 'chat' || action.type === 'question') {
        const text = action.text || (action.type === 'question' ? '?' : '')
        const channel = action.channel === 'all' ? 'all' : 'team'
        if (text) {
          entry.actions.push({ type: action.type, text, channel })
          sendRuleChat(text, channel)
        }
      }
    }
    recentRuleHits = [entry, ...recentRuleHits].slice(0, 12)
    publishRulesState()
  }

  function processLiveRules(raw) {
    if (!raw) return
    const cfg = rulesConfig()
    if (!cfg.enabled || !cfg.rules.length) {
      const st = eventRuleEngine.getState()
      if (st.gameTime || st.watched.length) resetEventRules(false)
      publishRulesState()
      return
    }
    let friendPuuids = []
    try {
      const snap = getFriendSnapshot({ dataDir: options.dataDir, selfPuuid: lastSelfPuuid })
      friendPuuids = [...(snap.friendPuuids || [])]
    } catch { friendPuuids = [] }
    let result = null
    try {
      result = eventRuleEngine.update(raw, {
        selfPuuid: lastSelfPuuid,
        partyPuuids: currentPartyPuids,
        friendPuuids,
        enabled: cfg.enabled,
        rules: cfg.rules,
      })
    } catch { result = null }
    if (!result) return
    for (const hit of Array.isArray(result.hits) ? result.hits : []) handleRuleHit(hit)
    publishRulesState()
  }

  function processClipTriggers(raw) {
    if (!raw || !clipService) return
    const clip = settings() && settings().clipRecorder
    if (!clip || !clip.enabled) return
    let snapshot = null
    try { snapshot = extractSnapshot(raw) } catch { return }
    if (!snapshot) return
    const active = raw.activePlayer || {}
    const selfNames = [active.summonerName, active.riotId, active.riotIdGameName].filter(Boolean)
    let triggers = []
    try {
      triggers = clipDetector.update(snapshot, { selfPuuid: lastSelfPuuid, selfNames })
    } catch { triggers = [] }
    for (const trigger of Array.isArray(triggers) ? triggers : []) {
      if (!trigger) continue
      if (trigger.reason === 'pentakill' && clip.onPentakill === false) continue
      if (trigger.reason === 'death' && clip.onDeath === false) continue
      try {
        clipService.requestClip({ reason: trigger.reason, durationSec: clip.durationSec, gameTime: trigger.gameTime })
      } catch { /* 录制失败不影响对局 */ }
    }
  }

  function pollLive() {
    if (stopped || liveFetching || !isInGamePhase(currentPhase)) return
    liveFetching = true
    Promise.resolve()
      .then(() => fetchLive())
      .then((raw) => {
        if (stopped) return
        liveSnapshot = raw ? normalizeLiveGame(raw) : null
        if (liveSnapshot) lastLiveSummary = buildInGameSummary()
        try { processLiveRules(raw) } catch { /* 规则失败不影响对局数据 */ }
        try { processClipTriggers(raw) } catch { /* 录制失败不影响对局数据 */ }
        if (isInGamePhase(currentPhase)) publishCurrent()
      })
      .catch(() => {})
      .finally(() => { liveFetching = false })
  }

  function setLiveLoop(active) {
    if (active && !liveTimer) {
      liveTimer = setInterval(pollLive, 1000)
      if (typeof liveTimer.unref === 'function') liveTimer.unref()
      pollLive()
    } else if (!active && liveTimer) {
      clearInterval(liveTimer)
      liveTimer = null
      liveSnapshot = null
      liveFetching = false
      resetEventRules(true)
    }
  }

  function buildLobbyPanelPayload() {
    const lobby = lastLobby
    if (!lobby || !Array.isArray(lobby.members) || !lobby.members.length) return null
    if (!['Lobby', 'Matchmaking', 'ReadyCheck'].includes(currentPhase)) return null
    const s = settings()
    const queueId = Number(lobby.gameConfig && lobby.gameConfig.queueId) || 0
    const mode = modeForQueue(queueId)
    const limit = Math.max(1, Number(s.defaultLoadCount) || 50)
    const rows = lobby.members.slice(0, 5).filter(Boolean).map((member, index) => {
      const puuid = member.puuid || ''
      const nameEntry = puuid ? nameCache.get(puuid) : null
      const nameValue = (nameEntry && nameEntry.value) || null
      const entry = puuid ? storeCache.get(storeKey(puuid, mode, limit)) : null
      let sample = null
      if (entry && entry.store && (!entry.at || now() - entry.at <= STORE_TTL_MS)) {
        sample = summarizeTeammateSample({ store: entry.store, puuid, mode, limit, currentChampionId: 0 })
      }
      const rankEntry = puuid ? rankCache.get(puuid) : null
      const assignedPosition = normalizeSelectPosition(member.assignedPosition || member.position || '')
      const isSelf = (!!puuid && puuid === lastSelfPuuid) ||
        (member.summonerId != null && lastSelfSummonerId != null && Number(member.summonerId) === Number(lastSelfSummonerId))
      const commonChampions = sample && Array.isArray(sample.commonChampions)
        ? sample.commonChampions.map((row) => ({ ...row, name: championName(row.championId, names) }))
        : []
      const displayName = (nameValue && (nameValue.gameName || '')) || member.gameName || member.summonerName || member.displayName || ''
      return {
        cellId: member.cellId || index + 1,
        puuid,
        isSelf,
        championId: 0,
        championName: '',
        playerName: displayName,
        rankText: (rankEntry && rankEntry.value) || '',
        assignedPosition,
        assignedPositionLabel: selectMemberPositionLabel(assignedPosition),
        roleKey: selectMemberRoleKey(assignedPosition),
        sample,
        commonChampions,
        loading: !sample && !!puuid && !(entry && entry.loading === false),
      }
    })
    const cs = s.champSelect || {}
    return {
      active: true,
      stage: 'lobby',
      phase: currentPhase,
      queueId,
      queueLabel: QUEUE_LABELS[Number(queueId)] || '',
      searching: currentPhase === 'Matchmaking' || currentPhase === 'ReadyCheck' || lastSearching,
      side: 'ally',
      sideLabel: '',
      myTeam: rows,
      theirTeam: [],
      settings: {
        showTeammates: cs.showTeammates !== false,
        showItems: cs.showItems !== false,
        showCommonChampions: cs.showCommonChampions !== false,
        showEnemies: cs.showEnemies !== false,
        showSide: cs.showSide !== false,
      },
    }
  }

  function buildPanelPayload() {
    if (isInGamePhase(currentPhase)) return buildInGamePanelPayload()
    if (currentPhase === 'Lobby' || currentPhase === 'Matchmaking' || currentPhase === 'ReadyCheck') return buildLobbyPanelPayload()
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
    const storesByPuuid = {}
    const playerNames = {}
    const loadErrors = {}
    const collectMember = (member) => {
      if (!member || !member.puuid) return
      const nameEntry = nameCache.get(member.puuid)
      const nameValue = nameEntry && nameEntry.value
      if (nameValue && nameValue.gameName) playerNames[member.puuid] = nameValue.gameName
      const entry = storeCache.get(storeKey(member.puuid, mode, limit))
      if (!entry || !entry.store) {
        if (entry && entry.loading === false) loadErrors[member.puuid] = entry.error || '读取失败'
        return
      }
      if (entry.at && now() - entry.at > STORE_TTL_MS) {
        storeCache.delete(storeKey(member.puuid, mode, limit))
        return
      }
      storesByPuuid[member.puuid] = entry.store
      samplesByPuuid[member.puuid] = summarizeTeammateSample({
        store: entry.store,
        puuid: member.puuid,
        mode,
        limit,
        currentChampionId: member.championForStats || member.championId || 0,
      })
    }
    for (const member of state.myTeam) collectMember(member)
    for (const member of state.theirTeam) collectMember(member)
    const partyGroups = computePartyGroups({
      myTeam: state.myTeam,
      partyPuids: currentPartyPuids,
      storesByPuuid,
      mode,
      limit,
      queueId: state.queueId,
    })
    const enemyPartyGroups = computePartyGroups({
      myTeam: state.theirTeam,
      partyPuids: [],
      storesByPuuid,
      mode,
      limit,
      queueId: state.queueId,
    })
    return mergeOverlayPayload({ state, samplesByPuuid, names, opggByChampion: opggMap, settings: s, playerNames, partyGroups, enemyPartyGroups, loadErrors })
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

  // 小队分组推给主窗口（选人页 / 对局页战绩卡的小队色条用）：选人阶段每次轮询重算，
  // 进入对局后沿用最后一次结果，回到房间清空。房间成员是已确认的同队，其余按近期同场次数推断（疑似组队）。
  function computePartyState() {
    const state = overlayState
    if (!state || !state.active || !(state.myTeam || []).length) return null
    const mode = modeForQueue(state.queueId)
    const limit = Math.max(1, Number(settings().defaultLoadCount) || 50)
    const storesByPuuid = {}
    for (const member of [...state.myTeam, ...state.theirTeam]) {
      if (!member || !member.puuid) continue
      const entry = storeCache.get(storeKey(member.puuid, mode, limit))
      if (entry && entry.store && (!entry.at || now() - entry.at <= STORE_TTL_MS)) storesByPuuid[member.puuid] = entry.store
    }
    const common = { storesByPuuid, mode, limit, queueId: state.queueId }
    return {
      queueId: Number(state.queueId) || 0,
      ally: computePartyGroups({ myTeam: state.myTeam, partyPuids: currentPartyPuids, ...common }),
      enemy: computePartyGroups({ myTeam: state.theirTeam, partyPuids: [], ...common })
    }
  }

  let lastParty = null
  let lastPartyJson = ''
  function publishPartyGroups() {
    const next = computePartyState()
    if (next) lastParty = next
    const payload = lastParty ? { ...lastParty, phase: currentPhase } : { phase: currentPhase, queueId: 0, ally: {}, enemy: {} }
    const json = JSON.stringify(payload)
    if (json === lastPartyJson) return
    lastPartyJson = json
    broadcast('ingame:party', payload)
  }

  function getPartyState() {
    return lastParty ? { ...lastParty, phase: currentPhase } : { phase: currentPhase, queueId: 0, ally: {}, enemy: {} }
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
      queueSec: queueStartedAt ? Math.max(0, Math.floor((now() - queueStartedAt) / 1000)) : 0,
      inGame: isInGamePhase(phase) ? buildInGameSummary() : null,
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

  async function handleAutoHonor(conn, s) {
    if (honorBusy) return false
    const cfg = s && s.automation
    if (!cfg || !cfg.autoHonor) return false
    const ballot = normalizeHonorBallot(await lcu(conn, '/lol-honor-v2/v1/ballot/'))
    if (!ballot) return false
    const key = honorKey(ballot)
    if (key === honorHandledKey) return true
    honorBusy = true
    try {
      const eogStatus = await lcu(conn, '/lol-lobby/v2/party/eog-status')
      const lobbyMembers = normalizeEogMembers(eogStatus)
      const plan = buildHonorPlan({ ballot, lobbyMembers, rng: typeof options.rng === 'function' ? options.rng : Math.random })
      for (const step of plan.requests) {
        try {
          await request(conn, step.path, { method: step.method, body: step.body, timeout: 4000 })
        } catch { /* 单次点赞失败不阻塞其它人 */ }
      }
      try {
        await request(conn, honorBallotRequest().path, { method: 'POST', timeout: 4000 })
      } catch { /* 提交投票失败时下轮仍会重试 */ }
      honorHandledKey = key
      broadcast('ingame:notice', {
        type: 'auto-honor',
        ok: true,
        text: plan.candidates.length ? `已自动点赞 ${plan.candidates.length} 人` : '已完成点赞投票',
      })
      return true
    } finally {
      honorBusy = false
    }
  }

  // 自动返回房间前先等点赞票处理完（照 Akari：有可点赞名单时先取消自动返回）
  async function honorBeforePlayAgain(conn, s) {
    const cfg = s && s.automation
    if (!cfg || !cfg.autoHonor) return
    for (let attempt = 0; attempt < 6; attempt += 1) {
      try { await handleAutoHonor(conn, s) } catch { /* ignore */ }
      const ballot = normalizeHonorBallot(await lcu(conn, '/lol-honor-v2/v1/ballot/'))
      if (!ballot || honorKey(ballot) === honorHandledKey) return
      await new Promise((resolve) => setTimeout(resolve, 600))
    }
  }

  async function handlePreEndMission(conn, phase, s) {
    if (phase !== 'PreEndOfGame' && phase !== 'WaitingForStats' && phase !== 'EndOfGame') return
    const cfg = s && s.automation
    if (!cfg || !cfg.autoReturnToLobby) return
    const seq = await lcu(conn, '/lol-pre-end-of-game/v1/currentSequenceEvent')
    const decision = preEndMissionDecision({ seq, handledKey: preEndHandledKey })
    if (!decision) return
    preEndHandledKey = decision.key
    try {
      await request(conn, `/lol-pre-end-of-game/v1/complete/${encodeURIComponent(decision.name)}`, { method: 'POST', timeout: 4000 })
    } catch { /* 跳过失败不影响结算 */ }
  }

  function cancelReconnectTimer() {
    if (reconnectTimer) clearTimeout(reconnectTimer)
    reconnectTimer = null
  }

  function handleAutoReconnect(phase, s) {
    const decision = reconnectDecision({ phase, settings: s, handledKey: reconnectKey, phaseKey: 'Reconnect' })
    if (!decision) {
      if (phase !== 'Reconnect') {
        reconnectKey = ''
        cancelReconnectTimer()
      }
      return
    }
    if (reconnectTimer) return
    reconnectKey = decision.key
    const timer = setTimeout(async () => {
      reconnectTimer = null
      if (stopped) return
      try {
        const conn = await discover({ force: false })
        if (!conn) return
        const phaseRaw = await lcu(conn, '/lol-gameflow/v1/gameflow-phase')
        const phaseNow = typeof phaseRaw === 'string' ? phaseRaw.replace(/"/g, '') : (phaseRaw && phaseRaw.phase) || ''
        if (phaseNow !== 'Reconnect') return
        const res = await request(conn, '/lol-gameflow/v1/reconnect', { method: 'POST', timeout: 5000 }).catch(() => null)
        if (res && res.status >= 200 && res.status < 300) {
          broadcast('ingame:notice', { type: 'auto-reconnect', ok: true, text: '已请求重新连接对局' })
          scheduleTick(150)
        } else {
          broadcast('ingame:notice', { type: 'auto-reconnect', ok: false, text: '自动重连失败，请在客户端里手动重连' })
        }
      } catch { /* ignore */ }
    }, Number.isFinite(Number(options.reconnectDelayMs)) ? Number(options.reconnectDelayMs) : decision.delayMs)
    if (timer && typeof timer.unref === 'function') timer.unref()
    reconnectTimer = timer
  }

  function writeQueueMusicMarker(on) {
    if (!queueMusicMarker) return
    try {
      if (on) fs.writeFileSync(queueMusicMarker, JSON.stringify({ at: Date.now() }), 'utf8')
      else if (fs.existsSync(queueMusicMarker)) fs.unlinkSync(queueMusicMarker)
    } catch { /* ignore */ }
  }

  function readQueueMusicMarker() {
    if (!queueMusicMarker) return false
    try { return fs.existsSync(queueMusicMarker) } catch { return false }
  }

  async function setClientSoundEnabled(conn, enabled) {
    try {
      const res = await request(conn, '/lol-settings/v1/local/lol-audio', {
        method: 'PATCH',
        body: { data: { masterSoundEnabled: !!enabled }, schemaVersion: 5 },
      })
      return !!(res && res.status >= 200 && res.status < 300)
    } catch {
      return false
    }
  }

  // 「匹配音乐」关闭时：匹配中把客户端主声音静音（停掉匹配中循环音乐），离开匹配后恢复。
  // 用户自己原本就静音时不接管；上次异常退出留下的标记会在下一次非匹配阶段补恢复。
  async function syncQueueMusic(conn, phase, s) {
    const mute = !!(s && s.automation && s.automation.queueMusic === false)
    if (mute && phase === 'Matchmaking') {
      if (queueMusicMutedByUs) return
      const cur = await lcu(conn, '/lol-settings/v1/local/lol-audio')
      if (cur && cur.data && cur.data.masterSoundEnabled === false) return
      if (await setClientSoundEnabled(conn, false)) {
        queueMusicMutedByUs = true
        writeQueueMusicMarker(true)
      }
      return
    }
    if (!queueMusicMutedByUs) {
      if (phase && phase !== 'Matchmaking' && readQueueMusicMarker()) {
        if (await setClientSoundEnabled(conn, true)) writeQueueMusicMarker(false)
      }
      return
    }
    if (await setClientSoundEnabled(conn, true)) {
      queueMusicMutedByUs = false
      writeQueueMusicMarker(false)
    }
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
        queueStartedAt = 0
        if (inGamePhaseActive) {
          inGamePhaseActive = false
          inGameRoster = null
          liveGameSession = null
          lastLiveSummary = null
          setLiveLoop(false)
        }
        publishCapsule({ phase: '', readyCheck: null, lobby: null, searching: false })
        return
      }
      connected = true
      lastSelfPuuid = (conn.summoner && conn.summoner.puuid) || conn.puuid || ''
      lastSelfSummonerId = (conn.summoner && conn.summoner.summonerId != null) ? Number(conn.summoner.summonerId) : null
      const phaseRaw = await lcu(conn, '/lol-gameflow/v1/gameflow-phase')
      const phase = typeof phaseRaw === 'string' ? phaseRaw.replace(/"/g, '') : (phaseRaw && phaseRaw.phase) || ''
      const prevPhase = currentPhase
      currentPhase = phase
      if (!['Lobby', 'Matchmaking', 'ReadyCheck', 'ChampSelect'].includes(phase)) currentPartyPuids = []
      // 回到房间：上一局的小队分组作废，避免带进下一局
      if (phase === 'Lobby' && lastParty) { lastParty = null; lastPartyJson = '' }
      if (watch && typeof watch.setPhase === 'function') watch.setPhase(phase)
      const s = settings()
      // 用户取消匹配（或准备阶段被取消）回到大厅：暂停自动开始匹配，避免刚退出就被重新排上
      if ((prevPhase === 'Matchmaking' || prevPhase === 'ReadyCheck') && phase === 'Lobby') {
        const paused = pauseAutoStart({ reason: 'cancelled', partyId: (lastLobby && lastLobby.partyId) || '', at: now() })
        if (paused) {
          broadcast('ingame:notice', { type: 'auto-start-paused', ok: true, text: '已退出匹配，自动匹配已临时暂停（下次手动开始匹配后恢复）' })
        }
      }
      try { await syncQueueMusic(conn, phase, s) } catch { /* 音频设置同步失败不影响主流程 */ }
      const inGameNow = isInGamePhase(phase)
      const resultNow = !!PLAY_AGAIN_DELAYS[phase]
      if (!resultNow) preEndHandledKey = ''
      if (phase !== 'Reconnect') { reconnectKey = ''; cancelReconnectTimer() }
      handleAutoReconnect(phase, s)
      if (resultNow && s.automation && s.automation.autoHonor) {
        try { await handleAutoHonor(conn, s) } catch { /* ignore */ }
      }
      if (resultNow) {
        try { await handlePreEndMission(conn, phase, s) } catch { /* ignore */ }
      }

      // 对局中：保持胶囊在线，收起播放实时数据；进入对局时自动收起，避免挡住画面
      if (inGameNow && !inGamePhaseActive) {
        inGamePhaseActive = true
        liveGameSession = null
        lastLiveSummary = null
        if (panelExpanded) {
          panelExpanded = false
          try { settingsStore && settingsStore.save({ champSelect: { floatExpanded: false } }) } catch { /* ignore */ }
          try { floatWindow && typeof floatWindow.setExpanded === 'function' && floatWindow.setExpanded(false) } catch { /* ignore */ }
          lastPanelJson = ''
        }
        setLiveLoop(!isLowSpec())
      } else if (!inGameNow && inGamePhaseActive) {
        try { emitGameEnded() } catch { /* 事件上报失败不影响对局状态 */ }
        inGamePhaseActive = false
        inGameRoster = null
        setLiveLoop(false)
      } else if (inGamePhaseActive) {
        if (isLowSpec() && liveTimer) setLiveLoop(false)
        else if (!isLowSpec() && !liveTimer) setLiveLoop(true)
      }

      if (inGameNow) {
        try { await probe.poll(conn) } catch { /* 探测失败不影响局内功能 */ }
      }

      if (phase === 'Lobby' || phase === 'Matchmaking' || phase === 'ReadyCheck') {
        if (phase !== 'Lobby' && !queueStartedAt) queueStartedAt = now()
      } else if (!inGameNow && phase !== 'ChampSelect') {
        queueStartedAt = 0
      }

      // 自动接受准备（只在大厅/匹配/准备确认阶段查询）
      let readyCheck = null
      if (phase === 'Lobby' || phase === 'Matchmaking' || phase === 'ReadyCheck') {
        readyCheck = await lcu(conn, '/lol-matchmaking/v1/ready-check')
        // 自己手动拒绝了对局：暂停自动开始匹配（开关状态不变），下次开始匹配后恢复
        if (readyCheckDeclinedBySelf({ readyCheck, selfSummonerId: lastSelfSummonerId })) {
          const paused = pauseAutoStart({ reason: 'declined', partyId: (lastLobby && lastLobby.partyId) || '', at: now() })
          if (paused) {
            broadcast('ingame:notice', { type: 'auto-start-paused', ok: true, text: '你手动拒绝了这场对局，自动匹配已临时暂停（下次开始匹配后恢复）' })
          }
        }
        const accept = readyCheckDecision({ readyCheck, settings: s, acceptedKey: readyCheckAcceptedKey })
        const responded = readyCheck && readyCheck.playerResponse && !['None', 'Pending'].includes(readyCheck.playerResponse)
        if (accept) {
          if (accept.delayMs > 0) {
            if (!pendingAutoAccept || pendingAutoAccept.key !== accept.key) {
              if (pendingAutoAccept && pendingAutoAccept.timer) clearTimeout(pendingAutoAccept.timer)
              const key = accept.key
              const timer = setTimeout(async () => {
                if (!pendingAutoAccept || pendingAutoAccept.key !== key) return
                pendingAutoAccept = null
                if (stopped) return
                try {
                  const curConn = await discover({ force: false })
                  if (!curConn) return
                  const cur = await lcu(curConn, '/lol-matchmaking/v1/ready-check')
                  if (!cur || cur.state !== 'InProgress') return
                  if (cur.playerResponse && !['None', 'Pending'].includes(cur.playerResponse)) return
                  const res = await request(curConn, '/lol-matchmaking/v1/ready-check/accept', { method: 'POST' })
                  if (res && res.status >= 200 && res.status < 300) {
                    readyCheckAcceptedKey = key
                    broadcast('ingame:notice', { type: 'auto-accept', ok: true, text: '已自动接受对局' })
                    scheduleTick(150)
                  }
                } catch { /* ignore */ }
              }, accept.delayMs)
              if (timer && typeof timer.unref === 'function') timer.unref()
              pendingAutoAccept = { key, timer }
            }
          } else {
            if (pendingAutoAccept && pendingAutoAccept.timer) clearTimeout(pendingAutoAccept.timer)
            pendingAutoAccept = null
            const res = await request(conn, '/lol-matchmaking/v1/ready-check/accept', { method: 'POST' })
            if (res && res.status >= 200 && res.status < 300) {
              readyCheckAcceptedKey = accept.key
              broadcast('ingame:notice', { type: 'auto-accept', ok: true, text: '已自动接受对局' })
              scheduleTick(150)
            }
          }
        } else if (!readyCheck || readyCheck.state !== 'InProgress' || responded) {
          if (!readyCheck || readyCheck.state !== 'InProgress') readyCheckAcceptedKey = null
          if (pendingAutoAccept && pendingAutoAccept.timer) clearTimeout(pendingAutoAccept.timer)
          pendingAutoAccept = null
        }
      } else {
        readyCheckAcceptedKey = null
        if (pendingAutoAccept && pendingAutoAccept.timer) clearTimeout(pendingAutoAccept.timer)
        pendingAutoAccept = null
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
        updatePartyFromLobby(lobby)
        const searchState = await lcu(conn, '/lol-lobby/v2/lobby/matchmaking/search/state')
        searching = ['Searching', 'Found', 'InProgress', 'ReadyCheck'].includes(String(searchState && (searchState.state || searchState)))
        if (searching && !queueStartedAt) queueStartedAt = now()
        if (!searching && phase === 'Lobby') queueStartedAt = 0
        // 恢复自动匹配：已经开始搜索、换了新房间或关掉了开关时清掉「手动拒绝」的临时暂停
        if (isAutoStartPaused()) {
          const pause = getAutoStartPause()
          const disabled = !(s.automation && s.automation.autoStartMatchmaking)
          const newLobby = !!(pause && pause.partyId && lobby && lobby.partyId && String(lobby.partyId) !== String(pause.partyId))
          if (disabled || searching || newLobby) clearAutoStartPause()
        }
        const autoStartDelayMs = 1500 + Math.max(0, Math.min(60, Number(s.automation && s.automation.autoStartDelaySec) || 0)) * 1000
        if (now() - lobbyEnteredAt >= autoStartDelayMs) {
          const decision = autoStartDecision({ phase, lobby, settings: s, searching, startedLobbyKey, paused: isAutoStartPaused() })
          if (decision) {
            const res = await request(conn, '/lol-lobby/v2/lobby/matchmaking/search', { method: 'POST' })
            if (res && res.status >= 200 && res.status < 300) {
              clearAutoStartPause()
              startedLobbyKey = decision.key
              searching = true
              broadcast('ingame:notice', { type: 'auto-start', ok: true, text: '已自动开始匹配' })
              scheduleTick(150)
            }
          }
        }
      } else {
        if (phase === 'Matchmaking') clearAutoStartPause()
        if (phase === 'Matchmaking' || phase === 'ReadyCheck') {
          lobby = await lcu(conn, '/lol-lobby/v2/lobby')
          updatePartyFromLobby(lobby)
        }
        lobbyPhaseActive = false
        lobbyEnteredAt = 0
        startedLobbyKey = null
      }
      lastLobby = lobby
      lastSearching = searching

      // 大厅 / 匹配中：不等展开就先准备队伍成员的昵称、段位与近期战绩
      const prefetchTeammates = !!s.champSelect && s.champSelect.overlayEnabled !== false && s.champSelect.showTeammates !== false
      if (prefetchTeammates && lobby && Array.isArray(lobby.members) && (phase === 'Lobby' || phase === 'Matchmaking' || phase === 'ReadyCheck')) {
        const lobbyQueueId = Number(lobby.gameConfig && lobby.gameConfig.queueId) || 0
        const lobbyMode = modeForQueue(lobbyQueueId)
        const lobbyLimit = Math.max(1, Number(s.defaultLoadCount) || 50)
        for (const member of lobby.members.slice(0, 5)) {
          if (!member) continue
          ensureTeammateStore(member, lobbyMode, lobbyLimit)
          if (member.puuid) {
            ensureName(conn, member.puuid)
            ensureRank(conn, member.puuid)
          }
        }
      }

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
                try { await honorBeforePlayAgain(currentConn, settingsStore.get()) } catch { /* ignore */ }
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
        queueStartedAt = 0
        const [session, gameflow, selectLobby] = await Promise.all([
          lcu(conn, '/lol-champ-select/v1/session'),
          lcu(conn, '/lol-gameflow/v1/session'),
          lcu(conn, '/lol-lobby/v2/lobby'),
        ])
        updatePartyFromLobby(selectLobby)
        if (session && Array.isArray(session.myTeam)) {
          const selfPuuid = (conn.summoner && conn.summoner.puuid) || conn.puuid || ''
          const next = parseChampSelectState({ session, gameflow, phase, selfPuuid })
          overlayState = next
          lastSelectRoster = { at: now(), state: next }
          captureRoster(next)
          const selfMember = next.myTeam.find((m) => m.isSelf)
          if (selfMember && selfMember.championForStats) lastSelfChampionId = Number(selfMember.championForStats) || 0
          try { await handleAutoPickBan(conn, session) } catch { /* ignore */ }
          await handleSideHint(conn, next)
          if (prefetchTeammates) {
            // 进入选人立即预热：自己队伍 5 人 + 能拿到 puuid 的敌方；拿不到敌方 puuid 时只拉我方
            const mode = modeForQueue(next.queueId)
            const limit = Math.max(1, Number(s.defaultLoadCount) || 50)
            for (const member of next.myTeam) {
              ensureTeammateStore(member, mode, limit)
              if (member.puuid) ensureName(conn, member.puuid)
            }
            for (const member of next.theirTeam) {
              if (!member.puuid) continue
              ensureTeammateStore(member, mode, limit)
              ensureName(conn, member.puuid)
            }
          }
          if (panelExpanded) ensureOpgg(OPGG_MODE_BY_QUEUE(next.queueId))
        } else if (overlayState && overlayState.active) {
          resetChampSelectState()
        }
      } else if (overlayState && overlayState.active) {
        resetChampSelectState()
      }

      // 对局中阶段：用对局会话拼出双方 10 人；会话还没就绪时沿用刚结束的选人阵容
      if (inGameNow) {
        const flow = await lcu(conn, '/lol-gameflow/v1/session')
        const selfPuuid = (conn.summoner && conn.summoner.puuid) || conn.puuid || ''
        let roster = buildInGameRoster(flow, selfPuuid)
        if (roster) {
          inGameQueueId = Number(roster.gameInfo && roster.gameInfo.queueId) || inGameQueueId
        } else if (lastSelectRoster && now() - lastSelectRoster.at < 20 * 60 * 1000) {
          roster = rosterFromChampSelect(lastSelectRoster.state)
          if (roster) inGameQueueId = Number(roster.gameInfo && roster.gameInfo.queueId) || inGameQueueId
        }
        if (roster) inGameRoster = roster
        if (inGameNow && inGameRoster && !liveGameSession) {
          try { emitGameStarted(inGameRoster, flow) } catch { /* 事件上报失败不影响对局状态 */ }
        }
        if (prefetchTeammates && inGameRoster) {
          const mode = modeForQueue(inGameQueueId || (lastSelectRoster && lastSelectRoster.state && lastSelectRoster.state.queueId) || 0)
          const limit = Math.max(1, Number(s.defaultLoadCount) || 50)
          for (const member of inGameRoster.members) {
            ensureTeammateStore(member, mode, limit)
            if (member.puuid) {
              ensureName(conn, member.puuid)
              ensureRank(conn, member.puuid)
            }
          }
        }
      }

      const autoPolling = (resultNow && s.automation && (s.automation.autoReturnToLobby || s.automation.autoHonor))
        || (phase === 'Reconnect' && s.automation && s.automation.autoReconnect)
      if (phase === 'Lobby' || phase === 'Matchmaking' || phase === 'ReadyCheck' || phase === 'ChampSelect' || autoPolling) scheduleHeartbeat()
      publishCapsule({ phase, readyCheck, lobby, searching })
      publishPartyGroups()
      const hasLobbyPanel = (phase === 'Lobby' || phase === 'Matchmaking' || phase === 'ReadyCheck') && !!(lobby && Array.isArray(lobby.members) && lobby.members.length)
      const hasPanel = (inGameNow && !!inGameRoster) || !!(overlayState && overlayState.active) || hasLobbyPanel
      if (panelExpanded && hasPanel) publishPanel()
      else if (!panelExpanded) lastPanelJson = ''
    } catch (error) {
      /* 轮询失败不中断监听 */
    } finally {
      ticking = false
      if (pendingTick && !stopped) {
        pendingTick = false
        scheduleTick(10)
      }
    }
  }

  function scheduleTick(delay = 80) {
    if (stopped) return
    if (ticking) {
      pendingTick = true
      return
    }
    if (tickTimer) clearTimeout(tickTimer)
    tickTimer = setTimeout(() => {
      tickTimer = null
      if (ticking) {
        pendingTick = true
        return
      }
      tick()
    }, Math.max(0, delay))
    if (tickTimer && typeof tickTimer.unref === 'function') tickTimer.unref()
  }

  function scheduleHeartbeat() {
    if (stopped || heartbeatTimer) return
    heartbeatTimer = setTimeout(() => {
      heartbeatTimer = null
      scheduleTick(0)
    }, 1000)
    if (heartbeatTimer && typeof heartbeatTimer.unref === 'function') heartbeatTimer.unref()
  }

  const probeEnabled = options.surrenderProbe === true || process.env.LEAGUEBUDDY_SURRENDER_PROBE === '1'
  const probeLogPath = options.probeLogPath || (options.dataDir
    ? path.join(options.dataDir, '..', 'surrender-probe.log')
    : path.join(__dirname, '..', 'surrender-probe.log'))
  const probe = createSurrenderProbe({ enabled: probeEnabled, file: probeLogPath, request, now })
  const watch = options.watch || createLcuWatch({
    discover,
    request,
    fallbackMs: FALLBACK_MS,
    subscriptions: probeEnabled ? [...DEFAULT_SUBSCRIPTIONS, ...PROBE_SUBSCRIPTIONS] : DEFAULT_SUBSCRIPTIONS,
    onEvent: (uri, data) => {
      if (probeEnabled && (inGamePhaseActive || /game-client-chat|gameflow/.test(uri))) probe.onEvent(uri, data)
      scheduleTick(80)
    },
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
    if (probeEnabled) probe.mark('service-start', { logFile: probeLogPath })
    watch.start()
    scheduleTick(0)
    broadcast('ingame:service', { running: true })
  }

  function stop() {
    stopped = true
    pendingTick = false
    if (queueMusicMutedByUs) {
      queueMusicMutedByUs = false
      Promise.resolve()
        .then(() => discover({ force: false }))
        .then((conn) => (conn ? setClientSoundEnabled(conn, true) : false))
        .then((ok) => { if (ok) writeQueueMusicMarker(false) })
        .catch(() => {})
    }
    if (probeEnabled) probe.mark('service-stop')
    if (tickTimer) clearTimeout(tickTimer)
    tickTimer = null
    if (heartbeatTimer) clearTimeout(heartbeatTimer)
    heartbeatTimer = null
    if (pendingPickBanTimer) clearTimeout(pendingPickBanTimer)
    if (playAgainTimer) clearTimeout(playAgainTimer)
    cancelReconnectTimer()
    pendingPickBanTimer = null
    playAgainTimer = null
    inGamePhaseActive = false
    inGameRoster = null
    liveGameSession = null
    lastLiveSummary = null
    setLiveLoop(false)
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
      queueSec: queueStartedAt ? Math.max(0, Math.floor((now() - queueStartedAt) / 1000)) : 0,
      inGame: isInGamePhase(currentPhase) ? buildInGameSummary() : null,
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
    getRulesState,
    getPartyState,
    sendSuggestion,
    scheduleTick,
    getLastSuggestion: () => lastSuggestion,
    getSelfChampionId: () => lastSelfChampionId,
    getExpanded: () => panelExpanded,
    setFloatWindow: (next) => { floatWindow = next },
  }
}

module.exports = { createInGameService, FALLBACK_MS, pickBanSummary, roleKeyForPosition }
