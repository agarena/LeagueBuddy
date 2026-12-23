'use strict'

// 战绩页按 ID 搜索：精确（名字#标签，LCU）、模糊（纯名字，Riot Client 别名查询）、PUUID。
// 对齐 LeagueAkari 的搜索分类与调用顺序（MIT，见 THIRD_PARTY_NOTICES.md）。

const https = require('node:https')
const connection = require('../lcu/connection')
const { lcuRequest } = require('../lcu/api')
const matchStore = require('./store')

const PUUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/
const INVISIBLE_RE = /[\u0000-\u001F\u007F-\u009F\u200B-\u200D\uFEFF\u2060-\u2069\u202A-\u202E\uFFF9-\uFFFB]/g
const DEFAULT_LIMIT = 30

function cleanQuery(value) {
  return String(value == null ? '' : value).replace(INVISIBLE_RE, '').trim()
}

function classifyPlayerQuery(value) {
  const query = cleanQuery(value)
  if (!query) return { type: 'invalid', query, reason: '请输入玩家 ID' }
  if (PUUID_RE.test(query)) return { type: 'puuid', query, puuid: query }
  const hash = query.lastIndexOf('#')
  if (hash >= 0) {
    const gameName = query.slice(0, hash).trim()
    const tagLine = query.slice(hash + 1).trim()
    if (!gameName || !tagLine) return { type: 'invalid', query, reason: '精确搜索格式应为 名字#标签' }
    return { type: 'exact', query, gameName, tagLine }
  }
  if (/\s/.test(query) && !query.replace(/\s+/g, '')) return { type: 'invalid', query, reason: '请输入玩家 ID' }
  return { type: 'fuzzy', query, gameName: query }
}

function pickSummoner(json, fallbackPuuid) {
  if (!json || typeof json !== 'object') return null
  const gameName = String(json.gameName || json.displayName || '').trim()
  const tagLine = String(json.tagLine || '').trim()
  const puuid = String(json.puuid || fallbackPuuid || '').trim()
  if (!puuid || (!gameName && !tagLine)) return null
  return {
    puuid,
    gameName,
    tagLine,
    profileIconId: Number(json.profileIconId) || 0,
    level: Number(json.summonerLevel) || null,
    privacy: json.privacy || '',
  }
}

function requestRiotAliases(conn, gameName, options = {}) {
  const port = Number(options.riotClientPort || conn.riotClientPort) || 0
  const token = options.riotClientAuthToken || conn.riotClientAuthToken || ''
  if (!port || !token) return Promise.resolve(null)
  const timeout = Number(options.timeout) || 4000
  const pathname = `/player-account/aliases/v1/lookup?gameName=${encodeURIComponent(gameName)}`
  return new Promise((resolve) => {
    let settled = false
    const finish = (value) => {
      if (settled) return
      settled = true
      resolve(value)
    }
    let req = null
    try {
      req = https.request(
        {
          host: '127.0.0.1',
          port,
          path: pathname,
          method: 'GET',
          rejectUnauthorized: false,
          timeout,
          headers: {
            Authorization: 'Basic ' + Buffer.from(`riot:${token}`, 'utf8').toString('base64'),
            Accept: 'application/json',
          },
        },
        (res) => {
          const chunks = []
          res.on('data', (chunk) => chunks.push(chunk))
          res.on('end', () => {
            if (res.statusCode !== 200) return finish(null)
            try {
              const json = JSON.parse(Buffer.concat(chunks).toString('utf8'))
              finish(Array.isArray(json) ? json : null)
            } catch {
              finish(null)
            }
          })
          res.on('error', () => finish(null))
        }
      )
    } catch {
      finish(null)
      return
    }
    req.on('timeout', () => {
      try { req.destroy(new Error('timeout')) } catch { /* ignore */ }
      finish(null)
    })
    req.on('error', () => finish(null))
    req.end()
  })
}

async function requestLcuJson(request, conn, apiPath, timeout = 5000) {
  try {
    const res = await request(conn, apiPath, { timeout })
    if (!res || res.status !== 200) return null
    return res.json || null
  } catch {
    return null
  }
}

function localFuzzyFallback(query, limit) {
  const needle = cleanQuery(query).toLowerCase()
  if (!needle) return []
  let store = null
  try {
    store = matchStore.loadLatestStore().store
  } catch {
    store = null
  }
  if (!store) return []
  const seen = new Set()
  const rows = []
  for (const participants of Object.values(store.participants || {})) {
    for (const p of Array.isArray(participants) ? participants : []) {
      if (!p || !p.puuid || seen.has(p.puuid)) continue
      const name = String(p.gameName || '').toLowerCase()
      const tag = String(p.tagLine || '').toLowerCase()
      if (!name && !tag) continue
      if (!name.includes(needle) && !`${name}#${tag}`.includes(needle)) continue
      seen.add(p.puuid)
      rows.push({
        puuid: p.puuid,
        gameName: p.gameName || '',
        tagLine: p.tagLine || '',
        profileIconId: Number(p.profileIconId) || 0,
        level: Number(p.summonerLevel) || null,
        privacy: '',
      })
      if (rows.length >= limit) return rows
    }
  }
  return rows
}

async function searchPlayers(options = {}, dependencies = {}) {
  const info = classifyPlayerQuery(options.query)
  if (info.type === 'invalid') {
    throw Object.assign(new Error(info.reason || '搜索内容无效'), { code: 'BAD_QUERY' })
  }
  const limit = Math.max(1, Math.min(100, Number(options.limit) || DEFAULT_LIMIT))
  const getConnection = dependencies.getConnection || (() => connection.discover({ force: false }))
  const request = dependencies.request || lcuRequest
  const restrictConnection = dependencies.requireConnection !== false
  let conn = null
  try {
    conn = await getConnection()
  } catch {
    conn = null
  }
  if (!conn && restrictConnection) {
    throw Object.assign(new Error('未检测到客户端，无法搜索玩家'), { code: 'NO_CLIENT' })
  }

  if (info.type === 'puuid') {
    if (!conn) throw Object.assign(new Error('未检测到客户端，无法搜索玩家'), { code: 'NO_CLIENT' })
    const json = await requestLcuJson(request, conn, `/lol-summoner/v2/summoners/puuid/${encodeURIComponent(info.puuid)}`)
    const found = pickSummoner(json, info.puuid)
    return { query: info.query, type: 'puuid', results: found ? [found] : [] }
  }

  if (info.type === 'exact') {
    if (!conn) throw Object.assign(new Error('未检测到客户端，无法搜索玩家'), { code: 'NO_CLIENT' })
    const json = await requestLcuJson(
      request,
      conn,
      `/lol-summoner/v1/summoners?name=${encodeURIComponent(`${info.gameName}#${info.tagLine}`)}`
    )
    const found = pickSummoner(json)
    return { query: info.query, type: 'exact', results: found ? [found] : [] }
  }

  const aliases = conn
    ? await (dependencies.requestRiotAliases || requestRiotAliases)(conn, info.gameName, options)
    : null
  if (!aliases) {
    const results = localFuzzyFallback(info.query, limit)
    return {
      query: info.query,
      type: 'fuzzy',
      results,
      fallback: true,
      note: '未能连接 Riot Client 做模糊搜索，已改在本机已知玩家中查找',
    }
  }
  const unique = []
  const seen = new Set()
  for (const row of aliases) {
    const puuid = row && row.puuid ? String(row.puuid) : ''
    if (!puuid || seen.has(puuid)) continue
    seen.add(puuid)
    const alias = row.alias || row
    unique.push({
      puuid,
      gameName: String(alias.game_name || alias.gameName || '').trim(),
      tagLine: String(alias.tag_line || alias.tagLine || '').trim(),
    })
    if (unique.length >= limit) break
  }
  const results = await Promise.all(unique.map(async (item) => {
    const json = conn
      ? await requestLcuJson(request, conn, `/lol-summoner/v2/summoners/puuid/${encodeURIComponent(item.puuid)}`, 4000)
      : null
    const picked = pickSummoner(json, item.puuid)
    return {
      puuid: item.puuid,
      gameName: (picked && picked.gameName) || item.gameName,
      tagLine: (picked && picked.tagLine) || item.tagLine,
      profileIconId: (picked && picked.profileIconId) || 0,
      level: picked ? picked.level : null,
      privacy: picked ? picked.privacy : '',
    }
  }))
  return { query: info.query, type: 'fuzzy', results, capped: aliases.length > unique.length }
}

module.exports = {
  PUUID_RE,
  DEFAULT_LIMIT,
  cleanQuery,
  classifyPlayerQuery,
  pickSummoner,
  requestRiotAliases,
  searchPlayers,
}
