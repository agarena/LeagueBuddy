'use strict'

const nodeFs = require('node:fs')
const path = require('node:path')
const { redactSensitive } = require('../diagnostics')

// 护栏（Gate）：写能力总开关 + 执行日志 + 一键停止。
// 只管 AI/规则发起的写操作（risk 为 write / privileged）；read 能力始终允许。
// 状态文件：<userdata>/ai/gate.json；执行日志：<userdata>/ai-actions.log（每行一条 JSON）。

const DEFAULT_STATE = Object.freeze({
  writeEnabled: false,
  stopped: false,
  stoppedAt: null,
  stopReason: '',
})

const PARAM_SUMMARY_LIMIT = 200
const ERROR_SUMMARY_LIMIT = 200
const MAX_RECENT_LIMIT = 500
const SENSITIVE_KEY = /(pass(?:word|wd|phrase)?|pwd|token|secret|cookie|authorization|auth|api[_-]?key|credential)/i
const MAX_DEPTH = 4

function errorText(error) {
  return (error && error.message) || String(error || '未知错误')
}

function truncate(text, limit) {
  const value = String(text == null ? '' : text)
  if (value.length <= limit) return value
  return value.slice(0, limit) + '…'
}

function sanitizeString(value) {
  let text = redactSensitive(value)
  text = text.replace(
    /((?:password|passwd|pwd|passphrase|token|secret|cookie|authorization|api[_-]?key|credential)\s*[:=]\s*["']?)[^\s,;&"'}\]]+/gi,
    '$1<redacted>'
  )
  return text
}

function sanitizeValue(value, depth, seen) {
  if (value == null) return value
  const type = typeof value
  if (type === 'string') return sanitizeString(value)
  if (type === 'number' || type === 'boolean') return value
  if (type === 'bigint') return String(value)
  if (type === 'function' || type === 'symbol' || type === 'undefined') return undefined
  if (depth >= MAX_DEPTH) return Array.isArray(value) ? '[…]' : '{…}'
  if (seen.has(value)) return '[circular]'
  seen.add(value)
  try {
    if (Array.isArray(value)) {
      return value.map((item) => {
        const next = sanitizeValue(item, depth + 1, seen)
        return next === undefined ? null : next
      })
    }
    const out = {}
    for (const key of Object.keys(value)) {
      if (SENSITIVE_KEY.test(key)) {
        out[key] = '<redacted>'
        continue
      }
      const next = sanitizeValue(value[key], depth + 1, seen)
      if (next !== undefined) out[key] = next
    }
    return out
  } finally {
    seen.delete(value)
  }
}

// 参数摘要：脱敏 + 截断，供日志和回看复用。
function actionSummary(params) {
  if (params == null) return ''
  if (typeof params === 'string') return truncate(sanitizeString(params), PARAM_SUMMARY_LIMIT)
  try {
    const safe = sanitizeValue(params, 0, new Set())
    if (safe === undefined) return ''
    const text = JSON.stringify(safe)
    return truncate(sanitizeString(text), PARAM_SUMMARY_LIMIT)
  } catch {
    return '[无法序列化]'
  }
}

function normalizeState(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null
  if (!source) return null
  const stoppedAt = Number.isFinite(source.stoppedAt) ? source.stoppedAt : null
  return {
    writeEnabled: source.writeEnabled === true,
    stopped: source.stopped === true,
    stoppedAt,
    stopReason: typeof source.stopReason === 'string' ? source.stopReason : '',
  }
}

function normalizeAt(at, now) {
  if (typeof at === 'number' && Number.isFinite(at)) return new Date(at).toISOString()
  if (typeof at === 'string' && at) {
    const parsed = Date.parse(at)
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString()
  }
  if (at instanceof Date && Number.isFinite(at.getTime())) return at.toISOString()
  const fallback = Number.isFinite(now()) ? now() : Date.now()
  return new Date(fallback).toISOString()
}

function createGate(options = {}) {
  const dir = options.dir
  if (!dir) throw new Error('createGate 需要 dir（userdata 目录）')
  const fs = options.fs || nodeFs
  const now = typeof options.now === 'function' ? options.now : Date.now

  const gateDir = path.join(dir, 'ai')
  const gateFile = path.join(gateDir, 'gate.json')
  const logFile = path.join(dir, 'ai-actions.log')

  let lastError = null

  function readFileText(file) {
    try {
      return fs.readFileSync(file, 'utf8')
    } catch (error) {
      if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return null
      throw error
    }
  }

  function loadState() {
    try {
      const text = readFileText(gateFile)
      if (text == null || !text.trim()) {
        lastError = null
        return { ...DEFAULT_STATE }
      }
      const parsed = JSON.parse(text)
      const state = normalizeState(parsed)
      if (!state) throw new Error('gate.json 内容不是对象')
      lastError = null
      return state
    } catch (error) {
      lastError = `gate.json 读取失败，已回退默认值：${errorText(error)}`
      return { ...DEFAULT_STATE }
    }
  }

  function saveState(state) {
    try {
      fs.mkdirSync(gateDir, { recursive: true })
      const payload = {
        writeEnabled: state.writeEnabled === true,
        stopped: state.stopped === true,
        stoppedAt: state.stoppedAt == null ? null : state.stoppedAt,
        stopReason: state.stopReason || '',
      }
      fs.writeFileSync(gateFile, JSON.stringify(payload, null, 2), 'utf8')
      lastError = null
      return true
    } catch (error) {
      lastError = `gate.json 写入失败：${errorText(error)}`
      return false
    }
  }

  function getState() {
    const state = loadState()
    return { ...state, lastError }
  }

  function setWriteEnabled(enabled) {
    const state = loadState()
    state.writeEnabled = !!enabled
    saveState(state)
    return getState()
  }

  function isWriteAllowed(risk) {
    if (risk === 'read') return true
    if (risk !== 'write' && risk !== 'privileged') return false
    const state = loadState()
    return state.writeEnabled === true && state.stopped !== true
  }

  function stopAll(payload = {}) {
    const reason = typeof payload === 'string' ? payload : (payload && payload.reason) || ''
    const state = loadState()
    state.stopped = true
    state.stoppedAt = Number.isFinite(now()) ? now() : Date.now()
    state.stopReason = String(reason || '')
    saveState(state)
    return getState()
  }

  function resume() {
    const state = loadState()
    state.stopped = false
    state.stoppedAt = null
    state.stopReason = ''
    saveState(state)
    return getState()
  }

  function logAction(payload = {}) {
    const entry = {
      at: normalizeAt(payload.at, now),
      capability: String(payload.capability == null ? '' : payload.capability),
      params: actionSummary(payload.params),
      ok: payload.ok === true,
      error: payload.error ? truncate(sanitizeString(payload.error), ERROR_SUMMARY_LIMIT) : '',
      ruleId: payload.ruleId == null ? '' : String(payload.ruleId),
    }
    try {
      fs.mkdirSync(dir, { recursive: true })
      fs.appendFileSync(logFile, JSON.stringify(entry) + '\n', 'utf8')
      return entry
    } catch (error) {
      lastError = `ai-actions.log 写入失败：${errorText(error)}`
      return null
    }
  }

  function recentActions(limit) {
    const raw = limit == null ? 20 : Number(limit)
    const count = Number.isFinite(raw) ? Math.max(0, Math.min(MAX_RECENT_LIMIT, Math.floor(raw))) : 20
    if (count === 0) return []
    let text = null
    try {
      text = readFileText(logFile)
    } catch (error) {
      lastError = `ai-actions.log 读取失败：${errorText(error)}`
      return []
    }
    if (!text) return []
    const items = []
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        const parsed = JSON.parse(trimmed)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) items.push(parsed)
      } catch {
        /* 跳过损坏行，不影响其余记录 */
      }
    }
    items.reverse()
    return items.slice(0, count)
  }

  function clearActions() {
    try {
      if (typeof fs.rmSync === 'function') {
        fs.rmSync(logFile, { force: true })
      } else {
        fs.writeFileSync(logFile, '', 'utf8')
      }
      return true
    } catch (error) {
      lastError = `ai-actions.log 清空失败：${errorText(error)}`
      return false
    }
  }

  return {
    dir,
    gateFile,
    logFile,
    getState,
    setWriteEnabled,
    isWriteAllowed,
    stopAll,
    resume,
    logAction,
    recentActions,
    clearActions,
  }
}

module.exports = {
  createGate,
  actionSummary,
  DEFAULT_STATE,
  PARAM_SUMMARY_LIMIT,
}
