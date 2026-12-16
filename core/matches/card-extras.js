'use strict'

// 对局卡片所需的派生数据：伤害占比 + 标签（按 LeagueAkari match-card tags 口径移植）。
// 数据来自本地 store 的 participants 行；缺少的原始字段对应标签直接跳过。

function noZero(v) {
  return v || 1
}

function fmt(n) {
  return Number(n || 0).toLocaleString('en-US')
}

function times(label, count) {
  return count === 1 ? label : `${label}×${Math.round(count)}`
}

const COLORS = {
  multikill: '#9f1239',
  damageBest: '#991b1b',
  damageTeam: '#b91c1c',
  takenBest: '#334155',
  takenTeam: '#475569',
  healBest: '#065f46',
  healTeam: '#047857',
  towerBest: '#57534e',
  towerTeam: '#78716c',
  solo: '#3730a3',
  goldBest: '#92400e',
  goldTeam: '#b45309',
  dgrBest: '#3f6212',
  dgrTeam: '#4d7c0f',
  csBest: '#9a3412',
  killsBest: '#5b21b6',
  killsTeam: '#6d28d9',
  kpBest: '#155e75',
  kpTeam: '#0e7490',
  ccBest: '#86198f',
  ccTeam: '#a21caf'
}

function teamKeyOf(p, isCherry) {
  return isCherry ? `S${p.playerSubteamId ?? 0}` : `T${p.teamId}`
}

function emptyTeam(key) {
  return {
    key,
    totalDamage: 0, maxDamage: 0,
    totalTaken: 0, maxTaken: 0,
    totalHeal: 0, maxHeal: 0,
    totalTower: 0, maxTower: 0,
    totalGold: 0, maxGold: 0,
    maxCs: 0,
    maxKills: 0,
    maxCc: 0,
    maxKp: 0,
    maxDgr: 0
  }
}

function buildCardExtras(rows, selfPuuid, { isCherrySubteam = false } = {}) {
  const list = rows || []
  const self = list.find((p) => p.puuid === selfPuuid)
  if (!self) return { killParticipation: 0, damageShare: 0, tags: [] }

  const teamKills = new Map()
  for (const p of list) {
    const key = teamKeyOf(p, isCherrySubteam)
    teamKills.set(key, (teamKills.get(key) || 0) + (Number(p.kills) || 0))
  }
  const kpOf = (p) => {
    const raw = Number(p.killParticipation)
    if (Number.isFinite(raw) && p.killParticipation != null) return raw
    const key = teamKeyOf(p, isCherrySubteam)
    return ((Number(p.kills) || 0) + (Number(p.assists) || 0)) / noZero(teamKills.get(key))
  }

  const teams = new Map()
  const allMax = { damage: 0, taken: 0, heal: 0, tower: 0, gold: 0, cs: 0, kills: 0, cc: 0, kp: 0, dgr: 0 }

  for (const p of list) {
    const key = teamKeyOf(p, isCherrySubteam)
    let t = teams.get(key)
    if (!t) {
      t = emptyTeam(key)
      teams.set(key, t)
    }
    const damage = Number(p.damageDealt) || 0
    const taken = Number(p.damageTaken) || 0
    const heal = Number(p.totalHeal) || 0
    const tower = Number(p.damageToTowers) || 0
    const gold = Number(p.goldEarned) || 0
    const cs = Number(p.cs) || 0
    const kills = Number(p.kills) || 0
    const cc = Number(p.ccSeconds) || 0
    const kp = kpOf(p)
    const dgr = damage / noZero(gold)

    t.totalDamage += damage; t.maxDamage = Math.max(t.maxDamage, damage)
    t.totalTaken += taken; t.maxTaken = Math.max(t.maxTaken, taken)
    t.totalHeal += heal; t.maxHeal = Math.max(t.maxHeal, heal)
    t.totalTower += tower; t.maxTower = Math.max(t.maxTower, tower)
    t.totalGold += gold; t.maxGold = Math.max(t.maxGold, gold)
    t.maxCs = Math.max(t.maxCs, cs)
    t.maxKills = Math.max(t.maxKills, kills)
    t.maxCc = Math.max(t.maxCc, cc)
    t.maxKp = Math.max(t.maxKp, kp)
    t.maxDgr = Math.max(t.maxDgr, dgr)

    allMax.damage = Math.max(allMax.damage, damage)
    allMax.taken = Math.max(allMax.taken, taken)
    allMax.heal = Math.max(allMax.heal, heal)
    allMax.tower = Math.max(allMax.tower, tower)
    allMax.gold = Math.max(allMax.gold, gold)
    allMax.cs = Math.max(allMax.cs, cs)
    allMax.kills = Math.max(allMax.kills, kills)
    allMax.cc = Math.max(allMax.cc, cc)
    allMax.kp = Math.max(allMax.kp, kp)
    allMax.dgr = Math.max(allMax.dgr, dgr)
  }

  const team = teams.get(teamKeyOf(self, isCherrySubteam)) || emptyTeam('self')
  const tags = []
  const push = (label, color, priority, content) => tags.push({ label, color, priority, content })

  // 多杀（与 Akari 相同的去重方式）
  let penta = Number(self.pentaKills) || 0
  let quadra = Number(self.quadraKills) || 0
  let triple = Number(self.tripleKills) || 0
  let dbl = Number(self.doubleKills) || 0
  quadra -= penta
  triple -= quadra + penta
  dbl -= triple + quadra + penta
  if (penta > 0) push(times('五杀', penta), COLORS.multikill, 20000)
  if (quadra > 0) push(times('四杀', quadra), COLORS.multikill, 1300)
  if (triple > 0) push(times('三杀', triple), COLORS.multikill, 300 + triple * 15)
  if (dbl > 0) push(times('双杀', dbl), COLORS.multikill, 100 + dbl * 10)

  const damage = Number(self.damageDealt) || 0
  if (damage) {
    const rate = ((damage / noZero(team.totalDamage)) * 100).toFixed(2)
    if (damage === allMax.damage) push('★ 伤害', COLORS.damageBest, 1800, `全场最高伤害：${fmt(damage)}，占队伍伤害的 ${rate}%`)
    else if (damage === team.maxDamage) push('伤害', COLORS.damageTeam, 1750, `队伍最高伤害：${fmt(damage)}，占队伍伤害的 ${rate}%`)
  }

  const taken = Number(self.damageTaken) || 0
  if (taken) {
    const rate = ((taken / noZero(team.totalTaken)) * 100).toFixed(2)
    if (taken === allMax.taken) push('★ 承伤', COLORS.takenBest, 1400, `全场最高承伤：${fmt(taken)}，占队伍承伤的 ${rate}%`)
    else if (taken === team.maxTaken) push('承伤', COLORS.takenTeam, 1350, `队伍最高承伤：${fmt(taken)}，占队伍承伤的 ${rate}%`)
  }

  const heal = Number(self.totalHeal) || 0
  if (heal) {
    const rate = ((heal / noZero(team.totalHeal)) * 100).toFixed(2)
    if (heal === allMax.heal) push('★ 治疗', COLORS.healBest, 1600, `全场最高治疗：${fmt(heal)}，占队伍治疗的 ${rate}%`)
    else if (heal === team.maxHeal) push('治疗', COLORS.healTeam, 1550, `队伍最高治疗：${fmt(heal)}，占队伍治疗的 ${rate}%`)
  }

  const tower = Number(self.damageToTowers) || 0
  if (tower) {
    const rate = ((tower / noZero(team.totalTower)) * 100).toFixed(2)
    if (tower === allMax.tower) push('★ 拆塔', COLORS.towerBest, 900, `全场最高对塔伤害：${fmt(tower)}，占队伍对塔伤害的 ${rate}%`)
    else if (tower === team.maxTower) push('拆塔', COLORS.towerTeam, 850, `队伍最高对塔伤害：${fmt(tower)}，占队伍对塔伤害的 ${rate}%`)
  }

  const soloKills = Number(self.soloKills) || 0
  if (soloKills >= 2) push(times('单杀', soloKills), COLORS.solo, 1700, `造成了 ${soloKills} 次单杀`)

  const gold = Number(self.goldEarned) || 0
  if (gold) {
    const rate = ((gold / noZero(team.totalGold)) * 100).toFixed(2)
    if (gold === allMax.gold) push('★ 金币', COLORS.goldBest, 700, `全场最高经济：${fmt(gold)}，占队伍经济的 ${rate}%`)
    else if (gold === team.maxGold) push('金币', COLORS.goldTeam, 650, `队伍最高经济：${fmt(gold)}，占队伍经济的 ${rate}%`)
  }

  const dgr = damage / noZero(gold)
  if (dgr) {
    const rate = (dgr * 100).toFixed(2)
    if (dgr === allMax.dgr) push('★ 伤转率', COLORS.dgrBest, 1800, `最高伤转率：${rate}%`)
    else if (dgr === team.maxDgr) push('伤转率', COLORS.dgrTeam, 930, `队内最高伤转率：${rate}%`)
  }

  const cs = Number(self.cs) || 0
  if (cs && cs === allMax.cs) push('★ 补兵', COLORS.csBest, 600, `全场最高补兵：${fmt(cs)}`)

  const kills = Number(self.kills) || 0
  if (kills) {
    if (kills === allMax.kills) push('★ 击杀', COLORS.killsBest, 1200, `全场最多击杀：${fmt(kills)}`)
    else if (kills === team.maxKills) push('击杀', COLORS.killsTeam, 1150, `队伍最多击杀：${fmt(kills)}`)
  }

  const kp = kpOf(self)
  if (kp) {
    const rate = (kp * 100).toFixed(2)
    if (kp === allMax.kp) push('★ 参团', COLORS.kpBest, 1100, `全场最高参团率：${rate}%`)
    else if (kp === team.maxKp) push('参团', COLORS.kpTeam, 1050, `队伍最高参团率：${rate}%`)
  }

  const cc = Number(self.ccSeconds) || 0
  if (cc) {
    if (cc === allMax.cc) push('★ 控制', COLORS.ccBest, 1750, `全场最久控制，控制了敌方英雄 ${fmt(cc)} 秒`)
    else if (cc === team.maxCc) push('控制', COLORS.ccTeam, 1700, `队伍最久控制，控制了敌方英雄 ${fmt(cc)} 秒`)
  }

  tags.sort((a, b) => (b.priority || 0) - (a.priority || 0))

  const damageShare = Math.round((damage / noZero(team.totalDamage)) * 100)
  return { killParticipation: kp, damageShare, tags }
}

module.exports = { buildCardExtras }
