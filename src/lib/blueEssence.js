export function formatBlueEssence(value) {
  return new Intl.NumberFormat('zh-CN').format(Number(value) || 0)
}

const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'zh-Hans-CN')
const byChampion = (a, b) =>
  String(a.championName || '').localeCompare(String(b.championName || ''), 'zh-Hans-CN') || byName(a, b)

function minPriceOf(list = []) {
  const prices = list.map((item) => Number(item.price)).filter((value) => Number.isFinite(value) && value > 0)
  return prices.length ? Math.min(...prices) : null
}

function carrierNameFromChromas(chromas = []) {
  const text = String(chromas[0]?.name || '').trim()
  if (!text) return ''
  const parts = text.split(/\s+/)
  return parts.length > 1 ? parts.slice(0, -1).join(' ') : text
}

export function buildBlueEssenceSkinItems(items = []) {
  return items.filter((item) => item?.category === 'skin').sort(byChampion)
}

export function buildBlueEssenceChromaCards(items = []) {
  const bases = new Map()
  for (const item of items) {
    if (item?.category !== 'skin' || item.skinId == null) continue
    const key = String(item.skinId)
    if (!bases.has(key)) bases.set(key, item)
  }

  const groups = new Map()
  for (const item of items) {
    if (item?.category !== 'chroma' || item.skinId == null) continue
    const key = String(item.skinId)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(item)
  }

  return [...groups.entries()]
    .map(([id, list]) => {
      const base = bases.get(id) || null
      const chromas = [...list].sort(byName)
      const first = chromas[0]
      const unowned = chromas.filter((item) => !item.owned)
      const carrierName = base?.name || first?.skinName || carrierNameFromChromas(chromas) || `皮肤 ${id}`
      return {
        key: `chroma:${id}`,
        skinId: base?.skinId ?? first?.skinId ?? Number(id),
        carrier: base,
        chromas,
        name: carrierName,
        skinName: carrierName,
        championId: first?.championId ?? base?.championId ?? null,
        championName: first?.championName || base?.championName || '',
        artPath:
          base?.splashPath ||
          base?.imagePath ||
          chromas.find((item) => item.splashPath)?.splashPath ||
          chromas.find((item) => item.imagePath)?.imagePath ||
          '',
        hasBaseInStore: !!base,
        baseOwned: base ? !!base.owned : chromas.some((item) => item.baseSkinOwned === true),
        limited: !!base?.limited || chromas.some((item) => item.limited),
        saleEnd: base?.saleEnd || chromas.find((item) => item.saleEnd)?.saleEnd || null,
        minPrice: minPriceOf(unowned) ?? minPriceOf(chromas),
        chromaOwned: chromas.filter((item) => item.owned).length,
        chromaTotal: chromas.length,
        unownedCount: unowned.length,
      }
    })
    .sort(byChampion)
}

export function buildBlueEssenceCategories(items = [], skins = [], chromaCards = []) {
  const others = items.filter((item) => !['skin', 'chroma'].includes(item.category))
  const count = (category) => others.filter((item) => item.category === category).length
  return [
    ['all', '全部', skins.length + chromaCards.length + others.length],
    ['champion', '英雄', count('champion')],
    ['skin', '皮肤', skins.length],
    ['chroma', '炫彩', chromaCards.length],
    ['statstone', '星碑', count('statstone')],
    ['rune', '符文页', count('rune')],
    ['other', '其他', count('other')],
  ]
}

const SORTERS = {
  name: byName,
  score: (a, b) => (b.sortScore || 0) - (a.sortScore || 0) || byName(a, b),
  year: (a, b) => (b.sortRelease || 0) - (a.sortRelease || 0) || byName(a, b),
  rarity: (a, b) => (b.sortRarity || 0) - (a.sortRarity || 0) || byName(a, b),
  champion: (a, b) => (a.sortRole ?? 99) - (b.sortRole ?? 99) || byChampion(a, b),
  champion_mastery: (a, b) => (b.sortMastery || 0) - (a.sortMastery || 0) || byName(a, b),
  series: (a, b) => String(a.sortSeries || '').localeCompare(String(b.sortSeries || ''), 'zh-Hans-CN') || byName(a, b),
}

function normalizeOwned(value) {
  if (typeof value === 'boolean') return value
  if (value === 'yes') return true
  if (value === 'no') return false
  return undefined
}

function includesSearch(text, search) {
  return !search || String(text || '').toLowerCase().includes(search)
}

export function filterBlueEssenceView(items = [], skins = [], chromaCards = [], filters = {}) {
  const category = filters.category || 'all'
  const search = String(filters.search || '').trim().toLowerCase()
  const owned = normalizeOwned(filters.owned)
  const sortFn = SORTERS[filters.sort] || SORTERS.name
  const championId = filters.championId !== '' && filters.championId != null ? Number(filters.championId) : null
  const priceFilter = filters.price && filters.price !== 'all' && Number.isFinite(Number(filters.price)) ? Number(filters.price) : null

  const matchChampion = (entry) => championId == null || Number(entry.championId) === championId

  const outSkins = []
  if (category === 'all' || category === 'skin') {
    for (const item of skins) {
      if (!matchChampion(item)) continue
      if (priceFilter != null && Number(item.price) !== priceFilter) continue
      if (owned !== undefined && !!item.owned !== owned) continue
      if (!includesSearch(`${item.name || ''} ${item.championName || ''}`, search)) continue
      outSkins.push(item)
    }
  }

  const outChromas = []
  if (category === 'all' || category === 'chroma') {
    for (const card of chromaCards) {
      if (!matchChampion(card)) continue
      if (priceFilter != null && !card.chromas.some((item) => !item.owned && Number(item.price) === priceFilter)) continue
      if (owned === true) {
        if (card.unownedCount > 0) continue
      } else if (card.unownedCount === 0) {

        continue
      }
      if (filters.baseSkin === 'missing' && !card.chromas.some((item) => item.baseSkinOwned === false)) continue
      if (filters.baseSkin === 'owned' && !card.chromas.some((item) => item.baseSkinOwned === true)) continue
      if (!includesSearch(`${card.name || ''} ${card.championName || ''} ${card.chromas.map((item) => item.name || '').join(' ')}`, search)) continue
      outChromas.push(card)
    }
  }

  const outOthers = []
  const showOthers = category === 'all' || !['skin', 'chroma'].includes(category)
  if (showOthers) {
    for (const item of items) {
      if (['skin', 'chroma'].includes(item.category)) continue
      if (category !== 'all' && item.category !== category) continue
      if (!matchChampion(item)) continue
      if (priceFilter != null && Number(item.price) !== priceFilter) continue
      if (owned !== undefined && !!item.owned !== owned) continue
      if (!includesSearch(`${item.name || ''} ${item.championName || ''}`, search)) continue
      outOthers.push(item)
    }
  }

  return {
    skins: outSkins.sort(sortFn),
    chromas: outChromas.sort(sortFn),
    others: outOthers.sort(sortFn),
  }
}

export function buildBlueEssencePriceOptions(items = [], skins = [], chromaCards = [], filters = {}) {
  const view = filterBlueEssenceView(items, skins, chromaCards, { ...filters, price: 'all' })
  const counts = new Map()
  const bump = (value) => {
    const price = Number(value)
    if (Number.isFinite(price) && price > 0) counts.set(price, (counts.get(price) || 0) + 1)
  }
  for (const item of view.skins) bump(item.price)
  for (const card of view.chromas) {
    for (const chroma of card.chromas) if (!chroma.owned) bump(chroma.price)
  }
  for (const item of view.others) bump(item.price)
  return [...counts.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([value, count]) => ({ value: String(value), count }))
}

const PURCHASE_CATEGORY_ORDER = { champion: 0, skin: 1, chroma: 2, statstone: 3, rune: 4, other: 5 }

export function calculateSelection(items = [], selectedKeys = new Set(), balance = 0) {
  const selected = items
    .filter((item) => selectedKeys.has(item.key) && !item.owned)
    .sort((a, b) => (PURCHASE_CATEGORY_ORDER[a.category] ?? 9) - (PURCHASE_CATEGORY_ORDER[b.category] ?? 9))
  const total = selected.reduce((sum, item) => sum + Number(item.price || 0), 0)
  return {
    items: selected,
    count: selected.length,
    total,
    balance,
    afterBalance: balance - total,
    affordable: balance >= total,
  }
}
