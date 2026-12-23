'use strict'

const CHAMPION_SHARD_TYPE = 'CHAMPION_RENTAL'
const DEFAULT_REROLL_SIZE = 3
const REROLL_KIND_LABELS = Object.freeze({
  champion: '英雄碎片',
  skin: '皮肤碎片',
  ward: '守卫皮肤碎片',
})

function rerollKindOfType(type) {
  const t = String(type == null ? '' : type).trim().toUpperCase()
  if (t === 'CHAMPION_RENTAL') return 'champion'
  if (t === 'SKIN_RENTAL') return 'skin'
  if (t === 'WARDSKIN_RENTAL') return 'ward'
  return ''
}

function rerollKindOfItem(item) {
  if (!item) return ''
  if (item.canReroll === false) return ''
  if (item.rerollKind) return item.rerollKind
  const byType = rerollKindOfType(item.type)
  if (byType) return byType
  // 兼容旧数据：没有 type/rerollKind 但可三合的条目按英雄碎片处理
  return 'champion'
}

function rerollKindLabel(kind) {
  return REROLL_KIND_LABELS[kind] || '碎片'
}

function positiveInt(value) {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
}

function normalizePicks(picks) {
  const map = new Map()
  if (Array.isArray(picks)) {
    for (const pick of picks) {
      const lootId = String(typeof pick === 'object' && pick ? pick.lootId || '' : pick || '').trim()
      const count = positiveInt(pick && typeof pick === 'object' ? pick.count : 0)
      if (!lootId || !count) continue
      map.set(lootId, (map.get(lootId) || 0) + count)
    }
  } else if (picks && typeof picks === 'object') {
    for (const [lootId, count] of Object.entries(picks)) {
      const n = positiveInt(count)
      if (String(lootId).trim() && n) map.set(String(lootId).trim(), n)
    }
  }
  return [...map.entries()]
    .map(([lootId, count]) => ({ lootId, count }))
    .sort((a, b) => a.lootId.localeCompare(b.lootId))
}

function valueOf(item) {
  const n = Number(item && item.disenchantValue)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : Number.MAX_SAFE_INTEGER
}

function upgradeOf(item) {
  const n = Number(item && item.upgradeEssenceValue)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : Number.MAX_SAFE_INTEGER
}

function compareUnits(a, b) {
  return (
    valueOf(a) - valueOf(b) ||
    upgradeOf(a) - upgradeOf(b) ||
    String(a.name || '').localeCompare(String(b.name || ''), 'zh-Hans-CN') ||
    String(a.lootId || '').localeCompare(String(b.lootId || ''))
  )
}

function aggregateUnits(units) {
  const out = []
  const index = new Map()
  for (const unit of units) {
    let row = index.get(unit.lootId)
    if (!row) {
      row = { ...unit, count: 0 }
      index.set(unit.lootId, row)
      out.push(row)
    }
    row.count += 1
  }
  return out
}

function chunk(list, size) {
  const out = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

function summarizeItems(items = []) {
  let shardTotal = 0
  let skinShardTotal = 0
  let wardShardTotal = 0
  let totalBlueEssence = 0
  let totalOrangeEssence = 0
  let ownedShards = 0
  let unownedShards = 0
  let championCount = 0
  const categories = {}
  const rerollCounts = new Map()
  for (const item of items) {
    const count = positiveInt(item.count)
    const legacyChampion = item.type == null
    const kind = rerollKindOfItem(item)
    if (kind) {
      rerollCounts.set(kind, (rerollCounts.get(kind) || 0) + count)
      if (kind === 'champion') {
        shardTotal += count
        if (item.owned === true) ownedShards += count
        else if (item.owned === false) unownedShards += count
      } else if (kind === 'skin') {
        skinShardTotal += count
      } else if (kind === 'ward') {
        wardShardTotal += count
      }
    }
    if (item.type === CHAMPION_SHARD_TYPE || item.type === 'CHAMPION' || (legacyChampion && item.championId != null)) championCount += 1
    if (item.canDisenchant !== false) {
      const gain = positiveInt(item.disenchantValue) * count
      if (item.disenchantCurrency === 'orange') totalOrangeEssence += gain
      else totalBlueEssence += gain
    }
    const cat = item.category || 'other'
    if (!categories[cat]) categories[cat] = { key: cat, label: item.categoryLabel || cat, items: 0, count: 0 }
    categories[cat].items += 1
    categories[cat].count += count
  }
  let rerollGroups = 0
  for (const count of rerollCounts.values()) rerollGroups += Math.floor(count / DEFAULT_REROLL_SIZE)
  return {
    championCount,
    totalItems: items.length,
    shardTotal,
    skinShardTotal,
    wardShardTotal,
    rerollTotal: [...rerollCounts.values()].reduce((sum, n) => sum + n, 0),
    totalBlueEssence,
    totalOrangeEssence,
    rerollGroups,
    ownedShards,
    unownedShards,
    categories,
  }
}

function buildPlan(items = [], picks, mode, { rerollSize = DEFAULT_REROLL_SIZE } = {}) {
  const normalizedPicks = normalizePicks(picks)
  const itemMap = new Map((items || []).map((item) => [String(item.lootId), item]))
  const errors = []
  const size = Math.max(2, positiveInt(rerollSize) || DEFAULT_REROLL_SIZE)

  if (mode !== 'disenchant' && mode !== 'reroll') {
    errors.push({ code: 'BAD_MODE', message: '未知的批量操作类型' })
  }
  if (!normalizedPicks.length) {
    errors.push({ code: 'NO_SELECTION', message: '还没有选中任何战利品' })
  }

  const selectedItems = []
  for (const pick of normalizedPicks) {
    const item = itemMap.get(pick.lootId)
    if (!item) {
      errors.push({ code: 'ITEM_MISSING', lootId: pick.lootId, message: '这个战利品已经不在背包里了' })
      continue
    }
    if (pick.count > positiveInt(item.count)) {
      errors.push({
        code: 'ITEM_CHANGED',
        lootId: pick.lootId,
        message: `${item.name || pick.lootId} 的数量已经变化，请刷新后再选`,
      })
      continue
    }
    selectedItems.push({ ...item, count: pick.count })
  }

  selectedItems.sort(compareUnits)
  const selectedCount = selectedItems.reduce((sum, item) => sum + item.count, 0)
  const totalBlueEssence = selectedItems.reduce(
    (sum, item) =>
      sum +
      (item.canDisenchant === false || item.disenchantCurrency === 'orange'
        ? 0
        : positiveInt(item.disenchantValue) * item.count),
    0
  )
  const totalOrangeEssence = selectedItems.reduce(
    (sum, item) =>
      sum +
      (item.canDisenchant === false || item.disenchantCurrency !== 'orange'
        ? 0
        : positiveInt(item.disenchantValue) * item.count),
    0
  )

  const base = {
    ok: false,
    mode,
    rerollSize: size,
    picks: normalizedPicks,
    selectedItems,
    selectedCount,
    useCount: 0,
    leftoverCount: 0,
    totalBlueEssence,
    totalOrangeEssence,
    leftoverBlueEssence: 0,
    leftoverOrangeEssence: 0,
    groups: [],
    leftoverItems: [],
    errors,
  }

  if (errors.length) return base

  if (mode === 'disenchant') {
    const blocked = selectedItems.filter((item) => item.canDisenchant === false)
    if (blocked.length) {
      return {
        ...base,
        errors: [{ code: 'DISENCHANT_UNAVAILABLE', message: '选中的战利品里有暂时无法分解的条目，请取消勾选后再试' }],
      }
    }
    return {
      ...base,
      ok: true,
      useCount: selectedCount,
      groups: selectedItems.map((item) => ({
        lootId: item.lootId,
        count: item.count,
        items: [{ ...item }],
      })),
    }
  }

  const unitsByKind = new Map()
  let rerollTotalUnits = 0
  for (const item of selectedItems) {
    if (item.canReroll === false) continue
    const kind = rerollKindOfItem(item)
    if (!kind) continue
    if (!unitsByKind.has(kind)) unitsByKind.set(kind, [])
    const units = unitsByKind.get(kind)
    for (let i = 0; i < item.count; i += 1) units.push(item)
    rerollTotalUnits += item.count
  }
  const kindKeys = [...unitsByKind.keys()]
  const kindHint = kindKeys.length === 1 ? rerollKindLabel(kindKeys[0]) : '同类型碎片'
  let useCount = 0
  const groups = []
  const leftoverUnits = []
  for (const kind of kindKeys) {
    const units = unitsByKind.get(kind)
    units.sort(compareUnits)
    const use = Math.floor(units.length / size) * size
    if (use > 0) {
      const usedUnits = units.slice(0, use)
      for (const group of chunk(usedUnits, size)) {
        groups.push({
          index: groups.length + 1,
          kind,
          kindLabel: rerollKindLabel(kind),
          lootIds: group.map((unit) => unit.lootId),
          items: aggregateUnits(group),
          blueEssence: group.reduce((sum, unit) => sum + (unit.disenchantCurrency === 'orange' ? 0 : positiveInt(unit.disenchantValue)), 0),
          orangeEssence: group.reduce((sum, unit) => sum + (unit.disenchantCurrency === 'orange' ? positiveInt(unit.disenchantValue) : 0), 0),
        })
      }
      useCount += use
      leftoverUnits.push(...units.slice(use))
    } else {
      leftoverUnits.push(...units)
    }
  }
  if (!useCount) {
    return {
      ...base,
      leftoverCount: rerollTotalUnits,
      leftoverItems: aggregateUnits(leftoverUnits),
      leftoverBlueEssence: totalBlueEssence,
      leftoverOrangeEssence: totalOrangeEssence,
      errors: [{ code: 'NOT_ENOUGH', message: `至少选中 ${size} 个${kindHint}才能三合一` }],
    }
  }

  const leftoverItems = aggregateUnits(leftoverUnits).sort((a, b) => compareUnits(b, a))
  const leftoverBlueEssence = leftoverItems.reduce(
    (sum, item) => sum + (item.disenchantCurrency === 'orange' ? 0 : positiveInt(item.disenchantValue) * item.count),
    0
  )
  const leftoverOrangeEssence = leftoverItems.reduce(
    (sum, item) => sum + (item.disenchantCurrency === 'orange' ? positiveInt(item.disenchantValue) * item.count : 0),
    0
  )

  return {
    ...base,
    ok: true,
    useCount,
    leftoverCount: leftoverUnits.length,
    leftoverItems,
    leftoverBlueEssence,
    leftoverOrangeEssence,
    groups,
  }
}

function planFingerprint(plan) {
  if (!plan) return ''
  return [
    plan.mode,
    plan.selectedCount,
    plan.useCount,
    plan.leftoverCount,
    plan.totalBlueEssence,
    normalizePicks(plan.picks)
      .map((pick) => `${pick.lootId}:${pick.count}`)
      .join(','),
    (plan.groups || []).map((group) => (group.lootIds || []).join('+')).join('|'),
  ].join(';')
}

module.exports = {
  CHAMPION_SHARD_TYPE,
  DEFAULT_REROLL_SIZE,
  REROLL_KIND_LABELS,
  rerollKindOfType,
  rerollKindOfItem,
  rerollKindLabel,
  normalizePicks,
  compareUnits,
  aggregateUnits,
  summarizeItems,
  buildPlan,
  planFingerprint,
}
