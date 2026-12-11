'use strict'

const crypto = require('node:crypto')
const zlib = require('node:zlib')
const axios = require('axios')
const WebSocket = require('ws')

const SAMPLE_RATE = 16000
const IFLYTEK_FRAME_BYTES = 1280
const VOLCANO_SEGMENT_BYTES = 160000

function encodeWavS16LE(pcm) {
  const samples = Float32Array.from(pcm || [])
  const dataLength = samples.length * 2
  const out = Buffer.alloc(44 + dataLength)
  out.write('RIFF', 0)
  out.writeUInt32LE(36 + dataLength, 4)
  out.write('WAVE', 8)
  out.write('fmt ', 12)
  out.writeUInt32LE(16, 16)
  out.writeUInt16LE(1, 20)
  out.writeUInt16LE(1, 22)
  out.writeUInt32LE(SAMPLE_RATE, 24)
  out.writeUInt32LE(SAMPLE_RATE * 2, 28)
  out.writeUInt16LE(2, 32)
  out.writeUInt16LE(16, 34)
  out.write('data', 36)
  out.writeUInt32LE(dataLength, 40)
  for (let i = 0; i < samples.length; i += 1) {
    const value = Math.max(-1, Math.min(1, samples[i]))
    out.writeInt16LE(Math.round(value * 32767), 44 + i * 2)
  }
  return out
}

function validateOnlineConfig(provider, config = {}) {
  const value = { ...config }
  if (provider === 'openai') {
    value.baseUrl = String(value.baseUrl || '').trim().replace(/\/+$/, '')
    value.apiKey = String(value.apiKey || '').trim()
    value.model = String(value.model || 'whisper-1').trim()
    if (!value.baseUrl || !value.apiKey) throw new Error('OpenAI 兼容接口需要 baseUrl 和 apiKey')
  } else if (provider === 'deepseek') {
    value.baseUrl = String(value.baseUrl || 'https://api.deepseek.com').trim().replace(/\/+$/, '')
    value.apiKey = String(value.apiKey || '').trim()
    if (!value.apiKey) throw new Error('DeepSeek 语音识别需要 apiKey')
  } else if (provider === 'volcano') {
    value.appId = String(value.appId || '').trim()
    value.accessToken = String(value.accessToken || '').trim()
    if (!value.appId || !value.accessToken) throw new Error('火山语音识别需要 appId 和 accessToken')
  } else if (provider === 'iflytek') {
    value.appId = String(value.appId || '').trim()
    value.apiKey = String(value.apiKey || '').trim()
    value.apiSecret = String(value.apiSecret || '').trim()
    if (!value.appId || !value.apiKey || !value.apiSecret) throw new Error('讯飞语音识别需要 appId、apiKey 和 apiSecret')
  } else {
    throw new Error(`不支持的在线语音 provider：${provider}`)
  }
  return { provider, config: value }
}

function multipartBody(fields, file) {
  const boundary = `----lolVoice${crypto.randomBytes(12).toString('hex')}`
  const chunks = []
  for (const [name, value] of Object.entries(fields)) {
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`))
  }
  chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="speech.wav"\r\nContent-Type: audio/wav\r\n\r\n`))
  chunks.push(file)
  chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`))
  return { body: Buffer.concat(chunks), contentType: `multipart/form-data; boundary=${boundary}` }
}

async function postWav({ post, url, apiKey, fields, pcm }) {
  const file = encodeWavS16LE(pcm)
  const { body, contentType } = multipartBody(fields, file)
  const response = await post(url, body, {
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': contentType },
    timeout: 45000,
  })
  if (!response || response.status < 200 || response.status >= 300) {
    throw new Error(`语音识别失败（HTTP ${response?.status || 0}）`)
  }
  return String(response.data?.text || '').trim()
}

function deepseekAsrEndpoint(baseUrl) {
  const base = String(baseUrl || 'https://api.deepseek.com').trim().replace(/\/+$/, '')
  const origin = base.replace(/\/v1$/i, '')
  return `${origin}/v1/tools/asr`
}

function gzip(value) {
  return zlib.gzipSync(value)
}

function gunzip(value) {
  return zlib.gunzipSync(value)
}

function buildVolcanoFrame(header, payload) {
  const head = Buffer.from(header)
  const out = Buffer.alloc(8 + payload.length)
  head.copy(out, 0)
  out.writeUInt32BE(payload.length, 4)
  payload.copy(out, 8)
  return out
}

function parseVolcanoFrame(data) {
  if (!Buffer.isBuffer(data) || data.length < 8) throw new Error('火山响应帧过短')
  const headerSize = (data[0] & 0x0f) * 4
  const type = data[1] >> 4
  const compression = data[2] & 0x0f
  const body = data.subarray(headerSize)
  if (body.length < 4) throw new Error('火山响应帧缺少长度')
  const size = body.readUInt32BE(0)
  let payload = body.subarray(4, 4 + size)
  if (compression === 1) payload = gunzip(payload)
  return { type, payload }
}

function volcanoText(payload) {
  const json = JSON.parse(payload.toString('utf8'))
  if (Array.isArray(json.result)) return json.result.map((item) => item.text || '').join('').trim()
  return String(json.result?.text || json.text || '').trim()
}

function openWebSocket(WebSocketImpl, url, options = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocketImpl(url, options)
    const timer = setTimeout(() => {
      ws.terminate?.()
      reject(new Error('语音 WebSocket 连接超时'))
    }, 10000)
    ws.once('open', () => { clearTimeout(timer); resolve(ws) })
    ws.once('error', (error) => { clearTimeout(timer); reject(error) })
  })
}

function nextMessage(ws, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error('语音识别响应超时'))
    }, timeoutMs)
    const onMessage = (data) => { cleanup(); resolve(data) }
    const onClose = () => { cleanup(); reject(new Error('语音连接已关闭')) }
    const onError = (error) => { cleanup(); reject(error) }
    const cleanup = () => {
      clearTimeout(timer)
      ws.off?.('message', onMessage)
      ws.off?.('close', onClose)
      ws.off?.('error', onError)
    }
    ws.on?.('message', onMessage)
    ws.once?.('close', onClose)
    ws.once?.('error', onError)
  })
}

async function transcribeVolcano(config, pcm, WebSocketImpl) {
  const ws = await openWebSocket(WebSocketImpl, 'wss://openspeech.bytedance.com/api/v2/asr', {
    headers: { Authorization: `Bearer;${config.accessToken}` },
  })
  try {
    const handshake = {
      app: { appid: config.appId, cluster: 'volcengine_input_common', token: config.accessToken },
      user: { uid: config.appId },
      request: { reqid: `lol-${Date.now()}`, nbest: 1, workflow: 'audio_in,resample,partition,vad,fe,decode', result_type: 'full', sequence: 1 },
      audio: { format: 'raw', codec: 'raw' },
    }
    ws.send(buildVolcanoFrame(Buffer.from([0x11, 0x10, 0x11, 0x00]), gzip(Buffer.from(JSON.stringify(handshake)))))
    const ack = parseVolcanoFrame(await nextMessage(ws))
    if (ack.type === 15) throw new Error(`火山语音识别握手失败：${ack.payload.toString('utf8')}`)
    let text = ack.type === 9 ? volcanoText(ack.payload) : ''
    const pcm16 = encodeWavS16LE(pcm).subarray(44)
    let offset = 0
    while (offset < pcm16.length) {
      const remaining = pcm16.length - offset
      const last = remaining <= VOLCANO_SEGMENT_BYTES
      const take = Math.min(remaining, VOLCANO_SEGMENT_BYTES)
      const header = last ? [0x11, 0x22, 0x11, 0x00] : [0x11, 0x20, 0x11, 0x00]
      ws.send(buildVolcanoFrame(Buffer.from(header), gzip(pcm16.subarray(offset, offset + take))))
      offset += take
      const response = parseVolcanoFrame(await nextMessage(ws))
      if (response.type === 15) throw new Error(`火山语音识别失败：${response.payload.toString('utf8')}`)
      if (response.type === 9) text = volcanoText(response.payload)
    }
    return text
  } finally {
    ws.close?.()
  }
}

function rfc1123(date) {
  return date.toUTCString()
}

function iflytekAuthUrl(config) {
  const date = rfc1123(new Date())
  const host = 'iat-api.xfyun.cn'
  const path = '/v2/iat'
  const signatureOrigin = `host: ${host}\ndate: ${date}\nGET ${path} HTTP/1.1`
  const signature = crypto.createHmac('sha256', config.apiSecret).update(signatureOrigin).digest('base64')
  const authorization = Buffer.from(`api_key="${config.apiKey}", algorithm="hmac-sha256", headers="host date request-line", signature="${signature}"`).toString('base64')
  return `wss://${host}${path}?authorization=${encodeURIComponent(authorization)}&date=${encodeURIComponent(date)}&host=${host}`
}

function buildIflytekAudioFrame(appId, status, audio) {
  const frame = {
    data: { status, format: 'audio/L16;rate=16000', encoding: 'raw', audio: Buffer.from(audio).toString('base64') },
  }
  if (status === 0) {
    frame.common = { app_id: appId }
    frame.business = { language: 'zh_cn', domain: 'iat', accent: 'mandarin', eos: 10000, dwa: 'wpgs' }
  }
  return frame
}

function iflytekText(json) {
  const words = json?.data?.result?.ws || []
  return words.flatMap((item) => (item.cw || []).map((word) => word.w || '')).join('').trim()
}

function createOnlineSession({ provider, config, post = axios.post, WebSocketImpl = WebSocket, onPartial = () => {}, onFinal = () => {} } = {}) {
  const normalized = validateOnlineConfig(provider, config)
  const cfg = normalized.config
  const chunks = []
  let cancelled = false
  let sessionId = null
  let ws = null
  let iflytekBuffer = Buffer.alloc(0)
  let iflytekSentFirst = false
  let iflytekTextValue = ''
  let iflytekDone = false

  const sendIflytek = (status, audio) => {
    if (!ws || ws.readyState !== 1) return
    ws.send(JSON.stringify(buildIflytekAudioFrame(cfg.appId, status, audio)))
  }

  const startIflytek = async () => {
    ws = await openWebSocket(WebSocketImpl, iflytekAuthUrl(cfg))
    ws.on('message', (raw) => {
      try {
        const json = JSON.parse(raw.toString())
        if (json.code !== 0) return
        const text = iflytekText(json)
        if (text) {
          iflytekTextValue = text
          onPartial(text, sessionId)
        }
        if (json?.data?.status === 2) iflytekDone = true
      } catch { /* ignore malformed provider messages */ }
    })
  }

  return {
    start(id) {
      sessionId = id
      if (provider === 'iflytek') return startIflytek()
      return Promise.resolve()
    },
    push(samples) {
      if (cancelled || !samples?.length) return
      const copy = Float32Array.from(samples)
      if (provider === 'iflytek') {
        iflytekBuffer = Buffer.concat([iflytekBuffer, encodeWavS16LE(copy).subarray(44)])
        while (iflytekBuffer.length >= IFLYTEK_FRAME_BYTES) {
          const frame = iflytekBuffer.subarray(0, IFLYTEK_FRAME_BYTES)
          iflytekBuffer = iflytekBuffer.subarray(IFLYTEK_FRAME_BYTES)
          sendIflytek(iflytekSentFirst ? 1 : 0, frame)
          iflytekSentFirst = true
        }
      } else {
        chunks.push(copy)
      }
    },
    async finalize() {
      if (cancelled) return { text: '', sessionId }
      if (provider === 'iflytek') {
        if (!ws) throw new Error('讯飞语音连接未建立')
        if (iflytekBuffer.length) {
          sendIflytek(iflytekSentFirst ? 1 : 0, iflytekBuffer)
          iflytekBuffer = Buffer.alloc(0)
          iflytekSentFirst = true
        }
        sendIflytek(2, Buffer.alloc(0))
        const deadline = Date.now() + 10000
        while (Date.now() < deadline) {
          if (iflytekDone) break
          await new Promise((resolve) => setTimeout(resolve, 100))
        }
        const text = iflytekTextValue
        ws.close?.()
        onFinal(text, sessionId)
        return { text, sessionId }
      }
      const pcm = chunks.length ? Float32Array.from(chunks.flatMap((chunk) => Array.from(chunk))) : new Float32Array(0)
      let text = ''
      if (provider === 'openai') {
        text = await postWav({ post, url: `${cfg.baseUrl}/audio/transcriptions`, apiKey: cfg.apiKey, fields: { model: cfg.model, ...(cfg.language && cfg.language !== 'auto' ? { language: cfg.language } : {}) }, pcm })
      } else if (provider === 'deepseek') {
        text = await postWav({ post, url: deepseekAsrEndpoint(cfg.baseUrl), apiKey: cfg.apiKey, fields: {}, pcm })
      } else if (provider === 'volcano') {
        text = await transcribeVolcano(cfg, pcm, WebSocketImpl)
      }
      onFinal(text, sessionId)
      return { text, sessionId }
    },
    cancel() {
      cancelled = true
      chunks.length = 0
      iflytekBuffer = Buffer.alloc(0)
      ws?.close?.()
      ws = null
    },
  }
}

module.exports = {
  encodeWavS16LE,
  validateOnlineConfig,
  createOnlineSession,
  buildVolcanoFrame,
  parseVolcanoFrame,
  buildIflytekAudioFrame,
  deepseekAsrEndpoint,
}
