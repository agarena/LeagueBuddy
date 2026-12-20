'use strict'

const https = require('node:https')
const zlib = require('node:zlib')
const catalog = require('./lcu/catalog')
const collection = require('./lcu/collection')

const API_URL = 'https://itemshop.gg/api/v1/shop/league-of-legends'
const ATTRIBUTION = { label: 'Data from itemshop.gg', url: 'https://itemshop.gg/league-of-legends' }
const SECTION_LABELS = {
  featured: '精选',
  biweekly: '双周轮换',
  weekly: '每周轮换',
  daily: '每日轮换',
}

function localizeSectionTitle(title) {
  const raw = String(title || '').trim()
  if (!raw) return ''
  const m = raw.match(/^Mythic Shop:\s*(.+)$/i)
  if (m) {
    const key = m[1].trim()
    const label = SECTION_LABELS[key.toLowerCase()]
    return `神话商店 · ${label || key}`
  }
  return SECTION_LABELS[raw.toLowerCase()] || raw
}

function fetchJson(url, timeout = 15000) {
  return new Promise((resolve) => {
    const u = new URL(url)
    const req = https.request(
      {
        hostname: u.hostname,
        path: u.pathname + u.search,
        method: 'GET',
        timeout,
        headers: {
          'User-Agent': 'lol-skin-planner/0.1 (local desktop app)',
          Accept: 'application/json',
          'Accept-Encoding': 'gzip, deflate, br',
        },
      },
      (res) => {
        const chunks = []
        res.on('data', (d) => chunks.push(d))
        res.on('end', () => {
          let buf = Buffer.concat(chunks)
          const enc = String(res.headers['content-encoding'] || '').toLowerCase()
          try {
            if (enc.includes('gzip')) buf = zlib.gunzipSync(buf)
            else if (enc.includes('br')) buf = zlib.brotliDecompressSync(buf)
            else if (enc.includes('deflate')) buf = zlib.inflateSync(buf)
          } catch {
            /* 解压失败按原文处理 */
          }
          const text = buf.toString('utf8')
          let json = null
          try {
            json = JSON.parse(text)
          } catch {
            /* ignore */
          }
          resolve({ status: res.statusCode, json, text: text.slice(0, 200) })
        })
      }
    )
    req.on('error', (e) => resolve({ status: 0, json: null, text: e.message }))
    req.on('timeout', () => {
      req.destroy()
      resolve({ status: 0, json: null, text: 'timeout' })
    })
    req.end()
  })
}

function skinIdOf(item) {
  const id = String((item && item.id) || '')
  const m = id.match(/^item:skin:(\d+)$/)
  return m ? Number(m[1]) : null
}

async function loadOwned(conn) {
  const owned = new Set()
  if (!conn) return owned
  try {
    const col = await collection.getCollection(conn)
    for (const c of col.champions) for (const s of c.skins) if (s.owned) owned.add(s.id)
  } catch {
    /* 拿不到就不标 */
  }
  return owned
}

function championNameOf(cat, meta) {
  if (!cat || !meta) return ''
  const champ = cat.champions ? cat.champions[meta.championId] : null
  return (champ && champ.name) || meta.championName || ''
}

function normalizeAlias(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '')
}

function aliasMapOf(cat) {
  const map = new Map()
  if (!cat || !cat.champions) return map
  for (const champ of Object.values(cat.champions)) {
    const key = normalizeAlias(champ.alias)
    if (key && !map.has(key)) map.set(key, champ.name)
    const nameKey = normalizeAlias(champ.name)
    if (nameKey && !map.has(nameKey)) map.set(nameKey, champ.name)
  }
  return map
}

async function getMythicShop(conn, { force = false } = {}) {
  const startedAt = Date.now()
  const shopPromise = fetchJson(API_URL)
  const catPromise = conn ? catalog.load(conn).catch(() => catalog.getCached()) : Promise.resolve(catalog.getCached())
  const ownedPromise = loadOwned(conn)
  const [r, initialCat, ownedSet] = await Promise.all([shopPromise, catPromise, ownedPromise])

  if (r.status !== 200 || !r.json || !r.json.data) {
    return {
      available: false,
      reason: `拉取 itemshop.gg 失败（HTTP ${r.status}）：${r.text || '无响应'}`,
      attribution: ATTRIBUTION,
      sections: [],
      elapsedMs: Date.now() - startedAt,
    }
  }
  const shop = r.json.data

  let cat = initialCat
  const hasUnmatched = (candidate) => {
    for (const sec of shop.sections || []) {
      for (const it of sec.items || []) {
        const skinId = skinIdOf(it)
        if (skinId && !(candidate && candidate.skins && candidate.skins[skinId])) return true
      }
    }
    return false
  }
  if (conn && hasUnmatched(cat)) {
    const fresh = await catalog.load(conn, { force: true }).catch(() => null)
    if (fresh && Object.keys(fresh.skins || {}).length) cat = fresh
  }
  const aliasMap = aliasMapOf(cat)

  const sections = []
  for (const sec of shop.sections || []) {
    const items = []
    for (const it of sec.items || []) {
      const skinId = skinIdOf(it)
      const meta = skinId && cat && cat.skins ? cat.skins[skinId] : null
      const price = it.price || {}
      const championName = championNameOf(cat, meta) || aliasMap.get(normalizeAlias(it.type)) || ''
      items.push({
        skinId,
        name: (meta && meta.name) || it.name,
        englishName: it.name,
        type: it.type,
        championId: meta ? meta.championId : null,
        championName,
        championLabel: championName || it.type || '',
        category: it.category || null,
        rarity: it.rarity ? it.rarity.name : null,
        rarityLabel: meta ? meta.rarityLabel : it.rarity ? it.rarity.name : '',
        amount: price.amount != null ? price.amount : null,
        currency: price.currency || null,
        regular: price.regular != null ? price.regular : null,
        badge: it.badge || null,
        until: it.availability ? it.availability.until : null,
        untilLabel: it.availability ? it.availability.untilLabel : null,
        soldOut: !!it.soldOut,
        owned: skinId ? ownedSet.has(skinId) : false,
        image: it.images ? it.images.card : null,
        matched: !!meta,
      })
    }
    sections.push({
      title: localizeSectionTitle(sec.title),
      rawTitle: sec.title,
      isMythic: /mythic/i.test(sec.title || ''),
      endsAt: sec.endsAt || null,
      upcoming: !!sec.upcoming,
      items,
    })
  }

  const mythicSections = sections.filter((s) => s.isMythic)
  const mythicItems = mythicSections.flatMap((s) => s.items)

  return {
    available: true,
    fromCache: false,
    shopDate: shop.shopDate || null,
    updatedAt: shop.updatedAt || null,
    expiresAt: shop.expiresAt || null,
    itemCount: shop.itemCount || 0,
    sections,
    mythic: {
      sections: mythicSections,
      total: mythicItems.length,
      unowned: mythicItems.filter((x) => !x.owned).length,
      matched: mythicItems.filter((x) => x.matched).length,
    },
    attribution: ATTRIBUTION,
    fetchedAt: Date.now(),
    elapsedMs: Date.now() - startedAt,
  }
}

module.exports = { getMythicShop, skinIdOf, localizeSectionTitle, API_URL, ATTRIBUTION }
