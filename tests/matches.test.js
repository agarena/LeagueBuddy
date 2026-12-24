'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const ROOT = path.resolve(__dirname, '..')
const SELF = 'self-puuid'

function objective() {
  return { first: false, kills: 0 }
}

function participant(participantId, overrides = {}) {
  const puuid = overrides.puuid || `player-${participantId}`
  const teamId = overrides.teamId || (participantId <= 5 ? 100 : 200)
  const win = overrides.win == null ? true : overrides.win
  return {
    PlayerScore0: 0,
    PlayerScore1: 0,
    PlayerScore2: 0,
    PlayerScore3: 0,
    PlayerScore4: 0,
    PlayerScore5: 0,
    PlayerScore6: 0,
    PlayerScore7: 0,
    PlayerScore8: 0,
    PlayerScore9: 0,
    PlayerScore10: 0,
    PlayerScore11: 0,
    PlayerBehavior: { PlayerBehavior_IsHeroInCombat: 0 },
    allInPings: 0,
    assistMePings: 0,
    basicPings: 0,
    commandPings: 0,
    dangerPings: 0,
    enemyMissingPings: 0,
    enemyVisionPings: 0,
    getBackPings: 0,
    holdPings: 0,
    needVisionPings: 0,
    onMyWayPings: 0,
    pushPings: 0,
    retreatPings: 0,
    visionClearedPings: 0,
    assists: 2,
    baronKills: 0,
    champExperience: 0,
    champLevel: 6,
    championId: 1000 + participantId,
    championName: `Champion${participantId}`,
    championTransform: 0,
    consumablesPurchased: 0,
    deaths: 1,
    detectorWardsPlaced: 0,
    doubleKills: 0,
    dragonKills: 0,
    eligibleForProgression: false,
    firstBloodAssist: false,
    firstBloodKill: false,
    firstTowerAssist: false,
    firstTowerKill: false,
    gameEndedInEarlySurrender: false,
    gameEndedInIGNBSurrender: false,
    gameEndedInSurrender: false,
    causedGameEndFromIGNBSurrender: false,
    teamEarlySurrendered: false,
    wasPremadeWithIGNBGameEndCauser: false,
    wasPremadeWithSevereTransgressor: false,
    wasSevereTransgressor: false,
    win,
    goldEarned: 12000,
    goldSpent: 11000,
    damageDealtToBuildings: 0,
    damageDealtToEpicMonsters: 0,
    damageDealtToObjectives: 0,
    damageDealtToTurrets: 100,
    damageSelfMitigated: 0,
    largestCriticalStrike: 0,
    magicDamageDealt: 1000,
    magicDamageDealtToChampions: 1000,
    magicDamageTaken: 500,
    physicalDamageDealt: 2000,
    physicalDamageDealtToChampions: 2000,
    physicalDamageTaken: 500,
    totalDamageDealt: 3000,
    totalDamageDealtToChampions: 3000,
    totalDamageShieldedOnTeammates: 0,
    totalDamageTaken: 1000,
    trueDamageDealt: 0,
    trueDamageDealtToChampions: 0,
    trueDamageTaken: 0,
    inhibitorKills: 0,
    inhibitorTakedowns: 0,
    inhibitorsLost: 0,
    nexusKills: 0,
    nexusLost: 0,
    nexusTakedowns: 0,
    turretKills: 0,
    turretTakedowns: 0,
    turretsLost: 0,
    individualPosition: 'TOP',
    lane: 'TOP',
    role: 'SOLO',
    teamPosition: 'TOP',
    item0: 0,
    item1: 0,
    item2: 0,
    item3: 0,
    item4: 0,
    item5: 0,
    item6: 0,
    itemsPurchased: 0,
    kills: 4,
    killingSprees: 0,
    largestKillingSpree: 2,
    largestMultiKill: 1,
    pentaKills: 0,
    quadraKills: 0,
    tripleKills: 0,
    unrealKills: 0,
    neutralMinionsKilled: 20,
    totalAllyJungleMinionsKilled: 0,
    totalEnemyJungleMinionsKilled: 0,
    totalMinionsKilled: 120,
    objectivesStolen: 0,
    objectivesStolenAssists: 0,
    participantId,
    placement: 1,
    playerSubteamId: 0,
    profileIcon: 1,
    puuid,
    riotIdGameName: puuid,
    riotIdTagline: 'CN1',
    subteamPlacement: 1,
    summonerId: participantId,
    summonerLevel: 30,
    summonerName: puuid,
    teamId,
    roleBoundItem: 0,
    playerAugment1: 0,
    playerAugment2: 0,
    playerAugment3: 0,
    playerAugment4: 0,
    playerAugment5: 0,
    playerAugment6: 0,
    sightWardsBoughtInGame: 0,
    visionScore: 10,
    visionWardsBoughtInGame: 0,
    wardsKilled: 0,
    wardsPlaced: 0,
    spell1Casts: 0,
    spell1Id: 4,
    spell2Casts: 0,
    spell2Id: 12,
    spell3Casts: 0,
    spell3Id: 0,
    spell4Casts: 0,
    spell4Id: 0,
    summoner1Casts: 0,
    summoner2Casts: 0,
    longestTimeSpentLiving: 0,
    timeCCingOthers: 0,
    timePlayed: 1800,
    totalTimeCCDealt: 0,
    totalTimeSpentDead: 0,
    totalHeal: 0,
    totalHealsOnTeammates: 0,
    totalUnitsHealed: 0,
    challenges: {},
    missions: {},
    perks: {
      statPerks: { defense: 0, flex: 0, offense: 0 },
      styles: []
    },
    ...overrides
  }
}

function game(gameId, overrides = {}) {
  const selfWin = overrides.selfWin == null ? true : overrides.selfWin
  const participants = overrides.participants || [
    participant(1, { puuid: SELF, win: selfWin, teamId: 100 }),
    participant(2, { puuid: 'ally-a', win: selfWin, teamId: 100 }),
    participant(6, { puuid: 'enemy-b', win: !selfWin, teamId: 200 })
  ]
  const gameCreation = overrides.gameCreation == null ? 1760000000000 : overrides.gameCreation
  const gameDuration = overrides.gameDuration == null ? 1800 : overrides.gameDuration
  const queueId = overrides.queueId == null ? 420 : overrides.queueId
  const gameMode = overrides.gameMode || 'CLASSIC'
  const gameType = overrides.gameType || 'MATCHED_GAME'
  const endOfGameResult = overrides.endOfGameResult || 'GameResult'
  return {
    metadata: {
      product: 'lol',
      tags: [],
      participants: participants.map((p) => p.puuid),
      timestamp: new Date(gameCreation).toISOString(),
      data_version: '1',
      info_type: 'SUMMARY',
      match_id: `TENCENT_HN1_${gameId}`,
      private: false
    },
    json: {
      endOfGameResult,
      gameCreation,
      gameDuration,
      gameEndTimestamp: gameCreation + gameDuration * 1000,
      gameId,
      gameMode,
      gameName: '',
      gameStartTimestamp: gameCreation,
      gameType,
      gameVersion: '16.1.1',
      mapId: 11,
      participants,
      platformId: 'HN1',
      queueId,
      seasonId: 0,
      teams: [
        {
          bans: [],
          objectives: {
            baron: objective(),
            champion: objective(),
            dragon: objective(),
            horde: objective(),
            inhibitor: objective(),
            riftHerald: objective(),
            tower: objective(),
            atakhan: objective()
          },
          teamId: 100,
          win: selfWin
        },
        {
          bans: [],
          objectives: {
            baron: objective(),
            champion: objective(),
            dragon: objective(),
            horde: objective(),
            inhibitor: objective(),
            riftHerald: objective(),
            tower: objective(),
            atakhan: objective()
          },
          teamId: 200,
          win: !selfWin
        }
      ],
      tournamentCode: ''
    }
  }
}

function wrappedGames(games) {
  return games.map((summary) => ({ gameId: summary.json.gameId, source: 'sgp', data: summary }))
}

function filteredFixtureGames() {
  const remakeParticipants = [
    participant(1, { puuid: SELF, win: true, gameEndedInEarlySurrender: true }),
    participant(2, { puuid: 'ally-a', win: true }),
    participant(6, { puuid: 'enemy-b', win: false })
  ]
  return [
    game(1, { queueId: 420, selfWin: true }),
    game(2, { queueId: 430, selfWin: false }),
    game(3, { queueId: 450, gameMode: 'ARAM', selfWin: true }),
    game(4, { queueId: 830, selfWin: true }),
    game(5, { queueId: 420, gameType: 'PRACTICE_GAME', selfWin: true }),
    game(6, { queueId: 420, participants: remakeParticipants }),
    game(7, { queueId: 420, endOfGameResult: 'Abort_TooFewPlayers', selfWin: false })
  ]
}

test('vendored SGP module exposes the fixed-commit server map and resolver', () => {
  const sgp = require('../core/vendor/akari/sgp')
  assert.equal(sgp.getSgpServerId('TENCENT', 'HN1'), 'TENCENT_HN1')
  assert.equal(
    sgp.BUILTIN_SGP_LEAGUE_SERVERS_CONFIG.servers.TENCENT_HN1.matchHistory,
    'https://hn1-k8s-sgp.lol.qq.com:21019'
  )
})

test('LCU process parser retains region and Riot platform for SGP routing', () => {
  const connection = require('../core/lcu/connection')
  const parsed = connection.parseUxCommandLine(
    '"C:\\Games\\LeagueClient\\LeagueClientUx.exe" --app-port=5999 --remoting-auth-token=abc --region=TENCENT --rso_platform_id=TJ100 --rso_original_platform_id=WT3_NEW'
  )
  assert.equal(parsed.port, 5999)
  assert.equal(parsed.token, 'abc')
  assert.equal(parsed.region, 'TENCENT')
  assert.equal(parsed.rsoPlatformId, 'TJ100')
  assert.equal(parsed.originalRsoPlatformId, 'WT3_NEW')
})

test('LCU disk cache contains no credentials and a fresh process rediscovers them', () => {
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lol-conn-cache-test-'))
  try {
    const script = (credentialsAvailable) => `
      const fs = require('node:fs')
      const path = require('node:path')
      const os = require('node:os')
      os.tmpdir = () => ${JSON.stringify(cacheDir)}
      const originalExistsSync = fs.existsSync
      fs.existsSync = (file) => String(file).toLowerCase().endsWith('lockfile')
        ? false
        : originalExistsSync(file)
      // 本用例验证 PowerShell 兜底路径：禁用原生模块/客户端日志，并让 tasklist 失败
      for (const nativePath of [${JSON.stringify(path.join(ROOT, 'core/vendor/akari/akari-input-win64.node'))}, ${JSON.stringify(path.join(ROOT, 'vendor/league-akari/native/win32-x64/addons/akari-input-win64.node'))}]) {
        require.cache[nativePath] = { id: nativePath, filename: nativePath, loaded: true, exports: {} }
      }
      fs.readdirSync = () => []
      const childProcess = require('node:child_process')
      childProcess.execFile = (cmd, _args, _options, callback) => {
        if (cmd === 'tasklist') {
          process.nextTick(() => callback(Object.assign(new Error('tasklist blocked'), { code: 1 }), '', 'blocked'))
          return
        }
        process.nextTick(() => callback(null, ${JSON.stringify(credentialsAvailable
          ? 'LeagueClientUx.exe --app-port=5999 --remoting-auth-token=secret-lcu-token --region=TENCENT --rso_platform_id=HN1'
          : '')}))
      }
      let verifyCalls = 0
      const apiPath = require.resolve(${JSON.stringify(path.join(ROOT, 'core/lcu/api.js'))})
      require.cache[apiPath] = {
        id: apiPath,
        filename: apiPath,
        loaded: true,
        exports: {
          async lcuRequest() {
            verifyCalls += 1
            return { status: 200, json: { puuid: 'self-puuid' } }
          }
        }
      }
      const connection = require(${JSON.stringify(path.join(ROOT, 'core/lcu/connection.js'))})
      connection.discover({ force: true }).then((conn) => {
        process.stdout.write(JSON.stringify({ conn, verifyCalls }))
      })
    `
    const run = (credentialsAvailable) => {
      const result = spawnSync(process.execPath, ['-e', script(credentialsAvailable)], {
        cwd: ROOT,
        encoding: 'utf8',
        timeout: 30000
      })
      assert.equal(result.status, 0, result.stderr)
      return JSON.parse(result.stdout)
    }

    const first = run(true)
    assert.equal(first.conn.token, 'secret-lcu-token')
    assert.equal(first.verifyCalls, 1)
    const cacheFile = path.join(cacheDir, 'lol-lcu-conn-cache.json')
    const cacheText = fs.readFileSync(cacheFile, 'utf8')
    assert.equal(/token|authorization|secret|password/i.test(cacheText), false)
    assert.equal(cacheText.includes('5999'), true)

    const restarted = run(false)
    assert.equal(restarted.conn, null)
    assert.equal(restarted.verifyCalls, 0)

    fs.writeFileSync(cacheFile, JSON.stringify({
      at: Date.now(), port: 5999, token: 'legacy-secret-token', region: 'TENCENT', rsoPlatformId: 'HN1'
    }))
    const legacy = run(false)
    assert.equal(legacy.conn, null)
    assert.equal(legacy.verifyCalls, 0)
    assert.equal(fs.readFileSync(cacheFile, 'utf8').includes('legacy-secret-token'), false)
  } finally {
    fs.rmSync(cacheDir, { recursive: true, force: true })
  }
})

test('Shanghai slots use Monday-first weekdays and 06/12/18/24 boundaries', () => {
  const { shanghaiSlot } = require('../core/matches/time-buckets')
  const cases = [
    ['2026-12-07T15:59:59.999Z', 0, 3],
    ['2026-12-07T16:00:00.000Z', 1, 0],
    ['2026-12-07T21:59:59.999Z', 1, 0],
    ['2026-12-07T22:00:00.000Z', 1, 1],
    ['2026-12-08T03:59:59.999Z', 1, 1],
    ['2026-12-08T04:00:00.000Z', 1, 2],
    ['2026-12-08T09:59:59.999Z', 1, 2],
    ['2026-12-08T10:00:00.000Z', 1, 3],
    ['2026-12-08T15:59:59.999Z', 1, 3],
    ['2026-12-08T16:00:00.000Z', 2, 0]
  ]
  for (const [timestamp, weekday, timeBucket] of cases) {
    assert.deepEqual(shanghaiSlot(timestamp), { weekday, timeBucket }, timestamp)
  }
  assert.equal(shanghaiSlot('not-a-date'), null)
})

test('time grid aggregates wins and losses into the correct Shanghai cell', () => {
  const { aggregateTimeGrid } = require('../core/matches/time-buckets')
  const grid = aggregateTimeGrid([
    { gameCreation: '2026-12-06T22:00:00.000Z', win: true },
    { gameCreation: '2026-12-07T03:59:59.999Z', win: false },
    { gameCreation: '2026-12-07T04:00:00.000Z', win: true }
  ])
  assert.equal(grid.cells.length, 28)
  assert.deepEqual(grid.cells.find((c) => c.weekday === 0 && c.timeBucket === 1), {
    weekday: 0,
    weekdayLabel: '周一',
    timeBucket: 1,
    timeLabel: '06:00-12:00',
    games: 2,
    wins: 1,
    losses: 1,
    winRate: 0.5
  })
  assert.equal(grid.cells.find((c) => c.weekday === 0 && c.timeBucket === 2).games, 1)
})

test('default filtering removes PVE, non-matched, remake, and abort games', () => {
  const { filterGames, summarizeGames } = require('../core/matches/service')
  const result = filterGames(filteredFixtureGames(), { mode: 'all', queue: null, puuid: SELF })
  assert.deepEqual(result.games.map((g) => g.gameId), [1, 2, 3])
  assert.deepEqual(result.excluded, {
    pve: 1,
    nonMatched: 1,
    remake: 1,
    abort: 1,
    missingSelf: 0,
    queue: 0,
    mode: 0
  })
  assert.deepEqual(summarizeGames(result.games, SELF), { games: 3, wins: 2, losses: 1, winRate: 2 / 3 })
})

test('short games without remake or abort evidence remain included', () => {
  const { filterGames } = require('../core/matches/service')
  const result = filterGames([game(1, { queueId: 420, gameDuration: 60 })], {
    mode: 'all',
    queue: null,
    puuid: SELF
  })
  assert.deepEqual(result.games.map((g) => g.gameId), [1])
  assert.equal(result.excluded.remake, 0)
  assert.equal(result.excluded.abort, 0)
})

test('mode and queue filters select only matching games', () => {
  const { filterGames, buildModeBreakdown } = require('../core/matches/service')
  const games = filteredFixtureGames()
  assert.deepEqual(
    filterGames(games, { mode: 'ranked', queue: null, puuid: SELF }).games.map((g) => g.gameId),
    [1]
  )
  assert.deepEqual(
    filterGames(games, { mode: 'all', queue: 450, puuid: SELF }).games.map((g) => g.gameId),
    [3]
  )
  const all = filterGames(games, { mode: 'all', queue: null, puuid: SELF }).games
  assert.deepEqual(
    buildModeBreakdown(all, SELF).map((row) => [row.mode, row.games, row.wins, row.losses]),
    [
      ['CLASSIC', 2, 1, 1],
      ['ARAM', 1, 1, 0]
    ]
  )
})

test('recommendation ignores buckets below the minimum sample', () => {
  const { aggregateTimeGrid, recommendTimeSlot } = require('../core/matches/time-buckets')
  const records = []
  for (let i = 0; i < 5; i++) records.push({ gameCreation: '2026-12-06T22:00:00.000Z', win: i < 4 })
  for (let i = 0; i < 4; i++) records.push({ gameCreation: '2026-12-07T04:00:00.000Z', win: true })
  const recommendation = recommendTimeSlot(aggregateTimeGrid(records), 5)
  assert.equal(recommendation.eligible, true)
  assert.equal(recommendation.weekday, 0)
  assert.equal(recommendation.timeBucket, 1)
  assert.equal(recommendation.games, 5)
  assert.equal(recommendation.winRate, 0.8)
  const insufficient = recommendTimeSlot(aggregateTimeGrid(records), 6)
  assert.equal(insufficient.eligible, false)
  assert.equal(insufficient.reason, 'INSUFFICIENT_SAMPLE')
})

test('teammate stats count only same-team games and flag small samples', () => {
  const { buildTeammateStats } = require('../core/matches/relationship')
  const games = [
    game(1, { selfWin: true }),
    game(2, { selfWin: true }),
    game(3, { selfWin: false }),
    game(4, {
      selfWin: true,
      participants: [
        participant(1, { puuid: SELF, win: true }),
        participant(3, { puuid: 'ally-c', win: true }),
        participant(6, { puuid: 'enemy-b', win: false })
      ]
    })
  ]
  const stats = buildTeammateStats(wrappedGames(games), SELF, { minimumSample: 2 })
  const allyA = stats.find((row) => row.puuid === 'ally-a')
  assert.deepEqual(allyA, {
    puuid: 'ally-a',
    gameName: 'ally-a',
    tagLine: 'CN1',
    games: 3,
    wins: 2,
    losses: 1,
    winRate: 2 / 3,
    minimumSample: 2,
    sampleSufficient: true
  })
  assert.equal(stats.find((row) => row.puuid === 'ally-c').sampleSufficient, false)
  assert.equal(stats.some((row) => row.puuid === 'enemy-b'), false)
})

test('SGP SUMMARY pagination sends count/startIndex/server headers and deduplicates locally', async () => {
  const { fetchMatchSummaries } = require('../core/matches/service')
  const firstPage = Array.from({ length: 299 }, (_, i) => game(i + 1))
  firstPage.push(game(1))
  const pages = [firstPage, [game(300), game(1)]]
  const requests = []
  const http = {
    get: async (url, config) => {
      requests.push({ url, config })
      return { data: { games: pages[requests.length - 1] } }
    }
  }
  const games = await fetchMatchSummaries({
    puuid: SELF,
    serverId: 'TENCENT_HN1',
    count: 300,
    http
  })
  assert.equal(games.length, 300)
  assert.equal(new Set(games.map((g) => g.gameId)).size, 300)
  assert.equal(requests.length, 2)
  assert.equal(requests[0].url, `/match-history-query/v1/products/lol/player/${SELF}/SUMMARY`)
  assert.equal(requests[0].config.params.startIndex, 0)
  assert.equal(requests[0].config.params.count, 300)
  assert.equal(requests[1].config.params.startIndex, 300)
  assert.equal(requests[1].config.params.count, 300)
  assert.equal(requests[0].config.headers['x-akari-sgp-server-id'], 'TENCENT_HN1')
  assert.equal(requests[0].config.headers['x-akari-token-type'], 'entitlements')
})

test('short SUMMARY pages continue until an empty page or enough unique games', async () => {
  const { fetchMatchSummaries } = require('../core/matches/service')
  const requests = []
  const pages = [[game(1), game(2)], [game(3)], []]
  const http = {
    get: async (_url, config) => {
      requests.push(config.params.startIndex)
      return { data: { games: pages[requests.length - 1] } }
    }
  }
  const games = await fetchMatchSummaries({ puuid: SELF, serverId: 'TENCENT_HN1', count: 300, http })
  assert.deepEqual(games.map((g) => g.gameId), [1, 2, 3])
  assert.deepEqual(requests, [0, 2, 3])
})

test('duplicate SUMMARY pages continue instead of stopping at zero additions', async () => {
  const { fetchMatchSummaries } = require('../core/matches/service')
  const requests = []
  const pages = [[game(1), game(1)], [game(1)], [game(2)], []]
  const http = {
    get: async (_url, config) => {
      requests.push(config.params.startIndex)
      return { data: { games: pages[requests.length - 1] } }
    }
  }
  const games = await fetchMatchSummaries({ puuid: SELF, serverId: 'TENCENT_HN1', count: 300, http })
  assert.deepEqual(games.map((g) => g.gameId), [1, 2])
  assert.deepEqual(requests, [0, 2, 3, 4])
})

test('invalid SUMMARY entries advance the cursor and do not end pagination', async () => {
  const { fetchMatchSummaries } = require('../core/matches/service')
  const requests = []
  const pages = [[{}, { json: {} }], [game(1)], []]
  const http = {
    get: async (_url, config) => {
      requests.push(config.params.startIndex)
      return { data: { games: pages[requests.length - 1] } }
    }
  }
  const games = await fetchMatchSummaries({ puuid: SELF, serverId: 'TENCENT_HN1', count: 300, http })
  assert.deepEqual(games.map((g) => g.gameId), [1])
  assert.deepEqual(requests, [0, 2, 3])
})

test('repeated SUMMARY pages are bounded by the maximum page count', async () => {
  const { fetchMatchSummaries } = require('../core/matches/service')
  const requests = []
  const http = {
    get: async (_url, config) => {
      requests.push(config.params.startIndex)
      return { data: { games: [game(1)] } }
    }
  }
  const games = await fetchMatchSummaries({ puuid: SELF, serverId: 'TENCENT_HN1', count: 300, http })
  assert.deepEqual(games.map((g) => g.gameId), [1])
  assert.equal(requests.length, 20)
  assert.equal(requests.at(-1), 19)
})

test('loadMatchStats uses a Bearer token, filters data, and never caches credentials', async (t) => {
  const { loadMatchStats } = require('../core/matches/service')
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lol-match-stats-test-'))
  t.after(() => fs.rmSync(cacheDir, { recursive: true, force: true }))
  const tokenRequests = []
  const httpRequests = []
  const clientOptions = []
  const dependencies = {
    getConnection: async () => ({ summoner: { puuid: SELF }, region: 'TENCENT', rsoPlatformId: 'HN1' }),
    request: async (_conn, apiPath) => {
      tokenRequests.push(apiPath)
      return { status: 200, json: { accessToken: 'secret-token-value' } }
    },
    createHttpClient: (options) => {
      clientOptions.push(options)
      return {
        get: async (url, config) => {
          httpRequests.push({ url, config })
          return {
            data: {
              games: httpRequests.length === 1
                ? [game(1, { queueId: 420 }), game(2, { queueId: 430, selfWin: false })]
                : []
            }
          }
        }
      }
    },
    now: () => 1760000000000
  }

  const first = await loadMatchStats({ mode: 'all', count: 300, force: false, cacheDir }, dependencies)
  assert.equal(first.summary.games, 2)
  assert.equal(first.summary.wins, 1)
  assert.equal(first.summary.losses, 1)
  assert.equal(first.cached, false)
  assert.equal(tokenRequests[0], '/entitlements/v1/token')
  assert.equal(clientOptions[0].headers.Authorization, 'Bearer secret-token-value')
  assert.equal(clientOptions[0].baseURL, 'https://hn1-k8s-sgp.lol.qq.com:21019')

  const cacheText = fs.readdirSync(cacheDir).filter((name) => name.endsWith('.json')).map((name) => fs.readFileSync(path.join(cacheDir, name), 'utf8')).join('\n')
  assert.equal(cacheText.includes('secret-token-value'), false)
  assert.equal(cacheText.includes('accessToken'), false)
  assert.equal(cacheText.includes('Authorization'), false)

  const second = await loadMatchStats({ mode: 'ranked', count: 300, force: false, cacheDir }, dependencies)
  assert.equal(second.cached, true)
  assert.equal(second.summary.games, 1)
  assert.equal(tokenRequests.length, 1)
  assert.equal(httpRequests.length, 2)

  await loadMatchStats({ mode: 'all', count: 300, force: true, cacheDir }, dependencies)
  assert.equal(tokenRequests.length, 2)
  assert.equal(httpRequests.length, 3)
})

test('loadMatchStats preserves elevation diagnostics when LCU credentials are unreadable', async () => {
  const { loadMatchStats } = require('../core/matches/service')
  const diagnose = { needsElevation: true, reason: '需要管理员权限读取客户端启动参数' }
  await assert.rejects(
    loadMatchStats({ count: 300 }, {
      getConnection: async () => null,
      diagnose: () => diagnose
    }),
    (error) => error.code === 'NEEDS_ELEVATION' && error.diagnose === diagnose
  )
})

test('count validation accepts only supported SUMMARY sizes', () => {
  const { normalizeOptions } = require('../core/matches/service')
  for (const count of [300, 500, 750, 1000]) assert.equal(normalizeOptions({ count }).count, count)
  assert.throws(() => normalizeOptions({ count: 301 }), { code: 'BAD_COUNT' })
})

test('core CommonJS entry exports loadMatchStats', () => {
  assert.equal(typeof require('../core').loadMatchStats, 'function')
})

test('CLI stats command forwards filters and emits JSON', () => {
  const corePath = require.resolve('../core')
  const cliPath = path.join(ROOT, 'cli', 'lol.js')
  const fixture = {
    summary: { games: 1, wins: 1, losses: 0, winRate: 1 },
    modes: [],
    timeGrid: { timeZone: 'Asia/Shanghai', cells: [] },
    recommendation: { eligible: false },
    teammates: []
  }
  const script = `
    const corePath = ${JSON.stringify(corePath)};
    require.cache[corePath] = {
      id: corePath,
      filename: corePath,
      loaded: true,
      exports: {
        configure() {},
        async loadMatchStats(options) {
          return { ...${JSON.stringify(fixture)}, receivedOptions: options };
        }
      }
    };
    process.argv = ['node', 'cli/lol.js', 'stats', '--mode', 'ranked', '--count', '500', '--queue', '420', '--min-samples', '7', '--force', '--json'];
    require(${JSON.stringify(cliPath)});
  `
  const result = spawnSync(process.execPath, ['-e', script], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, LOL_CLI_ELEVATED: '1' },
    timeout: 30000
  })
  assert.equal(result.status, 0, result.stderr)
  const output = JSON.parse(result.stdout)
  assert.deepEqual(output.receivedOptions, {
    mode: 'ranked',
    count: 500,
    force: true,
    queue: 420,
    minimumSample: 7
  })
})
