'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')

const {
  buildEloRows,
  buildNextEloFeatures,
  normalizeScope,
  featureNamesFor,
  shanghaiParts
} = require('../core/matches/elo-dataset')
const { analyzeElo, buildArrangement } = require('../core/matches/elo-analysis')
const { mulberry32 } = require('../core/matches/elo-model')

function makeParticipant(puuid, teamId, options = {}) {
  return {
    puuid,
    teamId,
    gameName: options.gameName || '',
    tagLine: options.tagLine || '',
    championId: options.championId || 1,
    position: options.position || 'MIDDLE',
    kills: options.kills ?? 5,
    deaths: options.deaths ?? 3,
    assists: options.assists ?? 5,
    cs: options.cs ?? 150,
    goldEarned: options.goldEarned ?? 12000,
    damageDealt: options.damageDealt ?? 20000,
    visionScore: options.visionScore ?? 20,
    killParticipation: options.killParticipation ?? 0.5,
    win: options.win === true,
    remake: false,
    abort: false
  }
}

function addGame(store, { gameId, creation, durationSec = 1800, win, queueId = 420, gameMode = 'CLASSIC', puuid = 'self', extraPlayers = [] }) {
  const game = {
    gameId,
    queueId,
    gameMode,
    mapId: 11,
    creation,
    durationSec,
    kind: 'matched',
    isRanked: queueId === 420 || queueId === 440,
    isCherrySubteam: false,
    selfLp: null
  }
  store.games[String(gameId)] = game
  const players = [
    makeParticipant(puuid, 100, { win }),
    makeParticipant('ally-1', 100, { win }),
    makeParticipant('ally-2', 100, { win }),
    makeParticipant('ally-3', 100, { win }),
    makeParticipant('ally-4', 100, { win }),
    makeParticipant('enemy-1', 200, { win: !win }),
    makeParticipant('enemy-2', 200, { win: !win }),
    makeParticipant('enemy-3', 200, { win: !win }),
    makeParticipant('enemy-4', 200, { win: !win }),
    makeParticipant('enemy-5', 200, { win: !win }),
    ...extraPlayers
  ]
  store.participants[String(gameId)] = players
  return game
}

function makeStore(puuid = 'self') {
  return { version: 1, puuid, serverId: 'TENCENT_HN1', updatedAt: 0, games: {}, participants: {}, lpSamples: [] }
}

test('特征层：session 切分、连胜、休息与当天局数均为因果口径', () => {
  const store = makeStore()
  const base = Date.UTC(2026, 0, 5, 4, 0, 0) // 上海时间周一 12:00
  addGame(store, { gameId: 1, creation: base, win: true })
  addGame(store, { gameId: 2, creation: base + 35 * 60000, win: true })
  addGame(store, { gameId: 3, creation: base + 3.5 * 3600000, win: false }) // 间隔 145 分钟 → 新 session

  const ds = buildEloRows(store, { scope: 'all' })
  assert.equal(ds.rows.length, 3)
  assert.equal(ds.sessions.length, 2)
  assert.deepEqual(ds.sessions.map((s) => s.games.length), [2, 1])

  const [r1, r2, r3] = ds.rows
  assert.equal(r1.features.streak, 0)
  assert.equal(r1.features.sessionIndex, 0)
  assert.equal(r1.features.newSession, 1)
  assert.equal(r1.features.gamesToday, 0)
  assert.equal(r1.features.slot_2, 1)
  assert.equal(r1.features.weekend, 0)
  assert.ok(Math.abs(r1.features.recentWinRate10) < 1e-12)

  assert.equal(r2.features.streak, 1)
  assert.equal(r2.features.sessionIndex, 1)
  assert.equal(r2.features.newSession, 0)
  assert.equal(r2.features.gamesToday, 1)
  assert.ok(Math.abs(r2.meta.restMin - 5) < 1e-6)
  assert.equal(r2.meta.streakBefore, 1)
  assert.equal(r2.meta.streakAfter, 2)

  assert.equal(r3.features.streak, 2)
  assert.equal(r3.features.sessionIndex, 0)
  assert.equal(r3.features.newSession, 1)
  assert.equal(r3.features.gamesToday, 2)
  assert.equal(r3.meta.streakAfter, -1)
  assert.equal(r2.meta.restMin, 5)
  // 第二行近 10 场收缩胜率只看到第一行（1 胜）
  assert.ok(Math.abs(r2.features.recentWinRate10 - ((1 + 2.5) / 6 - 0.5)) < 1e-12)

  // 下一局状态：刚结束 10 分钟属于同 session 延续；3 小时之后为新 session 首局
  const lastEnd = r3.meta.endAt
  const cont = buildNextEloFeatures(ds, lastEnd + 10 * 60000)
  assert.equal(cont.context.inSession, true)
  assert.equal(cont.features.sessionIndex, 1)
  assert.equal(cont.features.streak, -1)
  assert.equal(cont.features.newSession, 0)
  assert.equal(cont.features.gamesToday, 3)
  const fresh = buildNextEloFeatures(ds, lastEnd + 9 * 3600000)
  assert.equal(fresh.context.inSession, false)
  assert.equal(fresh.features.sessionIndex, 0)
  assert.equal(fresh.features.newSession, 1)
  assert.equal(fresh.features.gamesToday, 0)
})

test('特征层：scope 过滤与模式哑变量', () => {
  const store = makeStore()
  const base = Date.UTC(2026, 0, 5, 12, 0, 0)
  addGame(store, { gameId: 1, creation: base, win: true, queueId: 420, gameMode: 'CLASSIC' })
  addGame(store, { gameId: 2, creation: base + 3600000, win: false, queueId: 440, gameMode: 'CLASSIC' })
  addGame(store, { gameId: 3, creation: base + 7200000, win: true, queueId: 450, gameMode: 'ARAM' })
  addGame(store, { gameId: 4, creation: base + 10800000, win: true, queueId: 2400, gameMode: 'KIWI' })
  // 重开局不计入
  addGame(store, { gameId: 5, creation: base + 14400000, win: false, queueId: 420, gameMode: 'CLASSIC' })
  store.participants['5'][0].remake = true

  assert.equal(buildEloRows(store, { scope: 'all' }).rows.length, 4)
  assert.equal(buildEloRows(store, { scope: 'solo' }).rows.length, 1)
  assert.equal(buildEloRows(store, { scope: 'ranked' }).rows.length, 2)
  assert.equal(buildEloRows(store, { scope: 'aram' }).rows.length, 2)
  assert.equal(normalizeScope('bad-value'), 'all')

  const allNames = featureNamesFor('all')
  const soloNames = featureNamesFor('solo')
  assert.ok(allNames.includes('mode_solo') && allNames.includes('mode_aram'))
  assert.ok(!soloNames.includes('mode_solo'))
  const allRows = buildEloRows(store, { scope: 'all' }).rows
  assert.equal(allRows[0].features.mode_solo, 1)
  assert.equal(allRows[1].features.mode_flex, 1)
  assert.equal(allRows[2].features.mode_aram, 1)
  assert.equal(allRows[3].features.mode_aram, 1)
})

function buildSyntheticStore({ games = 180, seed = 5 } = {}) {
  const store = makeStore()
  const rand = mulberry32(seed)
  let creation = Date.UTC(2026, 0, 5, 12, 0, 0)
  const names = ['阿狸', '薇恩', '盲僧', '盖伦', '金克丝']
  for (let i = 1; i <= games; i += 1) {
    if (i > 1) {
      const sameSession = i % 5 !== 1
      creation += sameSession ? (35 + Math.floor(rand() * 15)) * 60000 : 5 * 3600000
    }
    const win = rand() < 0.52
    const gameId = 1000 + i
    addGame(store, { gameId, creation, win })
    const players = store.participants[String(gameId)]
    for (let pi = 0; pi < players.length; pi += 1) {
      const p = players[pi]
      p.championId = names[Math.floor(rand() * names.length)]
      p.kills = Math.floor(rand() * 12)
      p.deaths = Math.floor(rand() * 8)
      p.assists = Math.floor(rand() * 14)
      p.cs = 80 + Math.floor(rand() * 180)
      p.damageDealt = 8000 + Math.floor(rand() * 25000)
      p.goldEarned = 7000 + Math.floor(rand() * 12000)
      p.visionScore = Math.floor(rand() * 40)
      p.killParticipation = Math.round(rand() * 100) / 100
    }
    store.participants[String(gameId)][0].championId = names[i % names.length]
  }
  return store
}

function assertFiniteDeep(value, path = 'root') {
  if (value == null) return
  if (typeof value === 'number') {
    assert.ok(Number.isFinite(value), `${path} 非有限数字: ${value}`)
    return
  }
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertFiniteDeep(item, `${path}[${idx}]`))
    return
  }
  if (typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) assertFiniteDeep(item, `${path}.${key}`)
  }
}

test('analyzeElo：完整看板数据结构、回测与确定性', () => {
  const store = buildSyntheticStore({ games: 170 })
  const now = Date.UTC(2026, 1, 1, 12, 0, 0)
  const result = analyzeElo(store, { scope: 'all', now })
  assert.equal(result.meta.validGames, 170)
  assert.equal(result.meta.sufficient, true)
  assert.equal(result.meta.scope, 'all')
  assert.ok(result.nextGame)
  assert.ok(result.nextGame.probability > 0.01 && result.nextGame.probability < 0.99)
  assert.ok(result.nextGame.low <= result.nextGame.probability && result.nextGame.probability <= result.nextGame.high)
  assert.ok(['strong', 'weak'].includes(result.nextGame.confidence))
  assert.ok(Array.isArray(result.nextGame.factors))
  assert.ok(result.nextGame.advice.length > 0)
  assert.ok(result.backtest.n > 0)
  assert.ok(Number.isFinite(result.backtest.model.brier))
  assert.ok(result.backtest.calibration.length === 5)
  assert.equal(result.meta.modelVersion, 'elo-v2')
  for (const key of ['ensemble', 'coin', 'baseRate', 'recent10', 'state', 'bayes']) {
    assert.ok(result.backtest.candidates[key], `缺少候选 ${key}`)
    assert.ok(Number.isFinite(result.backtest.candidates[key].brier))
  }
  assert.ok(result.backtest.weights)
  const weightSum = result.backtest.weights.coin + result.backtest.weights.baseRate + result.backtest.weights.recent10 + result.backtest.weights.bayes
  assert.ok(Math.abs(weightSum - 1) < 0.01)
  assert.ok([1, 4, 16, 64, 256].includes(result.backtest.weights.priorAlpha))
  assert.ok(result.backtest.highConfidence)
  assert.ok(result.backtest.highConfidence.n >= 0)
  assert.ok(result.nextGame.modelProbability > 0.01 && result.nextGame.modelProbability < 0.99)
  assert.ok(result.factors.length >= 12)
  assert.ok(result.rhythm.sessions.count >= 30)
  assert.ok(result.rhythm.stopHazard.rows.length > 0)
  assert.ok(result.rhythm.restEffect.length === 6)
  assert.equal(result.arrangement.groups.length, 4)
  assert.ok(['evidence', 'no_evidence'].includes(result.arrangement.verdict))
  assert.equal(result.lineup.gameId, 1170)
  assertFiniteDeep(result)

  const again = analyzeElo(store, { scope: 'all', now })
  assert.deepEqual(result, again)
})

test('analyzeElo：空库与小样本优雅降级；scope 影响样本量', () => {
  const empty = analyzeElo({ puuid: 'self', games: {}, participants: {} }, { scope: 'solo', now: 0 })
  assert.equal(empty.meta.validGames, 0)
  assert.equal(empty.meta.sufficient, false)
  assert.equal(empty.nextGame, null)
  assert.equal(empty.rhythm.sessions.count, 0)

  const small = makeStore()
  const base = Date.UTC(2026, 0, 5, 12, 0, 0)
  for (let i = 0; i < 20; i += 1) {
    addGame(small, { gameId: i + 1, creation: base + i * 3 * 3600000, win: i % 2 === 0 })
  }
  const partial = analyzeElo(small, { scope: 'all', now: base + 70 * 3600000 })
  assert.equal(partial.meta.validGames, 20)
  assert.equal(partial.meta.sufficient, false)
  assert.equal(partial.nextGame, null)
  assert.equal(partial.rhythm.sessions.count, 20)
  assertFiniteDeep(partial)
})

test('「系统安排」检验：队友显著强于对手时能标出证据', () => {
  const store = makeStore()
  const rows = []
  const rand = mulberry32(3)
  for (let i = 0; i < 25; i += 1) {
    const gameId = 5000 + i
    store.games[String(gameId)] = { gameId, durationSec: 1800, creation: 0, kind: 'matched' }
    const players = [makeParticipant('self', 100, { kills: 4, deaths: 4, assists: 4, damageDealt: 15000, goldEarned: 12000, visionScore: 20, killParticipation: 0.5 })]
    for (let j = 0; j < 4; j += 1) {
      players.push(makeParticipant(`ally-${j}`, 100, { kills: 12 + Math.floor(rand() * 3), deaths: 1, assists: 10, damageDealt: 32000, goldEarned: 18000, visionScore: 35, killParticipation: 0.8 }))
    }
    for (let j = 0; j < 5; j += 1) {
      players.push(makeParticipant(`enemy-${j}`, 200, { kills: 1, deaths: 9, assists: 2, damageDealt: 6000, goldEarned: 7000, visionScore: 6, killParticipation: 0.2 }))
    }
    store.participants[String(gameId)] = players
    rows.push({ gameId, y: 1, features: { streak: 2 }, meta: { durationSec: 1800 } })
  }
  const ds = { rows }
  const result = buildArrangement(store, ds)
  const win2 = result.groups.find((g) => g.state === 'win2')
  assert.equal(win2.n, 25)
  assert.ok(win2.allyScore > win2.enemyScore)
  assert.ok(win2.diff > 0)
  assert.equal(win2.significant, true)
  assert.equal(result.verdict, 'evidence')
})

test('时段解析使用 Asia/Shanghai', () => {
  const parts = shanghaiParts(Date.UTC(2026, 0, 5, 16, 30, 0)) // 上海周二 00:30
  assert.equal(parts.hour, 0)
  assert.equal(parts.dayKey, '2026-01-06')
  assert.equal(parts.weekday, 1)
})
