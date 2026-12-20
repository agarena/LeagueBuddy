'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { SAMPLE_RATE, FRAME_SAMPLES } = require('./voice-protocol')
const REQUIRED = ['encoder.int8.onnx', 'decoder.onnx', 'joiner.int8.onnx', 'tokens.txt']

function modelStatus(modelDir) {
  const missing = REQUIRED.filter((name) => !fs.existsSync(path.join(modelDir, name)))
  return { modelAvailable: missing.length === 0, modelDir, missing, sampleRate: SAMPLE_RATE }
}

class EnergyVad {
  constructor({ threshold = 0.008, trailingSeconds = 0.8 } = {}) {
    this.threshold = threshold
    this.trailingSamples = Math.round(trailingSeconds * SAMPLE_RATE)
    this.voiced = false
    this.trailing = 0
    this.buffer = new Float32Array(0)
  }
  accept(samples) {
    let sum = 0
    for (const sample of samples) sum += sample * sample
    const speech = Math.sqrt(sum / samples.length) >= this.threshold
    if (!this.voiced) {
      if (!speech) {
        const keep = Math.round(0.3 * SAMPLE_RATE)
        this.buffer = this.buffer.length >= keep ? samples.slice() : new Float32Array([...this.buffer, ...samples]).slice(-keep)
        return null
      }
      this.voiced = true
      this.trailing = 0
    }
    const chunk = new Float32Array([...this.buffer, ...samples])
    this.buffer = new Float32Array(0)
    if (speech) {
      this.trailing = 0
      return chunk
    }
    this.trailing += samples.length
    return this.trailing >= this.trailingSamples ? chunk : null
  }
  flush() {
    const chunk = this.buffer
    this.buffer = new Float32Array(0)
    this.voiced = false
    this.trailing = 0
    return chunk.length ? chunk : null
  }
}

function createVoiceEngine(modelDir, sherpa = require('sherpa-onnx-node'), options = {}) {
  const baseConfig = {
    featConfig: { sampleRate: SAMPLE_RATE, featureDim: 80 },
    modelConfig: {
      transducer: {
        encoder: path.join(modelDir, 'encoder.int8.onnx'),
        decoder: path.join(modelDir, 'decoder.onnx'),
        joiner: path.join(modelDir, 'joiner.int8.onnx'),
      },
      tokens: path.join(modelDir, 'tokens.txt'),
      numThreads: 2,
      provider: 'cpu',
      debug: false,
    },
    decodingMethod: 'greedy_search',
    enableEndpoint: true,
    rule1MinTrailingSilence: 0.8,
    rule2MinTrailingSilence: 0.8,
    rule3MinUtteranceLength: 20,
  }
  const hotwordsFile = options && options.hotwordsFile && fs.existsSync(options.hotwordsFile) ? options.hotwordsFile : ''
  let recognizer
  if (hotwordsFile) {
    try {
      recognizer = new sherpa.OnlineRecognizer({ ...baseConfig, hotwordsFile, hotwordsScore: 1.5 })
    } catch {
      recognizer = new sherpa.OnlineRecognizer(baseConfig)
    }
  } else {
    recognizer = new sherpa.OnlineRecognizer(baseConfig)
  }
  const vad = new EnergyVad()
  let stream
  let sessionId = null
  const post = (text) => {
    if (text?.trim()) process.parentPort.postMessage({ type: 'transcript', text: text.trim(), sessionId })
  }
  const recognize = (samples) => {
    if (!stream) stream = recognizer.createStream()
    stream.acceptWaveform({ sampleRate: SAMPLE_RATE, samples })
    while (recognizer.isReady(stream)) recognizer.decode(stream)
    if (recognizer.isEndpoint(stream)) {
      post(recognizer.getResult(stream).text)
      recognizer.reset(stream)
    }
  }
  const consume = (samples) => {
    if (!samples?.length) return
    for (let i = 0; i < samples.length; i += FRAME_SAMPLES) {
      recognize(samples.subarray(i, Math.min(i + FRAME_SAMPLES, samples.length)))
    }
  }
  return {
    setSessionId(value) { sessionId = value },
    accept(frame) { consume(vad.accept(new Float32Array(frame))) },
    finish() {
      consume(vad.flush())
      if (stream) {

        recognize(new Float32Array(Math.round(SAMPLE_RATE * 0.9)))
        post(recognizer.getResult(stream).text)
        recognizer.reset(stream)
      }
      stream = null
      process.parentPort.postMessage({ type: 'end', ok: true, sessionId })
    },
  }
}

module.exports = { modelStatus, createVoiceEngine, EnergyVad, REQUIRED }

if (require.main === module) {
  let engine = null
  let sessionId = null
  process.parentPort.on('message', ({ data }) => {
    try {
      if (data.type !== 'init' && data.sessionId !== sessionId) return
      if (data.type === 'init') {
        sessionId = data.sessionId
        engine = createVoiceEngine(data.modelDir, undefined, { hotwordsFile: data.hotwordsFile })
        engine.setSessionId(sessionId)
        process.parentPort.postMessage({ type: 'ready', sessionId })
      } else if (data.type === 'audio' && engine) {
        engine.accept(data.samples)
      } else if (data.type === 'end' && engine) {
        engine.finish()
      }
    } catch (error) {
      process.parentPort.postMessage({ type: 'error', message: error?.message || String(error), sessionId })
    }
  })
  process.parentPort.postMessage({ type: 'booted' })
}
