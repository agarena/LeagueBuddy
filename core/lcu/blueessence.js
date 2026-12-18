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

const COLLECTION_CATEGORIES = new Set(['champion', 'skin', 'chroma'])

// 全英雄基础星碑礼包：拥有它即解锁全部基础星碑，客户端不会为单个基础星碑写入 inventory 记录，
// 只能通过礼包本身的 tag 判断会员资格，否则 173 个基础星碑都会被误判为未拥有。
const STATSTONE_BUNDLE_GRANTS = new Map([[66700002, 'eternals-series-starter']])

function inventoryTypesNeedingOwnership(items) {
  const types = new Set()
  for (const item of items) {
    if (!item || !item.inventoryType) continue
    if (item.inventoryType === 'BUNDLES') continue
    if (COLLECTION_CATEGORIES.has(categorizeBlueEssenceItem(item))) continue
    types.add(String(item.inventoryType))
  }
  return types
}

function grantedStatstoneTags(items, inventoryOwned) {
  const tags = new Set()
  if (!inventoryOwned || !inventoryOwned.size) return tags
  for (const item of items) {
    const tag = STATSTONE_BUNDLE_GRANTS.get(Number(item.itemId))
    if (!tag) continue
    const owned = inventoryOwned.get(item.inventoryType)
    if (owned && owned.has(Number(item.itemId))) tags.add(tag)
  }
  return tags
}

async function loadInventoryOwnedIndex(conn, inventoryTypes, request) {
  const index = new Map()
  if (!conn || !inventoryTypes.size) return index
  await Promise.all(
    [...inventoryTypes].map(async (inventoryType) => {
      const response = await request(conn, `/lol-inventory/v2/inventory/${encodeURIComponent(inventoryType)}`, { timeout: 12000 })
      if (!response || response.status !== 200 || !Array.isArray(response.json)) return
      const owned = new Set()
      for (const entry of response.json) {
        if (entry && entry.owned) owned.add(Number(entry.itemId))
      }
      index.set(inventoryType, owned)
    })
  )
  return index
}

async function loadBundleOwnedIndex(conn, items, request) {
  const owned = new Set()
  if (!conn) return owned
  const bundles = items.filter((item) => item && item.inventoryType === 'BUNDLES' && item.subInventoryType === 'RUNE_PAGE_BUNDLE')
  await Promise.all(bundles.map(async (item) => {
    const query = new URLSearchParams({ inventoryType: item.inventoryType, itemId: String(item.itemId) })
    const response = await request(conn, `/lol-purchase-widget/v1/purchasable-item?${query.toString()}`, { timeout: 10000 })
    if (response?.status === 200 && response.json?.item?.owned) owned.add(Number(item.itemId))
  }))
  return owned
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

function normalizeItem(item, ownedIndex, catalog, now, inventoryOwned, bundleOwned, grantedTags) {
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
  let owned = category === 'champion'
    ? ownedIndex.champions.has(itemId)
    : category === 'chroma'
      ? !!chromaMeta?.owned
      : category === 'skin'
        ? ownedIndex.skins.has(itemId)
        : item.inventoryType === 'BUNDLES'
          ? bundleOwned.has(itemId)
          : inventoryOwned?.has(item.inventoryType)
            ? inventoryOwned.get(item.inventoryType).has(itemId)
            : !!item.owned
  if (!owned && category === 'statstone' && grantedTags && grantedTags.size && Array.isArray(item.tags)) {
    owned = item.tags.some((tag) => grantedTags.has(tag))
  }
  const name = itemName(item) || skinMeta?.name || championMeta?.name || ''
  return {
    key: `${item.inventoryType}:${item.subInventoryType || ''}:${itemId}`,
    inventoryType: item.inventoryType,
    itemId,
    offerId: item.offerId || '',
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
  let items = null
  if (!force && cacheKey && catalogCache.key === cacheKey && now() - catalogCache.at < CATALOG_TTL && catalogCache.items) {
    items = catalogCache.items
  } else {
    const response = await request(conn, '/lol-store/v1/catalog', { timeout: 20000 })
    if (!response || response.status !== 200 || !Array.isArray(response.json)) {
      throw Object.assign(new Error('读取蓝色精粹商城目录失败'), { code: 'BE_CATALOG_FAILED', status: response?.status || 0 })
    }
    items = response.json.filter((item) => item && item.active !== false && blueEssencePrice(item))
    if (cacheKey) catalogCache = { at: now(), key: cacheKey, items }
  }
  const [inventoryOwned, bundleOwned] = await Promise.all([
    loadInventoryOwnedIndex(conn, inventoryTypesNeedingOwnership(items), request),
    loadBundleOwnedIndex(conn, items, request),
  ])
  return normalizeCatalog(items, collection, catalog, now, inventoryOwned, bundleOwned)
}

function normalizeCatalog(items, collection, catalog, now, inventoryOwned, bundleOwned) {
  const ownedIndex = buildBlueEssenceOwnedIndex(collection)
  const grantedTags = grantedStatstoneTags(items, inventoryOwned)
  const normalized = items.map((item) => normalizeItem(item, ownedIndex, catalog, now(), inventoryOwned, bundleOwned, grantedTags))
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
