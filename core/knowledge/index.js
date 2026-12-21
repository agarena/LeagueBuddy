'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { createKnowledgeSearch } = require('./search')

const DEFAULT_DATA_PATH = path.join(__dirname, '..', '..', 'data', 'knowledge.json')
const DEFAULT_ROLES = ['subject', 'object']
const EMPTY_SCOPE = {
  mode: 'aram-mayhem',
  label: '海克斯大乱斗',
  queues: [2400, 2410, 2450],
  gameModes: ['KIWI', 'KIWI_JADE'],
}

function normalizeIds(values) {
  const list = Array.isArray(values) ? values : values == null ? [] : [values]
  const out = []
  for (const value of list) {
    const n = Number(value)
    if (Number.isFinite(n) && n > 0 && !out.includes(n)) out.push(n)
  }
  return out
}

function normalizeRoles(roles, includeContext) {
  const base = Array.isArray(roles) && roles.length ? roles : DEFAULT_ROLES
  const out = base.filter((role) => role === 'subject' || role === 'object' || role === 'context')
  if (includeContext && !out.includes('context')) out.push('context')
  return out.length ? out : DEFAULT_ROLES
}

function createKnowledgeStore(snapshot, meta = {}) {
  const doc = snapshot && typeof snapshot === 'object' ? snapshot : {}
  const facts = Array.isArray(doc.facts) ? doc.facts : []
  const byKey = new Map()

  facts.forEach((fact, factIndex) => {
    for (const entity of fact.entities || []) {
      if (!entity || !entity.id_key || entity.id_status !== 'matched') continue
      let rows = byKey.get(entity.id_key)
      if (!rows) {
        rows = []
        byKey.set(entity.id_key, rows)
      }
      rows.push({ factIndex, role: entity.role })
    }
  })

  function query(options = {}) {
    const opts = options && typeof options === 'object' ? options : {}
    const roles = normalizeRoles(opts.roles, opts.includeContext === true)
    const championIds = normalizeIds([opts.championId, ...(Array.isArray(opts.championIds) ? opts.championIds : [])])
    const augmentIds = normalizeIds([opts.augmentId, ...(Array.isArray(opts.augmentIds) ? opts.augmentIds : opts.augmentIds != null ? [opts.augmentIds] : [])])
    const itemIds = normalizeIds([opts.itemId, ...(Array.isArray(opts.itemIds) ? opts.itemIds : opts.itemIds != null ? [opts.itemIds] : [])])
    const wanted = new Set()
    for (const id of championIds) wanted.add(`champion:${id}`)
    for (const id of augmentIds) wanted.add(`hextech:${id}`)
    for (const id of itemIds) wanted.add(`item:${id}`)
    if (Array.isArray(opts.entities)) {
      for (const item of opts.entities) {
        if (!item || !item.type) continue
        const id = Number(item.id ?? item.riotId ?? item.riot_id)
        if (Number.isFinite(id) && id > 0) wanted.add(`${item.type}:${id}`)
      }
    }

    const context = { championIds, augmentIds, itemIds, roles }
    if (!wanted.size) return { context, total: 0, facts: [] }

    const matched = []
    const seen = new Set()
    const roleSet = new Set(roles)
    for (const key of wanted) {
      for (const row of byKey.get(key) || []) {
        if (!roleSet.has(row.role) || seen.has(row.factIndex)) continue
        seen.add(row.factIndex)
        const fact = facts[row.factIndex]
        const matchedEntities = (fact.entities || [])
          .filter((e) => e && e.id_key && wanted.has(e.id_key) && roleSet.has(e.role))
          .map((e) => ({
            type: e.type,
            riot_id: e.riot_id,
            id_key: e.id_key,
            role: e.role,
            name: e.name,
            canonical_name: e.canonical_name || null,
          }))
        if (!matchedEntities.length) continue
        matched.push({
          ...fact,
          matched_entities: matchedEntities,
          matched_count: matchedEntities.length,
        })
      }
    }

    matched.sort(
      (a, b) =>
        b.matched_count - a.matched_count ||
        String(b.upload_date || '').localeCompare(String(a.upload_date || '')) ||
        Number(a.t_start || 0) - Number(b.t_start || 0) ||
        String(a.bvid || '').localeCompare(String(b.bvid || ''))
    )
    return { context, total: matched.length, facts: matched }
  }

  function byEntity(type, id, options = {}) {
    return query({ ...options, entities: [{ type, id }] })
  }

  function getMeta() {
    return {
      available: true,
      schema_version: doc.schema_version || 1,
      generated_at: doc.generated_at || null,
      scope: doc.scope || EMPTY_SCOPE,
      source: doc.source || null,
      stats: doc.stats || null,
      fact_count: facts.length,
      indexed_entity_keys: byKey.size,
      ...meta,
    }
  }

  return { query, byEntity, getMeta }
}

function readDataJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

function loadKnowledgeStore(filePath = DEFAULT_DATA_PATH, options = {}) {
  const target = filePath || DEFAULT_DATA_PATH
  let snapshot = null
  let error = null
  try {
    snapshot = JSON.parse(fs.readFileSync(target, 'utf8'))
  } catch (e) {
    error = (e && e.message) || String(e)
    snapshot = { schema_version: 1, scope: EMPTY_SCOPE, stats: {}, facts: [] }
  }
  const store = createKnowledgeStore(snapshot, error ? { available: false, load_error: error, path: target } : { path: target })
  if (typeof options.log === 'function' && error) options.log('[knowledge] 读取快照失败：' + error)
  const dataDir = options.dataDir || path.dirname(target)
  const search = createKnowledgeSearch(snapshot, {
    championDoc: readDataJson(path.join(dataDir, 'champion-names.json')),
    itemDoc: readDataJson(path.join(dataDir, 'item-stats.json')),
    augmentDoc: readDataJson(path.join(dataDir, 'augments.json')),
    aliases: readDataJson(path.join(dataDir, 'knowledge-aliases.json')) || {},
  })
  return { ...store, ...search }
}

module.exports = {
  DEFAULT_DATA_PATH,
  DEFAULT_ROLES,
  EMPTY_SCOPE,
  createKnowledgeStore,
  loadKnowledgeStore,
  normalizeIds,
}
