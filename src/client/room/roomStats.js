// 房间玩家卡用的战绩读取。
// 自己走本机归档（当前模式，立即返回），队友走玩家公开战绩（支持每局结束后增量刷新）。
import { loadGameList, loadLocalStats, loadPlayerGames, loadPlayerStats } from '../../lib/matchStats.js'

// 玩家卡的总览固定按当前模式最多 1000 场分析
export const ROOM_STATS_COUNT = 1000
// 最近战绩最多带 50 场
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
    visionScore: game.visionScore ?? null,
    soloKills: game.soloKills ?? null,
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

export { roomCardCache }
