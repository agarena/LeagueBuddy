// 紧急录制（渲染端）：收到主进程的 clip:record:start 后用桌面采集 + MediaRecorder
// 录一段游戏画面（video/webm），收到 clip:record:stop 或主进程计时结束后收尾并回传主进程保存。

function pickMimeType() {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return ''
  const candidates = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
  return candidates.find((item) => MediaRecorder.isTypeSupported(item)) || ''
}

export function setupClipRecorder(api) {
  if (!api || typeof api.onClipRecordStart !== 'function') return () => {}
  let stream = null
  let recorder = null
  let chunks = []
  let active = null
  let pendingStop = false

  const cleanupStream = () => {
    if (stream) {
      try { stream.getTracks().forEach((track) => track.stop()) } catch { /* ignore */ }
    }
    stream = null
  }

  const reportFailed = (error, reason) => {
    const message = (error && error.message) || String(error || '录制失败')
    active = null
    if (typeof api.clipFailed === 'function') {
      try { Promise.resolve(api.clipFailed({ error: message, reason: reason || '' })).catch(() => {}) } catch { /* ignore */ }
    }
  }

  const stop = () => {
    if (recorder && recorder.state !== 'inactive') {
      try { recorder.stop() } catch { /* ignore */ }
    } else if (active && !recorder) {
      pendingStop = true
    }
  }

  const start = async (payload) => {
    if (recorder || active) return
    active = payload || {}
    pendingStop = false
    const reason = active.reason || ''
    try {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function' || typeof MediaRecorder === 'undefined') {
        throw new Error('当前环境不支持屏幕录制')
      }
      stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30 } }, audio: false })
      const mime = pickMimeType()
      recorder = mime
        ? new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4000000 })
        : new MediaRecorder(stream)
      chunks = []
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size) chunks.push(event.data)
      }
      recorder.onstop = async () => {
        const meta = active || {}
        const blob = new Blob(chunks, { type: 'video/webm' })
        chunks = []
        recorder = null
        cleanupStream()
        if (!blob.size) {
          reportFailed(new Error('录制内容为空'), meta.reason)
          return
        }
        try {
          const buffer = await blob.arrayBuffer()
          if (typeof api.clipSave === 'function') {
            await api.clipSave({ buffer: new Uint8Array(buffer), reason: meta.reason, at: meta.at, gameTime: meta.gameTime })
          }
        } catch (error) {
          reportFailed(error, meta.reason)
          return
        }
        active = null
      }
      recorder.start(1000)
      if (pendingStop) {
        pendingStop = false
        stop()
      }
    } catch (error) {
      recorder = null
      chunks = []
      cleanupStream()
      reportFailed(error, reason)
    }
  }

  const offStart = api.onClipRecordStart((payload) => { start(payload) })
  const offStop = typeof api.onClipRecordStop === 'function' ? api.onClipRecordStop(() => stop()) : null
  return () => {
    if (typeof offStart === 'function') offStart()
    if (typeof offStop === 'function') offStop()
    if (recorder && recorder.state !== 'inactive') {
      try { recorder.stop() } catch { /* ignore */ }
    }
    cleanupStream()
    recorder = null
    chunks = []
    active = null
    pendingStop = false
  }
}
