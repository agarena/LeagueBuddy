'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const player = require('../core/matches/player')

// 结算页：从服务器战绩里找自己最近结束的一局，不限模式（人机、轮换等），每次都重新向服务器读取。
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
    gameEndedInSurrender: !!options.surrender,
    challenges: { soloKills: 0 },
  }
}

function summary(options = {}) {
  const json = {
    gameId: options.gameId,
    gameVersion: '16.1.1',
    gameMode: options.gameMode || 'CLASSIC',
    gameType: options.gameType || 'MATCHED_GAME',
    queueId: options.queueId ?? 420,
    mapId: options.mapId ?? 11,
    gameCreation: options.creation,
    gameDuration: options.duration ?? 1800,
    endOfGameResult: 'GameComplete',
    gameModeMutators: null,
    participants: options.participants,
  }
  return { gameId: json.gameId, source: 'sgp', data: { json } }
}

// 自己在蓝方的一局：win / surrender / 队伍 / 模式都可指定
function gameFor(gameId, creation, { win = true, queueId = 420, surrender = false, gameMode, mapId, selfTeam = 100 } = {}) {
  const me = participant({ puuid: SELF, name: '晚风不渡', tag: '0520', win, kills: 9, deaths: 1, assists: 4, damage: 31000, surrender })
  const mate = participant({ puuid: 'mate-1', name: '队友', tag: '1111', win, kills: 2, deaths: 5, assists: 9, damage: 9000, teamId: selfTeam })
  const foe = participant({ puuid: 'foe-1', name: '对手', tag: '2222', teamId: selfTeam === 100 ? 200 : 100, win: !win, kills: 3, deaths: 6, assists: 2, damage: 12000 })
  return summary({ gameId, creation, queueId, gameMode, mapId, participants: [me, mate, foe] })
}

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'lol-recent-game-test-'))
}

function makeDeps(fetchPage, cacheDir) {
  return {
    now: () => 5_000_000,
    getConnection: async () => ({ sgpServerId: 'TENCENT_HN1', summoner: { puuid: SELF } }),
    createMatchContext: async () => ({ serverId: 'TENCENT_HN1', http: {} }),
    fetchPage,
    cacheDir,
  }
}

test('getSelfRecentGame：返回开局时间不早于指定时刻的最新一局，胜负取自自己这一行', async () => {
  player.clearPlayerCaches()
  const calls = []
  const dataset = [
    gameFor(501, 9_000_000, { queueId: 840, gameMode: 'CLASSIC' }),
    gameFor(502, 8_000_000, { win: false, queueId: 450 }),
  ]
  const deps = makeDeps(async ({ startIndex, count }) => {
    calls.push({ startIndex, count })
    const page = dataset.slice(startIndex, startIndex + count)
    return { page, wrapped: page }
  }, tempDir())

  const found = await player.getSelfRecentGame({ puuid: SELF, minCreationMs: 8_500_000, count: 1000, cacheDir: deps.cacheDir }, deps)
  assert.equal(found.found, true)
  assert.equal(found.gameId, 501)
  assert.equal(found.offline, false, '读到服务器数据时不是离线')
  assert.equal(found.game.queueId, 840, '人机局同样返回，不按模式过滤')
  assert.equal(found.game.win, true)
  assert.equal(found.game.isSurrender, false)
  assert.equal(found.game.selfFound, true)
  assert.equal(found.participants.length, 3)
  assert.ok(found.participants.some((p) => p.puuid === SELF && p.kills === 9))
  assert.ok(calls.length >= 1 && calls[0].startIndex === 0, '每次从头重新读取')
  assert.ok(calls.every((c) => c.count <= 20), `读取条数限制在 20 以内：${JSON.stringify(calls)}`)

  const lost = await player.getSelfRecentGame({ puuid: SELF, minCreationMs: 7_500_000, cacheDir: deps.cacheDir }, deps)
  assert.equal(lost.gameId, 501, '取最新的一局')
  const earlier = await player.getSelfRecentGame({ puuid: SELF, minCreationMs: 9_100_000, cacheDir: deps.cacheDir }, deps)
  assert.equal(earlier.found, false, '指定时刻之后没有对局就返回未找到')
  assert.equal(earlier.latest[0].gameId, 501, '带上最近几局的基本信息，便于判断是不是时间窗口的问题')
  assert.equal(earlier.latest[0].queueId, 840)

  // 换一批数据：先清掉上一步留在内存里的档案
  // 输了的一局
  player.clearPlayerCaches()
  const onlyLoss = makeDeps(async () => ({ page: [dataset[1]], wrapped: [dataset[1]] }), tempDir())
  const second = await player.getSelfRecentGame({ puuid: SELF, minCreationMs: 0, cacheDir: onlyLoss.cacheDir }, onlyLoss)
  assert.equal(second.game.win, false)
  assert.equal(second.game.isSurrender, false)
  player.clearPlayerCaches()
  const surrenderGame = makeDeps(async () => {
    const item = gameFor(503, 9_500_000, { win: false, surrender: true, queueId: 1700, gameMode: 'CHERRY', mapId: 30 })
    return { page: [item], wrapped: [item] }
  }, tempDir())
  const arena = await player.getSelfRecentGame({ puuid: SELF, minCreationMs: 9_000_000, cacheDir: surrenderGame.cacheDir }, surrenderGame)
  assert.equal(arena.gameId, 503, '轮换模式同样返回')
  assert.equal(arena.game.isSurrender, true)
})

test('getSelfRecentGame：没连上服务器、退回缓存时如实标出 offline', async () => {
  player.clearPlayerCaches()
  const cacheDir = tempDir()
  let online = true
  const calls = []
  const deps = makeDeps(async ({ startIndex, count }) => {
    calls.push({ startIndex, count })
    if (!online) throw new Error('SGP_BAD_RESPONSE')
    const item = gameFor(601, 9_000_000)
    return { page: [item], wrapped: [item] }
  }, cacheDir)

  const first = await player.getSelfRecentGame({ puuid: SELF, minCreationMs: 0, cacheDir }, deps)
  assert.equal(first.found, true)
  assert.equal(first.offline, false)

  online = false
  const second = await player.getSelfRecentGame({ puuid: SELF, minCreationMs: 0, cacheDir }, deps)
  assert.equal(second.found, true, '缓存里已有这一局时照常返回')
  assert.equal(second.offline, true, '但标出这次没读到服务器')
  const third = await player.getSelfRecentGame({ puuid: SELF, minCreationMs: 9_100_000, cacheDir }, deps)
  assert.equal(third.found, false)
  assert.equal(third.offline, true, '未找到且离线：调用方据此显示读取失败，而不是「还没有战绩」')

  online = true
  const back = await player.getSelfRecentGame({ puuid: SELF, minCreationMs: 9_100_000, cacheDir }, deps)
  assert.equal(back.offline, false, '恢复后重新读到服务器')
  assert.ok(calls.length >= 4, '每次调用都向服务器重新读取')
})

test('getSelfRecentGame：没有缓存又连不上服务器时抛错；缺少 puuid 时拒绝', async () => {
  player.clearPlayerCaches()
  const deps = makeDeps(async () => { throw new Error('SGP_BAD_RESPONSE') }, tempDir())
  await assert.rejects(
    () => player.getSelfRecentGame({ puuid: OTHER, minCreationMs: 0, cacheDir: deps.cacheDir }, deps),
    (error) => /SGP_BAD_RESPONSE/.test(String(error && error.message)),
  )
  await assert.rejects(
    () => player.getSelfRecentGame({ puuid: '', minCreationMs: 0, cacheDir: deps.cacheDir }, deps),
    (error) => error && error.code === 'BAD_PUUID',
  )
})
