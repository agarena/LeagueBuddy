'use strict'
const SAMPLE_RATE = 16000
const FRAME_SAMPLES = 1600

function pcmFrameBytes() {
  return FRAME_SAMPLES * 4
}
const TOTAL_SAMPLES = FRAME_SAMPLES

function decodeAudioFrame(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.byteLength % 4 !== 0) {
    throw new TypeError('AUDIO_FORMAT')
  }
  const copy = new Uint8Array(buffer.byteLength)
  copy.set(buffer)
  return new Float32Array(copy.buffer)
}

module.exports = { SAMPLE_RATE, FRAME_SAMPLES, TOTAL_SAMPLES, pcmFrameBytes, decodeAudioFrame }
