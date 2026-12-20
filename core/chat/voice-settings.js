'use strict'

const fs = require('node:fs')
const path = require('node:path')

const VOICE_MODES = Object.freeze(['hold', 'auto', 'sentence', 'recorder', 'always'])
const VOICE_CHANNELS = Object.freeze(['current', 'team', 'all'])
const RECORD_MODES = Object.freeze(['capped', 'all', 'off'])

const VOICE_DEFAULTS = Object.freeze({
  mode: 'hold',
  channel: 'current',
  hotkey: 'CapsLock',
  hotwords: '',
  processEnabled: true,
  filter: true,
  polish: false,
  translate: false,
  recordsMode: 'capped',
  recordsMax: 1000,
  recordsAudio: false,
})

function normalizeVoiceSettings(raw) {
  const input = raw && typeof raw === 'object' ? raw : {}
  const mode = VOICE_MODES.includes(input.mode) ? input.mode : VOICE_DEFAULTS.mode
  const channel = VOICE_CHANNELS.includes(input.channel) ? input.channel : VOICE_DEFAULTS.channel
  const recordsMode = RECORD_MODES.includes(input.recordsMode) ? input.recordsMode : VOICE_DEFAULTS.recordsMode
  const recordsMax = input.recordsMax == null || input.recordsMax === ''
    ? VOICE_DEFAULTS.recordsMax
    : Math.min(100000, Math.max(1, Math.round(Number(input.recordsMax) || 1)))
  const hotkey = String(input.hotkey || VOICE_DEFAULTS.hotkey).trim() || VOICE_DEFAULTS.hotkey
  const hotwords = typeof input.hotwords === 'string' ? input.hotwords : ''
  return {
    mode,
    channel,
    hotkey,
    hotwords,
    processEnabled: input.processEnabled !== false,
    filter: input.filter !== false,
    polish: input.polish === true,
    translate: input.translate === true,
    recordsMode,
    recordsMax,
    recordsAudio: input.recordsAudio === true,
  }
}

function parseHotwords(text, { maxWords = 500, maxLength = 24 } = {}) {
  const out = []
  const seen = new Set()
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const word = line.slice(0, maxLength).trim()
    if (!word || seen.has(word)) continue
    seen.add(word)
    out.push(word)
    if (out.length >= maxWords) break
  }
  return out
}

function parseBlocklist(csvText) {
  const rules = []
  for (const rawLine of String(csvText || '').split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const comma = line.indexOf(',')
    if (comma <= 0) continue
    const from = line.slice(0, comma).trim()
    if (!from) continue
    const toRaw = line.slice(comma + 1).trim()
    rules.push({ from, to: toRaw === '' ? '***' : toRaw })
  }
  rules.sort((a, b) => b.from.length - a.from.length)
  return rules
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function applyBlocklist(text, rules) {
  let output = String(text == null ? '' : text)
  if (!Array.isArray(rules) || !rules.length) return output
  for (const rule of rules) {
    if (!rule || !rule.from) continue
    const pattern = new RegExp(escapeRegExp(rule.from), 'gi')
    output = output.replace(pattern, rule.to)
  }
  return output
}

function loadBlocklist(file) {
  try {
    return parseBlocklist(fs.readFileSync(file, 'utf8'))
  } catch {
    return []
  }
}

// 把中文热词转成 sherpa-onnx BPE 词表里对应的 token 序列（如 ▁德 ▁莱 ▁文 :1.5）
function buildSherpaHotwordLines(words, tokensText) {
  const tokens = new Set(String(tokensText || '').split(/\r?\n/).map((line) => line.trim().split(/\s+/)[0]).filter(Boolean))
  if (!tokens.size) return []
  const lines = []
  for (const word of words) {
    const pieces = []
    let ok = true
    for (const ch of Array.from(String(word || '').trim())) {
      if (/\s/.test(ch)) { ok = false; break }
      const candidates = [`▁${ch}`, ch, `▁${ch.toLowerCase()}`, ch.toLowerCase(), `▁${ch.toUpperCase()}`, ch.toUpperCase()]
      const token = candidates.find((item) => tokens.has(item))
      if (!token) { ok = false; break }
      pieces.push(token)
    }
    if (!ok || !pieces.length) continue
    lines.push(`${pieces.join(' ')} :1.5`)
  }
  return [...new Set(lines)]
}

function writeHotwordsFile({ builtinFile, customText = '', tokensFile, outFile, score = 1.5 } = {}) {
  if (!outFile) return { file: null, count: 0, words: [] }
  let builtinText = ''
  try { builtinText = fs.readFileSync(builtinFile, 'utf8') } catch { builtinText = '' }
  const words = parseHotwords(`${builtinText}\n${customText}`)
  let tokensText = ''
  try { tokensText = fs.readFileSync(tokensFile, 'utf8') } catch { tokensText = '' }
  const lines = buildSherpaHotwordLines(words, tokensText).map((line) => (score === 1.5 ? line : line.replace(/:[\d.]+$/, `:${score}`)))
  fs.mkdirSync(path.dirname(outFile), { recursive: true })
  if (!lines.length) {
    try { fs.rmSync(outFile, { force: true }) } catch { /* ignore */ }
    return { file: null, count: 0, words }
  }
  fs.writeFileSync(outFile, `${lines.join('\n')}\n`, 'utf8')
  return { file: outFile, count: lines.length, words }
}

function readRecords(file, settings = VOICE_DEFAULTS) {
  const cfg = normalizeVoiceSettings(settings)
  if (cfg.recordsMode === 'off') return []
  let rows = []
  try {
    rows = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map((line) => {
      try { return JSON.parse(line) } catch { return null }
    }).filter(Boolean)
  } catch {
    rows = []
  }
  if (cfg.recordsMode === 'capped') rows = rows.slice(-cfg.recordsMax)
  return rows
}

function appendRecord(file, record, settings = VOICE_DEFAULTS) {
  const cfg = normalizeVoiceSettings(settings)
  if (cfg.recordsMode === 'off') return null
  const entry = {
    ts: Date.now(),
    raw: '',
    text: '',
    filtered: false,
    sent: false,
    ...record,
  }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  let rows = readRecords(file, { ...cfg, recordsMode: 'all' })
  rows.push(entry)
  if (cfg.recordsMode === 'capped') rows = rows.slice(-cfg.recordsMax)
  const tmp = `${file}.tmp`
  fs.writeFileSync(tmp, rows.map((row) => JSON.stringify(row)).join('\n') + '\n', 'utf8')
  fs.renameSync(tmp, file)
  return entry
}

function updateLastRecord(file, patch = {}) {
  let rows = []
  try {
    rows = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map((line) => {
      try { return JSON.parse(line) } catch { return null }
    }).filter(Boolean)
  } catch {
    return null
  }
  if (!rows.length) return null
  const last = { ...rows[rows.length - 1], ...patch }
  rows[rows.length - 1] = last
  const tmp = `${file}.tmp`
  fs.writeFileSync(tmp, rows.map((row) => JSON.stringify(row)).join('\n') + '\n', 'utf8')
  fs.renameSync(tmp, file)
  return last
}

function processTranscript(raw, { settings, blocklist = [] } = {}) {
  const cfg = normalizeVoiceSettings(settings)
  const clean = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim()
  if (!cfg.processEnabled || !cfg.filter) return { text: clean, filtered: false }
  const filtered = applyBlocklist(clean, blocklist)
  return { text: filtered, filtered: filtered !== clean }
}

module.exports = {
  VOICE_MODES,
  VOICE_CHANNELS,
  RECORD_MODES,
  VOICE_DEFAULTS,
  normalizeVoiceSettings,
  parseHotwords,
  parseBlocklist,
  applyBlocklist,
  loadBlocklist,
  buildSherpaHotwordLines,
  writeHotwordsFile,
  readRecords,
  appendRecord,
  updateLastRecord,
  processTranscript,
}
