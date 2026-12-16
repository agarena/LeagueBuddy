'use strict'

// 真机档案诊断：敌对相遇分布 / 排位占比 / 组队分布，判断报告第 6 幕与 LP 数据是否为数据特征。
// 运行：node scripts/diagnose-store.js <store.json 路径>

const fs = require('node:fs')

const file = process.argv[2]
if (!file) {
  console.error('用法: node scripts/diagnose-store.js <store.json>')
  process.exit(1)
}
const store = JSON.parse(fs.readFileSync(file, 'utf8'))
const self = store.puuid

const games = Object.values(store.games).filter((g) => g.kind === 'matched')
console.log('matched games =', games.length)

const queueCount = {}
let ranked = 0
let remake = 0
for (const g of games) {
  const key = `${g.queueId}`
  queueCount[key] = (queueCount[key] || 0) + 1
  if (g.isRanked) ranked += 1
}
console.log('isRanked =', ranked)
console.log('queueId 分布 =', JSON.stringify(queueCount))
console.log('lpSamples =', (store.lpSamples || []).length)

// 敌对相遇分布：每局敌方 5 人 puuid 计数
const rivalCount = new Map()
for (const g of games) {
  const rows = store.participants[String(g.gameId)] || []
  const me = rows.find((p) => p.puuid === self)
  if (!me) continue
  for (const p of rows) {
    if (p.puuid === self || p.puuid === '') continue
    if (p.teamId === me.teamId && !g.isCherrySubteam) continue
    if (g.isCherrySubteam && `S${p.playerSubteamId}` === `S${me.playerSubteamId}`) continue
    rivalCount.set(p.puuid, (rivalCount.get(p.puuid) || 0) + 1)
  }
}
const rivalTiers = { 1: 0, 2: 0, 3: 0, '4+': 0 }
for (const n of rivalCount.values()) {
  if (n >= 4) rivalTiers['4+'] += 1
  else rivalTiers[String(n)] += 1
}
console.log('对手总数 =', rivalCount.size, '相遇分布 =', JSON.stringify(rivalTiers))

// 组队分布
const duoCount = new Map()
for (const g of games) {
  const rows = store.participants[String(g.gameId)] || []
  const me = rows.find((p) => p.puuid === self)
  if (!me) continue
  for (const p of rows) {
    if (p.puuid === self || p.puuid === '') continue
    if (p.teamId === me.teamId && !g.isCherrySubteam) duoCount.set(p.puuid, (duoCount.get(p.puuid) || 0) + 1)
    else if (g.isCherrySubteam && `S${p.playerSubteamId}` === `S${me.playerSubteamId}`) duoCount.set(p.puuid, (duoCount.get(p.puuid) || 0) + 1)
  }
}
let duo2 = 0
let duo20 = 0
for (const n of duoCount.values()) {
  if (n >= 2) duo2 += 1
  if (n >= 20) duo20 += 1
}
console.log('组队候选 =', duoCount.size, '组队≥2场 =', duo2, '组队≥20场 =', duo20)
