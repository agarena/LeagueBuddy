'use strict'

const mastery = require('./lcu/mastery')

async function buildUsage(conn, puuid, { force = false } = {}) {
  const m = await mastery.getMastery(conn, { force })

  const map = new Map()
  const ensure = (championId) => {
    if (!map.has(championId)) {
      map.set(championId, {
        championId,
        masteryLevel: 0,
        masteryPoints: 0,
        highestGrade: '',
        lastPlayTime: 0,

        games: 0,
        wins: 0,
        winRate: 0,
        lastPlayed: 0,
        recent30: 0,
        recent7: 0,
        score: 0,
      })
    }
    return map.get(championId)
  }

  for (const e of m.entries || []) {
    const row = ensure(e.championId)
    row.masteryLevel = e.level
    row.masteryPoints = e.points
    row.highestGrade = e.highestGrade
    row.lastPlayTime = e.lastPlayTime
  }

  for (const row of map.values()) {
    row.score = row.masteryLevel * 1000 + row.masteryPoints / 100
  }

  const ranked = [...map.values()].sort((a, b) => b.score - a.score)
  ranked.forEach((r, i) => {
    r.rank = i + 1
  })

  return {
    available: m.available,
    masteryAvailable: m.available,
    champions: ranked,
    byChampion: Object.fromEntries(ranked.map((r) => [r.championId, r])),
    fetchedAt: Date.now(),
  }
}

module.exports = { buildUsage }
