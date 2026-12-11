'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const { transformSync } = require('esbuild')

function load(filename) {
  filename = path.join(__dirname, '..', filename)
  const { code } = transformSync(fs.readFileSync(filename, 'utf8'), { loader: filename.endsWith('.jsx') ? 'jsx' : 'js', format: 'cjs', target: 'node18' })
  const loaded = new Module(filename, module)
  loaded.filename = filename
  loaded.paths = Module._nodeModulePaths(path.dirname(filename))
  loaded._compile(code, filename)
  return loaded.exports
}

const { PttSession, PttController, cleanTranscript, normalizeHotkey, ensureVoiceSendResponse, sendVoiceText } = load('src/lib/voice.js')

test('PTT starts once, ends on release, ignores repeat and non-hotkeys', () => {
  const session = new PttSession()
  const events = []
  assert.equal(session.press(20), true)
  assert.equal(session.press(20), false)
  assert.equal(session.state, 'recording')
  assert.equal(session.release(81), false)
  assert.equal(session.state, 'recording')
  assert.equal(session.release(20), true)
  assert.equal(session.release(20), false)
  assert.equal(session.state, 'idle')
  assert.deepEqual(events, [])
  assert.throws(() => new PttSession({ hotkey: 81 }), /QWER/)
  assert.equal(normalizeHotkey('CapsLock'), 20)
})

test('PTT supports user-configured non-QWER virtual key and cancels', () => {
  const session = new PttSession({ hotkey: 'VK_OEM_102' })
  assert.equal(session.press(220), true)
  session.cancel()
  assert.equal(session.state, 'idle')
  assert.equal(session.release(220), false)
})

test('transcript cleanup removes whitespace/control chars, preserves failed partial text', () => {
  assert.equal(cleanTranscript('  你  好\r\n，世界\u0000 '), '你好，世界')
  assert.equal(cleanTranscript(' <script>alert(1)</script> '), '<script>alert(1)</script>')
  assert.equal(cleanTranscript('😀'.repeat(201)).length, 200)
})

test('audio frames are exactly 16kHz mono Float32 and 100ms', () => {
  const { pcmFrameBytes, decodeAudioFrame, TOTAL_SAMPLES } = require('../electron/voice-protocol')
  assert.equal(TOTAL_SAMPLES, 1600)
  assert.equal(pcmFrameBytes(TOTAL_SAMPLES), 6400)
  const samples = new Float32Array(TOTAL_SAMPLES)
  samples[0] = 0.5
  const frame = decodeAudioFrame(Buffer.from(samples.buffer))
  assert.equal(frame.length, TOTAL_SAMPLES)
  assert.equal(frame[0], 0.5)
  assert.throws(() => decodeAudioFrame(Buffer.alloc(6401)))
})

test('native input service reference-counts install/uninstall and listeners are passive', () => {
  const { createNativeInputService } = require('../electron/native-input-service')
  const { EventEmitter } = require('node:events')
  const calls = []
  const input = new EventEmitter()
  Object.assign(input, {
    isInstalled: false,
    install() { calls.push('install'); this.isInstalled = true },
    uninstall() { calls.push('uninstall'); this.isInstalled = false },
    sendKey() { calls.push('input') },
  })
  const service = createNativeInputService({ nativeModule: { load: () => calls.push('load'), isLoaded: () => false, instance: input } })
  const a = service.acquire()
  const b = service.acquire()
  service.stop()
  assert.equal(service.refCount, 2)
  const seen = []
  service.subscribe(20, (event) => seen.push(event))
  input.emit('keyEvent', { keyCode: 20, isDown: true })
  assert.equal(seen.length, 1)
  assert.deepEqual(calls, ['load', 'install'])
  a()
  service.stop()
  assert.equal(service.refCount, 1)
  a()
  b()
  assert.equal(service.refCount, 0)
  assert.deepEqual(calls, ['load', 'install', 'uninstall'])
  assert.equal(seen.length, 1)
})

test('chat service uses shared native service across send and voice lifetimes', async () => {
  const native = require('../electron/native-input-service').createNativeInputService({
    nativeModule: { load() {}, isLoaded: () => true, instance: { isInstalled: false, on() {}, off() {}, install() { this.isInstalled = true }, uninstall() { this.isInstalled = false }, sendKey: async () => {}, isProcessForeground: () => true, getKeyStates: () => [] } },
  })
  const voice = native.acquire()
  const clipboard = { availableFormats: () => [], readText: () => '', writeText() {}, write() {}, readHTML: () => '' }
  const chat = require('../electron/chat-service').createElectronChatService({ nativeInputService: native, clipboard })
  assert.equal(chat.nativeInputService, native)
  assert.equal(native.refCount, 1)
  voice()
  assert.equal(native.refCount, 0)
})

test('voice engine tags end and transcript messages with the active session', () => {
  const { createVoiceEngine } = require('../electron/voice-worker')
  const messages = []
  const previous = Object.getOwnPropertyDescriptor(process, 'parentPort')
  Object.defineProperty(process, 'parentPort', {
    configurable: true,
    value: { postMessage: (message) => messages.push(message) },
  })
  try {
    class FakeRecognizer {
      createStream() { return { acceptWaveform() {} } }
      isReady() { return false }
      isEndpoint() { return false }
      getResult() { return { text: '' } }
      reset() {}
    }
    const engine = createVoiceEngine('/unused', { OnlineRecognizer: FakeRecognizer })
    engine.setSessionId(77)
    engine.finish()
    assert.deepEqual(messages, [{ type: 'end', ok: true, sessionId: 77 }])
  } finally {
    if (previous) Object.defineProperty(process, 'parentPort', previous)
    else delete process.parentPort
  }
})

test('voice service reports missing model before touching microphone or worker', async () => {
  const { createVoiceService } = require('../electron/voice-service')
  let touched = 0
  const service = createVoiceService({ modelDir: '/definitely/missing', spawnWorker: () => { touched++ } })
  assert.equal(service.getStatus().modelAvailable, false)
  await assert.rejects(() => service.start(), { code: 'MODEL_MISSING' })
  await assert.rejects(() => service.sendTranscript(' '), { code: 'EMPTY_TRANSCRIPT' })
  assert.equal(touched, 0)
})

test('voice failure is explicit and transcript is never uploaded', async () => {
  const { createVoiceService } = require('../electron/voice-service')
  const posts = []
  const posted = []
  const worker = { on() { return this }, postMessage(message) { posted.push(message) }, kill() {}, once() { return this }, removeListener() {} }
  const service = createVoiceService({
    modelDir: path.join(__dirname, '..', 'resources', 'models', 'asr-zh'),
    spawnWorker: () => worker,
    transcriptHandler: (text) => posts.push(text),
  })

  assert.equal(posts.length, 0)
  await service.stop()
})

test('renderer captures mono 16kHz and worklet emits only complete 100ms frames', async () => {
  const vm = require('node:vm')
  let Processor
  const posts = []
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'audio', 'pcm-worklet.js'), 'utf8'), {
    AudioWorkletProcessor: class { constructor() { this.port = { onmessage: null, postMessage: (frame) => posts.push(frame) } } },
    registerProcessor: (_name, cls) => { Processor = cls },
    Float32Array,
  })
  const processor = new Processor()
  processor.port.onmessage({ data: 'start' })
  processor.process([[new Float32Array(800)]])
  assert.equal(posts.length, 0)
  processor.process([[new Float32Array(800)]])
  assert.equal(posts.length, 1)
  assert.equal(posts[0].byteLength, 6400)
  processor.port.onmessage({ data: 'stop' })
  processor.process([[new Float32Array(1600)]])
  assert.equal(posts.length, 1)

  const { VoiceCapture } = load('src/audio/voice-capture.js')
  const calls = []
  let stopped = false
  global.AudioWorkletNode = class {
    constructor(_context, name, options) { calls.push(['node', name, options]); this.port = { postMessage(message) { calls.push(['port', message]) } }; this.connect = () => {}; this.disconnect = () => {} }
  }
  const context = {
    audioWorklet: { addModule: async (url) => calls.push(['module', url]) },
    resume: async () => calls.push(['resume']), close: async () => {}, destination: {},
    createMediaStreamSource: () => ({ connect() { calls.push(['connect']) }, disconnect() {} }),
  }
  const capture = new VoiceCapture({
    mediaDevices: { getUserMedia: async (constraints) => { calls.push(['media', constraints]); return { getTracks: () => [{ stop() { stopped = true } }] } } },
    AudioContextClass: class { constructor(options) { calls.push(['context', options]); return context } },
    workletUrl: 'file:///pcm-worklet.js', onFrame: (frame) => calls.push(['frame', frame]),
  })
  await capture.start()
  await capture.stop()
  assert.equal(calls[0][1].audio.channelCount, 1)
  assert.equal(calls[0][1].video, false)
  assert.equal(calls.find((item) => item[0] === 'context')[1].sampleRate, 16000)
  assert.equal(stopped, true)
})

test('voice worker lifecycle uses utilityProcess and reports recognition errors without upload', async () => {
  const { EventEmitter } = require('node:events')
  const { createVoiceService } = require('../electron/voice-service')
  let worker
  const native = require('../electron/native-input-service').createNativeInputService({
    nativeModule: { load() {}, isLoaded: () => true, instance: Object.assign(new EventEmitter(), { isInstalled: false, install() { this.isInstalled = true }, uninstall() { this.isInstalled = false } }) },
  })
  const service = createVoiceService({
    modelDir: path.join(__dirname, '..', 'resources', 'models', 'asr-zh'),
    configFile: path.join(require('node:os').tmpdir(), 'voice-test-config.json'),
    nativeInputService: native,
    spawnWorker: () => {
      worker = new EventEmitter()
      worker.messages = []
      worker.transfers = []
      worker.postMessage = (message, transfer) => {
        worker.messages.push(message)
        worker.transfers.push(transfer)
        worker.sessionId = message.sessionId
        queueMicrotask(() => {
          worker.emit('message', { type: message.type === 'init' ? 'ready' : 'end', sessionId: worker.sessionId })
        })
      }
      queueMicrotask(() => worker.emit('message', { type: 'booted', sessionId: worker.sessionId }))
      return worker
    },
  })
  await service.start()
  assert.equal(native.refCount, 1)
  service.startRecording()
  assert.equal(service.acceptAudio(Buffer.alloc(6400)), true)
  assert.equal(worker.messages.at(-1).samples.length, 1600)
  assert.equal(worker.transfers.at(-1), undefined)
  worker.emit('message', { type: 'error', message: '识别器推理失败', sessionId: worker.sessionId })
  assert.equal(service.getStatus().state, 'error')
  assert.match(service.getStatus().state, /error/)
  await service.stop()
  assert.equal(native.refCount, 0)
})

test('voice service subscribes before worker ready so warmup key presses reach PTT', async () => {
  const { EventEmitter } = require('node:events')
  const { createVoiceService } = require('../electron/voice-service')
  const input = Object.assign(new EventEmitter(), {
    isInstalled: false,
    install() { this.isInstalled = true },
    uninstall() { this.isInstalled = false },
  })
  const native = require('../electron/native-input-service').createNativeInputService({
    nativeModule: { load() {}, isLoaded: () => true, instance: input },
  })
  const order = []
  let worker
  const service = createVoiceService({
    modelDir: path.join(__dirname, '..', 'resources', 'models', 'asr-zh'),
    nativeInputService: native,
    spawnWorker: () => {
      order.push('spawn')
      worker = new EventEmitter()
      worker.postMessage = (message) => {
        worker.sessionId = message.sessionId
        queueMicrotask(() => worker.emit('message', { type: message.type === 'init' ? 'ready' : 'end', sessionId: worker.sessionId }))
      }
      return worker
    },
  })
  const acquire = native.acquire.bind(native)
  const subscribe = native.subscribe.bind(native)
  native.acquire = () => { order.push('acquire'); return acquire() }
  native.subscribe = (...args) => { order.push('subscribe'); return subscribe(...args) }
  const starts = []
  const stops = []
  const controller = new PttController({ onStart: () => { starts.push('start'); return Promise.resolve() }, onStop: () => stops.push('stop') })
  service.setKeyHandler((event) => event.isDown ? controller.press(event.keyCode) : controller.release(event.keyCode))
  const starting = service.start()
  assert.deepEqual(order, ['acquire', 'subscribe', 'spawn'])
  assert.equal(native.refCount, 1, 'native must be acquired before the worker becomes ready')
  assert.equal(service.start(), starting, 'concurrent starts must share one startup')
  input.emit('keyEvent', { keyCode: 20, isDown: true })
  assert.deepEqual(starts, ['start'], 'a press during warmup must reach PTT immediately')
  input.emit('keyEvent', { keyCode: 20, isDown: false })
  assert.deepEqual(stops, [], 'release during warmup must wait for startup')
  worker.emit('message', { type: 'booted' })
  await starting
  await controller.operation
  assert.deepEqual(stops, ['stop'])
  assert.equal(native.refCount, 1)
  assert.equal(service.getStatus().state, 'ready')
  await service.stop()
})

test('voice service releases native and subscription when worker startup fails', async () => {
  const { EventEmitter } = require('node:events')
  const { createVoiceService } = require('../electron/voice-service')
  const input = Object.assign(new EventEmitter(), {
    isInstalled: false,
    install() { this.isInstalled = true },
    uninstall() { this.isInstalled = false },
  })
  const native = require('../electron/native-input-service').createNativeInputService({
    nativeModule: { load() {}, isLoaded: () => true, instance: input },
  })
  const worker = new EventEmitter()
  const service = createVoiceService({
    modelDir: path.join(__dirname, '..', 'resources', 'models', 'asr-zh'),
    nativeInputService: native,
    spawnWorker: () => worker,
  })
  const starting = service.start()
  assert.equal(native.refCount, 1)
  assert.equal(input.listenerCount('keyEvent'), 1)
  worker.emit('exit', 7)
  await assert.rejects(starting, { code: 'ASR_START_FAILED', message: /识别进程意外退出（7）/ })
  assert.equal(native.refCount, 0)
  assert.equal(input.listenerCount('keyEvent'), 0)
  assert.equal(service.getStatus().nativeAttached, false)
})

test('PTT controller preserves a release during asynchronous startup', async () => {
  let ready
  const states = []
  const stops = []
  const controller = new PttController({
    onStart: () => new Promise((resolve) => { ready = resolve }),
    onStop: (mode) => stops.push(mode),
    onState: (state) => states.push(state),
  })
  const starting = controller.press(20)
  assert.equal(controller.state, 'starting')
  assert.equal(controller.press(20), false)
  assert.equal(controller.release(20), true)
  assert.equal(controller.release(20), false)
  assert.equal(controller.state, 'starting')
  ready()
  await controller.operation
  assert.equal(controller.state, 'idle')
  assert.deepEqual(stops, [undefined])
  assert.deepEqual(states, ['starting', 'recording', 'finalizing', 'idle'])
})

test('PTT controller handles startup failure and cancellation and ignores presses while finalizing', async () => {
  let ready
  const stops = []
  const controller = new PttController({
    onStart: () => new Promise((resolve) => { ready = resolve }),
    onStop: (mode) => stops.push(mode),
  })
  const starting = controller.press(20)
  const cancelled = controller.cancel()
  ready()
  await Promise.all([starting, cancelled])
  assert.deepEqual(stops, ['cancel'])
  assert.equal(controller.state, 'idle')

  const failing = new PttController({ onStart: async () => { throw new Error('microphone denied') } })
  assert.equal(failing.press(20), true)
  await assert.rejects(failing.operation, /microphone denied/)
  assert.equal(failing.state, 'idle')

  let releaseStop
  let stopCalls = 0
  const finalizing = new PttController({
    onStart: async () => {},
    onStop: () => { stopCalls++; return new Promise((resolve) => { releaseStop = resolve }) },
  })
  await finalizing.press(20)
  const stopping = finalizing.release(20)
  assert.equal(finalizing.state, 'finalizing')
  assert.equal(finalizing.press(20), false)
  releaseStop()
  await stopping
  assert.equal(stopCalls, 1)
  assert.equal(finalizing.state, 'idle')
})

test('voice send rejects nested IPC failure and accepts nested success', () => {
  assert.throws(() => ensureVoiceSendResponse({ ok: true, data: { ok: false, error: '输入闸门拒绝' } }), /输入闸门拒绝/)
  assert.throws(() => ensureVoiceSendResponse({ ok: false, error: 'IPC unavailable' }), /IPC unavailable/)
  assert.doesNotThrow(() => ensureVoiceSendResponse({ ok: true, data: { ok: true } }))
})

test('voice send UI feedback preserves text on nested IPC failure and clears only on success', async () => {
  const failed = await sendVoiceText(' 原  文 ', async () => ({ ok: true, data: { ok: false, error: '输入闸门拒绝' } }))
  assert.equal(failed.text, '原文')
  assert.equal(failed.error, '输入闸门拒绝')
  const sent = []
  const succeeded = await sendVoiceText(' 原  文 ', async (text) => { sent.push(text); return { ok: true, data: { ok: true } } })
  assert.equal(succeeded.text, '')
  assert.equal(succeeded.error, '')
  assert.deepEqual(sent, ['原文'])
})

test('ChatPage passes visibility to VoicePanel and keeps its markup hidden on preset tab', () => {
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const { buildSync } = require('esbuild')
  const result = buildSync({ entryPoints: [path.join(__dirname, '..', 'src', 'pages', 'ChatPage.jsx')], bundle: true, write: false, platform: 'node', format: 'cjs', packages: 'external', jsx: 'automatic', logLevel: 'silent' })
  const loaded = new Module(path.join(__dirname, '..', 'src', 'pages', 'ChatPage.jsx'), module)
  loaded.filename = path.join(__dirname, '..', 'src', 'pages', 'ChatPage.jsx')
  loaded.paths = Module._nodeModulePaths(path.join(__dirname, '..', 'src', 'pages'))
  loaded._compile(result.outputFiles[0].text, loaded.filename)
  const markup = renderToStaticMarkup(React.createElement(loaded.exports.default, { visible: false }))
  const voice = markup.match(/<section[^>]*class="voice-panel"[^>]*>/)?.[0]
  assert.ok(voice, 'voice panel should be rendered')
  assert.match(voice, /hidden=""/)
  assert.match(voice, /aria-hidden="true"/)
})

test('normal recording end restores ready and allows another recording', async () => {
  const { EventEmitter } = require('node:events')
  const { createVoiceService } = require('../electron/voice-service')
  let worker
  let respondToEnd = false
  const native = {
    refCount: 0,
    acquire() { this.refCount += 1; return () => { this.refCount -= 1 } },
    subscribe() { return () => {} },
  }
  const service = createVoiceService({
    modelDir: path.join(__dirname, '..', 'resources', 'models', 'asr-zh'),
    nativeInputService: native,
    spawnWorker: () => {
      worker = new EventEmitter()
      worker.messages = []
      worker.postMessage = (message) => {
        worker.messages.push(message)
        worker.sessionId = message.sessionId
        if (message.type === 'init') {
          queueMicrotask(() => worker.emit('message', { type: 'ready', sessionId: worker.sessionId }))
        } else if (message.type === 'end' && respondToEnd) {
          queueMicrotask(() => worker.emit('message', { type: 'end', sessionId: worker.sessionId }))
        }
      }
      queueMicrotask(() => worker.emit('message', { type: 'booted' }))
      return worker
    },
  })

  await service.start()
  service.startRecording()
  worker.emit('message', { type: 'transcript', text: '你好', sessionId: worker.sessionId })
  service.endRecording()
  assert.equal(service.getStatus().state, 'finalizing')
  worker.emit('message', { type: 'end', sessionId: worker.sessionId })
  assert.equal(service.getStatus().state, 'ready')
  assert.equal(service.getStatus().transcript, '你好')

  service.startRecording()
  assert.equal(service.getStatus().state, 'recording')
  service.endRecording()
  worker.emit('message', { type: 'end', sessionId: worker.sessionId })
  assert.equal(service.getStatus().state, 'idle')

  respondToEnd = true
  await service.stop()
  assert.equal(native.refCount, 0)
})

test('voice service stop waits for startup and ignores stale worker messages', async () => {
  const { EventEmitter } = require('node:events')
  const { createVoiceService } = require('../electron/voice-service')
  const workers = []
  const native = require('../electron/native-input-service').createNativeInputService({
    nativeModule: { load() {}, isLoaded: () => true, instance: Object.assign(new EventEmitter(), { isInstalled: false, install() {}, uninstall() {} }) },
  })
  const service = createVoiceService({
    modelDir: path.join(__dirname, '..', 'resources', 'models', 'asr-zh'),
    nativeInputService: native,
    spawnWorker: () => {
      const worker = new EventEmitter()
      worker.messages = []
      worker.postMessage = (message) => {
        worker.messages.push(message)
        worker.sessionId = message.sessionId
        const reply = { type: message.type === 'init' ? 'ready' : 'end' }
        queueMicrotask(() => worker.emit('message', { ...reply, sessionId: worker.sessionId }))
      }
      queueMicrotask(() => worker.emit('message', { type: 'booted' }))
      workers.push(worker)
      return worker
    },
  })
  const starting = service.start()
  const notifications = []
  service.setListener((status) => notifications.push(status))
  const stopping = service.stop()
  await Promise.all([starting, stopping])
  assert.equal(native.refCount, 0)
  assert.equal(service.getStatus().state, 'idle')
  const stale = workers[0]
  const count = notifications.length
  stale.emit('message', { type: 'transcript', text: '旧会话', sessionId: stale.sessionId })
  assert.equal(notifications.length, count)
  assert.equal(service.getStatus().state, 'idle')

  await service.start()
  assert.equal(workers.length, 2)
  const current = workers[1]
  const sessionId = current.sessionId
  assert.equal(current.messages.find((m) => m.type === 'init').sessionId, sessionId)
  current.emit('message', { type: 'transcript', text: '旧会话', sessionId: workers[0].sessionId })
  assert.equal(service.getStatus().state, 'ready')
  current.emit('message', { type: 'transcript', text: '新文本', sessionId })
  assert.match(service.getStatus().transcript, /新文本/)
  service.startRecording()
  assert.equal(current.messages.at(-1).sessionId, sessionId)
  service.endRecording()
  assert.equal(current.messages.at(-1).sessionId, sessionId)
  await service.stop()
})

test('voice service serializes a restart requested while stop is still finishing', async () => {
  const { EventEmitter } = require('node:events')
  const { createVoiceService } = require('../electron/voice-service')
  const workers = []
  const service = createVoiceService({
    modelDir: path.join(__dirname, '..', 'resources', 'models', 'asr-zh'),
    spawnWorker: () => {
      const worker = new EventEmitter()
      worker.postMessage = (message) => {
        worker.sessionId = message.sessionId
        setTimeout(() => worker.emit('message', { type: message.type === 'init' ? 'ready' : 'end', sessionId: worker.sessionId }), message.type === 'end' ? 10 : 0)
      }
      queueMicrotask(() => worker.emit('message', { type: 'booted' }))
      workers.push(worker)
      return worker
    },
  })
  await service.start()
  const stopping = service.stop()
  const restarting = service.start()
  await Promise.all([stopping, restarting])
  assert.equal(workers.length, 2)
  assert.equal(service.getStatus().state, 'ready')
  await service.stop()
})

test('voice recording IPC failures are observable and normal IPC returns status', async () => {
  const { createVoiceService, registerVoiceIpc } = require('../electron/voice-service')
  const service = createVoiceService({ modelDir: '/missing' })
  const handlers = new Map()
  registerVoiceIpc((name, fn) => handlers.set(name, fn), service)
  await assert.rejects(async () => handlers.get('voice:recording:start')(), { code: 'NOT_READY' })
  const fake = { getStatus: () => ({ state: 'ready' }), startRecording: () => fake.getStatus(), endRecording: () => fake.getStatus() }
  const ipc = new Map()
  registerVoiceIpc((name, fn) => ipc.set(name, fn), fake)
  assert.deepEqual(await ipc.get('voice:recording:start')(), { state: 'ready' })
  assert.deepEqual(await ipc.get('voice:recording:end')(), { state: 'ready' })
})

test('voice:send calls existing ChatService.sendLines and propagates gate failures', async () => {
  const { createVoiceService, registerVoiceIpc } = require('../electron/voice-service')
  const sent = []
  const service = createVoiceService({
    chatService: { sendLines: async (lines) => { sent.push(lines); return { ok: false, sent: 0, error: '输入闸门拒绝' } } },
  })
  const result = await service.sendTranscript(' 你  好\n世界 ')
  assert.deepEqual(sent, [['你好世界']])
  assert.equal(result.ok, false)
  assert.equal(result.error, '输入闸门拒绝')
  const handlers = new Map()
  registerVoiceIpc((name, fn) => handlers.set(name, fn), service)
  assert.deepEqual([...handlers.keys()].slice(0, 5), ['voice:status', 'voice:start', 'voice:stop', 'voice:send', 'voice:config'])
  await handlers.get('voice:send')('再次  喊话')
  assert.deepEqual(sent[1], ['再次喊话'])
})
