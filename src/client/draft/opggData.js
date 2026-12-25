// OP.GG 数据整理（对齐 League Akari 的 OP.GG 页面口径）：请求、榜单行、英雄详情、强化符文、平衡性调整与出装方案。
// 只做整理与格式化，不编数据；拿不到的字段保持 null，界面显示「—」。

export const OPGG_BASE = 'https://lol-api-champion.op.gg'

export const OPGG_MODES = [
  ['ranked', '单双排'],
  ['aram', '大乱斗'],
  ['aram_mayhem', '海克斯大乱斗'],
]

export const OPGG_REGIONS = [
  ['kr', '韩国'],
  ['global', '全球'],
  ['na', '北美'],
  ['euw', '欧洲西'],
  ['eune', '欧洲东北'],
  ['br', '巴西'],
  ['jp', '日本'],
  ['sea', '东南亚'],
  ['sg', '新加坡'],
  ['tw', '台湾'],
  ['vn', '越南'],
  ['th', '泰国'],
  ['id', '印尼'],
  ['ph', '菲律宾'],
  ['oce', '大洋洲'],
  ['tr', '土耳其'],
  ['ru', '俄罗斯'],
  ['lan', '拉丁美洲北'],
  ['las', '拉丁美洲南'],
  ['me', '中东'],
]

export const OPGG_TIERS = [
  ['all', '全部段位'],
  ['gold_plus', '黄金 +'],
  ['platinum_plus', '铂金 +'],
  ['emerald_plus', '翡翠 +'],
  ['diamond_plus', '钻石 +'],
  ['master', '大师'],
  ['master_plus', '大师 +'],
  ['grandmaster', '宗师'],
  ['challenger', '王者'],
]

export const OPGG_POSITIONS = [
  ['all', '全部位置'],
  ['top', '上单'],
  ['jungle', '打野'],
  ['mid', '中单'],
  ['adc', '下路'],
  ['support', '辅助'],
]

export const AUG_RARITIES = [
  ['all', '全部'],
  ['kSilver', '白银阶'],
  ['kGold', '黄金阶'],
  ['kPrismatic', '棱彩阶'],
]

export const AUG_SORTS = [
  ['default', '默认'],
  ['performance', '强度'],
  ['popular', '欢迎度'],
]

const BALANCE_DEFS = [
  { key: 'damage_dealt', label: '造成伤害', kind: 'pct', nerfWhenUp: false },
  { key: 'damage_taken', label: '承受伤害', kind: 'pct', nerfWhenUp: true },
  { key: 'attack_speed', label: '攻击速度', kind: 'pct', nerfWhenUp: false },
  { key: 'cooldown_reduction', label: '冷却缩减', kind: 'flat', nerfWhenUp: false },
  { key: 'healing', label: '治疗效果', kind: 'pct', nerfWhenUp: false },
  { key: 'tenacity', label: '韧性', kind: 'flat', nerfWhenUp: false },
  { key: 'shield_amount', label: '护盾值', kind: 'pct', nerfWhenUp: false },
  { key: 'energy_regen', label: '能量回复', kind: 'pct', nerfWhenUp: false },
  { key: 'area_of_effect_damage', label: 'AoE 伤害', kind: 'pct', nerfWhenUp: false },
]

export function arr(value) {
  return Array.isArray(value) ? value : []
}

// OP.GG 偶尔会把列表包成对象或返回异常结构：先尽量取到数组，取不到返回 null 由调用方给出可读错误
export function listOf(value) {
  if (Array.isArray(value)) return value
  if (value && typeof value === 'object') {
    for (const key of ['data', 'list', 'items', 'champions', 'tiers']) {
      if (Array.isArray(value[key])) return value[key]
    }
    const values = Object.values(value)
    if (values.length && values.every((item) => item && typeof item === 'object' && (item.champion_id != null || item.id != null))) return values
  }
  return null
}

export async function opggGet(url, params, options = {}) {
  const api = typeof window !== 'undefined' && window.lol && window.lol.opggRequest
  if (!api) throw new Error('OP.GG 接口未接入')
  const raw = await api({ baseURL: OPGG_BASE, url, params, force: !!options.force })
  // 主进程 handle() 会把返回值包成 { ok, data }；解开后才是代理层返回的 { status, data: 响应体 }
  if (raw && raw.ok === false) throw new Error(raw.error || 'OP.GG 请求失败')
  const res = raw && raw.ok === true && raw.data !== undefined ? raw.data : raw
  if (!res || res.error) throw new Error((res && res.error) || 'OP.GG 请求失败')
  return res.data
}

function numOrNull(value) {
  if (value == null || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

export function pct(value, digits = 2) {
  if (value == null) return '—'
  const num = Number(value)
  if (!Number.isFinite(num)) return '—'
  const p = num > 0 && num <= 1 ? num * 100 : num
  return `${p.toFixed(digits)}%`
}

export function pctText(value, digits = 2) {
  const num = Number(value)
  if (value == null || !Number.isFinite(num)) return '—'
  return `${num.toFixed(digits)}%`
}

export function playText(value) {
  const num = Number(value)
  if (value == null || !Number.isFinite(num)) return '—'
  return `${Math.round(num).toLocaleString('zh-CN')} 场`
}

export function gradeOfTier(tier) {
  const t = Number(tier)
  if (!Number.isFinite(t)) return ''
  return ['S', 'A', 'B', 'C', 'D'][t] || ''
}

export function rarityKey(value) {
  const num = Number(value)
  if (num === 1) return 'kSilver'
  if (num === 4) return 'kGold'
  if (num === 8) return 'kPrismatic'
  if (value === 'kSilver' || value === 'kGold' || value === 'kPrismatic') return value
  return null
}

export function normalizeCounters(list) {
  return arr(list)
    .map((row) => {
      const championId = Number(row && (row.champion_id != null ? row.champion_id : row.championId)) || 0
      if (!championId) return null
      const play = Number(row.play) || 0
      const win = Number(row.win) || 0
      return { championId, play, win, winRate: play > 0 ? win / play : null }
    })
    .filter(Boolean)
}

function tierOfStats(stats) {
  const tierData = stats && stats.tier_data ? stats.tier_data : {}
  return {
    tier: Number(tierData.tier != null ? tierData.tier : stats && stats.tier) || 0,
    rank: Number(tierData.rank != null ? tierData.rank : stats && stats.rank) || 0,
  }
}

function rowFromAverage(entry) {
  const avg = entry && entry.average_stats && typeof entry.average_stats === 'object' ? entry.average_stats : {}
  const { tier, rank } = tierOfStats(avg)
  return {
    tier,
    rank,
    winRate: numOrNull(avg.win_rate),
    pickRate: numOrNull(avg.pick_rate),
    banRate: numOrNull(avg.ban_rate),
    play: Number(avg.play) || 0,
    kda: numOrNull(avg.kda),
  }
}

// 榜单行：ranked 按分路取；aram / aram_mayhem 用 average_stats / tiers
export function buildListRows(mode, json, options = {}) {
  const data = listOf(json && json.data)
  if (!data) return null
  if (mode === 'aram_mayhem') {
    return data
      .map((entry) => {
        const id = Number(entry && (entry.champion_id != null ? entry.champion_id : entry.id)) || 0
        if (!id) return null
        return {
          id,
          tier: Number(entry.tier) || 0,
          rank: Number(entry.rank) || 0,
          winRate: null,
          pickRate: null,
          banRate: null,
          play: null,
          position: '',
          counters: [],
        }
      })
      .filter(Boolean)
      .sort((a, b) => (a.rank || 9999) - (b.rank || 9999) || a.tier - b.tier)
  }
  if (mode === 'aram') {
    return data
      .map((entry) => {
        const id = Number(entry && entry.id) || 0
        if (!id) return null
        return { id, ...rowFromAverage(entry), position: 'aram', counters: [] }
      })
      .filter(Boolean)
      .sort((a, b) => (a.rank || 9999) - (b.rank || 9999))
  }
  const want = String(options.position || 'all').toLowerCase()
  const rows = []
  for (const entry of data) {
    const id = Number(entry && entry.id) || 0
    if (!id) continue
    const positions = arr(entry.positions).filter((p) => p && p.stats)
    if (want !== 'all') {
      const hit = positions.find((p) => String(p.name || '').toLowerCase() === want)
      if (!hit) continue
      const { tier, rank } = tierOfStats(hit.stats)
      rows.push({
        id,
        tier,
        rank,
        winRate: numOrNull(hit.stats.win_rate),
        pickRate: numOrNull(hit.stats.pick_rate),
        banRate: numOrNull(hit.stats.ban_rate),
        play: Number(hit.stats.play) || 0,
        kda: numOrNull(hit.stats.kda),
        position: want,
        counters: normalizeCounters(hit.counters),
      })
    } else {
      const primary = positions
        .slice()
        .sort((a, b) => (Number(b.stats.role_rate) || 0) - (Number(a.stats.role_rate) || 0) || (Number(b.stats.play) || 0) - (Number(a.stats.play) || 0))[0]
      rows.push({
        id,
        ...rowFromAverage(entry),
        position: primary ? String(primary.name || '').toLowerCase() : '',
        counters: primary ? normalizeCounters(primary.counters) : [],
      })
    }
  }
  rows.sort((a, b) => (a.tier || 99) - (b.tier || 99) || (b.winRate || 0) - (a.winRate || 0))
  return rows
}

function normalizePickRows(list, { withIds = false } = {}) {
  return arr(list)
    .map((row) => {
      if (!row || typeof row !== 'object') return null
      const play = Number(row.play) || 0
      const win = Number(row.win) || 0
      const base = {
        play,
        win,
        winRate: play > 0 ? win / play : null,
        pickRate: numOrNull(row.pick_rate),
      }
      if (withIds) {
        const ids = arr(row.ids).map((id) => Number(id) || 0).filter((id) => id > 0)
        if (!ids.length) return null
        return { ...base, ids }
      }
      return base
    })
    .filter(Boolean)
}

function normalizeRunes(list) {
  return arr(list)
    .map((row) => {
      if (!row || typeof row !== 'object') return null
      const primaryRuneIds = arr(row.primary_rune_ids).map((id) => Number(id) || 0).filter(Boolean)
      const secondaryRuneIds = arr(row.secondary_rune_ids).map((id) => Number(id) || 0).filter(Boolean)
      if (!primaryRuneIds.length && !Number(row.primary_page_id)) return null
      const play = Number(row.play) || 0
      const win = Number(row.win) || 0
      return {
        primaryStyleId: Number(row.primary_page_id) || 0,
        subStyleId: Number(row.secondary_page_id) || 0,
        primaryRuneIds,
        secondaryRuneIds,
        statShardIds: arr(row.stat_mod_ids).map((id) => Number(id) || 0).filter(Boolean),
        play,
        win,
        winRate: play > 0 ? win / play : null,
        pickRate: numOrNull(row.pick_rate),
      }
    })
    .filter(Boolean)
}

function normalizeSkillMasteries(list) {
  return arr(list)
    .map((row) => {
      if (!row || typeof row !== 'object') return null
      const ids = arr(row.ids).map((code) => String(code || '').toUpperCase()).filter(Boolean)
      const builds = arr(row.builds)
        .map((build) => {
          const order = arr(build && build.order).map((code) => String(code || '').toUpperCase()).filter(Boolean)
          if (!order.length) return null
          const play = Number(build.play) || 0
          const win = Number(build.win) || 0
          return { order, play, win, winRate: play > 0 ? win / play : null, pickRate: numOrNull(build.pick_rate) }
        })
        .filter(Boolean)
      if (!ids.length && !builds.length) return null
      const play = Number(row.play) || 0
      const win = Number(row.win) || 0
      return {
        ids,
        builds,
        play,
        win,
        winRate: play > 0 ? win / play : null,
        pickRate: numOrNull(row.pick_rate),
      }
    })
    .filter(Boolean)
}

function normalizeItemStages(list) {
  return arr(list)
    .map((group) => {
      if (!group || typeof group !== 'object') return null
      const builds = normalizePickRows(group.items, { withIds: true })
      if (!builds.length) return null
      return { order: Number(group.depth) || 0, builds }
    })
    .filter(Boolean)
}

export function buildBalanceAdjustments(row) {
  if (!row || typeof row !== 'object') return []
  const out = []
  for (const def of BALANCE_DEFS) {
    const value = Number(row[def.key])
    if (!Number.isFinite(value)) continue
    const baseline = def.kind === 'pct' ? 100 : 0
    const delta = value - baseline
    if (delta === 0) continue
    const sign = delta > 0 ? '+' : ''
    const text = def.kind === 'pct' ? `${sign}${Math.round(delta * 100) / 100}%` : `${sign}${Math.round(delta * 100) / 100}`
    const effect = def.nerfWhenUp ? (delta > 0 ? 'nerf' : 'buff') : (delta > 0 ? 'buff' : 'nerf')
    out.push({ key: def.key, label: def.label, text, effect })
  }
  return out
}

export function buildAugmentRows(augmentsJson, augmentMeta, assets) {
  const list = listOf(augmentsJson && augmentsJson.data)
  if (!list) return null
  const metaById = augmentMeta instanceof Map ? augmentMeta : (augmentMeta && typeof augmentMeta === 'object' ? augmentMeta : {})
  return list
    .map((item) => {
      const id = Number(item && item.id) || 0
      if (!id) return null
      const meta = metaById.get ? metaById.get(id) : metaById[id]
      const local = assets && assets.augments ? assets.augments[id] : null
      const tier = Number(item.tier)
      return {
        id,
        name: (local && local.name) || (meta && meta.name) || `强化符文 ${id}`,
        icon: (local && local.icon) || (meta && (meta.smallIcon || meta.largeIcon)) || null,
        rarity: meta && meta.rarity != null ? rarityKey(meta.rarity) : (local && local.rarity ? rarityKey(local.rarity) : null),
        tier: Number.isFinite(tier) ? tier : 99,
        grade: gradeOfTier(tier),
        performance: Number(item.performance) || 0,
        popular: Number(item.popular) || 0,
      }
    })
    .filter(Boolean)
}

export function sortAugments(rows, sort) {
  const list = arr(rows).slice()
  if (sort === 'popular') return list.sort((a, b) => b.popular - a.popular)
  if (sort === 'performance') {
    return list.sort((a, b) => {
      if (a.popular === 0 && b.popular !== 0) return 1
      if (a.popular !== 0 && b.popular === 0) return -1
      return b.performance - a.performance
    })
  }
  return list.sort((a, b) => a.tier - b.tier)
}

// 强化符文（非海克斯：augment_group 按品质分组，1 白银 / 4 黄金 / 8 棱彩）
export function buildAugmentGroups(data, assets = null) {
  const groups = arr(data && data.augment_group)
    .map((group) => {
      const rarity = rarityKey(group && group.rarity)
      const rows = arr(group && group.augments)
        .map((item) => {
          const id = Number(item && item.id) || 0
          if (!id) return null
          const play = Number(item.play) || 0
          const win = Number(item.win) || 0
          const local = assets && assets.augments ? assets.augments[id] : null
          return {
            id,
            name: (local && local.name) || `强化符文 ${id}`,
            icon: (local && local.icon) || null,
            play,
            win,
            winRate: play > 0 ? win / play : null,
            pickRate: numOrNull(item.pick_rate),
          }
        })
        .filter(Boolean)
      if (!rarity || !rows.length) return null
      return { rarity, rows }
    })
    .filter(Boolean)
  return groups
}

export function normalizeSynergies(list) {
  return arr(list)
    .map((row) => {
      const championId = Number(row && (row.champion_id != null ? row.champion_id : row.championId)) || 0
      if (!championId) return null
      const play = Number(row.play) || 0
      const win = Number(row.win) || 0
      const firstPlace = Number(row.first_place) || 0
      const totalPlace = Number(row.total_place) || 0
      return {
        championId,
        play,
        win,
        pickRate: numOrNull(row.pick_rate),
        winRate: play > 0 ? win / play : null,
        firstRate: play > 0 ? firstPlace / play : null,
        avgPlace: play > 0 ? totalPlace / play : null,
      }
    })
    .filter(Boolean)
}

function summaryOf(data, listRow, position, mode = '') {
  const summaryRaw = data && data.summary && typeof data.summary === 'object' ? data.summary : null
  const avg = (summaryRaw && summaryRaw.average_stats) || {}
  const positions = arr(summaryRaw && summaryRaw.positions)
  const want = String(position || '').toLowerCase()
  const hit = want && want !== 'all' ? positions.find((p) => p && String(p.name || '').toLowerCase() === want) : null
  const stats = (hit && hit.stats) || avg
  const { tier, rank } = tierOfStats(stats)
  // 海克斯大乱斗的梯队/排名来自 /api/contents/tiers，详情接口只有大乱斗平均数据
  const useList = mode === 'aram_mayhem' && listRow
  return {
    tier: useList ? listRow.tier : (tier || (listRow ? listRow.tier : 0)),
    rank: useList ? listRow.rank : (rank || (listRow ? listRow.rank : 0)),
    winRate: numOrNull(stats.win_rate),
    pickRate: numOrNull(stats.pick_rate),
    banRate: numOrNull(stats.ban_rate),
    play: Number(stats.play) || 0,
    kda: numOrNull(stats.kda),
  }
}

export function buildDetail({ mode, championId, json, augmentsJson = null, augmentMeta = null, balanceRow = null, listRow = null, position = '', assets = null }) {
  const data = json && json.data && typeof json.data === 'object' ? json.data : (json && typeof json === 'object' ? json : {})
  const summary = summaryOf(data, listRow, mode === 'ranked' ? position : '', mode)
  const summaryRaw = data && data.summary && typeof data.summary === 'object' ? data.summary : null
  const positions = arr(summaryRaw && summaryRaw.positions)
  const want = String(position || '').toLowerCase()
  const hit = mode === 'ranked' && want && want !== 'all' ? positions.find((p) => p && String(p.name || '').toLowerCase() === want) : null
  const countersRaw = (hit && arr(hit.counters).length) ? hit.counters : arr(data.counters)
  return {
    kind: mode,
    championId: Number(championId) || 0,
    version: String((json && json.meta && json.meta.version) || ''),
    summary,
    balance: mode === 'aram' || mode === 'aram_mayhem' ? buildBalanceAdjustments(balanceRow) : [],
    augments: mode === 'aram_mayhem' ? (buildAugmentRows(augmentsJson, augmentMeta, assets) || []) : [],
    augmentGroups: buildAugmentGroups(data, assets),
    synergies: normalizeSynergies(data.synergies),
    spells: normalizePickRows(data.summoner_spells, { withIds: true }),
    runes: normalizeRunes(data.runes),
    skillMasteries: normalizeSkillMasteries(data.skill_masteries),
    skills: normalizeSkillMasteries(arr(data.skills).map((row) => ({ ids: [], builds: [row] }))),
    items: {
      starter: normalizePickRows(data.starter_items, { withIds: true }),
      boots: normalizePickRows(data.boots, { withIds: true }),
      prism: normalizePickRows(data.prism_items, { withIds: true }),
      core: normalizePickRows(data.core_items, { withIds: true }),
      last: normalizePickRows(data.last_items, { withIds: true }),
    },
    itemBuilds: {
      single: normalizeItemStages(data.single_items),
      combined: normalizeItemStages(data.combination_items),
    },
    counters: normalizeCounters(countersRaw),
    allCounters: normalizeCounters(data.counters).sort((a, b) => (b.winRate || 0) - (a.winRate || 0)),
  }
}

// 与阿卡丽一致：游戏内商店只认客户端的装备方案 JSON 文件（Recommended 目录），LCU 的 item-sets POST 在国服客户端返回 204 但不落盘
const RECIPE_MAP = {
  3042: 3004, 223042: 223004, 323042: 323004,
  3040: 3003, 223040: 223003, 323040: 323003,
  3121: 3119, 223121: 223119, 323121: 323119,
  2530: 2526, 222530: 222526, 322530: 322526,
}

export function restoreRecipe(itemId) {
  return RECIPE_MAP[Number(itemId)] || Number(itemId)
}

const ITEM_SET_MODE_LABELS = { ranked: '单双排', aram: '极地大乱斗', aram_mayhem: '海克斯大乱斗' }
const ITEM_SET_POSITION_LABELS = { top: '上单', jungle: '打野', mid: '中单', adc: '下路', support: '辅助' }

export function buildItemSetPayload(detail, championId, championName, options = {}) {
  const items = detail && detail.items ? detail.items : {}
  const blocks = []
  const pickText = (row) => `${((Number(row && row.pickRate) || 0) * 100).toFixed(2)}%`
  const addBlock = (type, ids) => {
    const list = arr(ids).map((id) => Number(id) || 0).filter((id) => id > 0)
    if (!list.length) return
    blocks.push({ type, items: list.map((id) => ({ id: String(restoreRecipe(id)), count: 1 })) })
  }
  arr(items.starter).slice(0, 3).forEach((row, i) => addBlock(`初始装备 #${i + 1} | 出场率 ${pickText(row)}`, row.ids))
  addBlock('鞋子 (按出场率排序)', arr(items.boots).flatMap((row) => arr(row.ids)))
  addBlock('棱彩阶装备 (按出场率排序)', arr(items.prism).flatMap((row) => arr(row.ids)))
  arr(items.core).slice(0, 4).forEach((row, i) => addBlock(`核心装备 #${i + 1} | 出场率 ${pickText(row)}`, row.ids))
  addBlock('装备 (按出场率排序)', arr(items.last).flatMap((row) => arr(row.ids)))
  if (!blocks.length) return null
  const modeLabel = ITEM_SET_MODE_LABELS[options.mode] || ''
  const posLabel = options.mode === 'ranked' && options.position && options.position !== 'all' ? (ITEM_SET_POSITION_LABELS[options.position] || '') : ''
  let title = `[OP.GG] ${championName || championId}`
  if (modeLabel) title += ` - ${modeLabel}`
  if (posLabel) title += ` - ${posLabel}`
  return { title, blocks }
}

export function applyRuneParams(rune, pageName = 'LeagueBuddy OP.GG') {
  if (!rune) return null
  const selectedPerkIds = [...arr(rune.primaryRuneIds), ...arr(rune.secondaryRuneIds), ...arr(rune.statShardIds)]
  if (!rune.primaryStyleId || !rune.subStyleId || selectedPerkIds.length < 2) return null
  return {
    type: 'champSelect:applyRunePage',
    pageName,
    primaryStyleId: rune.primaryStyleId,
    subStyleId: rune.subStyleId,
    selectedPerkIds,
  }
}

export function applySpellParams(spell) {
  if (!spell || !Array.isArray(spell.ids) || spell.ids.length < 2) return null
  return { type: 'champSelect:setSummonerSpells', spell1Id: Number(spell.ids[0]) || 0, spell2Id: Number(spell.ids[1]) || 0 }
}
