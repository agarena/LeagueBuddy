'use strict'

const fs = require('node:fs')
const path = require('node:path')

const DATA_DIR = path.resolve(__dirname, '..', '..', 'data')
const DEFAULT_RATES = Object.freeze({ ad: 35, ap: 20, armor: 20, mr: 20, hp: 8 / 3 })
const SKIP_TAGS = new Set(['Trinket', 'Consumable'])

let cachedStats = null
let cachedRates = null

function loadItemStats(options = {}) {
  if (options.itemStats) return options.itemStats
  if (cachedStats) return cachedStats
  try {
    const doc = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'item-stats.json'), 'utf8'))
    cachedStats = doc.items || {}
  } catch {
    cachedStats = {}
  }
  return cachedStats
}

function loadGoldRates(options = {}) {
  if (options.rates) return { ...DEFAULT_RATES, ...options.rates }
  if (cachedRates) return cachedRates
  try {
    const doc = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'item-gold-rates.json'), 'utf8'))
    cachedRates = { ...DEFAULT_RATES, ...doc }
  } catch {
    cachedRates = { ...DEFAULT_RATES }
  }
  return cachedRates
}

function shouldSkipItem(item) {
  if (!item) return true
  const tags = Array.isArray(item.tags) ? item.tags : []
  return tags.some((tag) => SKIP_TAGS.has(tag))
}

function itemScores(itemId, itemStats, rates) {
  const item = itemStats && itemStats[String(itemId)]
  if (!item || shouldSkipItem(item)) return { ad: 0, ap: 0, tank: 0, total: 0 }
  const ad = (Number(item.ad) || 0) * rates.ad
  const ap = (Number(item.ap) || 0) * rates.ap
  const tank = (Number(item.armor) || 0) * rates.armor + (Number(item.mr) || 0) * rates.mr + (Number(item.hp) || 0) * rates.hp
  return { ad, ap, tank, total: ad + ap + tank }
}

function roundToHundred(values) {
  const sum = values.reduce((a, b) => a + b, 0)
  if (!(sum > 0)) return [0, 0, 0]
  const raw = values.map((value) => (value / sum) * 100)
  const floors = raw.map((value) => Math.floor(value))
  let remain = 100 - floors.reduce((a, b) => a + b, 0)
  const order = raw
    .map((value, index) => ({ index, frac: value - Math.floor(value) }))
    .sort((a, b) => b.frac - a.frac || a.index - b.index)
  for (let i = 0; i < order.length && remain > 0; i += 1, remain -= 1) floors[order[i].index] += 1
  return floors
}

function scoreGameItems(itemIds, options = {}) {
  const itemStats = loadItemStats(options)
  const rates = loadGoldRates(options)
  let ad = 0
  let ap = 0
  let tank = 0
  for (const rawId of itemIds || []) {
    const id = Number(rawId)
    if (!Number.isFinite(id) || id <= 0) continue
    const score = itemScores(id, itemStats, rates)
    ad += score.ad
    ap += score.ap
    tank += score.tank
  }
  const total = ad + ap + tank
  return {
    ad,
    ap,
    tank,
    total,
    ratios: total > 0
      ? { ad: ad / total, ap: ap / total, tank: tank / total }
      : { ad: 0, ap: 0, tank: 0 },
  }
}

function computeBuildTendency(gamesItems, options = {}) {
  const perGame = []
  for (const items of gamesItems || []) {
    if (!Array.isArray(items)) continue
    const score = scoreGameItems(items, options)
    if (score.total > 0) perGame.push(score)
  }
  if (!perGame.length) {
    return { ad: 0, ap: 0, tank: 0, samples: 0, empty: true, avgScores: { ad: 0, ap: 0, tank: 0 } }
  }
  const avgAd = perGame.reduce((sum, row) => sum + row.ratios.ad, 0) / perGame.length
  const avgAp = perGame.reduce((sum, row) => sum + row.ratios.ap, 0) / perGame.length
  const avgTank = perGame.reduce((sum, row) => sum + row.ratios.tank, 0) / perGame.length
  const [ad, ap, tank] = roundToHundred([avgAd, avgAp, avgTank])
  return {
    ad,
    ap,
    tank,
    samples: perGame.length,
    empty: false,
    avgScores: {
      ad: perGame.reduce((sum, row) => sum + row.ad, 0) / perGame.length,
      ap: perGame.reduce((sum, row) => sum + row.ap, 0) / perGame.length,
      tank: perGame.reduce((sum, row) => sum + row.tank, 0) / perGame.length,
    },
  }
}

module.exports = {
  DEFAULT_RATES,
  loadItemStats,
  loadGoldRates,
  itemScores,
  scoreGameItems,
  computeBuildTendency,
  roundToHundred,
}
