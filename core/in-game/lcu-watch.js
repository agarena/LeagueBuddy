'use strict'

const WebSocket = require('ws')
const { lcuRequest } = require('../lcu/api')

const DEFAULT_SUBSCRIPTIONS = Object.freeze([
  'OnJsonApiEvent_lol-gameflow_v1_gameflow-phase',
  'OnJsonApiEvent_lol-gameflow_v1_session',
  'OnJsonApiEvent_lol-champ-select_v1_session',
  'OnJsonApiEvent_lol-lobby_v2_lobby',
  'OnJsonApiEvent_lol-matchmaking_v1_ready-check',
  'OnJsonApiEvent_lol-lobby_v2_lobby_matchmaking_search_state',
])

const DEFAULT_RELEVANT_PHASES = Object.freeze([
  'Lobby',
  'Matchmaking',
  'ReadyCheck',
  'ChampSelect',
  'WaitingForStats',
  'PreEndOfGame',
  'EndOfGame',
])

function defaultCreateSocket(conn) {
  const auth = 'Basic ' + Buffer.from(`riot:${conn.token}`, 'utf8').toString('base64')
  return new WebSocket(`wss://riot:${conn.token}@127.0.0.1:${conn.port}`, {
    headers: { Authorization: auth },
    rejectUnauthorized: false,
  })
}

function createLcuWatch(options = {}) {
  const discover = options.discover
  const request = options.request || lcuRequest
  const createSocket = options.createSocket || defaultCreateSocket
  const subscriptions = options.subscriptions || DEFAULT_SUBSCRIPTIONS
  const relevantPhases = options.relevantPhases || DEFAULT_RELEVANT_PHASES
  const fallbackMs = Number(options.fallbackMs) || 4000
  const reconnectMs = Number(options.reconnectMs) || 5000
  const timers = options.timers || { setTimeout, clearTimeout, setInterval, clearInterval }
  const onEvent = typeof options.onEvent === 'function' ? options.onEvent : () => {}
  const onPhase = typeof options.onPhase === 'function' ? options.onPhase : () => {}
  const onFallback = typeof options.onFallback === 'function' ? options.onFallback : () => {}
  const onConnected = typeof options.onConnected === 'function' ? options.onConnected : () => {}
  const onDisconnected = typeof options.onDisconnected === 'function' ? options.onDisconnected : () => {}
  const log = typeof options.log === 'function' ? options.log : () => {}

  let stopped = true
  let connecting = false
  let socket = null
  let reconnectTimer = null
  let fallbackTimer = null
  let currentPhase = ''
  let connected = false

  function setPhase(next) {
    const phase = typeof next === 'string' ? next : (next && next.phase) || ''
    if (!phase) return currentPhase
    const changed = phase !== currentPhase
    currentPhase = phase
    if (changed) {
      try { onPhase(phase, currentPhase) } catch { /* ignore */ }
    }
    return currentPhase
  }

  function scheduleReconnect() {
    if (stopped || reconnectTimer != null) return
    reconnectTimer = timers.setTimeout(() => {
      reconnectTimer = null
      connect()
    }, reconnectMs)
  }

  function handleDown(ws) {
    if (socket === ws) socket = null
    connecting = false
    connected = false
    if (!stopped) {
      try { onDisconnected() } catch { /* ignore */ }
      scheduleReconnect()
    }
  }

  async function connect() {
    if (stopped || connecting || socket) return
    connecting = true
    let conn = null
    try {
      conn = await discover({ force: false })
    } catch {
      conn = null
    }
    if (stopped) {
      connecting = false
      return
    }
    if (!conn) {
      connecting = false
      scheduleReconnect()
      return
    }
    let ws
    try {
      ws = createSocket(conn)
    } catch (error) {
      log('[lcu-watch] 创建 WebSocket 失败：' + ((error && error.message) || error))
      connecting = false
      scheduleReconnect()
      return
    }
    socket = ws
    let opened = false
    let closed = false

    ws.on('open', async () => {
      if (closed || stopped) {
        try { ws.close() } catch { /* ignore */ }
        return
      }
      opened = true
      connecting = false
      connected = true
      for (const endpoint of subscriptions) {
        try { ws.send(JSON.stringify([5, endpoint])) } catch { /* 单条订阅失败不影响其他订阅 */ }
      }
      try {
        const res = await request(conn, '/lol-gameflow/v1/gameflow-phase', { timeout: 4000 })
        const phase = res && res.status === 200 && typeof res.json === 'string' ? res.json : (res && res.json && res.json.phase) || ''
        if (phase) setPhase(phase)
      } catch { /* 初始阶段读取失败时等待后续事件 */ }
      try { onConnected() } catch { /* ignore */ }
    })

    ws.on('message', (raw) => {
      let payload = null
      try {
        const parsed = JSON.parse(String(raw))
        if (Array.isArray(parsed) && parsed[0] === 8) payload = parsed[2]
        else if (parsed && typeof parsed === 'object' && parsed.uri) payload = parsed
      } catch {
        return
      }
      if (!payload || !payload.uri) return
      if (payload.uri === '/lol-gameflow/v1/gameflow-phase') {
        const phase = typeof payload.data === 'string' ? payload.data : (payload.data && payload.data.phase) || ''
        if (phase) setPhase(phase)
      }
      try { onEvent(payload.uri, payload.data) } catch { /* ignore */ }
    })

    const onDown = () => {
      if (closed) return
      closed = true
      handleDown(ws)
    }
    ws.on('close', onDown)
    ws.on('error', (error) => {
      log('[lcu-watch] WebSocket 异常：' + ((error && error.message) || error))
      try { ws.close() } catch { /* ignore */ }
      if (!opened) onDown()
    })
  }

  function onFallbackTick() {
    if (stopped || !connected) return
    if (!currentPhase) return
    if (!relevantPhases.includes(currentPhase)) return
    try { onFallback() } catch { /* ignore */ }
  }

  function start() {
    if (!stopped) return
    stopped = false
    fallbackTimer = timers.setInterval(onFallbackTick, fallbackMs)
    if (fallbackTimer && typeof fallbackTimer.unref === 'function') fallbackTimer.unref()
    connect()
  }

  function stop() {
    stopped = true
    connecting = false
    connected = false
    if (reconnectTimer != null) {
      timers.clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
    if (fallbackTimer != null) {
      timers.clearInterval(fallbackTimer)
      fallbackTimer = null
    }
    if (socket) {
      const ws = socket
      socket = null
      try { ws.close() } catch { /* ignore */ }
    }
  }

  return {
    start,
    stop,
    connect,
    setPhase,
    get phase() { return currentPhase },
    get connected() { return connected },
    get socket() { return socket },
  }
}

module.exports = { createLcuWatch, DEFAULT_SUBSCRIPTIONS, DEFAULT_RELEVANT_PHASES, defaultCreateSocket }
