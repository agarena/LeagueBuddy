'use strict'

// 队伍合体：当前房间成员在「自己参加过的对局」里一起组队的战绩。
// 口径：只统计本机归档里自己对局的有效场（排除人机、自定义、重开、中断）；
// 同一局里除自己外还有 ≥1 名房间成员和自己同队，就算「一起组队」。
// 一起组队场次、5 人齐、两两组合、最近一起打都来自同一批对局，数字与明细同源。

const { effectiveTeam } = require('./overview')

const RECENT_LIMIT = 8
const PAIR_LIMIT = 10

function displayName(row) {
  const name = row && row.gameName ? String(row.gameName) : ''
  const tag = row && row.tagLine ? String(row.tagLine) : ''
  if (name) return tag ? `${name}#${tag}` : name
  return row && row.name ? String(row.name) : (row && row.puuid) || ''
}

// 按人数统计的小计：不足两个人的分组不算「一起组队」
function blankBucket() {
  return { games: 0, wins: 0, losses: 0, winRate: null }
}

function finishBucket(bucket) {
  bucket.losses = bucket.games - bucket.wins
  bucket.winRate = bucket.games ? bucket.wins / bucket.games : null
  return bucket
}

function computeTeamSynergy(store, selfPuuid, memberPuuids, { count = 1000 } = {}) {
  const self = String(selfPuuid || (store && store.puuid) || '')
  const members = []
  const seen = new Set()
  for (const value of [self, ...(Array.isArray(memberPuuids) ? memberPuuids : [])]) {
    const puuid = String(value || '')
    if (!puuid || seen.has(puuid)) continue
    seen.add(puuid)
    members.push(puuid)
  }
  const limit = Number.isInteger(count) && count > 0 ? count : 1000
  const result = {
    selfPuuid: self,
    memberPuuids: members,
    memberCount: members.length,
    selfGames: 0,
    selfWins: 0,
    selfWinRate: null,
    togetherGames: 0,
    togetherWins: 0,
    togetherWinRate: null,
    fullTeam: blankBucket(),
    bySize: {},
    pairs: [],
    recentTogether: [],
    names: {}
  }
  if (!self || !store || !members.length) {
    finishBucket(result.fullTeam)
    return result
  }

  const memberSet = new Set(members)
  const games = Object.values(store.games || {})
    .sort((a, b) => Number(b.creation) - Number(a.creation) || Number(b.gameId) - Number(a.gameId))
  const pairs = new Map()
  const addPair = (a, b, win) => {
    const key = a < b ? `${a}|${b}` : `${b}|${a}`
    const row = pairs.get(key) || { key, a: a < b ? a : b, b: a < b ? b : a, games: 0, wins: 0 }
    row.games += 1
    if (win) row.wins += 1
    pairs.set(key, row)
  }
  let scanned = 0
  for (const game of games) {
    if (game.kind !== 'matched') continue
    const rows = (store.participants || {})[String(game.gameId)] || []
    const me = rows.find((p) => p && p.puuid === self)
    if (!me || me.remake || me.abort) continue
    scanned += 1
    if (scanned > limit) break
    // 本人整体有效对局：只要自己参加、非重开/中断的 matched 对局就计入，不要求有房间队友
    result.selfGames += 1
    if (me.win === true) result.selfWins += 1
    const team = effectiveTeam(game, me)
    const mates = rows.filter((p) => p && p.puuid !== self && memberSet.has(p.puuid) && effectiveTeam(game, p) === team)
    for (const row of rows) {
      if (row && memberSet.has(row.puuid) && row.gameName) result.names[row.puuid] = displayName(row)
    }
    if (!mates.length) continue
    const win = me.win === true
    const lineup = [me, ...mates]
    result.togetherGames += 1
    if (win) result.togetherWins += 1
    const size = lineup.length
    result.bySize[size] = result.bySize[size] || blankBucket()
    result.bySize[size].games += 1
    if (win) result.bySize[size].wins += 1
    if (size === 5) {
      result.fullTeam.games += 1
      if (win) result.fullTeam.wins += 1
    }
    for (let i = 0; i < lineup.length; i += 1) {
      for (let j = i + 1; j < lineup.length; j += 1) addPair(lineup[i].puuid, lineup[j].puuid, win)
    }
    if (result.recentTogether.length < RECENT_LIMIT) {
      result.recentTogether.push({
        gameId: game.gameId,
        creation: game.creation,
        queueId: game.queueId,
        gameMode: game.gameMode,
        durationSec: game.durationSec,
        win,
        members: lineup.map((p) => ({
          puuid: p.puuid,
          name: displayName(p),
          championId: Number(p.championId) || 0,
          position: p.position || '',
          kills: Number(p.kills) || 0,
          deaths: Number(p.deaths) || 0,
          assists: Number(p.assists) || 0
        }))
      })
    }
  }
  result.selfWinRate = result.selfGames ? result.selfWins / result.selfGames : null
  result.togetherWinRate = result.togetherGames ? result.togetherWins / result.togetherGames : null
  finishBucket(result.fullTeam)
  for (const key of Object.keys(result.bySize)) finishBucket(result.bySize[key])
  result.pairs = [...pairs.values()]
    .map((row) => ({
      a: row.a,
      b: row.b,
      aName: result.names[row.a] || row.a,
      bName: result.names[row.b] || row.b,
      games: row.games,
      wins: row.wins,
      winRate: row.games ? row.wins / row.games : null
    }))
    .sort((a, b) => b.games - a.games || (b.winRate || 0) - (a.winRate || 0) || String(a.a).localeCompare(String(b.a)))
    .slice(0, PAIR_LIMIT)
  return result
}

module.exports = { computeTeamSynergy, RECENT_LIMIT, PAIR_LIMIT }
