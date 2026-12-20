import { useCallback, useEffect, useRef, useState } from 'react'
import { VoiceCapture, microphoneErrorMessage } from '../audio/voice-capture.js'
import { PttController, cleanTranscript, sendVoiceText } from '../lib/voice.js'

export default function VoicePanel({ visible, hidden = false, voiceMode = 'hold' }) {
  const [status, setStatus] = useState(null)
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [mic, setMic] = useState('idle')
  const [provider, setProvider] = useState('local')
  const [online, setOnline] = useState({ baseUrl: '', apiKey: '', model: 'whisper-1', language: 'zh', appId: '', accessToken: '', apiSecret: '' })
  const captureRef = useRef(null)
  const controllerRef = useRef(null)
  const modeRef = useRef(voiceMode)
  const [records, setRecords] = useState([])

  useEffect(() => { modeRef.current = voiceMode }, [voiceMode])

  const refreshRecords = useCallback(async () => {
    try {
      const response = await window.lol.voiceRecords?.()
      if (response?.ok && Array.isArray(response.data)) setRecords(response.data)
    } catch { /* 记录读取失败不影响语音 */ }
  }, [])

  const refresh = useCallback(async () => {
    const response = await window.lol.voiceStatus()
    if (!response?.ok) throw new Error(response?.error || '语音状态读取失败')
    const next = response.data
    setStatus(next)
    setProvider(next.provider || 'local')
    setOnline((current) => ({ ...current, ...(next.online || {}) }))
    setText((current) => current || next.transcript || '')
  }, [])

  useEffect(() => {
    if (!visible) return

    refresh()
      .then(() => window.lol.voiceStart())
      .then(() => refreshRecords())
      .catch((e) => setError(e.message))
  }, [visible, refresh, refreshRecords])

  const begin = useCallback(async () => {
    setBusy(true)
    setError('')
    try {
      const started = await window.lol.voiceStart()
      if (!started?.ok || started?.data?.ok === false) throw new Error(started?.error || started?.data?.error || '语音识别器启动失败')
      if (!captureRef.current) {
        captureRef.current = new VoiceCapture({
          mediaDevices: navigator.mediaDevices,
          AudioContextClass: window.AudioContext,
          workletUrl: new URL('../audio/pcm-worklet.js', import.meta.url),
          onFrame: (frame) => {
            window.lol.voiceAudio(frame)?.catch?.((e) => setError(e.message))
          },
        })
      }
      await captureRef.current.start()
      const recording = await window.lol.voiceStartRecording()
      if (!recording?.ok || recording?.data?.ok === false) throw new Error(recording?.error || recording?.data?.error || '录音启动失败')
    } catch (e) {
      await captureRef.current?.close().catch(() => {})
      captureRef.current = null
      setError(microphoneErrorMessage(e))
      throw e
    } finally { setBusy(false) }
  }, [])

  const finish = useCallback(async (cancelled = false) => {
    setBusy(true)
    try {
      const ending = await window.lol.voiceEndRecording()
      if (!ending?.ok || ending?.data?.ok === false) throw new Error(ending?.error || ending?.data?.error || '录音结束失败')
      await captureRef.current?.stop()
      if (!cancelled) await refresh()
      refreshRecords()
    } finally {
      await captureRef.current?.close().catch(() => {})
      captureRef.current = null
      setBusy(false)
    }
  }, [refresh, refreshRecords])

  useEffect(() => {
    const controller = new PttController({
      onStart: begin,
      onStop: finish,
      onState: setMic,
    })
    controllerRef.current = controller
    return () => { controller.cancel().catch((e) => setError(e.message)); controllerRef.current = null }
  }, [begin, finish])

  useEffect(() => {
    const offPtt = window.lol.onVoicePtt?.((payload) => {
      if (!visible || !payload) return
      const controller = controllerRef.current
      if (!controller) return
      const mode = modeRef.current || 'hold'
      const fail = (e) => setError(e?.message || String(e))
      if (payload.action === 'down') {
        if (mode !== 'hold' && controller.state !== 'idle') {
          controller.release(controller.vkCode)?.catch?.(fail)
        } else if (controller.press(controller.vkCode)) {
          controller.operation?.catch?.(fail)
        }
      } else if (payload.action === 'up' && mode === 'hold') {
        controller.release(controller.vkCode)?.catch?.(fail)
      }
    })
    return () => { offPtt?.() }
  }, [visible])

  useEffect(() => {
    const offStatus = window.lol.onVoiceStatus?.((next) => {
      setStatus(next)
      setText((current) => current || next.transcript || '')
      if (next.error) setError(next.error)
    })
    return () => { offStatus?.() }
  }, [])

  useEffect(() => {
    if (!visible) controllerRef.current?.cancel().catch((e) => setError(e.message))
  }, [visible])

  useEffect(() => () => {
    controllerRef.current?.cancel().catch(() => {})
    captureRef.current?.close().catch(() => {})
    window.lol.voiceStop()?.catch?.(() => {})
  }, [])

  async function saveProvider() {
    setError('')
    try {
      const response = await window.lol.voiceConfig({ provider, online })
      if (!response?.ok) throw new Error(response?.error || '语音配置保存失败')
      setProvider(response.data.provider)
      setOnline((current) => ({ ...current, ...(response.data.online || {}) }))
      setStatus((current) => current ? { ...current, provider: response.data.provider, online: response.data.online, localOnly: response.data.provider === 'local' } : current)
    } catch (e) { setError(e.message) }
  }

  async function send() {
    const cleaned = cleanTranscript(text)
    setText(cleaned)
    if (!cleaned) { setError('没有可发送的识别文本'); return }
    setBusy(true); setError('')
    try {
      const result = await sendVoiceText(cleaned, (line) => window.lol.voiceSend(line))
      setText(result.text)
      setError(result.error)
    } finally { setBusy(false); await refresh().catch(() => {}); refreshRecords() }
  }

  function pressPtt() {
    const controller = controllerRef.current
    if (controller?.press(controller.vkCode)) controller.operation.catch((e) => setError(e.message))
  }

  return (
    <section className="voice-panel" role="tabpanel" aria-label="语音喊话" hidden={hidden} aria-hidden={hidden}>
      <div className="card voice-status-card">
        <h3>本地语音识别</h3>
        <div className="voice-status-grid">
          <span>模型</span><b className={provider === 'local' ? (status?.modelAvailable ? 'ok-text' : 'error-text') : 'ok-text'}>{provider === 'local' ? (status?.modelAvailable ? '已安装（X-ASR 中文流式）' : '缺失，请安装本地模型') : '在线语音识别'}</b>
          <span>麦克风</span><b>{mic === 'recording' ? '录音中' : mic === 'finalizing' ? '结束中' : mic === 'starting' ? '启动中' : '未录音'}</b>
          <span>处理位置</span><b>{provider === 'local' ? '本机 CPU，不上传录音或文本' : '在线服务，会发送本次录音'}</b>
        </div>
        <label className="chat-field">
          <span>识别方式</span>
          <select value={provider} disabled={mic === 'recording'} onChange={(event) => setProvider(event.target.value)}>
            <option value="local">本地 X-ASR 模型</option>
            <option value="openai">OpenAI 兼容接口</option>
            <option value="deepseek">DeepSeek 语音识别</option>
            <option value="volcano">火山引擎语音识别</option>
            <option value="iflytek">科大讯飞语音听写</option>
          </select>
        </label>
        {provider === 'openai' ? (
          <div className="voice-online-fields">
            <label className="chat-field"><span>接口地址</span><input value={online.baseUrl} disabled={mic === 'recording'} onChange={(event) => setOnline({ ...online, baseUrl: event.target.value })} placeholder="https://example.com/v1" /></label>
            <label className="chat-field"><span>API Key</span><input type="password" value={online.apiKey} disabled={mic === 'recording'} onChange={(event) => setOnline({ ...online, apiKey: event.target.value })} /></label>
            <label className="chat-field"><span>模型</span><input value={online.model} disabled={mic === 'recording'} onChange={(event) => setOnline({ ...online, model: event.target.value })} /></label>
            <label className="chat-field"><span>语言</span><input value={online.language} disabled={mic === 'recording'} onChange={(event) => setOnline({ ...online, language: event.target.value })} /></label>
          </div>
        ) : null}
        {provider === 'deepseek' ? (
          <div className="voice-online-fields">
            <label className="chat-field"><span>接口地址</span><input value={online.baseUrl} disabled={mic === 'recording'} onChange={(event) => setOnline({ ...online, baseUrl: event.target.value })} placeholder="https://api.deepseek.com" /></label>
            <label className="chat-field"><span>API Key</span><input type="password" value={online.apiKey} disabled={mic === 'recording'} onChange={(event) => setOnline({ ...online, apiKey: event.target.value })} /></label>
          </div>
        ) : null}
        {provider === 'volcano' ? (
          <div className="voice-online-fields">
            <label className="chat-field"><span>App ID</span><input value={online.appId} disabled={mic === 'recording'} onChange={(event) => setOnline({ ...online, appId: event.target.value })} /></label>
            <label className="chat-field"><span>Access Token</span><input type="password" value={online.accessToken} disabled={mic === 'recording'} onChange={(event) => setOnline({ ...online, accessToken: event.target.value })} /></label>
          </div>
        ) : null}
        {provider === 'iflytek' ? (
          <div className="voice-online-fields">
            <label className="chat-field"><span>App ID</span><input value={online.appId} disabled={mic === 'recording'} onChange={(event) => setOnline({ ...online, appId: event.target.value })} /></label>
            <label className="chat-field"><span>API Key</span><input type="password" value={online.apiKey} disabled={mic === 'recording'} onChange={(event) => setOnline({ ...online, apiKey: event.target.value })} /></label>
            <label className="chat-field"><span>API Secret</span><input type="password" value={online.apiSecret} disabled={mic === 'recording'} onChange={(event) => setOnline({ ...online, apiSecret: event.target.value })} /></label>
          </div>
        ) : null}
        {provider !== 'local' ? <button className="btn" disabled={mic === 'recording'} onClick={saveProvider}>保存在线配置</button> : null}
        {provider !== 'local' ? <p className="chat-hint">在线识别会把本次录音发送到所选服务；失败不会自动切回本地。API Key 使用系统加密保存。</p> : null}
        <p className="chat-hint">识别引擎启动后会启用全局说话热键（在「对局 → 语音输入」设置，默认 CapsLock），游戏内也能按住说话；也可以按住下方按钮（或聚焦后按空格 / 回车）。发送走游戏内发送时序与挡键保护。</p>
      </div>
      <div className="card voice-record-card">
        <button
          className={'btn primary voice-ptt' + (mic === 'recording' ? ' recording' : '')}
          disabled={!status?.modelAvailable || mic === 'finalizing' || (busy && mic === 'idle')}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            pressPtt()
          }}
          onPointerUp={() => controllerRef.current?.release(controllerRef.current.vkCode)?.catch?.((e) => setError(e.message))}
          onPointerCancel={() => controllerRef.current?.cancel().catch((e) => setError(e.message))}
          onKeyDown={(e) => { if ((e.code === 'Space' || e.code === 'Enter') && !e.repeat) { e.preventDefault(); pressPtt() } }}
          onKeyUp={(e) => { if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); controllerRef.current?.release(controllerRef.current.vkCode)?.catch?.((e) => setError(e.message)) } }}
        >{mic === 'recording' ? '正在录音，松开结束' : '按住说话'}</button>
        <label className="chat-field">
          <span>识别文本（可编辑）</span>
          <textarea rows={5} value={text} disabled={busy} onChange={(e) => setText(e.target.value)} placeholder="按住上方按钮说话" />
        </label>
        <div className="chat-actions">
          <button className="btn primary" disabled={busy || mic === 'recording' || !cleanTranscript(text)} onClick={send}>发送</button>
          <button className="btn" disabled={busy} onClick={() => { controllerRef.current?.cancel().catch((e) => setError(e.message)); setText(''); setError('') }}>取消</button>
          <button className="btn" disabled={busy || !status?.modelAvailable} onClick={() => { setError(''); pressPtt(); controllerRef.current?.release(controllerRef.current.vkCode)?.catch?.((e) => setError(e.message)) }}>重试识别</button>
        </div>
        {error ? <div className="chat-banner error" role="alert">{error}</div> : null}
        {text ? <p className="chat-hint">失败时保留原文，不会改为云端识别；识别记录按上方「识别记录」设置保存在本机。</p> : null}
        {records.length ? (
          <div className="voice-records">
            <b>最近识别记录</b>
            <ul>
              {records.slice(-6).reverse().map((row, idx) => (
                <li key={(row.ts || 0) + '-' + idx}>
                  <time>{new Date(row.ts || 0).toLocaleTimeString('zh-CN', { hour12: false })}</time>
                  <span>{row.text || row.raw || '（空）'}</span>
                  <em className={row.sent ? 'is-sent' : ''}>{row.sent ? '已发送' : (row.error ? '发送失败' : '未发送')}</em>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </section>
  )
}
