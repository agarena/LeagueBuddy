'use strict'

// 对局中经济估值：所有玩家装备价值 + 等级折算金币（装备价按 item-stats 的 gold，
// 等级价值按 item-gold-rates 属性汇率 × 英雄成长属性，成长数据来自 data/champion-growth.json）。

const fs = require('node:fs')
const path = require('node:path')
const { loadLiveCatalog, resolveChampion } = require('./live-client')

const DATA_DIR = path.join(__dirname, '..', '..', 'data')
let cachedData = null

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

function loadEconomyData(options = {}) {
  if (cachedData && !options.reload) return cachedData
  const itemStats = readJson(path.join(DATA_DIR, 'item-stats.json')) || {}
  const rates = readJson(path.join(DATA_DIR, 'item-gold-rates.json')) || {}
  const growthDoc = readJson(path.join(DATA_DIR, 'champion-growth.json')) || {}
  const items = new Map()
  for (const [idKey, item] of Object.entries(itemStats.items || {})) {
    const id = Number(idKey)
    if (!Number.isFinite(id)) continue
    items.set(id, {
      name: String((item && item.name) || ''),
      gold: Math.max(0, Number(item && item.gold) || 0),
    })
  }
  const growth = new Map()
  for (const [idKey, entry] of Object.entries(growthDoc.champions || {})) {
    const id = Number(idKey)
    const per = Number(entry && entry.goldPerLevel)
    if (!Number.isFinite(id) || !Number.isFinite(per)) continue
    growth.set(id, { name: String((entry && entry.name) || ''), goldPerLevel: per })
  }
  const fallbackGoldPerLevel = Number(growthDoc.fallbackGoldPerLevel) || 500
  cachedData = {
    items,
    growth,
    fallbackGoldPerLevel,
    rates: {
      ad: Number(rates.ad) || 35,
      ap: Number(rates.ap) || 20,
      armor: Number(rates.armor) || 20,
      mr: Number(rates.mr) || 20,
      hp: Number(rates.hp) || 2.6667,
    },
  }
  return cachedData
}

function roundGold(value) {
  return Math.max(0, Math.round(Number(value) || 0))
}

function itemGoldValue(itemId, count = 1, data = loadEconomyData()) {
  const id = Number(itemId) || 0
  const item = data.items.get(id)
  if (!item) return 0
  return roundGold(item.gold * Math.max(1, Number(count) || 1))
}

function levelGoldValue(championId, level, data = loadEconomyData()) {
  const lv = Math.max(1, Number(level) || 1)
  const id = Number(championId) || 0
  const growth = data.growth.get(id) || null
  const perLevel = growth ? growth.goldPerLevel : data.fallbackGoldPerLevel
  return roundGold((lv - 1) * perLevel)
}

function normalizeName(value) {
  return String(value || '').normalize('NFKC').trim().toLowerCase()
}

function resolveItemEntry(raw, data, catalog) {
  if (!raw || typeof raw !== 'object') return null
  let id = Number(raw.itemID ?? raw.itemId ?? raw.id) || 0
  const item = data.items.get(id) || null
  let canonicalId = item ? id : 0
  if (!canonicalId) {
    // 兼容客户端返回的别名/皮肤化 ID：借用 live-client 的 canonical 映射
    try {
      const resolved = require('./live-client').resolveItem(catalog, raw)
      if (resolved && resolved.canonical_item_id) canonicalId = Number(resolved.canonical_item_id) || 0
    } catch {
      canonicalId = 0
    }
  }
  const hit = data.items.get(canonicalId) || item
  if (!hit || canonicalId <= 0) return null
  const count = Math.max(1, Number(raw.count) || 1)
  return {
    itemId: canonicalId,
    name: hit.name,
    gold: roundGold(hit.gold * count),
    count,
    slot: raw.slot != null ? Number(raw.slot) : null,
  }
}

function resolveLiveEntry(rawPlayer, catalog, data) {
  if (!rawPlayer || typeof rawPlayer !== 'object') return null
  const rawItems = Array.isArray(rawPlayer.items) ? rawPlayer.items : []
  const items = rawItems.map((raw) => resolveItemEntry(raw, data, catalog)).filter(Boolean)
  const itemGold = roundGold(items.reduce((sum, item) => sum + item.gold, 0))
  const champion = resolveChampion(catalog, [rawPlayer.rawChampionName, rawPlayer.championName]) || null
  const championId = champion ? champion.id : 0
  const level = Math.max(1, Number(rawPlayer.level) || 1)
  const levelGold = levelGoldValue(championId, level, data)
  const scores = rawPlayer.scores && typeof rawPlayer.scores === 'object' ? rawPlayer.scores : null
  const kdaNumbers = scores
    ? [Number(scores.kills), Number(scores.deaths), Number(scores.assists)]
    : []
  const hasKda = kdaNumbers.length === 3 && kdaNumbers.every(Number.isFinite)
  return {
    puuid: String(rawPlayer.puuid || ''),
    summonerName: String(rawPlayer.summonerName || ''),
    riotId: String(rawPlayer.riotId || ''),
    riotIdGameName: String(rawPlayer.riotIdGameName || ''),
    team: String(rawPlayer.team || ''),
    championId,
    championName: (champion && champion.name) || String(rawPlayer.championName || ''),
    level,
    dead: rawPlayer.isDead === true,
    respawnTimer: Math.max(0, Number(rawPlayer.respawnTimer) || 0),
    kills: hasKda ? kdaNumbers[0] : null,
    deaths: hasKda ? kdaNumbers[1] : null,
    assists: hasKda ? kdaNumbers[2] : null,
    items,
    itemGold,
    levelGold,
    totalValue: itemGold + levelGold,
  }
}

function buildLiveEconomy(rawLive, catalog, options = {}) {
  const data = options.data || loadEconomyData()
  const cat = catalog || loadLiveCatalog()
  const rawPlayers = Array.isArray(rawLive && rawLive.allPlayers) ? rawLive.allPlayers : []
  const entries = rawPlayers.map((player) => resolveLiveEntry(player, cat, data)).filter(Boolean)
  return { entries, data }
}

function attachLiveEconomy(players, teams, rawLive, options = {}) {
  if (!Array.isArray(players) || !rawLive) return null
  const catalog = options.catalog || loadLiveCatalog()
  const { entries } = buildLiveEconomy(rawLive, catalog, options)
  if (!entries.length) return null
  const byPuuid = new Map()
  const byName = new Map()
  for (const entry of entries) {
    if (entry.puuid) byPuuid.set(entry.puuid, entry)
    for (const name of [entry.summonerName, entry.riotId, entry.riotIdGameName]) {
      const key = normalizeName(name)
      if (key && !byName.has(key)) byName.set(key, entry)
    }
  }
  let matched = 0
  for (const player of players) {
    let entry = player && player.puuid ? byPuuid.get(player.puuid) : null
    if (!entry && player) {
      for (const name of [player.name, player.displayName, player.gameName]) {
        const key = normalizeName(name)
        if (key && byName.has(key)) { entry = byName.get(key); break }
      }
    }
    if (!entry) continue
    matched += 1
    const championId = entry.championId || Number(player.championId) || 0
    const level = entry.level || 1
    const levelGold = entry.championId || !championId
      ? entry.levelGold
      : levelGoldValue(championId, level, options.data || loadEconomyData())
    const itemGold = entry.itemGold
    player.economy = {
      level,
      items: entry.items,
      itemGold,
      levelGold,
      totalValue: itemGold + levelGold,
      dead: entry.dead,
      respawnTimer: entry.respawnTimer,
    }
    player.liveDead = entry.dead
    player.respawnTimer = entry.respawnTimer
    if (entry.kills != null && entry.deaths != null && entry.assists != null) {
      player.liveKda = { kills: entry.kills, deaths: entry.deaths, assists: entry.assists }
    }
  }
  const teamValues = {}
  for (const team of Array.isArray(teams) ? teams : []) {
    let total = 0
    let known = 0
    for (const player of Array.isArray(team.players) ? team.players : []) {
      if (player && player.economy) {
        total += Number(player.economy.totalValue) || 0
        known += 1
      }
    }
    teamValues[team.key] = roundGold(total)
    team.economy = { totalValue: roundGold(total), players: known }
  }
  let allyValue = 0
  let enemyValue = 0
  for (const team of Array.isArray(teams) ? teams : []) {
    if (team.side === 'ally') allyValue += teamValues[team.key] || 0
    else if (team.side === 'enemy') enemyValue += teamValues[team.key] || 0
  }
  return {
    matched,
    byPuuid: entries,
    summary: {
      available: matched > 0,
      allyValue: roundGold(allyValue),
      enemyValue: roundGold(enemyValue),
      diff: roundGold(allyValue) - roundGold(enemyValue),
      teamValues,
      note: '装备价值按商店价累计、等级价值按成长属性折算；不含未花金币与其他 9 人总经济',
    },
  }
}

module.exports = {
  loadEconomyData,
  itemGoldValue,
  levelGoldValue,
  buildLiveEconomy,
  attachLiveEconomy,
}
