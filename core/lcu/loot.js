'use strict'

const { lcuRequest } = require('./api')

const CACHE_TTL = 60 * 1000
let cache = { at: 0, data: null }

function classify(loot) {
  const type = String(loot.type || '').toUpperCase()
  const count = loot.count || 0

  if (type === 'SKIN') return { kind: 'permanent', count }
  if (type === 'SKIN_RENTAL') return { kind: 'shard', count }
  return null
}

async function getLootIndex(conn, { force = false } = {}) {
  if (!force && cache.data && Date.now() - cache.at < CACHE_TTL) return cache.data

  const r = await lcuRequest(conn, '/lol-loot/v1/player-loot', { timeout: 20000 })
  if (r.status !== 200 || !Array.isArray(r.json)) {
    return { available: false, reason: `HTTP ${r.status}`, bySkinId: {}, stats: {} }
  }

  const bySkinId = {}
  const stats = { total: r.json.length, permanent: 0, shard: 0, rental: 0, other: 0 }

  for (const loot of r.json) {
    const c = classify(loot)
    if (!c) {
      stats.other += 1
      continue
    }
    const skinId = Number(loot.storeItemId)
    if (!skinId) continue
    if (!bySkinId[skinId]) bySkinId[skinId] = { permanent: 0, shard: 0, rental: 0 }
    if (c.kind === 'permanent') {
      bySkinId[skinId].permanent += c.count
      stats.permanent += c.count
    } else if (c.kind === 'shard' || c.kind === 'shard_incomplete') {
      bySkinId[skinId].shard += c.count
      stats.shard += c.count
    } else if (c.kind === 'rental') {
      bySkinId[skinId].rental += c.count
      stats.rental += c.count
    }
  }

  const data = { available: true, bySkinId, stats, fetchedAt: Date.now() }
  cache = { at: Date.now(), data }
  return data
}

function skinState(owned, lootEntry) {
  if (owned) return 'owned'
  if (lootEntry && lootEntry.permanent > 0) return 'lootPermanent'
  if (lootEntry && lootEntry.shard > 0) return 'lootShard'
  return 'none'
}

const STATE_LABELS = {
  owned: '已拥有',
  lootPermanent: '战利品可解锁',
  lootShard: '拥有碎片',
  none: '未拥有',
}

module.exports = { getLootIndex, skinState, STATE_LABELS, classify }
