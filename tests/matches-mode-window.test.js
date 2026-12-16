'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { normalizeSummary } = require('../core/matches/normalize')
const modeStore = require('../core/matches/mode-store')
const legacyStore = require('../core/matches/store')
const { syncModeStore } = require('../core/matches/mode-sync')
const { buildLegacyFromModes } = require('../core/matches/sync')
const modeAnalysis = require('../core/matches/mode-analysis')

const SELF = 'self-window-puuid'
let seq = 1

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'lb-mode-'))
}

function participant({ puuid, teamId = 100, win = true, championId = 1000, remake = false }) {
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
    gameEndedInEarlySurrender: remake,
    gameEndedInSurrender: false,
    teamEarlySurrendered: false,
    damageDealtToTurrets: 8000, totalHeal: 1200,
    visionScore: 30, timeCCingOthers: 35,
    doubleKills: 0, tripleKills: 0, quadraKills: 0, pentaKills: 0,
    challenges: { soloKills: 0 }
  }
}

function rawSgpSummary({ gameId, creation, queueId = 420, gameMode = 'CLASSIC', win = true, championId = 1000, teammates = [] }) {
  const players = [
    participant({ puuid: SELF, win, championId }),
    ...teammates.map((t, index) => participant({ puuid: t.puuid, teamId: 100, win, championId: 2000 + index }))
  ]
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

function pageOf(rawList, startIndex, count) {
  const slice = rawList.slice(startIndex, startIndex + count)
  return { page: slice, wrapped: slice, rawCount: slice.length }
}

function seedModeStore({ dataDir, mode, games }) {
  const store = modeStore.createEmptyModeStore({ puuid: SELF, mode, serverId: 'TEST' })
  const normalized = games.map((g) => normalizeSummary(rawSgpSummary(g), SELF)).filter(Boolean)
  modeStore.upsertModeGames(store, normalized)
  modeStore.updateModeMeta(store, { source: 'test', capped: true, exhausted: false })
  store.syncedAt = 1_700_000_000_000
  modeStore.saveModeStore(store, { dataDir })
}

test('每模式各自保留最近 1000 场，统计、列表和窗口互不串数据', () => {
  const dataDir = tmpDir()
  const base = 1_700_000_000_000
  const modes = [
    ['solo', 420, 'CLASSIC', 1100],
    ['flex', 440, 'CLASSIC', 2100],
    ['normal', 430, 'CLASSIC', 3100],
    ['aram', 450, 'ARAM', 4100]
  ]
  for (const [mode, queueId, gameMode, championId] of modes) {
    const games = Array.from({ length: 1005 }, (_, index) => ({
      gameId: Number(`${queueId}${String(index).padStart(4, '0')}`),
      creation: base + index * 60_000,
      queueId,
      gameMode,
      championId
    }))
    seedModeStore({ dataDir, mode, games })
  }

  const solo = modeAnalysis.computeModeStatsData({ mode: 'solo', dataDir, puuid: SELF, count: 1000, now: base + 2000 * 60_000 })
  assert.equal(solo.mode, 'solo')
  assert.equal(solo.summary.games, 1000)
  assert.equal(solo.summary.storedCount, 1000)
  assert.equal(solo.window.count, 1000)
  assert.equal(solo.window.start, base + 5 * 60_000, '最老的 5 场应被裁掉')
  assert.equal(solo.window.end, base + 1004 * 60_000)
  assert.deepEqual(solo.champions.map((c) => c.championId), [1100])

  const aram = modeAnalysis.computeModeStatsData({ mode: 'aram', dataDir, puuid: SELF, count: 1000, now: base + 2000 * 60_000 })
  assert.equal(aram.summary.games, 1000)
  assert.deepEqual(aram.champions.map((c) => c.championId), [4100])
  assert.equal(aram.modeOverview.solo.games, 1000)
  assert.equal(aram.modeOverview.flex.games, 1000)
  assert.equal(aram.modeOverview.normal.games, 1000)
  assert.equal(aram.modeOverview.aram.games, 1000)

  const list = modeAnalysis.listModeGamesData({ mode: 'flex', dataDir, puuid: SELF, count: 1000 })
  assert.equal(list.games.length, 1000)
  assert.equal(list.games.every((g) => g.queueId === 440), true)
  assert.equal(list.games.every((g) => g.championId === 2100), true)
  assert.equal(list.window.count, 1000)
})

test('模式库拒绝串模式写入且按 gameId 去重', () => {
  const dir = tmpDir()
  const store = modeStore.createEmptyModeStore({ puuid: SELF, mode: 'aram' })
  const aram = normalizeSummary(rawSgpSummary({ gameId: 1, creation: 100, queueId: 450, gameMode: 'ARAM' }), SELF)
  const solo = normalizeSummary(rawSgpSummary({ gameId: 2, creation: 200, queueId: 420 }), SELF)
  const up1 = modeStore.upsertModeGames(store, [aram, solo])
  assert.equal(up1.added, 1)
  assert.equal(up1.rejected, 1)
  const up2 = modeStore.upsertModeGames(store, [aram])
  assert.equal(up2.updated, 1)
  assert.equal(up2.added, 0)
  modeStore.saveModeStore(store, { dataDir: dir })
  const loaded = modeStore.loadModeStore({ puuid: SELF, mode: 'aram', dataDir: dir })
  assert.deepEqual(Object.keys(loaded.store.games), ['1'])
})

test('按队列标签同步：去重、保留最新 1000 场，二次同步只抓增量页', async () => {
  const dataDir = tmpDir()
  const base = 1_700_000_000_000
  let nextGameId = 50000
  let dataset = Array.from({ length: 1005 }, (_, index) => {
    const raw = rawSgpSummary({
      gameId: nextGameId++,
      creation: base + index * 60_000,
      queueId: 420,
      win: index % 2 === 0
    })
    return raw
  }).reverse()

  const requests = []
  const fetchPage = async ({ startIndex, count, tag }) => {
    requests.push({ startIndex, count, tag })
    const pool = tag === 'q_420' ? dataset : []
    return pageOf(pool, startIndex, count)
  }

  const first = await syncModeStore({
    puuid: SELF, mode: 'solo', dataDir, http: {}, fetchPage, limit: 1000, pageSize: 100, maxPages: 20
  })
  assert.equal(first.source, 'sgp-tag')
  assert.equal(first.tagSupported, true)
  assert.equal(first.stored, 1000)
  assert.equal(first.added, 1000)
  assert.equal(first.capped, true)
  assert.equal(requests.every((r) => r.tag === 'q_420'), true)
  assert.equal(requests.length, 10)

  const saved = modeStore.loadModeStore({ puuid: SELF, mode: 'solo', dataDir }).store
  assert.equal(Object.keys(saved.games).length, 1000)
  assert.equal(Object.values(saved.games).some((g) => g.gameId === 50000), false, '最老 5 场应被裁剪')

  requests.length = 0
  dataset = [
    rawSgpSummary({ gameId: 90001, creation: base + 1010 * 60_000, queueId: 420 }),
    rawSgpSummary({ gameId: 90002, creation: base + 1011 * 60_000, queueId: 420 }),
    rawSgpSummary({ gameId: 90003, creation: base + 1012 * 60_000, queueId: 420 }),
    ...dataset
  ]
  const second = await syncModeStore({
    puuid: SELF, mode: 'solo', dataDir, http: {}, fetchPage, limit: 1000, pageSize: 100, maxPages: 20
  })
  assert.equal(requests.length, 1, '增量同步遇到已满窗口只需抓最新一页')
  assert.equal(second.added, 3)
  assert.equal(second.stored, 1000)
  const savedAgain = modeStore.loadModeStore({ puuid: SELF, mode: 'solo', dataDir }).store
  assert.ok(savedAgain.games['90003'])
  assert.equal(Object.keys(savedAgain.games).length, 1000)
})

test('多队列模式按标签轮询合并并去重', async () => {
  const dataDir = tmpDir()
  const base = 1_700_000_000_000
  const q430 = Array.from({ length: 6 }, (_, i) => rawSgpSummary({ gameId: 4300 + i, creation: base + i * 1000, queueId: 430 })).reverse()
  const q480 = Array.from({ length: 6 }, (_, i) => rawSgpSummary({ gameId: 4800 + i, creation: base + 500 + i * 1000, queueId: 480 })).reverse()
  const fetchPage = async ({ startIndex, count, tag }) => {
    const pool = tag === 'q_430' ? q430 : tag === 'q_480' ? q480 : []
    return pageOf(pool, startIndex, count)
  }
  const result = await syncModeStore({
    puuid: SELF, mode: 'normal', dataDir, http: {}, fetchPage, limit: 10, pageSize: 3, maxPages: 10
  })
  assert.equal(result.stored, 10)
  assert.equal(result.source, 'sgp-tag')
  const store = modeStore.loadModeStore({ puuid: SELF, mode: 'normal', dataDir }).store
  const queues = new Set(Object.values(store.games).map((g) => g.queueId))
  assert.deepEqual([...queues].sort(), [430, 480])
  assert.equal(Object.keys(store.games).length, 10)
})

test('标签被拒绝时回退到未过滤分页并按模式过滤', async () => {
  const dataDir = tmpDir()
  const base = 1_700_000_000_000
  const mixed = []
  for (let i = 0; i < 20; i += 1) {
    const queueId = i % 2 === 0 ? 420 : 440
    mixed.push(rawSgpSummary({ gameId: 7000 + i, creation: base + i * 1000, queueId }))
  }
  mixed.reverse()
  const requests = []
  const fetchPage = async ({ startIndex, count, tag }) => {
    requests.push({ startIndex, count, tag })
    if (tag) throw Object.assign(new Error('bad tag'), { status: 400 })
    return pageOf(mixed, startIndex, count)
  }
  const result = await syncModeStore({
    puuid: SELF, mode: 'solo', dataDir, http: {}, fetchPage, limit: 100, pageSize: 10, maxPages: 10
  })
  assert.equal(result.source, 'sgp-scan')
  assert.equal(result.tagSupported, false)
  assert.equal(result.stored, 10)
  assert.ok(requests.some((r) => r.tag === 'q_420'))
  assert.ok(requests.some((r) => r.tag == null))
  const store = modeStore.loadModeStore({ puuid: SELF, mode: 'solo', dataDir }).store
  assert.equal(Object.values(store.games).every((g) => g.queueId === 420), true)
})

test('分页上限未补齐时返回 partial 状态', async () => {
  const dataDir = tmpDir()
  const pool = Array.from({ length: 50 }, (_, i) => rawSgpSummary({ gameId: 8000 + i, creation: 1_700_000_000_000 + i * 1000, queueId: 420 })).reverse()
  const fetchPage = async ({ startIndex, count }) => pageOf(pool, startIndex, count)
  const result = await syncModeStore({
    puuid: SELF, mode: 'solo', dataDir, http: {}, fetchPage, limit: 100, pageSize: 5, maxPages: 2
  })
  assert.equal(result.stored, 10)
  assert.equal(result.partial, true)
  assert.equal(result.capped, false)
  assert.equal(result.exhausted, false)
})

test('旧全局库视图由四模式并集重建，供 Elo/报告继续按原结构读取', () => {
  const dataDir = tmpDir()
  const base = 1_700_000_000_000
  seedModeStore({
    dataDir,
    mode: 'solo',
    games: Array.from({ length: 700 }, (_, i) => ({ gameId: 10000 + i, creation: base + i * 1000, queueId: 420 }))
  })
  seedModeStore({
    dataDir,
    mode: 'aram',
    games: Array.from({ length: 700 }, (_, i) => ({ gameId: 20000 + i, creation: base + 500 + i * 1000, queueId: 450, gameMode: 'ARAM' }))
  })
  const legacy = buildLegacyFromModes({ puuid: SELF, dataDir, serverId: 'TEST' })
  assert.equal(Object.keys(legacy.games).length, 1000)
  const list = Object.values(legacy.games)
  const newest = Math.max(...list.map((g) => g.creation))
  const oldest = Math.min(...list.map((g) => g.creation))
  assert.equal(newest, base + 500 + 699 * 1000)
  assert.ok(oldest > base + 199 * 1000)
  const detail = modeAnalysis.findModeGameDetail({ gameId: 10000, puuid: SELF, dataDir })
  assert.ok(detail.game)
})
