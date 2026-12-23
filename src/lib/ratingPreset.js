// 阿卡丽「表现评分预设」消息生成（机制对齐 LeagueAkari in-game-send/presets/rating.ts，MIT）。
// 每名玩家一行，格式与阿卡丽中文文案一致：玩家：N场对局，胜率X%，KDA Y，主玩英雄[...]……

export const DEFAULT_RATING_OPTIONS = Object.freeze({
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
})

const MAX_MAIN_CHAMPION_COUNT = 3
const MIN_MAIN_CHAMPION_MATCH_COUNT = 2
const MAIN_USAGE_DROP_RATIO = 1.5
const POSITION_NAMES = { TOP: '上路', JUNGLE: '打野', MIDDLE: '中路', BOTTOM: '下路', UTILITY: '辅助' }

function championNameOf(assets, championId) {
  const id = Number(championId) || 0
  if (!id) return ''
  const hit = assets && assets.champions && assets.champions[id]
  return (hit && hit.name) || `英雄 ${id}`
}

function playerRiotId(player) {
  const gameName = String(player.gameName || '').trim()
  const tagLine = String(player.tagLine || '').trim()
  if (!gameName) return tagLine ? `#${tagLine}` : '玩家'
  return tagLine ? `${gameName}#${tagLine}` : gameName
}

function formatRate(value) {
  return `${(Number(value) * 100).toFixed(0)}%`
}

function formatNumber(value, digits) {
  const n = Number(value)
  return Number.isFinite(n) ? n.toFixed(digits) : null
}

function selectMainItems(candidates, maxCount) {
  if (candidates.length <= maxCount) return candidates
  for (let i = Math.min(maxCount, candidates.length - 1) - 1; i >= 0; i -= 1) {
    const current = candidates[i]
    const next = candidates[i + 1]
    if (current.count >= next.count * MAIN_USAGE_DROP_RATIO) return candidates.slice(0, i + 1)
  }
  return candidates.slice(0, maxCount)
}

function mainChampionNames(stats, assets) {
  const champions = Array.isArray(stats && stats.champions) ? stats.champions : []
  const candidates = champions
    .map((row) => ({
      championId: Number(row && (row.championId != null ? row.championId : row.id)) || 0,
      count: Number(row && (row.games != null ? row.games : row.count)) || 0,
    }))
    .filter((row) => row.championId > 0 && row.count >= MIN_MAIN_CHAMPION_MATCH_COUNT)
    .sort((a, b) => (b.count - a.count) || (a.championId - b.championId))
  return selectMainItems(candidates, MAX_MAIN_CHAMPION_COUNT)
    .map((row) => championNameOf(assets, row.championId))
    .filter(Boolean)
}

function mainPositionNames(stats) {
  const overview = stats && stats.overview ? stats.overview : null
  const label = overview && (overview.mainPositionLabel || POSITION_NAMES[String(overview.mainPosition || '').toUpperCase()])
  return label ? [label] : []
}

function displayNameFor(player, options, championCounts, assets) {
  const championId = Number(player.championId) || 0
  const riotId = playerRiotId(player)
  const strategy = options.nameDisplayStrategy || 'preferChampionName'
  let useChampion = false
  if (championId > 0) {
    if (strategy === 'preferName') useChampion = false
    else if (strategy === 'championNameWithName') useChampion = true
    else if (strategy === 'preferChampionName') useChampion = championCounts.get(championId) === 1
  }
  if (!useChampion) return riotId
  const championName = championNameOf(assets, championId)
  if (!championName) return riotId
  if (strategy === 'championNameWithName') return `${championName}（${riotId}）`
  return championName
}

function buildPlayerStatsText(player, options, assets) {
  const stats = player.stats || null
  const overview = stats && stats.overview && typeof stats.overview === 'object' ? stats.overview : null
  const summary = stats && stats.summary && typeof stats.summary === 'object' ? stats.summary : null
  const source = overview || summary
  const games = Number(source && source.games) || 0
  if (!source || games <= 0) return '近期没有对局记录'
  const parts = []

  if (options.winRate) {
    const value = overview ? overview.winRate : summary.winRate
    if (Number.isFinite(Number(value))) parts.push(`胜率${formatRate(value)}`)
  }
  if (options.kda) {
    const value = overview ? overview.avgKda : summary.kda
    const text = formatNumber(value, 2)
    if (text != null) parts.push(`KDA${text}`)
  }
  if (options.avgSoloKills) {
    const text = formatNumber(source.avgSoloKills, 1)
    if (text != null) parts.push(`场均单杀${text}`)
  }
  if (options.avgVisionScore) {
    const text = formatNumber(source.avgVisionScore, 1)
    if (text != null) parts.push(`场均视野得分${text}`)
  }
  if (overview) {
    if (options.avgChampionDamage && Number.isFinite(Number(overview.avgDamageShare))) parts.push(`伤害${formatRate(overview.avgDamageShare)}`)
    if (options.avgDamageTaken && Number.isFinite(Number(overview.avgTakenShare))) parts.push(`承伤${formatRate(overview.avgTakenShare)}`)
    if (options.avgGold && Number.isFinite(Number(overview.avgGoldShare))) parts.push(`经济${formatRate(overview.avgGoldShare)}`)
    if (options.avgCsPerMinute) {
      const text = formatNumber(overview.avgCsPerMin, 1)
      if (text != null) parts.push(`补兵${text}/分`)
    }
    if (options.avgKillParticipation && Number.isFinite(Number(overview.avgKp))) parts.push(`参团率${formatRate(overview.avgKp)}`)
    if (options.avgDamageGoldEfficiency && Number.isFinite(Number(overview.avgDamageGoldEfficiency))) parts.push(`伤转比${formatRate(overview.avgDamageGoldEfficiency)}`)
  } else if (summary) {
    if (options.avgKillParticipation && Number.isFinite(Number(summary.killParticipation))) parts.push(`参团率${formatRate(summary.killParticipation)}`)
  }
  if (options.mainChampions && overview) {
    const names = mainChampionNames(stats, assets)
    parts.push(names.length ? `主玩英雄[${names.join('，')}]` : '无明显主玩英雄')
  }
  if (options.mainPositions) {
    const positions = mainPositionNames(stats)
    if (positions.length) parts.push(`主玩位置[${positions.join('，')}]`)
  }
  return parts.length ? `${games}场对局，${parts.join('，')}` : `${games}场对局`
}

export function buildRatingLines({ players = [], assets = null, options = {} } = {}) {
  const opts = { ...DEFAULT_RATING_OPTIONS, ...(options || {}) }
  const list = (Array.isArray(players) ? players : []).filter((player) => player && player.puuid)
  const championCounts = new Map()
  for (const player of list) {
    const id = Number(player.championId) || 0
    if (id > 0) championCounts.set(id, (championCounts.get(id) || 0) + 1)
  }
  return list.map((player) => {
    const name = displayNameFor(player, opts, championCounts, assets)
    const statsText = buildPlayerStatsText(player, opts, assets)
    return `${name}：${statsText}`
  })
}
