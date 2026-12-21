import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { VoiceCapture, microphoneErrorMessage } from '../audio/voice-capture.js'
import { PttController, cleanTranscript, sendVoiceText } from '../lib/voice.js'
import { useAppSettings } from './settings.js'

const VoiceContext = createContext({
  status: null,
  text: '',
  setText: () => {},
  error: '',
  setError: () => {},
  busy: false,
  mic: 'idle',
  provider: 'local',
  setProvider: () => {},
  online: {},
  setOnline: () => {},
  records: [],
  pressButton: async () => {},
  releaseButton: async () => {},
  cancel: async () => {},
  send: async () => {},
  saveProvider: async () => {},
  refresh: async () => {},
  retry: async () => {},
})

export function useVoice() {
  return useContext(VoiceContext)
}

export function VoiceProvider({ children }) {
  const { settings } = useAppSettings()
  const voiceSettings = (settings && settings.voiceInput) || {}
  const modeRef = useRef(voiceSettings.mode || 'hold')
  const voiceSettingsRef = useRef(voiceSettings)
  voiceSettingsRef.current = voiceSettings

  const [status, setStatus] = useState(null)
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [mic, setMic] = useState('idle')
  const [provider, setProvider] = useState('local')
  const [online, setOnline] = useState({ baseUrl: '', apiKey: '', model: 'whisper-1', language: 'zh', appId: '', accessToken: '', apiSecret: '' })
  const [records, setRecords] = useState([])

  const captureRef = useRef(null)
  const controllerRef = useRef(null)
  const busyRef = useRef(false)
  const pressStartRef = useRef(0)
  const alwaysRef = useRef(false)
  const autoStopTimerRef = useRef(null)
  const ignoreUntilRef = useRef(0)
  const statusRef = useRef(null)
  statusRef.current = status

  useEffect(() => { modeRef.current = (voiceSettingsRef.current && voiceSettingsRef.current.mode) || 'hold' }, [voiceSettings.mode])

  const refreshRecords = useCallback(async () => {
    try {
      const response = await window.lol?.voiceRecords?.()
      if (response?.ok && Array.isArray(response.data)) setRecords(response.data)
    } catch { /* 记录读取失败不影响语音 */ }
  }, [])

  const refresh = useCallback(async () => {
    const response = await window.lol?.voiceStatus?.()
    if (!response?.ok) throw new Error(response?.error || '语音状态读取失败')
    const next = response.data
    setStatus(next)
    setProvider(next.provider || 'local')
    setOnline((current) => ({ ...current, ...(next.online || {}) }))
    setText((current) => current || next.transcript || '')
    return next
  }, [])

  const sendRaw = useCallback(async (raw) => {
    const cleaned = cleanTranscript(raw)
    setText(cleaned)
    if (!cleaned) { setError('没有可发送的识别文本'); return { ok: false } }
    setBusy(true); busyRef.current = true; setError('')
    try {
      const result = await sendVoiceText(cleaned, (line) => window.lol.voiceSend(line))
      setText(result.text)
      setError(result.error || '')
      return { ok: !result.error, error: result.error || '' }
    } catch (e) {
      const message = (e && e.message) || String(e)
      setError(message)
      return { ok: false, error: message }
    } finally {
      setBusy(false); busyRef.current = false
      await refresh().catch(() => {})
      refreshRecords()
    }
  }, [refresh, refreshRecords])

  const begin = useCallback(async () => {
    setBusy(true); busyRef.current = true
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
      ignoreUntilRef.current = Date.now() + 350
      setText('')
    } catch (e) {
      await captureRef.current?.close().catch(() => {})
      captureRef.current = null
      setError(microphoneErrorMessage(e))
      throw e
    } finally {
      setBusy(false); busyRef.current = false
    }
  }, [])

  const finish = useCallback(async (cancelled = false) => {
    setBusy(true); busyRef.current = true
    clearTimeout(autoStopTimerRef.current)
    autoStopTimerRef.current = null
    try {
      const ending = await window.lol.voiceEndRecording()
      if (!ending?.ok || ending?.data?.ok === false) throw new Error(ending?.error || ending?.data?.error || '录音结束失败')
      await captureRef.current?.stop()
      await captureRef.current?.close().catch(() => {})
      captureRef.current = null
      if (cancelled) return
      const next = await refresh()
      refreshRecords()
      const mode = modeRef.current || 'hold'
      const autoSend = voiceSettingsRef.current.autoSend !== false && mode !== 'recorder'
      const transcript = cleanTranscript((next && next.transcript) || '')
      if (autoSend && transcript) {
        await sendRaw(transcript)
      }
      if (mode === 'always' && alwaysRef.current) {
        setTimeout(() => {
          const controller = controllerRef.current
          if (alwaysRef.current && controller && controller.state === 'idle' && !busyRef.current) {
            controller.press(controller.vkCode)
          }
        }, 350)
      }
    } catch (e) {
      const message = e?.message || String(e)
      setError(message)
      // 识别结束时若被 cancel 属于正常路径，其它错误保留已有文本
    } finally {
      setBusy(false); busyRef.current = false
    }
  }, [refresh, refreshRecords, sendRaw])

  // 兼容旧的"先确认状态再启动"行为：进入应用后自动预启动识别器，让全局说话热键随处可用
  useEffect(() => {
    let mounted = true
    ;(async () => {
      try {
        const next = await refresh()
        if (!mounted) return
        const available = next && (next.modelAvailable || next.provider !== 'local')
        if (available && next.state !== 'ready' && next.state !== 'recording') {
          const started = await window.lol?.voiceStart?.()
          if (mounted && started && started.ok === false) { /* 等待用户手动打开语音页时再提示 */ }
        }
      } catch { /* 状态读取失败等用户打开语音页 */ }
    })()
    const offStatus = window.lol?.onVoiceStatus?.((next) => {
      setStatus(next)
      setText((current) => current || next.transcript || '')
      if (next.error) setError(next.error)
    })
    return () => {
      mounted = false
      if (typeof offStatus === 'function') offStatus()
    }
  }, [refresh])

  // 全局热键事件：应用最小化或在游戏里也响应
  useEffect(() => {
    const offPtt = window.lol?.onVoicePtt?.((payload) => {
      if (!payload) return
      const controller = controllerRef.current
      if (!controller) return
      const mode = modeRef.current || 'hold'
      const fail = (e) => setError(e?.message || String(e))
      if (payload.action === 'down') {
        if (mode === 'hold') {
          if (controller.state === 'idle') controller.press(controller.vkCode)
          return
        }
        if (mode === 'recorder' || mode === 'always') {
          if (controller.state === 'idle') {
            pressStartRef.current = Date.now()
            if (mode === 'always') alwaysRef.current = true
            controller.press(controller.vkCode)
          } else if (controller.state === 'recording') {
            if (mode === 'always') alwaysRef.current = false
            controller.release(controller.vkCode)?.catch?.(fail)
          }
          return
        }
        // auto / sentence：按一下开始，再按一下结束；auto 长按松开也会结束
        if (controller.state === 'idle') {
          pressStartRef.current = Date.now()
          controller.press(controller.vkCode)
        } else if (controller.state === 'recording') {
          controller.release(controller.vkCode)?.catch?.(fail)
        }
        return
      }
      if (payload.action !== 'up') return
      if (mode === 'hold') {
        controller.release(controller.vkCode)?.catch?.(fail)
      } else if (mode === 'auto') {
        const held = Date.now() - (pressStartRef.current || 0)
        if (held >= 400 && (controller.state === 'recording' || controller.state === 'starting')) {
          controller.release(controller.vkCode)?.catch?.(fail)
        }
      }
    })
    return () => { if (typeof offPtt === 'function') offPtt() }
  }, [])

  // auto / sentence / always：识别到文字并停顿约 1 秒后自动结束
  const transcriptKey = (status && status.transcript) || ''
  useEffect(() => {
    if (mic !== 'recording') return undefined
    const mode = modeRef.current || 'hold'
    if (!['auto', 'sentence', 'always'].includes(mode)) return undefined
    if (Date.now() < ignoreUntilRef.current) return undefined
    const current = cleanTranscript(transcriptKey || text || '')
    if (!current) return undefined
    clearTimeout(autoStopTimerRef.current)
    autoStopTimerRef.current = setTimeout(() => {
      const controller = controllerRef.current
      if (controller && controller.state === 'recording') controller.release(controller.vkCode)?.catch?.(() => {})
    }, 1000)
    return () => { clearTimeout(autoStopTimerRef.current) }
  }, [mic, transcriptKey, text])

  useEffect(() => {
    const controller = new PttController({
      onStart: begin,
      onStop: finish,
      onState: setMic,
    })
    controllerRef.current = controller
    return () => {
      clearTimeout(autoStopTimerRef.current)
      controller.cancel().catch(() => {})
      controllerRef.current = null
    }
  }, [begin, finish])

  useEffect(() => () => {
    captureRef.current?.close().catch(() => {})
  }, [])

  const pressButton = useCallback(async () => {
    const controller = controllerRef.current
    if (!controller) return
    if (controller.state === 'idle') controller.press(controller.vkCode)
    controller.operation?.catch?.((e) => setError(e?.message || String(e)))
  }, [])

  const releaseButton = useCallback(async () => {
    const controller = controllerRef.current
    if (!controller) return
    if (controller.state === 'recording' || controller.state === 'starting') {
      controller.release(controller.vkCode)?.catch?.((e) => setError(e?.message || String(e)))
    }
  }, [])

  const cancel = useCallback(async () => {
    alwaysRef.current = false
    clearTimeout(autoStopTimerRef.current)
    const controller = controllerRef.current
    if (controller) await controller.cancel().catch((e) => setError(e?.message || String(e)))
    setText('')
    setError('')
  }, [])

  const send = useCallback(async () => {
    return sendRaw(text)
  }, [sendRaw, text])

  const saveProvider = useCallback(async () => {
    setError('')
    try {
      const response = await window.lol.voiceConfig({ provider, online })
      if (!response?.ok) throw new Error(response?.error || '语音配置保存失败')
      setProvider(response.data.provider)
      setOnline((current) => ({ ...current, ...(response.data.online || {}) }))
      setStatus((current) => current ? { ...current, provider: response.data.provider, online: response.data.online, localOnly: response.data.provider === 'local' } : current)
    } catch (e) { setError(e.message) }
  }, [provider, online])

  const retry = useCallback(async () => {
    setError('')
    const controller = controllerRef.current
    if (!controller) return
    controller.press(controller.vkCode)
    controller.operation?.catch?.((e) => setError(e?.message || String(e)))
    controller.release(controller.vkCode)?.catch?.((e) => setError(e?.message || String(e)))
  }, [])

  const value = useMemo(() => ({
    status, text, setText, error, setError, busy, mic,
    provider, setProvider, online, setOnline, records,
    pressButton, releaseButton, cancel, send, saveProvider, refresh, retry,
  }), [status, text, error, busy, mic, provider, online, records, pressButton, releaseButton, cancel, send, saveProvider, refresh, retry])

  return <VoiceContext.Provider value={value}>{children}</VoiceContext.Provider>
}
