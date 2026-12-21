'use strict'

const fs = require('node:fs')
const path = require('node:path')

const ACT_FILE = path.join(__dirname, '..', 'data', 'act-sale.json')
const MANUAL_FILE = path.join(__dirname, '..', 'data', 'mythic-sale.json')

let cache = null

function parseTime(value) {
  if (!value) return null
  const t = Date.parse(value)
  return Number.isFinite(t) ? t : null
}

function build() {
  const skins = {}
  let meta = { source: null, updatedAt: null, startAt: null, endAt: null, note: null, currency: '神话精萃' }

  try {
    const act = JSON.parse(fs.readFileSync(ACT_FILE, 'utf8').replace(/^\uFEFF/, ''))
    for (const it of (act.mythicSale && act.mythicSale.items) || []) {
      if (!it.skinId) continue
      const original = it.original
      const price = it.price
      const pct = original && price && original > price ? Math.round((1 - price / original) * 100) : 0
      skins[it.skinId] = {
        name: it.name,
        price,
        originalPrice: original,
        regular: original,
        discountPct: pct,
        currency: '神话精萃',
        kind: 'mythic',
      }
    }

    for (const it of (act.rpSale && act.rpSale.items) || []) {
      if (!it.skinId || skins[it.skinId]) continue
      const original = it.original
      const price = it.price
      const pct = original && price && original > price ? Math.round((1 - price / original) * 100) : 0
      skins[it.skinId] = {
        name: it.name,
        price,
        originalPrice: original,
        regular: original,
        discountPct: pct,
        currency: 'RP',
        kind: 'rp',
      }
    }
    meta = {
      source: act.source,
      actId: act.actId,
      note: act.note,
      updatedAt: act.fetchedAt,
      startAt: parseTime(act.startDate),
      endAt: parseTime(act.endDate),
      endDate: act.endDate || null,
      currency: '神话精萃',
    }
  } catch {
    /* 没有活动数据 */
  }

  if (Object.keys(skins).length === 0) {
    try {
      const man = JSON.parse(fs.readFileSync(MANUAL_FILE, 'utf8').replace(/^\uFEFF/, ''))
      for (const [id, s] of Object.entries(man.skins || {})) {
        skins[id] = {
          name: s.name,
          price: s.price,
          originalPrice: s.regular,
          regular: s.regular,
          discountPct: s.discountPct,
          currency: man.currency || '神话精萃',
          kind: 'mythic',
        }
      }
      meta = {
        source: man.source,
        note: man.note,
        updatedAt: man.updatedAt,
        startAt: parseTime(man.startDate),
        endAt: parseTime(man.endDate),
        endDate: man.endDate || null,
        currency: man.currency || '神话精萃',
      }
    } catch {
      /* 什么都没有 */
    }
  }

  return { skins, meta }
}

function load() {
  if (!cache) cache = build()
  return cache
}

function getSale(skinId, now = Date.now()) {
  const c = load()
  const { startAt, endAt } = c.meta
  if (startAt != null && now < startAt) return null
  if (endAt != null && now > endAt) return null
  const s = c.skins[Number(skinId)]
  if (!s) return null
  return { ...s }
}

function meta() {
  const c = load()
  return { ...c.meta, count: Object.keys(c.skins).length }
}

module.exports = { load, getSale, meta, ACT_FILE, MANUAL_FILE }
