'use strict'

const DEFAULT_ROLES = ['subject', 'object']

function norm(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s·•・]/g, '')
}

function tokenize(query) {
  return String(query ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .split(/\s+/)
    .map(norm)
    .filter(Boolean)
}

function normalizeType(value) {
  const raw = String(value ?? '').trim().toLowerCase()
  if (!raw || raw === 'all' || raw === '全部') return 'all'
  if (['champion', 'champions', 'hero', '英雄'].includes(raw)) return 'champion'
  if (['item', 'items', 'equipment', '装备'].includes(raw)) return 'item'
  if (['hextech', 'augment', 'augments', '海克斯'].includes(raw)) return 'hextech'
  return 'all'
}

function normalizeRoles(roles, includeContext) {
  const base = Array.isArray(roles) && roles.length ? roles : DEFAULT_ROLES
  const out = base.filter((role) => role === 'subject' || role === 'object' || role === 'context')
  if (includeContext && !out.includes('context')) out.push('context')
  return out.length ? out : DEFAULT_ROLES
}

function chooseItemId(ids) {
  const sorted = [...ids].sort((a, b) => a - b)
  return sorted.find((id) => id < 100000) ?? sorted[0]
}

function normalizeIdList(values) {
  const list = Array.isArray(values) ? values : values == null ? [] : [values]
  const out = []
  for (const value of list) {
    const n = Number(value)
    if (Number.isFinite(n) && n > 0 && !out.includes(n)) out.push(n)
  }
  return out
}

function compactStrings(list) {
  const out = []
  for (const value of list) {
    const text = String(value ?? '').trim()
    if (text && !out.includes(text)) out.push(text)
  }
  return out
}

function createKnowledgeSearch(snapshot, data = {}) {
  const facts = Array.isArray(snapshot && snapshot.facts) ? snapshot.facts : []
  const championDoc = data.championDoc || data.champions || {}
  const itemDoc = data.itemDoc || data.items || {}
  const augmentDoc = data.augmentDoc || data.augments || {}
  const aliasMap = data.aliases && typeof data.aliases === 'object' ? data.aliases : {}

  const aliasesByTarget = new Map()
  for (const [alias, target] of Object.entries(aliasMap)) {
    const key = norm(target)
    if (!key) continue
    if (!aliasesByTarget.has(key)) aliasesByTarget.set(key, [])
    aliasesByTarget.get(key).push(String(alias))
  }

  const namesByKey = new Map()
  for (const fact of facts) {
    for (const entity of (fact && fact.entities) || []) {
      if (!entity || !entity.id_key) continue
      if (!namesByKey.has(entity.id_key)) namesByKey.set(entity.id_key, [])
      const list = namesByKey.get(entity.id_key)
      list.push(entity.name, entity.name_raw, entity.canonical_name)
    }
  }

  function extraNames(key, canonicalName) {
    const out = []
    const keyNorm = norm(key)
    for (const alias of aliasesByTarget.get(norm(canonicalName)) || []) out.push(alias)
    for (const value of aliasesByTarget.get(keyNorm) || []) out.push(value)
    for (const value of namesByKey.get(key) || []) out.push(value)
    return compactStrings(out.filter((name) => norm(name) !== norm(canonicalName)))
  }

  function makeEntry(type, id, name, extra = {}) {
    const canonical = String(name || '').trim()
    const baseAliases = compactStrings([extra.title, extra.englishAlias, ...(extra.aliases || [])]).filter(
      (alias) => norm(alias) !== norm(canonical)
    )
    const entry = {
      type,
      id,
      id_key: `${type}:${id}`,
      name: canonical,
      title: extra.title || '',
      aliases: baseAliases,
    }
    entry._searchNames = compactStrings([canonical, extra.title, extra.englishAlias, ...(extra.aliases || [])])
    entry._searchText = entry._searchNames.map(norm).join('|')
    return entry
  }

  const champions = []
  const championById = new Map()
  for (const [idKey, officialName] of Object.entries((championDoc && championDoc.names) || {})) {
    const id = Number(idKey)
    if (!Number.isFinite(id) || !officialName) continue
    const title = (championDoc.titles && championDoc.titles[idKey]) || ''
    const englishAlias = (championDoc.aliases && championDoc.aliases[idKey]) || ''
    const aliases = extraNames(`champion:${id}`, officialName)
    const entry = makeEntry('champion', id, officialName, { title, englishAlias, aliases })
    champions.push(entry)
    championById.set(id, entry)
  }

  const itemGroups = new Map()
  for (const [idKey, item] of Object.entries((itemDoc && itemDoc.items) || {})) {
    const id = Number(idKey)
    const name = String((item && item.name) || '').trim()
    if (!Number.isFinite(id) || !name || /[<>]/.test(name)) continue
    if (!itemGroups.has(name)) itemGroups.set(name, [])
    itemGroups.get(name).push(id)
  }
  const items = []
  const itemById = new Map()
  for (const [name, ids] of itemGroups) {
    const id = chooseItemId(ids)
    const entry = makeEntry('item', id, name, { aliases: extraNames(`item:${id}`, name) })
    items.push(entry)
    itemById.set(id, entry)
  }

  const hextech = []
  const hextechById = new Map()
  for (const [idKey, aug] of Object.entries((augmentDoc && augmentDoc.augments) || {})) {
    const id = Number(idKey)
    const name = String((aug && aug.name) || '').trim()
    if (!Number.isFinite(id) || !name) continue
    const entry = makeEntry('hextech', id, name, { aliases: extraNames(`hextech:${id}`, name) })
    hextech.push(entry)
    hextechById.set(id, entry)
  }

  const catalogByType = { champion: champions, item: items, hextech: hextech }
  const catalogById = { champion: championById, item: itemById, hextech: hextechById }
  const allByIdKey = new Map()
  for (const type of ['champion', 'item', 'hextech']) {
    for (const entry of catalogByType[type]) allByIdKey.set(entry.id_key, entry)
  }

  function publicEntry(entry) {
    const out = {
      type: entry.type,
      id: entry.id,
      id_key: entry.id_key,
      name: entry.name,
      aliases: entry.aliases.slice(),
    }
    if (entry.title) out.title = entry.title
    return out
  }

  function matchesTokens(text, tokens) {
    return tokens.every((token) => text.includes(token))
  }

  function searchEntities(options = {}) {
    const opts = options && typeof options === 'object' ? options : {}
    const type = normalizeType(opts.type)
    const tokens = tokenize(opts.query)
    const rosterList = Array.isArray(opts.roster) ? opts.roster : []
    const rosterRank = new Map()
    const rosterTeam = new Map()
    rosterList.forEach((row, index) => {
      const id = Number(row && (row.championId ?? row.champion_id ?? row.id))
      if (!Number.isFinite(id) || id <= 0 || rosterRank.has(id)) return
      rosterRank.set(id, index)
      rosterTeam.set(id, row.team || (index === 0 ? 'self' : ''))
    })

    function filterCatalog(typeKey) {
      if (type !== 'all' && type !== typeKey) return []
      const rows = catalogByType[typeKey].filter((entry) => !tokens.length || matchesTokens(entry._searchText, tokens))
      return rows.map((entry) => {
        const out = publicEntry(entry)
        if (typeKey === 'champion') {
          const rank = rosterRank.has(entry.id) ? rosterRank.get(entry.id) : null
          out.roster_rank = rank
          out.team = rank == null ? null : rosterTeam.get(entry.id) || null
        }
        return out
      })
    }

    const championRows = filterCatalog('champion')
    if (championRows.length) {
      championRows.sort((a, b) => {
        const ar = a.roster_rank == null ? 9999 : a.roster_rank
        const br = b.roster_rank == null ? 9999 : b.roster_rank
        if (ar !== br) return ar - br
        return String(a.name).localeCompare(String(b.name), 'zh') || a.id - b.id
      })
    }
    const itemRows = filterCatalog('item').sort(
      (a, b) => String(a.name).localeCompare(String(b.name), 'zh') || a.id - b.id
    )
    const hextechRows = filterCatalog('hextech').sort(
      (a, b) => String(a.name).localeCompare(String(b.name), 'zh') || a.id - b.id
    )
    return {
      query: String(opts.query ?? ''),
      type,
      total: championRows.length + itemRows.length + hextechRows.length,
      counts: { champion: championRows.length, item: itemRows.length, hextech: hextechRows.length },
      roster: rosterList.map((row, index) => ({
        championId: Number(row && (row.championId ?? row.champion_id ?? row.id)) || 0,
        championName: row && row.championName ? String(row.championName) : '',
        team: row && row.team ? row.team : index === 0 ? 'self' : '',
        order: index,
      })),
      entities: {
        champions: championRows,
        items: itemRows,
        hextech: hextechRows,
      },
    }
  }

  function resolveEntityIds(type, directIds, names) {
    const ids = normalizeIdList(directIds)
    const nameList = (Array.isArray(names) ? names : names == null ? [] : [names])
      .map((v) => String(v ?? '').trim())
      .filter(Boolean)
    let provided = ids.length > 0 || nameList.length > 0
    const idSet = new Set(ids)
    for (const rawName of nameList) {
      const tokens = tokenize(rawName)
      if (!tokens.length) continue
      const exact = catalogByType[type].filter((entry) => entry._searchNames.some((n) => norm(n) === norm(rawName)))
      const matched = exact.length
        ? exact
        : catalogByType[type].filter((entry) => matchesTokens(entry._searchText, tokens))
      for (const entry of matched) idSet.add(entry.id)
    }
    return { provided, ids: idSet }
  }

  function factSearchText(fact) {
    const parts = [fact.claim, fact.detail, fact.numbers, fact.verdict, fact.upload_date, fact.bvid]
    for (const entity of fact.entities || []) {
      parts.push(entity.name, entity.name_raw, entity.canonical_name)
      const entry = entity.id_key ? allByIdKey.get(entity.id_key) : null
      if (entry) parts.push(entry.title, ...entry.aliases)
    }
    return parts.map(norm).join('|')
  }

  function searchFacts(options = {}) {
    const opts = options && typeof options === 'object' ? options : {}
    const roles = normalizeRoles(opts.roles, opts.includeContext === true)
    const roleSet = new Set(roles)
    const tokens = tokenize(opts.query)
    const verdictFilter = typeof opts.verdict === 'string' && opts.verdict.trim() ? opts.verdict.trim() : ''

    const champGroup = resolveEntityIds(
      'champion',
      [...normalizeIdList(opts.championId), ...normalizeIdList(opts.championIds)],
      [...(Array.isArray(opts.championNames) ? opts.championNames : opts.championNames != null ? [opts.championNames] : []),
       ...(opts.championName != null ? [opts.championName] : [])]
    )
    const itemGroup = resolveEntityIds(
      'item',
      [...normalizeIdList(opts.itemId), ...normalizeIdList(opts.itemIds)],
      [...(Array.isArray(opts.itemNames) ? opts.itemNames : opts.itemNames != null ? [opts.itemNames] : []),
       ...(opts.itemName != null ? [opts.itemName] : [])]
    )
    const augGroup = resolveEntityIds(
      'hextech',
      [
        ...normalizeIdList(opts.augmentId),
        ...normalizeIdList(opts.augmentIds),
        ...normalizeIdList(opts.hextechId),
        ...normalizeIdList(opts.hextechIds),
      ],
      [...(Array.isArray(opts.augmentNames) ? opts.augmentNames : opts.augmentNames != null ? [opts.augmentNames] : []),
       ...(opts.augmentName != null ? [opts.augmentName] : []),
       ...(Array.isArray(opts.hextechNames) ? opts.hextechNames : opts.hextechNames != null ? [opts.hextechNames] : []),
       ...(opts.hextechName != null ? [opts.hextechName] : [])]
    )
    const groups = [
      { type: 'champion', ...champGroup },
      { type: 'item', ...itemGroup },
      { type: 'hextech', ...augGroup },
    ]
    const activeGroups = groups.filter((group) => group.provided)
    const impossible = activeGroups.some((group) => group.ids.size === 0)
    const activeIds = new Set()
    for (const group of activeGroups) for (const id of group.ids) activeIds.add(`${group.type}:${id}`)
    const hasFilters = activeGroups.length > 0

    const matchedRows = []
    if (!impossible) {
      for (const fact of facts) {
        if (verdictFilter && fact.verdict !== verdictFilter) continue
        if (tokens.length && !matchesTokens(factSearchText(fact), tokens)) continue
        const factEntities = fact.entities || []
        if (hasFilters) {
          const ok = activeGroups.every((group) =>
            factEntities.some(
              (entity) => entity && entity.role && roleSet.has(entity.role) && entity.id_key && group.ids.has(entity.riot_id) && entity.id_key.startsWith(`${group.type}:`)
            )
          )
          if (!ok) continue
        }
        const matchedEntities = hasFilters
          ? factEntities
              .filter((entity) => entity && entity.id_key && activeIds.has(entity.id_key) && roleSet.has(entity.role))
              .map((entity) => ({
                type: entity.type,
                riot_id: entity.riot_id,
                id_key: entity.id_key,
                role: entity.role,
                name: entity.name,
                canonical_name: entity.canonical_name || null,
              }))
          : []
        matchedRows.push({
          ...fact,
          matched_entities: matchedEntities,
          matched_count: matchedEntities.length,
        })
      }
    }

    if (hasFilters) {
      matchedRows.sort(
        (a, b) =>
          b.matched_count - a.matched_count ||
          String(b.upload_date || '').localeCompare(String(a.upload_date || '')) ||
          Number(a.t_start || 0) - Number(b.t_start || 0) ||
          String(a.bvid || '').localeCompare(String(b.bvid || ''))
      )
    } else {
      matchedRows.sort(
        (a, b) =>
          String(b.upload_date || '').localeCompare(String(a.upload_date || '')) ||
          Number(a.t_start || 0) - Number(b.t_start || 0) ||
          String(a.bvid || '').localeCompare(String(b.bvid || ''))
      )
    }

    const total = matchedRows.length
    const offset = Math.max(0, Number(opts.offset) || 0)
    const limitNum = Number(opts.limit)
    const limit = Number.isFinite(limitNum) && limitNum > 0 ? Math.floor(limitNum) : null
    const page = limit ? matchedRows.slice(offset, offset + limit) : offset ? matchedRows.slice(offset) : matchedRows

    return {
      query: String(opts.query ?? ''),
      filters: {
        championIds: [...champGroup.ids],
        itemIds: [...itemGroup.ids],
        augmentIds: [...augGroup.ids],
        roles,
        verdict: verdictFilter || null,
      },
      total,
      offset,
      limit,
      facts: page,
    }
  }

  return { searchEntities, searchFacts }
}

module.exports = { createKnowledgeSearch, tokenize, normalizeType }
