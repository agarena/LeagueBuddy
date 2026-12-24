'use strict'

// M1 数据底座测试：归一化 / 本地存储 / LP 推算 / 导出
// fixture 直接构造 SGP SUMMARY json（字段与 core/vendor/akari/analysis 的解析契约一致）

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { normalizeSummary } = require('../core/matches/normalize')
const storeMod = require('../core/matches/store')
const { applyLpSeeds } = require('../core/matches/lp')
const { exportMatchJson } = require('../core/matches/export')
const { computeStatsFromStore, listGamesFromStore, gameDetailFromStore } = require('../core/matches/analysis')

let participantSeq = 1

function makeParticipant(options = {}) {
  const p = {
    puuid: options.puuid,
    participantId: participantSeq++,
    riotIdGameName: options.name || '玩家',
    riotIdTagline: options.tag || 'CN1',
    profileIcon: 10,
    championId: options.championId ?? 1000,
    teamPosition: options.position ?? 'MIDDLE',
    teamId: options.teamId ?? 100,
    playerSubteamId: options.subteamId ?? 0,
    subteamPlacement: 0,
    item0: options.items?.[0] ?? 0,
    item1: options.items?.[1] ?? 0,
    item2: options.items?.[2] ?? 0,
    item3: options.items?.[3] ?? 0,
    item4: options.items?.[4] ?? 0,
    item5: options.items?.[5] ?? 0,
    item6: options.items?.[6] ?? 0,
    roleBoundItem: 0,
    playerAugment1: options.augments?.[0] ?? 0,
    playerAugment2: options.augments?.[1] ?? 0,
    playerAugment3: options.augments?.[2] ?? 0,
    playerAugment4: 0,
    playerAugment5: 0,
    playerAugment6: 0,
    spell1Id: 4,
    spell2Id: 12,
    perks: {
      statPerks: { offense: 5001, flex: 5008, defense: 5002 },
      styles: [
        {
          description: 'primaryStyle',
          style: 8000,
          selections: [
            { perk: 8005, var1: 1, var2: 0, var3: 0 },
            { perk: 8009, var1: 1, var2: 0, var3: 0 }
          ]
        },
        {
          description: 'subStyle',
          style: 8200,
          selections: [{ perk: 8210, var1: 1, var2: 0, var3: 0 }]
        }
      ]
    },
    champLevel: 18,
    kills: options.kills ?? 5,
    deaths: options.deaths ?? 2,
    assists: options.assists ?? 8,
    totalDamageDealtToChampions: 25000,
    physicalDamageDealtToChampions: 10000,
    magicDamageDealtToChampions: 12000,
    trueDamageDealtToChampions: 3000,
    totalDamageTaken: 20000,
    physicalDamageTaken: 9000,
    magicDamageTaken: 8000,
    trueDamageTaken: 3000,
    goldEarned: 15000,
    goldSpent: 14000,
    neutralMinionsKilled: 40,
    totalMinionsKilled: 200,
    win: options.win ?? true,
    gameEndedInEarlySurrender: options.earlySurrender ?? false,
    gameEndedInSurrender: false,
    teamEarlySurrendered: false,
    damageDealtToTurrets: 8000,
    totalHeal: 1200,
    visionScore: 30,
    timeCCingOthers: 35,
    doubleKills: 0,
    tripleKills: 0,
    quadraKills: 0,
    pentaKills: 0,
    challenges: { soloKills: options.soloKills ?? 0 }
  }
  return p
}

function makeSummary(options = {}) {
  const players = options.players || []
  const json = {
    gameId: options.gameId,
    gameVersion: '16.1.1',
    gameMode: options.gameMode || 'CLASSIC',
    gameType: options.gameType || 'MATCHED_GAME',
    queueId: options.queueId ?? 430,
    mapId: 11,
    gameCreation: options.creation,
    gameDuration: options.duration ?? 1800,
    endOfGameResult: options.endOfGameResult || 'GameComplete',
    gameModeMutators: null,
    participants: players
  }
  return { gameId: json.gameId, source: 'sgp', data: { json } }
}

const SELF = 'self-puuid-aaaa'
const B = 'friend-b-bbbb'
const C = 'friend-c-cccc'

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'lb-m1-'))
}

test('normalize：字段归一化、红蓝方、海克斯与结果标记', () => {
  participantSeq = 1
  const summary = makeSummary({
    gameId: 1001,
    creation: 1_700_000_000_000,
    queueId: 420,
    players: [
      makeParticipant({ puuid: SELF, name: '自己', tag: '5201', teamId: 100, win: true, augments: [701, 702, 703], items: [0, 3006, 0, 0, 0, 0, 0] }),
      makeParticipant({ puuid: 'enemy-1', name: '对手', tag: '8888', teamId: 200, win: false })
    ]
  })
  const item = normalizeSummary(summary, SELF)
  assert.ok(item, '应成功归一化')
  const { game, participants } = item
  assert.equal(game.gameId, 1001)
  assert.equal(game.isRanked, true)
  assert.equal(game.kind, 'matched')
  assert.equal(participants.length, 2)

  const self = participants.find((p) => p.puuid === SELF)
  assert.equal(self.side, 'blue', 'teamId 100 应为蓝色方')
  assert.equal(self.win, true)
  assert.equal(self.result, 'win')
  assert.deepEqual(self.items, [null, 3006, null, null, null, null, null], '装备 0 应置 null')
  assert.deepEqual(self.augments, [701, 702, 703], '海克斯应压缩为有效 ID 列表')
  assert.equal(self.soloKills, 0)
  assert.equal(self.kda, (5 + 8) / 2)
  assert.deepEqual(self.perks.styles[0].selections, [8005, 8009], '符文应压平为 ID 列表')

  const enemy = participants.find((p) => p.puuid === 'enemy-1')
  assert.equal(enemy.side, 'red', 'teamId 200 应为红色方')
  assert.equal(enemy.result, 'loss')
})

test('normalize：重开 / 中断 / PvE / 非匹配标记', () => {
  participantSeq = 1
  const remake = normalizeSummary(makeSummary({
    gameId: 1002,
    creation: 1_700_000_100_000,
    players: [
      makeParticipant({ puuid: SELF, win: true, earlySurrender: true }),
      makeParticipant({ puuid: 'x', win: true, earlySurrender: true })
    ]
  }), SELF)
  assert.equal(remake.participants[0].result, 'remake')
  assert.equal(remake.participants[0].win, false)

  const abort = normalizeSummary(makeSummary({
    gameId: 1003,
    creation: 1_700_000_200_000,
    endOfGameResult: 'Abort_TooFewPlayers',
    players: [makeParticipant({ puuid: SELF, win: false })]
  }), SELF)
  assert.equal(abort.participants[0].result, 'abort')

  const pve = normalizeSummary(makeSummary({
    gameId: 1004,
    creation: 1_700_000_300_000,
    queueId: 830,
    players: [makeParticipant({ puuid: SELF, win: true })]
  }), SELF)
  assert.equal(pve.game.kind, 'pve')

  const custom = normalizeSummary(makeSummary({
    gameId: 1005,
    creation: 1_700_000_400_000,
    gameType: 'CUSTOM_GAME',
    players: [makeParticipant({ puuid: SELF, win: true })]
  }), SELF)
  assert.equal(custom.game.kind, 'other')
})

test('store：upsert / 原子写 / 重复读取', () => {
  participantSeq = 1
  const dir = tmpDir()
  const norm = [normalizeSummary(makeSummary({
    gameId: 2001,
    creation: 1_700_000_000_000,
    players: [
      makeParticipant({ puuid: SELF, win: true }),
      makeParticipant({ puuid: B, name: '老六', tag: '8888', teamId: 100, win: true })
    ]
  }), SELF)]

  const { store, file, existed } = storeMod.loadStore({ puuid: SELF, dataDir: dir })
  assert.equal(existed, false, '首次读取应为空 store')
  const up = storeMod.upsertGames(store, norm)
  assert.deepEqual(up, { added: 1, updated: 0 })
  storeMod.saveStore(store, { dataDir: dir })

  const again = storeMod.loadStore({ puuid: SELF, dataDir: dir })
  assert.equal(again.existed, true, '再次读取应命中文件')
  assert.equal(Object.keys(again.store.games).length, 1)
  assert.equal(again.store.participants['2001'].length, 2)
  assert.equal(again.store.participants['2001'][1].gameName, '老六')
  assert.ok(fs.existsSync(file))

  // 更新（同一 gameId 覆盖）
  const up2 = storeMod.upsertGames(again.store, norm)
  assert.deepEqual(up2, { added: 0, updated: 1 })
  assert.equal(Object.keys(again.store.games).length, 1, '覆盖后数量不变')
})

test('lp：种子采样推算 lpBefore/lpAfter/lpDelta', () => {
  participantSeq = 1
  const dir = tmpDir()
  const { store } = storeMod.loadStore({ puuid: SELF, dataDir: dir })
  // 两局排位：g1 [1_000_000, 1_800_000]，g2 [2_000_000, 3_800_000]（毫秒）
  const g1 = normalizeSummary(makeSummary({
    gameId: 3001, creation: 1_000_000, duration: 800, queueId: 420,
    players: [makeParticipant({ puuid: SELF, win: true })]
  }), SELF)
  const g2 = normalizeSummary(makeSummary({
    gameId: 3002, creation: 2_000_000, duration: 1800, queueId: 420,
    players: [makeParticipant({ puuid: SELF, win: false })]
  }), SELF)
  storeMod.upsertGames(store, [g1, g2])
  storeMod.addLpSample(store, { t: 900_000, queueKey: 'RANKED_SOLO_5x5', lp: 50 })
  storeMod.addLpSample(store, { t: 1_900_000, queueKey: 'RANKED_SOLO_5x5', lp: 55 })
  storeMod.addLpSample(store, { t: 3_900_000, queueKey: 'RANKED_SOLO_5x5', lp: 60 })

  const assigned = applyLpSeeds(store, SELF)
  assert.equal(assigned, 2, '两局排位都应被推算')
  assert.deepEqual(store.games['3001'].selfLp, { lpBefore: 50, lpAfter: 55, lpDelta: 5, estimated: true })
  assert.deepEqual(store.games['3002'].selfLp, { lpBefore: 55, lpAfter: 60, lpDelta: 5, estimated: true })
})

test('lp：中间夹排位局时，旧局的 lpAfter 不应跳过其后排位取种子', () => {
  participantSeq = 1
  const dir = tmpDir()
  const { store } = storeMod.loadStore({ puuid: SELF, dataDir: dir })
  const g1 = normalizeSummary(makeSummary({
    gameId: 4001, creation: 1_000_000, duration: 800, queueId: 420,
    players: [makeParticipant({ puuid: SELF, win: true })]
  }), SELF)
  const g2 = normalizeSummary(makeSummary({
    gameId: 4002, creation: 2_000_000, duration: 1800, queueId: 420,
    players: [makeParticipant({ puuid: SELF, win: true })]
  }), SELF)
  storeMod.upsertGames(store, [g1, g2])
  storeMod.addLpSample(store, { t: 1_900_000, queueKey: 'RANKED_SOLO_5x5', lp: 55 })
  storeMod.addLpSample(store, { t: 3_900_000, queueKey: 'RANKED_SOLO_5x5', lp: 60 })
  applyLpSeeds(store, SELF)
  // g1 的 after：1_900_000 合法（与 g1 之间无其他排位）；g1 的 before：无更早种子 → null
  assert.deepEqual(store.games['4001'].selfLp, { lpBefore: null, lpAfter: 55, lpDelta: null, estimated: true })
  // g2 的 after：3_900_000；before：1_900_000（中间无其他排位）
  assert.deepEqual(store.games['4002'].selfLp, { lpBefore: 55, lpAfter: 60, lpDelta: 5, estimated: true })
})

test('export：导出结构、排序与字段说明', async () => {
  participantSeq = 1
  const dir = tmpDir()
  const { store } = storeMod.loadStore({ puuid: SELF, dataDir: dir })
  storeMod.upsertGames(store, [
    normalizeSummary(makeSummary({
      gameId: 5001, creation: 1_700_000_000_000,
      players: [makeParticipant({ puuid: SELF, win: true }), makeParticipant({ puuid: B, name: '老六', tag: '8888', win: true })]
    }), SELF),
    normalizeSummary(makeSummary({
      gameId: 5002, creation: 1_700_010_000_000,
      players: [makeParticipant({ puuid: SELF, win: false })]
    }), SELF)
  ])
  storeMod.saveStore(store, { dataDir: dir })

  const outPath = path.join(dir, 'out', 'export.json')
  const result = await exportMatchJson({ puuid: SELF, dataDir: dir, outPath })
  assert.equal(result.gameCount, 2)
  const data = JSON.parse(fs.readFileSync(outPath, 'utf8'))
  assert.equal(data.meta.gameCount, 2)
  assert.ok(data.meta.fieldNotes.games.gameId, '应包含字段说明')
  assert.equal(data.games[0].gameId, 5002, 'games 应按时间倒序')
  assert.equal(data.participants[0].gameId, 5002)
  assert.equal(data.participants[1].players.length, 2)
})

test('analysis：computeStatsFromStore 聚合、排除计数与队友榜', () => {
  participantSeq = 1
  const dir = tmpDir()
  const { store } = storeMod.loadStore({ puuid: SELF, dataDir: dir })
  const t = (i) => 1_700_000_000_000 + i * 3_600_000
  storeMod.upsertGames(store, [
    // 3 局有效经典局：2 胜 1 负，其中 2 局与 B 同队
    normalizeSummary(makeSummary({ gameId: 6001, creation: t(0), queueId: 430, players: [makeParticipant({ puuid: SELF, win: true }), makeParticipant({ puuid: B, name: '老六', tag: '8888', win: true })] }), SELF),
    normalizeSummary(makeSummary({ gameId: 6002, creation: t(1), queueId: 430, players: [makeParticipant({ puuid: SELF, win: false })] }), SELF),
    normalizeSummary(makeSummary({ gameId: 6003, creation: t(2), queueId: 430, players: [makeParticipant({ puuid: SELF, win: true }), makeParticipant({ puuid: B, name: '老六', tag: '8888', win: true })] }), SELF),
    // 排除项：PvE / 自定义 / 我重开 / 我不在场
    normalizeSummary(makeSummary({ gameId: 6004, creation: t(3), queueId: 830, players: [makeParticipant({ puuid: SELF, win: true })] }), SELF),
    normalizeSummary(makeSummary({ gameId: 6005, creation: t(4), gameType: 'CUSTOM_GAME', players: [makeParticipant({ puuid: SELF, win: true })] }), SELF),
    normalizeSummary(makeSummary({ gameId: 6006, creation: t(5), players: [makeParticipant({ puuid: SELF, win: true, earlySurrender: true })] }), SELF),
    normalizeSummary(makeSummary({ gameId: 6007, creation: t(6), players: [makeParticipant({ puuid: B, name: '老六', tag: '8888', win: true })] }), SELF)
  ])

  const stats = computeStatsFromStore(store, { selfPuuid: SELF, mode: 'all', count: 10 })
  assert.equal(stats.source, 'store')
  assert.equal(stats.summary.games, 3)
  assert.equal(stats.summary.wins, 2)
  assert.equal(Math.abs(stats.summary.winRate - 2 / 3) < 1e-9, true)
  assert.equal(stats.excluded.pve, 1)
  assert.equal(stats.excluded.nonMatched, 1)
  assert.equal(stats.excluded.remake, 1)
  assert.equal(stats.excluded.missingSelf, 1)
  const classic = stats.modes.find((m) => m.mode === 'CLASSIC')
  assert.ok(classic && classic.games === 3)
  assert.equal(classic.label, '经典')
  assert.ok(stats.timeGrid, '时段热力应有输出')
  const teammateB = stats.teammates.find((r) => r.puuid === B)
  assert.ok(teammateB, 'B 应出现在队友榜')
  assert.equal(teammateB.games, 2)
  assert.equal(teammateB.wins, 2)
  assert.ok(stats.recommendation, '时段推荐应有输出')

  // 英雄榜聚合
  assert.equal(stats.champions.length, 1)
  assert.equal(stats.champions[0].championId, 1000)
  assert.equal(stats.champions[0].games, 3)
  assert.equal(stats.champions[0].wins, 2)
  assert.equal(stats.champions[0].kills, 15)
  assert.ok(Number.isFinite(stats.champions[0].kda))
  assert.equal(stats.summary.lpKnown === 0, true, '无 LP 种子时 lpKnown 为 0')
})

test('analysis：listGamesFromStore 列表行与排除计数', () => {
  participantSeq = 1
  const dir = tmpDir()
  const { store } = storeMod.loadStore({ puuid: SELF, dataDir: dir })
  const t = (i) => 1_700_000_000_000 + i * 3_600_000
  storeMod.upsertGames(store, [
    normalizeSummary(makeSummary({ gameId: 7001, creation: t(0), queueId: 430, players: [makeParticipant({ puuid: SELF, win: true })] }), SELF),
    normalizeSummary(makeSummary({ gameId: 7002, creation: t(1), queueId: 430, players: [makeParticipant({ puuid: SELF, win: false })] }), SELF),
    normalizeSummary(makeSummary({ gameId: 7003, creation: t(2), queueId: 830, players: [makeParticipant({ puuid: SELF, win: true })] }), SELF),
    normalizeSummary(makeSummary({ gameId: 7004, creation: t(3), players: [makeParticipant({ puuid: B, name: '老六', tag: '8888', win: true })] }), SELF)
  ])
  const list = listGamesFromStore(store, { selfPuuid: SELF, mode: 'all', count: 10 })
  assert.equal(list.games.length, 2)
  assert.equal(list.filteredTotal, 2)
  assert.equal(list.excluded.pve, 1)
  assert.equal(list.excluded.missingSelf, 1)
  assert.equal(list.games[0].gameId, 7002, '列表按时间倒序')
  const row = list.games[1]
  assert.equal(row.championId, 1000)
  assert.equal(row.side, 'blue')
  assert.equal(row.win, true)
  assert.equal(row.selfLp, null)
  assert.equal(row.isSurrender, false)
  assert.equal(row.mapId, 11)
  assert.ok(Array.isArray(row.items) && Array.isArray(row.spells) && Array.isArray(row.augments))
  assert.ok(Array.isArray(row.players) && row.players.length === 1)
  assert.equal(row.players[0].isSelf, true)

  const capped = listGamesFromStore(store, { selfPuuid: SELF, mode: 'all', count: 1 })
  assert.equal(capped.games.length, 1)
  assert.equal(capped.filteredTotal, 2, 'filteredTotal 不受 count 截断影响')
})

test('analysis：gameDetailFromStore 单局 10 人详情', () => {
  participantSeq = 1
  const dir = tmpDir()
  const { store } = storeMod.loadStore({ puuid: SELF, dataDir: dir })
  storeMod.upsertGames(store, [
    normalizeSummary(makeSummary({
      gameId: 8001,
      creation: 1_700_000_000_000,
      players: [
        makeParticipant({ puuid: SELF, name: '自己', teamId: 100, win: true }),
        makeParticipant({ puuid: B, name: '老六', tag: '8888', teamId: 100, win: true }),
        makeParticipant({ puuid: 'enemy-x', name: '对手', teamId: 200, win: false })
      ]
    }), SELF)
  ])
  const detail = gameDetailFromStore(store, { selfPuuid: SELF, gameId: 8001 })
  assert.equal(detail.gameId, 8001)
  assert.equal(detail.game.kind, 'matched')
  assert.equal(detail.participants.length, 3)
  const selfRow = detail.participants.find((p) => p.puuid === SELF)
  assert.equal(selfRow.result, 'win')
  assert.equal(selfRow.side, 'blue')
  assert.ok(Array.isArray(selfRow.items), '详情行应带装备位')

  assert.throws(() => gameDetailFromStore(store, { selfPuuid: SELF, gameId: 9999 }), /NOT_FOUND|本地库/, '缺失对局应报错')
})

test('store：loadLatestStore 取最近更新档案', () => {
  participantSeq = 1
  const dir = tmpDir()
  const empty = storeMod.loadLatestStore({ dataDir: dir })
  assert.equal(empty.existed, false)
  assert.equal(Object.keys(empty.store.games).length, 0)

  const { store: s1 } = storeMod.loadStore({ puuid: 'puuid-old', dataDir: dir })
  storeMod.upsertGames(s1, [normalizeSummary(makeSummary({ gameId: 9001, creation: 1_700_000_000_000, players: [makeParticipant({ puuid: 'puuid-old', win: true })] }), 'puuid-old')])
  storeMod.saveStore(s1, { dataDir: dir })
  // 新档案写入更晚
  const { store: s2 } = storeMod.loadStore({ puuid: 'puuid-new', dataDir: dir })
  storeMod.upsertGames(s2, [normalizeSummary(makeSummary({ gameId: 9002, creation: 1_700_000_000_000, players: [makeParticipant({ puuid: 'puuid-new', win: true })] }), 'puuid-new')])
  storeMod.saveStore(s2, { dataDir: dir })

  const latest = storeMod.loadLatestStore({ dataDir: dir })
  assert.equal(latest.existed, true)
  assert.equal(latest.store.puuid, 'puuid-new', '应取 mtime 最新的档案')
})

test('export：未显式指定 dataDir 时跟随应用配置的档案目录', async () => {
  participantSeq = 1
  const dir = tmpDir()
  const { store } = storeMod.loadStore({ puuid: SELF, dataDir: dir })
  storeMod.upsertGames(store, [
    normalizeSummary(makeSummary({
      gameId: 5101, creation: 1_700_000_000_000,
      players: [makeParticipant({ puuid: SELF, win: true })]
    }), SELF)
  ])
  storeMod.saveStore(store, { dataDir: dir })

  const prev = storeMod.getDataDir()
  const outPath = path.join(dir, 'out', 'configured.json')
  try {
    storeMod.configure({ dataDir: dir })
    const result = await exportMatchJson({ outPath })
    assert.equal(result.gameCount, 1)
    assert.equal(JSON.parse(fs.readFileSync(outPath, 'utf8')).meta.gameCount, 1)
  } finally {
    storeMod.configure({ dataDir: prev })
  }
})

test('export：通过 pickPath 选择保存位置，取消时不写文件', async () => {
  participantSeq = 1
  const dir = tmpDir()
  const { store } = storeMod.loadStore({ puuid: SELF, dataDir: dir })
  storeMod.upsertGames(store, [
    normalizeSummary(makeSummary({
      gameId: 5201, creation: 1_700_000_000_000,
      players: [makeParticipant({ puuid: SELF, win: true })]
    }), SELF)
  ])
  storeMod.saveStore(store, { dataDir: dir })

  let pickArgs = null
  const canceled = await exportMatchJson({
    puuid: SELF, dataDir: dir,
    pickPath: async (opts) => { pickArgs = opts; return null }
  })
  assert.equal(canceled.canceled, true)
  assert.ok(pickArgs && /leaguebuddy-matches-/.test(pickArgs.defaultPath))
  assert.ok(pickArgs.filters[0].extensions.includes('json'))

  const chosen = path.join(dir, 'chosen-export')
  const result = await exportMatchJson({ puuid: SELF, dataDir: dir, pickPath: async () => chosen })
  assert.equal(result.gameCount, 1)
  assert.equal(result.outPath, chosen + '.json')
  assert.ok(fs.existsSync(result.outPath))
})

test('analysis：modeOrder 按近 7 天有效对局数降序，并列按默认顺序', () => {
  participantSeq = 1
  const dir = tmpDir()
  const { store } = storeMod.loadStore({ puuid: SELF, dataDir: dir })
  const now = 1_800_000_000_000
  const day = 86_400_000
  const mk = (gameId, creation, queueId, gameMode) => normalizeSummary(makeSummary({
    gameId, creation, queueId, gameMode,
    players: [makeParticipant({ puuid: SELF, win: true })]
  }), SELF)
  storeMod.upsertGames(store, [
    mk(7001, now - 1 * day, 420, 'CLASSIC'),
    mk(7002, now - 2 * day, 420, 'CLASSIC'),
    mk(7003, now - 3 * day, 420, 'CLASSIC'),
    mk(7004, now - 1 * day, 2400, 'KIWI'),
    mk(7005, now - 2 * day, 450, 'ARAM'),
    mk(7006, now - 1 * day, 430, 'CLASSIC'),
    mk(7007, now - 9 * day, 430, 'CLASSIC'),
    mk(7008, now - 10 * day, 430, 'CLASSIC'),
    mk(7009, now - 11 * day, 430, 'CLASSIC'),
    mk(7010, now - 12 * day, 430, 'CLASSIC')
  ])
  const recent = computeStatsFromStore(store, { selfPuuid: SELF, mode: 'all', count: 1000, now })
  assert.deepEqual(recent.modeCounts7d, { normal: 1, solo: 3, flex: 0, aram: 2 })
  assert.deepEqual(recent.modeOrder, ['solo', 'aram', 'normal', 'flex'])

  const old = computeStatsFromStore(store, { selfPuuid: SELF, mode: 'all', count: 1000, now: now + 30 * day })
  assert.deepEqual(old.modeOrder, ['normal', 'solo', 'flex', 'aram'], '无近 7 天数据时回退默认顺序')
})

test('assets：通过 LCU assets 路径加载英雄/符文/技能/海克斯名称', async () => {
  const assetsMod = require('../core/matches/assets')
  assetsMod.clearGameAssets()
  const calls = []
  const request = async (_conn, apiPath) => {
    calls.push(apiPath)
    if (apiPath === '/lol-game-data/assets/v1/champion-summary.json') {
      return {
        status: 200,
        json: [
          { id: 164, name: '青钢影', alias: 'Camille', squarePortraitPath: '/lol-game-data/assets/v1/champion-icons/164.png' },
          { id: -1, name: '无', alias: '' }
        ]
      }
    }
    if (apiPath === '/lol-game-data/assets/v1/perks.json') return { status: 200, json: [{ id: 8005, name: '强攻', iconPath: '/lol-game-data/assets/v1/perk-images/x.png' }] }
    if (apiPath === '/lol-game-data/assets/v1/skins.json') {
      return {
        status: 200,
        json: {
          '164000': { id: 164000, name: '卡蜜尔 默认', isBase: true, uncenteredSplashPath: '/lol-game-data/assets/ASSETS/Characters/Camille/Skins/Base/Images/Camille_Splash_Uncentered.jpg' },
          '164031': { id: 164031, name: 'Winterblessed', isBase: false, uncenteredSplashPath: '/lol-game-data/assets/ASSETS/Characters/Camille/Skins/Skin31/Images/Camille_Splash_Uncentered.jpg' },
          '164044': { id: 164044, name: '踏雪寻梅 卡蜜尔', isBase: false, uncenteredSplashPath: '/lol-game-data/assets/ASSETS/Characters/Camille/Skins/Skin44/Images/Camille_Splash_Uncentered.jpg' }
        }
      }
    }
    if (apiPath === '/lol-game-data/assets/v1/perkstyles.json') {
      return { status: 200, json: { schemaVersion: 1, styles: [{ id: 8000, name: '精密', iconPath: '/lol-game-data/assets/v1/perk-images/y.png' }] } }
    }
    if (apiPath === '/lol-game-data/assets/v1/summoner-spells.json') return { status: 200, json: [{ id: 4, name: '闪现', iconPath: '/lol-game-data/assets/v1/spell/Flash.png' }] }
    if (apiPath === '/lol-game-data/assets/v1/cherry-augments.json') {
      return { status: 200, json: [{ id: 7001, nameTRA: '海克斯', augmentSmallIconPath: '/lol-game-data/assets/v1/augment/z.png' }] }
    }
    if (apiPath === '/lol-game-data/assets/v1/items.json') {
      return { status: 200, json: [{ id: 3006, name: '狂战士胫甲', iconPath: '/lol-game-data/assets/ASSETS/Items/Icons2D/3006.png' }, { id: 0, name: '空' }] }
    }
    return { status: 404, json: null }
  }
  try {
    const data = await assetsMod.getGameAssets({ force: true }, { request, getConnection: async () => ({ port: 1, token: 't' }) })
    assert.equal(data.champions[164].name, '青钢影')
    assert.equal(data.champions[164].latestSkin.id, 164044, '取最新发布的皮肤')
    assert.equal(data.champions[164].latestSkin.name, '踏雪寻梅 卡蜜尔')
    assert.equal(data.champions[164].latestSkin.splash, 'lcu://lol-game-data/assets/ASSETS/Characters/Camille/Skins/Skin44/Images/Camille_Splash_Uncentered.jpg')
    assert.equal(data.champions[-1], undefined)
    assert.equal(data.perks[8005].name, '强攻')
    assert.equal(data.perkStyles[8000].icon, 'lcu://lol-game-data/assets/v1/perk-images/y.png')
    assert.equal(data.spells[4].name, '闪现')
    assert.equal(data.augments[7001].name, '海克斯')
    assert.equal(data.augments[7001].icon, 'lcu://lol-game-data/assets/v1/augment/z.png')
    assert.equal(data.items[3006].name, '狂战士胫甲')
    assert.equal(data.items[3006].icon, 'lcu://lol-game-data/assets/ASSETS/Items/Icons2D/3006.png')
    for (const p of [
      '/lol-game-data/assets/v1/champion-summary.json',
      '/lol-game-data/assets/v1/skins.json',
      '/lol-game-data/assets/v1/perks.json',
      '/lol-game-data/assets/v1/perkstyles.json',
      '/lol-game-data/assets/v1/summoner-spells.json',
      '/lol-game-data/assets/v1/cherry-augments.json',
      '/lol-game-data/assets/v1/items.json'
    ]) assert.ok(calls.includes(p), `missing ${p}`)
  } finally {
    assetsMod.clearGameAssets()
  }
})

test('assets：连接失败时回退本地磁盘缓存（离线仍可用元数据）', async () => {
  const assetsMod = require('../core/matches/assets')
  const dir = tmpDir()
  assetsMod.clearGameAssets()
  assetsMod.configure({ cacheDir: dir })
  const request = async (_conn, apiPath) => {
    if (apiPath === '/lol-game-data/assets/v1/champion-summary.json') return { status: 200, json: [{ id: 164, name: '青钢影' }] }
    if (apiPath === '/lol-game-data/assets/v1/items.json') return { status: 200, json: [{ id: 3006, name: '狂战士胫甲', iconPath: '/lol-game-data/assets/ASSETS/Items/Icons2D/3006.png' }] }
    return { status: 404, json: null }
  }
  try {
    const live = await assetsMod.getGameAssets({ force: true }, { request, getConnection: async () => ({ port: 1, token: 't' }) })
    assert.equal(live.champions[164].name, '青钢影')
    assetsMod.clearGameAssets()
    const offline = await assetsMod.getGameAssets({ force: true }, {
      request: async () => ({ status: 0, json: null }),
      getConnection: async () => null
    })
    assert.equal(offline.champions[164].name, '青钢影')
    assert.equal(offline.items[3006].icon, 'lcu://lol-game-data/assets/ASSETS/Items/Icons2D/3006.png')
  } finally {
    assetsMod.configure({ cacheDir: '' })
    assetsMod.clearGameAssets()
  }
})

test('card-extras：伤害占比与标签按阿卡丽口径计算', () => {
  const { buildCardExtras } = require('../core/matches/card-extras')
  const rows = [
    {
      puuid: 'me', teamId: 100, kills: 10, deaths: 0, assists: 5, killParticipation: 0.8,
      damageDealt: 30000, damageTaken: 20000, totalHeal: 5000, damageToTowers: 3000,
      goldEarned: 15000, cs: 200, ccSeconds: 30, doubleKills: 2, tripleKills: 0, quadraKills: 0,
      pentaKills: 0, soloKills: 3
    },
    {
      puuid: 'mate', teamId: 100, kills: 2, deaths: 5, assists: 3, killParticipation: 0.4,
      damageDealt: 10000, damageTaken: 15000, totalHeal: 1000, damageToTowers: 500,
      goldEarned: 10000, cs: 120, ccSeconds: 5, doubleKills: 0, tripleKills: 0, quadraKills: 0,
      pentaKills: 0, soloKills: 0
    },
    {
      puuid: 'foe', teamId: 200, kills: 1, deaths: 8, assists: 2, killParticipation: 0.5,
      damageDealt: 12000, damageTaken: 18000, totalHeal: 2000, damageToTowers: 800,
      goldEarned: 9000, cs: 100, ccSeconds: 10, doubleKills: 0, tripleKills: 0, quadraKills: 0,
      pentaKills: 0, soloKills: 0
    }
  ]
  const extras = buildCardExtras(rows, 'me')
  assert.equal(extras.damageShare, 75)
  assert.equal(extras.killParticipation, 0.8)
  const labels = extras.tags.map((tag) => tag.label)
  for (const expected of ['★ 伤害', '★ 承伤', '★ 治疗', '★ 拆塔', '单杀×3', '双杀×2', '★ 金币', '★ 伤转率', '★ 补兵', '★ 击杀', '★ 参团', '★ 控制']) {
    assert.ok(labels.includes(expected), `missing tag ${expected}`)
  }
  assert.ok(extras.tags.find((tag) => tag.label === '★ 伤害').content.includes('全场最高伤害：30,000'))
  assert.ok(extras.tags.every((tag) => typeof tag.color === 'string' && tag.color.startsWith('#')))
})

test('modeMatches：匹配 / 单双 / 灵活 / 大乱斗（含 KIWI 新模式）口径', () => {
  const { modeMatches } = require('../core/matches/duo')
  const mk = (over) => ({ gameMode: 'CLASSIC', queueId: 420, isRanked: true, ...over })
  assert.equal(modeMatches('solo', mk({ queueId: 420 })), true)
  assert.equal(modeMatches('solo', mk({ queueId: 440 })), false)
  assert.equal(modeMatches('flex', mk({ queueId: 440 })), true)
  assert.equal(modeMatches('normal', mk({ queueId: 430, isRanked: false })), true)
  assert.equal(modeMatches('normal', mk({ queueId: 420 })), false)
  assert.equal(modeMatches('normal', mk({ gameMode: 'SWIFTPLAY', queueId: 480, isRanked: false })), true)
  assert.equal(modeMatches('aram', mk({ gameMode: 'ARAM', queueId: 450, isRanked: false })), true)
  assert.equal(modeMatches('aram', mk({ gameMode: 'KIWI', queueId: 2400, isRanked: false })), true)
  assert.equal(modeMatches('aram', mk({ gameMode: 'KIWI_JADE', queueId: 2450, isRanked: false })), true)
  assert.equal(modeMatches('aram', mk({ gameMode: 'CLASSIC', queueId: 420 })), false)
})

test('analysis：空档案返回零数据而非 NO_SELF 错误', () => {
  const empty = storeMod.createEmptyStore({})
  const stats = computeStatsFromStore(empty, { mode: 'all', count: 300 })
  assert.equal(stats.summary.storedCount, 0)
  assert.equal(stats.summary.games, 0)
  assert.deepEqual(stats.modes, [])
  assert.deepEqual(stats.champions, [])
  assert.deepEqual(stats.teammates, [])
  const list = listGamesFromStore(empty, { mode: 'all', count: 300 })
  assert.equal(list.storedCount, 0)
  assert.equal(list.filteredTotal, 0)
  assert.deepEqual(list.games, [])

  const broken = storeMod.createEmptyStore({})
  broken.games['1'] = { gameId: 1, creation: 1, kind: 'matched', queueId: 430, gameMode: 'CLASSIC' }
  assert.throws(() => computeStatsFromStore(broken, {}), /缺少 selfPuuid/)
  assert.throws(() => listGamesFromStore(broken, {}), /缺少 selfPuuid/)
})
