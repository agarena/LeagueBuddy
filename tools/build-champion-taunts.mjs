import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const NAMES_FILE = path.join(ROOT, 'data', 'champion-names.json')
const OUT_FILE = path.join(ROOT, 'data', 'champion-taunts.json')
const API = 'https://api.buguoguo.cn/lol-voice/v1/champions'
const CONCURRENCY = 2

const names = JSON.parse(fs.readFileSync(NAMES_FILE, 'utf8')).names || {}
const ids = Object.keys(names).map(Number).filter((id) => Number.isInteger(id) && id > 0).sort((a, b) => a - b)

async function fetchJson(url, attempt = 0) {
  try {
    const response = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(20000) })
    if (response.status === 429) throw Object.assign(new Error('HTTP 429'), { limited: true })
    if (!response.ok) throw new Error('HTTP ' + response.status)
    return await response.json()
  } catch (error) {
    if (attempt < 4) {
      const wait = error.limited ? 3000 * (attempt + 1) : 800 * (attempt + 1)
      await new Promise((resolve) => setTimeout(resolve, wait))
      return fetchJson(url, attempt + 1)
    }
    throw error
  }
}

function collectLines(events, transcript, matcher) {
  const lines = []
  for (const [key, event] of Object.entries(events || {})) {
    if (!event || !matcher(String(event.name || ''), key)) continue
    for (const voiceId of Array.isArray(event.voices) ? event.voices : []) {
      const text = transcript && transcript[voiceId] && transcript[voiceId].text
      const clean = String(text || '').replace(/\s+/g, ' ').trim()
      if (clean && !clean.startsWith('♫') && !lines.includes(clean)) lines.push(clean)
    }
  }
  return lines
}

async function fetchChampion(id) {
  const data = await fetchJson(`${API}/${id}/000?GameVersion=latest`)
  const body = data && data.body
  if (!body || !body.events) return null
  return {
    taunt: collectLines(body.events, body.transcript, (name) => name === '嘲讽' || name === '嘲讽：'),
    joke: collectLines(body.events, body.transcript, (name) => name === '玩笑'),
    laugh: collectLines(body.events, body.transcript, (name) => name === '大笑'),
  }
}

const existing = fs.existsSync(OUT_FILE) ? JSON.parse(fs.readFileSync(OUT_FILE, 'utf8')) : null
const champions = { ...((existing && existing.champions) || {}) }
let aliasById = {}
try {
  const list = await fetchJson('https://api.buguoguo.cn/lol-champions/v1/champions')
  for (const row of (list && list.body) || []) {
    if (row && row.id && row.alias) aliasById[String(row.id)] = String(row.alias)
  }
} catch (error) {
  console.log('champion alias fetch failed:', error.message)
}
const force = process.argv.includes('--force')
const pending = force ? ids : ids.filter((id) => !(champions[String(id)] && champions[String(id)].taunt && champions[String(id)].taunt.length))
const failed = []
let cursor = 0
async function worker() {
  while (cursor < pending.length) {
    const id = pending[cursor]
    cursor += 1
    try {
      const entry = await fetchChampion(id)
      if (entry && entry.taunt.length) {
        champions[String(id)] = { name: names[String(id)] || '', alias: aliasById[String(id)] || undefined, ...entry }
      } else if (entry) {
        champions[String(id)] = { name: names[String(id)] || '', alias: aliasById[String(id)] || undefined, ...entry }
        failed.push(`${id}:无嘲讽台词`)
      } else {
        failed.push(`${id}:无语音数据`)
      }
    } catch (error) {
      failed.push(`${id}:${error.message}`)
    }
    if (cursor % 25 === 0) console.log(`fetched ${cursor}/${pending.length}`)
  }
}

await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()))
for (const id of Object.keys(champions)) {
  if (aliasById[id] && !champions[id].alias) champions[id].alias = aliasById[id]
}
const payload = {
  source: 'https://voice.buguoguo.cn/#/voice (api.buguoguo.cn lol-voice v1)',
  fetchedAt: new Date().toISOString(),
  champions,
}
fs.writeFileSync(OUT_FILE, JSON.stringify(payload, null, 2) + '\n', 'utf8')
console.log(`wrote ${Object.keys(champions).length}/${ids.length} champions to ${OUT_FILE}`)
if (failed.length) console.log('warnings:', failed.slice(0, 20).join(', '))
