'use strict'

// 预置脚本与默认配置（主进程与前端共用同一来源，CommonJS 纯数据模块）。
// 逻辑逐行移植自 League Akari dev（MIT）：
// - src/main/shards/in-game-send/presets/rating.ts
// - src/main/shards/in-game-send/presets/premade.ts
// - src/main/shards/in-game-send/presets/jungle.ts
// 与 Akari 自定义模板契约一致：定义顶层 getMessages(ctx)，同步返回 string[]，ctx.options.target 为 friendly/enemy/all。

const TARGETS = Object.freeze(['friendly', 'enemy', 'all'])

function defaultTargetShortcuts() {
  return { friendly: null, enemy: null, all: null }
}

const DEFAULT_CODE = `/**
 * @param {InGameSendTemplateContext} ctx
 * @returns {string[]}
 */
function getMessages(ctx) {
  const { target } = ctx.options
  const { manager } = ctx.runtime

  return []
}
`

// 预绑默认快捷键（避开 LOL 默认 F1~F5 镜头键，使用空闲的 F6~F8 及其 Shift/Alt 组合；用户可随时修改或清除）
const DEFAULT_TARGET_SHORTCUTS = {
  rating: { friendly: 'F6', enemy: 'F7', all: 'F8' },
  jungle: { friendly: 'Shift+F6', enemy: 'Shift+F7', all: 'Shift+F8' },
  premade: { friendly: 'Alt+F6', enemy: 'Alt+F7', all: 'Alt+F8' },
}

const DEFAULT_RATING_OPTIONS = {
  targetShortcuts: { ...DEFAULT_TARGET_SHORTCUTS.rating },
  kda: true,
  winRate: true,
  avgSoloKills: true,
  avgVisionScore: false,
  avgChampionDamage: false,
  avgDamageTaken: false,
  avgGold: false,
  avgCsPerMinute: false,
  avgKillParticipation: false,
  avgDamageGoldEfficiency: false,
  mainChampions: true,
  mainPositions: true,
  nameDisplayStrategy: 'preferChampionName',
  showCurrentChampion: false,
}

const DEFAULT_JUNGLE_OPTIONS = {
  targetShortcuts: { ...DEFAULT_TARGET_SHORTCUTS.jungle },
  activityPreference: true,
  firstClearDistribution: true,
  earlyGank: true,
  dragonControl: true,
  monsterControl: true,
  mainChampions: true,
  nameDisplayStrategy: 'preferChampionName',
  showCurrentChampion: true,
}

const DEFAULT_PREMADE_OPTIONS = {
  targetShortcuts: { ...DEFAULT_TARGET_SHORTCUTS.premade },
  nameDisplayStrategy: 'preferChampionName',
}

const RATING_SCRIPT = `// 表现评分脚本（逻辑移植自 League Akari rating.ts）
// 修改 DEFAULT_OPTIONS 里的 true/false 即可开关指标；target 由「发送我方 / 发送敌方 / 发送全体」传入
const DEFAULT_OPTIONS = ${JSON.stringify({ ...DEFAULT_RATING_OPTIONS, targetShortcuts: undefined, selectedPuuids: null }, null, 2)};

function riotId(p) {
  return p.tagLine ? p.gameName + '#' + p.tagLine : p.gameName
}

function rateText(r) {
  return r !== null && r !== undefined && Number.isFinite(r) ? (r * 100).toFixed(0) + '%' : '-'
}

function fixedText(n, digits) {
  return n !== null && n !== undefined && Number.isFinite(n) ? n.toFixed(digits) : '-'
}

function targetTeams(teams, target) {
  if (target === 'all') return teams
  const label = target === 'friendly' ? '我方' : '敌方'
  const matched = teams.filter((t) => t.primaryLabel === label)
  if (matched.length) return matched
  return target === 'friendly' ? teams.slice(0, 1) : teams.slice(1)
}

function selectMainItems(candidates, maxCount) {
  if (candidates.length <= maxCount) return candidates
  for (let i = Math.min(maxCount, candidates.length - 1) - 1; i >= 0; i--) {
    if (candidates[i].count >= candidates[i + 1].count * 1.5) {
      return candidates.slice(0, i + 1)
    }
  }
  return []
}

function mainChampionNames(ctx, player) {
  if (!player.analysis || !player.analysis.champions) return []
  const candidates = Object.values(player.analysis.champions)
    .map((c) => ({ championId: c.championId, count: c.winLoss.all.count }))
    .filter((c) => c.championId > 0 && c.count >= 2)
    .sort((a, b) => (a.count !== b.count ? b.count - a.count : a.championId - b.championId))
  return selectMainItems(candidates, 3).map((c) => ctx.runtime.championName(c.championId))
}

const POS_ORDER = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY']
function mainPositionNames(ctx, positions, useDominance) {
  if (!positions) return []
  const candidates = Object.keys(positions)
    .map((pos) => ({ position: pos, count: positions[pos] }))
    .filter((p) => POS_ORDER.includes(p.position) && p.count > 0)
    .sort((a, b) => (a.count !== b.count ? b.count - a.count : POS_ORDER.indexOf(a.position) - POS_ORDER.indexOf(b.position)))
  const selected = useDominance ? selectMainItems(candidates, 2) : candidates
  return selected.map((p) => ctx.runtime.positionName(p.position))
}

function countChampions(players) {
  const counts = new Map()
  for (const p of players) {
    if (p.championId > 0) counts.set(p.championId, (counts.get(p.championId) || 0) + 1)
  }
  return counts
}

function nameOf(ctx, p, strategy, counts) {
  const usesChampion = p.championId > 0 && strategy !== 'preferName' &&
    (strategy === 'championNameWithName' || (strategy === 'preferChampionName' && counts.get(p.championId) === 1))
  if (!usesChampion) return riotId(p)
  const cn = ctx.runtime.championName(p.championId)
  return strategy === 'championNameWithName' ? cn + '（' + riotId(p) + '）' : cn
}

function getMessages(ctx) {
  const options = Object.assign({}, DEFAULT_OPTIONS, (ctx.options && ctx.options.settings) || {})
  const teams = targetTeams(ctx.runtime.teams, ctx.options.target)
  const allInTeams = teams.flatMap((t) => t.players)
  const selectedIds = Array.isArray(ctx.options.selectedPuuids)
    ? ctx.options.selectedPuuids
    : (Array.isArray(options.selectedPuuids) ? options.selectedPuuids : null)
  const selectedSet = selectedIds ? new Set(selectedIds) : null
  const players = selectedSet ? allInTeams.filter((p) => selectedSet.has(p.puuid)) : allInTeams
  const counts = countChampions(players)

  function buildStats(p, usesChampionName) {
    const cur = options.showCurrentChampion
    if (cur && p.championId <= 0) return '尚未选择英雄'
    const a = p.analysis
    if (!a) {
      if (!cur || !p.championId) return '近期没有对局记录'
      const cn0 = ctx.runtime.championName(p.championId)
      return '近期没有' + (usesChampionName ? '本英雄' : cn0) + '对局记录'
    }

    const champRow = cur ? a.champions[p.championId] : null
    const champName = cur && p.championId > 0 ? ctx.runtime.championName(p.championId) : null
    const isChampionStats = cur
    const matchCount = isChampionStats ? (champRow ? champRow.winLoss.all.count : 0) : a.count
    const summary = isChampionStats ? (champRow ? champRow.summary : null) : a.summary
    const positions = isChampionStats ? (champRow ? champRow.positions : null) : a.positions
    const winRate = isChampionStats
      ? (champRow ? champRow.winLoss.all.winRate : null)
      : (a.winLoss && a.winLoss.all ? a.winLoss.all.winRate : null)

    const subject = usesChampionName ? '本英雄' : champName
    const noRecordText = champName && subject ? '近期没有' + subject + '对局记录' : '近期没有对局记录'
    if (matchCount !== null && matchCount <= 0) return noRecordText

    const parts = []
    if (options.winRate) parts.push('胜率' + rateText(winRate))
    if (options.kda) parts.push('KDA' + fixedText(summary ? summary.avgKda : null, 2))
    if (options.avgSoloKills && summary && summary.avgSoloKills !== null && Number.isFinite(summary.avgSoloKills)) {
      parts.push('场均单杀' + fixedText(summary.avgSoloKills, 1))
    }
    if (options.avgVisionScore && summary) parts.push('场均视野得分' + fixedText(summary.avgVisionScore, 1))
    if (summary) {
      if (options.avgChampionDamage) parts.push('伤害' + rateText(summary.avgChampionDamagePercentageOfTeam))
      if (options.avgDamageTaken) parts.push('承伤' + rateText(summary.avgDamageTakenPercentageOfTeam))
      if (options.avgGold) parts.push('经济' + rateText(summary.avgGoldPercentageOfTeam))
      if (options.avgCsPerMinute) parts.push('补兵' + fixedText(summary.avgCsPerMinute, 1) + '/分')
      if (options.avgKillParticipation) parts.push('参团率' + rateText(summary.avgKillParticipation))
      if (options.avgDamageGoldEfficiency) parts.push('伤转比' + rateText(summary.avgDamageGoldEfficiency))
    }
    if (options.mainChampions && !isChampionStats) {
      const names = mainChampionNames(ctx, p)
      parts.push(names.length ? '主玩英雄[' + names.join('，') + ']' : '无明显主玩英雄')
    }
    if (options.mainPositions) {
      const names = mainPositionNames(ctx, positions, !isChampionStats)
      if (names.length) parts.push('主玩位置[' + names.join('，') + ']')
    }

    const prefix = isChampionStats && subject ? subject + matchCount + '场' : matchCount + '场对局'
    return parts.length ? prefix + '，' + parts.join(' ') : prefix
  }

  return players.map((p) => {
    const strategy = options.nameDisplayStrategy
    const usesChampion = p.championId > 0 && strategy !== 'preferName' &&
      (strategy === 'championNameWithName' || (strategy === 'preferChampionName' && counts.get(p.championId) === 1))
    const name = nameOf(ctx, p, strategy, counts)
    return name + '：' + buildStats(p, usesChampion)
  })
}
`

const PREMADE_SCRIPT = `// 组队状况脚本（逻辑移植自 League Akari premade.ts）
const DEFAULT_OPTIONS = {
  nameDisplayStrategy: 'preferChampionName',
  selectedPremadeIndices: null
};

function riotId(p) {
  return p.tagLine ? p.gameName + '#' + p.tagLine : p.gameName
}

function targetTeams(teams, target) {
  if (target === 'all') return teams
  const label = target === 'friendly' ? '我方' : '敌方'
  const matched = teams.filter((t) => t.primaryLabel === label)
  if (matched.length) return matched
  return target === 'friendly' ? teams.slice(0, 1) : teams.slice(1)
}

function groupsOfTeam(team) {
  const byGroup = new Map()
  for (const p of team.players) {
    if (p.premadeGroup == null) continue
    if (!byGroup.has(p.premadeGroup)) byGroup.set(p.premadeGroup, [])
    byGroup.get(p.premadeGroup).push(p)
  }
  return Array.from(byGroup.entries())
    .sort((a, b) => a[0] - b[0])
    .filter((entry) => entry[1].length >= 2)
    .map((entry) => ({ groupIndex: entry[0], players: entry[1] }))
}

function teamTitle(team) {
  if (team.teamIdentifier === 'TEAM-100') return '蓝方开黑'
  if (team.teamIdentifier === 'TEAM-200') return '红方开黑'
  return '开黑'
}

function teamEmpty(team) {
  if (team.teamIdentifier === 'TEAM-100') return '蓝方无开黑'
  if (team.teamIdentifier === 'TEAM-200') return '红方无开黑'
  return '无开黑小队'
}

function getMessages(ctx) {
  const options = Object.assign({}, DEFAULT_OPTIONS, (ctx.options && ctx.options.settings) || {})
  const teams = targetTeams(ctx.runtime.teams, ctx.options.target)
  const indices = ctx.options.selectedPremadeIndices !== undefined && ctx.options.selectedPremadeIndices !== null
    ? ctx.options.selectedPremadeIndices
    : options.selectedPremadeIndices
  const selected = indices == null ? null : new Set(indices)
  const picked = teams.map((team) => ({
    team,
    groups: groupsOfTeam(team).filter((g) => !selected || selected.has(g.groupIndex))
  }))
  const players = picked.flatMap((p) => p.groups.flatMap((g) => g.players))
  const counts = new Map()
  for (const p of players) if (p.championId > 0) counts.set(p.championId, (counts.get(p.championId) || 0) + 1)

  const nameOf = (p) => {
    const strategy = options.nameDisplayStrategy
    const usesChampion = p.championId > 0 && strategy !== 'preferName' &&
      (strategy === 'championNameWithName' || (strategy === 'preferChampionName' && counts.get(p.championId) === 1))
    if (!usesChampion) return riotId(p)
    const cn = ctx.runtime.championName(p.championId)
    return strategy === 'championNameWithName' ? cn + '（' + riotId(p) + '）' : cn
  }

  return picked.map(({ team, groups }) => {
    if (!groups.length) return teamEmpty(team)
    const parts = groups.map((g) => '[' + g.players.map(nameOf).join(', ') + ']')
    return teamTitle(team) + '：' + parts.join(' ')
  })
}
`

const JUNGLE_SCRIPT = `// 打野偏好脚本（逻辑移植自 League Akari jungle.ts）
const DEFAULT_OPTIONS = ${JSON.stringify({ ...DEFAULT_JUNGLE_OPTIONS, targetShortcuts: undefined, selectedPuuids: null }, null, 2)};

function riotId(p) {
  return p.tagLine ? p.gameName + '#' + p.tagLine : p.gameName
}

function pct(r) {
  return r !== null && r !== undefined && Number.isFinite(r) ? (r * 100).toFixed(0) + '%' : '-'
}

function targetTeams(teams, target) {
  if (target === 'all') return teams
  const label = target === 'friendly' ? '我方' : '敌方'
  const matched = teams.filter((t) => t.primaryLabel === label)
  if (matched.length) return matched
  return target === 'friendly' ? teams.slice(0, 1) : teams.slice(1)
}

function lanePreference(j) {
  const lanes = [
    { label: '上', rate: j.avgTopZonePercentage },
    { label: '中', rate: j.avgMidZonePercentage },
    { label: '下', rate: j.avgBotZonePercentage }
  ].sort((a, b) => b.rate - a.rate)
  if (lanes[0].rate === 0) return '分布不明显'
  if (lanes[1].rate >= lanes[0].rate * 0.65) return '偏' + lanes[0].label + lanes[1].label
  return '偏' + lanes[0].label
}

function selectMainItems(candidates, maxCount) {
  if (candidates.length <= maxCount) return candidates
  for (let i = Math.min(maxCount, candidates.length - 1) - 1; i >= 0; i--) {
    if (candidates[i].count >= candidates[i + 1].count * 1.5) return candidates.slice(0, i + 1)
  }
  return []
}

function mainJungleChampions(ctx, p) {
  if (!p.analysis || !p.analysis.champions) return []
  const list = Object.values(p.analysis.champions)
    .map((c) => ({ championId: c.championId, count: (c.jungle && c.jungle.gamesAnalyzed) || 0 }))
    .filter((c) => c.championId > 0 && c.count >= 2)
    .sort((a, b) => (a.count !== b.count ? b.count - a.count : a.championId - b.championId))
  return selectMainItems(list, 3).map((c) => ctx.runtime.championName(c.championId))
}

function firstDragonTime(sec) {
  if (sec === null || sec === undefined) return ''
  const total = Math.round(sec)
  return '，首龙均时' + Math.floor(total / 60) + ':' + String(total % 60).padStart(2, '0')
}

function campName(camp) {
  return { blue: '蓝Buff', red: '红Buff', wolves: '三狼', raptors: '锋喙鸟' }[camp] || camp
}

function clearPattern(fc, side, kind) {
  const sideGames = side === 'blue' ? fc.blueGames : fc.redGames
  const record = side === 'blue'
    ? (kind === 'normal' ? fc.blue : fc.blueInvade)
    : (kind === 'normal' ? fc.red : fc.redInvade)
  const count = Object.values(record).reduce((a, b) => a + b, 0)
  const rate = sideGames > 0 ? count / sideGames : null
  const dist = count > 0
    ? Object.keys(record).filter((k) => record[k] > 0).sort((a, b) => record[b] - record[a]).map((k) => campName(k) + pct(record[k] / count))
    : []
  const sideLabel = side === 'blue' ? '蓝方' : '红方'
  const kindLabel = kind === 'normal' ? '常规开' : '入侵开'
  return sideLabel + kindLabel + (rate === null ? '-' : pct(rate)) + (dist.length ? '[' + dist.join('，') + ']' : '')
}

function getMessages(ctx) {
  const options = Object.assign({}, DEFAULT_OPTIONS, (ctx.options && ctx.options.settings) || {})
  const teams = targetTeams(ctx.runtime.teams, ctx.options.target)
  const allInTeams = teams.flatMap((t) => t.players)
  const selectedIds = Array.isArray(ctx.options.selectedPuuids)
    ? ctx.options.selectedPuuids
    : (Array.isArray(options.selectedPuuids) ? options.selectedPuuids : null)
  const selectedSet = selectedIds ? new Set(selectedIds) : null
  const players = selectedSet ? allInTeams.filter((p) => selectedSet.has(p.puuid)) : allInTeams
  const counts = new Map()
  for (const p of players) if (p.championId > 0) counts.set(p.championId, (counts.get(p.championId) || 0) + 1)

  const nameOf = (p) => {
    const strategy = options.nameDisplayStrategy
    const usesChampion = p.championId > 0 && strategy !== 'preferName' &&
      (strategy === 'championNameWithName' || (strategy === 'preferChampionName' && counts.get(p.championId) === 1))
    if (!usesChampion) return riotId(p)
    const cn = ctx.runtime.championName(p.championId)
    return strategy === 'championNameWithName' ? cn + '（' + riotId(p) + '）' : cn
  }

  const usesChamp = (p) => {
    const s = options.nameDisplayStrategy
    return p.championId > 0 && s !== 'preferName' &&
      (s === 'championNameWithName' || (s === 'preferChampionName' && counts.get(p.championId) === 1))
  }

  return players.map((p) => {
    const name = nameOf(p)
    const cur = options.showCurrentChampion
    if (cur && p.championId <= 0) return name + '：尚未选择英雄'

    const j = cur
      ? (p.championId > 0 && p.analysis && p.analysis.champions[p.championId] ? p.analysis.champions[p.championId].jungle : null)
      : (p.analysis ? p.analysis.jungle : null)

    if (!j) {
      if (!cur || !p.championId) return name + '：没有打野明细记录'
      const cn = ctx.runtime.championName(p.championId)
      return name + '：没有' + (usesChamp(p) ? '本英雄' : cn) + '打野明细记录'
    }

    const parts = []
    const subject = usesChamp(p) ? '本英雄' : ctx.runtime.championName(p.championId)
    parts.push(cur && p.championId > 0 ? subject + '打野样本' + (j.gamesAnalyzed || 0) + '场' : '打野样本' + (j.gamesAnalyzed || 0) + '场')
    if (options.activityPreference) {
      parts.push('前期' + lanePreference(j) + '，上' + pct(j.avgTopZonePercentage) + '中' + pct(j.avgMidZonePercentage) + '下' + pct(j.avgBotZonePercentage))
    }
    if (options.firstClearDistribution && cur && j.firstClearCamp) {
      parts.push(clearPattern(j.firstClearCamp, 'blue', 'normal'))
      parts.push(clearPattern(j.firstClearCamp, 'blue', 'invade'))
      parts.push(clearPattern(j.firstClearCamp, 'red', 'normal'))
      parts.push(clearPattern(j.firstClearCamp, 'red', 'invade'))
    }
    if (options.earlyGank) parts.push('3级抓' + pct(j.earlyGank.level3GankRate), '4级抓' + pct(j.earlyGank.level4GankRate))
    if (options.dragonControl) {
      parts.push('一龙率' + pct(j.objectives.firstDragonRate) + firstDragonTime(j.objectives.avgFirstDragonTime))
      parts.push('场均小龙' + j.objectives.avgDragons.toFixed(1))
    }
    if (options.monsterControl) {
      parts.push('野怪资源巢虫' + j.objectives.avgVoidgrubs.toFixed(1) + '/先锋' + j.objectives.avgHeralds.toFixed(1) + '/大龙' + j.objectives.avgBarons.toFixed(1))
    }
    if (options.mainChampions && !cur) {
      const names = mainJungleChampions(ctx, p)
      parts.push(names.length ? '主玩英雄[' + names.join('，') + ']' : '无明显主玩英雄')
    }
    return name + '：' + parts.join(' ')
  })
}
`

function createInitialCustomItems() {
  return [
    { id: 'tpl-rating', title: '表现评分', code: RATING_SCRIPT, targetShortcuts: defaultTargetShortcuts() },
    { id: 'tpl-premade', title: '组队状况', code: PREMADE_SCRIPT, targetShortcuts: defaultTargetShortcuts() },
    { id: 'tpl-jungle', title: '打野偏好', code: JUNGLE_SCRIPT, targetShortcuts: defaultTargetShortcuts() },
  ]
}

function createInitialFixedItems() {
  return [
    { id: 'ft-default-1', title: '稳住发育', content: '稳住，别浪，等我装备成型一起打团', shortcut: null },
    { id: 'ft-default-2', title: '沟通打野', content: '打野方便来一波下吗，可以抓', shortcut: null },
  ]
}

function getPresetScriptCode(kind) {
  if (kind === 'premade') return PREMADE_SCRIPT
  if (kind === 'jungle') return JUNGLE_SCRIPT
  return RATING_SCRIPT
}

module.exports = {
  TARGETS,
  DEFAULT_TARGET_SHORTCUTS,
  defaultTargetShortcuts,
  DEFAULT_CODE,
  DEFAULT_RATING_OPTIONS,
  DEFAULT_JUNGLE_OPTIONS,
  DEFAULT_PREMADE_OPTIONS,
  RATING_SCRIPT,
  PREMADE_SCRIPT,
  JUNGLE_SCRIPT,
  createInitialCustomItems,
  createInitialFixedItems,
  getPresetScriptCode,
}
