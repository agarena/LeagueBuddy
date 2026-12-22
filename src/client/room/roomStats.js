// 房间角色卡与明细用的战绩读取与派生数据。
// 自己走本机归档（当前模式，立即返回），队友走玩家公开战绩（支持每局结束后增量刷新）。
import { loadGameList, loadLocalStats, loadPlayerGames, loadPlayerStats } from '../../lib/matchStats.js'

// 角色卡与明细的总览固定按当前模式最多 1000 场分析
export const ROOM_STATS_COUNT = 1000
// 明细里的最近战绩最多展示 50 场
export const ROOM_HISTORY_COUNT = 50

const roomCardCache = new Map()

export function compactFallbackGame(game) {
  return {
    gameId: game.gameId,
    creation: game.creation,
    durationSec: game.durationSec,
    queueId: game.queueId,
    gameMode: game.gameMode,
    mapId: game.mapId ?? null,
    championId: game.championId,
    position: game.position || '',
    side: game.side || '',
    kills: game.kills,
    deaths: game.deaths,
    assists: game.assists,
    kda: game.kda,
    killParticipation: game.killParticipation,
    damageShare: game.damageShare,
    cs: game.cs,
    goldEarned: game.goldEarned,
    damageDealt: game.damageDealt,
    items: Array.isArray(game.items) ? game.items : [],
    spells: Array.isArray(game.spells) ? game.spells : [],
    perks: game.perks || null,
    augments: Array.isArray(game.augments) ? game.augments : [],
    result: game.result,
    isSurrender: game.isSurrender === true,
    win: game.win === true,
    isCherrySubteam: game.isCherrySubteam === true,
    selfLp: game.selfLp || null,
  }
}

export async function loadSelfRoomStats(api, mode) {
  const stats = await loadLocalStats(api, { mode, count: ROOM_STATS_COUNT })
  let recentGames = Array.isArray(stats.recentGames) ? stats.recentGames : []
  let recentGamesAll = Array.isArray(stats.recentGamesAll) ? stats.recentGamesAll : null
  if (!recentGamesAll) {
    if (mode === 'all') recentGamesAll = recentGames
    else if (typeof api.matchGames === 'function') {
      const doc = await loadGameList(api, { mode: 'all', count: ROOM_HISTORY_COUNT }).catch(() => null)
      recentGamesAll = ((doc && doc.games) || []).slice(0, ROOM_HISTORY_COUNT).map(compactFallbackGame)
    }
  }
  return {
    ...stats,
    recentGames: recentGames.slice(0, ROOM_HISTORY_COUNT),
    recentGamesAll: (recentGamesAll || recentGames).slice(0, ROOM_HISTORY_COUNT),
  }
}

export async function loadOtherRoomStats(api, puuid, mode, refresh, viewerPuuid) {
  const stats = await loadPlayerStats(api, { puuid, mode, count: ROOM_STATS_COUNT, refresh: !!refresh })
  const recentGames = Array.isArray(stats.recentGames) ? stats.recentGames : []
  let recentGamesAll = Array.isArray(stats.recentGamesAll) ? stats.recentGamesAll : null
  if (!recentGamesAll) {
    if (mode === 'all') recentGamesAll = recentGames
    else if (typeof api.matchPlayerGames === 'function') {
      const doc = await loadPlayerGames(api, { puuid, mode: 'all', count: ROOM_HISTORY_COUNT, viewerPuuid: viewerPuuid || null }).catch(() => null)
      recentGamesAll = ((doc && doc.games) || []).slice(0, ROOM_HISTORY_COUNT).map(compactFallbackGame)
    }
  }
  return {
    ...stats,
    recentGames: recentGames.slice(0, ROOM_HISTORY_COUNT),
    recentGamesAll: (recentGamesAll || recentGames).slice(0, ROOM_HISTORY_COUNT),
  }
}

// 单场 KDA：归档里带了就用，没带按 (击杀 + 助攻) / 死亡 算
export function kdaOf(game) {
  const kda = Number(game && game.kda)
  if (Number.isFinite(kda) && kda > 0) return kda.toFixed(2)
  const kills = Number(game && game.kills) || 0
  const deaths = Number(game && game.deaths) || 0
  const assists = Number(game && game.assists) || 0
  return ((kills + assists) / Math.max(1, deaths)).toFixed(2)
}

export function shortHistoryTime(creation) {
  const ts = Number(creation)
  if (!Number.isFinite(ts)) return ''
  const diff = Math.max(0, Date.now() - ts)
  const minute = 60 * 1000
  const hour = 60 * minute
  const day = 24 * hour
  if (diff < minute) return '刚刚'
  if (diff < hour) return `${Math.floor(diff / minute)}分钟前`
  if (diff < day) return `${Math.floor(diff / hour)}小时前`
  if (diff < 3 * day) return `${Math.floor(diff / day)}天前`
  const d = new Date(ts)
  return `${d.getMonth() + 1}/${d.getDate()}`
}

// 百分比：接口可能给 0–1 也可能给 0–100，统一成整数百分比；拿不到返回 null
function pct(value) {
  const num = Number(value)
  if (!Number.isFinite(num)) return null
  return Math.round(num > 0 && num <= 1 ? num * 100 : num)
}

// 把一份战绩整理成角色卡与明细要的数字。拿不到的字段为 null，界面显示「—」，不编数字。
export function seatSummary(stats) {
  const data = stats && !stats.__failed ? stats : null
  if (!data) return null
  const overview = data.overview && typeof data.overview === 'object' ? data.overview : null
  const summary = data.summary && typeof data.summary === 'object' ? data.summary : null
  const source = overview || summary
  const winRateRaw = source ? Number(source.winRate) : NaN
  const winRate = Number.isFinite(winRateRaw) ? (winRateRaw <= 1 ? winRateRaw * 100 : winRateRaw) : null
  const games = source ? Number(source.games) || 0 : 0
  const wins = source ? Number(source.wins) || 0 : 0
  const losses = source ? Number(source.losses) || 0 : 0
  const recentMode = Array.isArray(data.recentGames) ? data.recentGames : []
  const recentAll = Array.isArray(data.recentGamesAll) ? data.recentGamesAll : recentMode
  const champions = Array.isArray(data.champions) ? data.champions : []
  const lastGame = recentMode[0] || recentAll[0] || null
  const avgKda = overview ? Number(overview.avgKda) : NaN
  const signatureId = champions.length ? Number(champions[0].championId) || 0 : 0
  return {
    winRate,
    games,
    wins,
    losses,
    kda: Number.isFinite(avgKda) && avgKda > 0 ? avgKda : null,
    kp: overview ? pct(overview.avgKp) : null,
    damageShare: overview ? pct(overview.avgDamageShare) : null,
    form: recentMode.slice(0, 10).map((game) => game.win === true),
    // 卡片背景取上一把英雄，没有记录时用常用英雄
    lastChampionId: Number(lastGame && lastGame.championId) || signatureId,
    champions: champions.slice(0, 4).map((c) => Number(c.championId) || 0).filter(Boolean),
    recentMode,
    recentAll,
  }
}

export { roomCardCache }
