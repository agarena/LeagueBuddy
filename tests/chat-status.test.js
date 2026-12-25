'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { CHAT_STATUS_OPTIONS, normalizeAvailability, createChatStatusService } = require('../core/chat/status')
const { normalizeSettings, mergeSettings } = require('../core/app-settings')

const ROOT = path.resolve(__dirname, '..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')
const flush = () => new Promise((resolve) => setImmediate(resolve))

function fakeTimers() {
  let seq = 0
  const pending = new Map()
  return {
    setTimer(fn, ms) {
      const id = ++seq
      pending.set(id, { fn, ms })
      return id
    },
    clearTimer(id) { pending.delete(id) },
    count() { return pending.size },
    next() {
      const entry = pending.entries().next()
      if (entry.done) return null
      const [id, item] = entry.value
      pending.delete(id)
      return item
    },
  }
}

function makeService({ availability = 'chat', connected = true, respond } = {}) {
  const timers = fakeTimers()
  const calls = []
  let settings = normalizeSettings({ chatStatus: { availability } })
  const conn = { port: 1234, token: 'token' }
  let isConnected = !!connected
  const service = createChatStatusService({
    discover: async () => (isConnected ? conn : null),
    request: async (_conn, apiPath, opts = {}) => {
      calls.push({ path: apiPath, method: opts.method || 'GET', body: opts.body || null })
      if (respond) return respond(apiPath, opts, calls)
      if ((opts.method || 'GET') === 'GET') return { status: 200, json: { availability: 'chat' } }
      return { status: 200, json: { availability: opts.body.availability } }
    },
    getSettings: () => settings,
    saveSettings: (patch) => {
      settings = mergeSettings(settings, patch)
      return settings
    },
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
    offMs: 2500,
  })
  return { service, calls, timers, getSettings: () => settings, setConnected: (value) => { isConnected = !!value } }
}

test('chat status exposes six unique options and folds legacy online into chat', () => {
  assert.deepEqual(CHAT_STATUS_OPTIONS.map((item) => item.key), ['chat', 'away', 'offline', 'dnd', 'spectating'])
  assert.deepEqual(CHAT_STATUS_OPTIONS.map((item) => item.label), ['在线', '离开', '离线', '游戏中', '观战中'])
  assert.equal(normalizeAvailability('mobile'), '')
  assert.equal(normalizeAvailability('online'), 'chat')
  assert.equal(normalizeAvailability('OFFLINE'), 'offline')
  assert.equal(normalizeAvailability('bogus'), '')
  const merged = mergeSettings(normalizeSettings({}), { chatStatus: { availability: 'offline' } })
  assert.equal(merged.chatStatus.availability, 'offline')
})

test('getState reads availability and maps legacy online to chat', async () => {
  const { service } = makeService({ respond: () => ({ status: 200, json: { availability: 'online' } }) })
  const state = await service.getState()
  assert.equal(state.connected, true)
  assert.equal(state.availability, 'chat')
  assert.equal(state.desired, 'chat')
  assert.deepEqual(state.options, CHAT_STATUS_OPTIONS)
})

test('getState returns saved desired status when client is disconnected', async () => {
  const { service, calls } = makeService({ availability: 'offline', connected: false })
  const state = await service.getState()
  assert.equal(state.connected, false)
  assert.equal(state.availability, 'offline')
  assert.equal(calls.length, 0)
})

test('setAvailability rejects invalid values and sends PUT for valid status', async () => {
  const { service, calls, getSettings, timers } = makeService()
  await assert.rejects(() => service.setAvailability('bogus'), (error) => error.code === 'CHAT_STATUS_INVALID')
  const state = await service.setAvailability('away')
  assert.equal(state.availability, 'away')
  assert.equal(getSettings().chatStatus.availability, 'away')
  assert.deepEqual(calls[0], { path: '/lol-chat/v1/me', method: 'PUT', body: { availability: 'away' } })
  assert.equal(timers.count(), 0)
})

test('selecting offline starts the watcher and switching away stops it', async () => {
  const { service, timers } = makeService()
  await service.setAvailability('offline')
  assert.equal(timers.count(), 1)
  await service.setAvailability('chat')
  assert.equal(timers.count(), 0)
})

test('offline lock re-applies offline after client drifts to away and ignores other states', async () => {
  let current = 'offline'
  const { service, calls, timers } = makeService({
    availability: 'offline',
    respond: (_path, opts) => {
      if ((opts.method || 'GET') === 'PUT') {
        current = opts.body.availability
        return { status: 200, json: { availability: current } }
      }
      return { status: 200, json: { availability: current } }
    },
  })
  await service.onConnectionChange(true)
  const initialPuts = calls.filter((call) => call.method === 'PUT').length
  assert.equal(initialPuts, 0, '已在离线状态时不重复提交')
  assert.equal(timers.count(), 1)

  current = 'away'
  const first = timers.next()
  first.fn()
  await flush()
  assert.equal(calls.filter((call) => call.method === 'PUT').length, 1)
  assert.equal(current, 'offline')
  assert.equal(timers.count(), 1)

  current = 'dnd'
  const second = timers.next()
  second.fn()
  await flush()
  assert.equal(calls.filter((call) => call.method === 'PUT').length, 1, '不抢客户端强制的游戏中状态')
  assert.equal(timers.count(), 1)

  await service.onConnectionChange(true)
  assert.equal(calls.filter((call) => call.method === 'PUT').length, 1, '重复连接通知不重复提交')
})

test('offline lock applies on reconnect and stops on disconnect', async () => {
  let current = 'away'
  const { service, calls, timers } = makeService({
    availability: 'offline',
    respond: (_path, opts) => {
      if ((opts.method || 'GET') === 'PUT') {
        current = opts.body.availability
        return { status: 200, json: { availability: current } }
      }
      return { status: 200, json: { availability: current } }
    },
  })
  await service.onConnectionChange(true)
  assert.equal(calls.filter((call) => call.method === 'PUT').length, 1)
  assert.equal(current, 'offline')
  assert.equal(timers.count(), 1)
  await service.onConnectionChange(false)
  assert.equal(timers.count(), 0)
  current = 'away'
  await service.onConnectionChange(true)
  assert.equal(calls.filter((call) => call.method === 'PUT').length, 2)
})

test('status service reports PUT errors with client message', async () => {
  const { service } = makeService({
    respond: (_path, opts) => (opts.method === 'PUT'
      ? { status: 400, json: { message: '当前状态不可用' } }
      : { status: 200, json: { availability: 'chat' } }),
  })
  await assert.rejects(() => service.setAvailability('spectating'), /当前状态不可用/)
})

test('chat status UI: 顶栏状态灯切换与透明徽章，设置页不再放聊天状态面板', () => {
  const settingsPage = read('src/pages/SettingsPage.jsx')
  const app = read('src/App.jsx')
  const badge = read('src/components/chat/ChatStatusBadge.jsx')
  const shell = read('src/styles/deck/shell.css')
  const preload = read('electron/preload.js')
  const main = read('electron/main.js')
  assert.equal(settingsPage.includes('ChatStatusPanel'), false, '设置页移除聊天状态面板')
  assert.equal(settingsPage.includes('聊天状态'), false, '设置页不再出现聊天状态')
  assert.match(app, /<ChatStatusBadge api=\{api\} connected=\{connected\} \/>/)
  assert.match(badge, /role="menu"/)
  assert.match(badge, /role="menuitemradio"/)
  assert.match(badge, /chatStatusSet/)
  assert.match(badge, /cd-status-badge/)
  assert.match(badge, /cd-status-dot/)
  assert.match(shell, /\.cd-status-badge \{/)
  assert.match(shell, /\.cd-status-menu \{/)
  assert.equal(badge.includes('尝试锁定离线状态'), false)
  assert.equal(settingsPage.includes('尝试锁定离线状态'), false)
  assert.match(preload, /chatStatusGet: \(\) => ipcRenderer\.invoke\('chat:status:get'\)/)
  assert.match(preload, /chatStatusSet: \(availability\) => ipcRenderer\.invoke\('chat:status:set'/)
  assert.match(preload, /onChatStatus:/)
  assert.match(main, /handle\('chat:status:get'/)
  assert.match(main, /handle\('chat:status:set'/)
  assert.match(main, /chatStatusService\?\.onConnectionChange\?\./)
})
