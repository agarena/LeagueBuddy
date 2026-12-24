'use strict'

// 选人自动配置的纯函数：英雄选择评分、召唤师技能、符文、出装方案与对线建议。
// 不读写文件、不发请求；输入全部由调用方传入，输出可直接交给 core/client/room.js 的 planAction。
// 数据字段口径：
// - 熟练度来自 core/usage.js 的 buildUsage().champions：{ championId, masteryLevel, masteryPoints, games, winRate, recent30, recent7 }
// - OP.GG 列表来自 core/in-game/opgg-kr.js 的 getModeData().list：[{ championId, positions: [{ role, play, winRate, pickRate, roleRate, tier, counters }] }]
// - OP.GG 详情来自 getChampionDetails()：{ summary, spells, runes, items: { starter, boots, core, last }, counters }

const FLASH_SPELL_ID = 4
const SMITE_SPELL_ID = 11
const TELEPORT_SPELL_ID = 12
const IGNITE_SPELL_ID = 14
const HEAL_SPELL_ID = 7
const GHOST_SPELL_ID = 6
const EXHAUST_SPELL_ID = 3
const BARRIER_SPELL_ID = 21
const CLEANSE_SPELL_ID = 1

const SPELL_NAMES = Object.freeze({
  [FLASH_SPELL_ID]: '闪现',
  [SMITE_SPELL_ID]: '惩戒',
  [TELEPORT_SPELL_ID]: '传送',
  [IGNITE_SPELL_ID]: '点燃',
  [HEAL_SPELL_ID]: '治疗',
  [GHOST_SPELL_ID]: '疾跑',
  [EXHAUST_SPELL_ID]: '虚弱',
  [BARRIER_SPELL_ID]: '屏障',
  [CLEANSE_SPELL_ID]: '净化',
})

// 位置口径：内部统一用 top / jungle / mid / bottom / utility（与 habits.preferredChampions 一致）
const ROLE_ALIASES = Object.freeze({
  top: 'top',
  jungle: 'jungle',
  jg: 'jungle',
  mid: 'mid',
  middle: 'mid',
  bottom: 'bottom',
  bot: 'bottom',
  adc: 'bottom',
  utility: 'utility',
  support: 'utility',
  sup: 'utility',
})

const ROLE_LABELS = Object.freeze({
  top: '上路',
  jungle: '打野',
  mid: '中路',
  bottom: '下路',
  utility: '辅助',
})

// OP.GG positions[].role → 内部位置
const OPGG_ROLE_TO_KEY = Object.freeze({
  TOP: 'top',
  JUNGLE: 'jungle',
  MID: 'mid',
  ADC: 'bottom',
  BOTTOM: 'bottom',
  SUPPORT: 'utility',
  UTILITY: 'utility',
})

const ROLE_DEFAULT_SPELL = Object.freeze({
  top: TELEPORT_SPELL_ID,
  jungle: SMITE_SPELL_ID,
  mid: IGNITE_SPELL_ID,
  bottom: HEAL_SPELL_ID,
  utility: IGNITE_SPELL_ID,
})

const TIER_BONUS = Object.freeze({ T1: 4, T2: 3, T3: 2, T4: 1, T5: 0 })

function normalizeRole(value) {
  const raw = String(value == null ? '' : value).trim().toLowerCase()
  return ROLE_ALIASES[raw] || ''
}

function roleLabel(role) {
  return ROLE_LABELS[normalizeRole(role)] || ''
}

function toPositiveInt(value) {
  const n = Number(value)
  return Number.isInteger(n) && n > 0 ? n : 0
}

function cleanIdList(list) {
  const out = []
  for (const raw of Array.isArray(list) ? list : []) {
    const id = toPositiveInt(raw && typeof raw === 'object' ? (raw.championId != null ? raw.championId : raw.id) : raw)
    if (id > 0 && !out.includes(id)) out.push(id)
  }
  return out
}

function normalizePreferred(preferred) {
  const source = preferred && typeof preferred === 'object' ? preferred : {}
  if (Array.isArray(preferred)) {
    return { all: cleanIdList(preferred), top: [], jungle: [], mid: [], bottom: [], utility: [] }
  }
  const out = { all: cleanIdList(source.all) }
  for (const role of Object.keys(ROLE_LABELS)) out[role] = cleanIdList(source[role])
  return out
}

function normalizeMasteryList(masteryList) {
  const rows = Array.isArray(masteryList)
    ? masteryList
    : (masteryList && Array.isArray(masteryList.champions) ? masteryList.champions : [])
  const map = new Map()
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    const id = toPositiveInt(row.championId != null ? row.championId : row.id)
    if (!id) continue
    map.set(id, {
      masteryLevel: Number(row.masteryLevel) || 0,
      masteryPoints: Number(row.masteryPoints) || 0,
      games: Number(row.games) || 0,
      winRate: Number(row.winRate) || 0,
      recent30: Number(row.recent30) || 0,
      recent7: Number(row.recent7) || 0,
    })
  }
  return map
}

function normalizeOpggEntries(opggRoles) {
  const list = Array.isArray(opggRoles)
    ? opggRoles
    : (opggRoles && Array.isArray(opggRoles.list)
        ? opggRoles.list
        : (opggRoles && typeof opggRoles === 'object' ? Object.values(opggRoles) : []))
  const map = new Map()
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue
    const id = toPositiveInt(entry.championId != null ? entry.championId : entry.id)
    if (!id) continue
    const positions = (Array.isArray(entry.positions) ? entry.positions : [])
      .filter((p) => p && typeof p === 'object')
      .map((p) => ({
        role: OPGG_ROLE_TO_KEY[String(p.role || '').toUpperCase()] || '',
        play: Number(p.play) || 0,
        winRate: Number(p.winRate) || 0,
        pickRate: Number(p.pickRate) || 0,
        roleRate: Number(p.roleRate) || 0,
        tier: String(p.tier || '').toUpperCase(),
      }))
      .filter((p) => p.role)
    map.set(id, positions)
  }
  return map
}

function opggRowForRole(positions, role) {
  if (!Array.isArray(positions) || !positions.length) return null
  if (role) {
    const hit = positions.find((p) => p.role === role)
    if (hit) return hit
  }
  return positions.slice().sort((a, b) => b.roleRate - a.roleRate || b.play - a.play)[0] || null
}

function masteryScoreOf(row) {
  if (!row) return { score: 0, parts: [] }
  const parts = []
  let score = row.masteryLevel * 5
  if (row.masteryLevel > 0) parts.push(`熟练度 ${row.masteryLevel} 级`)
  score += Math.min(15, row.masteryPoints / 20000)
  if (row.masteryPoints >= 20000) parts.push(`精通 ${Math.round(row.masteryPoints / 10000)} 万`)
  score += Math.min(10, row.recent30 * 2)
  if (row.recent30 > 0) parts.push(`近期 ${row.recent30} 场`)
  if (row.winRate > 0) score += Math.max(-4, Math.min(4, (row.winRate - 0.5) * 20))
  return { score, parts }
}

function opggScoreOf(positions, role) {
  if (!positions || !positions.length) return { score: 0, parts: [], offRole: false, row: null }
  const row = role ? positions.find((p) => p.role === role) : null
  if (!row) {
    return { score: -1, parts: [], offRole: true, row: null }
  }
  const parts = []
  let score = 0
  const tierBonus = TIER_BONUS[row.tier] || 0
  if (tierBonus) {
    score += tierBonus
    parts.push(`OP.GG ${row.tier}`)
  }
  if (row.winRate > 0) {
    score += Math.max(-6, Math.min(6, (row.winRate - 0.5) * 100 * 1.2))
    parts.push(`胜率 ${(row.winRate * 100).toFixed(1)}%`)
  }
  if (row.pickRate > 0) {
    score += Math.min(3, row.pickRate * 100 * 0.15)
    parts.push(`登场率 ${(row.pickRate * 100).toFixed(1)}%`)
  }
  return { score, parts, offRole: false, row }
}

function preferredScoreOf(preferred, championId, role) {
  const roleList = role ? preferred[role] || [] : []
  const allList = preferred.all || []
  const roleIndex = roleList.indexOf(championId)
  const allIndex = allList.indexOf(championId)
  if (roleIndex < 0 && allIndex < 0) return { score: 0, part: '' }
  let score = 0
  if (roleIndex >= 0) score += Math.max(4, 8 - roleIndex)
  if (allIndex >= 0) score += Math.max(2, 4 - allIndex)
  return { score, part: roleIndex >= 0 ? `${roleLabel(role)}偏好列表` : '常用偏好列表' }
}

// 阵容启发式：只按调用方给的英雄标签（如 ['tank','ap','ad']）判断缺什么，标签缺失时不加分
function teamCompScoreOf(traits, championId, teamChampionIds) {
  if (!traits || typeof traits !== 'object') return { score: 0, part: '' }
  const ids = Array.isArray(teamChampionIds) ? teamChampionIds.map((id) => toPositiveInt(id)).filter(Boolean) : []
  const team = { tank: 0, ap: 0, ad: 0 }
  for (const id of ids) {
    const tags = traits[id] || traits[String(id)]
    if (!tags) continue
    const list = Array.isArray(tags) ? tags : Object.keys(tags).filter((k) => tags[k])
    for (const tag of list) {
      const key = String(tag).toLowerCase()
      if (key in team) team[key] += 1
    }
  }
  const raw = traits[championId] || traits[String(championId)]
  if (!raw) return { score: 0, part: '' }
  const ownList = Array.isArray(raw) ? raw : Object.keys(raw).filter((k) => raw[k])
  const own = new Set(ownList.map((tag) => String(tag).toLowerCase()))
  const notes = []
  let score = 0
  if (team.tank === 0 && own.has('tank')) {
    score += 3
    notes.push('补前排')
  }
  if (team.ap === 0 && own.has('ap')) {
    score += 2
    notes.push('补 AP')
  }
  if (team.ad === 0 && own.has('ad')) {
    score += 2
    notes.push('补 AD')
  }
  if (team.tank >= 2 && own.has('tank')) {
    score -= 2
    notes.push('前排已足')
  }
  if (team.ap >= 3 && own.has('ap')) {
    score -= 2
    notes.push('AP 已多')
  }
  if (team.ad >= 3 && own.has('ad')) {
    score -= 2
    notes.push('AD 已多')
  }
  return { score, part: notes.join('、') }
}

function round2(value) {
  return Math.round(Number(value) * 100) / 100
}

function chooseChampion({
  role,
  teamChampionIds = [],
  enemyChampionIds = [],
  bannedIds = [],
  preferred = null,
  masteryList = null,
  opggRoles = null,
  ownedChampionIds = null,
  championTraits = null,
} = {}) {
  const roleKey = normalizeRole(role)
  const excluded = new Set([
    ...cleanIdList(teamChampionIds),
    ...cleanIdList(enemyChampionIds),
    ...cleanIdList(bannedIds),
  ])
  const owned = ownedChampionIds == null ? null : new Set(cleanIdList(ownedChampionIds))
  const pref = normalizePreferred(preferred)
  const mastery = normalizeMasteryList(masteryList)
  const opgg = normalizeOpggEntries(opggRoles)

  const universe = new Set()
  if (owned) {
    for (const id of owned) universe.add(id)
  } else {
    for (const id of pref.all) universe.add(id)
    for (const key of Object.keys(ROLE_LABELS)) for (const id of pref[key]) universe.add(id)
    for (const id of mastery.keys()) universe.add(id)
    for (const id of opgg.keys()) universe.add(id)
  }

  const candidates = [...universe].filter((id) => id > 0 && !excluded.has(id))
  if (!candidates.length) return null

  const scores = candidates.map((championId) => {
    const masteryInfo = masteryScoreOf(mastery.get(championId) || null)
    const opggInfo = opggScoreOf(opgg.get(championId) || null, roleKey)
    const prefInfo = preferredScoreOf(pref, championId, roleKey)
    const compInfo = teamCompScoreOf(championTraits, championId, teamChampionIds)
    const total = masteryInfo.score + opggInfo.score + prefInfo.score + compInfo.score
    const parts = []
    if (prefInfo.part) parts.push(prefInfo.part)
    if (masteryInfo.parts.length) parts.push(masteryInfo.parts.join('、'))
    if (opggInfo.parts.length) parts.push(opggInfo.parts.join('、'))
    if (opggInfo.offRole) parts.push('非本位置常用英雄')
    if (compInfo.part) parts.push(compInfo.part)
    return {
      championId,
      score: round2(total),
      breakdown: {
        mastery: round2(masteryInfo.score),
        opgg: round2(opggInfo.score),
        preferred: round2(prefInfo.score),
        teamComp: round2(compInfo.score),
      },
      parts,
    }
  })
  scores.sort((a, b) => b.score - a.score || a.championId - b.championId)
  const best = scores[0]
  const reasonParts = best.parts.length ? best.parts : ['综合评分最高']
  const reason = `选择英雄 ${best.championId}（评分 ${best.score}）：${reasonParts.join('；')}`
  return {
    championId: best.championId,
    reason,
    scores: scores.map((row) => ({
      championId: row.championId,
      score: row.score,
      breakdown: row.breakdown,
      reason: row.parts.join('；'),
    })),
  }
}

function normalizeFlashSlot(flashSlot) {
  return String(flashSlot == null ? '' : flashSlot).trim().toUpperCase() === 'D' ? 'D' : 'F'
}

function pickOtherSpell({ role, opggDetail }) {
  const rows = opggDetail && Array.isArray(opggDetail.spells) ? opggDetail.spells : []
  const sorted = rows
    .filter((row) => row && Array.isArray(row.ids))
    .slice()
    .sort((a, b) => (Number(b.play) || 0) - (Number(a.play) || 0) || (Number(b.winRate) || 0) - (Number(a.winRate) || 0))
  for (const row of sorted) {
    const ids = row.ids.map((id) => toPositiveInt(id)).filter(Boolean)
    const other = ids.find((id) => id !== FLASH_SPELL_ID)
    if (other) return { spellId: other, source: 'opgg' }
  }
  const roleKey = normalizeRole(role)
  const fallback = ROLE_DEFAULT_SPELL[roleKey] || IGNITE_SPELL_ID
  return { spellId: fallback, source: 'role' }
}

function buildSummonerSpellPlan({ championId, role, opggDetail = null, flashSlot = 'F' } = {}) {
  const slot = normalizeFlashSlot(flashSlot)
  const picked = pickOtherSpell({ role, opggDetail })
  const spell1Id = slot === 'D' ? FLASH_SPELL_ID : picked.spellId
  const spell2Id = slot === 'D' ? picked.spellId : FLASH_SPELL_ID
  const otherName = SPELL_NAMES[picked.spellId] || `技能 ${picked.spellId}`
  const sourceText = picked.source === 'opgg' ? '按 OP.GG 常用技能' : `按${roleLabel(role) || '位置'}默认习惯`
  const reason = `${sourceText}：闪现 + ${otherName}（闪现放 ${slot}${slot === 'D' ? '（spell1Id）' : '（spell2Id）'}）${championId ? `，英雄 ${championId}` : ''}`
  return { spell1Id, spell2Id, reason }
}

function bestRuneRow(rows) {
  const list = (Array.isArray(rows) ? rows : [])
    .filter((row) => row && (toPositiveInt(row.primaryPageId) || (Array.isArray(row.primaryRuneIds) && row.primaryRuneIds.length)))
  if (!list.length) return null
  return list.slice().sort((a, b) => (Number(b.play) || 0) - (Number(a.play) || 0) || (Number(b.winRate) || 0) - (Number(a.winRate) || 0))[0]
}

function buildRunePlan({ championId, role, habits = null, opggDetail = null } = {}) {
  const h = habits && typeof habits === 'object' ? habits : {}
  const existingId = toPositiveInt(h.runePageId)
  if (existingId > 0) {
    return { pageId: existingId, page: null, reason: `沿用已有符文页 ${existingId}` }
  }
  const row = bestRuneRow(opggDetail && opggDetail.runes)
  if (!row) return null
  const primaryStyleId = toPositiveInt(row.primaryPageId)
  if (!primaryStyleId) return null
  const selectedPerkIds = [
    ...cleanIdList(row.primaryRuneIds),
    ...cleanIdList(row.secondaryRuneIds),
    ...cleanIdList(row.statModIds),
  ]
  if (!selectedPerkIds.length) return null
  const subStyleId = toPositiveInt(row.secondaryPageId)
  const roleKey = normalizeRole(role)
  const page = {
    pageName: `LeagueBuddy${roleLabel(roleKey) ? ` ${roleLabel(roleKey)}` : ''}${championId ? ` ${championId}` : ''}`,
    primaryStyleId,
    subStyleId,
    selectedPerkIds,
    current: true,
  }
  const winText = row.winRate > 0 ? `，胜率 ${(row.winRate * 100).toFixed(1)}%` : ''
  const reason = `按 OP.GG 符文（主系 ${primaryStyleId} / 副系 ${subStyleId || '-'}${winText}）写入当前符文页`
  return { pageId: 0, page, reason }
}

function pickTopBuildRow(rows) {
  const list = (Array.isArray(rows) ? rows : [])
    .filter((row) => row && Array.isArray(row.ids) && row.ids.length)
  if (!list.length) return null
  return list.slice().sort((a, b) => (Number(b.play) || 0) - (Number(a.play) || 0) || (Number(b.winRate) || 0) - (Number(a.winRate) || 0))[0]
}

function itemBlock(type, rows) {
  const row = pickTopBuildRow(rows)
  if (!row) return null
  const items = cleanIdList(row.ids).map((id) => ({ id: String(id), count: 1 }))
  if (!items.length) return null
  return { type, items }
}

function buildItemSetPlan({ championId, role, opggDetail = null, habits = null, summonerId = 0 } = {}) {
  const h = habits && typeof habits === 'object' ? habits : {}
  const existingId = toPositiveInt(h.itemSetId)
  if (existingId > 0) {
    return { itemSet: { id: existingId }, reason: `沿用已有出装方案（ID ${existingId}）` }
  }
  const items = opggDetail && opggDetail.items && typeof opggDetail.items === 'object' ? opggDetail.items : {}
  const blocks = [
    itemBlock('出门装', items.starter),
    itemBlock('鞋子', items.boots),
    itemBlock('核心装', items.core),
    itemBlock('后期装', items.last),
  ].filter(Boolean)
  if (!blocks.length) return null
  const roleKey = normalizeRole(role)
  const championIdNum = toPositiveInt(championId)
  const title = `LeagueBuddy 推荐出装${roleLabel(roleKey) ? ` · ${roleLabel(roleKey)}` : ''}${championIdNum ? ` · ${championIdNum}` : ''}`
  const itemSet = {
    title,
    type: 'custom',
    map: 'SR',
    mode: 'CLASSIC',
    sortrank: 0,
    startedFrom: 'blank',
    associatedChampions: championIdNum ? [championIdNum] : [],
    associatedMaps: [11],
    blocks,
  }
  if (toPositiveInt(summonerId)) itemSet.summonerId = toPositiveInt(summonerId)
  const reason = `按 OP.GG 出装组装 ${blocks.length} 组装备（${blocks.map((b) => b.type).join(' / ')}）`
  return { itemSet, reason }
}

function masteryInfoForLane(mastery) {
  if (!mastery || typeof mastery !== 'object') return null
  const level = Number(mastery.masteryLevel) || 0
  const points = Number(mastery.masteryPoints) || 0
  const games = Number(mastery.games) || 0
  if (!level && !points && !games) return null
  return { level, points, games, winRate: Number(mastery.winRate) || 0, recent30: Number(mastery.recent30) || 0 }
}

function buildLaneAdvice({ role, selfChampionId, enemyChampionId, opggDetail = null, mastery = null, teamComp = null } = {}) {
  let score = 0
  const reasons = []
  const enemyDetail = opggDetail && typeof opggDetail === 'object' ? opggDetail : null
  const selfId = toPositiveInt(selfChampionId)
  const enemyId = toPositiveInt(enemyChampionId)

  // opggDetail 是敌方英雄的详情：counters 为「克制该敌方英雄」的英雄列表（与 core/in-game/suggestion.js 口径一致）
  if (enemyDetail && selfId && Array.isArray(enemyDetail.counters)) {
    const counter = enemyDetail.counters.find((row) => row && toPositiveInt(row.championId) === selfId)
    if (counter) {
      score += 2
      const wr = Number(counter.winRate) || 0
      reasons.push(wr > 0 ? `所选英雄是敌方克制位（对位胜率 ${(wr * 100).toFixed(1)}%）` : '所选英雄在敌方克制列表内')
    }
  }

  const enemyWinRate = enemyDetail && enemyDetail.summary ? Number(enemyDetail.summary.winRate) || 0 : 0
  if (enemyWinRate > 0) {
    if (enemyWinRate <= 0.485) {
      score += 1
      reasons.push(`敌方英雄 OP.GG 胜率偏低（${(enemyWinRate * 100).toFixed(1)}%）`)
    } else if (enemyWinRate >= 0.52) {
      score -= 1
      reasons.push(`敌方英雄 OP.GG 胜率偏高（${(enemyWinRate * 100).toFixed(1)}%）`)
    }
  }

  const selfMastery = masteryInfoForLane(mastery)
  if (selfMastery) {
    if (selfMastery.level >= 10 || selfMastery.points >= 100000) {
      score += 1
      reasons.push(`英雄熟练度高（等级 ${selfMastery.level}，精通 ${Math.round(selfMastery.points / 10000)} 万）`)
    } else if (selfMastery.level <= 2 && selfMastery.games < 5) {
      score -= 1
      reasons.push('英雄熟练度偏低')
    }
  }

  let level = 'even'
  if (score >= 1) level = 'advantage'
  else if (score <= -1) level = 'disadvantage'

  const roleKey = normalizeRole(role)
  const laneText = roleLabel(roleKey) ? `${roleLabel(roleKey)}对线` : '对线'
  let text = ''
  if (level === 'advantage') text = `${laneText}占优，可以压线`
  else if (level === 'disadvantage') text = `${laneText}偏劣，稳健补刀等支援`
  else text = `${laneText}均势，稳住补刀找机会`

  if (teamComp && typeof teamComp === 'object') {
    const tank = Number(teamComp.tank)
    const ap = Number(teamComp.ap)
    const ad = Number(teamComp.ad)
    if (Number.isFinite(tank) && tank === 0) reasons.push('队伍缺少前排')
    if (Number.isFinite(ap) && ap === 0) reasons.push('队伍缺少 AP')
    if (Number.isFinite(ad) && ad === 0) reasons.push('队伍缺少 AD')
  }

  if (!reasons.length) {
    reasons.push(enemyDetail ? '双方暂无足够数据，按均势处理' : '缺少对位数据，按均势处理')
  }

  return {
    level,
    text,
    reason: reasons.join('；'),
  }
}

module.exports = {
  FLASH_SPELL_ID,
  SMITE_SPELL_ID,
  SPELL_NAMES,
  ROLE_LABELS,
  normalizeRole,
  roleLabel,
  normalizePreferred,
  normalizeMasteryList,
  normalizeOpggEntries,
  normalizeFlashSlot,
  chooseChampion,
  buildSummonerSpellPlan,
  buildRunePlan,
  buildItemSetPlan,
  buildLaneAdvice,
}
