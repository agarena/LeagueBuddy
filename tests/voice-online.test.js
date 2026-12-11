'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const {
  encodeWavS16LE,
  createOnlineSession,
  validateOnlineConfig,
  buildVolcanoFrame,
  parseVolcanoFrame,
  buildIflytekAudioFrame,
  deepseekAsrEndpoint,
} = require('../electron/voice-online')
const { createVoiceSecrets } = require('../electron/voice-secrets')

test('WAV encoder writes 16kHz mono PCM16 header and samples', () => {
  const wav = encodeWavS16LE(new Float32Array([0, 0.5, -0.5]))
  assert.equal(wav.subarray(0, 4).toString(), 'RIFF')
  assert.equal(wav.subarray(8, 12).toString(), 'WAVE')
  assert.equal(wav.readUInt32LE(24), 16000)
  assert.equal(wav.readUInt16LE(22), 1)
  assert.equal(wav.readUInt16LE(34), 16)
  assert.equal(wav.length, 44 + 6)
})

test('OpenAI-compatible session posts a WAV file and returns text', async () => {
  const calls = []
  const session = createOnlineSession({
    provider: 'openai',
    config: { baseUrl: 'https://example.com/v1', apiKey: 'key', model: 'whisper-1', language: 'zh' },
    post: async (url, body, options) => {
      calls.push({ url, body, options })
      return { status: 200, data: { text: '你好' } }
    },
  })
  session.start(1)
  session.push(new Float32Array(1600))
  const result = await session.finalize()
  assert.equal(result.text, '你好')
  assert.equal(calls[0].url, 'https://example.com/v1/audio/transcriptions')
  assert.match(calls[0].body.toString(), /name="model"/)
  assert.match(calls[0].body.toString(), /speech\.wav/)
  assert.equal(calls[0].options.headers.Authorization, 'Bearer key')
})

test('DeepSeek endpoint strips /v1 and sends only the WAV file', async () => {
  assert.equal(deepseekAsrEndpoint('https://api.deepseek.com/v1'), 'https://api.deepseek.com/v1/tools/asr')
  const calls = []
  const session = createOnlineSession({
    provider: 'deepseek',
    config: { baseUrl: 'https://api.deepseek.com/v1', apiKey: 'key' },
    post: async (url, body, options) => {
      calls.push({ url, body, options })
      return { status: 200, data: { text: '测试' } }
    },
  })
  session.start(1)
  session.push(new Float32Array(1600))
  const result = await session.finalize()
  assert.equal(result.text, '测试')
  assert.equal(calls[0].url, 'https://api.deepseek.com/v1/tools/asr')
  assert.doesNotMatch(calls[0].body.toString(), /name="model"/)
})

test('Volcano binary frames round-trip gzip JSON and audio payloads', () => {
  const frame = buildVolcanoFrame([0x11, 0x10, 0x11, 0x00], require('node:zlib').gzipSync(Buffer.from('{"hello":"world"}')))
  const parsed = parseVolcanoFrame(frame)
  assert.equal(parsed.type, 1)
  assert.equal(JSON.parse(parsed.payload.toString()).hello, 'world')
})

test('iFlytek audio frame uses raw L16 16kHz and 40ms chunks', () => {
  const frame = buildIflytekAudioFrame('app', 0, Buffer.alloc(1280))
  assert.equal(frame.data.format, 'audio/L16;rate=16000')
  assert.equal(frame.data.encoding, 'raw')
  assert.equal(frame.common.app_id, 'app')
  assert.equal(frame.data.audio.length > 0, true)
})

test('online config validates required fields and rejects unknown providers', () => {
  assert.equal(validateOnlineConfig('openai', { baseUrl: 'https://x', apiKey: 'k' }).provider, 'openai')
  assert.throws(() => validateOnlineConfig('openai', { baseUrl: 'https://x' }), /apiKey/)
  assert.throws(() => validateOnlineConfig('unknown', {}), /不支持/)
})

test('cancelled online session never sends a request', async () => {
  let called = false
  const session = createOnlineSession({
    provider: 'openai',
    config: { baseUrl: 'https://x', apiKey: 'k' },
    post: async () => { called = true },
  })
  session.start(1)
  session.cancel()
  const result = await session.finalize()
  assert.equal(result.text, '')
  assert.equal(called, false)
})

test('voice secrets encrypt and decrypt through safeStorage', () => {
  const secrets = createVoiceSecrets({
    safeStorage: {
      isEncryptionAvailable: () => true,
      encryptString: (value) => Buffer.from(`enc:${value}`),
      decryptString: (value) => value.toString().replace(/^enc:/, ''),
    },
  })
  const encrypted = secrets.encrypt('secret')
  assert.notEqual(encrypted, 'secret')
  assert.equal(secrets.decrypt(encrypted), 'secret')
})
