const FRAME_SAMPLES = 1600

class PcmFrameProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.buffer = new Float32Array(FRAME_SAMPLES)
    this.offset = 0
    this.recording = false
    this.port.onmessage = ({ data }) => {
      if (data === 'start') {
        this.offset = 0
        this.recording = true
      } else if (data === 'stop') {
        this.recording = false
      }
    }
  }

  process(inputs) {
    const channel = inputs[0]?.[0]
    if (!this.recording || !channel) return true
    for (let i = 0; i < channel.length; i += 1) {
      this.buffer[this.offset++] = channel[i]
      if (this.offset === FRAME_SAMPLES) {
        const frame = this.buffer.slice().buffer
        this.port.postMessage(frame, [frame])
        this.offset = 0
      }
    }
    return true
  }
}

registerProcessor('pcm-frame-processor', PcmFrameProcessor)
