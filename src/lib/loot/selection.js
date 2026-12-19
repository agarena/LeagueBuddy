export function formatEssence(value) {
  const n = Number(value)
  if (value == null || value === '' || !Number.isFinite(n)) return '—'
  return n.toLocaleString('zh-CN')
}

export function formatSignedEssence(value) {
  const formatted = formatEssence(value)
  return formatted === '—' ? formatted : `+${formatted}`
}

export function championShortName(name) {
  const text = String(name || '').trim()
  if (!text) return '英'
  const parts = text.split(/\s+/)
  const tail = parts[parts.length - 1]
  return (tail || text).slice(0, 2)
}

export function ownedLabel(owned) {
  if (owned === true) return '已拥有'
  if (owned === false) return '未拥有英雄'
  return '状态未知'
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

export function filterItems(items = [], { search = '', ownership = 'all' } = {}) {
  const keyword = String(search || '').trim().toLowerCase()
  return (items || []).filter((item) => {
    if (ownership === 'owned' && item.owned !== true) return false
    if (ownership === 'unowned' && item.owned === true) return false
    if (!keyword) return true
    return String(item.name || '').toLowerCase().includes(keyword) || String(item.lootId || '').toLowerCase().includes(keyword)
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

export function buildValueTiers(items = [], tones = ['muted', 'blue', 'teal', 'amber', 'violet']) {
  const values = [...new Set((items || []).map((item) => Number(item.disenchantValue)).filter((v) => Number.isFinite(v) && v > 0))]
  values.sort((a, b) => a - b)
  return values.map((value, index) => {
    const tierItems = items.filter((item) => Number(item.disenchantValue) === value)
    const toneIndex = values.length <= 1 ? Math.min(1, tones.length - 1) : Math.round((index * (tones.length - 1)) / (values.length - 1))
    return {
      value,
      tone: tones[toneIndex] || tones[0],
      itemCount: tierItems.length,
      shardCount: tierItems.reduce((sum, item) => sum + Number(item.count || 0), 0),
      lootIds: tierItems.map((item) => item.lootId),
    }
  })
}

export function valueToneMap(tiers = []) {
  const map = new Map()
  for (const tier of tiers) map.set(tier.value, tier.tone)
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
  const valid = new Set(items.filter((item) => Number(item.count) > 0).map((item) => item.lootId))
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
    if (item.canDisenchant === false) return sum
    return sum + Number(item.disenchantValue || 0) * Number(item.count || 0)
  }, 0)
  const size = Math.max(2, Number(rerollSize) || 3)
  const rerollUseCount = Math.floor(selectedCount / size) * size
  return {
    chosen,
    picks,
    selectedCount,
    disenchantTotal,
    rerollUseCount,
    rerollGroups: rerollUseCount / size,
    rerollLeftoverCount: selectedCount - rerollUseCount,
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
