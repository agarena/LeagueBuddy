'use strict'

const test = require('node:test')
const assert = require('node:assert')
const path = require('node:path')

const { computeTeamSynergy } = require(path.join(__dirname, '..', 'core', 'matches', 'team-synergy'))
const { computeStatsFromStore, recentGamesFromStore } = require(path.join(__dirname, '..', 'core', 'matches', 'analysis'))

const SELF = 'self'
const A = 'puuid-a'
const B = 'puuid-b'
const C = 'puuid-c'

function player(puuid, teamId, extra = {}) {
  return { puuid, teamId, playerSubteamId: 0, gameName: puuid.toUpperCase(), tagLine: 'T1', championId: 1, position: 'TOP', kills: 1, deaths: 1, assists: 1, win: false, ...extra }
}

function game(gameId, creation, rows, extra = {}) {
  return { gameId: String(gameId), creation, queueId: 440, gameMode: 'CLASSIC', durationSec: 1800, kind: 'matched', ...extra }
}

function storeOf(games, participants) {
  return { puuid: SELF, games: Object.fromEntries(games.map((g) => [g.gameId, g])), participants }
}

test('队伍合体：只统计自己参加、且至少两名房间成员同队的有效对局', () => {
  const r1 = [player(SELF, 100, { win: true }), player(A, 100), player(B, 100), player('stranger', 200)]
  const r2 = [player(SELF, 100, { win: false }), player(A, 100), player(B, 200)]
  const r3 = [player(SELF, 100, { win: true }), player('stranger', 100)]
  const store = storeOf([game(3, 3000, r3), game(1, 2000, r1), game(2, 1000, r2)], { 1: r1, 2: r2, 3: r3 })
  const result = computeTeamSynergy(store, SELF, [A, B, C])
  // g1：三人同队；g2：只有 A 同队（B 在对面）；g3：没有房间成员
  assert.equal(result.togetherGames, 2)
  assert.equal(result.togetherWins, 1)
  assert.equal(result.togetherWinRate, 0.5)
  assert.equal(result.selfGames, 3, '本人整体有效对局包含没有房间队友的场次')
  assert.equal(result.selfWins, 2)
  assert.equal(result.selfWinRate, 2 / 3)
  assert.equal(result.bySize[3].games, 1)
  assert.equal(result.bySize[2].games, 1)
  assert.equal(result.fullTeam.games, 0, '没有五人齐的对局')
  const pairAB = result.pairs.find((p) => (p.a === A && p.b === B) || (p.a === B && p.b === A))
  assert.equal(pairAB.games, 1, '两两组合只算两人同场同队')
  const pairSelfA = result.pairs.find((p) => p.a === SELF || p.b === SELF)
  assert.equal(pairSelfA.games, 2)
  assert.equal(pairSelfA.aName, 'PUUID-A#T1')
  assert.deepEqual(result.recentTogether.map((g) => g.gameId), ['1', '2'], '最近一起打按时间倒序')
  assert.equal(result.recentTogether[0].members.length, 3, '人数按实际同场的房间成员算，不多算')
  assert.equal(result.recentTogether[0].win, true)
})

test('队伍合体：排除人机、重开与中断的对局，没有记录时胜率为空', () => {
  const pve = game(1, 3000, [player(SELF, 100), player(A, 100)], { kind: 'pve' })
  const remake = game(2, 2000, [player(SELF, 100, { remake: true }), player(A, 100)])
  const abort = game(3, 1000, [player(SELF, 100, { abort: true }), player(A, 100)])
  const store = storeOf([pve, remake, abort], {
    1: [player(SELF, 100), player(A, 100)],
    2: [player(SELF, 100, { remake: true }), player(A, 100)],
    3: [player(SELF, 100, { abort: true }), player(A, 100)]
  })
  const result = computeTeamSynergy(store, SELF, [A])
  assert.equal(result.togetherGames, 0)
  assert.equal(result.togetherWinRate, null)
  assert.equal(result.selfGames, 0, '重开、中断与人机都不算有效对局')
  assert.equal(result.selfWins, 0)
  assert.equal(result.selfWinRate, null, '0 场时整体胜率为空')
  assert.deepEqual(result.pairs, [])
  assert.deepEqual(result.recentTogether, [])
})

test('队伍合体：单人房间没有房间队友时也统计本人整体有效对局', () => {
  const win = [player(SELF, 100, { win: true }), player('stranger', 200)]
  const lose = [player(SELF, 100, { win: false }), player('stranger', 100)]
  const remake = [player(SELF, 100, { remake: true, win: true })]
  const abort = [player(SELF, 100, { abort: true, win: true })]
  const pve = [player(SELF, 100, { win: true })]
  const noSelf = [player('stranger', 100, { win: true })]
  const store = storeOf(
    [
      game(1, 5000, win),
      game(2, 4000, lose),
      game(3, 3000, remake),
      game(4, 2000, abort),
      game(5, 1000, pve, { kind: 'pve' }),
      game(6, 500, noSelf)
    ],
    { 1: win, 2: lose, 3: remake, 4: abort, 5: pve, 6: noSelf }
  )
  const result = computeTeamSynergy(store, SELF, [])
  assert.equal(result.memberCount, 1)
  assert.equal(result.selfGames, 2)
  assert.equal(result.selfWins, 1)
  assert.equal(result.selfWinRate, 0.5)
  assert.equal(result.togetherGames, 0)
  assert.equal(result.togetherWinRate, null)
})

test('队伍合体：没有任何对局时整体胜率为空', () => {
  const result = computeTeamSynergy(storeOf([], {}), SELF, [])
  assert.equal(result.selfGames, 0)
  assert.equal(result.selfWins, 0)
  assert.equal(result.selfWinRate, null)
})

test('队伍合体：五人齐单独统计，窗口上限按有效场数计', () => {
  const all = [SELF, A, B, C, 'puuid-d']
  const games = []
  const participants = {}
  for (let i = 1; i <= 6; i += 1) {
    const rows = all.map((puuid) => player(puuid, 100, { win: i % 2 === 0 }))
    const g = game(i, 1000 * i, rows)
    games.push(g)
    participants[String(i)] = rows
  }
  const store = storeOf(games, participants)
  const result = computeTeamSynergy(store, SELF, all.slice(1), { count: 4 })
  assert.equal(result.togetherGames, 4, '只看最近 4 场有效对局')
  assert.equal(result.selfGames, 4, '本人整体场次同样按窗口上限计')
  assert.equal(result.selfWins, 2)
  assert.equal(result.selfWinRate, 0.5)
  assert.equal(result.fullTeam.games, 4)
  assert.equal(result.fullTeam.winRate, 0.5)
  assert.equal(result.recentTogether.length, 4)
  assert.equal(result.pairs.length, 10, '五人两两组合共 10 对')
})

test('统计结果带常用分路（含胜率），单场记录带单杀与视野分', () => {
  const rowsOf = (self) => [
    { ...player(SELF, 100, self) },
    player('x', 100),
    player('y', 200),
    player('z', 200)
  ]
  const g1 = game(1, 3000, rowsOf({ win: true, position: 'MIDDLE', visionScore: 12, soloKills: 2 }))
  const g2 = game(2, 2000, rowsOf({ win: false, position: 'MIDDLE', visionScore: 8, soloKills: 0 }))
  const g3 = game(3, 1000, rowsOf({ win: true, position: 'JUNGLE', visionScore: 30, soloKills: 1 }))
  const store = storeOf([g1, g2, g3], { 1: rowsOf({ win: true, position: 'MIDDLE', visionScore: 12, soloKills: 2 }), 2: rowsOf({ win: false, position: 'MIDDLE', visionScore: 8, soloKills: 0 }), 3: rowsOf({ win: true, position: 'JUNGLE', visionScore: 30, soloKills: 1 }) })
  const stats = computeStatsFromStore(store, { selfPuuid: SELF, mode: 'all', count: 10 })
  assert.deepEqual(stats.lanes.map((lane) => [lane.position, lane.games, lane.wins]), [['MIDDLE', 2, 1], ['JUNGLE', 1, 1]])
  assert.equal(stats.lanes[0].winRate, 0.5)
  const recent = recentGamesFromStore(store, { selfPuuid: SELF, mode: 'all', count: 10 })
  assert.equal(recent[0].visionScore, 12)
  assert.equal(recent[0].soloKills, 2)
  assert.equal(recent[1].soloKills, 0, '0 次单杀要如实保留，不能变成空值')
})
