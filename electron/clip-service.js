'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { CLIP_REASON_LABELS } = require('../core/in-game/clip-trigger')

const DEFAULT_DURATION_SEC = 20
const MIN_DURATION_SEC = 5
const MAX_DURATION_SEC = 120
const MAX_CLIP_BYTES = 300 * 1024 * 1024
const SAVE_TIMEOUT_MS = 15000

function pad2(value) {
  return String(value).padStart(2, '0')
}

function formatClipStamp(at) {
  const d = at instanceof Date ? at : new Date(Number(at) || Date.now())
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`
}

function clipFileName(reason, at) {
  const label = CLIP_REASON_LABELS[reason] || CLIP_REASON_LABELS.emergency
  return `LeagueBuddy-${label}-${formatClipStamp(at)}.webm`
}

function normalizeClipDuration(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return DEFAULT_DURATION_SEC
  return Math.min(MAX_DURATION_SEC, Math.max(MIN_DURATION_SEC, Math.round(n)))
}

function toBuffer(raw) {
  if (!raw) return null
  if (Buffer.isBuffer(raw)) return raw
  if (raw instanceof Uint8Array) return Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength)
  if (raw instanceof ArrayBuffer) return Buffer.from(raw)
  if (Array.isArray(raw)) return Buffer.from(raw)
  return null
}

function normalizeReason(reason) {
  if (reason === 'pentakill' || reason === 'death') return reason
  return 'emergency'
}

function createClipService(options = {}) {
  const clipsDir = options.clipsDir ? String(options.clipsDir) : ''
  const broadcast = typeof options.broadcast === 'function' ? options.broadcast : () => {}
  const log = typeof options.log === 'function' ? options.log : () => {}
  const now = typeof options.now === 'function' ? options.now : Date.now
  const timers = options.timers || { setTimeout, clearTimeout }
  const fsImpl = options.fs || fs

  let recording = null
  let lastSaved = null

  function clearTimer(timer) {
    if (!timer) return
    try { timers.clearTimeout(timer) } catch { /* ignore */ }
  }

  function clearRecording() {
    if (!recording) return
    clearTimer(recording.stopTimer)
    clearTimer(recording.timeoutTimer)
    recording = null
  }

  function getState() {
    return {
      clipsDir,
      recording: recording ? {
        reason: recording.reason,
        label: CLIP_REASON_LABELS[recording.reason] || CLIP_REASON_LABELS.emergency,
        durationSec: recording.durationSec,
        at: recording.at,
        gameTime: recording.gameTime,
      } : null,
      lastSaved,
    }
  }

  function scheduleStop() {
    if (!recording) return
    clearTimer(recording.stopTimer)
    clearTimer(recording.timeoutTimer)
    const activeRecording = recording
    activeRecording.stopTimer = timers.setTimeout(() => {
      if (recording !== activeRecording) return
      activeRecording.stopTimer = null
      const payload = { reason: activeRecording.reason, at: activeRecording.at, gameTime: activeRecording.gameTime }
      try { broadcast('clip:record:stop', payload) } catch { /* ignore */ }
      activeRecording.timeoutTimer = timers.setTimeout(() => {
        if (recording !== activeRecording) return
        log('[clip] 录制结束但未收到片段数据，已复位状态')
        recording = null
        broadcast('clip:state', getState())
      }, SAVE_TIMEOUT_MS)
    }, Math.round(activeRecording.durationSec * 1000))
    if (activeRecording.stopTimer && typeof activeRecording.stopTimer.unref === 'function') activeRecording.stopTimer.unref()
  }

  function requestClip(payload = {}) {
    const reason = normalizeReason(payload.reason)
    const durationSec = normalizeClipDuration(payload.durationSec)
    const at = now()
    const gameTime = Number(payload.gameTime) || 0
    if (recording) {
      recording.reason = reason
      recording.durationSec = durationSec
      recording.at = at
      recording.gameTime = gameTime
      scheduleStop()
      return { ok: true, extended: true }
    }
    recording = { reason, durationSec, at, gameTime, stopTimer: null, timeoutTimer: null }
    broadcast('clip:record:start', { reason, label: CLIP_REASON_LABELS[reason] || CLIP_REASON_LABELS.emergency, durationSec, at, gameTime })
    scheduleStop()
    broadcast('clip:state', getState())
    return { ok: true, started: true }
  }

  function fail(message, reason) {
    clearRecording()
    const result = { ok: false, error: message, reason: reason || '' }
    broadcast('clip:failed', result)
    broadcast('ingame:notice', { type: 'clip', ok: false, text: `紧急录制失败：${message}` })
    broadcast('clip:state', getState())
    return result
  }

  function handleFailed(payload = {}) {
    return fail(String((payload && payload.error) || '录制失败'), (payload && payload.reason) || '')
  }

  function saveClip(payload = {}) {
    if (!clipsDir) return fail('未配置片段保存目录')
    const buffer = toBuffer(payload.buffer)
    if (!buffer || !buffer.length) return fail('片段内容为空', payload.reason)
    if (buffer.length > MAX_CLIP_BYTES) return fail('片段文件过大', payload.reason)
    const reason = normalizeReason(payload.reason)
    const at = Number(payload.at) || now()
    try {
      fsImpl.mkdirSync(clipsDir, { recursive: true })
      const baseName = clipFileName(reason, at)
      let filePath = path.join(clipsDir, baseName)
      let suffix = 2
      while (fsImpl.existsSync(filePath)) {
        filePath = path.join(clipsDir, baseName.replace(/\.webm$/, `-${suffix}.webm`))
        suffix += 1
      }
      fsImpl.writeFileSync(filePath, buffer)
      clearRecording()
      const result = {
        ok: true,
        path: filePath,
        fileName: path.basename(filePath),
        size: buffer.length,
        reason,
        label: CLIP_REASON_LABELS[reason] || CLIP_REASON_LABELS.emergency,
        at,
      }
      lastSaved = result
      broadcast('clip:saved', result)
      broadcast('ingame:notice', { type: 'clip', ok: true, text: `已保存${result.label}片段：${result.fileName}` })
      broadcast('clip:state', getState())
      return result
    } catch (error) {
      return fail((error && error.message) || '保存片段失败', reason)
    }
  }

  function listClips() {
    const items = []
    if (!clipsDir) return { clipsDir: '', items }
    try {
      for (const name of fsImpl.readdirSync(clipsDir)) {
        if (!/\.webm$/i.test(name)) continue
        const filePath = path.join(clipsDir, name)
        let stat = null
        try { stat = fsImpl.statSync(filePath) } catch { stat = null }
        if (!stat || !stat.isFile()) continue
        items.push({ name, path: filePath, size: stat.size, mtime: stat.mtimeMs || 0 })
      }
    } catch { /* 目录不存在视为空 */ }
    items.sort((a, b) => b.mtime - a.mtime || b.name.localeCompare(a.name))
    return { clipsDir, items: items.slice(0, 30) }
  }

  return {
    clipsDir,
    requestClip,
    saveClip,
    handleFailed,
    getState,
    listClips,
    getClipsDir: () => clipsDir,
    clearRecording,
  }
}

module.exports = {
  DEFAULT_DURATION_SEC,
  MIN_DURATION_SEC,
  MAX_DURATION_SEC,
  MAX_CLIP_BYTES,
  formatClipStamp,
  clipFileName,
  normalizeClipDuration,
  createClipService,
}
