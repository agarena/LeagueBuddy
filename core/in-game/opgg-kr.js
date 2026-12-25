'use strict'

const fs = require('node:fs')
const path = require('node:path')
const https = require('node:https')

const REGION = 'kr'
const MODE_ENDPOINT = {
  ranked: 'ranked',
  aram: 'aram',
  aram_mayhem: 'aram_mayhem',
}
const MAYHEM_TIERS_URL = 'https://lol-api-champion.op.gg/api/contents/tiers?type=aram_mayhem'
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
const detailMemory = new Map()

// OP.GG 详情接口用位置代码（top/jungle/mid/adc/support），大乱斗固定为 none
const DETAIL_POSITION_BY_ROLE = {
  top: 'top',
  jungle: 'jungle',
  mid: 'mid',
  middle: 'mid',
  bottom: 'adc',
  bot: 'adc',
  adc: 'adc',
  utility: 'support',
  sup: 'support',
  support: 'support',
}
const ROLE_BY_DETAIL_POSITION = { top: 'top', jungle: 'jungle', mid: 'mid', adc: 'bottom', support: 'utility' }

function configure(options = {}) {
  if (options.dataDir) dataDir = options.dataDir
}

function cachePath(mode) {
  return path.join(dataDir, `opgg-kr-${mode}.json`)
}

function detailCachePath(mode, championId, position) {
  return path.join(dataDir, `opgg-kr-detail-${mode}-${championId}-${position}.json`)
}

function readDetailCache(mode, championId, position) {
  try {
    const parsed = JSON.parse(fs.readFileSync(detailCachePath(mode, championId, position), 'utf8').replace(/^\uFEFF/, ''))
    if (parsed && parsed.summary && Number(parsed.championId) === Number(championId)) return parsed
  } catch {
    /* ignore */
  }
  return null
}

function writeDetailCache(mode, championId, position, payload) {
  try {
    fs.mkdirSync(dataDir, { recursive: true })
    const file = detailCachePath(mode, championId, position)
    const tmp = `${file}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(payload), 'utf8')
    fs.renameSync(tmp, file)
  } catch {
    /* cache write failure is non-fatal */
  }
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
  const normalized = positions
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
    }))
  // 大乱斗榜单没有分路列表（positions: null），用整体平均数据合成一条 ARAM 位置，供速览展示
  const avg = entry.average_stats
  if (!normalized.length && avg && typeof avg === 'object' && Number(avg.play) > 0) {
    const tierData = avg.tier_data || {}
    normalized.push({
      role: 'ARAM',
      play: Number(avg.play) || 0,
      winRate: avg.win_rate == null ? null : Number(avg.win_rate) || 0,
      pickRate: avg.pick_rate == null ? null : Number(avg.pick_rate) || 0,
      roleRate: 1,
      tier: toTier(tierData.tier != null ? tierData.tier : avg.tier),
      rank: Number(tierData.rank != null ? tierData.rank : avg.rank) || 0,
      counters: [],
    })
  }
  return {
    championId: Number(entry.id),
    positions: normalized,
  }
}

function normalizeMayhemEntry(entry) {
  const championId = Number(entry && (entry.champion_id != null ? entry.champion_id : entry.id)) || 0
  if (!championId) return null
  return {
    championId,
    positions: [{
      role: 'ARAM_MAYHEM',
      play: 0,
      winRate: null,
      pickRate: null,
      roleRate: 1,
      tier: toTier(entry.tier),
      rank: Number(entry.rank) || 0,
      counters: [],
    }],
  }
}

async function fetchModeList(key, region, request) {
  if (key === 'aram_mayhem') {
    const json = await request(MAYHEM_TIERS_URL)
    const list = (Array.isArray(json && json.data) ? json.data : []).map(normalizeMayhemEntry).filter(Boolean)
    // 海克斯榜单只有梯队，补拉大乱斗平均数据带上胜率/登场率/场次
    try {
      const aram = await request(`https://lol-api-champion.op.gg/api/${region}/champions/aram?tier=all`)
      const byId = new Map((Array.isArray(aram && aram.data) ? aram.data : []).map((row) => [Number(row && row.id) || 0, row]))
      for (const item of list) {
        const avg = byId.get(item.championId) && byId.get(item.championId).average_stats
        if (!avg) continue
        const pos = item.positions[0]
        pos.play = Number(avg.play) || 0
        pos.winRate = avg.win_rate == null ? null : Number(avg.win_rate) || 0
        pos.pickRate = avg.pick_rate == null ? null : Number(avg.pick_rate) || 0
      }
    } catch {
      /* 补数据失败不影响梯队展示 */
    }
    return list
  }
  const json = await request(`https://lol-api-champion.op.gg/api/${region}/champions/${MODE_ENDPOINT[key]}`)
  return (Array.isArray(json && json.data) ? json.data : []).map(normalizeEntry).filter(Boolean)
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
    const list = await fetchModeList(key, region, request)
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

function round4(value) {
  const n = Number(value)
  return Number.isFinite(n) ? Math.round(n * 10000) / 10000 : 0
}

function normalizeBuildRow(row) {
  if (!row || typeof row !== 'object') return null
  const ids = (Array.isArray(row.ids) ? row.ids : []).map((id) => Number(id) || 0).filter((id) => id > 0)
  if (!ids.length) return null
  const play = Number(row.play) || 0
  const win = Number(row.win) || 0
  return { ids, play, win, winRate: play > 0 ? round4(win / play) : 0, pickRate: round4(row.pick_rate) }
}

function normalizeBuildRows(list, max = 4) {
  return (Array.isArray(list) ? list : []).map(normalizeBuildRow).filter(Boolean).slice(0, max)
}

function normalizeSpellRow(row) {
  if (!row || typeof row !== 'object') return null
  const ids = (Array.isArray(row.ids) ? row.ids : []).map((id) => Number(id) || 0).filter((id) => id > 0)
  if (!ids.length) return null
  const play = Number(row.play) || 0
  const win = Number(row.win) || 0
  return { ids, play, win, winRate: play > 0 ? round4(win / play) : 0, pickRate: round4(row.pick_rate) }
}

function normalizeRuneRow(row) {
  if (!row || typeof row !== 'object') return null
  const primaryRuneIds = (Array.isArray(row.primary_rune_ids) ? row.primary_rune_ids : []).map((id) => Number(id) || 0).filter(Boolean)
  const secondaryRuneIds = (Array.isArray(row.secondary_rune_ids) ? row.secondary_rune_ids : []).map((id) => Number(id) || 0).filter(Boolean)
  if (!primaryRuneIds.length && !Number(row.primary_page_id)) return null
  const play = Number(row.play) || 0
  const win = Number(row.win) || 0
  return {
    id: Number(row.id) || 0,
    primaryPageId: Number(row.primary_page_id) || 0,
    primaryRuneIds,
    secondaryPageId: Number(row.secondary_page_id) || 0,
    secondaryRuneIds,
    statModIds: (Array.isArray(row.stat_mod_ids) ? row.stat_mod_ids : []).map((id) => Number(id) || 0).filter(Boolean),
    play,
    win,
    winRate: play > 0 ? round4(win / play) : 0,
    pickRate: round4(row.pick_rate),
  }
}

function normalizeSkillRow(row, { withBuilds = false } = {}) {
  if (!row || typeof row !== 'object') return null
  const play = Number(row.play) || 0
  const win = Number(row.win) || 0
  const base = {
    play,
    win,
    winRate: play > 0 ? round4(win / play) : 0,
    pickRate: round4(row.pick_rate),
  }
  if (withBuilds) {
    const ids = (Array.isArray(row.ids) ? row.ids : []).map((id) => String(id || '').toUpperCase()).filter(Boolean)
    if (!ids.length) return null
    return { ...base, ids, builds: (Array.isArray(row.builds) ? row.builds : []).map((build) => normalizeSkillRow(build)).filter(Boolean).slice(0, 4) }
  }
  const order = (Array.isArray(row.order) ? row.order : []).map((code) => String(code || '').toUpperCase()).filter(Boolean)
  if (!order.length) return null
  return { ...base, order }
}

function normalizeChampionDetails(raw, extras = {}) {
  const payload = raw && typeof raw === 'object' ? raw : {}
  const data = payload.data && typeof payload.data === 'object' ? payload.data : payload
  const summaryRaw = data && typeof data.summary === 'object' && data.summary ? data.summary : null
  if (!summaryRaw) return null
  const positions = Array.isArray(summaryRaw.positions) ? summaryRaw.positions : []
  const wantedPosition = String(extras.position || '').toUpperCase()
  const positionEntry = positions.find((entry) => entry && String(entry.name || '').toUpperCase() === wantedPosition) || positions[0] || null
  const stats = (positionEntry && positionEntry.stats) || summaryRaw.average_stats || {}
  const tierData = stats.tier_data || {}
  const tierNum = Number(tierData.tier != null ? tierData.tier : stats.tier) || 0
  const rank = Number(tierData.rank != null ? tierData.rank : stats.rank) || 0
  const summary = {
    tier: tierNum ? `T${tierNum}` : '',
    tierNum,
    rank,
    winRate: round4(stats.win_rate),
    pickRate: round4(stats.pick_rate),
    banRate: stats.ban_rate == null ? null : round4(stats.ban_rate),
    kda: round4(stats.kda),
    play: Number(stats.play) || 0,
  }
  const rawCounters = (positionEntry && Array.isArray(positionEntry.counters) && positionEntry.counters.length)
    ? positionEntry.counters
    : (Array.isArray(data.counters) ? data.counters : [])
  const counters = rawCounters
    .map((row) => {
      const championId = Number(row && (row.champion_id != null ? row.champion_id : row.championId)) || 0
      if (!championId) return null
      const play = Number(row.play) || 0
      const win = Number(row.win) || 0
      return { championId, play, win, winRate: play > 0 ? round4(win / play) : 0 }
    })
    .filter(Boolean)
    .slice(0, 12)
  const itemRows = (key, max) => normalizeBuildRows(data[key], max)
  return {
    championId: Number(extras.championId) || Number(summaryRaw.id) || 0,
    mode: extras.mode || '',
    position: extras.position || (positionEntry ? String(positionEntry.name || '').toLowerCase() : ''),
    role: extras.role || '',
    version: String((payload.meta && payload.meta.version) || ''),
    fetchedAt: Number(extras.fetchedAt) || 0,
    summary,
    spells: (Array.isArray(data.summoner_spells) ? data.summoner_spells : []).map(normalizeSpellRow).filter(Boolean).slice(0, 5),
    runes: (Array.isArray(data.runes) ? data.runes : []).map(normalizeRuneRow).filter(Boolean).slice(0, 3),
    skills: (Array.isArray(data.skills) ? data.skills : []).map((row) => normalizeSkillRow(row)).filter(Boolean).slice(0, 5),
    skillMasteries: (Array.isArray(data.skill_masteries) ? data.skill_masteries : [])
      .map((row) => normalizeSkillRow(row, { withBuilds: true }))
      .filter(Boolean)
      .slice(0, 3),
    items: {
      starter: itemRows('starter_items', 4),
      boots: itemRows('boots', 4),
      core: itemRows('core_items', 4),
      last: itemRows('last_items', 4),
    },
    counters,
  }
}

async function resolveDetailPosition(championId, role, options = {}) {
  const request = options.requestJson || requestJson
  const region = options.region || REGION
  let roleKey = String(role || '').trim().toLowerCase()
  if (roleKey === 'bot' || roleKey === 'bottom') roleKey = 'adc'
  if (roleKey === 'sup' || roleKey === 'utility') roleKey = 'support'
  if (DETAIL_POSITION_BY_ROLE[roleKey]) {
    const position = DETAIL_POSITION_BY_ROLE[roleKey]
    return { position, role: ROLE_BY_DETAIL_POSITION[position] || roleKey }
  }
  try {
    const json = await request(`https://lol-api-champion.op.gg/api/${region}/champions/ranked`)
    const list = (Array.isArray(json && json.data) ? json.data : []).map(normalizeEntry).filter(Boolean)
    const entry = list.find((row) => row.championId === Number(championId))
    const positions = entry && Array.isArray(entry.positions)
      ? entry.positions.slice().sort((a, b) => (Number(b.roleRate) || 0) - (Number(a.roleRate) || 0) || (Number(b.play) || 0) - (Number(a.play) || 0))
      : []
    const topRole = positions[0] ? String(positions[0].role || '').toLowerCase() : ''
    const position = DETAIL_POSITION_BY_ROLE[topRole] || 'mid'
    return { position, role: ROLE_BY_DETAIL_POSITION[position] || 'mid' }
  } catch {
    return { position: 'mid', role: 'mid' }
  }
}

async function getChampionDetails(options = {}) {
  const championId = Number(options.championId) || 0
  if (!championId) {
    return {
      championId: 0, error: '缺少英雄编号', fetchedAt: 0, stale: true, summary: null, spells: [], runes: [], skills: [], skillMasteries: [],
      items: { starter: [], boots: [], core: [], last: [] }, counters: [], version: '',
    }
  }
  const mode = options.mode === 'ranked' ? 'ranked' : 'aram'
  const region = options.region || REGION
  const request = options.requestJson || requestJson
  const now = typeof options.now === 'function' ? options.now : Date.now
  const ttl = Number.isFinite(options.ttlMs) ? options.ttlMs : TTL_MS
  const force = !!options.force
  let position = 'none'
  let role = 'aram'
  if (mode === 'ranked') {
    const resolved = await resolveDetailPosition(championId, options.role, { requestJson: request, region })
    position = resolved.position
    role = resolved.role
  }
  const cacheKey = `${mode}|${championId}|${position}`
  const mem = detailMemory.get(cacheKey)
  if (!force && mem && now() - mem.fetchedAt < ttl) return { ...mem, stale: false }
  const cached = readDetailCache(mode, championId, position)
  if (!force && cached && now() - cached.fetchedAt < ttl) {
    detailMemory.set(cacheKey, cached)
    return { ...cached, stale: false }
  }
  try {
    const url = mode === 'aram'
      ? `https://lol-api-champion.op.gg/api/${region}/champions/aram/${championId}/none`
      : `https://lol-api-champion.op.gg/api/${region}/champions/ranked/${championId}/${position}`
    const json = await request(url)
    const normalized = normalizeChampionDetails(json, { championId, mode, position, role })
    if (!normalized) throw new Error('OP.GG 返回空详情')
    const payload = { ...normalized, region, fetchedAt: now(), stale: false, error: null }
    detailMemory.set(cacheKey, payload)
    writeDetailCache(mode, championId, position, payload)
    return payload
  } catch (error) {
    if (cached) {
      detailMemory.set(cacheKey, cached)
      return { ...cached, stale: true, error: error.message || String(error) }
    }
    return {
      championId, mode, position, role, region, fetchedAt: 0, version: '', stale: true, error: error.message || String(error),
      summary: null, spells: [], runes: [], skills: [], skillMasteries: [],
      items: { starter: [], boots: [], core: [], last: [] }, counters: [],
    }
  }
}

function clearMemory() {
  memory.clear()
  detailMemory.clear()
}

module.exports = {
  ROLE_LABELS,
  TTL_MS,
  DETAIL_POSITION_BY_ROLE,
  ROLE_BY_DETAIL_POSITION,
  configure,
  toTier,
  normalizeEntry,
  roleLabel,
  selectRoleRows,
  getModeData,
  getChampionEntry,
  normalizeChampionDetails,
  getChampionDetails,
  clearMemory,
}
