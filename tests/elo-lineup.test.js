'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const lineup = require('../core/matches/elo-lineup')

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'lb-elo-lineup-'))
}

const TARGET_CREATION = Date.UTC(2026, 0, 10, 12, 0, 0)

function makePlayer(puuid, teamId, options = {}) {
  return {
    puuid,
    teamId,
    gameName: options.gameName || puuid,
    tagLine: 'CN1',
    side: teamId === 100 ? 'blue' : 'red',
    championId: options.championId || 1,
    position: options.position || 'MIDDLE',
    kills: options.kills ?? 5,
    deaths: options.deaths ?? 3,
    assists: options.assists ?? 5,
    win: options.win === true,
    remake: false,
    abort: false
  }
}

function makeStore() {
  const store = { version: 1, puuid: 'self', games: {}, participants: {} }
  const addSelfGame = (gameId, offsetMin, win) => {
    const creation = TARGET_CREATION - offsetMin * 60000
    store.games[String(gameId)] = { gameId, queueId: 420, gameMode: 'CLASSIC', creation, durationSec: 1800, kind: 'matched', isRanked: true }
    store.participants[String(gameId)] = [makePlayer('self', 100, { win, kills: 8, deaths: 2, assists: 6, championId: 103 })]
  }
  addSelfGame(1, 300, true)
  addSelfGame(2, 200, true)
  addSelfGame(3, 100, false)

  const targetId = 999
  store.games[String(targetId)] = {
    gameId: targetId,
    queueId: 420,
    gameMode: 'CLASSIC',
    creation: TARGET_CREATION,
    durationSec: 1800,
    kind: 'matched',
    isRanked: true
  }
  const players = [makePlayer('self', 100, { win: true, championId: 103 })]
  for (let i = 1; i <= 4; i += 1) players.push(makePlayer(`ally-${i}`, 100, { win: true }))
  for (let i = 1; i <= 5; i += 1) players.push(makePlayer(`enemy-${i}`, 200, { win: false }))
  store.participants[String(targetId)] = players
  return store
}

function fakeMatches(puuid, { before = 20, after = 0, winRate = 0.5 } = {}) {
  const out = []
  for (let i = 0; i < before; i += 1) {
    out.push({
      gameId: 10000 + i,
      creation: TARGET_CREATION - (i + 1) * 3600000,
      queueId: 420,
      gameMode: 'CLASSIC',
      win: i / before < winRate,
      kills: 10,
      deaths: 2,
      assists: 5,
      championId: 22
    })
  }
  for (let i = 0; i < after; i += 1) {
    out.push({
      gameId: 20000 + i,
      creation: TARGET_CREATION + (i + 1) * 3600000,
      queueId: 420,
      gameMode: 'CLASSIC',
      win: true,
      kills: 99,
      deaths: 0,
      assists: 99,
      championId: 22
    })
  }
  return out
}

test('双方近期战绩：拉取 9 人、缓存复用、目标局之后的对局不计入', async () => {
  const dir = tempDir()
  const store = makeStore()
  const calls = []
  const fetchPlayerMatches = async (puuid) => {
    calls.push(puuid)
    const isAlly = puuid.startsWith('ally')
    return fakeMatches(puuid, { before: 20, after: 3, winRate: isAlly ? 0.8 : 0.2 })
  }
  const result = await lineup.getLineupForm(
    store,
    { gameId: 999, now: TARGET_CREATION + 3600000, dataDir: dir },
    { fetchPlayerMatches }
  )
  assert.equal(result.available, true)
  assert.equal(result.gameId, 999)
  assert.equal(calls.length, 9)
  assert.equal(result.fetch.fetched, 9)
  assert.equal(result.fetch.degraded, false)
  assert.equal(result.teams.ally.length, 5)
  assert.equal(result.teams.enemy.length, 5)
  const self = result.teams.ally.find((p) => p.isSelf)
  assert.equal(self.source, 'local')
  assert.equal(self.name, 'self#CN1')
  assert.equal(self.form.n, 3)
  assert.equal(self.form.wins, 2)
  assert.ok(Math.abs(self.form.shrunkWinRate - (2 + 2.5) / 8) < 1e-4)
  assert.equal(self.form.streak, -1)
  for (const p of [...result.teams.ally, ...result.teams.enemy].filter((x) => !x.isSelf)) {
    assert.equal(p.source, 'fetched')
    assert.equal(p.form.n, 20) // 目标局之后的对局被排除
    assert.equal(p.form.topChampion.championId, 22)
  }
  assert.ok(result.summary.ally.avgWinRate > result.summary.enemy.avgWinRate)
  assert.ok(result.summary.referenceProbability > 0.5)
  assert.equal(result.summary.experimental, true)
  assert.equal(result.actualWin, true)

  // 缓存文件已写入，二次调用不触发拉取
  const file = lineup.cacheFileFor('self', dir)
  assert.ok(fs.existsSync(file))
  const calls2 = []
  const second = await lineup.getLineupForm(
    store,
    { gameId: 999, now: TARGET_CREATION + 2 * 3600000, dataDir: dir },
    { fetchPlayerMatches: async (puuid) => { calls2.push(puuid); return [] } }
  )
  assert.equal(calls2.length, 0)
  assert.equal(second.fetch.cached, 9)
  assert.equal(second.fetch.fetched, 0)
  assert.equal(second.summary.referenceProbability, result.summary.referenceProbability)

  // TTL 过期后重新拉取
  let refetched = 0
  const third = await lineup.getLineupForm(
    store,
    { gameId: 999, now: TARGET_CREATION + 30 * 3600000, dataDir: dir },
    { fetchPlayerMatches: async (puuid) => { refetched += 1; return fakeMatches(puuid, { before: 20, winRate: 0.5 }) } }
  )
  assert.equal(refetched, 9)
  assert.equal(third.fetch.fetched, 9)
})

test('双方近期战绩：拉取失败与未连接客户端时优雅降级', async () => {
  const dir = tempDir()
  const store = makeStore()
  const failed = await lineup.getLineupForm(
    store,
    { gameId: 999, now: TARGET_CREATION + 3600000, dataDir: dir },
    { fetchPlayerMatches: async () => { throw Object.assign(new Error('limit'), { code: 'SGP_RATE_LIMIT' }) } }
  )
  assert.equal(failed.available, true)
  assert.equal(failed.fetch.failed, 9)
  assert.equal(failed.fetch.unavailable, 9)
  assert.equal(failed.fetch.degraded, true)
  assert.ok(failed.fetch.reason)
  const outsider = failed.teams.enemy[0]
  assert.equal(outsider.source, 'none')
  assert.equal(outsider.form.n, 0)
  assert.equal(outsider.form.shrunkWinRate, 0.5)

  const dir2 = tempDir()
  const noClient = await lineup.getLineupForm(
    store,
    { gameId: 999, now: TARGET_CREATION + 3600000, dataDir: dir2, fetchUnavailableReason: 'NO_CLIENT' },
    {}
  )
  assert.equal(noClient.available, true)
  assert.equal(noClient.fetch.degraded, true)
  assert.equal(noClient.fetch.reason, 'NO_CLIENT')
  assert.ok(noClient.summary.referenceProbability > 0.5 && noClient.summary.referenceProbability < 0.6)
  assert.equal(noClient.teams.ally.find((p) => p.isSelf).source, 'local')
})

test('无对局时返回不可用；摘要归一化只保留目标玩家有效匹配', () => {
  const normalizeSummary = (raw, puuid) => ({
    game: {
      gameId: raw.gameId,
      creation: raw.creation,
      queueId: raw.queueId,
      gameMode: raw.gameMode,
      kind: raw.kind
    },
    participants: raw.participants.map((p) => ({ puuid: p.puuid, win: p.win, remake: !!p.remake, abort: !!p.abort, kills: 1, deaths: 2, assists: 3, championId: 4 }))
  })
  const summaries = [
    { gameId: 2, creation: 200, queueId: 420, gameMode: 'CLASSIC', kind: 'matched', participants: [{ puuid: 'p', win: true }] },
    { gameId: 1, creation: 100, queueId: 420, gameMode: 'CLASSIC', kind: 'matched', participants: [{ puuid: 'p', win: false, remake: true }] },
    { gameId: 3, creation: 300, queueId: 0, gameMode: 'PRACTICETOOL', kind: 'pve', participants: [{ puuid: 'p', win: true }] },
    { gameId: 4, creation: 400, queueId: 420, gameMode: 'CLASSIC', kind: 'matched', participants: [{ puuid: 'p', win: false }] }
  ]
  const matches = lineup.normalizeFetchedMatches(summaries, 'p', normalizeSummary)
  assert.deepEqual(matches.map((m) => m.gameId), [4, 2])
  assert.equal(matches[1].win, true)
  assert.equal(lineup.familyOf({ queueId: 420 }), 'solo')
  assert.equal(lineup.familyOf({ queueId: 2400, gameMode: 'KIWI' }), 'aram')
  assert.equal(lineup.familyOf({ queueId: 440 }), 'flex')
})

test('无对局时 getLineupForm 返回 NO_GAME', async () => {
  const result = await lineup.getLineupForm({ puuid: 'self', games: {}, participants: {} }, {})
  assert.equal(result.available, false)
  assert.equal(result.reason, 'NO_GAME')
})
