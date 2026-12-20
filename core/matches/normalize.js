'use strict'

// 将 SGP 战绩摘要归一化为存储行（games / participants）。
// 数据来源说明：SGP SUMMARY 的 json.participants 已包含 KDA、装备、符文、
// 海克斯（playerAugment1-6）、伤害、视野、多杀、单杀等全量字段，
// 因此无需再逐局请求 DETAILS 接口。

const {
  toBasicInfo,
  toParticipants,
  isPveGame,
  isMatchedGame,
  isRemake,
  isAbort
} = require('../vendor/akari/analysis')

const RANKED_QUEUES = new Set([420, 440])

function toWrapped(raw) {
  const json = raw && raw.data && raw.data.json ? raw.data.json : null
  const gameId = json ? Number(json.gameId) : Number.NaN
  if (!json || !Number.isFinite(gameId)) return null
  return { gameId, source: 'sgp', data: raw.data }
}

function sideOf(basicInfo, teamId) {
  if (!basicInfo.isTwoTeam) return null
  if (teamId === 100) return 'blue'
  if (teamId === 200) return 'red'
  return null
}

function compactIds(list) {
  return (list || []).map((id) => (Number(id) > 0 ? Number(id) : null))
}

function normalizeSummary(raw, selfPuuid) {
  const wrapped = toWrapped(raw)
  if (!wrapped) return null
  const basicInfo = toBasicInfo(wrapped)
  const scope = {
    summary: wrapped,
    basicInfo,
    participants: toParticipants(wrapped, basicInfo),
    teams: null
  }
  const pve = (() => {
    try {
      return isPveGame()(scope) === true
    } catch {
      return false
    }
  })()
  const matched = (() => {
    try {
      return isMatchedGame()(scope) === true
    } catch {
      return false
    }
  })()

  const game = {
    gameId: basicInfo.gameId,
    queueId: basicInfo.queueId,
    gameMode: basicInfo.gameMode,
    gameType: basicInfo.gameType,
    mapId: basicInfo.mapId,
    gameVersion: basicInfo.gameVersion,
    creation: Number(basicInfo.gameCreation),
    durationSec: Number(basicInfo.gameDuration),
    endOfGameResult: basicInfo.endOfGameResult || null,
    mutators: basicInfo.gameModeMutators || null,
    isCherrySubteam: basicInfo.isCherrySubteam === true,
    isRanked: RANKED_QUEUES.has(basicInfo.queueId),
    kind: pve ? 'pve' : matched ? 'matched' : 'other',
    selfLp: null
  }

  const participants = []
  for (const p of scope.participants) {
    const remake = (() => {
      try {
        return isRemake()({ participant: p }) === true
      } catch {
        return false
      }
    })()
    const abort = (() => {
      try {
        return isAbort()({ participant: p }) === true
      } catch {
        return false
      }
    })()
    participants.push({
      puuid: p.puuid,
      participantId: p.participantId,
      gameName: p.gameName || '',
      tagLine: p.tagLine || '',
      profileIconId: Number(p.profileIconId) || 0,
      summonerLevel: Number(p.summonerLevel) || 0,
      teamId: p.teamId,
      side: sideOf(basicInfo, p.teamId),
      playerSubteamId: p.playerSubteamId,
      championId: Number(p.championId),
      position: p.position || null,
      level: p.level,
      kills: p.kills,
      deaths: p.deaths,
      assists: p.assists,
      kda: Number.isFinite(p.kda) ? p.kda : null,
      killParticipation: Number.isFinite(p.killParticipation) ? p.killParticipation : null,
      cs: p.cs,
      goldEarned: p.goldEarned,
      goldSpent: p.goldSpent,
      damageDealt: p.totalDamageDealtToChampions,
      damageDealtPhysical: p.physicalDamageDealtToChampions,
      damageDealtMagic: p.magicDamageDealtToChampions,
      damageDealtTrue: p.trueDamageDealtToChampions,
      damageTaken: p.totalDamageTaken,
      damageTakenPhysical: p.physicalDamageTaken,
      damageTakenMagic: p.magicDamageTaken,
      damageTakenTrue: p.trueDamageTaken,
      damageToTowers: p.totalDamageToTowers,
      totalHeal: p.totalHeal,
      healAndShield: p.effectiveHealAndShielding,
      ccSeconds: p.timeCCingOthers,
      visionScore: p.visionScore,
      items: compactIds(p.items),
      spells: compactIds(p.spells),
      perks: {
        statPerks: p.perks && p.perks.statPerks ? p.perks.statPerks : null,
        styles: p.perks && Array.isArray(p.perks.styles)
          ? p.perks.styles.map((style) => ({
              description: style.description,
              style: style.style,
              selections: (style.selections || []).map((sel) => Number(sel.perk))
            }))
          : []
      },
      augments: compactIds(p.augments).filter((id) => id != null),
      doubleKills: p.doubleKills,
      tripleKills: p.tripleKills,
      quadraKills: p.quadraKills,
      pentaKills: p.pentaKills,
      soloKills: p.soloKills,
      isSurrender: p.isSurrender === true,
      remake,
      abort,
      result: remake ? 'remake' : abort ? 'abort' : p.win === true ? 'win' : 'loss',
      win: !remake && !abort && p.win === true
    })
  }

  return { game, participants }
}

// 供 LP 推算的排位对局遍历（仅取 self 的参与者行）
function rankedGamesWithSelf(store, selfPuuid) {
  const rows = []
  for (const game of Object.values(store.games)) {
    if (!game.isRanked) continue
    const self = (store.participants[game.gameId] || []).find((p) => p.puuid === selfPuuid)
    if (self) rows.push({ game, self })
  }
  return rows.sort((a, b) => b.game.creation - a.game.creation)
}

module.exports = {
  RANKED_QUEUES,
  normalizeSummary,
  rankedGamesWithSelf
}
