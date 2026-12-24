'use strict'

// AI 化事件流水：把游戏或软件里刚刚发生的事按时间顺序追加写入 userdata/ai-events.jsonl。
// 每行一个事件信封 { id, type, occurredAt, source, gameId, severity, facts, traceId }；
// type 只接受 core/ai/contracts.js 的 EVENTS 清单，未知类型忽略并计数，不抛错；
// 只写事实，不带建议；按大小滚动保留有限份数；写入失败不影响主流程。

const defaultFs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { eventByType } = require('./contracts')

const DEFAULT_MAX_BYTES = 2 * 1024 * 1024
const MAX_KEEP_FILES = 2
const DEFAULT_RECENT_LIMIT = 100
const DEFAULT_DEDUPE_MS = 1000

function cleanFacts(facts) {
  if (!facts || typeof facts !== 'object' || Array.isArray(facts)) return {}
  try {
    const cloned = JSON.parse(JSON.stringify(facts))
    return cloned && typeof cloned === 'object' && !Array.isArray(cloned) ? cloned : {}
  } catch {
    return {}
  }
}

function createEventLog(options = {}) {
  const fs = options.fs || defaultFs
  const now = typeof options.now === 'function' ? options.now : Date.now
  const dir = options.dir ? String(options.dir) : ''
  const filePath = options.file ? String(options.file) : (dir ? path.join(dir, 'ai-events.jsonl') : 'ai-events.jsonl')
  const maxBytes = Number(options.maxBytes) > 0 ? Math.floor(Number(options.maxBytes)) : DEFAULT_MAX_BYTES
  const requestedKeep = Number.isFinite(Number(options.keepFiles)) ? Math.floor(Number(options.keepFiles)) : MAX_KEEP_FILES
  const keepFiles = Math.max(0, Math.min(MAX_KEEP_FILES, requestedKeep))
  const defaultSource = options.source ? String(options.source) : 'app'
  const stats = {
    appended: 0,
    ignored: 0,
    ignoredUnknownType: 0,
    ignoredInvalid: 0,
    writeErrors: 0,
    rolls: 0,
    lastWriteAt: 0,
  }

  function rotatedPath(index) {
    return `${filePath}.${index}`
  }

  function ensureDir() {
    const target = path.dirname(filePath)
    if (!target || target === '.' || typeof fs.mkdirSync !== 'function') return
    try {
      fs.mkdirSync(target, { recursive: true })
    } catch { /* 目录已存在或无权限时交给后续写入报错 */ }
  }

  function fileSize() {
    try {
      return Number(fs.statSync(filePath).size) || 0
    } catch {
      return 0
    }
  }

  function removeQuiet(file) {
    try {
      fs.unlinkSync(file)
    } catch { /* 文件不存在 */ }
  }

  function renameQuiet(from, to) {
    try {
      fs.renameSync(from, to)
    } catch { /* 源文件不存在 */ }
  }

  // 滚动：当前文件 → .1，旧的 .1 → .2，最多保留 keepFiles 份
  function rotate() {
    try {
      if (keepFiles <= 0) {
        removeQuiet(filePath)
        stats.rolls += 1
        return true
      }
      removeQuiet(rotatedPath(keepFiles))
      for (let i = keepFiles - 1; i >= 1; i -= 1) renameQuiet(rotatedPath(i), rotatedPath(i + 1))
      renameQuiet(filePath, rotatedPath(1))
      stats.rolls += 1
      return true
    } catch {
      return false
    }
  }

  function append(type, facts, meta = {}) {
    const eventType = String(type == null ? '' : type)
    if (!eventByType(eventType)) {
      stats.ignored += 1
      stats.ignoredUnknownType += 1
      return null
    }
    const info = meta && typeof meta === 'object' ? meta : {}
    const occurredAt = Number.isFinite(Number(info.occurredAt)) ? Number(info.occurredAt) : now()
    const envelope = {
      id: randomUUID(),
      type: eventType,
      occurredAt,
      source: String(info.source || defaultSource),
      gameId: info.gameId == null ? null : info.gameId,
      severity: String(info.severity || 'info'),
      facts: cleanFacts(facts),
      traceId: info.traceId == null || info.traceId === '' ? null : String(info.traceId),
    }
    let payload = ''
    try {
      payload = `${JSON.stringify(envelope)}\n`
    } catch {
      stats.ignored += 1
      stats.ignoredInvalid += 1
      return null
    }
    const payloadBytes = Buffer.byteLength(payload, 'utf8')
    try {
      ensureDir()
      const size = fileSize()
      if (size > 0 && size + payloadBytes > maxBytes) rotate()
      fs.appendFileSync(filePath, payload, 'utf8')
      stats.appended += 1
      stats.lastWriteAt = now()
      return envelope
    } catch (error) {
      stats.writeErrors += 1
      stats.lastError = String((error && error.message) || error)
      return null
    }
  }

  function parseLines(text, out) {
    const rows = String(text || '').split(/\r?\n/)
    for (const row of rows) {
      const line = row.trim()
      if (!line) continue
      let parsed = null
      try {
        parsed = JSON.parse(line)
      } catch {
        continue
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue
      if (typeof parsed.type !== 'string' || !parsed.type) continue
      out.push(parsed)
    }
  }

  // 读最近 limit 条：先读较旧的滚动文件，再读当前文件；坏行跳过
  function recent(limit = DEFAULT_RECENT_LIMIT) {
    const max = limit == null ? DEFAULT_RECENT_LIMIT : Math.max(0, Math.floor(Number(limit) || 0))
    if (max <= 0) return []
    const rows = []
    for (let i = keepFiles; i >= 1; i -= 1) {
      try {
        parseLines(fs.readFileSync(rotatedPath(i), 'utf8'), rows)
      } catch { /* 滚动文件不存在 */ }
    }
    try {
      parseLines(fs.readFileSync(filePath, 'utf8'), rows)
    } catch { /* 还没有事件文件 */ }
    return rows.slice(-max)
  }

  function clear() {
    let removed = 0
    const files = [filePath]
    for (let i = 1; i <= keepFiles; i += 1) files.push(rotatedPath(i))
    for (const file of files) {
      try {
        fs.unlinkSync(file)
        removed += 1
      } catch { /* 文件不存在 */ }
    }
    return removed
  }

  function countLines() {
    try {
      const text = fs.readFileSync(filePath, 'utf8')
      if (!text) return 0
      return text.split(/\r?\n/).filter((line) => line.trim()).length
    } catch {
      return 0
    }
  }

  function getStats() {
    return {
      file: filePath,
      bytes: fileSize(),
      lines: countLines(),
      maxBytes,
      keepFiles,
      appended: stats.appended,
      ignored: stats.ignored,
      ignoredUnknownType: stats.ignoredUnknownType,
      ignoredInvalid: stats.ignoredInvalid,
      writeErrors: stats.writeErrors,
      rolls: stats.rolls,
      lastWriteAt: stats.lastWriteAt,
      lastError: stats.lastError || '',
    }
  }

  return {
    append,
    recent,
    clear,
    getStats,
    file: filePath,
    getFile: () => filePath,
  }
}

function stableKey(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value === undefined ? null : value)
  if (Array.isArray(value)) return `[${value.map((item) => stableKey(item)).join(',')}]`
  const keys = Object.keys(value).sort()
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableKey(value[key])}`).join(',')}}`
}

// 事件发射器：带去重/节流，同一类型 + 相同事实在 dedupeMs 内只写一次；未注入 eventLog 时静默跳过。
function createEventEmitter(options = {}) {
  const eventLog = options.eventLog || null
  const now = typeof options.now === 'function' ? options.now : Date.now
  const dedupeMs = Number.isFinite(Number(options.dedupeMs)) ? Math.max(0, Number(options.dedupeMs)) : DEFAULT_DEDUPE_MS
  const seen = new Map()
  const stats = { emitted: 0, skipped: 0, deduped: 0 }

  function prune(at) {
    if (seen.size <= 500) return
    for (const [key, at0] of seen) {
      if (at - at0 >= dedupeMs) seen.delete(key)
    }
  }

  function emit(type, facts, meta = {}) {
    if (!eventLog || typeof eventLog.append !== 'function') {
      stats.skipped += 1
      return null
    }
    const at = now()
    let key = String(type)
    try {
      key = `${type}|${stableKey(facts || {})}`
    } catch { /* 事实无法序列化时退化为只按类型去重 */ }
    const last = seen.get(key)
    if (last != null && at - last < dedupeMs) {
      stats.deduped += 1
      return null
    }
    seen.set(key, at)
    prune(at)
    let result = null
    try {
      result = eventLog.append(type, facts, meta)
    } catch {
      result = null
    }
    if (result) stats.emitted += 1
    else stats.skipped += 1
    return result
  }

  function reset() {
    seen.clear()
  }

  function getStats() {
    return { emitted: stats.emitted, skipped: stats.skipped, deduped: stats.deduped, tracked: seen.size }
  }

  return { emit, reset, getStats }
}

module.exports = {
  DEFAULT_MAX_BYTES,
  MAX_KEEP_FILES,
  DEFAULT_RECENT_LIMIT,
  DEFAULT_DEDUPE_MS,
  createEventLog,
  createEventEmitter,
  stableKey,
}
