'use strict'

// 玩家资料栏「总览」与各模式窗口：基于归一化 store 计算，
// 评分口径对齐 LeagueAkari 的 Akari Score（MIT，见 THIRD_PARTY_NOTICES.md）。

const { modeMatches, primaryModeOf, PRIMARY_MODES } = require('./duo')

const PRIMARY_WINDOW_LIMIT = 1000

const KDA_BASELINE = 2
const KDA_WEIGHT = 3 / 7
const KDA_MAX_SCORE = 1
const WIN_RATE_BASELINE = 0.5
const WIN_RATE_WEIGHT = 1
const DAMAGE_WEIGHT = 3
const DAMAGE_TAKEN_WEIGHT = 2
const HEALING_MIN_RATIO = 0.2
const HEALING_FULL_RATIO = 1.4
const HEALING_SOLO_FULL_RATIO = 1
const HEALING_MAX_SCORE = 2
const CS_MIN_PER_MINUTE = 5
const CS_FULL_PER_MINUTE = 10
const CS_MAX_SCORE = 2
const GOLD_WEIGHT = 2
const PARTICIPATION_MIN_SHARE = 0.3
const PARTICIPATION_WEIGHT = 2
const EXPECTED_CONTRIBUTION_FULL_RATIO = 2
const GOLD_FULL_RATIO = 1.5
const VISION_MAX_SCORE = 2

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}

function scoreLinearRange(value, min, max, maxScore) {
  if (max <= min) return 0
  return ((clamp(value, min, max) - min) / (max - min)) * maxScore
}

function scoreExpectedContribution(ratio, fullScoreRatio, maxScore) {
  return scoreLinearRange(ratio, 1, fullScoreRatio, maxScore)
}

function effectiveTeam(game, participant) {
  return game.isCherrySubteam ? `S${participant.playerSubteamId ?? 0}` : `T${participant.teamId}`
}

function collectValidGames(store, puuid, { mode = 'all' } = {}) {
  const rows = []
  const all = Object.values((store && store.games) || {}).sort((a, b) => Number(b.creation) - Number(a.creation) || Number(b.gameId) - Number(a.gameId))
  for (const game of all) {
    const participants = ((store && store.participants) || {})[String(game.gameId)] || []
    const self = participants.find((p) => p && p.puuid === puuid)
    if (!self) continue
    if (game.kind !== 'matched') continue
    if (self.remake || self.abort) continue
    if (!modeMatches(mode, game)) continue
    rows.push({ game, self, participants })
  }
  return rows
}

function gameContribution(game, self, participants) {
  const team = effectiveTeam(game, self)
  const teamRows = participants.filter((p) => effectiveTeam(game, p) === team)
  const teamCount = Math.max(1, teamRows.length)
  const sum = (key) => teamRows.reduce((total, p) => total + (Number(p[key]) || 0), 0)
  const teamDamage = sum('damageDealt')
  const teamTaken = sum('damageTaken')
  const teamGold = sum('goldEarned')
  const teamVision = sum('visionScore')
  const teamKills = sum('kills')
  const mine = (key) => Number(self[key]) || 0
  const ratio = (value, total) => (total > 0 ? (value / total) * teamCount : 0)
  const kills = mine('kills')
  const assists = mine('assists')
  const durationMin = Math.max(1, (Number(game.durationSec) || 0) / 60)
  const kpRaw = Number(self.killParticipation)
  const killParticipation = Number.isFinite(kpRaw) && self.killParticipation != null
    ? kpRaw
    : (kills + assists) / Math.max(1, teamKills)
  return {
    win: self.win === true,
    kills,
    deaths: mine('deaths'),
    assists,
    damageShare: teamDamage > 0 ? mine('damageDealt') / teamDamage : 0,
    takenShare: teamTaken > 0 ? mine('damageTaken') / teamTaken : 0,
    goldShare: teamGold > 0 ? mine('goldEarned') / teamGold : 0,
    csPerMinute: mine('cs') / durationMin,
    killParticipation,
    damageRatio: ratio(mine('damageDealt'), teamDamage),
    takenRatio: ratio(mine('damageTaken'), teamTaken),
    goldRatio: ratio(mine('goldEarned'), teamGold),
    visionRatio: ratio(mine('visionScore'), teamVision),
    healingRatio: teamTaken > 0 ? mine('totalHeal') / (teamTaken / teamCount) : 0,
    teamParticipantCount: teamCount,
    position: String(self.position || '').toUpperCase(),
  }
}

function computeAkariScore(rows, summary) {
  if (!rows.length) return 0
  const avg = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0)
  const kdaScore = clamp(Math.sqrt(Math.max(summary.avgKda - KDA_BASELINE, 0)) * KDA_WEIGHT, 0, KDA_MAX_SCORE)
  const winRateScore = scoreLinearRange(summary.winRate, WIN_RATE_BASELINE, 1, WIN_RATE_WEIGHT)
  const dmgScore = avg(rows.map((r) => scoreExpectedContribution(r.damageRatio, EXPECTED_CONTRIBUTION_FULL_RATIO, DAMAGE_WEIGHT)))
  const takenScore = avg(rows.map((r) => scoreExpectedContribution(r.takenRatio, EXPECTED_CONTRIBUTION_FULL_RATIO, DAMAGE_TAKEN_WEIGHT)))
  const healingScore = avg(rows.map((r) => {
    const full = r.teamParticipantCount === 1 ? HEALING_SOLO_FULL_RATIO : HEALING_FULL_RATIO
    return scoreLinearRange(r.healingRatio, HEALING_MIN_RATIO, full, HEALING_MAX_SCORE)
  }))
  const csScore = avg(rows.map((r) => scoreLinearRange(r.csPerMinute, CS_MIN_PER_MINUTE, CS_FULL_PER_MINUTE, CS_MAX_SCORE)))
  const goldScore = avg(rows.map((r) => scoreExpectedContribution(r.goldRatio, GOLD_FULL_RATIO, GOLD_WEIGHT)))
  const participationScore = avg(rows.map((r) => scoreLinearRange(r.killParticipation, PARTICIPATION_MIN_SHARE, 1, PARTICIPATION_WEIGHT)))
  const visionScore = avg(rows.map((r) => scoreExpectedContribution(r.visionRatio, EXPECTED_CONTRIBUTION_FULL_RATIO, VISION_MAX_SCORE)))
  return kdaScore + winRateScore + dmgScore + takenScore + healingScore + csScore + goldScore + participationScore + visionScore
}

const POSITION_NAMES = { TOP: '上路', JUNGLE: '打野', MIDDLE: '中路', BOTTOM: '下路', UTILITY: '辅助' }

function buildOverviewFromStore(store, puuid, { mode = 'all', limit = 20 } = {}) {
  const valid = collectValidGames(store, puuid, { mode })
  const slice = valid.slice(0, Math.max(1, limit))
  const rows = slice.map(({ game, self, participants }) => gameContribution(game, self, participants))
  const games = rows.length
  const wins = rows.filter((row) => row.win).length
  const kills = rows.reduce((sum, row) => sum + row.kills, 0)
  const deaths = rows.reduce((sum, row) => sum + row.deaths, 0)
  const assists = rows.reduce((sum, row) => sum + row.assists, 0)
  const avgOf = (key) => (games ? rows.reduce((sum, row) => sum + (Number(row[key]) || 0), 0) / games : 0)
  const avgKda = (kills + assists) / Math.max(1, deaths)
  const winRate = games ? wins / games : 0
  const positionCounts = new Map()
  for (const row of rows) {
    if (!row.position || !POSITION_NAMES[row.position]) continue
    positionCounts.set(row.position, (positionCounts.get(row.position) || 0) + 1)
  }
  let mainPosition = ''
  let mainPositionGames = 0
  for (const [position, count] of positionCounts) {
    if (count > mainPositionGames) {
      mainPosition = position
      mainPositionGames = count
    }
  }
  const summary = {
    games,
    wins,
    losses: games - wins,
    winRate,
    avgKda,
    avgKp: avgOf('killParticipation'),
    avgDamageShare: avgOf('damageShare'),
    avgTakenShare: avgOf('takenShare'),
    avgGoldShare: avgOf('goldShare'),
    avgCsPerMin: avgOf('csPerMinute'),
    mainPosition,
    mainPositionLabel: POSITION_NAMES[mainPosition] || '',
    akariScore: computeAkariScore(rows, { avgKda, winRate }),
  }
  return { ...summary, limit, mode }
}

function buildWindowFromGames(valid, { mode, count, source = 'sgp-player', syncedAt = 0, exhausted = true, partial = false }) {
  const limit = Math.max(1, Number(count) || PRIMARY_WINDOW_LIMIT)
  const used = valid.slice(0, limit)
  return {
    mode,
    count: used.length,
    limit,
    requested: limit,
    start: used.length ? used[used.length - 1].game.creation : null,
    end: used.length ? used[0].game.creation : null,
    syncedAt,
    source,
    capped: valid.length >= limit,
    exhausted,
    partial,
    tagSupported: true,
  }
}

function buildModeOverviewFromStore(store, puuid, { count = PRIMARY_WINDOW_LIMIT, syncedAt = 0, source = 'sgp-player' } = {}) {
  const overview = {}
  for (const mode of PRIMARY_MODES) {
    const valid = collectValidGames(store, puuid, { mode })
    const used = valid.slice(0, count)
    const wins = used.filter(({ self }) => self.win === true).length
    overview[mode] = {
      mode,
      games: used.length,
      wins,
      losses: used.length - wins,
      winRate: used.length ? wins / used.length : 0,
      window: buildWindowFromGames(valid, { mode, count, syncedAt, source }),
    }
  }
  return overview
}

function primaryModeCountsFromStore(store, puuid) {
  const counts = {}
  for (const mode of PRIMARY_MODES) counts[mode] = collectValidGames(store, puuid, { mode }).length
  return counts
}

module.exports = {
  PRIMARY_WINDOW_LIMIT,
  effectiveTeam,
  collectValidGames,
  gameContribution,
  buildOverviewFromStore,
  buildModeOverviewFromStore,
  buildWindowFromGames,
  primaryModeCountsFromStore,
  computeAkariScore,
  scoreLinearRange,
  primaryModeOf,
}
