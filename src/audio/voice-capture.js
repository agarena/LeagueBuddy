
export class VoiceCapture {
  constructor({ mediaDevices, AudioContextClass, workletUrl, onFrame }) {
    this.mediaDevices = mediaDevices
    this.AudioContextClass = AudioContextClass
    this.workletUrl = workletUrl
    this.onFrame = onFrame
    this.state = 'idle'
    this.stream = null
    this.context = null
  }

  async start() {
    if (this.state === 'recording') return
    try {
      if (!this.stream) {
        this.stream = await this.mediaDevices.getUserMedia({
          audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          video: false,
        })
        this.context = new this.AudioContextClass({ sampleRate: 16000, latencyHint: 'interactive' })
        await this.context.audioWorklet.addModule(this.workletUrl)
        this.node = new AudioWorkletNode(this.context, 'pcm-frame-processor', { channelCount: 1, channelCountMode: 'explicit' })
        this.node.port.onmessage = ({ data }) => this.onFrame(data)
        this.source = this.context.createMediaStreamSource(this.stream)
        this.source.connect(this.node)

        this.node.connect(this.context.destination)
      }
      await this.context.resume()
      this.node.port.postMessage('start')
      this.state = 'recording'
    } catch (error) {
      await this.close()
      this.state = 'error'
      throw error
    }
  }

  async stop() {
    this.state = 'stopping'
    try { this.node?.port.postMessage('stop') } finally { await this.close() }
    this.state = 'idle'
  }

  async close() {
    try { this.source?.disconnect() } catch { /* already disconnected */ }
    try { this.node?.disconnect() } catch { /* already disconnected */ }
    try { this.node?.port.close() } catch { /* already closed */ }
    try { await this.context?.close() } catch { /* already closed */ }
    for (const track of this.stream?.getTracks() || []) track.stop()
    this.stream = null
    this.context = null
    this.node = null
    this.source = null
  }
}

export function microphoneErrorMessage(error) {
  if (error?.name === 'NotAllowedError') return '麦克风权限被拒绝，请在 Windows 设置中允许此应用使用麦克风'
  if (error?.name === 'NotFoundError') return '未找到麦克风'
  return error?.message || '麦克风启动失败'
}
