'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { syncMatchStore } = require('../core/matches/sync')
const modeStore = require('../core/matches/mode-store')
const legacyStore = require('../core/matches/store')

const SELF = 'self-sync-flow'
let seq = 1

function participant({ puuid, teamId = 100, win = true, championId = 1000 }) {
  return {
    puuid,
    participantId: seq++,
    riotIdGameName: '玩家',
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
    kills: 3, deaths: 2, assists: 5,
    totalDamageDealtToChampions: 20000,
    physicalDamageDealtToChampions: 9000,
    magicDamageDealtToChampions: 9000,
    trueDamageDealtToChampions: 2000,
    totalDamageTaken: 16000,
    physicalDamageTaken: 8000,
    magicDamageTaken: 7000,
    trueDamageTaken: 1000,
    goldEarned: 12000, goldSpent: 11000,
    neutralMinionsKilled: 20, totalMinionsKilled: 160,
    win,
    gameEndedInEarlySurrender: false,
    gameEndedInSurrender: false,
    teamEarlySurrendered: false,
    damageDealtToTurrets: 2000, totalHeal: 800,
    visionScore: 20, timeCCingOthers: 20,
    doubleKills: 0, tripleKills: 0, quadraKills: 0, pentaKills: 0,
    challenges: { soloKills: 0 }
  }
}

function raw({ gameId, creation, queueId = 420, gameMode = 'CLASSIC', win = true }) {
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
        participants: [participant({ puuid: SELF, win }), participant({ puuid: 'other-' + gameId, teamId: 200, win: !win })]
      }
    }
  }
}

test('syncMatchStore 串行同步四模式并重建旧全局库，进度广播完整', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lb-sync-flow-'))
  const base = 1_700_000_000_000
  const pool = [
    raw({ gameId: 1001, creation: base + 1000, queueId: 420 }),
    raw({ gameId: 1002, creation: base + 2000, queueId: 420, win: false }),
    raw({ gameId: 1003, creation: base + 3000, queueId: 420 }),
    raw({ gameId: 2001, creation: base + 4000, queueId: 440 }),
    raw({ gameId: 2002, creation: base + 5000, queueId: 440, win: false }),
    raw({ gameId: 3001, creation: base + 6000, queueId: 430 }),
    raw({ gameId: 3002, creation: base + 7000, queueId: 480 }),
    raw({ gameId: 4001, creation: base + 8000, queueId: 450, gameMode: 'ARAM' }),
    raw({ gameId: 4002, creation: base + 9000, queueId: 2400, gameMode: 'KIWI' })
  ]
  const requests = []
  const progress = []
  const fetchPage = async ({ startIndex, count, tag }) => {
    requests.push({ startIndex, count, tag })
    const queueId = Number(String(tag || '').replace('q_', ''))
    const list = pool.filter((item) => item.data.json.queueId === queueId).sort((a, b) => b.data.json.gameCreation - a.data.json.gameCreation)
    const page = list.slice(startIndex, startIndex + count)
    return { page, wrapped: page, rawCount: page.length }
  }
  const result = await syncMatchStore({
    count: 300,
    serverId: 'TENCENT_HN1',
    dataDir
  }, {
    getConnection: async () => ({ summoner: { puuid: SELF }, region: 'TENCENT', rsoPlatformId: 'HN1' }),
    diagnose: () => ({ reason: 'no client' }),
    request: async (_conn, apiPath) => {
      if (apiPath === '/entitlements/v1/token') return { status: 200, json: { accessToken: 'secret' } }
      return { status: 200, json: {} }
    },
    createHttpClient: () => ({ get: async () => ({ data: { games: [] } }) }),
    fetchRankedSeeds: async () => ({}),
    fetchPage,
    now: () => 1_760_000_000_000,
    onProgress: (event) => progress.push(event)
  })

  assert.equal(result.stored, 9)
  assert.equal(result.modes.solo.stored, 3)
  assert.equal(result.modes.flex.stored, 2)
  assert.equal(result.modes.normal.stored, 2)
  assert.equal(result.modes.aram.stored, 2)
  assert.equal(result.legacyStored, 9)
  assert.equal(result.added, 9)
  assert.equal(progress[0].stage, 'connect')
  assert.equal(progress.at(-1).stage, 'done')
  assert.ok(progress.some((event) => event.stage === 'mode-start' && event.mode === 'aram'))
  assert.ok(progress.some((event) => event.stage === 'mode-done' && event.mode === 'solo'))
  assert.ok(requests.some((request) => request.tag === 'q_420'))
  assert.ok(requests.some((request) => request.tag === 'q_440'))
  assert.ok(requests.some((request) => request.tag === 'q_430'))
  assert.ok(requests.some((request) => request.tag === 'q_480'))
  assert.ok(requests.some((request) => request.tag === 'q_2400'))

  for (const mode of ['solo', 'flex', 'normal', 'aram']) {
    const { store, existed } = modeStore.loadModeStore({ puuid: SELF, mode, dataDir })
    assert.equal(existed, true)
    assert.equal(store.mode, mode)
    assert.ok(Object.keys(store.games).length > 0)
  }
  const legacy = legacyStore.loadStore({ puuid: SELF, dataDir })
  assert.equal(Object.keys(legacy.store.games).length, 9)
  assert.equal(legacy.store.games['4002'].gameMode, 'KIWI')
  assert.equal(fs.existsSync(legacy.file), true)
})

test('队友单排 IPC 与 preload 通道注册完整', () => {
  const vm = require('node:vm')
  const { registerMatchStatsIpc } = require('../electron/match-stats-ipc')
  const channels = []
  registerMatchStatsIpc((channel) => channels.push(channel))
  assert.ok(channels.includes('matches:teammates'))
  assert.ok(channels.includes('matches:teammates:sync'))

  const calls = []
  let exposed
  const context = {
    require: () => ({
      contextBridge: { exposeInMainWorld: (_name, api) => { exposed = api } },
      ipcRenderer: {
        invoke: async (...args) => { calls.push(args); return { ok: true } },
        on() {},
        removeListener() {}
      }
    })
  }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'electron', 'preload.js'), 'utf8'), context)
  return Promise.all([
    exposed.matchTeammates({ mode: 'solo' }),
    exposed.matchTeammatesSync({ mode: 'solo', force: true }),
  ]).then(() => {
    assert.deepEqual(calls, [
      ['matches:teammates', { mode: 'solo' }],
      ['matches:teammates:sync', { mode: 'solo', force: true }],
    ])
    const off = exposed.onMatchTeammatesProgress(() => {})
    assert.equal(typeof off, 'function')
    off()
  })
})
