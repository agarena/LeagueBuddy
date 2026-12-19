'use strict'

// LCU WebSocket 事件桥：
//  1) 监听对局阶段 / 会话 / 选人 / 大厅事件，每局结束把战绩增量同步一次；
//  2) 把事件通知渲染进程，让“当前对局”页面即时刷新。
// 连接断开或客户端未启动时按固定间隔重试，不阻塞主进程其他功能。

const WebSocket = require('ws')
const { lcuRequest } = require('../lcu/api')
const { createAutoRefreshController } = require('./auto-refresh')

const SUBSCRIPTIONS = [
  'OnJsonApiEvent_lol-gameflow_v1_gameflow-phase',
  'OnJsonApiEvent_lol-gameflow_v1_session',
  'OnJsonApiEvent_lol-champ-select_v1_session',
  'OnJsonApiEvent_lol-lobby_v2_lobby',
  'OnJsonApiEvent_lol-summoner_v1_current-summoner'
]

function defaultCreateSocket(conn) {
  const auth = 'Basic ' + Buffer.from(`riot:${conn.token}`, 'utf8').toString('base64')
  return new WebSocket(`wss://riot:${conn.token}@127.0.0.1:${conn.port}`, {
    headers: { Authorization: auth },
    rejectUnauthorized: false
  })
}

function createLiveBridge(options = {}) {
  const discover = options.discover
  const sync = options.sync
  const emit = typeof options.emit === 'function' ? options.emit : () => {}
  const request = options.request || lcuRequest
  const createSocket = options.createSocket || defaultCreateSocket
  const timers = options.timers || { setTimeout, clearTimeout }
  const now = options.now || Date.now
  const reconnectMs = Number.isFinite(options.reconnectMs) ? options.reconnectMs : 5000
  const log = typeof options.log === 'function' ? options.log : () => {}

  const controller = createAutoRefreshController({
    sync,
    now,
    debounceMs: options.debounceMs,
    minIntervalMs: options.minIntervalMs,
    setTimeout: (fn, ms) => timers.setTimeout(fn, ms),
    clearTimeout: (id) => timers.clearTimeout(id),
    emit: (payload) => emit('matches:auto', payload)
  })

  let socket = null
  let stopped = true
  let connecting = false
  let reconnectTimer = null
  let currentPhase = null

  function scheduleReconnect() {
    if (stopped || reconnectTimer != null) return
    reconnectTimer = timers.setTimeout(() => {
      reconnectTimer = null
      connect()
    }, reconnectMs)
  }

  function applyPhase(phase, source = 'event') {
    if (!phase) return null
    const prev = currentPhase
    currentPhase = phase
    const change = controller.handlePhase(phase)
    if (prev !== phase || source === 'initial') {
      emit('matches:live:event', { type: 'phase', phase, previous: prev, at: now() })
    }
    return change
  }

  function handleEvent(uri, data) {
    if (uri === '/lol-gameflow/v1/gameflow-phase') {
      const phase = typeof data === 'string' ? data : (data && data.phase) || null
      applyPhase(phase, 'event')
      return
    }
    if (uri === '/lol-gameflow/v1/session') {
      const phase = data && data.phase
      if (phase) applyPhase(phase, 'session')
      emit('matches:live:event', { type: 'session', phase: currentPhase || phase || null, at: now() })
      return
    }
    if (uri === '/lol-champ-select/v1/session') {
      emit('matches:live:event', { type: 'champ-select', at: now() })
      return
    }
    if (uri === '/lol-lobby/v2/lobby') {
      emit('matches:live:event', { type: 'lobby', at: now() })
      return
    }
    if (uri === '/lol-summoner/v1/current-summoner') {
      emit('matches:live:event', { type: 'summoner', at: now() })
      return
    }
    emit('matches:live:event', { type: 'other', uri, at: now() })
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
      log('[live] 创建 LCU WebSocket 失败：' + ((error && error.message) || error))
      connecting = false
      scheduleReconnect()
      return
    }
    socket = ws
    let opened = false
    let closed = false

    const handleDown = () => {
      if (closed) return
      closed = true
      if (socket === ws) socket = null
      connecting = false
      if (!stopped) {
        if (opened) emit('matches:live:event', { type: 'disconnected', at: now() })
        scheduleReconnect()
      }
    }

    ws.on('open', async () => {
      if (closed || stopped) {
        try { ws.close() } catch { /* ignore */ }
        return
      }
      opened = true
      connecting = false
      for (const endpoint of SUBSCRIPTIONS) {
        try {
          ws.send(JSON.stringify([5, endpoint]))
        } catch {
          /* 单条订阅失败不阻断其他订阅 */
        }
      }
      try {
        const res = await request(conn, '/lol-gameflow/v1/gameflow-phase', { timeout: 4000 })
        const phase = res && res.status === 200 && typeof res.json === 'string' ? res.json : null
        if (phase) applyPhase(phase, 'initial')
      } catch {
        /* 初始阶段读取失败时等待后续事件 */
      }
      emit('matches:live:event', { type: 'connected', phase: currentPhase, at: now() })
      log('[live] LCU 事件连接已建立')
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
      try {
        handleEvent(payload.uri, payload.data)
      } catch (error) {
        log('[live] 处理事件失败：' + ((error && error.message) || error))
      }
    })

    ws.on('close', handleDown)
    ws.on('error', (error) => {
      log('[live] LCU WebSocket 异常：' + ((error && error.message) || error))
      try { ws.close() } catch { /* ignore */ }
      if (!opened) handleDown()
    })
  }

  function start() {
    if (!stopped) return
    stopped = false
    connect()
  }

  function stop() {
    stopped = true
    controller.dispose()
    if (reconnectTimer != null) {
      timers.clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
    if (socket) {
      try { socket.close() } catch { /* ignore */ }
      socket = null
    }
  }

  return {
    start,
    stop,
    handleEvent,
    applyPhase,
    controller,
    get phase() {
      return currentPhase
    },
    get connected() {
      return !!socket
    }
  }
}

module.exports = { createLiveBridge, SUBSCRIPTIONS, defaultCreateSocket }
