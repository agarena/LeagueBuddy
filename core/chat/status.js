'use strict'

const CHAT_STATUS_OPTIONS = Object.freeze([
  { key: 'chat', label: '在线' },
  { key: 'mobile', label: '在线分组' },
  { key: 'away', label: '离开' },
  { key: 'offline', label: '离线' },
  { key: 'dnd', label: '游戏中' },
  { key: 'spectating', label: '观战中' },
])

const ALLOWED = new Set(CHAT_STATUS_OPTIONS.map((item) => item.key))
const LEGACY = { online: 'chat' }

function normalizeAvailability(value) {
  const raw = String(value == null ? '' : value).trim().toLowerCase()
  if (LEGACY[raw]) return LEGACY[raw]
  return ALLOWED.has(raw) ? raw : ''
}

function defaultError(code, message, status) {
  return Object.assign(new Error(message), { code, status })
}

function createChatStatusService(options = {}) {
  const discover = options.discover || require('../lcu/connection').discover
  const request = options.request || require('../lcu/api').lcuRequest
  const getSettings = options.getSettings || (() => ({}))
  const saveSettings = options.saveSettings || (() => {})
  const onState = options.onState
  const log = options.log
  const offMs = Number(options.offMs) > 0 ? Number(options.offMs) : 2500
  const setTimer = options.setTimer || setTimeout
  const clearTimer = options.clearTimer || clearTimeout

  let timer = null
  let running = false
  let stopped = false
  let connectionActive = false
  let failureCount = 0

  function desired() {
    const settings = getSettings() || {}
    return normalizeAvailability(settings.chatStatus && settings.chatStatus.availability) || 'chat'
  }

  function stateFrom(me, fallback) {
    const raw = me && me.availability != null ? me.availability : fallback
    const normalized = normalizeAvailability(raw)
    return {
      connected: true,
      availability: normalized || String(raw || fallback || ''),
      desired: desired(),
      options: CHAT_STATUS_OPTIONS,
    }
  }

  function emit(state) {
    if (typeof onState === 'function') {
      try { onState(state) } catch { /* 推送失败不影响状态操作 */ }
    }
  }

  function stopWatcher() {
    if (timer != null) {
      try { clearTimer(timer) } catch { /* ignore */ }
      timer = null
    }
  }

  function scheduleNext(ms = offMs) {
    if (stopped) return
    stopWatcher()
    timer = setTimer(() => {
      timer = null
      tick().catch(() => {})
    }, ms)
    if (timer && typeof timer.unref === 'function') timer.unref()
  }

  async function readMe(conn) {
    const r = await request(conn, '/lol-chat/v1/me', { timeout: 8000 })
    if (!r || r.status < 200 || r.status >= 300 || !r.json) {
      throw defaultError(
        'CHAT_STATUS_READ_FAILED',
        (r && r.json && r.json.message) || `读取聊天状态失败（HTTP ${(r && r.status) || 0}）`,
        r && r.status
      )
    }
    return r.json
  }

  async function putAvailability(conn, availability) {
    const r = await request(conn, '/lol-chat/v1/me', {
      method: 'PUT',
      body: { availability },
      timeout: 8000,
    })
    if (!r || r.status < 200 || r.status >= 300) {
      throw defaultError(
        'CHAT_STATUS_FAILED',
        (r && r.json && r.json.message) || `切换聊天状态失败（HTTP ${(r && r.status) || 0}）`,
        r && r.status
      )
    }
    return r.json || { availability }
  }

  async function applyOffline() {
    const conn = await discover({ force: false })
    if (!conn || !conn.port) return null
    let me = null
    try { me = await readMe(conn) } catch { /* 读取失败时直接尝试提交 */ }
    if (me && normalizeAvailability(me.availability) === 'offline') return me
    const applied = await putAvailability(conn, 'offline')
    emit(stateFrom(applied, 'offline'))
    return applied
  }

  async function tick() {
    if (stopped || running) return
    if (!connectionActive || desired() !== 'offline') {
      stopWatcher()
      return
    }
    running = true
    let failed = false
    try {
      const conn = await discover({ force: false })
      if (!conn || !conn.port) {
        connectionActive = false
        stopWatcher()
        return
      }
      const me = await readMe(conn)
      if (normalizeAvailability(me.availability) === 'away') {
        const applied = await putAvailability(conn, 'offline')
        emit(stateFrom(applied, 'offline'))
      }
      failureCount = 0
    } catch (error) {
      failed = true
      failureCount += 1
      if (typeof log === 'function') log('[chat-status] 保持离线失败: ' + ((error && error.message) || error))
    } finally {
      running = false
    }
    if (!stopped && connectionActive && desired() === 'offline') {
      const delay = failed ? Math.min(offMs * Math.max(1, failureCount), 10000) : offMs
      scheduleNext(delay)
    }
  }

  async function onConnectionChange(isConnected) {
    const next = !!isConnected
    const was = connectionActive
    connectionActive = next
    if (!next) {
      stopWatcher()
      failureCount = 0
      emit({ connected: false, availability: desired(), desired: desired(), options: CHAT_STATUS_OPTIONS })
      return
    }
    if (was) return
    if (desired() !== 'offline') {
      stopWatcher()
      return
    }
    try {
      await applyOffline()
      failureCount = 0
    } catch (error) {
      failureCount += 1
      if (typeof log === 'function') log('[chat-status] 连接后应用离线失败: ' + ((error && error.message) || error))
    }
    if (!stopped && connectionActive && desired() === 'offline') scheduleNext(offMs)
  }

  async function getState() {
    const want = desired()
    let conn = null
    try { conn = await discover({ force: false }) } catch { conn = null }
    if (!conn || !conn.port) {
      connectionActive = false
      stopWatcher()
      return { connected: false, availability: want, desired: want, options: CHAT_STATUS_OPTIONS }
    }
    try {
      const me = await readMe(conn)
      connectionActive = true
      const state = stateFrom(me, want)
      if (want === 'offline') scheduleNext(offMs)
      else stopWatcher()
      return state
    } catch (error) {
      return {
        connected: false,
        availability: want,
        desired: want,
        options: CHAT_STATUS_OPTIONS,
        error: (error && error.message) || '读取聊天状态失败',
      }
    }
  }

  async function setAvailability(value) {
    const availability = normalizeAvailability(value)
    if (!availability) {
      throw defaultError('CHAT_STATUS_INVALID', `不支持的聊天状态：${String(value == null ? '' : value)}`)
    }
    const conn = await discover({ force: false })
    if (!conn || !conn.port) {
      throw defaultError('NO_CLIENT', '未检测到游戏客户端，请先启动并登录英雄联盟')
    }
    const me = await putAvailability(conn, availability)
    saveSettings({ chatStatus: { availability } })
    connectionActive = true
    failureCount = 0
    if (availability === 'offline') scheduleNext(offMs)
    else stopWatcher()
    const state = stateFrom(me, availability)
    emit(state)
    return state
  }

  function stop() {
    stopped = true
    stopWatcher()
  }

  return { getState, setAvailability, onConnectionChange, stop }
}

module.exports = {
  CHAT_STATUS_OPTIONS,
  normalizeAvailability,
  createChatStatusService,
}
