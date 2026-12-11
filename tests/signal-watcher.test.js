'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const Module = require('node:module')
const { transformSync } = require('esbuild')
const { createNativeInputService } = require('../electron/native-input-service')

function loadSignalPanelHelpers() {
  const filename = path.join(__dirname, '..', 'src', 'pages', 'SignalPanel.jsx')
  const { code } = transformSync(fs.readFileSync(filename, 'utf8'), {
    loader: 'jsx',
    format: 'cjs',
    target: 'node18',
  })
  const loaded = new Module(filename, module)
  loaded.filename = filename
  loaded.paths = Module._nodeModulePaths(path.dirname(filename))
  loaded._compile(code, filename)
  return loaded.exports
}

function fixture(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lol-signal-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const listeners = new Set()
  let installed = 0
  const nativeInstance = {
    isInstalled: false,
    install() { this.isInstalled = true; installed++ },
    uninstall() { this.isInstalled = false },
    on(_name, fn) { listeners.add(fn) },
    off(_name, fn) { listeners.delete(fn) },
    isProcessForeground: (pid) => options.foreground !== false,
  }
  const native = createNativeInputService({ nativeModule: { isLoaded: () => true, instance: nativeInstance } })
  const sent = []
  const calls = []
  const watcher = require('../electron/signal-watcher').createSignalWatcher({
    configFile: path.join(dir, 'signal-config.json'),
    nativeInputService: native,
    chatService: { sendLines: async (lines) => { sent.push(lines); return options.sendResult || { ok: true, sent: 1 } } },
    getGamePid: async () => { calls.push('pid'); return 123 },
    getPhase: async () => { calls.push('phase'); return options.phase || 'InProgress' },
    now: options.now || (() => Date.now()),
    ...options.watcher,
  })
  return {
    dir, watcher, native, nativeInstance, sent, calls,
    emit: (isDown, keyCode = 71, injected = false) => listeners.forEach((fn) => fn({
      keyCode,
      isDown,
      ...(injected ? { injected: true } : {}),
    })),
    get installed() { return installed },
  }
}

const tick = () => new Promise((resolve) => setImmediate(resolve))

test('signal: defaults, letter/VK normalization and strict validation', (t) => {
  const { watcher } = fixture(t)
  const config = watcher.getSignalStatus().config
  assert.equal(config.enabled, false)
  assert.equal(config.pingKey, 71)
  assert.equal(config.text, '敌人消失，其他路注意安全')
  assert.equal(config.cooldownMs, 5000)
  watcher.configureSignal({ pingKey: 'g', text: '注意安全', cooldownMs: 1000 })
  assert.equal(watcher.getSignalStatus().config.pingKey, 71)
  watcher.configureSignal({ pingKey: 'VK_H' })
  assert.equal(watcher.getSignalStatus().config.pingKey, 72)
  watcher.configureSignal({ pingKey: 71 })
  for (const invalid of [
    { pingKey: '' }, { pingKey: 'GG' }, { pingKey: 0 }, { pingKey: 256 },
    { text: '' }, { text: 'a\nb' }, { text: 'x'.repeat(201) },
    { cooldownMs: -1 }, { cooldownMs: 1.5 }, { enabled: 'yes' },
  ]) assert.throws(() => watcher.configureSignal(invalid))
})

test('signal: Q/W/E/R are rejected in every supported Ping key format', () => {
  const { normalizePingKey } = require('../electron/signal-watcher')
  for (const key of [
    'Q', 'W', 'E', 'R', 81, 87, 69, 82,
    '81', '87', '69', '82', 'VK_81', 'VK_87', 'VK_69', 'VK_82',
    'VK_Q', 'VK_W', 'VK_E', 'VK_R', 'vk_q', 'vk_w', 'vk_e', 'vk_r',
  ]) {
    assert.throws(
      () => normalizePingKey(key),
      (error) => error.code === 'INVALID_PING_KEY' && /Q\/W\/E\/R/.test(error.message),
    )
  }
})

test('signal: persists config and recent records in local JSON', (t) => {
  const { dir, watcher } = fixture(t)
  watcher.configureSignal({ pingKey: 'H', text: '小心', cooldownMs: 100 })
  const file = path.join(dir, 'signal-config.json')
  assert.equal(JSON.parse(fs.readFileSync(file)).config.pingKey, 72)
  const reopened = require('../electron/signal-watcher').createSignalWatcher({ configFile: file, chatService: { sendLines: async () => ({ ok: true }) } })
  assert.equal(reopened.getSignalStatus().config.text, '小心')
})

test('signal: reconfiguring the Ping key while running moves the subscription', async (t) => {
  const f = fixture(t)
  await f.watcher.start()
  f.watcher.configureSignal({ pingKey: 'H' })
  f.emit(true, 71)
  await tick()
  assert.deepEqual(f.sent, [])
  f.emit(true, 72)
  await tick()
  assert.deepEqual(f.sent, [['敌人消失，其他路注意安全']])
})

test('signal: corrupted local JSON falls back to safe defaults', (t) => {
  const { dir } = fixture(t)
  const file = path.join(dir, 'signal-config.json')
  fs.writeFileSync(file, '{broken')
  const watcher = require('../electron/signal-watcher').createSignalWatcher({ configFile: file, chatService: { sendLines: async () => ({ ok: true }) } })
  assert.equal(watcher.getSignalStatus().config.pingKey, 71)
  assert.equal(watcher.getSignalStatus().running, false)
})

test('signal: keyUp and other keys never trigger', async (t) => {
  const f = fixture(t)
  await f.watcher.start()
  f.emit(false)
  f.emit(true, 72)
  await tick()
  assert.deepEqual(f.sent, [])
  assert.deepEqual(f.calls, [])
})

test('signal: injected events never trigger checks or sends', async (t) => {
  const f = fixture(t)
  await f.watcher.start()
  f.emit(true, 71, true)
  await tick()
  assert.deepEqual(f.sent, [])
  assert.deepEqual(f.calls, [])
  assert.deepEqual(f.watcher.getSignalStatus().recent, [])
})

test('signal: does not send outside a game', async (t) => {
  const f = fixture(t, { phase: 'Lobby' })
  await f.watcher.start()
  f.emit(true)
  await tick()
  assert.deepEqual(f.sent, [])
  assert.deepEqual(f.calls, ['phase'])
  assert.equal(f.watcher.getSignalStatus().recent[0].status, 'skipped')
  assert.equal(f.watcher.getSignalStatus().recent[0].reason, 'not-in-game')
})

test('signal: does not query PID or send when game is not foreground', async (t) => {
  const f = fixture(t, { foreground: false })
  await f.watcher.start()
  f.emit(true)
  await tick()
  assert.deepEqual(f.sent, [])
  assert.deepEqual(f.calls, ['phase', 'pid'])
  assert.equal(f.watcher.getSignalStatus().recent[0].reason, 'not-foreground')
})

test('signal: checks PID/foreground and sends exactly the fixed text through ChatService', async (t) => {
  const f = fixture(t)
  await f.watcher.start()
  f.emit(true)
  await tick()
  assert.deepEqual(f.calls, ['phase', 'pid'])
  assert.deepEqual(f.sent, [['敌人消失，其他路注意安全']])
  assert.equal(f.watcher.getSignalStatus().recent[0].status, 'sent')
})

test('signal: repeated keyDown and cooldown are debounced, keyUp re-arms after cooldown', async (t) => {
  let now = 1000
  const f = fixture(t, { now: () => now })
  await f.watcher.start()
  f.watcher.configureSignal({ cooldownMs: 5000 })
  f.emit(true)
  await tick()
  f.emit(true)
  await tick()
  f.emit(false)
  f.emit(true)
  await tick()
  assert.equal(f.sent.length, 1)
  now += 5000
  f.emit(true)
  await tick()
  assert.equal(f.sent.length, 1)
  f.emit(false)
  f.emit(true)
  await tick()
  assert.equal(f.sent.length, 2)
})

test('signal: does not queue concurrent checks while a send is pending', async (t) => {
  let finish
  const f = fixture(t, { sendResult: new Promise((resolve) => { finish = resolve }) })
  await f.watcher.start()
  f.emit(true)
  f.emit(false)
  f.emit(true)
  await tick()
  assert.equal(f.calls.length, 2)
  assert.equal(f.sent.length, 1)
  finish({ ok: true, sent: 1 })
  await tick()
})

test('signal: send failure is recorded without retry', async (t) => {
  const f = fixture(t, { sendResult: { ok: false, results: [{ status: 'failed', error: '输入闸门拒绝' }] } })
  await f.watcher.start()
  f.emit(true)
  await tick()
  await tick()
  assert.equal(f.sent.length, 1)
  const record = f.watcher.getSignalStatus().recent[0]
  assert.equal(record.status, 'failed')
  assert.match(record.error, /拒绝/)
})

test('signal: thrown send/check errors are recorded and do not reject the observer', async (t) => {
  const f = fixture(t, { watcher: { getPhase: async () => { throw new Error('LCU 超时') } } })
  await f.watcher.start()
  assert.doesNotThrow(() => f.emit(true))
  await tick()
  assert.equal(f.watcher.getSignalStatus().recent[0].status, 'failed')
  assert.equal(f.watcher.getSignalStatus().recent[0].error, 'LCU 超时')
})

test('signal: failed native acquire leaves disabled state and does not persist enabled=true', async (t) => {
  const f = fixture(t, {
    watcher: {
      nativeInputService: {
        acquire() { throw new Error('native acquire failed') },
        subscribe() { assert.fail('subscribe must not run after acquire fails') },
      },
    },
  })
  f.watcher.configureSignal({ enabled: false })
  await assert.rejects(() => f.watcher.start(), /native acquire failed/)
  const status = f.watcher.getSignalStatus()
  assert.equal(status.running, false)
  assert.equal(status.nativeAttached, false)
  assert.equal(status.config.enabled, false)
  const saved = JSON.parse(fs.readFileSync(path.join(f.dir, 'signal-config.json'), 'utf8'))
  assert.equal(saved.config.enabled, false)
})

test('signal: failed native subscription rolls back acquire and enabled state', async (t) => {
  let released = 0
  const f = fixture(t, {
    watcher: {
      nativeInputService: {
        acquire() { return () => { released += 1 } },
        subscribe() { throw new Error('native subscribe failed') },
      },
    },
  })
  f.watcher.configureSignal({ enabled: false })
  await assert.rejects(() => f.watcher.start(), /native subscribe failed/)
  const status = f.watcher.getSignalStatus()
  assert.equal(status.running, false)
  assert.equal(status.nativeAttached, false)
  assert.equal(status.config.enabled, false)
  assert.equal(released, 1)
  const saved = JSON.parse(fs.readFileSync(path.join(f.dir, 'signal-config.json'), 'utf8'))
  assert.equal(saved.config.enabled, false)
})

test('signal: failed acquire clears a previously enabled persisted config', async (t) => {
  const f = fixture(t, {
    watcher: {
      nativeInputService: {
        acquire() { throw new Error('native acquire failed') },
        subscribe() { assert.fail('subscribe must not run after acquire fails') },
      },
    },
  })
  f.watcher.configureSignal({ enabled: true })
  const file = path.join(f.dir, 'signal-config.json')
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).config.enabled, true)
  await assert.rejects(() => f.watcher.start(), /native acquire failed/)
  const status = f.watcher.getSignalStatus()
  assert.equal(status.running, false)
  assert.equal(status.nativeAttached, false)
  assert.equal(status.config.enabled, false)
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).config.enabled, false)
})

test('signal: failed subscribe clears a previously enabled persisted config and releases acquire', async (t) => {
  let released = 0
  const f = fixture(t, {
    watcher: {
      nativeInputService: {
        acquire() { return () => { released += 1 } },
        subscribe() { throw new Error('native subscribe failed') },
      },
    },
  })
  f.watcher.configureSignal({ enabled: true })
  const file = path.join(f.dir, 'signal-config.json')
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).config.enabled, true)
  await assert.rejects(() => f.watcher.start(), /native subscribe failed/)
  const status = f.watcher.getSignalStatus()
  assert.equal(status.running, false)
  assert.equal(status.nativeAttached, false)
  assert.equal(status.config.enabled, false)
  assert.equal(released, 1)
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).config.enabled, false)
})

test('signal: stop releases its native reference and never steals another owner', async (t) => {
  const f = fixture(t)
  const otherRelease = f.native.acquire()
  await f.watcher.start()
  assert.equal(f.native.refCount, 2)
  assert.equal(f.installed, 1)
  await f.watcher.stop()
  assert.equal(f.native.refCount, 1)
  assert.equal(f.nativeInstance.isInstalled, true)
  f.emit(true)
  await tick()
  assert.deepEqual(f.sent, [])
  await f.watcher.start()
  await f.watcher.stop()
  await f.watcher.stop()
  assert.equal(f.native.refCount, 1)
  otherRelease()
  assert.equal(f.nativeInstance.isInstalled, false)
})

test('signal: stop during async check or send prevents late sends', async (t) => {
  let resolvePhase
  const f = fixture(t, { watcher: { getPhase: () => new Promise((resolve) => { resolvePhase = resolve }) } })
  await f.watcher.start()
  f.emit(true)
  await f.watcher.stop()
  resolvePhase('InProgress')
  await tick()
  assert.deepEqual(f.sent, [])
  assert.equal(f.native.refCount, 0)
})

test('IPC: signal status/config/start/stop and preload methods are exposed', async () => {
  const { registerSignalIpc } = require('../electron/signal-watcher')
  const handlers = new Map()
  const calls = []
  registerSignalIpc((channel, fn) => handlers.set(channel, fn), {
    getSignalStatus: () => ({ running: false }),
    configureSignal: (config) => calls.push(['config', config]),
    start: async () => calls.push(['start']),
    stop: async () => calls.push(['stop']),
  })
  await handlers.get('signal:status')()
  await handlers.get('signal:config')({ text: 'x' })
  await handlers.get('signal:start')()
  await handlers.get('signal:stop')()
  assert.deepEqual(calls, [['config', { text: 'x' }], ['start'], ['stop']])

  const { execFileSync } = require('node:child_process')
  const script = `
    const Module = require('node:module'); const original = Module._load; let api;
    Module._load = function(name, ...args) { if (name !== 'electron') return original.call(this, name, ...args); return { contextBridge: { exposeInMainWorld: (_, value) => { api = value } }, ipcRenderer: { invoke: async (...args) => args, on() {}, removeListener() {} } } };
    require('./electron/preload'); Module._load = original;
    console.log(JSON.stringify(['signalStatus','signalConfig','signalStart','signalStop'].map(k => [k, typeof api[k]])));`
  const exposed = JSON.parse(execFileSync(process.execPath, ['-e', script], { cwd: path.join(__dirname, '..'), encoding: 'utf8' }))
  assert.deepEqual(exposed, [['signalStatus', 'function'], ['signalConfig', 'function'], ['signalStart', 'function'], ['signalStop', 'function']])
})

test('UI: Ping key helpers match core formats, reject QWER, and label numeric VK codes', () => {
  const { keyLabel, isValidPingKey, signalConfigForForm, signalConfigDraft } = loadSignalPanelHelpers()
  assert.equal(keyLabel(71), 'G')
  assert.equal(keyLabel('VK_H'), 'H')
  assert.equal(keyLabel(112), '112')
  assert.deepEqual(signalConfigForForm({ enabled: false, pingKey: 71 }), { enabled: false, pingKey: 'G' })
  assert.deepEqual(
    signalConfigDraft({ enabled: true, pingKey: 'VK_71', text: ' 小心 ', cooldownMs: '5000' }),
    { enabled: false, pingKey: 'VK_71', text: '小心', cooldownMs: 5000 },
  )
  for (const key of ['G', 'g', 71, '71', 'VK_G', 'VK_71', 'H', 72, 'VK_H', 1, 'VK_1']) {
    assert.equal(isValidPingKey(key), true, `expected ${String(key)} to be accepted`)
  }
  for (const key of [
    'Q', 'W', 'E', 'R', 81, 87, 69, 82,
    '81', '87', '69', '82', 'VK_81', 'VK_87', 'VK_69', 'VK_82',
    'VK_Q', 'VK_W', 'VK_E', 'VK_R', 'vk_q', 'vk_w', 'vk_e', 'vk_r',
  ]) {
    assert.equal(isValidPingKey(key), false, `expected ${String(key)} to be rejected`)
  }
  for (const key of ['', 'GG', 0, 256, 'VK_', 'VK_GG', '81x', null, undefined, {}, []]) {
    assert.equal(isValidPingKey(key), false, `expected ${String(key)} to be rejected`)
  }
})

test('UI: signal tab is enabled and documents the teammate-signal limitation', () => {
  const page = fs.readFileSync(path.join(__dirname, '..', 'src', 'pages', 'ChatPage.jsx'), 'utf8')
  assert.doesNotMatch(page, /key: 'signal'.*upcoming/)
  const panel = fs.readFileSync(path.join(__dirname, '..', 'src', 'pages', 'SignalPanel.jsx'), 'utf8')
  assert.match(page + panel, /只能识别你自己按下的 Ping 键，不能识别队友信号/)
  assert.match(panel, /Q\/W\/E\/R/)
  assert.match(panel, /signalConfigForForm\(status\.config\)/)
  assert.doesNotMatch(panel, /enabled:\s*true/)
})
