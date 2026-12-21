'use strict'

// 局内实时数据：解析本地 Live Client Data（127.0.0.1:2999/liveclientdata/allgamedata），
// 只取当前对局的时间、双方击杀、每名玩家的英雄与 KDA/补刀，并尽量和 LCU 阵容对齐。
const { loadLiveCatalog, resolveChampion } = require('./live-client')

const TEAM_KEYS = {
  ORDER: 'TEAM-100',
  CHAOS: 'TEAM-200',
  100: 'TEAM-100',
  200: 'TEAM-200',
}

function normalizeName(value) {
  return String(value || '').normalize('NFKC').trim().toLowerCase()
}

function playerNames(player) {
  return [player.summonerName, player.riotId, player.riotIdGameName]
    .map(normalizeName)
    .filter(Boolean)
}

function normalizeLiveGame(raw, options = {}) {
  const data = raw && typeof raw === 'object' ? raw : null
  if (!data) return null
  const catalog = options.catalog || loadLiveCatalog()
  const gameData = data.gameData || {}
  const active = data.activePlayer || {}
  const players = []
  for (const rawPlayer of Array.isArray(data.allPlayers) ? data.allPlayers : []) {
    if (!rawPlayer) continue
    const champion = resolveChampion(catalog, [rawPlayer.rawChampionName, rawPlayer.championName])
    const scores = rawPlayer.scores || {}
    players.push({
      puuid: rawPlayer.puuid || '',
      summonerName: rawPlayer.summonerName || '',
      riotId: rawPlayer.riotId || '',
      riotIdGameName: rawPlayer.riotIdGameName || '',
      riotIdTagLine: rawPlayer.riotIdTagLine || '',
      teamKey: TEAM_KEYS[String(rawPlayer.team || '').toUpperCase()] || '',
      championId: champion ? champion.id : 0,
      championName: (champion && champion.name) || rawPlayer.championName || '',
      position: String(rawPlayer.position || '').trim().toUpperCase(),
      kills: Number(scores.kills) || 0,
      deaths: Number(scores.deaths) || 0,
      assists: Number(scores.assists) || 0,
      cs: Number(scores.creepScore) || 0,
      level: Number(rawPlayer.level) || 0,
      dead: rawPlayer.isDead === true,
    })
  }
  const activeKeys = playerNames(active)
  let self = null
  if (activeKeys.length) {
    self = players.find((player) => playerNames(player).some((name) => activeKeys.includes(name))) || null
  }
  if (!self) {
    const activeChampion = resolveChampion(catalog, [active.rawChampionName, active.championName])
    if (activeChampion) self = players.find((player) => player.championId === activeChampion.id) || null
  }
  const teamKills = { 'TEAM-100': 0, 'TEAM-200': 0 }
  for (const player of players) {
    if (player.teamKey && teamKills[player.teamKey] != null) teamKills[player.teamKey] += player.kills
  }
  return {
    time: Number(gameData.gameTime) || 0,
    mapName: gameData.mapName || '',
    mode: gameData.gameMode || '',
    players,
    self,
    teamKills,
  }
}

function matchLivePlayer(member, live, aliases = []) {
  if (!member || !live || !Array.isArray(live.players)) return null
  if (member.puuid) {
    const byPuuid = live.players.find((player) => player.puuid && player.puuid === member.puuid)
    if (byPuuid) return byPuuid
  }
  const aliasKeys = aliases.map(normalizeName).filter(Boolean)
  if (aliasKeys.length) {
    const byName = live.players.find((player) => playerNames(player).some((name) => aliasKeys.includes(name)))
    if (byName) return byName
  }
  if (member.championId) {
    const byChampion = live.players.find((player) => Number(player.championId) === Number(member.championId) &&
      (!member.teamKey || !player.teamKey || player.teamKey === member.teamKey))
    if (byChampion) return byChampion
  }
  return null
}

module.exports = {
  TEAM_KEYS,
  normalizeName,
  normalizeLiveGame,
  matchLivePlayer,
}
