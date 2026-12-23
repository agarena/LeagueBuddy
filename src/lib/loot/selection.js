export function formatEssence(value) {
  const n = Number(value)
  if (value == null || value === '' || !Number.isFinite(n)) return '—'
  return n.toLocaleString('zh-CN')
}

export function formatSignedEssence(value) {
  const formatted = formatEssence(value)
  return formatted === '—' ? formatted : `+${formatted}`
}

export function ownedLabel(owned) {
  if (owned === true) return '已拥有'
  if (owned === false) return '未拥有英雄'
  return '状态未知'
}

export function itemOwnedLabel(item) {
  const label = item && item.owned === false ? '未拥有' : item && item.owned === true ? '已拥有' : '状态未知'
  return label
}

export function canSelectItem(item) {
  if (!item) return false
  if (item.canDisenchant !== false) return true
  return item.canReroll === true
}

const REROLL_KIND_LABELS = { champion: '英雄碎片', skin: '皮肤碎片', ward: '守卫皮肤碎片' }
const REROLL_OUTPUT_LABELS = { champion: '随机永久英雄', skin: '随机永久皮肤', ward: '随机永久守卫皮肤' }

export function rerollKindLabel(kind) {
  return REROLL_KIND_LABELS[kind] || '碎片'
}

export function rerollOutputLabel(kind) {
  return REROLL_OUTPUT_LABELS[kind] || '随机合成产物'
}

export function rerollKindOf(item) {
  if (!item) return ''
  if (item.canReroll === false) return ''
  if (item.rerollKind) return item.rerollKind
  const type = String(item.type || '').toUpperCase()
  if (type === 'CHAMPION_RENTAL') return 'champion'
  if (type === 'SKIN_RENTAL') return 'skin'
  if (type === 'WARDSKIN_RENTAL') return 'ward'
  return 'champion'
}

export function disenchantCurrencyOf(item) {
  return item && item.disenchantCurrency === 'orange' ? 'orange' : 'blue'
}

export function disenchantCurrencyLabel(item) {
  return disenchantCurrencyOf(item) === 'orange' ? '橙色精萃' : '蓝色精粹'
}

export function tierKeyOf(currency, value) {
  return `${currency === 'orange' ? 'orange' : 'blue'}:${Number(value) || 0}`
}

export function tierKeyOfItem(item) {
  return tierKeyOf(disenchantCurrencyOf(item), item && item.disenchantValue)
}

export function ownedTone(owned) {
  if (owned === true) return 'owned'
  if (owned === false) return 'unowned'
  return 'unknown'
}

function valueOf(item) {
  const n = Number(item && item.disenchantValue)
  return Number.isFinite(n) && n > 0 ? n : Number.MAX_SAFE_INTEGER
}

function upgradeOf(item) {
  const n = Number(item && item.upgradeEssenceValue)
  return Number.isFinite(n) && n > 0 ? n : Number.MAX_SAFE_INTEGER
}

export function compareByValue(a, b) {
  return (
    valueOf(a) - valueOf(b) ||
    upgradeOf(a) - upgradeOf(b) ||
    String(a.name || '').localeCompare(String(b.name || ''), 'zh-Hans-CN') ||
    String(a.lootId || '').localeCompare(String(b.lootId || ''))
  )
}

export function filterItems(items = [], { search = '', ownership = 'all', category = 'all' } = {}) {
  const keyword = String(search || '').trim().toLowerCase()
  return (items || []).filter((item) => {
    if (category && category !== 'all' && item.category !== category) return false
    if (ownership === 'owned' && item.owned !== true) return false
    if (ownership === 'unowned' && item.owned === true) return false
    if (!keyword) return true
    return (
      String(item.name || '').toLowerCase().includes(keyword) ||
      String(item.categoryLabel || '').toLowerCase().includes(keyword) ||
      String(item.lootId || '').toLowerCase().includes(keyword)
    )
  })
}

export function sortItems(items = [], sort = 'value-asc') {
  const list = [...(items || [])]
  if (sort === 'value-desc') return list.sort((a, b) => compareByValue(b, a))
  if (sort === 'count-desc') {
    return list.sort((a, b) => Number(b.count || 0) - Number(a.count || 0) || compareByValue(a, b))
  }
  if (sort === 'name-asc') {
    return list.sort(
      (a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'zh-Hans-CN') || compareByValue(a, b)
    )
  }
  return list.sort(compareByValue)
}

// 按「精粹种类 + 分解价值」分档：蓝色精粹（英雄碎片）与橙色精粹（皮肤碎片等）分开圈选，互不混选
export function buildValueTiers(items = [], tones = ['muted', 'blue', 'teal', 'amber', 'violet']) {
  const groups = new Map()
  for (const item of items || []) {
    const value = Number(item && item.disenchantValue)
    if (!Number.isFinite(value) || value <= 0) continue
    const currency = disenchantCurrencyOf(item)
    const key = tierKeyOf(currency, value)
    if (!groups.has(key)) groups.set(key, { key, currency, value, items: [] })
    groups.get(key).items.push(item)
  }
  const currencyOrder = (currency) => (currency === 'orange' ? 1 : 0)
  const list = [...groups.values()].sort((a, b) => currencyOrder(a.currency) - currencyOrder(b.currency) || a.value - b.value)
  const valueLists = { blue: [], orange: [] }
  for (const group of list) valueLists[group.currency].push(group.value)
  return list.map((group) => {
    const values = valueLists[group.currency]
    const index = values.indexOf(group.value)
    const toneIndex = values.length <= 1 ? Math.min(1, tones.length - 1) : Math.round((index * (tones.length - 1)) / (values.length - 1))
    return {
      key: group.key,
      currency: group.currency,
      value: group.value,
      tone: tones[toneIndex] || tones[0],
      itemCount: group.items.length,
      shardCount: group.items.reduce((sum, item) => sum + Number(item.count || 0), 0),
      lootIds: group.items.map((item) => item.lootId),
    }
  })
}

export function valueToneMap(tiers = []) {
  const map = new Map()
  for (const tier of tiers) map.set(tierKeyOf(tier.currency, tier.value), tier.tone)
  return map
}

export function tierSelectionState(selected, tier) {
  const ids = (tier && tier.lootIds) || []
  if (!ids.length) return 'none'
  let picked = 0
  for (const id of ids) if (selected && selected.has(id)) picked += 1
  if (picked === 0) return 'none'
  if (picked === ids.length) return 'all'
  return 'partial'
}

export function toggleTier(selected, tier) {
  const next = new Set(selected || [])
  const ids = (tier && tier.lootIds) || []
  if (!ids.length) return next
  const allSelected = ids.every((id) => next.has(id))
  if (allSelected) ids.forEach((id) => next.delete(id))
  else ids.forEach((id) => next.add(id))
  return next
}

export function toggleVisibleAll(selected, visibleItems = []) {
  const next = new Set(selected || [])
  const ids = visibleItems.map((item) => item.lootId)
  const allSelected = ids.length > 0 && ids.every((id) => next.has(id))
  if (allSelected) ids.forEach((id) => next.delete(id))
  else ids.forEach((id) => next.add(id))
  return next
}

export function pruneSelection(selected, items = []) {
  const valid = new Set(items.filter((item) => Number(item.count) > 0 && canSelectItem(item)).map((item) => item.lootId))
  return new Set([...(selected || [])].filter((id) => valid.has(id)))
}

export function selectedItemsFrom(items = [], selected) {
  return items.filter((item) => selected && selected.has(item.lootId) && Number(item.count) > 0)
}

export function selectedTotals(items = [], selected, rerollSize = 3) {
  const chosen = selectedItemsFrom(items, selected)
  const picks = chosen.map((item) => ({ lootId: item.lootId, count: Number(item.count) }))
  const selectedCount = picks.reduce((sum, pick) => sum + pick.count, 0)
  const disenchantTotal = chosen.reduce((sum, item) => {
    if (item.canDisenchant === false || item.disenchantCurrency === 'orange') return sum
    return sum + Number(item.disenchantValue || 0) * Number(item.count || 0)
  }, 0)
  const disenchantOrangeTotal = chosen.reduce((sum, item) => {
    if (item.canDisenchant === false || item.disenchantCurrency !== 'orange') return sum
    return sum + Number(item.disenchantValue || 0) * Number(item.count || 0)
  }, 0)
  const size = Math.max(2, Number(rerollSize) || 3)
  const rerollCounts = new Map()
  for (const item of chosen) {
    if (item.canReroll === false) continue
    const kind = rerollKindOf(item)
    if (!kind) continue
    rerollCounts.set(kind, (rerollCounts.get(kind) || 0) + Number(item.count || 0))
  }
  let rerollSelectedCount = 0
  let rerollUseCount = 0
  let rerollLeftoverCount = 0
  let rerollGroups = 0
  const rerollKinds = []
  for (const [kind, count] of rerollCounts) {
    const use = Math.floor(count / size) * size
    rerollSelectedCount += count
    rerollUseCount += use
    rerollLeftoverCount += count - use
    rerollGroups += use / size
    rerollKinds.push({
      kind,
      label: rerollKindLabel(kind),
      selectedCount: count,
      useCount: use,
      groups: use / size,
      leftoverCount: count - use,
    })
  }
  return {
    chosen,
    picks,
    selectedCount,
    disenchantTotal,
    disenchantOrangeTotal,
    rerollSelectedCount,
    rerollUseCount,
    rerollGroups,
    rerollLeftoverCount,
    rerollKinds,
  }
}

export function groupDisenchantItems(plan) {
  return ((plan && plan.groups) || []).map((group) => ({
    lootId: group.lootId,
    count: group.count,
    item: group.items && group.items[0] ? group.items[0] : group,
    total: (group.count || 0) * Number((group.items && group.items[0] && group.items[0].disenchantValue) || 0),
  }))
}
