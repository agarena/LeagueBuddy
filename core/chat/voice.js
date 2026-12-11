'use strict'
const DEFAULT_HOTKEY = 'CapsLock'
const MAX_TRANSCRIPT_LENGTH = 200
const KNOWN_KEYS = {
  CapsLock: 20, Space: 32, Tab: 9, Menu: 93, Shift: 160, Control: 162, Alt: 164,
  Insert: 45, Home: 36, End: 35, PageUp: 33, PageDown: 34,
  VK_OEM_102: 220, Backquote: 192, Minus: 189, Equal: 187,
  BracketLeft: 219, BracketRight: 221, Semicolon: 186, Quote: 222, Comma: 188,
  Period: 190, Slash: 191, Backslash: 220,
}

function normalizeHotkey(value) {
  const text = String(value || DEFAULT_HOTKEY).trim()
  let code = KNOWN_KEYS[text]
  if (/^[1-9][0-9]*$/.test(text)) code = Number(text)
  if (!Number.isInteger(code) || code < 1 || code > 255 || [81, 87, 69, 82].includes(code)) {
    throw new Error('请选择 CapsLock、空格或其它非 QWER 按键')
  }
  return code
}

function cleanTranscript(value) {
  return String(value || '')
    .replace(/[\u0000-\u001f\u007f-\u009f\s]+/g, '')
    .trim()
    .slice(0, MAX_TRANSCRIPT_LENGTH)
}

class PttSession {
  constructor({ hotkey = DEFAULT_HOTKEY, onStart, onStop } = {}) {
    this.vkCode = normalizeHotkey(hotkey)
    this.state = 'idle'
    this.onStart = onStart
    this.onStop = onStop
  }
  press(vkCode) {
    if (Number(vkCode) !== this.vkCode || this.state === 'recording') return false
    this.state = 'recording'
    this.onStart?.()
    return true
  }
  release(vkCode) {
    if (Number(vkCode) !== this.vkCode || this.state !== 'recording') return false
    this.state = 'finalizing'
    this.onStop?.()
    this.state = 'idle'
    return true
  }
  cancel() {
    if (this.state === 'recording') this.onStop?.('cancel')
    this.state = 'idle'
  }
}

class PttController {
  constructor({ hotkey = DEFAULT_HOTKEY, onStart, onStop, onState } = {}) {
    this.vkCode = normalizeHotkey(hotkey)
    this.state = 'idle'
    this.onStart = onStart
    this.onStop = onStop
    this.onState = onState
    this.releaseRequested = false
    this.cancelled = false
    this.operation = null
  }
  setState(next) {
    this.state = next
    this.onState?.(next)
  }
  async stop(mode) {
    this.setState('finalizing')
    try { await this.onStop?.(mode) } finally { this.setState('idle') }
  }
  async run() {
    try {
      await this.onStart?.()
      if (this.cancelled) { await this.stop('cancel'); return }
      this.setState('recording')
      if (this.releaseRequested) await this.stop()
    } catch (error) {
      this.setState('idle')
      throw error
    }
  }
  press(vkCode) {
    if (Number(vkCode) !== this.vkCode || this.state !== 'idle') return false
    this.releaseRequested = false
    this.cancelled = false
    this.setState('starting')
    this.operation = this.run()
    return true
  }
  release(vkCode) {
    if (Number(vkCode) !== this.vkCode) return false
    if (this.state === 'starting') {
      if (this.releaseRequested) return false
      this.releaseRequested = true
      return true
    }
    if (this.state !== 'recording') return false
    this.releaseRequested = true
    this.operation = this.stop()
    return this.operation
  }
  cancel() {
    if (this.state === 'idle') return Promise.resolve()
    this.releaseRequested = true
    this.cancelled = true
    if (this.state === 'recording') this.operation = this.stop('cancel')
    return this.operation || Promise.resolve()
  }
}

function ensureVoiceSendResponse(response) {
  if (!response?.ok) throw new Error(response?.error || '发送失败')
  if (response.data?.ok === false) throw new Error(response.data.error || '发送失败，请检查输入闸门与游戏状态')
  return response.data
}

async function sendVoiceText(text, send) {
  const cleaned = cleanTranscript(text)
  if (!cleaned) return { text: cleaned, error: '没有可发送的识别文本' }
  try {
    ensureVoiceSendResponse(await send(cleaned))
    return { text: '', error: '' }
  } catch (error) {
    return { text: cleaned, error: error?.message || '发送失败' }
  }
}

function audioErrorMessage(error) {
  if (error?.name === 'NotAllowedError') return '麦克风权限被拒绝，请在 Windows 设置中允许此应用使用麦克风'
  if (error?.name === 'NotFoundError') return '未找到麦克风'
  return error?.message || '麦克风启动失败'
}

module.exports = { DEFAULT_HOTKEY, MAX_TRANSCRIPT_LENGTH, normalizeHotkey, cleanTranscript, PttSession, PttController, ensureVoiceSendResponse, sendVoiceText, audioErrorMessage }
