'use strict'

// 内鬼分析口径测试（含用户强调的口径细节：与 C 组队也算 A 的单排、敌对相遇不计入）

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { normalizeSummary } = require('../core/matches/normalize')
const storeMod = require('../core/matches/store')
const { computeDuoStats } = require('../core/matches/duo')

let participantSeq = 1

function makeParticipant(options = {}) {
  return {
    puuid: options.puuid,
    participantId: participantSeq++,
    riotIdGameName: options.name || '玩家',
    riotIdTagline: options.tag || 'CN1',
    profileIcon: 10,
    championId: options.championId ?? 1000,
    teamPosition: 'MIDDLE',
    teamId: options.teamId ?? 100,
    playerSubteamId: 0,
    subteamPlacement: 0,
    item0: 0, item1: 0, item2: 0, item3: 0, item4: 0, item5: 0, item6: 0,
    roleBoundItem: 0,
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
    win: options.win ?? true,
    gameEndedInEarlySurrender: false,
    gameEndedInSurrender: false,
    teamEarlySurrendered: false,
    damageDealtToTurrets: 8000, totalHeal: 1200,
    visionScore: 30, timeCCingOthers: 35,
    doubleKills: 0, tripleKills: 0, quadraKills: 0, pentaKills: 0,
    challenges: { soloKills: 0 }
  }
}

function makeSummary(gameId, creation, players) {
  return {
    gameId,
    source: 'sgp',
    data: {
      json: {
        gameId,
        gameVersion: '16.1.1',
        gameMode: 'CLASSIC',
        gameType: 'MATCHED_GAME',
        queueId: 430,
        mapId: 11,
        gameCreation: creation,
        gameDuration: 1800,
        endOfGameResult: 'GameComplete',
        gameModeMutators: null,
        participants: players
      }
    }
  }
}

function buildStore(gamesSpec, { selfPuuid } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lb-duo-'))
  const { store } = storeMod.loadStore({ puuid: selfPuuid, dataDir: dir })
  const normalized = gamesSpec.map((spec, index) =>
    normalizeSummary(makeSummary(9000 + index, spec.creation ?? (1_700_000_000_000 + index * 3_600_000), spec.players), selfPuuid)
  ).filter(Boolean)
  storeMod.upsertGames(store, normalized)
  return store
}

const A = 'puuid-A'
const B = 'puuid-B'
const C = 'puuid-C'
const D = 'puuid-D'
const filler = (puuid, teamId, win) => makeParticipant({ puuid, name: `路人${puuid.slice(-1)}`, teamId, win })

test('口径：A 的组队/单排、B 的单排、敌对相遇不计入', () => {
  participantSeq = 1
  const games = [
    // 1. A+B 同队胜
    { players: [makeParticipant({ puuid: A, name: 'A', win: true }), makeParticipant({ puuid: B, name: 'B', win: true }), filler('f1', 200, false), filler('f2', 200, false)] },
    // 2. A+B 同队负
    { players: [makeParticipant({ puuid: A, name: 'A', win: false }), makeParticipant({ puuid: B, name: 'B', win: false }), filler('f3', 200, true), filler('f4', 200, true)] },
    // 3. A+B+C 同队胜（B 与 C 同场也组队，但 A 在场 → 不算 B 的单排）
    { players: [makeParticipant({ puuid: A, name: 'A', win: true }), makeParticipant({ puuid: B, name: 'B', win: true }), makeParticipant({ puuid: C, name: 'C', win: true }), filler('f5', 200, false)] },
    // 4. A+C 组队负（B 不在 → 这是 A 相对 B 的单排；B 相对 C 不受影响）
    { players: [makeParticipant({ puuid: A, name: 'A', win: false }), makeParticipant({ puuid: C, name: 'C', win: false }), filler('f6', 200, true)] },
    // 5. A 完全单人胜
    { players: [makeParticipant({ puuid: A, name: 'A', win: true }), filler('f7', 100, true), filler('f8', 200, false)] },
    // 6. B+C（A 不在）B 胜
    { players: [makeParticipant({ puuid: B, name: 'B', win: true }), makeParticipant({ puuid: C, name: 'C', win: true }), filler('f9', 200, false)] },
    // 7. B 完全单人负
    { players: [makeParticipant({ puuid: B, name: 'B', win: false }), filler('f10', 100, false), filler('f11', 200, true)] },
    // 8. A、B 敌对相遇（不计入彼此的组队与单排）
    { players: [makeParticipant({ puuid: A, name: 'A', win: true, teamId: 100 }), makeParticipant({ puuid: B, name: 'B', win: false, teamId: 200 }), filler('f12', 100, true), filler('f13', 200, false)] }
  ]
  const store = buildStore(games, { selfPuuid: A })
  const result = computeDuoStats(store, { selfPuuid: A, mode: 'all', count: 50, threshold: 0.08, minDuoGames: 1, minSoloGames: 2, friendPuuids: [B, C] })

  const friendB = result.friends.find((f) => f.puuid === B)
  assert.ok(friendB, 'B 应出现在朋友榜')
  // A+B 组队：第 1、2、3 局 → 2 胜 1 负
  assert.equal(friendB.duoGames, 3)
  assert.equal(friendB.duoWins, 2)
  // soloGames 是 B 自己的单排（B 在场、A 不在）：第 6、7 局 → 1 胜 1 负；第 8 局 A 在场（敌对）不算
  assert.equal(friendB.soloGames, 2)
  assert.equal(friendB.soloWins, 1)

  // B 视角对称性验证
  const bView = computeDuoStats(store, { selfPuuid: B, mode: 'all', count: 50, threshold: 0.08, minDuoGames: 1, minSoloGames: 2, friendPuuids: [A, C] })
  const bFriendA = bView.friends.find((f) => f.puuid === A)
  assert.ok(bFriendA)
  assert.equal(bFriendA.duoGames, 3, 'B 视角 A 组队同为 3 场（口径对称）')
  assert.equal(bFriendA.duoWins, 2)
  assert.equal(bFriendA.soloGames, 2, 'A 的单排 = A 在场且 B 不在：第 4 局(A+C)与第 5 局(纯单人)')
  assert.equal(bFriendA.soloWins, 1)
  assert.equal(bFriendA.verdict, 'mvp', 'A 组队 66.7% vs 单排 50%，差值 +16.7% ≥ 8%')

  const bFriendC = bView.friends.find((f) => f.puuid === C)
  // B 视角 C 的单排 = C 在场、B 不在 → 第 4 局（A+C，B 不在）→ 0 胜 1 负
  assert.ok(bFriendC, 'C 应出现在 B 的朋友榜')
  assert.equal(bFriendC.soloGames, 1)
  assert.equal(bFriendC.soloWins, 0)
  assert.equal(bFriendC.duoGames, 2, 'B+C 同队：第 3、6 局')
  assert.equal(bFriendC.duoWins, 2)

  // A 视角：B 组队 66.7% vs B 单排 50%，差值 +16.7% ≥ 8% → 黄金搭档
  assert.equal(friendB.verdict, 'mvp')

  // A 视角：完全单人（B、C 都不在）= 第 5 局
  assert.equal(result.self.aloneGames, 1)
  assert.equal(Math.abs(result.self.winRate - 4 / 6) < 1e-9, true)
})

test('判定：单排强、组队弱 → 内鬼；反向 → 黄金搭档', () => {
  participantSeq = 1
  const games = [
    // D：与 A 组队 2 连败，自己单排 2 连胜 → 内鬼
    { players: [makeParticipant({ puuid: A, name: 'A', win: false }), makeParticipant({ puuid: D, name: 'D', win: false }), filler('g1', 200, true)] },
    { players: [makeParticipant({ puuid: A, name: 'A', win: false }), makeParticipant({ puuid: D, name: 'D', win: false }), filler('g2', 200, true)] },
    { players: [makeParticipant({ puuid: D, name: 'D', win: true }), filler('g3', 100, true), filler('g4', 200, false)] },
    { players: [makeParticipant({ puuid: D, name: 'D', win: true }), filler('g5', 100, true), filler('g6', 200, false)] },
    // E：与 A 组队 2 连胜，自己单排 2 连败 → 黄金搭档
    { players: [makeParticipant({ puuid: A, name: 'A', win: true }), makeParticipant({ puuid: 'puuid-E', name: 'E', win: true }), filler('g7', 200, false)] },
    { players: [makeParticipant({ puuid: A, name: 'A', win: true }), makeParticipant({ puuid: 'puuid-E', name: 'E', win: true }), filler('g8', 200, false)] },
    { players: [makeParticipant({ puuid: 'puuid-E', name: 'E', win: false }), filler('g9', 100, false), filler('g10', 200, true)] },
    { players: [makeParticipant({ puuid: 'puuid-E', name: 'E', win: false }), filler('g11', 100, false), filler('g12', 200, true)] }
  ]
  const store = buildStore(games, { selfPuuid: A })
  const result = computeDuoStats(store, { selfPuuid: A, mode: 'all', count: 50, threshold: 0.08, minDuoGames: 2, minSoloGames: 2, friendPuuids: [D, 'puuid-E'] })

  const traitor = result.friends.find((f) => f.puuid === D)
  assert.equal(traitor.verdict, 'traitor', 'D 组队 0% vs 单排 100% 应判定内鬼')
  assert.equal(traitor.duoWinRate, 0)
  assert.equal(traitor.soloWinRate, 1)

  const mvp = result.friends.find((f) => f.puuid === 'puuid-E')
  assert.equal(mvp.verdict, 'mvp', 'E 组队 100% vs 单排 0% 应判定黄金搭档')
})

test('样本不足：默认阈值 8%、组队 20 场时小样本不判定', () => {
  participantSeq = 1
  const games = [
    { players: [makeParticipant({ puuid: A, name: 'A', win: false }), makeParticipant({ puuid: D, name: 'D', win: false }), filler('h1', 200, true)] },
    { players: [makeParticipant({ puuid: A, name: 'A', win: false }), makeParticipant({ puuid: D, name: 'D', win: false }), filler('h2', 200, true)] },
    { players: [makeParticipant({ puuid: D, name: 'D', win: true }), filler('h3', 100, true), filler('h4', 200, false)] },
    { players: [makeParticipant({ puuid: D, name: 'D', win: true }), filler('h5', 100, true), filler('h6', 200, false)] }
  ]
  const store = buildStore(games, { selfPuuid: A })
  const result = computeDuoStats(store, { selfPuuid: A, mode: 'all', count: 50, friendPuuids: [D] })
  const traitor = result.friends.find((f) => f.puuid === D)
  assert.equal(traitor.verdict, 'insufficient', '默认 minDuoGames=20 时不应判定')
})

test('窗口：count 截断取最近 N 场，朋友统计落在同窗口', () => {
  participantSeq = 1
  const games = [
    // 旧局（窗口外）：A+D 胜
    { players: [makeParticipant({ puuid: A, name: 'A', win: true }), makeParticipant({ puuid: D, name: 'D', win: true }), filler('w1', 200, false)] },
    // 窗口内：A+D 再组队一局胜
    { creation: 1_700_010_000_000, players: [makeParticipant({ puuid: A, name: 'A', win: true }), makeParticipant({ puuid: D, name: 'D', win: true }), filler('w2', 200, false)] },
    // 窗口内：A 单人负（最新一局）
    { creation: 1_700_020_000_000, players: [makeParticipant({ puuid: A, name: 'A', win: false }), filler('w3', 100, false), filler('w4', 200, true)] },
    // 窗口内：D 自己打的一局胜（A 不在 → D 的单排）
    { creation: 1_700_015_000_000, players: [makeParticipant({ puuid: D, name: 'D', win: true }), filler('w5', 100, true), filler('w6', 200, false)] }
  ]
  const store = buildStore(games, { selfPuuid: A })
  const result = computeDuoStats(store, { selfPuuid: A, mode: 'all', count: 2, minDuoGames: 1, minSoloGames: 1, minDuosToList: 1, threshold: 0.08, friendPuuids: [D] })
  assert.equal(result.self.games, 2, 'base 应截断为最近 2 场')
  assert.equal(result.self.wins, 1, '窗口内 1 胜 1 负')
  const friendD = result.friends.find((f) => f.puuid === D)
  assert.ok(friendD, '窗口内与 A 组队过的 D 应在榜')
  assert.equal(friendD.duoGames, 1, '旧局组队应落在窗口外')
  assert.equal(friendD.duoWins, 1)
  assert.equal(friendD.soloGames, 1, 'D 的单排只统计窗口内的对局')
  assert.equal(friendD.soloWins, 1)
})

test('统一好友口径：非好友同队路人（含固定队友 X）不进入朋友榜，也不影响好友组队统计', () => {
  participantSeq = 1
  const X = 'puuid-X'
  const games = [
    { players: [makeParticipant({ puuid: A, name: 'A', win: true }), makeParticipant({ puuid: X, name: 'X', win: true }), filler('n1', 200, false)] },
    { players: [makeParticipant({ puuid: A, name: 'A', win: true }), makeParticipant({ puuid: X, name: 'X', win: true }), filler('n2', 200, false)] },
    { players: [makeParticipant({ puuid: A, name: 'A', win: false }), makeParticipant({ puuid: X, name: 'X', win: false }), filler('n3', 200, true)] },
    { players: [makeParticipant({ puuid: A, name: 'A', win: true }), makeParticipant({ puuid: D, name: 'D', win: true }), filler('n4', 200, false)] },
    { players: [makeParticipant({ puuid: A, name: 'A', win: true }), makeParticipant({ puuid: D, name: 'D', win: true }), filler('n5', 200, false)] }
  ]
  const store = buildStore(games, { selfPuuid: A })
  const none = computeDuoStats(store, { selfPuuid: A, mode: 'all', count: 50, minDuoGames: 1, minSoloGames: 1, friendPuuids: [] })
  assert.equal(none.friends.length, 0, '好友列表为空时不把同队路人当好友')
  const onlyD = computeDuoStats(store, { selfPuuid: A, mode: 'all', count: 50, minDuoGames: 1, minSoloGames: 1, friendPuuids: [D] })
  assert.deepEqual(onlyD.friends.map((f) => f.puuid), [D], '只统计好友列表里的同队玩家')
  assert.equal(onlyD.friends[0].duoGames, 2)
  assert.equal(onlyD.friends[0].name, 'D#CN1')
})
