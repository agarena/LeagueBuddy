'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')

const { extractJungleTendency, createLiveRemindScenario } = require('../core/ai/scenarios/live-remind')
const {
  DEFAULT_LIMIT,
  MIN_SAMPLE_GAMES,
  fetchEnemyJunglerAnalysis,
  summarizeJungleAnalysis,
  getLastError
} = require('../core/ai/jungle-data')

const ENEMY_PUUID = 'enemy-jungler-puuid'
const ENEMY_CHAMPION_ID = 64
const LANE_POSITION = {
  top: { x: 3000, y: 10000 },
  mid: { x: 7500, y: 7500 },
  bot: { x: 10000, y: 3000 }
}
const POSITIONS = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY']
const VICTIM_BY_LANE = { top: 1, mid: 3, bot: 4 }

function makeParticipant(id, overrides = {}) {
  return {
    puuid: `puuid-${id}`,
    participantId: id,
    teamId: id <= 5 ? 100 : 200,
    championId: 1,
    teamPosition: POSITIONS[(id - 1) % 5],
    spell1Id: 4,
    spell2Id: 14,
    riotIdGameName: `p${id}`,
    riotIdTagline: 'NA1',
    profileIcon: 0,
    kills: 0,
    deaths: 0,
    assists: 0,
    win: id <= 5,
    gameEndedInEarlySurrender: false,
    gameEndedInSurrender: false,
    teamEarlySurrendered: false,
    champLevel: 15,
    totalDamageDealtToChampions: 10000,
    physicalDamageDealtToChampions: 5000,
    magicDamageDealtToChampions: 5000,
    trueDamageDealtToChampions: 0,
    totalDamageTaken: 15000,
    physicalDamageTaken: 8000,
    magicDamageTaken: 7000,
    trueDamageTaken: 0,
    goldEarned: 12000,
    goldSpent: 11000,
    neutralMinionsKilled: 100,
    totalMinionsKilled: 20,
    damageDealtToTurrets: 1000,
    totalHeal: 2000,
    visionScore: 25,
    timeCCingOthers: 10,
    totalDamageShieldedOnTeammates: 0,
    item0: 0,
    item1: 0,
    item2: 0,
    item3: 0,
    item4: 0,
    item5: 0,
    item6: 0,
    doubleKills: 0,
    tripleKills: 0,
    quadraKills: 0,
    pentaKills: 0,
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
    ...overrides
  }
}

function makeFrames(ganks = []) {
  const frames = []
  for (let minute = 0; minute <= 5; minute += 1) {
    const level = minute < 3 ? 2 : minute === 3 ? 3 : 4
    frames.push({
      timestamp: minute * 60000,
      participantFrames: {
        6: {
          position: { x: 7000, y: 7000 },
          level,
          minionsKilled: 0,
          jungleMinionsKilled: minute === 3 ? 15 : 6
        }
      },
      events: []
    })
  }
  for (const gank of ganks) {
    const timeMs = Math.round((Number(gank.timeSec) || 0) * 1000)
    const frameIndex = Math.min(5, Math.max(0, Math.floor(timeMs / 60000)))
    frames[frameIndex].events.push({
      type: 'CHAMPION_KILL',
      timestamp: timeMs,
      killerId: 6,
      victimId: VICTIM_BY_LANE[gank.lane] || 1,
      assistingParticipantIds: [],
      position: LANE_POSITION[gank.lane] || LANE_POSITION.mid
    })
  }
  return frames
}

// 构造 SGP SUMMARY 的 json 部分：默认是敌方打野（participantId 6，惩戒 + JUNGLE）的召唤师峡谷对局
function makeSummaryJson({
  gameId,
  ganks = [],
  mapId = 11,
  gameMode = 'CLASSIC',
  gameType = 'MATCHED_GAME',
  queueId = 420,
  creation = 1700000000000,
  duration = 1800,
  enemyPosition = 'JUNGLE',
  enemySpells = [11, 4],
  enemyPuuid = ENEMY_PUUID,
  enemyEarlySurrender = false
} = {}) {
  const participants = []
  for (let id = 1; id <= 10; id += 1) {
    const isEnemyJungler = id === 6
    participants.push(
      makeParticipant(id, {
        puuid: isEnemyJungler ? enemyPuuid : `puuid-${id}`,
        championId: isEnemyJungler ? ENEMY_CHAMPION_ID : id + 10,
        teamPosition: isEnemyJungler ? enemyPosition : POSITIONS[(id - 1) % 5],
        spell1Id: isEnemyJungler ? enemySpells[0] : 4,
        spell2Id: isEnemyJungler ? enemySpells[1] : 14,
        gameEndedInEarlySurrender: isEnemyJungler ? enemyEarlySurrender : false
      })
    )
  }
  return {
    gameId,
    gameVersion: '14.1.1.1',
    gameMode,
    gameType,
    mapId,
    queueId,
    gameCreation: creation,
    gameDuration: duration,
    endOfGameResult: 'GameComplete',
    participants,
    _frames: makeFrames(ganks)
  }
}

function wrapSummary(json) {
  const { _frames, ...clean } = json
  return { gameId: clean.gameId, source: 'sgp', data: { json: clean } }
}

function framesOf(json) {
  return json._frames
}

function makeSummary(options) {
  return wrapSummary(makeSummaryJson(options))
}

function makeDeps(options = {}) {
  const calls = { summaries: [], details: [] }
  const deps = {
    getConnection: async () => ({ summoner: { puuid: 'self-puuid' }, region: 'TENCENT', rsoPlatformId: 'HN1' }),
    createContext: async () => ({
      serverId: 'TENCENT_HN1',
      config: { matchHistory: 'https://example.invalid', isTencent: true },
      http: { get: async () => ({ data: {} }) },
      api: {}
    }),
    fetchSummaries: async (params) => {
      calls.summaries.push(params)
      if (typeof options.summaries === 'function') return options.summaries(params)
      return { wrapped: options.summaries || [] }
    },
    fetchDetails: async (params) => {
      calls.details.push(params)
      if (typeof options.details === 'function') return options.details(params)
      const map = options.details || {}
      return map[params.gameId]
    }
  }
  if (options.getConnection) deps.getConnection = options.getConnection
  if (options.createContext) deps.createContext = options.createContext
  if (options.analyzeGames) deps.analyzeGames = options.analyzeGames
  if ('fetchSummaries' in options) deps.fetchSummaries = options.fetchSummaries
  if ('fetchDetails' in options) deps.fetchDetails = options.fetchDetails
  return { deps, calls }
}

function validGamesSpec() {
  return [
    { gameId: 5001, ganks: [{ timeSec: 150, lane: 'top' }, { timeSec: 300, lane: 'top' }] },
    { gameId: 5002, ganks: [{ timeSec: 160, lane: 'top' }] },
    { gameId: 5003, ganks: [{ timeSec: 170, lane: 'top' }, { timeSec: 220, lane: 'mid' }] }
  ]
}

function axiosDetailsResponse(frames) {
  return { status: 200, data: { json: { frames } } }
}

test('jungle-data：导出常量符合约定', () => {
  assert.equal(DEFAULT_LIMIT, 5)
  assert.equal(MIN_SAMPLE_GAMES, 3)
})

test('fetchEnemyJunglerAnalysis：成功组装 analysis/games/puuid，可被 extractJungleTendency 消费', async () => {
  const specs = validGamesSpec()
  const jsons = specs.map((spec) => makeSummaryJson(spec))
  const aram = makeSummaryJson({ gameId: 5004, mapId: 12, gameMode: 'ARAM', queueId: 450 })
  const nonJungler = makeSummaryJson({ gameId: 5005, enemyPosition: 'MIDDLE', enemySpells: [4, 14] })
  const summaries = [wrapSummary(jsons[0]), wrapSummary(aram), wrapSummary(jsons[1]), wrapSummary(nonJungler), wrapSummary(jsons[2])]
  const details = {}
  for (const json of jsons) details[json.gameId] = axiosDetailsResponse(framesOf(json))
  const { deps, calls } = makeDeps({ summaries, details })

  const result = await fetchEnemyJunglerAnalysis({ enemyPuuid: ENEMY_PUUID, deps })
  assert.ok(result, '应返回结果')
  assert.equal(result.puuid, ENEMY_PUUID)
  assert.equal(result.games.length, 3)
  assert.deepEqual(result.games.map((g) => g.gameId), [5001, 5002, 5003])
  for (const game of result.games) {
    assert.equal(game.summary.source, 'sgp')
    assert.ok(game.summary.data.json.participants.length === 10)
    assert.equal(game.details.source, 'sgp')
    assert.ok(Array.isArray(game.details.data.json.frames))
  }
  assert.equal(result.analysis.count, 3)
  assert.equal(result.analysis.jungle.gamesAnalyzed, 3)
  assert.equal(getLastError(), null)

  assert.equal(calls.summaries.length, 1)
  assert.equal(calls.summaries[0].puuid, ENEMY_PUUID)
  assert.equal(calls.summaries[0].count, DEFAULT_LIMIT)
  assert.equal(calls.summaries[0].serverId, 'TENCENT_HN1')
  assert.deepEqual(calls.details.map((c) => c.gameId), [5001, 5002, 5003])

  const tendency = extractJungleTendency({ enemyJunglerId: ENEMY_CHAMPION_ID, ...result })
  assert.ok(tendency, '三场有效样本应产出倾向')
  assert.equal(tendency.sampleCount, 3)
  assert.equal(tendency.topLane, 'top')
  assert.deepEqual(tendency.laneCounts, { top: 3, mid: 1, bot: 0 })
  assert.equal(tendency.earlyGankRate, 1)
  assert.equal(tendency.earlyGankGames, 3)
  assert.equal(tendency.approximate, false)
  assert.match(tendency.note, /上路 3 场/)

  const fromAnalysis = extractJungleTendency({ enemyJunglerId: ENEMY_CHAMPION_ID, analysis: result.analysis })
  assert.equal(fromAnalysis.topLane, 'top')
})

test('fetchEnemyJunglerAnalysis：兼容 DETAILS 响应的多种形态（axios / json / 已解包）', async () => {
  const shapes = [
    (frames) => ({ status: 200, data: { json: { frames } } }),
    (frames) => ({ json: { frames } }),
    (frames) => ({ frames }),
    (frames) => ({ data: { frames } }),
    (frames) => ({ info: { frames } })
  ]
  for (const shape of shapes) {
    const jsons = validGamesSpec().map((spec) => makeSummaryJson(spec))
    const details = {}
    for (const json of jsons) details[json.gameId] = shape(framesOf(json))
    const { deps } = makeDeps({ summaries: jsons.map(wrapSummary), details })
    const result = await fetchEnemyJunglerAnalysis({ enemyPuuid: ENEMY_PUUID, deps })
    assert.ok(result, '该 DETAILS 形态应可解析')
    assert.equal(result.games.length, 3)
    assert.equal(result.analysis.jungle.gamesAnalyzed, 3)
  }
})

test('fetchEnemyJunglerAnalysis：过滤非召唤师峡谷、非匹配、人机、非打野、重开与陌生玩家', async () => {
  const invalid = [
    makeSummary({ gameId: 6001, mapId: 12, gameMode: 'ARAM', queueId: 450 }),
    makeSummary({ gameId: 6002, mapId: 30, gameMode: 'CHERRY', queueId: 1700 }),
    makeSummary({ gameId: 6003, mapId: 11, queueId: 830 }),
    makeSummary({ gameId: 6004, enemyPosition: 'MIDDLE', enemySpells: [4, 14] }),
    makeSummary({ gameId: 6005, gameType: 'CUSTOM_GAME' }),
    makeSummary({ gameId: 6006, enemyEarlySurrender: true }),
    makeSummary({ gameId: 6007, enemyPuuid: 'someone-else' })
  ]
  const { deps, calls } = makeDeps({ summaries: invalid, details: {} })
  const result = await fetchEnemyJunglerAnalysis({ enemyPuuid: ENEMY_PUUID, deps })
  assert.equal(result, null)
  assert.equal(calls.details.length, 0, '被过滤的对局不应拉取详情')
  assert.ok(getLastError())

  // 不带惩戒但位置是 JUNGLE、或位置不是打野但带惩戒，都按 analysis 规则视为打野
  const byPosition = makeSummaryJson({ gameId: 6010, enemyPosition: 'JUNGLE', enemySpells: [4, 14] })
  const bySmite = makeSummaryJson({ gameId: 6011, enemyPosition: 'TOP', enemySpells: [11, 4] })
  const bySmite2 = makeSummaryJson({ gameId: 6012, enemyPosition: 'MIDDLE', enemySpells: [4, 11] })
  const details = {}
  for (const json of [byPosition, bySmite, bySmite2]) details[json.gameId] = axiosDetailsResponse(framesOf(json))
  const second = makeDeps({ summaries: [byPosition, bySmite, bySmite2].map(wrapSummary), details })
  const ok = await fetchEnemyJunglerAnalysis({ enemyPuuid: ENEMY_PUUID, deps: second.deps })
  assert.ok(ok)
  assert.equal(ok.games.length, 3)
})

test('fetchEnemyJunglerAnalysis：details 缺失或抛错时跳过，剩余样本足够则继续', async () => {
  const specs = [
    { gameId: 7001, ganks: [{ timeSec: 150, lane: 'top' }] },
    { gameId: 7002, ganks: [{ timeSec: 160, lane: 'mid' }] },
    { gameId: 7003, ganks: [{ timeSec: 170, lane: 'bot' }] },
    { gameId: 7004, ganks: [{ timeSec: 180, lane: 'top' }] },
    { gameId: 7005, ganks: [{ timeSec: 190, lane: 'mid' }] }
  ]
  const jsons = specs.map((spec) => makeSummaryJson(spec))
  const details = (params) => {
    if (params.gameId === 7002) throw new Error('SGP DETAILS 500')
    if (params.gameId === 7004) return null
    const json = jsons.find((j) => j.gameId === params.gameId)
    return axiosDetailsResponse(framesOf(json))
  }
  const { deps, calls } = makeDeps({ summaries: jsons.map(wrapSummary), details })
  const result = await fetchEnemyJunglerAnalysis({ enemyPuuid: ENEMY_PUUID, deps })
  assert.ok(result)
  assert.equal(calls.details.length, 5)
  assert.deepEqual(result.games.map((g) => g.gameId), [7001, 7003, 7005])
  assert.equal(result.analysis.jungle.gamesAnalyzed, 3)

  const allMissing = makeDeps({
    summaries: jsons.map(wrapSummary),
    details: (params) => {
      if (params.gameId === 7001) throw new Error('boom')
      return {}
    }
  })
  const none = await fetchEnemyJunglerAnalysis({ enemyPuuid: ENEMY_PUUID, deps: allMissing.deps })
  assert.equal(none, null)
  assert.ok(getLastError())
})

test('fetchEnemyJunglerAnalysis：有效样本不足返回 null，不编造', async () => {
  const jsons = [
    makeSummaryJson({ gameId: 8001, ganks: [{ timeSec: 150, lane: 'top' }] }),
    makeSummaryJson({ gameId: 8002, ganks: [{ timeSec: 160, lane: 'top' }] })
  ]
  const details = {}
  for (const json of jsons) details[json.gameId] = axiosDetailsResponse(framesOf(json))
  const { deps } = makeDeps({ summaries: jsons.map(wrapSummary), details })
  const result = await fetchEnemyJunglerAnalysis({ enemyPuuid: ENEMY_PUUID, deps })
  assert.equal(result, null)
  assert.match(getLastError(), /样本不足/)

  // 摘要够 5 场，但只有 2 场拿到时间线
  const five = validGamesSpec().concat([
    { gameId: 8003, ganks: [{ timeSec: 150, lane: 'top' }] },
    { gameId: 8004, ganks: [{ timeSec: 150, lane: 'top' }] }
  ]).map((spec) => makeSummaryJson(spec))
  const partial = {}
  for (const json of five.slice(0, 2)) partial[json.gameId] = axiosDetailsResponse(framesOf(json))
  const partialDeps = makeDeps({ summaries: five.map(wrapSummary), details: partial })
  const partialResult = await fetchEnemyJunglerAnalysis({ enemyPuuid: ENEMY_PUUID, deps: partialDeps.deps })
  assert.equal(partialResult, null)
  assert.match(getLastError(), /样本不足/)
})

test('fetchEnemyJunglerAnalysis：puuid 无效直接返回 null，不访问接口', async () => {
  for (const enemyPuuid of ['', '   ', null, undefined, 123, {}, []]) {
    const { deps, calls } = makeDeps({ summaries: [], details: {} })
    const result = await fetchEnemyJunglerAnalysis({ enemyPuuid, deps })
    assert.equal(result, null)
    assert.equal(calls.summaries.length, 0)
    assert.equal(calls.details.length, 0)
    assert.ok(getLastError())
  }
  const noOptions = await fetchEnemyJunglerAnalysis()
  assert.equal(noOptions, null)
  assert.ok(getLastError())
})

test('fetchEnemyJunglerAnalysis：空结果返回 null', async () => {
  for (const summaries of [[], null, undefined, { wrapped: [] }, { page: [] }]) {
    const { deps, calls } = makeDeps({ summaries, details: {} })
    const result = await fetchEnemyJunglerAnalysis({ enemyPuuid: ENEMY_PUUID, deps })
    assert.equal(result, null)
    assert.equal(calls.details.length, 0)
    assert.ok(getLastError())
  }
})

test('fetchEnemyJunglerAnalysis：连接/上下文/接口/分析任一环节失败都返回 null 且不抛错', async () => {
  const jsons = validGamesSpec().map((spec) => makeSummaryJson(spec))
  const details = {}
  for (const json of jsons) details[json.gameId] = axiosDetailsResponse(framesOf(json))
  const cases = [
    { getConnection: async () => null },
    { getConnection: async () => { throw new Error('connection failed') } },
    { createContext: async () => { throw new Error('token missing') } },
    { createContext: async () => null },
    { createContext: async () => ({ serverId: 'TENCENT_HN1', config: {}, api: {} }) },
    { summaries: () => { throw new Error('SGP SUMMARY 503') }, details },
    { summaries: jsons.map(wrapSummary), details, analyzeGames: () => { throw new Error('analyze boom') } },
    { summaries: jsons.map(wrapSummary), details, analyzeGames: () => null }
  ]
  for (const options of cases) {
    const { deps } = makeDeps({ summaries: jsons.map(wrapSummary), details, ...options })
    let result
    await assert.doesNotReject(async () => {
      result = await fetchEnemyJunglerAnalysis({ enemyPuuid: ENEMY_PUUID, deps })
    })
    assert.equal(result, null)
    assert.ok(getLastError(), '失败时应记录 lastError')
  }
})

test('fetchEnemyJunglerAnalysis：limit 默认 5、最多 5 场，传入 limit 生效', async () => {
  const specs = []
  for (let i = 0; i < 7; i += 1) specs.push({ gameId: 9000 + i, ganks: [{ timeSec: 150, lane: 'top' }] })
  const jsons = specs.map((spec) => makeSummaryJson(spec))
  const details = {}
  for (const json of jsons) details[json.gameId] = axiosDetailsResponse(framesOf(json))

  const big = makeDeps({ summaries: jsons.map(wrapSummary), details })
  const capped = await fetchEnemyJunglerAnalysis({ enemyPuuid: ENEMY_PUUID, limit: 20, deps: big.deps })
  assert.ok(capped)
  assert.equal(big.calls.summaries[0].count, DEFAULT_LIMIT)
  assert.equal(capped.games.length, DEFAULT_LIMIT)
  assert.equal(big.calls.details.length, DEFAULT_LIMIT)

  const small = makeDeps({ summaries: jsons.map(wrapSummary), details })
  const tooFew = await fetchEnemyJunglerAnalysis({ enemyPuuid: ENEMY_PUUID, limit: 2, deps: small.deps })
  assert.equal(small.calls.summaries[0].count, 2)
  assert.equal(small.calls.details.length, 2)
  assert.equal(tooFew, null)
  assert.match(getLastError(), /样本不足/)
})

test('fetchEnemyJunglerAnalysis：兼容 fetchSummaries 返回原始 page / 数组 / 未包装 json', async () => {
  const jsons = validGamesSpec().map((spec) => makeSummaryJson(spec))
  const details = {}
  for (const json of jsons) details[json.gameId] = { frames: framesOf(json) }

  const rawPage = makeDeps({
    summaries: () => ({ page: jsons.map((json) => ({ json: { ...json, _frames: undefined } })), rawCount: 3 }),
    details
  })
  const fromPage = await fetchEnemyJunglerAnalysis({ enemyPuuid: ENEMY_PUUID, deps: rawPage.deps })
  assert.ok(fromPage)
  assert.equal(fromPage.games.length, 3)

  const plainJson = jsons.map((json) => {
    const { _frames, ...clean } = json
    return clean
  })
  const direct = makeDeps({ summaries: () => plainJson, details })
  const fromDirect = await fetchEnemyJunglerAnalysis({ enemyPuuid: ENEMY_PUUID, deps: direct.deps })
  assert.ok(fromDirect)
  assert.equal(fromDirect.games.length, 3)

  const plainArray = makeDeps({
    summaries: () => jsons.map((json) => ({ json: Object.fromEntries(Object.entries(json).filter(([k]) => k !== '_frames')) })),
    details
  })
  const fromArray = await fetchEnemyJunglerAnalysis({ enemyPuuid: ENEMY_PUUID, deps: plainArray.deps })
  assert.ok(fromArray)
  assert.equal(fromArray.games.length, 3)
})

test('fetchEnemyJunglerAnalysis：可注入 analyzeGames 并透传 games 与 puuid', async () => {
  const jsons = validGamesSpec().map((spec) => makeSummaryJson(spec))
  const details = {}
  for (const json of jsons) details[json.gameId] = axiosDetailsResponse(framesOf(json))
  const seen = []
  const customAnalysis = { jungle: { gamesAnalyzed: 3, gankPositions: [{ lane: 'bot' }] } }
  const { deps } = makeDeps({
    summaries: jsons.map(wrapSummary),
    details,
    analyzeGames: (games, puuid) => {
      seen.push({ games, puuid })
      return customAnalysis
    }
  })
  const result = await fetchEnemyJunglerAnalysis({ enemyPuuid: ENEMY_PUUID, deps })
  assert.ok(result)
  assert.equal(result.analysis, customAnalysis)
  assert.equal(seen.length, 1)
  assert.equal(seen[0].puuid, ENEMY_PUUID)
  assert.equal(seen[0].games.length, 3)
})

test('fetchEnemyJunglerAnalysis：结果可直接接入 createLiveRemindScenario 生成开局提醒', async () => {
  const specs = validGamesSpec()
  const jsons = specs.map((spec) => makeSummaryJson(spec))
  const details = {}
  for (const json of jsons) details[json.gameId] = axiosDetailsResponse(framesOf(json))
  const { deps } = makeDeps({ summaries: jsons.map(wrapSummary), details })

  const notified = []
  const scenario = createLiveRemindScenario({
    getConfig: () => ({ live: { jungleGankReminder: true } }),
    notify: (text, meta) => notified.push({ text, meta }),
    getEnemyJunglerGames: (championId, ctx) =>
      fetchEnemyJunglerAnalysis({ enemyPuuid: ctx && ctx.facts ? ctx.facts.puuid : '', deps })
  })
  const out = scenario.onEvent({
    type: 'live.enemy_jungler_identified',
    facts: { championId: ENEMY_CHAMPION_ID, puuid: ENEMY_PUUID }
  })
  assert.equal(out.action, 'pending')
  await new Promise((resolve) => setTimeout(resolve, 20))
  const state = scenario.getState()
  assert.ok(state.jungleReminder, '应生成开局提醒')
  assert.match(state.jungleReminder, /上路/)
  assert.ok(state.tendency)
  assert.equal(state.tendency.topLane, 'top')
  assert.equal(notified.length, 1)
  assert.equal(notified[0].meta.kind, 'jungle-gank')
})

test('fetchEnemyJunglerAnalysis：默认走 SGP SUMMARY/DETAILS 路径，并替换子服占位符', async () => {
  const jsons = validGamesSpec().map((spec) => makeSummaryJson(spec))
  const byId = new Map(jsons.map((json) => [json.gameId, json]))
  const requests = []
  const http = {
    get: async (url, config) => {
      requests.push({ url, config })
      if (String(url).includes('/SUMMARY')) {
        const games = jsons.map((json) => ({
          json: Object.fromEntries(Object.entries(json).filter(([key]) => key !== '_frames'))
        }))
        return { data: { games } }
      }
      const match = /_(\d+)\/DETAILS$/.exec(String(url))
      const json = match ? byId.get(Number(match[1])) : null
      return { data: { json: { frames: json ? framesOf(json) : [] } } }
    }
  }
  const { deps } = makeDeps({
    getConnection: async () => ({ summoner: { puuid: 'self-puuid' } }),
    createContext: async () => ({
      serverId: 'TENCENT_HN1',
      config: { matchHistory: 'https://example.invalid', isTencent: true },
      http,
      api: {}
    }),
    fetchSummaries: undefined,
    fetchDetails: undefined
  })
  const result = await fetchEnemyJunglerAnalysis({ enemyPuuid: ENEMY_PUUID, deps })
  assert.ok(result)
  assert.equal(result.games.length, 3)
  const summaryUrl = requests.find((r) => r.url.includes('/SUMMARY')).url
  assert.match(summaryUrl, new RegExp(`/player/${ENEMY_PUUID}/SUMMARY`))
  const detailUrls = requests.filter((r) => r.url.includes('/DETAILS')).map((r) => r.url)
  assert.deepEqual(detailUrls, [
    '/match-history-query/v1/products/lol/HN1_5001/DETAILS',
    '/match-history-query/v1/products/lol/HN1_5002/DETAILS',
    '/match-history-query/v1/products/lol/HN1_5003/DETAILS'
  ])
  assert.ok(detailUrls.every((url) => !url.includes('@akari:sgpServerSubId@')))

  const euwRequests = []
  const euwHttp = {
    get: async (url) => {
      euwRequests.push(url)
      if (String(url).includes('/SUMMARY')) {
        const games = jsons.map((json) => ({
          json: Object.fromEntries(Object.entries(json).filter(([key]) => key !== '_frames'))
        }))
        return { data: { games } }
      }
      const match = /_(\d+)\/DETAILS$/.exec(String(url))
      const json = match ? byId.get(Number(match[1])) : null
      return { data: { json: { frames: json ? framesOf(json) : [] } } }
    }
  }
  const euw = makeDeps({
    getConnection: async () => ({ summoner: { puuid: 'self-puuid' } }),
    createContext: async () => ({
      serverId: 'EUW',
      config: { matchHistory: 'https://example.invalid', regionPathParam: 'EUW1' },
      http: euwHttp,
      api: {}
    }),
    fetchSummaries: undefined,
    fetchDetails: undefined
  })
  const euwResult = await fetchEnemyJunglerAnalysis({ enemyPuuid: ENEMY_PUUID, deps: euw.deps })
  assert.ok(euwResult)
  assert.ok(euwRequests.includes('/match-history-query/v1/products/lol/EUW1_5001/DETAILS'))
})

test('summarizeJungleAnalysis：压缩摘要供日志', async () => {
  assert.equal(typeof summarizeJungleAnalysis(null), 'string')
  assert.match(summarizeJungleAnalysis({ games: [], analysis: null }), /无可用|暂无/)

  const specs = validGamesSpec()
  const jsons = specs.map((spec) => makeSummaryJson(spec))
  const details = {}
  for (const json of jsons) details[json.gameId] = axiosDetailsResponse(framesOf(json))
  const { deps } = makeDeps({ summaries: jsons.map(wrapSummary), details })
  const result = await fetchEnemyJunglerAnalysis({ enemyPuuid: ENEMY_PUUID, deps })
  const text = summarizeJungleAnalysis(result)
  assert.match(text, /近 3 场对局/)
  assert.match(text, /有效样本 3 场/)
  assert.match(text, /top 4 \/ mid 1 \/ bot 0/)
})
