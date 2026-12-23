'use strict'

// 战绩复盘 MVP/SVP 计算：客户端/摘要数据没有官方 MVP 标记，这里按同一套综合评分
// 选出每队最高分：胜方第一为 MVP，败方第一为 SVP。评分只使用对局摘要里已有字段，
// 缺失字段按 0 处理，保证不同模式都能给出稳定结果。

function num(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function teamTotals(team, minutes) {
  let kills = 0
  let damage = 0
  let taken = 0
  let gold = 0
  let vision = 0
  let cc = 0
  let heal = 0
  for (const p of team || []) {
    kills += num(p && p.kills)
    damage += num(p && p.damageDealt)
    taken += num(p && p.damageTaken)
    gold += num(p && p.goldEarned)
    vision += num(p && p.visionScore)
    cc += num(p && p.ccSeconds)
    heal += num(p && p.totalHeal)
  }
  return { kills, damage, taken, gold, vision, cc, heal, minutes }
}

function scorePlayer(player, totals) {
  if (!player) return -Infinity
  const kills = num(player.kills)
  const deaths = num(player.deaths)
  const assists = num(player.assists)
  const kda = (kills + assists) / Math.max(1, deaths)
  const teamKills = totals.kills
  const participation = player.killParticipation != null && Number.isFinite(Number(player.killParticipation))
    ? clamp(num(player.killParticipation), 0, 1)
    : (teamKills > 0 ? clamp((kills + assists) / teamKills, 0, 1) : 0)
  const damageShare = totals.damage > 0 ? num(player.damageDealt) / totals.damage : 0
  const takenShare = totals.taken > 0 ? num(player.damageTaken) / totals.taken : 0
  const goldShare = totals.gold > 0 ? num(player.goldEarned) / totals.gold : 0
  const visionShare = totals.vision > 0 ? num(player.visionScore) / totals.vision : 0
  const ccShare = totals.cc > 0 ? num(player.ccSeconds) / totals.cc : 0
  const healShare = totals.heal > 0 ? num(player.totalHeal) / totals.heal : 0
  const csPerMin = totals.minutes > 0 ? num(player.cs) / totals.minutes : 0
  const multiKills =
    num(player.pentaKills) * 6 +
    num(player.quadraKills) * 3 +
    num(player.tripleKills) * 1.5 +
    num(player.doubleKills) * 0.5

  let score = 0
  score += Math.min(kda, 10) * 2.2
  score += participation * 22
  score += damageShare * 28
  score += takenShare * 8
  score += goldShare * 10
  score += visionShare * 8
  score += Math.min(csPerMin, 12) * 0.5
  score += ccShare * 4
  score += healShare * 4
  score += Math.min(multiKills, 12)
  score -= Math.min(deaths, 15) * 0.8
  return score
}

function pickTeamAward(team, { durationSec = 0 } = {}) {
  const list = Array.isArray(team) ? team.filter(Boolean) : []
  if (!list.length) return null
  const minutes = Math.max(1, num(durationSec) / 60)
  const totals = teamTotals(list, minutes)
  let bestIndex = -1
  let bestScore = -Infinity
  for (let i = 0; i < list.length; i += 1) {
    const score = scorePlayer(list[i], totals)
    if (!Number.isFinite(score)) continue
    if (bestIndex < 0 || score > bestScore + 1e-9) {
      bestIndex = i
      bestScore = score
      continue
    }
    if (Math.abs(score - bestScore) <= 1e-9) {
      const a = list[i]
      const b = list[bestIndex]
      const tie =
        num(a.damageDealt) - num(b.damageDealt) ||
        num(a.kills) - num(b.kills) ||
        num(a.assists) - num(b.assists) ||
        String(a.puuid || '').localeCompare(String(b.puuid || ''))
      if (tie > 0) {
        bestIndex = i
        bestScore = score
      }
    }
  }
  if (bestIndex < 0) return null
  return { index: bestIndex, player: list[bestIndex], score: bestScore }
}

function isTeamWin(team, fallbackWin = null) {
  const list = Array.isArray(team) ? team : []
  if (list.some((p) => p && (p.win === true || p.result === 'win'))) return true
  if (list.some((p) => p && (p.win === false || p.result === 'loss'))) return false
  return fallbackWin == null ? null : !!fallbackWin
}

module.exports = { scorePlayer, pickTeamAward, isTeamWin }
