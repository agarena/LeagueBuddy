'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const player = require('../core/matches/player')
const modeStore = require('../core/matches/mode-store')

const SELF = 'self-puuid-0001'
const OTHER = 'other-puuid-0002'

let seq = 1
function participant(options = {}) {
  return {
    puuid: options.puuid,
    participantId: seq++,
    riotIdGameName: options.name || '玩家',
    riotIdTagline: options.tag || 'CN1',
    profileIcon: options.profileIcon ?? 29,
    championId: options.championId ?? 103,
    teamPosition: options.position ?? 'MIDDLE',
    teamId: options.teamId ?? 100,
    playerSubteamId: 0,
    item0: 3006, item1: 0, item2: 0, item3: 0, item4: 0, item5: 0, item6: 3340,
    spell1Id: 4, spell2Id: 14,
    perks: { statPerks: { offense: 5008, flex: 5008, defense: 5002 }, styles: [] },
    champLevel: 16,
    kills: options.kills ?? 5,
    deaths: options.deaths ?? 2,
    assists: options.assists ?? 7,
    totalDamageDealtToChampions: options.damage ?? 24000,
    totalDamageTaken: options.taken ?? 18000,
    goldEarned: options.gold ?? 14000,
    goldSpent: 13000,
    totalMinionsKilled: 180,
    neutralMinionsKilled: 10,
    totalHeal: 1500,
    visionScore: 24,
    timeCCingOthers: 20,
    win: options.win !== false,
    gameEndedInEarlySurrender: false,
    gameEndedInSurrender: false,
    challenges: { soloKills: 0 },
  }
}

function summary(options = {}) {
  const json = {
    gameId: options.gameId,
    gameVersion: '16.1.1',
    gameMode: 'CLASSIC',
    gameType: 'MATCHED_GAME',
    queueId: options.queueId ?? 420,
    mapId: 11,
    gameCreation: options.creation,
    gameDuration: options.duration ?? 1800,
    endOfGameResult: 'GameComplete',
    gameModeMutators: null,
    participants: options.participants,
  }
  return { gameId: json.gameId, source: 'sgp', data: { json } }
}

function gameFor(gameId, creation, { win = true, queueId = 420 } = {}) {
  const a = participant({ puuid: OTHER, name: '目标玩家', tag: '8888', profileIcon: 44, win, kills: 8, deaths: 2, assists: 6, damage: 32000 })
  const b = participant({ puuid: 'mate-1', name: '队友', tag: '1111', win, kills: 2, deaths: 5, assists: 9, damage: 9000 })
  const c = participant({ puuid: 'foe-1', name: '对手', tag: '2222', teamId: 200, win: !win, kills: 3, deaths: 6, assists: 2, damage: 12000 })
  return summary({ gameId, creation, queueId, participants: [a, b, c] })
}

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'lol-player-test-'))
}

test('fetchPlayerSummaries pages with startIndex and dedupes games', async () => {
  const calls = []
  const pageOne = [gameFor(101, 1000), gameFor(102, 2000)]
  const pageTwo = [gameFor(102, 2000), gameFor(103, 3000)]
  const result = await player.fetchPlayerSummaries({
    puuid: OTHER,
    serverId: 'TENCENT_HN1',
    count: 3,
    pageSize: 2,
    fetchPage: async (params) => {
      calls.push({ startIndex: params.startIndex, count: params.count })
      const page = params.startIndex === 0 ? pageOne : pageTwo
      return { page, wrapped: page }
    },
  })
  assert.deepEqual(calls, [{ startIndex: 0, count: 2 }, { startIndex: 2, count: 1 }])
  assert.deepEqual(result.wrapped.map((item) => item.gameId), [101, 102, 103])
  assert.equal(result.exhausted, false)
})

test('fetchPlayerSummaries requests only the games actually needed', async () => {
  const calls = []
  const items = Array.from({ length: 20 }, (_, index) => ({ gameId: 400 + index }))
  const result = await player.fetchPlayerSummaries({
    puuid: OTHER,
    serverId: 'TENCENT_HN1',
    count: 20,
    fetchPage: async (params) => {
      calls.push({ startIndex: params.startIndex, count: params.count })
      return { page: items, wrapped: items }
    },
  })
  assert.deepEqual(calls, [{ startIndex: 0, count: 20 }])
  assert.equal(result.wrapped.length, 20)
  assert.equal(result.exhausted, false)
})

test('player archive loads the first page only and grows later without refetching', async () => {
  player.clearPlayerCaches()
  const cacheDir = tempDir()
  const dataset = [
    gameFor(301, 9000),
    gameFor(302, 8000),
    gameFor(303, 7000),
    gameFor(304, 6000),
    gameFor(305, 5000),
  ]
  const calls = []
  const deps = {
    now: () => 5_000_000,
    getConnection: async () => ({ sgpServerId: 'TENCENT_HN1', summoner: { puuid: SELF } }),
    createMatchContext: async () => ({ serverId: 'TENCENT_HN1', http: {} }),
    fetchPage: async ({ startIndex, count }) => {
      calls.push({ startIndex, count })
      const page = dataset.slice(startIndex, startIndex + count)
      return { page, wrapped: page }
    },
  }

  const first = await player.getPlayerGames({ puuid: OTHER, mode: 'all', count: 2, cacheDir }, deps)
  assert.equal(first.games.length, 2)
  assert.deepEqual(calls, [{ startIndex: 0, count: 2 }])

  const bigger = await player.getPlayerGames({ puuid: OTHER, mode: 'all', count: 4, cacheDir }, deps)
  assert.equal(bigger.games.length, 4)
  assert.deepEqual(calls, [{ startIndex: 0, count: 2 }, { startIndex: 2, count: 2 }])

  const smaller = await player.getPlayerGames({ puuid: OTHER, mode: 'all', count: 2, cacheDir }, deps)
  assert.equal(smaller.games.length, 2)
  assert.equal(calls.length, 2)

  player.clearPlayerCaches()
  const fromDisk = await player.getPlayerGames({ puuid: OTHER, mode: 'all', count: 2, cacheDir }, deps)
  assert.equal(fromDisk.games.length, 2)
  assert.equal(fromDisk.cached, true)
  assert.equal(calls.length, 2)
})

test('getPlayerStats builds a public archive with overview, mode windows and player flags', async () => {
  player.clearPlayerCaches()
  const cacheDir = tempDir()
  const pages = {
    0: [gameFor(201, 5000, { win: true }), gameFor(202, 4000, { win: false, queueId: 450 })],
  }
  const deps = {
    now: () => 1_000_000,
    getConnection: async () => ({ sgpServerId: 'TENCENT_HN1', summoner: { puuid: SELF } }),
    createMatchContext: async () => ({ serverId: 'TENCENT_HN1', http: {} }),
    fetchPage: async ({ startIndex }) => {
      const page = pages[startIndex] || []
      return { page, wrapped: page }
    },
  }
  const stats = await player.getPlayerStats({ puuid: OTHER, mode: 'solo', count: 1000, cacheDir }, deps)
  assert.equal(stats.puuid, OTHER)
  assert.equal(stats.mode, 'solo')
  assert.equal(stats.summary.games, 1)
  assert.equal(stats.summary.wins, 1)
  assert.equal(stats.window.source, 'sgp-player')
  assert.equal(stats.window.count, 1)
  assert.equal(stats.modeOverview.solo.games, 1)
  assert.equal(stats.modeOverview.aram.games, 1)
  assert.equal(stats.overview.games, 1)
  assert.ok(Number.isFinite(stats.overview.akariScore) && stats.overview.akariScore > 0)
  assert.equal(stats.isOther, true)
  assert.equal(stats.champions[0].championId, 103)

  const list = await player.getPlayerGames({ puuid: OTHER, mode: 'solo', count: 1000, viewerPuuid: SELF, cacheDir }, deps)
  assert.equal(list.games.length, 1)
  const target = list.games[0].players.find((p) => p.puuid === OTHER)
  const mate = list.games[0].players.find((p) => p.puuid === 'mate-1')
  assert.equal(target.isSubject, true)
  assert.equal(target.isSelf, false)
  assert.equal(target.profileIconId, 44)
  assert.equal(mate.isSelf, false)
  assert.equal(mate.isSubject, false)

  const detail = await player.getPlayerGameDetail({ puuid: OTHER, gameId: 201, count: 1000, cacheDir }, deps)
  assert.equal(detail.participants.length, 3)
  assert.ok(detail.participants.some((p) => p.puuid === OTHER && p.profileIconId === 44))

  const cachedDeps = {
    now: () => 2_000_000,
    getConnection: async () => null,
    fetchPage: async () => { throw new Error('should not fetch fresh cache') },
  }
  const cached = await player.getPlayerStats({ puuid: OTHER, mode: 'all', count: 1000, cacheDir }, cachedDeps)
  assert.equal(cached.cached, true)
  assert.equal(cached.summary.games, 2)
})

test('getPlayerProfile reads summoner, ranked and mastery from LCU (self and other)', async () => {
  const calls = []
  const request = async (_conn, apiPath, options = {}) => {
    calls.push({ apiPath, method: options.method || 'GET', body: options.body })
    if (apiPath.startsWith('/lol-summoner/v2/summoners/puuid/')) {
      return { status: 200, json: { puuid: OTHER, gameName: '目标玩家', tagLine: '8888', summonerLevel: 214, profileIconId: 44 } }
    }
    if (apiPath.startsWith('/lol-ranked/v1/ranked-stats/')) {
      return {
        status: 200,
        json: {
          queueMap: {
            RANKED_SOLO_5x5: { tier: 'EMERALD', division: 'IV', leaguePoints: 85, wins: 59, losses: 40, highestTier: 'DIAMOND', highestDivision: 'IV' },
            RANKED_FLEX_SR: { tier: 'NA', division: 'NA', leaguePoints: 0 },
          },
        },
      }
    }
    if (apiPath.startsWith('/lol-champion-mastery/v1/')) {
      return {
        status: 200,
        json: {
          score: 607,
          masteries: [
            { championId: 103, championLevel: 44, championPoints: 459625 },
            { championId: 157, championLevel: 12, championPoints: 12000 },
          ],
        },
      }
    }
    return { status: 404, json: null }
  }
  const deps = {
    now: () => 123,
    getConnection: async () => ({ port: 2999, summoner: { puuid: SELF }, puuid: SELF }),
    request,
  }
  const profile = await player.getPlayerProfile({ puuid: OTHER }, deps)
  assert.equal(profile.available, true)
  assert.equal(profile.isSelf, false)
  assert.equal(profile.summoner.profileIconId, 44)
  assert.equal(profile.summoner.level, 214)
  assert.equal(profile.ranked.solo.label, '翡翠 IV')
  assert.equal(profile.ranked.solo.lp, 85)
  assert.equal(profile.ranked.solo.wins, 59)
  assert.equal(profile.ranked.solo.peakLabel, '钻石 IV')
  assert.equal(profile.ranked.flex, null)
  assert.equal(profile.mastery.available, true)
  assert.equal(profile.mastery.totalPoints, 607)
  assert.equal(profile.mastery.entries[0].championId, 103)
  const masteryCall = calls.find((call) => call.apiPath.includes('champion-mastery'))
  assert.equal(masteryCall.method, 'POST')
  assert.deepEqual(masteryCall.body, { skipCache: true })
  assert.match(masteryCall.apiPath, new RegExp(`/lol-champion-mastery/v1/${OTHER}/champion-mastery/top\\?count=6`))

  const noConn = await player.getPlayerProfile({ puuid: OTHER }, { getConnection: async () => null })
  assert.equal(noConn.available, false)
  assert.equal(noConn.reason, 'NO_CLIENT')
})

test('getPlayerHistoryWithMe counts same-team and versus games from local mode stores', async () => {
  const dataDir = tempDir()
  const store = modeStore.createEmptyModeStore({ puuid: SELF, serverId: 'MOCK', mode: 'solo' })
  const add = (gameId, creation, sameTeam, myWin) => {
    store.games[String(gameId)] = { gameId, creation, durationSec: 1800, queueId: 420, gameMode: 'CLASSIC', kind: 'matched', isCherrySubteam: false, isRanked: true }
    store.participants[String(gameId)] = [
      { puuid: SELF, championId: 103, teamId: 100, kills: 5, deaths: 2, assists: 8, win: myWin, result: myWin ? 'win' : 'loss', remake: false, abort: false },
      { puuid: OTHER, championId: 157, teamId: sameTeam ? 100 : 200, kills: 7, deaths: 3, assists: 4, win: sameTeam ? myWin : !myWin, result: 'win', remake: false, abort: false },
    ]
  }
  add(1, 1000, true, true)
  add(2, 2000, true, false)
  add(3, 3000, false, true)
  modeStore.saveModeStore(store, { dataDir })

  const history = await player.getPlayerHistoryWithMe({ puuid: OTHER, selfPuuid: SELF, dataDir })
  assert.equal(history.count, 3)
  assert.deepEqual(history.sameTeam, { games: 2, wins: 1, losses: 1 })
  assert.deepEqual(history.versus, { games: 1, wins: 1, losses: 0 })
  assert.equal(history.games.length, 3)
  assert.equal(history.games[0].gameId, 3)
  assert.equal(history.games[0].sameTeam, false)
  assert.equal(history.games[0].hisChampionId, 157)

  const selfHistory = await player.getPlayerHistoryWithMe({ puuid: SELF, selfPuuid: SELF, dataDir })
  assert.equal(selfHistory.count, 0)
  assert.equal(selfHistory.isSelf, true)
})
