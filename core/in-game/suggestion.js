'use strict'

const { roleLabel, selectRoleRows } = require('./opgg-kr')

function championName(championId, names) {
  const id = Number(championId)
  if (!Number.isFinite(id)) return ''
  if (names && typeof names === 'object') {
    if (names.names && names.names[String(id)]) return names.names[String(id)]
    if (names[String(id)]) return names[String(id)]
  }
  return ''
}

function counterNames(row, names, limit = 3) {
  const out = []
  for (const counter of (row && row.counters) || []) {
    const name = championName(counter.championId, names)
    if (!name || out.includes(name)) continue
    out.push(name)
    if (out.length >= limit) break
  }
  return out
}

function buildSuggestionLines({ championId, entry, names, options } = {}) {
  const name = championName(championId, names) || `英雄${championId || ''}`.trim()
  const rows = selectRoleRows(entry, options)
  if (!rows.length) return [`${name}，暂无韩服数据`]
  return rows.map((row) => {
    const label = roleLabel(row.role)
    const tier = row.tier || ''
    const counters = counterNames(row, names)
    if (!counters.length) return `${name}，${label}${tier}，暂无克制数据`
    return `${name}，${label}${tier}，建议选择：${counters.join('、')}`
  })
}

function buildSuggestionPreview({ entry, names } = {}) {
  const rows = selectRoleRows(entry)
  return rows.map((row) => ({
    role: row.role,
    roleLabel: roleLabel(row.role),
    tier: row.tier,
    roleRate: row.roleRate,
    play: row.play,
    winRate: row.winRate,
    counters: counterNames(row, names).map((name, index) => ({ name, counter: row.counters[index] || null })),
  }))
}

module.exports = {
  championName,
  counterNames,
  buildSuggestionLines,
  buildSuggestionPreview,
}
