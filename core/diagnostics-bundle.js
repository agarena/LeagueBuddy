'use strict'

const fs = require('node:fs')
const path = require('node:path')
const zlib = require('node:zlib')
const { redactSensitive } = require('./diagnostics')
const { ERRORS, CODE_ALIASES } = require('./error-catalog')
const { diagnoseStartupLog } = require('./startup-diagnosis')

const STARTUP_LOG_MAX_BYTES = 200 * 1024
const LAUNCHER_LOG_MAX_BYTES = 128 * 1024
const CLIENT_LOG_MAX_BYTES = 64 * 1024
const CLIENT_LOG_MAX_LINES = 200

function pad2(value) {
  return String(value).padStart(2, '0')
}

function formatFileStamp(date = new Date()) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date()
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}`
}

function defaultBundleFileName(date = new Date()) {
  return `LeagueBuddy-诊断包-${formatFileStamp(date)}.zip`
}

let crcTable = null
function getCrcTable() {
  if (crcTable) return crcTable
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    }
    table[n] = c >>> 0
  }
  crcTable = table
  return table
}

function crc32(buf) {
  const table = getCrcTable()
  let crc = 0xffffffff
  for (let i = 0; i < buf.length; i += 1) {
    crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function dosDateTime(date = new Date()) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date()
  const year = Math.max(1980, d.getFullYear())
  return {
    time: ((d.getHours() & 0x1f) << 11) | ((d.getMinutes() & 0x3f) << 5) | (Math.floor(d.getSeconds() / 2) & 0x1f),
    date: (((year - 1980) & 0x7f) << 9) | (((d.getMonth() + 1) & 0x0f) << 5) | (d.getDate() & 0x1f),
  }
}

function normalizeEntryName(name) {
  const raw = String(name == null ? '' : name).replace(/\\/g, '/').replace(/^\/+/, '')
  if (!raw) return ''
  const parts = raw.split('/').filter((part) => part && part !== '.')
  if (parts.some((part) => part === '..')) throw new Error(`invalid zip entry name: ${name}`)
  return parts.join('/')
}

function createZipBuffer(files, { date = new Date() } = {}) {
  if (!Array.isArray(files)) throw new TypeError('files must be an array')
  const { time, date: dosDate } = dosDateTime(date)
  const chunks = []
  const central = []
  const seen = new Set()
  let offset = 0

  for (const entry of files) {
    const name = normalizeEntryName(entry && entry.name)
    if (!name) throw new Error('zip entry name is required')
    if (seen.has(name)) throw new Error(`duplicate zip entry: ${name}`)
    seen.add(name)

    const raw = Buffer.isBuffer(entry.data)
      ? entry.data
      : Buffer.from(entry.data == null ? '' : String(entry.data), 'utf8')
    const deflated = zlib.deflateRawSync(raw)
    const useDeflate = deflated.length < raw.length
    const payload = useDeflate ? deflated : raw
    const method = useDeflate ? 8 : 0
    const crc = crc32(raw)
    const nameBuf = Buffer.from(name, 'utf8')

    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(method, 8)
    local.writeUInt16LE(time, 10)
    local.writeUInt16LE(dosDate, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(payload.length, 18)
    local.writeUInt32LE(raw.length, 22)
    local.writeUInt16LE(nameBuf.length, 26)
    local.writeUInt16LE(0, 28)
    chunks.push(local, nameBuf, payload)

    const cd = Buffer.alloc(46)
    cd.writeUInt32LE(0x02014b50, 0)
    cd.writeUInt16LE(20, 4)
    cd.writeUInt16LE(20, 6)
    cd.writeUInt16LE(0x0800, 8)
    cd.writeUInt16LE(method, 10)
    cd.writeUInt16LE(time, 12)
    cd.writeUInt16LE(dosDate, 14)
    cd.writeUInt32LE(crc, 16)
    cd.writeUInt32LE(payload.length, 20)
    cd.writeUInt32LE(raw.length, 24)
    cd.writeUInt16LE(nameBuf.length, 28)
    cd.writeUInt16LE(0, 30)
    cd.writeUInt16LE(0, 32)
    cd.writeUInt16LE(0, 34)
    cd.writeUInt16LE(0, 36)
    cd.writeUInt32LE(0, 38)
    cd.writeUInt32LE(offset, 42)
    central.push(cd, nameBuf)

    offset += local.length + nameBuf.length + payload.length
  }

  const cdStart = offset
  let cdSize = 0
  for (const chunk of central) {
    chunks.push(chunk)
    cdSize += chunk.length
  }

  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(files.length, 8)
  eocd.writeUInt16LE(files.length, 10)
  eocd.writeUInt32LE(cdSize, 12)
  eocd.writeUInt32LE(cdStart, 16)
  eocd.writeUInt16LE(0, 20)
  chunks.push(eocd)

  return Buffer.concat(chunks)
}

function readFileTail(file, maxBytes, fsImpl = fs) {
  if (!file) return null
  try {
    const stat = fsImpl.statSync(file)
    if (!stat.isFile()) return null
    const size = stat.size
    if (size <= 0) return { text: '', truncated: false, size: 0 }
    const length = Math.min(size, Math.max(1, maxBytes))
    const start = size - length
    const buf = Buffer.alloc(length)
    const fd = fsImpl.openSync(file, 'r')
    try {
      fsImpl.readSync(fd, buf, 0, length, start)
    } finally {
      fsImpl.closeSync(fd)
    }
    let text = buf.toString('utf8')
    if (start > 0) text = text.replace(/^\uFEFF?\uFFFD+/, '')
    return { text, truncated: start > 0, size }
  } catch {
    return null
  }
}

function formatDisplayInfo(display) {
  if (!display) return ''
  if (typeof display === 'string') return display
  if (typeof display !== 'object') return ''
  const size = display.size || display.bounds || {}
  const width = display.width || size.width || 0
  const height = display.height || size.height || 0
  const scale = display.scaleFactor || display.scale || 0
  const parts = []
  if (width && height) parts.push(`${width}x${height}`)
  if (scale) parts.push(`缩放 ${scale}x`)
  return parts.join(' ')
}

function buildEnvironmentText({ env, display, now = new Date() } = {}) {
  const lines = ['LeagueBuddy 环境信息', `生成时间: ${now.toISOString()}`]
  for (const [key, value] of Object.entries(env || {})) {
    if (value === undefined || value === null || value === '') continue
    lines.push(`${key}: ${redactSensitive(value)}`)
  }
  const displayText = formatDisplayInfo(display)
  if (displayText) lines.push(`主显示器: ${redactSensitive(displayText)}`)
  return lines.join('\n') + '\n'
}

function buildErrorCatalogText() {
  const lines = ['LeagueBuddy 常见错误归类说明', `共 ${Object.keys(ERRORS).length} 条`, '']
  for (const [code, entry] of Object.entries(ERRORS)) {
    lines.push(`[${code}] ${entry.title}`)
    lines.push(`  原因: ${entry.reason}`)
    if (entry.solutions && entry.solutions.length) {
      lines.push('  处理建议:')
      entry.solutions.forEach((solution, index) => lines.push(`    ${index + 1}. ${solution}`))
    }
    if (entry.actions && entry.actions.length) lines.push(`  可用操作: ${entry.actions.join(', ')}`)
    lines.push('')
  }
  const aliases = Object.entries(CODE_ALIASES || {})
  if (aliases.length) {
    lines.push('错误码别名:')
    for (const [alias, target] of aliases) lines.push(`  ${alias} -> ${target}`)
  }
  return lines.join('\n')
}

function summarizeSettings(settings) {
  if (!settings || typeof settings !== 'object') return null
  const automation = settings.automation || {}
  const compat = settings.compat || {}
  const autoPickBan = settings.autoPickBan || {}
  const champ = settings.champSelect || {}
  const voice = settings.voiceInput || {}
  const clip = settings.clipRecorder || {}
  const banQuery = settings.banQuery || {}
  const chatStatus = settings.chatStatus || {}
  const game = settings.game || {}
  return {
    theme: settings.theme || '',
    defaultLoadCount: settings.defaultLoadCount ?? null,
    compat: {
      lowSpecMode: !!compat.lowSpecMode,
    },
    automation: {
      autoAccept: !!automation.autoAccept,
      autoStartMatchmaking: !!automation.autoStartMatchmaking,
      autoReturnToLobby: !!automation.autoReturnToLobby,
      autoHonor: !!automation.autoHonor,
      autoReconnect: !!automation.autoReconnect,
      autoCreateRoom: automation.autoCreateRoom !== false,
      autoAcceptDelaySec: Number(automation.autoAcceptDelaySec) || 0,
      autoStartDelaySec: Number(automation.autoStartDelaySec) || 0,
    },
    autoPickBan: {
      enabled: !!autoPickBan.enabled,
      mode: autoPickBan.mode || '',
    },
    champSelect: {
      overlayEnabled: champ.overlayEnabled !== false,
      inGameCapsule: champ.inGameCapsule !== false,
      suggestButton: champ.suggestButton !== false,
    },
    voiceInput: {
      mode: voice.mode || '',
      hotkeyEnabled: voice.hotkeyEnabled !== false,
      autoSend: voice.autoSend !== false,
      processEnabled: voice.processEnabled !== false,
    },
    clipRecorder: {
      enabled: !!clip.enabled,
    },
    banQuery: {
      provider: banQuery.provider || '',
    },
    chatStatus: {
      availability: chatStatus.availability || '',
    },
    game: {
      weGamePath: game.weGamePath || '',
    },
  }
}

function sanitizeConnection(status) {
  if (!status || typeof status !== 'object') return null
  return {
    connected: !!status.connected,
    state: status.state || 'unknown',
    code: status.code || '',
    reason: redactSensitive(status.reason || ''),
    error: redactSensitive(status.error || ''),
    clientRunning: !!status.clientRunning,
    needsElevation: !!status.needsElevation,
    elevated: !!status.elevated,
    source: status.source || '',
    port: status.port || null,
    clientCount: Array.isArray(status.clients)
      ? status.clients.length
      : (Number.isFinite(Number(status.clientCount)) ? Number(status.clientCount) : 0),
    at: status.at || null,
  }
}

function buildStatusSummary({ version, env, connection, settings, info, userDataChoice, now = new Date() } = {}) {
  const summary = {
    generatedAt: now.toISOString(),
    version: version || (env && env.version) || '',
    electron: (env && env.electron) || process.versions.electron || '',
    chrome: (env && env.chrome) || process.versions.chrome || '',
    platform: (env && env.platform) || `${process.platform} ${process.arch}`,
    connection: sanitizeConnection(connection),
    settings: summarizeSettings(settings),
  }
  if (userDataChoice && typeof userDataChoice === 'object') {
    summary.userDataChoice = {
      source: userDataChoice.source || '',
      label: userDataChoice.label || '',
      fallback: !!userDataChoice.fallback,
    }
  }
  if (info && typeof info === 'object') {
    summary.app = {
      dev: !!info.dev,
      userData: info.userData || (env && env.userData) || '',
    }
  }
  return JSON.stringify(summary, null, 2)
}

function extractLauncherLines(text) {
  if (!text) return ''
  return String(text)
    .split(/\r?\n/)
    .filter((line) => /\[launcher\]/i.test(line))
    .join('\n')
}

function collectLauncherLog({
  userDataDir,
  exePath,
  startupLogFile,
  startupLogText,
  launcherLogFile,
  maxBytes = LAUNCHER_LOG_MAX_BYTES,
  fsImpl = fs,
} = {}) {
  const candidates = []
  if (launcherLogFile) candidates.push(launcherLogFile)
  if (userDataDir) {
    candidates.push(path.join(userDataDir, 'launcher.log'))
    candidates.push(path.join(userDataDir, 'launcher-log.txt'))
    candidates.push(path.join(userDataDir, 'launcher.txt'))
  }
  if (exePath) {
    const exeDir = path.dirname(exePath)
    candidates.push(path.join(exeDir, 'launcher.log'))
    candidates.push(path.join(exeDir, '..', 'userdata', 'startup.log'))
  }
  if (userDataDir) candidates.push(path.join(userDataDir, '..', 'userdata', 'startup.log'))

  const mainFile = startupLogFile ? path.resolve(startupLogFile).toLowerCase() : ''
  const seen = new Set()
  for (const candidate of candidates) {
    if (!candidate) continue
    const resolved = path.resolve(candidate)
    const key = resolved.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    if (mainFile && key === mainFile) continue
    const tail = readFileTail(resolved, maxBytes, fsImpl)
    if (!tail || !tail.text.trim()) continue
    const isStartupLog = /startup\.log$/i.test(resolved)
    const extracted = extractLauncherLines(tail.text)
    if (isStartupLog && !extracted) continue
    const body = isStartupLog ? extracted : tail.text
    const note = tail.truncated && !isStartupLog ? `（仅保留最近 ${Math.round(maxBytes / 1024)}KB）\n` : ''
    return redactSensitive(`来源: ${path.basename(resolved)}\n${note}${body}`)
  }

  const extracted = extractLauncherLines(startupLogText)
  if (extracted) return redactSensitive(`来源: startup.log 中的启动器记录\n${extracted}`)
  return null
}

function defaultClientLogRoots() {
  const roots = []
  try {
    const connection = require('./lcu/connection')
    for (const lockfile of connection.lockfileCandidates()) {
      const dir = path.dirname(lockfile)
      roots.push(dir)
      roots.push(path.join(dir, 'Logs'))
      roots.push(path.join(dir, 'Logs', 'LeagueClient Logs'))
      roots.push(path.join(dir, '..', 'Logs', 'LeagueClient Logs'))
    }
  } catch {
    /* 读取客户端候选路径失败时忽略 */
  }
  return [...new Set(roots)]
}

function clientLogPriority(name) {
  if (/LeagueClientUx\.log$/i.test(name) || /LeagueClient\.log$/i.test(name)) return 0
  return 1
}

function listClientLogCandidates(roots, fsImpl = fs) {
  const out = []
  for (const root of roots || []) {
    if (!root) continue
    let names = []
    try {
      names = fsImpl.readdirSync(root)
    } catch {
      continue
    }
    for (const name of names) {
      if (!/\.log$/i.test(name) || !/LeagueClient/i.test(name)) continue
      const file = path.join(root, name)
      try {
        const stat = fsImpl.statSync(file)
        if (stat.isFile()) {
          out.push({ file, name, mtimeMs: stat.mtimeMs, size: stat.size, priority: clientLogPriority(name) })
        }
      } catch {
        /* 忽略单个文件读取失败 */
      }
    }
  }
  return out.sort((a, b) => (a.priority - b.priority) || (b.mtimeMs - a.mtimeMs))
}

function collectClientLogTail({
  roots,
  maxBytes = CLIENT_LOG_MAX_BYTES,
  maxLines = CLIENT_LOG_MAX_LINES,
  fsImpl = fs,
} = {}) {
  const candidates = listClientLogCandidates(roots, fsImpl)
  for (const candidate of candidates) {
    const tail = readFileTail(candidate.file, maxBytes, fsImpl)
    if (!tail || !tail.text.trim()) continue
    const lines = tail.text.split(/\r?\n/)
    const kept = lines.slice(-maxLines).join('\n')
    return redactSensitive(`来源: ${candidate.name}（最后 ${Math.min(lines.length, maxLines)} 行）\n${kept}`)
  }
  return null
}

function collectDiagnosticBundle({
  env,
  display,
  version,
  userDataDir,
  exePath,
  startupLogFile,
  launcherLogFile,
  clientLogRoots,
  connection,
  settings,
  info,
  userDataChoice,
  now = new Date(),
  maxStartupBytes = STARTUP_LOG_MAX_BYTES,
  maxClientLogBytes = CLIENT_LOG_MAX_BYTES,
  maxClientLogLines = CLIENT_LOG_MAX_LINES,
  fsImpl = fs,
} = {}) {
  const date = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date()
  const entries = []
  const add = (name, data) => {
    entries.push({ name, data: redactSensitive(data == null ? '' : String(data)) })
  }

  add('环境信息.txt', buildEnvironmentText({ env, display, now: date }))

  const mainLog = startupLogFile || (userDataDir ? path.join(userDataDir, 'startup.log') : '')
  let startupText = ''
  const startupTail = mainLog ? readFileTail(mainLog, maxStartupBytes, fsImpl) : null
  if (startupTail) {
    startupText = startupTail.text
    const note = startupTail.truncated
      ? `（startup.log 较大，仅保留最近 ${Math.round(maxStartupBytes / 1024)}KB，原文件 ${startupTail.size} 字节）\n`
      : ''
    add('startup.log', note + startupText)
  } else {
    add('startup.log', `未找到 startup.log${mainLog ? `（${mainLog}）` : ''}\n`)
  }

  const launcherText = collectLauncherLog({
    userDataDir,
    exePath,
    startupLogFile: mainLog,
    startupLogText: startupText,
    launcherLogFile,
    fsImpl,
  })
  if (launcherText) add('启动器日志.txt', launcherText)

  try {
    const diagnosis = diagnoseStartupLog(startupText || '')
    const lines = [`结论：${diagnosis.summary || '没有可分析的启动日志。'}`]
    for (const finding of Array.isArray(diagnosis.findings) ? diagnosis.findings : []) {
      lines.push('')
      lines.push(`[${String(finding.severity || 'info').toUpperCase()}] ${finding.code} ${finding.title || ''}`)
      if (finding.reason) lines.push(`原因：${finding.reason}`)
      if (finding.evidence) lines.push(`证据：${finding.evidence}`)
      for (const step of Array.isArray(finding.solutions) ? finding.solutions : []) lines.push(`- ${step}`)
    }
    add('启动诊断.txt', lines.join('\n') + '\n')
  } catch { /* 诊断生成失败不影响诊断包 */ }

  add('错误归类.txt', buildErrorCatalogText())

  const roots = Array.isArray(clientLogRoots) && clientLogRoots.length ? clientLogRoots : defaultClientLogRoots()
  const clientText = collectClientLogTail({
    roots,
    maxBytes: maxClientLogBytes,
    maxLines: maxClientLogLines,
    fsImpl,
  })
  if (clientText) add('客户端日志尾部.txt', clientText)

  add('状态摘要.json', buildStatusSummary({
    version,
    env,
    connection,
    settings,
    info,
    userDataChoice,
    now: date,
  }) + '\n')

  return { fileName: defaultBundleFileName(date), entries, generatedAt: date.toISOString() }
}

function buildDiagnosticZip(options = {}) {
  const bundle = collectDiagnosticBundle(options)
  const date = options.now instanceof Date && !Number.isNaN(options.now.getTime()) ? options.now : new Date()
  const buffer = createZipBuffer(bundle.entries, { date })
  return { ...bundle, buffer, size: buffer.length }
}

module.exports = {
  STARTUP_LOG_MAX_BYTES,
  LAUNCHER_LOG_MAX_BYTES,
  CLIENT_LOG_MAX_BYTES,
  CLIENT_LOG_MAX_LINES,
  formatFileStamp,
  defaultBundleFileName,
  crc32,
  createZipBuffer,
  readFileTail,
  formatDisplayInfo,
  buildEnvironmentText,
  buildErrorCatalogText,
  summarizeSettings,
  sanitizeConnection,
  buildStatusSummary,
  collectLauncherLog,
  defaultClientLogRoots,
  listClientLogCandidates,
  collectClientLogTail,
  collectDiagnosticBundle,
  buildDiagnosticZip,
}
