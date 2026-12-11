'use strict'

const { analyzeRelationship } = require('../vendor/akari/analysis')

function buildTeammateStats(games, puuid, { minimumSample = 5 } = {}) {
  const relationships = analyzeRelationship(games, puuid)
  const rows = []
  for (const relationship of Object.values(relationships)) {
    const sameTeamGames = relationship.games.filter((game) => !game.isOpponent)
    if (!sameTeamGames.length) continue
    const wins = sameTeamGames.filter((game) => game.win === true).length
    const losses = sameTeamGames.filter((game) => game.win === false).length
    rows.push({
      puuid: relationship.targetPuuid,
      gameName: relationship.targetGameName || '',
      tagLine: relationship.targetTagLine || '',
      games: sameTeamGames.length,
      wins,
      losses,
      winRate: wins / sameTeamGames.length,
      minimumSample,
      sampleSufficient: sameTeamGames.length >= minimumSample
    })
  }
  return rows.sort(
    (a, b) =>
      b.games - a.games ||
      b.winRate - a.winRate ||
      a.gameName.localeCompare(b.gameName) ||
      a.puuid.localeCompare(b.puuid)
  )
}

module.exports = { buildTeammateStats }
