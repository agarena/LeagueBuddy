'use strict'

const fs = require('node:fs')
const path = require('node:path')
const https = require('node:https')

const REGION = 'kr'
const MODE_ENDPOINT = {
  ranked: 'ranked',
  aram: 'aram',
}
const TTL_MS = 12 * 60 * 60 * 1000
const ROLE_LABELS = {
  TOP: '上路',
  JUNGLE: '打野',
  MID: '中路',
  ADC: '下路',
  SUPPORT: '辅助',
}

let dataDir = path.join(require('node:os').tmpdir(), 'leaguebuddy-opgg')
const memory = new Map()

function configure(options = {}) {
  if (options.dataDir) dataDir = options.dataDir
}

function cachePath(mode) {
  return path.join(dataDir, `opgg-kr-${mode}.json`)
}

function readCache(mode) {
  try {
    const parsed = JSON.parse(fs.readFileSync(cachePath(mode), 'utf8').replace(/^\uFEFF/, ''))
    if (parsed && parsed.data && Array.isArray(parsed.list)) return parsed
  } catch {
    /* ignore */
  }
  return null
}

function writeCache(mode, payload) {
  try {
    fs.mkdirSync(dataDir, { recursive: true })
    const tmp = `${cachePath(mode)}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(payload), 'utf8')
    fs.renameSync(tmp, cachePath(mode))
  } catch {
    /* cache write failure is non-fatal */
  }
}

function requestJson(url, timeout = 15000) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        timeout,
        rejectUnauthorized: false,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120',
          Accept: 'application/json',
          Origin: 'https://op.gg',
          Referer: 'https://op.gg/lol/champions',
        },
      },
      (res) => {
        const chunks = []
        res.on('data', (chunk) => chunks.push(chunk))
        res.on('end', () => {
          if (res.statusCode !== 200) {
            reject(new Error(`OP.GG HTTP ${res.statusCode}`))
            return
          }
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
          } catch (error) {
            reject(error)
          }
        })
      }
    )
    req.on('timeout', () => req.destroy(new Error('OP.GG timeout')))
    req.on('error', reject)
  })
}

function toTier(value) {
  if (value == null || value === '') return ''
  const text = String(value).trim().toUpperCase()
  if (!text) return ''
  return text.startsWith('T') ? text : `T${text}`
}

function normalizeEntry(entry) {
  if (!entry || !Number.isFinite(Number(entry.id))) return null
  const positions = Array.isArray(entry.positions) ? entry.positions : []
  return {
    championId: Number(entry.id),
    positions: positions
      .filter((p) => p && p.stats)
      .map((p) => ({
        role: String(p.name || '').toUpperCase(),
        play: Number(p.stats.play) || 0,
        winRate: Number(p.stats.win_rate) || 0,
        pickRate: Number(p.stats.pick_rate) || 0,
        roleRate: Number(p.stats.role_rate) || 0,
        tier: toTier(p.stats.tier_data && p.stats.tier_data.tier),
        counters: (Array.isArray(p.counters) ? p.counters : [])
          .map((c) => ({
            championId: Number(c && c.champion_id),
            play: Number(c && c.play) || 0,
            win: Number(c && c.win) || 0,
          }))
          .filter((c) => c.championId > 0),
      })),
  }
}

function roleLabel(role) {
  return ROLE_LABELS[String(role || '').toUpperCase()] || String(role || '')
}

function selectRoleRows(entry, { minRoleRate = 0.15, minPlay = 500, maxRoles = 2 } = {}) {
  if (!entry || !Array.isArray(entry.positions) || !entry.positions.length) return []
  const sorted = [...entry.positions].sort((a, b) => b.roleRate - a.roleRate || b.play - a.play)
  const out = []
  for (const row of sorted) {
    if (row.play <= 0 || !row.role) continue
    const qualifies = row.roleRate >= minRoleRate && row.play >= minPlay
    if (out.length === 0) {
      out.push(row)
      continue
    }
    if (qualifies && out.length < maxRoles) out.push(row)
  }
  return out.slice(0, maxRoles)
}

async function getModeData(mode = 'ranked', options = {}) {
  const key = MODE_ENDPOINT[mode] ? mode : 'ranked'
  const region = options.region || REGION
  const request = options.requestJson || requestJson
  const now = typeof options.now === 'function' ? options.now : Date.now
  const ttl = Number.isFinite(options.ttlMs) ? options.ttlMs : TTL_MS
  const force = !!options.force
  const mem = memory.get(key)
  if (!force && mem && now() - mem.fetchedAt < ttl) return { ...mem, stale: false }
  const cached = readCache(key)
  if (!force && cached && now() - cached.fetchedAt < ttl) {
    memory.set(key, cached)
    return { ...cached, stale: false }
  }
  try {
    const json = await request(`https://lol-api-champion.op.gg/api/${region}/champions/${MODE_ENDPOINT[key]}`)
    const list = (Array.isArray(json && json.data) ? json.data : [])
      .map(normalizeEntry)
      .filter(Boolean)
    if (!list.length) throw new Error('OP.GG 返回空数据')
    const payload = {
      region,
      mode: key,
      fetchedAt: now(),
      list,
      data: Object.fromEntries(list.map((item) => [item.championId, item])),
    }
    memory.set(key, payload)
    writeCache(key, payload)
    return { ...payload, stale: false }
  } catch (error) {
    if (cached) {
      memory.set(key, cached)
      return { ...cached, stale: true, error: error.message || String(error) }
    }
    return { region, mode: key, fetchedAt: 0, list: [], data: {}, stale: true, error: error.message || String(error) }
  }
}

async function getChampionEntry(championId, mode = 'ranked', options = {}) {
  const data = await getModeData(mode, options)
  const entry = data.data[Number(championId)] || null
  return {
    entry,
    fetchedAt: data.fetchedAt,
    stale: !!data.stale,
    error: data.error || null,
  }
}

function clearMemory() {
  memory.clear()
}

module.exports = {
  ROLE_LABELS,
  TTL_MS,
  configure,
  toTier,
  normalizeEntry,
  roleLabel,
  selectRoleRows,
  getModeData,
  getChampionEntry,
  clearMemory,
}
