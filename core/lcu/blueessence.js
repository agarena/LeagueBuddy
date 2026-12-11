'use strict'

const { lcuRequest } = require('./api')

const CATEGORY_LABELS = Object.freeze({
  champion: '英雄',
  skin: '皮肤',
  chroma: '炫彩',
  statstone: '星碑',
  rune: '符文页',
  other: '其他',
})

const CATALOG_TTL = 5 * 60 * 1000
let catalogCache = { at: 0, key: null, items: null }

function categorizeBlueEssenceItem(item) {
  if (item.inventoryType === 'CHAMPION') return 'champion'
  if (item.inventoryType === 'CHAMPION_SKIN') {
    return item.subInventoryType === 'RECOLOR' ? 'chroma' : 'skin'
  }
  if (item.inventoryType === 'STATSTONE') return 'statstone'
  if (item.inventoryType === 'SPELL_BOOK_PAGE') return 'rune'
  if (item.inventoryType === 'BUNDLES' && item.subInventoryType === 'RUNE_PAGE_BUNDLE') return 'rune'
  return 'other'
}

function normalizeInactiveDate(value, now = Date.now()) {
  if (value == null || value === '') return { date: null, limited: false }
  let milliseconds = null
  if (typeof value === 'number') {
    milliseconds = value > 1e12 ? value : value * 1000
  } else if (typeof value === 'string') {
    const text = value.trim()
    if (/^\d+$/.test(text)) {
      const numeric = Number(text)
      milliseconds = numeric > 1e12 ? numeric : numeric * 1000
    } else {
      milliseconds = Date.parse(text)
    }
  }
  if (!Number.isFinite(milliseconds) || milliseconds <= 0 || milliseconds > 1e18) {
    return { date: null, limited: false }
  }
  const date = new Date(milliseconds)
  if (Number.isNaN(date.getTime())) return { date: null, limited: false }
  const limited = date.getTime() > now && date.getTime() <= now + 2 * 365 * 24 * 60 * 60 * 1000
  return { date, limited }
}

function buildBlueEssenceOwnedIndex(collection) {
  const champions = new Set()
  const skins = new Set()
  const chromas = new Map()
  for (const champion of collection?.champions || []) {
    if (champion.owned) champions.add(Number(champion.id))
    for (const skin of champion.skins || []) {
      if (skin.owned) skins.add(Number(skin.id))
      for (const chroma of skin.chromaList || []) {
        chromas.set(Number(chroma.id), {
          skinId: Number(skin.id),
          championId: Number(champion.id),
          baseSkinOwned: !!skin.owned,
          owned: !!chroma.owned,
        })
      }
    }
  }
  return { champions, skins, chromas }
}

function itemName(item) {
  if (item.name) return item.name
  const localized = item.localizations?.zh_CN || item.localizations?.en_US
  return localized?.name || ''
}

function itemImage(item, meta) {
  if (item.imagePath) return item.imagePath
  const assets = item.assets
  if (Array.isArray(assets)) {
    const icon = assets.find((asset) => asset && (asset.type === 'ICON' || !asset.type))
    if (icon?.path) return icon.path
    return assets[0]?.path || ''
  }
  return assets?.iconPath || item.chromaPath || meta?.tilePath || ''
}

function chromaImage(item, skinMeta, championId, itemId) {
  if (championId != null && itemId != null) {
    return `/lol-game-data/assets/v1/champion-chroma-images/${championId}/${itemId}.png`
  }
  if (item.chromaPath) return item.chromaPath
  if (item.imagePath) return item.imagePath
  return itemImage(item, skinMeta)
}

function championImage(item, meta, itemId) {
  const direct = itemImage(item, null)
  if (direct) return { path: direct, wide: /\/(splashes|tiles)\//.test(direct) }
  if (meta?.splashPath) return { path: meta.splashPath, wide: true }
  if (meta?.alias) return { path: `/lol-game-data/assets/v1/champion/splashes/${meta.alias}_0.jpg`, wide: true }
  return { path: meta?.portraitPath || `/lol-game-data/assets/v1/champion-icons/${itemId}.png`, wide: false }
}

function blueEssencePrice(item) {
  return (item.prices || []).find((price) => price.currency === 'IP' && Number(price.cost) > 0) || null
}

function normalizeItem(item, ownedIndex, catalog, now) {
  const category = categorizeBlueEssenceItem(item)
  const itemId = Number(item.itemId)
  const chromaMeta = category === 'chroma' ? ownedIndex.chromas.get(itemId) : null
  const parentSkinId = category === 'chroma' ? chromaMeta?.skinId : itemId
  const skinMeta = category === 'skin' || category === 'chroma' ? catalog?.skins?.[parentSkinId] : null
  const championMeta = category === 'champion' ? catalog?.champions?.[itemId] : null
  const championImageMeta = category === 'champion' ? championImage(item, championMeta, itemId) : null
  const price = blueEssencePrice(item)
  const inactive = normalizeInactiveDate(item.inactiveDate, now)
  const skinId = category === 'chroma' ? chromaMeta?.skinId : category === 'skin' ? itemId : null
  const championId = category === 'champion'
    ? itemId
    : category === 'chroma'
      ? chromaMeta?.championId
      : skinMeta?.championId
  const owned = category === 'champion'
    ? ownedIndex.champions.has(itemId)
    : category === 'chroma'
      ? !!chromaMeta?.owned
      : category === 'skin'
        ? ownedIndex.skins.has(itemId)
        : !!item.owned
  const name = itemName(item) || skinMeta?.name || championMeta?.name || ''
  return {
    key: `${item.inventoryType}:${item.subInventoryType || ''}:${itemId}`,
    inventoryType: item.inventoryType,
    itemId,
    subInventoryType: item.subInventoryType || '',
    category,
    categoryLabel: CATEGORY_LABELS[category],
    name,
    skinName: skinMeta?.name || '',
    championId: championId ?? null,
    championName: championMeta?.name || skinMeta?.championName || '',
    skinId,
    baseSkinOwned: category === 'chroma' ? !!chromaMeta?.baseSkinOwned : null,
    imagePath: championImageMeta
      ? championImageMeta.path
      : category === 'chroma'
        ? chromaImage(item, skinMeta, championId, itemId)
        : itemImage(item, skinMeta || championMeta),
    chromaFallbackPath: category === 'chroma' ? item.chromaPath || item.imagePath || '' : '',
    splashPath: championImageMeta && championImageMeta.wide ? championImageMeta.path : skinMeta?.splashPath || item.assets?.splashPath || '',
    tilePath: championImageMeta && championImageMeta.wide ? '' : skinMeta?.tilePath || item.assets?.tilePath || '',
    price: Number(price.cost),
    originalPrice: Number(price.cost),
    currency: 'IP',
    owned,
    active: item.active !== false,
    limited: inactive.limited,
    saleEnd: inactive.date && inactive.limited ? inactive.date.toISOString() : null,
    inactiveDate: inactive.date && !inactive.limited ? inactive.date.toISOString() : null,
    tags: Array.isArray(item.tags) ? item.tags : [],
    description: item.description || '',
  }
}

async function loadBlueEssenceItems({ conn, collection, catalog, request = lcuRequest, now = Date.now, force = false } = {}) {
  if (!collection || !catalog) throw new Error('缺少藏品或静态目录数据')
  const cacheKey = conn?.port || null
  if (!force && cacheKey && catalogCache.key === cacheKey && now() - catalogCache.at < CATALOG_TTL && catalogCache.items) {
    return normalizeCatalog(catalogCache.items, collection, catalog, now)
  }
  const response = await request(conn, '/lol-store/v1/catalog', { timeout: 20000 })
  if (!response || response.status !== 200 || !Array.isArray(response.json)) {
    throw Object.assign(new Error('读取蓝色精粹商城目录失败'), { code: 'BE_CATALOG_FAILED', status: response?.status || 0 })
  }
  const items = response.json.filter((item) => item && item.active !== false && blueEssencePrice(item))
  if (cacheKey) catalogCache = { at: now(), key: cacheKey, items }
  return normalizeCatalog(items, collection, catalog, now)
}

function normalizeCatalog(items, collection, catalog, now) {
  const ownedIndex = buildBlueEssenceOwnedIndex(collection)
  const normalized = items.map((item) => normalizeItem(item, ownedIndex, catalog, now()))
  normalized.sort((a, b) => a.categoryLabel.localeCompare(b.categoryLabel, 'zh-Hans-CN') || a.name.localeCompare(b.name, 'zh-Hans-CN'))
  return {
    balance: Number(collection?.summoner?.ip || 0),
    totalAvailable: normalized.length,
    items: normalized,
    generatedAt: new Date(now()).toISOString(),
  }
}

module.exports = {
  CATEGORY_LABELS,
  categorizeBlueEssenceItem,
  normalizeInactiveDate,
  buildBlueEssenceOwnedIndex,
  loadBlueEssenceItems,
}
