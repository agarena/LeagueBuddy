'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { lcuRequest } = require('../core/lcu/api')
const connection = require('../core/lcu/connection')
const { parseChampSelectState, mergeOverlayPayload, roleKeyForPosition } = require('../core/in-game/champ-select')
const { modeForQueue, loadTeammateSample, emptySample } = require('../core/in-game/teammate-sample')
const opgg = require('../core/in-game/opgg-kr')
const { buildSuggestionLines, championName } = require('../core/in-game/suggestion')
const { planAutoPickBan } = require('../core/in-game/auto-pick-ban')
const {
  PLAY_AGAIN_DELAYS,
  readyCheckDecision,
  autoStartDecision,
  playAgainDecision,
} = require('../core/in-game/lobby-automation')

const POLL_MS = 450
const OPGG_MODE_BY_QUEUE = (queueId) => (modeForQueue(queueId) === 'aram' ? 'aram' : 'ranked')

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
  const overlay = options.overlay || null
  const getLeagueClientWindow = options.getLeagueClientWindow || (() => null)
  const now = typeof options.now === 'function' ? options.now : Date.now
  const names = loadNames()
  if (options.dataDir) opgg.configure({ dataDir: options.dataDir })

  let timer = null
  let ticking = false
  let stopped = true
  let sessionKey = null
  let overlayState = null
  let overlayPayload = null
  const sampleCache = new Map()
  const sampleLoading = new Set()
  const opggByChampion = new Map()
  let opggLoadedMode = null
  let opggLoadingMode = null
  let opggFailedMode = null
  let opggFailedAt = 0
  const OPGG_RETRY_MS = 30000

  let sideHintSentKey = null
  let sentPickBanKey = null
  let pendingPickBanKey = null
  let pendingPickBanTimer = null
  let readyCheckAcceptedKey = null
  let lobbyEnteredAt = 0
  let lobbyPhaseActive = false
  let startedLobbyKey = null
  let playAgainTimer = null
  let playAgainScheduledKey = null
  let handledGameKey = null
  let lastSuggestion = null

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

  function emitState() {
    const payload = overlayPayload || { active: false, myTeam: [], theirTeam: [], settings: settings().champSelect || {} }
    broadcast('ingame:state', payload)
    if (overlay && typeof overlay.sendState === 'function') overlay.sendState(payload)
  }

  function resetChampSelect() {
    sessionKey = null
    overlayState = null
    overlayPayload = null
    opggByChampion.clear()
    opggLoadedMode = null
    opggLoadingMode = null
    opggFailedMode = null
    opggFailedAt = 0
    sideHintSentKey = null
    sentPickBanKey = null
    pendingPickBanKey = null
    if (pendingPickBanTimer) clearTimeout(pendingPickBanTimer)
    pendingPickBanTimer = null
    sampleCache.clear()
    sampleLoading.clear()
    if (overlay && typeof overlay.hide === 'function') overlay.hide()
    emitState()
  }

  function sampleKey(member, mode, limit) {
    return `${member.puuid}|${mode}|${limit}|${member.championForStats || 0}`
  }

  function getSample(member, mode, limit) {
    if (!member || !member.puuid) return null
    const key = sampleKey(member, mode, limit)
    const hit = sampleCache.get(key)
    if (hit) return hit.data
    if (!sampleLoading.has(key)) {
      sampleLoading.add(key)
      const promise = loadTeammateSample({
        puuid: member.puuid,
        mode,
        limit,
        currentChampionId: member.championForStats || 0,
      })
        .then((data) => {
          sampleCache.set(key, { data })
        })
        .catch((error) => {
          sampleCache.set(key, { data: emptySample({ puuid: member.puuid, mode, limit, error: error.message || String(error) }) })
        })
        .finally(() => {
          sampleLoading.delete(key)
          publishOverlay()
        })
      sampleCache.set(key, { data: null, pending: promise })
    }
    return null
  }

  function ensureOpgg(mode) {
    const targetMode = mode === 'aram' ? 'aram' : 'ranked'
    if (opggLoadedMode === targetMode || opggLoadingMode === targetMode) return
    if (opggFailedMode === targetMode && now() - opggFailedAt < OPGG_RETRY_MS) return
    opggLoadingMode = targetMode
    opggFailedMode = null
    opgg.getModeData(targetMode, { dataDir: options.dataDir })
      .then((result) => {
        if (!result || !result.list || !result.list.length) {
          opggFailedMode = targetMode
          opggFailedAt = now()
          return
        }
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
        publishOverlay()
      })
      .catch(() => {
        opggFailedMode = targetMode
        opggFailedAt = now()
      })
      .finally(() => {
        if (opggLoadingMode === targetMode) opggLoadingMode = null
      })
  }

  function publishOverlay(conn) {
    if (!overlayState || !overlayState.active) return
    const s = settings()
    const mode = modeForQueue(overlayState.queueId)
    const limit = Math.max(1, Number(s.defaultLoadCount) || 50)
    const opggMap = {}
    for (const member of overlayState.theirTeam) {
      if (member.championId && opggByChampion.has(member.championId)) {
        const hit = opggByChampion.get(member.championId)
        opggMap[member.championId] = { roles: hit.roles, stale: hit.stale }
      }
    }
    const samplesByPuuid = {}
    for (const member of overlayState.myTeam) {
      if (!member.puuid) continue
      const hit = sampleCache.get(sampleKey(member, mode, limit))
      if (hit && hit.data) samplesByPuuid[member.puuid] = hit.data
    }
    overlayPayload = mergeOverlayPayload({
      state: overlayState,
      samplesByPuuid,
      names,
      opggByChampion: opggMap,
      settings: s,
    })
    emitState()
    updateOverlayWindow(s)
  }

  function updateOverlayWindow(s) {
    if (!overlay) return
    const cs = s.champSelect || {}
    const visible = !!(overlayState && overlayState.active && cs.overlayEnabled !== false)
    if (!visible) {
      overlay.hide()
      return
    }
    const rect = getLeagueClientWindow()
    if (!rect || !rect.foreground || rect.minimized || rect.width < 640 || rect.height < 360) {
      overlay.hide()
      return
    }
    overlay.show(rect, { scale: cs.scale, xOffset: cs.xOffset, yOffset: cs.yOffset })
  }

  function startSampleLoads(conn) {
    const s = settings()
    const limit = Math.max(1, Number(s.defaultLoadCount) || 50)
    const mode = modeForQueue(overlayState.queueId)
    for (const member of overlayState.myTeam) {
      if (!member.puuid || member.isSelf) continue
      getSample(member, mode, limit)
    }
    ensureOpgg(OPGG_MODE_BY_QUEUE(overlayState.queueId))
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
        if (overlayState) resetChampSelect()
        return
      }
      const phaseRaw = await lcu(conn, '/lol-gameflow/v1/gameflow-phase')
      const phase = typeof phaseRaw === 'string' ? phaseRaw.replace(/"/g, '') : (phaseRaw && phaseRaw.phase) || ''

      // 自动接受准备
      const readyCheck = await lcu(conn, '/lol-matchmaking/v1/ready-check')
      const s = settings()
      const accept = readyCheckDecision({ readyCheck, settings: s, acceptedKey: readyCheckAcceptedKey })
      if (accept) {
        const res = await request(conn, '/lol-matchmaking/v1/ready-check/accept', { method: 'POST' })
        if (res && res.status >= 200 && res.status < 300) {
          readyCheckAcceptedKey = accept.key
          broadcast('ingame:notice', { type: 'auto-accept', ok: true, text: '已自动接受对局' })
        }
      } else if (!readyCheck || readyCheck.state !== 'InProgress') {
        readyCheckAcceptedKey = null
      }

      // 自动开始匹配
      if (phase === 'Lobby') {
        if (!lobbyPhaseActive) {
          lobbyPhaseActive = true
          lobbyEnteredAt = now()
          startedLobbyKey = null
        }
        if (now() - lobbyEnteredAt >= 1500) {
          const [lobby, searchState] = await Promise.all([
            lcu(conn, '/lol-lobby/v2/lobby'),
            lcu(conn, '/lol-lobby/v2/lobby/matchmaking/search/state'),
          ])
          const searching = ['Searching', 'Found', 'InProgress', 'ReadyCheck'].includes(String(searchState && (searchState.state || searchState)))
          const decision = autoStartDecision({ phase, lobby, settings: s, searching, startedLobbyKey })
          if (decision) {
            const res = await request(conn, '/lol-lobby/v2/lobby/matchmaking/search', { method: 'POST' })
            if (res && res.status >= 200 && res.status < 300) {
              startedLobbyKey = decision.key
              broadcast('ingame:notice', { type: 'auto-start', ok: true, text: '已自动开始匹配' })
            }
          }
        }
      } else {
        lobbyPhaseActive = false
        lobbyEnteredAt = 0
        startedLobbyKey = null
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
                const currentPhase = typeof currentPhaseRaw === 'string' ? currentPhaseRaw.replace(/"/g, '') : ''
                if (!PLAY_AGAIN_DELAYS[currentPhase]) return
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

      // 选人阶段：解析、覆盖层、预选预搬、建议
      if (phase === 'ChampSelect') {
        const [session, gameflow] = await Promise.all([
          lcu(conn, '/lol-champ-select/v1/session'),
          lcu(conn, '/lol-gameflow/v1/session'),
        ])
        if (session && Array.isArray(session.myTeam)) {
          const selfPuuid = (conn.summoner && conn.summoner.puuid) || conn.puuid || ''
          const next = parseChampSelectState({ session, gameflow, phase, selfPuuid })
          overlayState = next
          sessionKey = `${next.queueId}|${next.myTeam.map((m) => m.puuid || m.cellId).join('|')}`
          startSampleLoads(conn)
          publishOverlay(conn)
          await handleSideHint(conn, next)
          try {
            await handleAutoPickBan(conn, session)
          } catch {
            /* ignore */
          }
        } else if (overlayState && overlayState.active) {
          resetChampSelect()
        }
      } else if (overlayState && overlayState.active) {
        resetChampSelect()
      } else if (overlay && typeof overlay.hide === 'function') {
        overlay.hide()
      }
    } catch (error) {
      /* polling failures are non-fatal */
    } finally {
      ticking = false
    }
  }

  function start() {
    if (!stopped) return
    stopped = false
    tick()
    timer = setInterval(tick, POLL_MS)
    broadcast('ingame:service', { running: true })
  }

  function stop() {
    stopped = true
    if (timer) clearInterval(timer)
    timer = null
    if (pendingPickBanTimer) clearTimeout(pendingPickBanTimer)
    if (playAgainTimer) clearTimeout(playAgainTimer)
    pendingPickBanTimer = null
    playAgainTimer = null
    if (overlay && typeof overlay.hide === 'function') overlay.hide()
  }

  function getState() {
    return overlayPayload || { active: false, myTeam: [], theirTeam: [], settings: settings().champSelect || {} }
  }

  async function sendSuggestion(championId) {
    const state = overlayState
    if (!state || !state.active) {
      return { ok: false, error: '当前不在选人阶段' }
    }
    const targetId = Number(championId) || 0
    const member = state.theirTeam.find((m) => (targetId ? Number(m.championId) === targetId : m.championId > 0))
    if (!member || !member.championId) return { ok: false, error: '敌方还没有选择英雄' }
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
    getState,
    sendSuggestion,
    getLastSuggestion: () => lastSuggestion,
    setOverlay: (nextOverlay) => { options.overlay = nextOverlay },
  }
}

module.exports = { createInGameService, POLL_MS }
