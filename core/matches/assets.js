'use strict'

// LCU 静态游戏数据（英雄名 / 符文 / 召唤师技能 / 斗魂海克斯），供战绩面板渲染
// 图标与名称。图标一律走 lcu:// 资产协议（客户端本地文件，不依赖外网 CDN）。
// 客户端未连接或接口缺失时返回 null，渲染层据此降级（隐藏图标 / 显示 ID）。

const connection = require('../lcu/connection')
const { lcuRequest } = require('../lcu/api')

const TTL_MS = 24 * 60 * 60 * 1000
let cache = { at: 0, data: null, inflight: null }

// LCU 各接口返回的 iconPath 形态不一（/lol-game-data/...、相对路径、CDN URL），
// 统一归一为可直接 <img src> 的地址
function toIconUrl(iconPath) {
  if (!iconPath) return null
  let p = String(iconPath).replace(/\\/g, '/')
  if (/^(https?|data|blob):/i.test(p)) return p
  if (p.startsWith('/lol-game-data/')) return 'lcu://' + p.slice(1)
  if (p.startsWith('lol-game-data/')) return 'lcu://' + p
  if (p.startsWith('/')) p = p.slice(1)
  return 'lcu://lol-game-data/assets/v1/' + p
}

async function fetchJson(conn, request, requestPath) {
  try {
    const r = await request(conn, requestPath, { timeout: 8000 })
    return r && r.status === 200 ? r.json : null
  } catch {
    return null
  }
}

function pickId(obj, keys) {
  for (const key of keys) {
    const value = Number(obj && obj[key])
    if (Number.isFinite(value) && value > 0) return value
  }
  return null
}

async function buildAssets(conn, request) {
  const [championSummary, perks, perkStyles, spells, cherryAugments] = await Promise.all([
    fetchJson(conn, request, '/lol-game-data/assets/v1/champion-summary.json'),
    fetchJson(conn, request, '/lol-game-data/assets/v1/perks.json'),
    fetchJson(conn, request, '/lol-game-data/assets/v1/perkstyles.json'),
    fetchJson(conn, request, '/lol-game-data/assets/v1/summoner-spells.json'),
    fetchJson(conn, request, '/lol-game-data/assets/v1/cherry-augments.json')
  ])

  const champions = {}
  if (Array.isArray(championSummary)) {
    for (const entry of championSummary) {
      const id = pickId(entry, ['championId', 'id'])
      if (id == null || !entry.name) continue
      champions[id] = { name: String(entry.name), alias: entry.alias ? String(entry.alias) : '' }
    }
  }

  const perkMap = {}
  if (Array.isArray(perks)) {
    for (const entry of perks) {
      const id = pickId(entry, ['id', 'perkId'])
      if (id == null) continue
      perkMap[id] = { name: entry.name ? String(entry.name) : '', icon: toIconUrl(entry.iconPath) }
    }
  }

  const perkStyleMap = {}
  // /perkstyles.json 实际返回 { schemaVersion, styles: [...] }，兼容直接数组形态
  const styleList = Array.isArray(perkStyles)
    ? perkStyles
    : (perkStyles && Array.isArray(perkStyles.styles) ? perkStyles.styles : [])
  for (const entry of styleList) {
    const id = pickId(entry, ['id', 'styleId'])
    if (id == null) continue
    perkStyleMap[id] = { name: entry.name ? String(entry.name) : '', icon: toIconUrl(entry.iconPath) }
  }

  const spellMap = {}
  if (Array.isArray(spells)) {
    for (const entry of spells) {
      const id = pickId(entry, ['id', 'spellId', 'key'])
      if (id == null) continue
      spellMap[id] = { name: entry.name ? String(entry.name) : '', icon: toIconUrl(entry.iconPath) }
    }
  }

  const augmentMap = {}
  if (cherryAugments) {
    const list = Array.isArray(cherryAugments) ? cherryAugments : cherryAugments.augments
    if (Array.isArray(list)) {
      for (const entry of list) {
        const id = pickId(entry, ['id', 'augmentId'])
        if (id == null) continue
        augmentMap[id] = {
          name: entry.name ? String(entry.name) : (entry.nameTRA ? String(entry.nameTRA) : ''),
          icon: toIconUrl(entry.iconPath || entry.icon || entry.augmentSmallIconPath || entry.iconLarge || entry.iconSmall)
        }
      }
    }
  }

  return {
    fetchedAt: new Date().toISOString(),
    champions,
    perks: perkMap,
    perkStyles: perkStyleMap,
    spells: spellMap,
    augments: augmentMap
  }
}

async function getGameAssets({ force = false } = {}, dependencies = {}) {
  const request = dependencies.request || lcuRequest
  const getConnection = dependencies.getConnection || connection.discover
  if (!force && cache.data && Date.now() - cache.at < TTL_MS) return cache.data
  if (cache.inflight) return cache.inflight
  const job = (async () => {
    try {
      const conn = await getConnection({ force: false })
      if (!conn) return null
      const data = await buildAssets(conn, request)
      cache = { at: Date.now(), data, inflight: null }
      return data
    } catch {
      return null
    } finally {
      cache.inflight = null
    }
  })()
  cache.inflight = job
  return job
}

function clearGameAssets() {
  cache = { at: 0, data: null, inflight: null }
}

module.exports = { getGameAssets, clearGameAssets, toIconUrl }
