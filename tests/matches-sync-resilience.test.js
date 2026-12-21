'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { syncAllModes } = require('../core/matches/mode-sync')
const { fetchMatchSummaryPage } = require('../core/matches/service')
const modeStore = require('../core/matches/mode-store')
const scanState = require('../core/matches/scan-state')

const SELF = 'self-resilience-puuid'
let seq = 1

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'lb-sync-res-'))
}

function participant({ puuid, teamId = 100, win = true }) {
  return {
    puuid,
    participantId: seq++,
    riotIdGameName: puuid.slice(0, 8),
    riotIdTagline: 'CN1',
    championId: 1000,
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

function rawSummary({ gameId, creation, queueId = 420, gameMode = 'CLASSIC' }) {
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
        participants: [participant({ puuid: SELF }), participant({ puuid: 'other-' + gameId, teamId: 200, win: false })]
      }
    }
  }
}

function sortNewest(list) {
  return list.slice().sort((a, b) => b.data.json.gameCreation - a.data.json.gameCreation || Number(b.gameId) - Number(a.gameId))
}

function pageOf(pool, startIndex, count) {
  const slice = sortNewest(pool).slice(startIndex, startIndex + Math.max(0, count))
  return { page: slice, wrapped: slice, rawCount: slice.length }
}

test('SGP SUMMARY 遇 503/网络错误会自动重试，400 直接失败', async () => {
  let calls = 0
  const http503 = {
    get: async () => {
      calls += 1
      if (calls < 3) {
        const error = new Error('Request failed with status code 503')
        error.isAxiosError = true
        error.code = 'ERR_BAD_RESPONSE'
        error.response = { status: 503, headers: {} }
        throw error
      }
      return { data: { games: [] } }
    }
  }
  const result = await fetchMatchSummaryPage(
    { puuid: SELF, serverId: 'TENCENT_HN1', startIndex: 0, count: 20, http: http503 },
    { maxRetries: 3, baseDelayMs: 1, maxDelayMs: 5, minIntervalMs: 0 }
  )
  assert.equal(calls, 3)
  assert.equal(result.page.length, 0)

  let badCalls = 0
  const http400 = {
    get: async () => {
      badCalls += 1
      const error = new Error('Request failed with status code 400')
      error.isAxiosError = true
      error.response = { status: 400, headers: {} }
      throw error
    }
  }
  await assert.rejects(
    fetchMatchSummaryPage(
      { puuid: SELF, serverId: 'TENCENT_HN1', startIndex: 0, count: 20, http: http400 },
      { maxRetries: 3, baseDelayMs: 1, maxDelayMs: 5, minIntervalMs: 0 }
    ),
    /400/
  )
  assert.equal(badCalls, 1)
})

test('历史边界大页长返回空页时自动降级小页长复验并继续收集', async () => {
  const dataDir = tmpDir()
  const base = 1_700_000_000_000
  const pool = Array.from({ length: 50 }, (_, i) => rawSummary({ gameId: 300000 + i, creation: base + i * 1000 }))
  const requests = []
  const fetchPage = async ({ startIndex, count, tag }) => {
    requests.push({ startIndex, count, tag })
    if (tag) return { page: [], wrapped: [], rawCount: 0 }
    if (startIndex === 0) return pageOf(pool, 0, 20)
    if (count > 20) return { page: [], wrapped: [], rawCount: 0 }
    return pageOf(pool, startIndex, count)
  }
  const result = await syncAllModes({
    puuid: SELF,
    dataDir,
    limit: 60,
    pageSize: 200,
    headPages: 3,
    backfillPages: 10,
    fetchPage
  })
  assert.equal(result.modes.solo.stored, 50)
  assert.equal(result.scanExhausted, true)
  assert.ok(requests.some((request) => request.tag === null && request.startIndex === 20 && request.count === 20), '空页后用 20 条小页长复验并继续')
})

test('全局历史耗尽后不再按模式单独补拉，各模式只从全局历史归档', async () => {
  const dataDir = tmpDir()
  const base = 1_700_000_000_000
  const untagged = [
    rawSummary({ gameId: 400001, creation: base + 1000, queueId: 420 }),
    rawSummary({ gameId: 400002, creation: base + 2000, queueId: 420 }),
    rawSummary({ gameId: 400003, creation: base + 3000, queueId: 450, gameMode: 'ARAM' }),
    rawSummary({ gameId: 400004, creation: base + 4000, queueId: 450, gameMode: 'ARAM' })
  ]
  const taggedSolo = [
    ...untagged.filter((item) => item.data.json.queueId === 420),
    ...Array.from({ length: 6 }, (_, i) => rawSummary({ gameId: 400100 + i, creation: base + 5000 + i * 1000, queueId: 420 }))
  ]
  const requests = []
  const fetchPage = async ({ startIndex, count, tag }) => {
    requests.push({ startIndex, count, tag })
    if (tag === 'q_420') return pageOf(taggedSolo, startIndex, count)
    if (tag) return { page: [], wrapped: [], rawCount: 0 }
    return pageOf(untagged, startIndex, count)
  }
  const opts = { puuid: SELF, dataDir, limit: 100, pageSize: 4, headPages: 2, backfillPages: 2, fetchPage }
  const first = await syncAllModes(opts)
  assert.equal(first.modes.solo.stored, 2, '单排只归档全局历史中属于单排的对局')
  assert.equal(first.modes.aram.stored, 2)
  assert.equal(first.scanExhausted, true)
  assert.ok(requests.every((request) => request.tag === null), '不再发起按模式标签的补拉请求')

  const second = await syncAllModes(opts)
  assert.equal(second.modes.solo.stored, 2)
  assert.ok(requests.every((request) => request.tag === null))
  const solo = modeStore.loadModeStore({ puuid: SELF, mode: 'solo', dataDir }).store
  assert.equal(solo.meta.exhausted, true)
  assert.equal(solo.meta.tagExhausted, undefined)
})

test('同步页面拉取持续失败时保留已拉取进度并返回 warning 而非整次报错', async () => {
  const dataDir = tmpDir()
  const base = 1_700_000_000_000
  const pool = [
    rawSummary({ gameId: 500001, creation: base + 1000, queueId: 420 }),
    rawSummary({ gameId: 500002, creation: base + 2000, queueId: 450, gameMode: 'ARAM' })
  ]
  const fetchPage = async ({ startIndex, count }) => {
    if (startIndex === 0) return pageOf(pool, 0, count)
    const error = new Error('Request failed with status code 503')
    error.code = 'ERR_BAD_RESPONSE'
    error.response = { status: 503, headers: {} }
    throw error
  }
  const result = await syncAllModes({
    puuid: SELF,
    dataDir,
    limit: 1000,
    pageSize: 10,
    headPages: 1,
    backfillPages: 5,
    fetchPage
  })
  assert.equal(result.modes.solo.stored, 1)
  assert.equal(result.modes.aram.stored, 1)
  assert.equal(result.partial, true)
  assert.match(result.warning || '', /503|繁忙|部分/)
  const scan = scanState.loadScanState({ puuid: SELF, dataDir }).state
  assert.equal(scan.scanExhausted, false)
  assert.equal(scan.scanNextIndex, 2, '失败时不推进游标，下次从断点续拉')
})

test('v1 扫描状态升级后会解除一次性 exhausted 标记并从原游标复验历史', () => {
  const dataDir = tmpDir()
  const file = scanState.fileFor({ puuid: SELF, dataDir })
  fs.writeFileSync(file, JSON.stringify({ version: 1, puuid: SELF, scanNextIndex: 1000, scanExhausted: true, headGameId: '401235749051', updatedAt: 1 }), 'utf8')
  const loaded = scanState.loadScanState({ puuid: SELF, dataDir }).state
  assert.equal(loaded.version, 2)
  assert.equal(loaded.scanNextIndex, 1000)
  assert.equal(loaded.scanExhausted, false)
  assert.equal(loaded.headGameId, '401235749051')
})

test('SGP SUMMARY 支持并发请求，5 名队友不再逐个排队', async () => {
  let active = 0
  let maxActive = 0
  const http = {
    get: async () => {
      active += 1
      if (active > maxActive) maxActive = active
      await new Promise((resolve) => setTimeout(resolve, 30))
      active -= 1
      return { data: { games: [] } }
    }
  }
  const started = Date.now()
  const results = await Promise.all([1, 2, 3, 4, 5].map((i) => fetchMatchSummaryPage(
    { puuid: `p${i}`, serverId: 'TENCENT_HN1', startIndex: 0, count: 20, http },
    { maxRetries: 0, minIntervalMs: 0 }
  )))
  assert.equal(results.length, 5)
  assert.ok(maxActive >= 3, `应并发发起 SUMMARY 请求，实际最多同时 ${maxActive} 个`)
  assert.ok(maxActive <= 5, `并发不超过 5 个，实际 ${maxActive}`)
  assert.ok(Date.now() - started < 500)
})
