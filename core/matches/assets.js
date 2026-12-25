'use strict'

// LCU 静态游戏数据（英雄名 / 符文 / 召唤师技能 / 斗魂海克斯 / 装备），供战绩面板渲染
// 图标与名称。图标一律走 lcu:// 资产协议（客户端本地文件，不依赖外网 CDN）。
// 连接成功后写入本地磁盘缓存（assets.json + icons/），客户端未开或重启后仍可用。

const fs = require('node:fs')
const path = require('node:path')

const connection = require('../lcu/connection')
const { lcuRequest } = require('../lcu/api')
const { isClassicChampion, filterChampions } = require('../lcu/filters')
const releaseDb = require('../release')

let augmentTips = {}
try {
  augmentTips = require('../../data/augment-tooltips.json').augments || {}
} catch {
  augmentTips = {}
}

const TTL_MS = 24 * 60 * 60 * 1000
let cache = { at: 0, data: null, inflight: null }
let diskCacheDir = ''

function configure({ cacheDir } = {}) {
  if (cacheDir != null) diskCacheDir = cacheDir
}

function metaFile() {
  return diskCacheDir ? path.join(diskCacheDir, 'assets.json') : ''
}

function readDiskCache() {
  const file = metaFile()
  if (!file) return null
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (!raw || typeof raw !== 'object' || !raw.champions) return null
    return raw
  } catch {
    return null
  }
}

function writeDiskCache(data) {
  const file = metaFile()
  if (!file) return
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(data), 'utf8')
    fs.renameSync(tmp, file)
  } catch {
    /* 写缓存失败不影响本次返回 */
  }
}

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

async function fetchJson(conn, request, requestPath, timeout = 8000) {
  try {
    const r = await request(conn, requestPath, { timeout })
    return r && r.status === 200 ? r.json : null
  } catch {
    return null
  }
}

function normalizeAugmentRarity(value) {
  if (typeof value === 'string' && value.startsWith('k')) return value
  const num = Number(value)
  if (num === 4) return 'kGold'
  if (num === 8) return 'kPrismatic'
  return 'kSilver'
}

function pickId(obj, keys) {
  for (const key of keys) {
    const value = Number(obj && obj[key])
    if (Number.isFinite(value) && value > 0) return value
  }
  return null
}

async function buildAssets(conn, request) {
  const [championSummary, skins, perks, perkStyles, spells, cherryAugments, items] = await Promise.all([
    fetchJson(conn, request, '/lol-game-data/assets/v1/champion-summary.json'),
    fetchJson(conn, request, '/lol-game-data/assets/v1/skins.json', 20000),
    fetchJson(conn, request, '/lol-game-data/assets/v1/perks.json'),
    fetchJson(conn, request, '/lol-game-data/assets/v1/perkstyles.json'),
    fetchJson(conn, request, '/lol-game-data/assets/v1/summoner-spells.json'),
    fetchJson(conn, request, '/lol-game-data/assets/v1/cherry-augments.json'),
    fetchJson(conn, request, '/lol-game-data/assets/v1/items.json')
  ])

  const champions = {}
  if (Array.isArray(championSummary)) {
    // champion-summary 会带上经典/Jade 变体（如 60105、alias 以 Jade_ 开头），
    // 它们在英雄池里与正常英雄同名，导致大量重复；复用藏品侧的经典判定做源头过滤，
    // 并按名称去重（filterChampions 保留较小 id，即正常英雄）。
    const candidates = []
    for (const entry of championSummary) {
      const id = pickId(entry, ['championId', 'id'])
      if (id == null || !entry.name) continue
      const candidate = {
        id,
        name: String(entry.name),
        alias: entry.alias ? String(entry.alias) : '',
        relatedPrimeItemId: entry.relatedPrimeItemId,
        relatedPrimeContentId: entry.relatedPrimeContentId
      }
      if (isClassicChampion(candidate)) continue
      candidates.push(candidate)
    }
    const { list } = filterChampions(candidates)
    for (const entry of list) {
      champions[entry.id] = { name: entry.name, alias: entry.alias }
    }
  }

  // 每个英雄取最新发布的皮肤（按 data/skin-release.json 的上线日期；缺日期时用皮肤编号兜底），
  // 供客户端背景/卡背展示——拿不到用户实际使用的皮肤，固定展示最新皮肤。
  const latestSkins = {}
  if (skins && typeof skins === 'object') {
    const skinList = Array.isArray(skins) ? skins : Object.values(skins)
    for (const entry of skinList) {
      if (!entry) continue
      const skinId = Number(entry.id)
      if (!Number.isFinite(skinId) || skinId <= 0 || skinId % 1000 === 0 || entry.isBase) continue
      const championId = Math.floor(skinId / 1000)
      if (!champions[championId]) continue
      const release = releaseDb.getRelease(skinId)
      const releaseAt = Number(release && release.releaseAt) || 0
      const current = latestSkins[championId]
      if (!current || releaseAt > current.releaseAt || (releaseAt === current.releaseAt && skinId > current.id)) {
        const splash = toIconUrl(entry.uncenteredSplashPath || entry.centeredSplashPath || entry.splashPath)
          || `lcu://lol-game-data/assets/v1/champion-splashes/${championId}/${skinId}.jpg`
        latestSkins[championId] = {
          id: skinId,
          name: entry.name ? String(entry.name) : '',
          releaseAt,
          splash
        }
      }
    }
  }
  for (const id of Object.keys(latestSkins)) {
    if (champions[id]) champions[id].latestSkin = latestSkins[id]
  }

  const perkMap = {}
  if (Array.isArray(perks)) {
    for (const entry of perks) {
      const id = pickId(entry, ['id', 'perkId'])
      if (id == null) continue
      perkMap[id] = {
        name: entry.name ? String(entry.name) : '',
        icon: toIconUrl(entry.iconPath),
        longDescriptionHtml: entry.longDesc ? String(entry.longDesc) : '',
        endOfGameStatDescriptions: Array.isArray(entry.endOfGameStatDescs) ? entry.endOfGameStatDescs.map((line) => String(line)) : []
      }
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
    perkStyleMap[id] = { name: entry.name ? String(entry.name) : '', icon: toIconUrl(entry.iconPath), tooltip: entry.tooltip ? String(entry.tooltip) : '' }
  }

  const spellMap = {}
  if (Array.isArray(spells)) {
    for (const entry of spells) {
      const id = pickId(entry, ['id', 'spellId', 'key'])
      if (id == null) continue
      spellMap[id] = {
        name: entry.name ? String(entry.name) : '',
        icon: toIconUrl(entry.iconPath),
        description: entry.description ? String(entry.description) : '',
        cooldown: Number(entry.cooldown) || 0,
        summonerLevel: Number(entry.summonerLevel) || 0
      }
    }
  }

  const augmentMap = {}
  if (cherryAugments) {
    const list = Array.isArray(cherryAugments) ? cherryAugments : cherryAugments.augments
    if (Array.isArray(list)) {
      for (const entry of list) {
        const id = pickId(entry, ['id', 'augmentId'])
        if (id == null) continue
        const extra = augmentTips[id] || null
        augmentMap[id] = {
          name: entry.name ? String(entry.name) : (entry.nameTRA ? String(entry.nameTRA) : (extra?.name || '')),
          icon: toIconUrl(entry.iconPath || entry.icon || entry.augmentSmallIconPath || entry.iconLarge || entry.iconSmall) || extra?.icon || null,
          rarity: normalizeAugmentRarity(entry.rarity || extra?.rarity),
          tooltipHtml: entry.description ? String(entry.description) : (extra?.tooltip || entry.tooltip || '')
        }
      }
    }
  }
  for (const [key, extra] of Object.entries(augmentTips)) {
    const id = Number(key)
    if (!Number.isFinite(id) || id <= 0 || augmentMap[id]) continue
    augmentMap[id] = {
      name: extra.name || '',
      icon: extra.icon || null,
      rarity: normalizeAugmentRarity(extra.rarity),
      tooltipHtml: extra.tooltip || ''
    }
  }

  const itemMap = {}
  if (Array.isArray(items)) {
    for (const entry of items) {
      const id = Number(entry && entry.id)
      if (!Number.isFinite(id) || id <= 0) continue
      itemMap[id] = {
        name: entry.name ? String(entry.name) : '',
        icon: toIconUrl(entry.iconPath),
        descriptionHtml: entry.description ? String(entry.description) : '',
        price: Number(entry.price) || 0,
        totalPrice: Number(entry.total) || Number(entry.price) || 0,
        from: Array.isArray(entry.from) ? entry.from.map((v) => Number(v)).filter((v) => v > 0) : [],
        to: Array.isArray(entry.to) ? entry.to.map((v) => Number(v)).filter((v) => v > 0) : []
      }
    }
  }

  return {
    fetchedAt: new Date().toISOString(),
    champions,
    perks: perkMap,
    perkStyles: perkStyleMap,
    spells: spellMap,
    augments: augmentMap,
    items: itemMap
  }
}

function applyAugmentTips(data) {
  if (!data) return data
  if (!data.augments) data.augments = {}
  for (const [key, extra] of Object.entries(augmentTips)) {
    const id = Number(key)
    if (!Number.isFinite(id) || id <= 0) continue
    const cur = data.augments[id]
    if (!cur) {
      data.augments[id] = {
        name: extra.name || '',
        icon: extra.icon || null,
        rarity: normalizeAugmentRarity(extra.rarity),
        tooltipHtml: extra.tooltip || ''
      }
    } else if (!cur.tooltipHtml && extra.tooltip) {
      cur.tooltipHtml = extra.tooltip
      if (!cur.name && extra.name) cur.name = extra.name
    }
  }
  return data
}

async function getGameAssets({ force = false } = {}, dependencies = {}) {
  const request = dependencies.request || lcuRequest
  const getConnection = dependencies.getConnection || connection.discover
  if (!force && cache.data && Date.now() - cache.at < TTL_MS) return cache.data
  if (cache.inflight) return cache.inflight
  const job = (async () => {
    try {
      const conn = await getConnection({ force: false })
      if (conn) {
        const data = applyAugmentTips(await buildAssets(conn, request))
        if (data && (Object.keys(data.champions).length > 0 || Object.keys(data.items || {}).length > 0)) {
          cache = { at: Date.now(), data, inflight: null }
          writeDiskCache(data)
          return data
        }
      }
    } catch {
      /* 连接/请求失败时回退磁盘缓存 */
    }
    // 客户端未开或请求失败：回退本地磁盘缓存（不限制新鲜度）
    const disk = readDiskCache()
    if (disk) {
      applyAugmentTips(disk)
      cache = { at: Date.now(), data: disk, inflight: null }
      return disk
    }
    return null
  })().finally(() => { cache.inflight = null })
  cache.inflight = job
  return job
}

function clearGameAssets() {
  cache = { at: 0, data: null, inflight: null }
}

module.exports = { getGameAssets, clearGameAssets, toIconUrl, configure }
