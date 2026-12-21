'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { cleanTranscript } = require('../core/chat/voice')
const { modelStatus } = require('./voice-worker')
const { SAMPLE_RATE, FRAME_SAMPLES } = require('./voice-protocol')
const { createOnlineSession, validateOnlineConfig } = require('./voice-online')
const { createVoiceSecrets } = require('./voice-secrets')
const { normalizeVoiceSettings, writeHotwordsFile, loadBlocklist, processTranscript, appendRecord, readRecords, updateLastRecord } = require('../core/chat/voice-settings')

const DEFAULT_CONFIG = Object.freeze({
  silenceMs: 800,
  maxSeconds: 30,
  provider: 'local',
  online: {
    baseUrl: '',
    apiKey: '',
    model: 'whisper-1',
    language: 'zh',
    appId: '',
    accessToken: '',
    apiSecret: '',
  },
  secrets: {},
})
const SECRET_FIELDS = ['apiKey', 'accessToken', 'apiSecret']

function resolveVoiceModelDir({ isPackaged = false, resourcesPath, dirname = __dirname } = {}) {
  return isPackaged
    ? path.join(resourcesPath, 'models', 'asr-zh')
    : path.join(dirname, '..', 'resources', 'models', 'asr-zh')
}

function resolveVoiceWorkerPath({ isPackaged = false, resourcesPath, dirname = __dirname } = {}) {
  return isPackaged
    ? path.join(resourcesPath, 'app.asar.unpacked', 'electron', 'voice-worker.js')
    : path.join(dirname, 'voice-worker.js')
}

function sanitizeConfig(config) {
  const online = { ...(config.online || {}) }
  for (const field of SECRET_FIELDS) online[field] = ''
  return { ...config, online, secrets: {} }
}

function createVoiceService(options = {}) {
  const isPackaged = options.isPackaged ?? require('electron').app?.isPackaged ?? false
  const modelDir = options.modelDir || resolveVoiceModelDir({
    isPackaged,
    resourcesPath: options.resourcesPath ?? process.resourcesPath,
    dirname: options.dirname ?? __dirname,
  })
  const configFile = options.configFile || path.join(options.userDataDir || process.env.APPDATA || require('node:os').tmpdir(), 'LeagueBuddy', 'voice-config.json')
  const workerPath = options.workerPath || resolveVoiceWorkerPath({
    isPackaged,
    resourcesPath: options.resourcesPath ?? process.resourcesPath,
    dirname: options.dirname ?? __dirname,
  })
  const spawnWorker = options.spawnWorker || (() => require('electron').utilityProcess.fork(workerPath, [], { stdio: 'pipe' }))
  const onlineSessionFactory = options.createOnlineSession || createOnlineSession
  const secrets = options.secrets || createVoiceSecrets()
  const chatService = options.chatService || null
  const getSettings = typeof options.getSettings === 'function' ? options.getSettings : () => (options.settings || {})
  const dataDir = options.dataDir || null
  const recordsFile = dataDir ? path.join(dataDir, 'voice-records.jsonl') : null
  const hotwordsOutFile = dataDir ? path.join(dataDir, 'voice-hotwords-active.txt') : null
  const builtinHotwordsFile = options.builtinHotwordsFile || path.join(__dirname, '..', 'data', 'voice-hotwords.txt')
  const blocklistFile = options.blocklistFile || path.join(__dirname, '..', 'data', 'voice-blocklist.csv')
  let hotwordsFile = null
  let sessionRecorded = false
  let config = { ...DEFAULT_CONFIG, online: { ...DEFAULT_CONFIG.online }, secrets: {} }
  let worker = null
  let activeOnline = null
  let readyPromise = null
  let stopping = null
  let startPromise = null
  let stopRequested = false
  let sessionId = 0
  let stopResolve = null
  let stopReject = null
  let state = 'idle'
  let transcript = ''
  let error = ''
  let emit = () => {}

  try {
    if (fs.existsSync(configFile)) {
      const saved = JSON.parse(fs.readFileSync(configFile, 'utf8'))
      config = { ...config, ...saved, online: { ...config.online, ...(saved.online || {}) }, secrets: saved.secrets || {} }
    }
  } catch { /* corrupted config falls back to safe defaults */ }
  delete config.hotkey
  if (!['local', 'openai', 'deepseek', 'volcano', 'iflytek'].includes(config.provider)) config.provider = 'local'

  function voiceSettings() {
    return normalizeVoiceSettings((getSettings() || {}).voiceInput)
  }
  function prepareHotwords() {
    if (!hotwordsOutFile) return null
    const settings = voiceSettings()
    try {
      const result = writeHotwordsFile({
        builtinFile: builtinHotwordsFile,
        customText: settings.hotwords,
        tokensFile: path.join(modelDir, 'tokens.txt'),
        outFile: hotwordsOutFile,
      })
      hotwordsFile = result.file
    } catch {
      hotwordsFile = null
    }
    return hotwordsFile
  }
  function finalizeTranscript(raw) {
    const settings = voiceSettings()
    let blocklist = []
    if (settings.processEnabled && settings.filter) {
      blocklist = loadBlocklist(blocklistFile)
    }
    const result = processTranscript(raw, { settings, blocklist })
    if (recordsFile && !sessionRecorded && settings.processEnabled) {
      sessionRecorded = true
      try {
        appendRecord(recordsFile, {
          raw: String(raw == null ? '' : raw).trim(),
          text: result.text,
          filtered: result.filtered,
          provider: config.provider,
          sent: false,
        }, settings)
      } catch { /* 记录失败不影响识别 */ }
    }
    return result.text
  }
  function notify() {
    emit({ ...getStatus(), transcript, error, config: sanitizeConfig(config) })
  }
  function fail(message, code) {
    state = 'error'
    error = message
    const err = Object.assign(new Error(message), { code })
    notify()
    throw err
  }
  function onlineConfig() {
    const plain = { ...(config.online || {}) }
    const stored = config.secrets?.[config.provider] || {}
    for (const field of SECRET_FIELDS) {
      if (!plain[field] && stored[field]) plain[field] = secrets.decrypt(stored[field])
    }
    return validateOnlineConfig(config.provider, plain).config
  }
  function onWorkerMessage(data, spawned) {
    if (data?.type === 'booted') {
      if (worker === spawned) {
        const prepared = prepareHotwords()
        worker.postMessage({ type: 'init', modelDir, sessionId, hotwordsFile: prepared || undefined })
      }
      return
    }
    if (data?.sessionId !== sessionId) return
    if (data.type === 'ready') readyResolve?.()
    else if (data.type === 'transcript') {
      if (!worker || stopping) return
      transcript = cleanTranscript([transcript, data.text].filter(Boolean).join(' '))
      notify()
    } else if (data.type === 'end') {
      if (stopping) {
        state = transcript ? 'ready' : 'idle'
        stopResolve?.()
        stopping = null
        notify()
      } else if (state === 'finalizing') {
        if (transcript) transcript = finalizeTranscript(transcript)
        state = transcript ? 'ready' : 'idle'
        notify()
      }
    } else if (data.type === 'error') {
      if (!worker && !stopping) return
      error = data.message || '本地识别失败'
      state = 'error'
      notify()
      if (readyPromise) readyReject?.(new Error(error))
      else stopReject?.(new Error(error))
      stopping = null
    }
  }
  async function ensureWorker() {
    if (worker) return worker
    const spawned = spawnWorker()
    worker = spawned
    sessionId += 1
    spawned.on('message', (data) => onWorkerMessage(data, spawned))
    spawned.once?.('exit', (code) => {
      if (worker === spawned) {
        worker = null
        readyPromise = null
        error = `识别进程意外退出（${code}），请重试`
        readyReject?.(new Error(error))
        state = 'error'
        notify()
      }
    })
    readyPromise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('识别器启动超时')), 15000)
      readyResolve = () => { clearTimeout(timer); resolve() }
      readyReject = (error) => { clearTimeout(timer); reject(error) }
    })
    try { await readyPromise } finally { readyResolve = null; readyReject = null }
    return spawned
  }
  let readyResolve
  let readyReject
  readyPromise = null

  function getStatus() {
    return {
      provider: config.provider,
      modelAvailable: modelStatus(modelDir).modelAvailable,
      modelDir,
      microphone: 'idle',
      state,
      transcript,
      error,
      sampleRate: SAMPLE_RATE,
      recording: state === 'recording',
      localOnly: config.provider === 'local',
      online: { ...(config.online || {}) },
    }
  }

  return {
    getStatus,
    setListener(listener) { emit = listener || (() => {}); notify() },
    start() {
      if (startPromise) return startPromise
      if (stopping) return stopping.then(() => this.start())
      if (state === 'ready') return Promise.resolve(getStatus())
      if (config.provider === 'local' && !getStatus().modelAvailable) {
        try { fail('缺少本地中文语音模型，请按 resources/models/asr-zh/MODEL.json 安装', 'MODEL_MISSING') }
        catch (error) { return Promise.reject(error) }
      }
      if (config.provider !== 'local') {
        try { onlineConfig() } catch (error) { return Promise.reject(error) }
      }
      stopRequested = false
      state = 'starting'
      startPromise = (async () => {
        try {
          if (config.provider === 'local') await ensureWorker()
          if (!stopRequested) {
            state = 'ready'
            error = ''
            notify()
          }
          return getStatus()
        } catch (e) {
          const failedWorker = worker
          worker = null
          readyPromise = null
          sessionId += 1
          failedWorker?.kill?.()
          fail(e.message || '语音识别器启动失败', 'ASR_START_FAILED')
        } finally { startPromise = null }
      })()
      return startPromise
    },
    async startRecording() {
      if (state !== 'ready') fail('请先启动语音识别', 'NOT_READY')
      if (config.provider !== 'local') {
        sessionId += 1
        activeOnline = onlineSessionFactory({
          provider: config.provider,
          config: onlineConfig(),
          onPartial: (text) => {
            if (state === 'recording' && text) {
              transcript = cleanTranscript(text)
              notify()
            }
          },
        })
        await activeOnline.start(sessionId)
      }
      state = 'recording'
      transcript = ''
      error = ''
      sessionRecorded = false
      prepareHotwords()
      notify()
      return getStatus()
    },
    acceptAudio(arrayBuffer) {
      if (state !== 'recording') return false
      if (!Buffer.isBuffer(arrayBuffer) || arrayBuffer.byteLength !== FRAME_SAMPLES * 4) fail('音频块必须为 16kHz 单声道 Float32，100ms/块', 'AUDIO_FORMAT')
      const samples = new Float32Array(arrayBuffer.buffer.slice(arrayBuffer.byteOffset, arrayBuffer.byteOffset + arrayBuffer.byteLength))
      if (activeOnline) activeOnline.push(samples)
      else worker.postMessage({ type: 'audio', samples, sessionId })
      return true
    },
    async endRecording() {
      if (state !== 'recording') return getStatus()
      state = 'finalizing'
      if (activeOnline) {
        try {
          const result = await activeOnline.finalize()
          transcript = finalizeTranscript(cleanTranscript(result.text))
          state = transcript ? 'ready' : 'idle'
          error = ''
        } catch (e) {
          state = 'error'
          error = e.message || String(e)
          notify()
          throw e
        } finally {
          activeOnline = null
        }
      } else {
        worker.postMessage({ type: 'end', sessionId })
      }
      notify()
      return getStatus()
    },
    stop() {
      if (stopping) return stopping
      stopRequested = true
      stopping = (async () => {
        if (startPromise) await startPromise.catch(() => {})
        activeOnline?.cancel()
        activeOnline = null
        if (!worker) { state = 'idle'; notify(); return }
        state = 'finalizing'
        const old = worker
        worker = null
        readyPromise = null
        if (old) {
          const completion = new Promise((resolve, reject) => {
            stopResolve = resolve
            stopReject = reject
          })
          try { old.postMessage({ type: 'end', sessionId }) } catch { stopResolve() }
          const timer = setTimeout(() => { stopResolve?.(); old.kill?.() }, 3000)
          try { await completion } catch { /* stop still tears down this worker */ } finally { clearTimeout(timer) }
        }
        sessionId += 1
        state = 'idle'
        error = ''
        notify()
      })()
      stopping = stopping.finally(() => {
        stopping = null
        stopResolve = null
        stopReject = null
      })
      return stopping
    },
    async sendTranscript(text) {
      const cleaned = cleanTranscript(text)
      if (!cleaned) fail('没有可发送的识别文本', 'EMPTY_TRANSCRIPT')
      if (!chatService || typeof chatService.sendLines !== 'function') fail('聊天发送服务不可用', 'CHAT_UNAVAILABLE')
      try {
        const cfg = voiceSettings()
        const channel = cfg.channel === 'team' || cfg.channel === 'all' ? cfg.channel : undefined
        const result = await chatService.sendLines([cleaned], { channel, purpose: 'voice' })
        if (!result?.ok) {
          const message = result?.error || '发送失败，请检查输入闸门与游戏状态'
          if (recordsFile) { try { updateLastRecord(recordsFile, { sent: false, error: message }) } catch { /* ignore */ } }
          state = 'error'; error = message; notify()
          return { ok: false, error: message }
        }
        if (recordsFile) { try { updateLastRecord(recordsFile, { sent: true }) } catch { /* ignore */ } }
        transcript = ''
        state = 'ready'
        error = ''
        notify()
        return result
      } catch (e) {
        state = 'error'; error = e.message || String(e); notify()
        return { ok: false, error }
      }
    },
    getRecords() {
      if (!recordsFile) return []
      return readRecords(recordsFile, voiceSettings())
    },
    refreshHotwords() {
      return prepareHotwords()
    },
    async setConfig(next) {
      const updated = { ...config, ...(next || {}), online: { ...(config.online || {}), ...((next && next.online) || {}) }, secrets: { ...(config.secrets || {}) } }
      delete updated.hotkey
      updated.silenceMs = Math.min(3000, Math.max(400, Number(updated.silenceMs) || 800))
      updated.maxSeconds = Math.min(60, Math.max(5, Number(updated.maxSeconds) || 30))
      if (!['local', 'openai', 'deepseek', 'volcano', 'iflytek'].includes(updated.provider)) throw new Error('不支持的语音 provider')
      if (updated.provider !== config.provider) await this.stop()
      const providerSecrets = { ...(updated.secrets[updated.provider] || {}) }
      for (const field of SECRET_FIELDS) {
        const value = String(updated.online[field] || '')
        if (value) providerSecrets[field] = secrets.encrypt(value)
        updated.online[field] = ''
      }
      updated.secrets[updated.provider] = providerSecrets
      config = updated
      fs.mkdirSync(path.dirname(configFile), { recursive: true })
      const tmp = `${configFile}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(config, null, 2))
      fs.renameSync(tmp, configFile)
      notify()
      return sanitizeConfig(config)
    },
    onTranscript(handler) { options.transcriptHandler?.(handler); return (text) => handler(text) },
    transcriptHandler: options.transcriptHandler,
  }
}

function registerVoiceIpc(handle, service) {
  handle('voice:status', () => service.getStatus())
  handle('voice:start', () => service.start())
  handle('voice:stop', () => service.stop())
  handle('voice:send', (text) => service.sendTranscript(text))
  handle('voice:config', (config) => service.setConfig(config))
  handle('voice:audio', (frame) => service.acceptAudio(Buffer.isBuffer(frame) ? frame : Buffer.from(frame)))
  handle('voice:recording:start', () => service.startRecording())
  handle('voice:recording:end', () => service.endRecording())
  handle('voice:records', () => (typeof service.getRecords === 'function' ? service.getRecords() : []))
}

module.exports = { createVoiceService, registerVoiceIpc, resolveVoiceModelDir, resolveVoiceWorkerPath }
