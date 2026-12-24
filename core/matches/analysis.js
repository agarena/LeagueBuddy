'use strict'

// 从本地存储聚合战绩统计（与 loadMatchStats 输出结构保持一致，
// 供战绩面板切换数据源使用，不再依赖每次重新请求 SGP）。

const { aggregateTimeGrid, recommendTimeSlot } = require('./time-buckets')
const { modeMatches, primaryModeOf, PRIMARY_MODES } = require('./duo')
const { RANKED_QUEUES } = require('./normalize')
const { buildCardExtras } = require('./card-extras')

const GAME_MODE_LABELS = {
  CLASSIC: '经典',
  ARAM: '大乱斗',
  KIWI: '大乱斗',
  KIWI_JADE: '大乱斗',
  CHERRY: '斗魂竞技场',
  SWIFTPLAY: '快速匹配',
  URF: '无限火力',
  ONEFORALL: '克隆',
  ULTBOOK: '终极魔典'
}

function Game_effectiveTeam(game, participant) {
  return game.isCherrySubteam ? `S${participant.playerSubteamId}` : `T${participant.teamId}`
}

function buildTeammateRows(store, selfPuuid, baseGames, minimumSample) {
  const byPuuid = new Map()
  for (const { game, self } of baseGames) {
    const myTeam = game.isCherrySubteam ? `S${self.playerSubteamId}` : `T${self.teamId}`
    for (const p of store.participants[String(game.gameId)] || []) {
      if (p.puuid === selfPuuid) continue
      const sameTeam = (game.isCherrySubteam ? `S${p.playerSubteamId}` : `T${p.teamId}`) === myTeam
      if (!sameTeam) continue
      const row = byPuuid.get(p.puuid) || {
        puuid: p.puuid,
        gameName: p.gameName || '',
        tagLine: p.tagLine || '',
        games: 0,
        wins: 0,
        losses: 0
      }
      row.games += 1
      if (self.win) row.wins += 1
      else row.losses += 1
      byPuuid.set(p.puuid, row)
    }
  }
  return [...byPuuid.values()]
    .map((row) => ({
      ...row,
      winRate: row.games ? row.wins / row.games : 0,
      minimumSample,
      sampleSufficient: row.games >= minimumSample
    }))
    .sort((a, b) => b.games - a.games || b.winRate - a.winRate || a.gameName.localeCompare(b.gameName))
}

function computeStatsFromStore(store, options = {}) {
  const selfPuuid = options.selfPuuid || store.puuid
  // 空库（尚未同步过）不是错误，按零数据处理；有对局却缺 puuid 才视为档案损坏
  const all = Object.values(store.games)
    .sort((a, b) => b.creation - a.creation)
  if (!selfPuuid && all.length > 0) throw Object.assign(new Error('缺少 selfPuuid'), { code: 'NO_SELF' })
  const mode = options.mode == null || options.mode === '' ? 'all' : String(options.mode).toLowerCase()
  const queue = options.queue == null || options.queue === '' ? null : Number(options.queue)
  const count = Number.isInteger(options.count) && options.count > 0 ? options.count : 300
  const minimumSample = Number.isInteger(options.minimumSample) && options.minimumSample > 0 ? options.minimumSample : 5

  // 模式顺序：按最近 7 天（有效对局）各模式场次从多到少排序，并列时沿用默认顺序
  const now = Number.isFinite(options.now) ? options.now : Date.now()
  const recentCutoff = now - 7 * 24 * 60 * 60 * 1000
  const modeCounts7d = Object.fromEntries(PRIMARY_MODES.map((modeKey) => [modeKey, 0]))
  for (const game of all) {
    if (game.creation < recentCutoff || game.kind !== 'matched') continue
    const rows = store.participants[String(game.gameId)] || []
    const self = rows.find((p) => p.puuid === selfPuuid)
    if (!self || self.remake || self.abort) continue
    const modeKey = primaryModeOf(game)
    if (modeKey) modeCounts7d[modeKey] += 1
  }
  const modeOrder = [...PRIMARY_MODES].sort(
    (a, b) => (modeCounts7d[b] - modeCounts7d[a]) || (PRIMARY_MODES.indexOf(a) - PRIMARY_MODES.indexOf(b))
  )

  const excluded = { pve: 0, nonMatched: 0, remake: 0, abort: 0, queue: 0, mode: 0, missingSelf: 0 }
  const base = []
  for (const game of all) {
    const rows = store.participants[String(game.gameId)] || []
    const self = rows.find((p) => p.puuid === selfPuuid)
    if (!self) {
      excluded.missingSelf += 1
      continue
    }
    if (game.kind === 'pve') {
      excluded.pve += 1
      continue
    }
    if (game.kind !== 'matched') {
      excluded.nonMatched += 1
      continue
    }
    if (self.remake) {
      excluded.remake += 1
      continue
    }
    if (self.abort) {
      excluded.abort += 1
      continue
    }
    if (queue != null && game.queueId !== queue) {
      excluded.queue += 1
      continue
    }
    if (!modeMatches(mode, game)) {
      excluded.mode += 1
      continue
    }
    if (base.length >= count) continue
    base.push({ game, self })
  }

  const wins = base.filter(({ self }) => self.win).length
  const games = base.length
  let lpDeltaSum = 0
  let lpKnown = 0
  let totalKills = 0
  let totalDeaths = 0
  let totalAssists = 0
  let kpSum = 0
  let kpKnown = 0
  let damageShareSum = 0
  let damageShareKnown = 0
  for (const { game, self } of base) {
    if (game.selfLp && Number.isFinite(game.selfLp.lpDelta)) {
      lpDeltaSum += game.selfLp.lpDelta
      lpKnown += 1
    }
    const kills = Number(self.kills) || 0
    const deaths = Number(self.deaths) || 0
    const assists = Number(self.assists) || 0
    totalKills += kills
    totalDeaths += deaths
    totalAssists += assists
    if (Number.isFinite(Number(self.killParticipation))) {
      kpSum += Number(self.killParticipation)
      kpKnown += 1
    }
    const rows = store.participants[String(game.gameId)] || []
    const myTeam = Game_effectiveTeam(game, self)
    const teamDamage = rows
      .filter((p) => Game_effectiveTeam(game, p) === myTeam)
      .reduce((sum, p) => sum + (Number(p.damageDealt) || 0), 0)
    if (teamDamage > 0 && Number.isFinite(Number(self.damageDealt))) {
      damageShareSum += Number(self.damageDealt) / teamDamage
      damageShareKnown += 1
    }
  }
  const summary = {
    requestedCount: count,
    storedCount: all.length,
    filteredCount: games,
    games,
    wins,
    losses: games - wins,
    winRate: games ? wins / games : 0,
    // LP 变化为相邻场推算（M1 口径），仅在有记录的场次上汇总
    lpDeltaSum: lpKnown ? lpDeltaSum : null,
    lpKnown,
    kills: totalKills,
    deaths: totalDeaths,
    assists: totalAssists,
    kda: totalDeaths > 0 ? (totalKills + totalAssists) / totalDeaths : totalKills + totalAssists,
    killParticipation: kpKnown ? kpSum / kpKnown : null,
    damageShare: damageShareKnown ? damageShareSum / damageShareKnown : null
  }

  // 英雄榜：按我使用的英雄聚合（含 KDA 均值，供面板图表使用）
  const byChampion = new Map()
  for (const { self } of base) {
    const championId = Number(self.championId)
    if (!Number.isFinite(championId) || championId <= 0) continue
    const row = byChampion.get(championId) || {
      championId,
      games: 0,
      wins: 0,
      losses: 0,
      kills: 0,
      deaths: 0,
      assists: 0
    }
    row.games += 1
    if (self.win) row.wins += 1
    else row.losses += 1
    row.kills += Number(self.kills) || 0
    row.deaths += Number(self.deaths) || 0
    row.assists += Number(self.assists) || 0
    byChampion.set(championId, row)
  }
  const champions = [...byChampion.values()]
    .map((row) => ({
      ...row,
      winRate: row.games ? row.wins / row.games : 0,
      kda: row.deaths > 0 ? (row.kills + row.assists) / row.deaths : row.kills + row.assists
    }))
    .sort((a, b) => b.games - a.games || b.winRate - a.winRate || b.kda - a.kda)

  const byMode = new Map()
  for (const { game, self } of base) {
    const key = game.gameMode
    const label = GAME_MODE_LABELS[key] || key
    const row = byMode.get(label) || { mode: key, label, games: 0, wins: 0, losses: 0, winRate: 0 }
    row.games += 1
    if (self.win) row.wins += 1
    row.losses = row.games - row.wins
    row.winRate = row.wins / row.games
    byMode.set(label, row)
  }

  const timeGrid = aggregateTimeGrid(base.map(({ game, self }) => ({ gameCreation: game.creation, win: self.win })))

  // 常用分路：按对局记录里的位置字段聚合场次与胜负（不推断），供战绩卡的「常用分路 + 胜率」使用
  const byPosition = new Map()
  for (const { self } of base) {
    const position = String(self.position || '').toUpperCase()
    if (!position) continue
    const row = byPosition.get(position) || { position, games: 0, wins: 0, losses: 0 }
    row.games += 1
    if (self.win) row.wins += 1
    else row.losses += 1
    byPosition.set(position, row)
  }
  const lanes = [...byPosition.values()]
    .map((row) => ({ ...row, winRate: row.games ? row.wins / row.games : 0 }))
    .sort((a, b) => b.games - a.games || b.winRate - a.winRate || a.position.localeCompare(b.position))

  return {
    source: 'store',
    generatedAt: new Date().toISOString(),
    puuid: selfPuuid,
    serverId: store.serverId,
    mode,
    queue,
    minimumSample,
    modeOrder,
    modeCounts7d,
    summary,
    modes: [...byMode.values()].sort((a, b) => b.games - a.games),
    champions,
    lanes,
    timeGrid,
    recommendation: recommendTimeSlot(timeGrid, minimumSample),
    teammates: buildTeammateRows(store, selfPuuid, base, minimumSample),
    excluded
  }
}

// 对局明细列表（列表行，不含 10 人详情；展开单局走 gameDetailFromStore）
function listGamesFromStore(store, options = {}) {
  const selfPuuid = options.selfPuuid || store.puuid
  const mode = options.mode == null || options.mode === '' ? 'all' : String(options.mode).toLowerCase()
  const queue = options.queue == null || options.queue === '' ? null : Number(options.queue)
  const count = Number.isInteger(options.count) && options.count > 0 ? options.count : 300

  const viewerPuuid = options.viewerPuuid || selfPuuid
  const excluded = { pve: 0, nonMatched: 0, remake: 0, abort: 0, queue: 0, mode: 0, missingSelf: 0 }
  const games = []
  let filteredTotal = 0
  const all = Object.values(store.games)
    .filter((g) => g.kind === 'matched' || g.kind === 'pve' || g.kind === 'other')
    .sort((a, b) => b.creation - a.creation)
  // 空库（尚未同步过）不是错误，按空列表处理；有对局却缺 puuid 才视为档案损坏
  if (!selfPuuid && all.length > 0) throw Object.assign(new Error('缺少 selfPuuid'), { code: 'NO_SELF' })
  for (const game of all) {
    const rows = store.participants[String(game.gameId)] || []
    const self = rows.find((p) => p.puuid === selfPuuid)
    if (!self) {
      excluded.missingSelf += 1
      continue
    }
    if (game.kind === 'pve') {
      excluded.pve += 1
      continue
    }
    if (game.kind !== 'matched') {
      excluded.nonMatched += 1
      continue
    }
    if (self.remake) {
      excluded.remake += 1
      continue
    }
    if (self.abort) {
      excluded.abort += 1
      continue
    }
    if (queue != null && game.queueId !== queue) {
      excluded.queue += 1
      continue
    }
    if (!modeMatches(mode, game)) {
      excluded.mode += 1
      continue
    }
    filteredTotal += 1
    if (games.length >= count) continue
    const extras = buildCardExtras(rows, selfPuuid, { isCherrySubteam: game.isCherrySubteam === true })
    games.push({
      gameId: game.gameId,
      creation: game.creation,
      durationSec: game.durationSec,
      queueId: game.queueId,
      gameMode: game.gameMode,
      mapId: game.mapId ?? null,
      kind: game.kind,
      isRanked: game.isRanked === true,
      isCherrySubteam: game.isCherrySubteam === true,
      selfLp: game.selfLp || null,
      championId: self.championId,
      position: self.position || null,
      side: self.side || null,
      kills: self.kills,
      deaths: self.deaths,
      assists: self.assists,
      kda: self.kda,
      killParticipation: extras.killParticipation,
      damageShare: extras.damageShare,
      tags: extras.tags,
      cs: self.cs,
      goldEarned: self.goldEarned,
      damageDealt: self.damageDealt,
      visionScore: self.visionScore ?? null,
      soloKills: self.soloKills ?? null,
      items: self.items || [],
      spells: self.spells || [],
      perks: self.perks || null,
      augments: self.augments || [],
      result: self.result,
      isSurrender: self.isSurrender === true,
      win: self.win === true,
      players: rows.map((p) => ({
        puuid: p.puuid,
        gameName: p.gameName || '',
        tagLine: p.tagLine || '',
        profileIconId: Number(p.profileIconId) || 0,
        championId: p.championId,
        teamId: p.teamId,
        playerSubteamId: p.playerSubteamId ?? 0,
        kills: Number(p.kills) || 0,
        deaths: Number(p.deaths) || 0,
        assists: Number(p.assists) || 0,
        damageDealt: Number(p.damageDealt) || 0,
        damageTaken: Number(p.damageTaken) || 0,
        isSelf: p.puuid === viewerPuuid,
        isSubject: p.puuid === selfPuuid
      }))
    })
  }

  return {
    source: 'store',
    generatedAt: new Date().toISOString(),
    puuid: selfPuuid,
    serverId: store.serverId,
    mode,
    queue,
    requestedCount: count,
    storedCount: all.length,
    filteredTotal,
    excluded,
    games
  }
}

// 房间角色卡里的迷你战绩卡只需要单场摘要字段，不带 10 人名单，避免 50 场列表 IPC 过重
function compactRecentGame(game) {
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
    visionScore: game.visionScore ?? null,
    soloKills: game.soloKills ?? null,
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

function recentGamesFromStore(store, { selfPuuid, mode = 'all', count = 50 } = {}) {
  const listed = listGamesFromStore(store, { selfPuuid, mode, count, viewerPuuid: selfPuuid })
  return (listed.games || []).map(compactRecentGame)
}

// 单局详情：双方全部参与者原始行（渲染层结合素材接口补名称/图标）
function gameDetailFromStore(store, options = {}) {
  const selfPuuid = options.selfPuuid || store.puuid
  if (!selfPuuid) throw Object.assign(new Error('缺少 selfPuuid'), { code: 'NO_SELF' })
  const gameId = Number(options.gameId)
  if (!Number.isFinite(gameId)) throw Object.assign(new Error('缺少 gameId'), { code: 'BAD_GAME_ID' })
  const game = store.games[String(gameId)] || null
  if (!game) throw Object.assign(new Error(`本地库中没有对局 ${gameId}`), { code: 'NOT_FOUND' })
  return {
    source: 'store',
    generatedAt: new Date().toISOString(),
    puuid: selfPuuid,
    gameId,
    game,
    participants: store.participants[String(gameId)] || []
  }
}

module.exports = { computeStatsFromStore, buildTeammateRows, listGamesFromStore, gameDetailFromStore, compactRecentGame, recentGamesFromStore, RANKED_QUEUES }
