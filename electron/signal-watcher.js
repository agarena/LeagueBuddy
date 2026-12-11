'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { queryGamePid } = require('./chat-service')

const DEFAULT_CONFIG = Object.freeze({
  enabled: false,
  pingKey: 71,
  text: '敌人消失，其他路注意安全',
  cooldownMs: 5000,
})
const MAX_RECORDS = 20
const RESERVED_PING_KEYS = new Set([81, 87, 69, 82])

function normalizePingKey(value) {
  if (typeof value === 'string') {
    const input = value.trim()
    const vk = input.match(/^(?:VK_?)?(\d+)$/i)
    if (vk) value = Number(vk[1])
    else if (/^VK_([A-Z])$/i.test(input)) value = input.slice(3).toUpperCase().charCodeAt(0)
    else if (/^[a-z]$/i.test(input)) value = input.toUpperCase().charCodeAt(0)
  }
  if (!Number.isInteger(value) || value < 1 || value > 255) {
    throw Object.assign(new Error('Ping 键必须是单个字母、VK 数字或 VK_字母，且不能使用 Q/W/E/R（81/87/69/82）'), { code: 'INVALID_PING_KEY' })
  }
  if (RESERVED_PING_KEYS.has(value)) {
    throw Object.assign(new Error('Ping 键不能使用 Q/W/E/R（81/87/69/82）'), { code: 'INVALID_PING_KEY' })
  }
  return value
}

function validateSignalConfig(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('信号配置格式无效')
  const config = { ...DEFAULT_CONFIG }
  if (input.enabled !== undefined) {
    if (typeof input.enabled !== 'boolean') throw Object.assign(new Error('enabled 必须是布尔值'), { code: 'INVALID_ENABLED' })
    config.enabled = input.enabled
  }
  if (input.pingKey !== undefined) config.pingKey = normalizePingKey(input.pingKey)
  if (input.text !== undefined) {
    if (typeof input.text !== 'string') throw new Error('信号文案必须是文本')
    config.text = input.text.trim()
    if (!config.text) throw Object.assign(new Error('信号文案不能为空'), { code: 'INVALID_TEXT' })
    if (/[\u0000-\u001f\u007f-\u009f]/.test(config.text)) throw Object.assign(new Error('信号文案不能包含控制字符或换行'), { code: 'INVALID_TEXT' })
    if ([...config.text].length > 200) throw Object.assign(new Error('信号文案最多 200 个字符'), { code: 'INVALID_TEXT' })
  }
  if (input.cooldownMs !== undefined) {
    if (!Number.isInteger(input.cooldownMs) || input.cooldownMs < 0 || input.cooldownMs > 600000) {
      throw Object.assign(new Error('冷却必须是 0–600000 毫秒的整数'), { code: 'INVALID_COOLDOWN' })
    }
    config.cooldownMs = input.cooldownMs
  }
  return config
}

function validateRecords(records) {
  if (!Array.isArray(records)) return []
  return records.filter((r) => r && typeof r === 'object' && typeof r.timestamp === 'string').slice(0, MAX_RECORDS)
}

function createSignalWatcher(options = {}) {
  const native = options.nativeInputService || require('./native-input-service').createNativeInputService()
  const chatService = options.chatService
  if (!chatService || typeof chatService.sendLines !== 'function') throw new TypeError('chatService.sendLines is required')
  const connection = options.connection || require('../core/lcu/connection')
  const request = options.request || require('../core/lcu/api').lcuRequest
  const getGamePid = options.getGamePid || (() => queryGamePid())
  const getPhase = options.getPhase || (async () => {
    const conn = await connection.discover({ force: true })
    if (!conn) return null
    const response = await request(conn, '/lol-gameflow/v1/gameflow-phase', { timeout: 8000 })
    if (!response || response.status !== 200) return null
    return String(response.json || '').replace(/"/g, '')
  })
  const now = options.now || Date.now
  const configFile = options.configFile || path.join(options.userDataDir || process.env.APPDATA || require('node:os').tmpdir(), 'LOL GO', 'signal-config.json')
  let config = { ...DEFAULT_CONFIG }
  let recent = []
  let releaseNative = null
  let unsubscribe = null
  let running = false
  let generation = 0
  let inFlight = false
  let down = false
  let lastTrigger = null
  let lastError = ''
  let emit = options.emit || (() => {})

  if (fs.existsSync(configFile)) {
    try {
      const saved = JSON.parse(fs.readFileSync(configFile, 'utf8'))
      config = { ...config, ...validateSignalConfig(saved.config || {}) }
      recent = validateRecords(saved.recent)
    } catch {

      config = { ...DEFAULT_CONFIG }
      recent = []
    }
  }

  function persist() {
    fs.mkdirSync(path.dirname(configFile), { recursive: true })
    const temp = `${configFile}.tmp`
    fs.writeFileSync(temp, JSON.stringify({ config, recent }, null, 2), 'utf8')
    fs.renameSync(temp, configFile)
  }

  function getSignalStatus() {
    return {
      running,
      nativeAttached: !!releaseNative,
      config: { ...config },
      recent: recent.map((record) => ({ ...record })),
      lastError,
      limitations: '只能识别你自己按下的 Ping 键，不能识别队友信号',
    }
  }

  function notify() { emit(getSignalStatus()) }

  function record(status, reason, error = '') {
    recent = [{
      timestamp: new Date(now()).toISOString(), status, reason,
      text: config.text, pingKey: config.pingKey, ...(error ? { error } : {}),
    }, ...recent].slice(0, MAX_RECORDS)
    persist()
    notify()
  }

  function onKey(event) {
    if (!running || !event || event.injected) return
    const keyCode = Number(event.keyCode)
    if (keyCode !== config.pingKey) return
    if (!event.isDown) { down = false; return }

    if (down) { record('skipped', 'duplicate-keydown'); return }
    down = true
    if (inFlight) { record('skipped', 'busy'); return }
    if (lastTrigger !== null && now() - lastTrigger < config.cooldownMs) {
      record('skipped', 'cooldown')
      return
    }
    const token = generation
    inFlight = true
    void handleKeyDown(token)
  }

  async function isInGame(token) {
    const phase = await getPhase()
    if (token !== generation || !running) return false
    return phase === 'InProgress'
  }

  async function handleKeyDown(token) {
    try {
      if (!await isInGame(token)) { record('skipped', 'not-in-game'); return }
      const pid = await getGamePid()
      if (token !== generation || !running) return
      const foreground = native.instance && typeof native.instance.isProcessForeground === 'function'
        ? native.instance.isProcessForeground(pid)
        : false
      if (!foreground) { record('skipped', 'not-foreground'); return }

      lastTrigger = now()
      const text = config.text
      const result = await chatService.sendLines([text])
      if (token !== generation || !running) return
      const failed = !result || result.ok === false || (result.results || []).some((r) => r.status === 'failed')
      if (failed) {
        const detail = (result?.results || []).find((r) => r.error)?.error || '发送失败'
        lastError = detail
        record('failed', 'send-failed', detail)
      } else {
        lastError = ''
        record('sent', 'sent')
      }
    } catch (error) {
      if (token === generation) {
        lastError = error.message || String(error)
        record('failed', 'check-or-send-error', lastError)
      }
    } finally {
      if (token === generation) inFlight = false
    }
  }

  function configureSignal(input) {
    const previousKey = config.pingKey
    config = { ...config, ...validateSignalConfig(input) }
    if (running && unsubscribe && previousKey !== config.pingKey) {
      unsubscribe()
      down = false
      unsubscribe = native.subscribe(config.pingKey, onKey)
    }
    persist()
    notify()
    return getSignalStatus()
  }

  async function start() {
    if (running) return getSignalStatus()
    generation += 1
    let acquiredRelease = null
    let acquiredUnsubscribe = null
    try {
      acquiredRelease = native.acquire()
      acquiredUnsubscribe = native.subscribe(config.pingKey, onKey)
      config = { ...config, enabled: true }
      persist()
    } catch (error) {
      if (acquiredUnsubscribe) acquiredUnsubscribe()
      if (acquiredRelease) acquiredRelease()
      releaseNative = null
      unsubscribe = null
      running = false
      down = false
      inFlight = false
      lastTrigger = null
      config = { ...config, enabled: false }
      lastError = error.message || String(error)
      try { persist() } catch { /* preserve the original startup error */ }
      notify()
      throw error
    }
    releaseNative = acquiredRelease
    unsubscribe = acquiredUnsubscribe
    running = true
    down = false
    lastTrigger = null
    lastError = ''
    notify()
    return getSignalStatus()
  }

  async function stop() {
    config = { ...config, enabled: false }
    generation += 1
    running = false
    down = false
    inFlight = false
    if (unsubscribe) { unsubscribe(); unsubscribe = null }
    if (releaseNative) { releaseNative(); releaseNative = null }
    persist()
    notify()
    return getSignalStatus()
  }

  return { configureSignal, getSignalStatus, start, stop, setListener: (listener) => { emit = listener } }
}

function registerSignalIpc(handle, watcher) {
  handle('signal:status', () => watcher.getSignalStatus())
  handle('signal:config', (config) => watcher.configureSignal(config))
  handle('signal:start', () => watcher.start())
  handle('signal:stop', () => watcher.stop())
}

module.exports = { createSignalWatcher, registerSignalIpc, validateSignalConfig, normalizePingKey, DEFAULT_CONFIG }
