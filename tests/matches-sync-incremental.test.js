'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { syncMatchStore } = require('../core/matches/sync')
const { syncAllModes, collectStreams } = require('../core/matches/mode-sync')
const modeStore = require('../core/matches/mode-store')
const scanState = require('../core/matches/scan-state')
const { fetchPlayerModeRecords } = require('../core/matches/teammates')

const SELF = 'self-incremental-puuid'
let seq = 1

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'lb-sync-inc-'))
}

function participant({ puuid, teamId = 100, win = true, championId = 1000 }) {
  return {
    puuid,
    participantId: seq++,
    riotIdGameName: puuid.slice(0, 8),
    riotIdTagline: 'CN1',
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

function rawSummary({ gameId, creation, queueId = 420, gameMode = 'CLASSIC', win = true, selfPuuid = SELF, players }) {
  const list = players || [participant({ puuid: selfPuuid, win }), participant({ puuid: 'other-' + gameId, teamId: 200, win: !win })]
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
        mapId: gameMode === 'ARAM' || gameMode === 'KIWI' ? 12 : 11,
        gameCreation: creation,
        gameDuration: 1800,
        endOfGameResult: 'GameComplete',
        gameModeMutators: null,
        participants: list
      }
    }
  }
}

function sortNewest(list) {
  return list.slice().sort((a, b) => b.data.json.gameCreation - a.data.json.gameCreation || Number(b.gameId) - Number(a.gameId))
}

function pagedFetch(poolRef, { cap = 200 } = {}) {
  const requests = []
  const fetchPage = async ({ startIndex, count, tag }) => {
    requests.push({ startIndex, count, tag })
    const ordered = sortNewest(poolRef.pool)
    const page = ordered.slice(startIndex, startIndex + Math.min(count, cap))
    return { page, wrapped: page, rawCount: page.length }
  }
  return { fetchPage, requests }
}

test('四模式各自补足到本模式上限，不共用总窗口，并兼容 SGP 单页 200 条上限', async () => {
  const dataDir = tmpDir()
  const base = 1_700_000_000_000
  const pool = []
  let id = 10000
  const addGames = (count, queueId, gameMode) => {
    for (let i = 0; i < count; i += 1) {
      pool.push(rawSummary({ gameId: id++, creation: base + pool.length * 1000, queueId, gameMode }))
    }
  }
  addGames(360, 420, 'CLASSIC')
  addGames(340, 450, 'ARAM')
  addGames(60, 440, 'CLASSIC')
  addGames(60, 430, 'CLASSIC')

  const { fetchPage, requests } = pagedFetch({ pool }, { cap: 200 })
  const result = await syncMatchStore({ count: 300, dataDir }, {
    getConnection: async () => ({ summoner: { puuid: SELF }, region: 'TENCENT', rsoPlatformId: 'HN1' }),
    diagnose: () => ({ reason: 'no client' }),
    request: async (_conn, apiPath) => (apiPath === '/entitlements/v1/token' ? { status: 200, json: { accessToken: 'x' } } : { status: 200, json: {} }),
    createHttpClient: () => ({ get: async () => ({ data: { games: [] } }) }),
    fetchRankedSeeds: async () => ({}),
    fetchPage,
    backfillPages: 20,
    now: () => 1_760_000_000_000
  })

  assert.equal(result.modes.solo.stored, 300)
  assert.equal(result.modes.aram.stored, 300)
  assert.equal(result.modes.flex.stored, 60)
  assert.equal(result.modes.normal.stored, 60)
  assert.equal(result.stored, 720, '四模式各自计数之和可以超过 300，证明不是共用总池')
  assert.equal(result.legacyStored, 720)
  assert.equal(result.modes.solo.capped, true)
  assert.equal(result.modes.aram.capped, true)
  assert.equal(result.modes.flex.capped, false)
  assert.equal(result.modes.flex.exhausted, true)
  assert.equal(result.modes.normal.exhausted, true)
  const untagged = requests.filter((request) => request.tag === null)
  assert.ok(untagged.length >= 5)
  assert.ok(untagged.every((request) => request.count <= 200), '扫描页长不超过 SGP 单页上限')
  assert.ok(untagged.some((request) => request.startIndex === 0 && request.count === 200))

  const solo = modeStore.loadModeStore({ puuid: SELF, mode: 'solo', dataDir }).store
  const aram = modeStore.loadModeStore({ puuid: SELF, mode: 'aram', dataDir }).store
  assert.equal(Object.keys(solo.games).length, 300)
  assert.equal(Object.values(solo.games).every((game) => game.queueId === 420), true)
  assert.equal(Object.keys(aram.games).length, 300)
  assert.equal(Object.values(aram.games).every((game) => game.queueId === 450), true)
})

test('初始化后的增量刷新只抓最新页并在追上缓存时立即停止', async () => {
  const dataDir = tmpDir()
  const base = 1_700_000_000_000
  const pool = []
  let id = 20000
  for (let i = 0; i < 60; i += 1) {
    pool.push(rawSummary({ gameId: id++, creation: base + i * 2000, queueId: 420, gameMode: 'CLASSIC' }))
    pool.push(rawSummary({ gameId: id++, creation: base + i * 2000 + 1000, queueId: 450, gameMode: 'ARAM' }))
  }
  const poolRef = { pool }
  const { fetchPage, requests } = pagedFetch(poolRef, { cap: 200 })
  const opts = { puuid: SELF, dataDir, limit: 1000, pageSize: 50, headPages: 5, backfillPages: 0, fetchPage, now: () => 1_760_000_000_000 }
  const first = await syncAllModes(opts)
  assert.equal(first.scanExhausted, true)
  assert.equal(first.modes.solo.stored, 60)
  assert.equal(first.modes.aram.stored, 60)
  const firstRequests = requests.length
  assert.ok(firstRequests >= 4)

  // 新打 3 局（2 单排 + 1 大乱斗），插到最前面
  pool.push(rawSummary({ gameId: 910001, creation: base + 500_000, queueId: 420 }))
  pool.push(rawSummary({ gameId: 910002, creation: base + 501_000, queueId: 420 }))
  pool.push(rawSummary({ gameId: 910003, creation: base + 502_000, queueId: 450, gameMode: 'ARAM' }))

  requests.length = 0
  const second = await syncAllModes(opts)
  assert.equal(requests.length, 2, '增量刷新只抓最新页 + 一页确认追上缓存')
  assert.equal(second.added, 3)
  assert.equal(second.modes.solo.stored, 62)
  assert.equal(second.modes.aram.stored, 61)
  assert.equal(second.requests, 2)
  assert.equal(second.scanExhausted, true)
  assert.ok(requests.some((request) => request.tag === null))

  const solo = modeStore.loadModeStore({ puuid: SELF, mode: 'solo', dataDir }).store
  const aram = modeStore.loadModeStore({ puuid: SELF, mode: 'aram', dataDir }).store
  assert.ok(solo.games['910002'] && solo.games['910001'])
  assert.ok(aram.games['910003'])
})

test('窗口未满时按持久化游标分批补足历史，第二次同步从断点继续而不重扫头部', async () => {
  const dataDir = tmpDir()
  const base = 1_700_000_000_000
  const pool = []
  let id = 40000
  for (let i = 0; i < 40; i += 1) {
    pool.push(rawSummary({ gameId: id++, creation: base + i * 2000, queueId: 420 }))
    pool.push(rawSummary({ gameId: id++, creation: base + i * 2000 + 1000, queueId: 450, gameMode: 'ARAM' }))
  }
  const { fetchPage, requests } = pagedFetch({ pool }, { cap: 200 })
  const opts = {
    puuid: SELF,
    dataDir,
    limit: 20,
    pageSize: 10,
    headPages: 1,
    backfillPages: 2,
    fetchPage,
    now: () => 1_760_000_000_000
  }
  const first = await syncAllModes(opts)
  assert.equal(first.partial, true)
  assert.equal(first.scanExhausted, false)
  assert.equal(first.modes.solo.stored, 15)
  assert.equal(first.modes.aram.stored, 15)
  assert.equal(first.scanNextIndex, 30)
  const scan = scanState.loadScanState({ puuid: SELF, dataDir }).state
  assert.equal(scan.scanNextIndex, 30)

  requests.length = 0
  const second = await syncAllModes(opts)
  assert.equal(second.scanExhausted, false)
  assert.equal(second.modes.solo.stored, 20)
  assert.equal(second.modes.aram.stored, 20)
  assert.equal(second.modes.solo.capped, true)
  assert.equal(second.modes.solo.partial, false)
  assert.equal(requests[0].startIndex, 0, '先确认头部没有新对局')
  assert.equal(requests[1].startIndex, 30, '补足从上次保存的游标继续')
})

test('队友单排抓取在已有缓存时遇到全已知页立即停止，新增对局仍能追加', async () => {
  const teammate = 'puuid-mate-inc'
  const base = 1_750_000_000_000
  const dataset = []
  for (let i = 0; i < 25; i += 1) {
    dataset.push(rawSummary({
      gameId: 500000 + i,
      creation: base + i * 1000,
      queueId: 420,
      selfPuuid: teammate,
      players: [participant({ puuid: teammate, win: i % 2 === 0 }), participant({ puuid: 'other-a', teamId: 200, win: i % 2 !== 0 })]
    }))
  }
  const existing = dataset.map((item) => ({
    gameId: item.gameId,
    creation: item.data.json.gameCreation,
    queueId: 420,
    gameMode: 'CLASSIC',
    win: item.data.json.participants[0].win === true,
    selfPresent: false
  }))
  const requests = []
  const fetchPage = async ({ startIndex, count, tag, puuid }) => {
    requests.push({ startIndex, count, tag, puuid })
    if (puuid !== teammate || tag !== 'q_420') return { page: [], wrapped: [], rawCount: 0 }
    const ordered = sortNewest(dataset)
    const page = ordered.slice(startIndex, startIndex + Math.min(count, 10))
    return { page, wrapped: page, rawCount: page.length }
  }
  const first = await fetchPlayerModeRecords({
    puuid: teammate,
    selfPuuid: SELF,
    mode: 'solo',
    fetchPage,
    existingRecords: existing,
    pageSize: 10,
    maxPages: 5
  })
  assert.equal(requests.length, 1, '已有完整缓存时只看第一页就停止')
  assert.equal(first.records.length, 25)

  dataset.push(rawSummary({
    gameId: 599999,
    creation: base + 900_000,
    queueId: 420,
    selfPuuid: teammate,
    players: [participant({ puuid: teammate, win: true }), participant({ puuid: 'other-b', teamId: 200, win: false })]
  }))
  requests.length = 0
  const second = await fetchPlayerModeRecords({
    puuid: teammate,
    selfPuuid: SELF,
    mode: 'solo',
    fetchPage,
    existingRecords: first.records,
    pageSize: 10,
    maxPages: 5
  })
  assert.equal(requests.length, 2, '有新对局时最多多翻一页确认追上')
  assert.equal(second.records.length, 26)
  assert.equal(second.records.some((record) => record.gameId === 599999), true)
})

test('collectStreams 增量模式在窗口未满时也不会重复扫完旧页', async () => {
  const base = 1_700_000_000_000
  const pool = Array.from({ length: 30 }, (_, i) => rawSummary({ gameId: 600000 + i, creation: base + i * 1000, queueId: 420 }))
  const existingIds = new Set(pool.map((item) => String(item.gameId)))
  const requests = []
  const fetchPage = async ({ startIndex, count, tag }) => {
    requests.push({ startIndex, count, tag })
    const ordered = sortNewest(pool)
    const page = ordered.slice(startIndex, startIndex + Math.min(count, 10))
    return { page, wrapped: page, rawCount: page.length }
  }
  const result = await collectStreams({
    streams: [{ key: '420', tag: 'q_420', cursor: 0, pages: 0, exhausted: false }],
    mode: 'solo',
    puuid: SELF,
    existingIds,
    limit: 1000,
    pageSize: 10,
    maxPages: 10,
    fetchPage,
    http: {},
    serverId: 'TEST',
    incremental: true
  })
  assert.equal(requests.length, 1)
  assert.equal(result.collected.size, 10, '已缓存窗口不重复收集旧对局')
  assert.equal(result.newIds.size, 0)
})

test('loadLatestStore 不会被更新的模式库或扫描游标文件误选为旧全局库', async () => {
  const dataDir = tmpDir()
  const legacy = require('../core/matches/store')
  const base = 1_700_000_000_000
  const legacyStore = legacy.createEmptyStore({ puuid: SELF, serverId: 'TEST' })
  legacyStore.games['1'] = { gameId: 1, creation: base, kind: 'matched' }
  legacyStore.participants['1'] = [participant({ puuid: SELF })]
  legacy.saveStore(legacyStore, { dataDir })
  const legacyFile = path.join(dataDir, 'lol-matches-self-incremental.json')

  const oldTime = new Date(Date.now() - 60_000)
  fs.utimesSync(legacyFile, oldTime, oldTime)

  const scan = scanState.createEmptyScanState({ puuid: SELF })
  scan.scanNextIndex = 1000
  scan.scanExhausted = true
  scanState.saveScanState(scan, { dataDir })
  const mode = modeStore.createEmptyModeStore({ puuid: SELF, mode: 'solo' })
  modeStore.saveModeStore(mode, { dataDir })

  const latest = legacy.loadLatestStore({ dataDir })
  assert.equal(latest.existed, true)
  assert.equal(latest.file, legacyFile)
  assert.equal(latest.store.puuid, SELF)
  assert.equal(Object.keys(latest.store.games).length, 1)

  const { findLatestStore } = require('../core/matches/export')
  assert.equal(findLatestStore(dataDir), legacyFile)
})

test('导出与生涯报告使用四模式并集完整库，不再被旧全局 1000 场视图截断', async () => {
  const dataDir = tmpDir()
  const base = 1_700_000_000_000
  const { normalizeSummary } = require('../core/matches/normalize')
  const legacyStore = require('../core/matches/store')
  const { loadFullUnionStore } = require('../core/matches/mode-analysis')
  const { exportMatchJson } = require('../core/matches/export')
  const core = require('../core')

  const all = []
  let id = 700000
  for (const [mode, count, queueId, gameMode] of [['solo', 600, 420, 'CLASSIC'], ['aram', 600, 450, 'ARAM']]) {
    const store = modeStore.createEmptyModeStore({ puuid: SELF, mode })
    const items = []
    for (let i = 0; i < count; i += 1) {
      const raw = rawSummary({ gameId: id, creation: base + id * 1000, queueId, gameMode })
      raw.gameId = id
      const item = normalizeSummary(raw, SELF)
      items.push(item)
      all.push(item)
      id += 1
    }
    modeStore.upsertModeGames(store, items)
    modeStore.saveModeStore(store, { dataDir })
  }
  // 旧全局库按旧口径只保留最近 1000 场（模拟四模式合计 1200 场时的截断）
  const legacy = legacyStore.createEmptyStore({ puuid: SELF })
  for (const item of all.sort((a, b) => b.game.creation - a.game.creation).slice(0, 1000)) {
    legacy.games[String(item.game.gameId)] = item.game
    legacy.participants[String(item.game.gameId)] = item.participants
  }
  legacyStore.saveStore(legacy, { dataDir })

  const union = loadFullUnionStore({ puuid: SELF, dataDir })
  assert.equal(union.source, 'modes-union')
  assert.equal(Object.keys(union.store.games).length, 1200)

  const outPath = path.join(dataDir, 'union-export.json')
  const exported = await exportMatchJson({ puuid: SELF, dataDir, outPath })
  assert.equal(exported.gameCount, 1200)
  assert.equal(JSON.parse(fs.readFileSync(outPath, 'utf8')).meta.gameCount, 1200)

  const report = await core.matchesReportData({ puuid: SELF, dataDir })
  assert.equal(report.season.storedGames, 1200)
})
