'use strict'

const CLASSIC_ID_MIN = 60000
const CLASSIC_ID_MAX = 62000

function isClassicChampion(c) {
  if (!c || !c.id) return true
  if (c.id <= 0) return true
  if (c.relatedPrimeItemId && c.relatedPrimeItemId > 0) return true
  if (c.relatedPrimeContentId) return true
  if (/^Jade_/i.test(c.alias || '')) return true
  if (c.id >= CLASSIC_ID_MIN && c.id < CLASSIC_ID_MAX) return true
  return false
}

function isClassicSkinId(skinId) {
  const id = Number(skinId)
  if (!id || id <= 0) return true
  const championId = Math.floor(id / 1000)
  return championId >= CLASSIC_ID_MIN && championId < CLASSIC_ID_MAX
}

function dedupeByName(list, keyFn = (x) => x.name) {
  const best = new Map()
  let removed = 0
  for (const item of list) {
    const k = keyFn(item)
    const prev = best.get(k)
    if (!prev) {
      best.set(k, item)
    } else {
      removed += 1
      const curId = item.id ?? 0
      const prevId = prev.id ?? 0
      if (curId < prevId) best.set(k, item)
    }
  }
  return { list: [...best.values()], removed }
}

function filterChampions(raw) {
  const src = Array.isArray(raw) ? raw : []
  const kept = src.filter((c) => !isClassicChampion(c))
  const variantRemoved = src.length - kept.length
  const { list, removed: dedupeRemoved } = dedupeByName(kept)
  return {
    list,
    removed: {
      variant: variantRemoved,
      dedupe: dedupeRemoved,
      total: variantRemoved + dedupeRemoved,
    },
  }
}

function filterSkins(rawMap) {
  const out = {}
  let removed = 0
  for (const k of Object.keys(rawMap || {})) {
    const s = rawMap[k]
    if (!s || !s.id) continue
    if (isClassicSkinId(s.id) || s.isBase === undefined) {
      // isBase undefined 说明结构异常，跳过
    }
    if (isClassicSkinId(s.id)) {
      removed += 1
      continue
    }
    out[k] = s
  }
  return { map: out, removed }
}

module.exports = {
  isClassicChampion,
  isClassicSkinId,
  dedupeByName,
  filterChampions,
  filterSkins,
  CLASSIC_ID_MIN,
  CLASSIC_ID_MAX,
}
