'use strict'

const fs = require('node:fs')
const path = require('node:path')

const FILE = path.join(__dirname, '..', 'data', 'popular-skins.json')
let cache = null

function load() {
  if (cache) return cache
  let raw = { items: [], source: null, fetchedAt: null }
  try {
    raw = JSON.parse(fs.readFileSync(FILE, 'utf8').replace(/^\uFEFF/, ''))
  } catch {
    /* 文件不存在时静默降级 */
  }
  const map = new Map()
  for (const it of raw.items || []) map.set(Number(it.skinId), it)
  cache = { ...raw, map }
  return cache
}

function getPopularity(skinId) {
  const c = load()
  const it = c.map.get(Number(skinId))
  if (!it) return null
  return { rank: it.rank, views: it.views, viewsNum: it.viewsNum }
}

function meta() {
  const c = load()
  return { source: c.source, sourceUrl: c.sourceUrl, metric: c.metric, count: c.count, fetchedAt: c.fetchedAt }
}

module.exports = { load, getPopularity, meta, FILE }
