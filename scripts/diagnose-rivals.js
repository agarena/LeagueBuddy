'use strict'

// 按 buildRivals 精确口径统计真机对手相遇分布（排除 remake/abort、竞技场子队分组）。
// 运行：node scripts/diagnose-rivals.js <store.json>

const fs = require('node:fs')

const store = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
const selfPuuid = store.puuid

function effectiveTeam(game, p) {
  return game.isCherrySubteam ? `S${p.playerSubteamId}` : `T${p.teamId}`
}

const base = []
for (const game of Object.values(store.games)) {
  if (game.kind !== 'matched') continue
  const rows = store.participants[String(game.gameId)] || []
  const self = rows.find((p) => p.puuid === selfPuuid)
  if (!self) continue
  if (self.remake || self.abort) continue
  base.push({ game, self })
}
console.log('base =', base.length)

const byPuuid = new Map()
for (const { game, self } of base) {
  const myTeam = effectiveTeam(game, self)
  for (const p of store.participants[String(game.gameId)] || []) {
    if (p.puuid === selfPuuid) continue
    if (p.remake || p.abort) continue
    if (effectiveTeam(game, p) === myTeam) continue
    const row = byPuuid.get(p.puuid) || { name: `${p.gameName}#${p.tagLine || ''}`, games: 0, wins: 0 }
    row.games += 1
    if (self.win) row.wins += 1
    byPuuid.set(p.puuid, row)
  }
}
console.log('unique rivals =', byPuuid.size)

const tiers = { 1: 0, 2: 0, 3: 0, '4+': 0 }
for (const n of byPuuid.values()) {
  const k = n.games >= 4 ? '4+' : String(n.games)
  tiers[k] += 1
}
console.log('分布 =', JSON.stringify(tiers))

const top = [...byPuuid.values()].sort((a, b) => b.games - a.games).slice(0, 8)
console.log('TOP8:', JSON.stringify(top, null, 1))
