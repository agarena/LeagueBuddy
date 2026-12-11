'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { EventEmitter } = require('node:events')
const { createVoiceService } = require('../electron/voice-service')

function fixture(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lol-voice-provider-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const input = Object.assign(new EventEmitter(), {
    isInstalled: false,
    install() { this.isInstalled = true },
    uninstall() { this.isInstalled = false },
  })
  const native = require('../electron/native-input-service').createNativeInputService({
    nativeModule: { load() {}, isLoaded: () => true, instance: input },
  })
  const workers = []
  const onlineSessions = []
  const service = createVoiceService({
    modelDir: path.join(__dirname, '..', 'resources', 'models', 'asr-zh'),
    configFile: path.join(dir, 'voice-config.json'),
    nativeInputService: native,
    spawnWorker: () => {
      const worker = new EventEmitter()
      worker.postMessage = (message) => {
        worker.sent = worker.sent || []
        worker.sent.push(message)
        if (message.type === 'init') queueMicrotask(() => worker.emit('message', { type: 'ready', sessionId: message.sessionId }))
        if (message.type === 'end') queueMicrotask(() => worker.emit('message', { type: 'end', sessionId: message.sessionId }))
      }
      worker.kill = () => {}
      workers.push(worker)
      queueMicrotask(() => worker.emit('message', { type: 'booted' }))
      return worker
    },
    createOnlineSession: (args) => {
      const session = {
        args,
        samples: [],
        start: async () => {},
        push: (value) => session.samples.push(value),
        finalize: async () => ({ text: options.onlineText || '在线识别文本' }),
        cancel: () => { session.cancelled = true },
      }
      onlineSessions.push(session)
      return session
    },
    secrets: {
      isAvailable: () => true,
      encrypt: (value) => Buffer.from(`enc:${value}`).toString('base64'),
      decrypt: (value) => Buffer.from(value, 'base64').toString().replace(/^enc:/, ''),
    },
    ...options.service,
  })
  return { service, workers, onlineSessions, native, configFile: path.join(dir, 'voice-config.json') }
}

test('voice defaults to local provider and loads the local worker', async (t) => {
  const f = fixture(t)
  await f.service.start()
  assert.equal(f.service.getStatus().provider, 'local')
  assert.equal(f.service.getStatus().localOnly, true)
  assert.equal(f.workers.length, 1)
})

test('online provider does not spawn the local worker and returns online text', async (t) => {
  const f = fixture(t)
  await f.service.setConfig({
    provider: 'openai',
    online: { baseUrl: 'https://example.com/v1', apiKey: 'secret', model: 'whisper-1' },
  })
  await f.service.start()
  assert.equal(f.workers.length, 0)
  await f.service.startRecording()
  f.service.acceptAudio(Buffer.alloc(6400))
  await f.service.endRecording()
  assert.equal(f.onlineSessions.length, 1)
  assert.equal(f.onlineSessions[0].samples.length, 1)
  assert.equal(f.service.getStatus().transcript, '在线识别文本')
})

test('online failure is explicit and never falls back to the local model', async (t) => {
  const f = fixture(t, {
    service: {
      createOnlineSession: () => ({
        start: async () => {},
        push: () => {},
        finalize: async () => { throw new Error('online failed') },
        cancel: () => {},
      }),
    },
  })
  await f.service.setConfig({ provider: 'deepseek', online: { apiKey: 'secret' } })
  await f.service.start()
  await f.service.startRecording()
  await assert.rejects(() => f.service.endRecording(), /online failed/)
  assert.equal(f.workers.length, 0)
  assert.match(f.service.getStatus().error, /online failed/)
})

test('API keys are encrypted at rest and hidden from status', async (t) => {
  const f = fixture(t)
  await f.service.setConfig({ provider: 'openai', online: { baseUrl: 'https://x', apiKey: 'plain-secret' } })
  const stored = JSON.parse(fs.readFileSync(f.configFile, 'utf8'))
  assert.equal(stored.online.apiKey, '')
  assert.equal(stored.secrets.openai.apiKey, 'ZW5jOnBsYWluLXNlY3JldA==')
  const status = f.service.getStatus()
  assert.equal(status.online.apiKey, '')
  assert.equal(status.localOnly, false)
})
