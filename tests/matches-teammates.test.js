'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { normalizeSummary } = require('../core/matches/normalize')
const modeStore = require('../core/matches/mode-store')
const soloStore = require('../core/matches/teammate-solo-store')
const { listQualifiedTeammates, computeTeammateRows, compareRates } = require('../core/matches/teammates')
const { teammatesView, syncModeTeammates } = require('../core/matches/teammate-sync')
const friendsMod = require('../core/matches/friends')

const SELF = 'self-teammate-puuid'
let seq = 1
let gameSeq = 1

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'lb-teammates-'))
}

function participant({ puuid, teamId = 100, win = true, championId = 1000, name, tag }) {
  return {
    puuid,
    participantId: seq++,
    riotIdGameName: name || `P${puuid.slice(-2)}`,
    riotIdTagline: tag || 'CN1',
    championId,
    teamPosition: 'MIDDLE',
    teamId,
    playerSubteamId: 0,
    item0: 0, item1: 0, item2: 0, item3: 0, item4: 0, item5: 0, item6: 0,
    playerAugment1: 0, playerAugment2: 0, playerAugment3: 0, playerAugment4: 0, playerAugment5: 0, playerAugment6: 0,
    spell1Id: 4, spell2Id: 12,
    perks: { statPerks: null, styles: [] },
    champLevel: 18,
    kills: 5, deaths: 2, assists: 8,
    totalDamageDealtToChampions: 25000,
    physicalDamageDealtToChampions: 10000,
    magicDamageDealtToChampions: 12000,
    trueDamageDealtToChampions: 3000,
    totalDamageTaken: 20000,
    physicalDamageTaken: 9000,
    magicDamageTaken: 8000,
    trueDamageTaken: 3000,
    goldEarned: 15000, goldSpent: 14000,
    neutralMinionsKilled: 40, totalMinionsKilled: 200,
    win,
    gameEndedInEarlySurrender: false,
    gameEndedInSurrender: false,
    teamEarlySurrendered: false,
    damageDealtToTurrets: 8000, totalHeal: 1200,
    visionScore: 30, timeCCingOthers: 35,
    doubleKills: 0, tripleKills: 0, quadraKills: 0, pentaKills: 0,
    challenges: { soloKills: 0 }
  }
}

function rawSummary({ gameId, creation, queueId = 420, gameMode = 'CLASSIC', players }) {
  return {
    gameId,
    source: 'sgp',
    data: {
      json: {
        gameId,
        gameVersion: '16.1.1',
        gameMode,
        gameType: 'MATCHED_GAME',
        queueId,
        mapId: gameMode === 'ARAM' ? 12 : 11,
        gameCreation: creation,
        gameDuration: 1800,
        endOfGameResult: 'GameComplete',
        gameModeMutators: null,
        participants: players
      }
    }
  }
}

function makeStore(mode) {
  return modeStore.createEmptyModeStore({ puuid: SELF, mode, serverId: 'TEST' })
}

function addGame(store, { queueId = 420, gameMode = 'CLASSIC', win = true, teammates = [], opponents = [], creation } = {}) {
  const gameId = gameSeq++
  const players = [
    participant({ puuid: SELF, teamId: 100, win }),
    ...teammates.map((t, i) => participant({ puuid: t.puuid, teamId: 100, win, name: t.name, tag: t.tag, championId: 2000 + i })),
    ...opponents.map((o, i) => participant({ puuid: o.puuid, teamId: 200, win: !win, name: o.name, tag: o.tag, championId: 3000 + i }))
  ]
  const raw = rawSummary({
    gameId,
    creation: creation ?? 1_700_000_000_000 + gameId * 60_000,
    queueId,
    gameMode,
    players
  })
  const item = normalizeSummary(raw, SELF)
  modeStore.upsertModeGames(store, [item])
  return item
}

function addDuoGames(store, teammate, games, wins, opts = {}) {
  for (let i = 0; i < games; i += 1) {
    addGame(store, {
      ...opts,
      teammates: [teammate],
      win: i < wins
    })
  }
}

function seedSolo(store, mode, puuid, { wins, games, selfPresent = 0, base = 1_800_000_000_000 }) {
  const records = []
  for (let i = 0; i < games; i += 1) {
    records.push({ gameId: 700000 + i + (puuid.length * 1000), creation: base + i * 1000, queueId: 420, gameMode: 'CLASSIC', win: i < wins, selfPresent: false })
  }
  for (let i = 0; i < selfPresent; i += 1) {
    records.push({ gameId: 800000 + i + (puuid.length * 1000), creation: base + (games + i) * 1000, queueId: 420, gameMode: 'CLASSIC', win: true, selfPresent: true })
  }
  soloStore.setSoloEntry(store, mode, puuid, {
    status: 'ok',
    fetchedAt: base,
    error: null,
    records
  })
}

test('常驻队友只收客户端好友中同队 ≥5 场的人，非好友不参与，不截断且按同队场次排序', () => {
  const store = makeStore('solo')
  const A = { puuid: 'puuid-aa', name: '四场好友' }
  const B = { puuid: 'puuid-bb', name: '五场好友' }
  const C = { puuid: 'puuid-cc', name: '六场好友' }
  const D = { puuid: 'puuid-dd', name: '好友对手' }
  const E = { puuid: 'puuid-ee', name: '非好友七场' }
  addDuoGames(store, A, 4, 2)
  addDuoGames(store, B, 5, 3)
  addDuoGames(store, C, 6, 4)
  addDuoGames(store, E, 7, 5)
  addGame(store, { opponents: [D], win: true })
  // 与 D 敌对多打几局也不计入同队
  for (let i = 0; i < 6; i += 1) addGame(store, { opponents: [D], win: false })

  const friendPuuids = [A.puuid, B.puuid, C.puuid]
  const friends = [A, B, C, D].map((row) => ({ puuid: row.puuid, gameName: row.name, tagLine: '', name: row.name }))
  const result = listQualifiedTeammates(store, { selfPuuid: SELF, mode: 'solo', friendPuuids, friends })
  assert.equal(result.minDuoGames, 5)
  assert.deepEqual(result.qualified.map((row) => row.puuid), [C.puuid, B.puuid])
  assert.equal(result.excludedCount, 1, '同队 4 场的好友不进榜（非好友与对手从未进入候选池）')
  assert.equal(result.friendCount, 3)
  assert.equal(result.friendsPlayedCount, 3)
  assert.equal(result.qualified[0].duoGames, 6)
  assert.equal(result.qualified[1].duoGames, 5)
  assert.equal(result.qualified[0].name, '六场好友', '名字优先取好友列表最新昵称')

  const view = computeTeammateRows(store, soloStore.createEmptySoloStore({ selfPuuid: SELF }), { selfPuuid: SELF, mode: 'solo', friendPuuids, friends })
  assert.equal(view.qualifiedCount, 2)
  assert.equal(view.friendCount, 3)
  assert.equal(view.teammates.length, 2, '不截断为前 4，全部合格者都返回')
  assert.equal(view.teammates.every((row) => row.sampleState === 'pending' && row.label === null), true)

  const noFriends = computeTeammateRows(store, soloStore.createEmptySoloStore({ selfPuuid: SELF }), { selfPuuid: SELF, mode: 'solo', friendPuuids: [] })
  assert.equal(noFriends.qualifiedCount, 0, '好友列表为空/不可用时不再用同队路人口径兜底')
})

test('标签严格按精确分数比较：差 1 个百分点不标，超过 1 个百分点才标内鬼/混子', () => {
  assert.equal(compareRates(51, 100, 5, 10), 0, '51% vs 50% 恰好 1 个百分点')
  assert.equal(compareRates(52, 100, 5, 10), 1, '52% vs 50% 超过 1 个百分点')
  assert.equal(compareRates(59, 100, 6, 10), 0, '59% vs 60% 恰好 1 个百分点')
  assert.equal(compareRates(58, 100, 6, 10), -1, '58% vs 60% 超过 1 个百分点')
  assert.equal(compareRates(51, 0, 5, 10), 0, '无样本不判定')

  const store = makeStore('solo')
  const solo = soloStore.createEmptySoloStore({ selfPuuid: SELF })
  const cases = [
    ['puuid-01', '临界内鬼侧', 5, 51, 'ready', null],
    ['puuid-02', '临界混子侧', 6, 59, 'ready', null],
    ['puuid-03', '真内鬼', 5, 52, 'ready', '内鬼'],
    ['puuid-04', '真混子', 6, 58, 'ready', '混子'],
    ['puuid-05', '无单排场次', 5, 0, 'insufficient', null],
    ['puuid-06', '单排全是与我同场', 5, 0, 'insufficient', null]
  ]
  const friendPuuids = [...cases.map(([puuid]) => puuid), 'puuid-07', 'puuid-08']
  for (const [puuid, name, duoWins, soloWins, expectedState, expectedLabel] of cases) {
    const mate = { puuid, name }
    addDuoGames(store, mate, 10, duoWins)
    if (puuid === 'puuid-06') {
      seedSolo(solo, 'solo', puuid, { wins: 0, games: 0, selfPresent: 8 })
      soloStore.setSoloEntry(solo, 'solo', puuid, {
        ...soloStore.getSoloEntry(solo, 'solo', puuid),
        status: 'ok'
      })
    } else {
      seedSolo(solo, 'solo', puuid, { wins: soloWins, games: soloWins ? 100 : 0, selfPresent: 0 })
    }
  }
  // 无缓存 → pending；抓取失败且无缓存 → unavailable
  addDuoGames(store, { puuid: 'puuid-07', name: '待同步' }, 5, 2)
  addDuoGames(store, { puuid: 'puuid-08', name: '抓取失败' }, 5, 2)
  soloStore.setSoloEntry(solo, 'solo', 'puuid-08', { status: 'error', fetchedAt: 0, error: 'TIMEOUT', records: [] })

  const view = computeTeammateRows(store, solo, { selfPuuid: SELF, mode: 'solo', now: 1_800_000_000_000, friendPuuids })
  for (const [puuid, name, , , expectedState, expectedLabel] of cases) {
    const row = view.teammates.find((item) => item.puuid === puuid)
    assert.ok(row, `${name} 应在列`)
    assert.equal(row.label, expectedLabel, `${name} 标签`)
    assert.equal(row.sampleState, expectedState, `${name} 样本状态`)
    if (expectedLabel) assert.ok(['traitor', 'fish'].includes(row.verdict))
  }
  const pending = view.teammates.find((item) => item.puuid === 'puuid-07')
  assert.equal(pending.sampleState, 'pending')
  assert.equal(pending.label, null)
  const failed = view.teammates.find((item) => item.puuid === 'puuid-08')
  assert.equal(failed.sampleState, 'unavailable')
  assert.equal(failed.label, null)
  assert.equal(failed.soloGames, 0)

  const traitor = view.teammates.find((item) => item.puuid === 'puuid-03')
  assert.ok(Math.abs(traitor.delta - 0.02) < 1e-9)
  const fish = view.teammates.find((item) => item.puuid === 'puuid-04')
  assert.ok(Math.abs(fish.delta + 0.02) < 1e-9)
})

test('同一常驻队友在不同模式分别用各自窗口判定', () => {
  const solo = makeStore('solo')
  const aram = makeStore('aram')
  const mate = { puuid: 'puuid-multi', name: '双模式队友' }
  addDuoGames(solo, mate, 5, 0, { queueId: 420, gameMode: 'CLASSIC' })
  addDuoGames(aram, mate, 5, 5, { queueId: 450, gameMode: 'ARAM' })

  const soloData = soloStore.createEmptySoloStore({ selfPuuid: SELF })
  seedSolo(soloData, 'solo', mate.puuid, { wins: 5, games: 5 })
  seedSolo(soloData, 'aram', mate.puuid, { wins: 0, games: 5 })

  const soloView = computeTeammateRows(solo, soloData, { selfPuuid: SELF, mode: 'solo', friendPuuids: [mate.puuid] })
  const aramView = computeTeammateRows(aram, soloData, { selfPuuid: SELF, mode: 'aram', friendPuuids: [mate.puuid] })
  assert.equal(soloView.teammates[0].label, '内鬼')
  assert.equal(aramView.teammates[0].label, '混子')
})

test('同步队友单排数据：排除我在场对局、TTL 跳过刷新、抓取失败不造数', async () => {
  const dataDir = tmpDir()
  const store = makeStore('solo')
  store.puuid = SELF
  const T = { puuid: 'puuid-target', name: '目标队友' }
  const U = { puuid: 'puuid-fail', name: '失败队友' }
  addDuoGames(store, T, 5, 0)
  addDuoGames(store, U, 5, 3)
  modeStore.saveModeStore(store, { dataDir })

  // 队友 T 的当前模式历史：10 场不在场（4 胜） + 3 场与我在场（含敌对/同队）
  const dataset = []
  for (let i = 0; i < 10; i += 1) {
    dataset.push(rawSummary({
      gameId: 910000 + i,
      creation: 1_750_000_000_000 + i * 1000,
      queueId: 420,
      players: [participant({ puuid: T.puuid, teamId: 100, win: i < 4 }), participant({ puuid: 'other-1', teamId: 200, win: i >= 4 })]
    }))
  }
  for (let i = 0; i < 3; i += 1) {
    dataset.push(rawSummary({
      gameId: 920000 + i,
      creation: 1_750_100_000_000 + i * 1000,
      queueId: 420,
      players: [
        participant({ puuid: SELF, teamId: i === 0 ? 200 : 100, win: i === 0 }),
        participant({ puuid: T.puuid, teamId: 100, win: i !== 0 }),
        participant({ puuid: 'other-2', teamId: 200, win: i === 0 })
      ]
    }))
  }
  dataset.reverse()

  let fetchCalls = 0
  const progress = []
  const fetchPage = async ({ puuid, startIndex, count, tag }) => {
    fetchCalls += 1
    if (puuid === U.puuid) throw Object.assign(new Error('对方设置了隐私'), { code: 'PRIVATE' })
    const pool = puuid === T.puuid && tag === 'q_420' ? dataset : []
    const slice = pool.slice(startIndex, startIndex + count)
    return { page: slice, wrapped: slice, rawCount: slice.length }
  }

  const friendPuuids = [T.puuid, U.puuid]
  const first = await syncModeTeammates({
    mode: 'solo', dataDir, puuid: SELF, http: {}, fetchPage, pageSize: 100, maxPages: 5, now: () => 1_760_000_000_000, friendPuuids
  }, { onProgress: (event) => progress.push(event) })
  assert.equal(first.qualified, 2)
  assert.equal(first.fetched, 1)
  assert.equal(first.failed, 1)
  assert.ok(progress.some((event) => event.stage === 'teammate-done' && event.puuid === T.puuid))
  assert.ok(progress.some((event) => event.stage === 'teammate-error' && event.puuid === U.puuid))

  const view = teammatesView({ mode: 'solo', dataDir, puuid: SELF, now: 1_760_000_000_000, friendPuuids })
  const tRow = view.teammates.find((row) => row.puuid === T.puuid)
  assert.equal(tRow.soloGames, 10, '包含我在场的 3 场应被排除')
  assert.equal(tRow.soloWins, 4)
  assert.equal(tRow.duoGames, 5)
  assert.equal(tRow.duoWins, 0)
  assert.equal(tRow.label, '内鬼')
  assert.equal(tRow.sampleState, 'ready')

  const uRow = view.teammates.find((row) => row.puuid === U.puuid)
  assert.equal(uRow.soloGames, 0)
  assert.equal(uRow.sampleState, 'unavailable')
  assert.equal(uRow.label, null)
  assert.match(uRow.soloError, /隐私/)

  const callsBefore = fetchCalls
  const second = await syncModeTeammates({ mode: 'solo', dataDir, puuid: SELF, http: {}, fetchPage, now: () => 1_760_000_000_000, friendPuuids })
  assert.equal(second.skipped, 1, '新鲜缓存跳过')
  assert.equal(second.total, 1, '上次失败的队友会重试')
  assert.equal(second.failed, 1)
  assert.equal(fetchCalls, callsBefore + 2, 'TTL 内只重试失败项：标签请求失败后回退到未过滤分页，不重复请求已有缓存')

  const forced = await syncModeTeammates({ mode: 'solo', dataDir, puuid: SELF, http: {}, fetchPage, force: true, now: () => 1_760_000_000_000, friendPuuids })
  assert.equal(forced.total, 2)
  assert.equal(forced.fetched, 1)
  assert.equal(forced.failed, 1)
})

test('teammatesView 自动读取好友缓存：只列缓存里的好友并带来源标记', () => {
  friendsMod.clearFriendsCache()
  const dataDir = tmpDir()
  const store = makeStore('solo')
  const F = { puuid: 'puuid-cache-friend', name: '缓存里的旧名' }
  const N = { puuid: 'puuid-cache-stranger', name: '非好友' }
  addDuoGames(store, F, 5, 3)
  addDuoGames(store, N, 6, 4)
  modeStore.saveModeStore(store, { dataDir })
  fs.writeFileSync(friendsMod.cacheFile(dataDir), JSON.stringify({
    version: 1,
    puuid: SELF,
    fetchedAt: 123456,
    friends: [{ puuid: F.puuid, gameName: '缓存好友', tagLine: '0001', name: '缓存好友#0001' }]
  }), 'utf8')
  const view = teammatesView({ mode: 'solo', dataDir, puuid: SELF })
  assert.equal(view.friendsSource, 'cache')
  assert.equal(view.friendsCount, 1)
  assert.deepEqual(view.teammates.map((row) => row.puuid), [F.puuid])
  assert.equal(view.teammates[0].name, '缓存好友#0001')
  assert.equal(view.qualifiedCount, 1)
  friendsMod.clearFriendsCache()
})
