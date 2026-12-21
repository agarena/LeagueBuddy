'use strict'

const fs = require('node:fs')
const path = require('node:path')

const DEFAULT_FILE = path.join(__dirname, '..', '..', 'data', 'champion-taunts.json')

let cached = null
let cachedMtime = 0

function loadTauntData(file = DEFAULT_FILE) {
  try {
    const stat = fs.statSync(file)
    if (cached && cached.file === file && cached.mtime === stat.mtimeMs) return cached.data
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
    const data = raw && raw.champions ? raw.champions : (raw || {})
    cached = { file, mtime: stat.mtimeMs, data }
    cachedMtime = stat.mtimeMs
    return data
  } catch {
    return cached && cached.file === file ? cached.data : {}
  }
}

function tauntEntry(data, championId) {
  const key = String(Number(championId) || 0)
  if (!data || !key || key === '0') return null
  return data[key] || null
}

function tauntLines(entry) {
  if (!entry || typeof entry !== 'object') return []
  for (const field of ['taunt', 'joke', 'laugh']) {
    const lines = Array.isArray(entry[field]) ? entry[field].map((line) => String(line || '').trim()).filter(Boolean) : []
    if (lines.length) return lines
  }
  return []
}

function pickTauntLine(championId, keyNumber = 1, data = loadTauntData()) {
  const entry = tauntEntry(data, championId)
  const lines = tauntLines(entry)
  if (!lines.length) return ''
  const index = Math.max(0, (Number(keyNumber) || 1) - 1) % lines.length
  return lines[index]
}

function tauntKeyOrdinal(vk) {
  const code = Number(vk)
  if (code >= 49 && code <= 53) return code - 48
  return 0
}

module.exports = {
  DEFAULT_FILE,
  loadTauntData,
  tauntEntry,
  tauntLines,
  pickTauntLine,
  tauntKeyOrdinal,
}
