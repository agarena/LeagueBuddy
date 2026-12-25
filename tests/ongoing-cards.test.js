'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')
const { buildSync } = require('esbuild')

const { createOngoingCardsService, normalizeRankedQueueEntry } = require('../electron/ongoing-cards-service')

const ROOT = path.resolve(__dirname, '..')

function loadLib(rel) {
  const file = path.join(ROOT, rel)
  const out = buildSync({
    entryPoints: [file], bundle: true, write: false, format: 'cjs', platform: 'node', target: 'node18',
    external: ['react', 'react-dom'], logLevel: 'silent',
  })
  const m = new Module(file, module)
  m.filename = file
  m.paths = Module._nodeModulePaths(path.dirname(file))
  m._compile(out.outputFiles[0].text, file)
  return m.exports
}

function participant(puuid, teamId, { kills = 5, deaths = 2, assists = 8, win = true, remake = false, augmentBase = 100 } = {}) {
  return {
    puuid,
    summonerName: puuid,
    riotIdGameName: puuid,
    riotIdTagline: '1001',
    profileIcon: 10,
    championId: puuid === 'me' ? 804 : 103,
    teamPosition: 'BOTTOM',
    teamId,
    participantId: teamId === 100 ? 1 : 6,
    item0: 6676, item1: 0, item2: 0, item3: 0, item4: 0, item5: 0, item6: 0,
    spell1Id: 4, spell2Id: 32,
    perks: { statPerks: { offense: 0, flex: 0, defense: 0 }, styles: [{ style: 8000, selections: [{ perk: 8005, var1: 0, var2: 0, var3: 0 }] }] },
    champLevel: 16,
    kills, deaths, assists,
    totalDamageDealtToChampions: 15000,
    physicalDamageDealtToChampions: 10000,
    magicDamageDealtToChampions: 5000,
    trueDamageDealtToChampions: 0,
    totalDamageTaken: 12000,
    goldEarned: 11000,
    goldSpent: 10000,
    neutralMinionsKilled: 10,
    totalMinionsKilled: 50,
    win,
    gameEndedInEarlySurrender: remake,
    gameEndedInSurrender: false,
    teamEarlySurrendered: false,
    damageDealtToTurrets: 2000,
    totalHeal: 1000,
    visionScore: 0,
    timeCCingOthers: 20,
    playerAugment1: augmentBase, playerAugment2: 0, playerAugment3: 0, playerAugment4: 0, playerAugment5: 0, playerAugment6: 0,
    subteamPlacement: 0,
    challenges: { soloKills: 0.7 },
  }
}

function makeSgpWrapped(gameId, queueId = 2400, opts = {}) {
  const remake = !!opts.remake
  const abort = !!opts.abort
  const win = !remake && !abort && opts.win !== false
  const p1 = participant('me', 100, { kills: remake || abort ? 0 : 8, deaths: remake || abort ? 0 : 3, assists: remake || abort ? 0 : 12, win, remake })
  const p2 = participant('other', 200, { kills: 2, deaths: 8, assists: 4, win: !win, remake })
  return {
    gameId,
    source: 'sgp',
    data: {
      json: {
        gameId,
        gameVersion: '16.1.1',
        gameCreation: 1798190000000 - gameId,
        gameDuration: remake ? 120 : 900,
        gameType: 'MATCHED_GAME',
        queueId,
        gameMode: 'KIWI',
        mapId: 12,
        endOfGameResult: abort ? 'Abort_TooFewPlayers' : (remake ? 'GameComplete' : 'GameComplete'),
        participants: [p1, p2],
      },
    },
  }
}

function makeServiceWithMocks(overrides = {}) {
  const calls = { summaries: [], lcu: [] }
  const svc = createOngoingCardsService({
    getConnection: async () => ({ port: 1234, token: 'x' }),
    lcuRequest: async (conn, p) => {
      calls.lcu.push(p)
      if (p === '/lol-game-queues/v1/queues') {
        return { status: 200, json: [
          { id: 2400, name: '海克斯大乱斗 ', gameMode: 'KIWI', mapId: 12 },
          { id: 3140, name: '多人 训练模式 自定义', gameMode: 'PRACTICETOOL', mapId: 11 },
        ] }
      }
      if (p.startsWith('/lol-summoner/v2/summoners/puuid/')) {
        return { status: 200, json: { summonerLevel: 655, profileIconId: 29, gameName: '123', tagLine: '87166', privacy: 'PUBLIC' } }
      }
      if (p.startsWith('/lol-ranked/v1/ranked-stats/')) {
        return { status: 200, json: { queueMap: {
          RANKED_SOLO_5x5: { tier: 'EMERALD', division: 'III', leaguePoints: 86, wins: 10, losses: 8 },
          RANKED_FLEX_SR: { tier: 'GOLD', division: 'I', leaguePoints: 94 },
        } } }
      }
      if (p.includes('/matches?begIndex=')) {
        return { status: 200, json: (overrides.lcuMatches || []) }
      }
      return { status: 404, json: null }
    },
    createContext: async () => ({ serverId: 'hn1', http: {} }),
    fetchSummaries: overrides.fetchSummaries || (async (params) => {
      calls.summaries.push(params)
      return { wrapped: [makeSgpWrapped(1, 2400), makeSgpWrapped(2, 2400, { remake: true }), makeSgpWrapped(3, 2400)] }
    }),
  })
  return { svc, calls }
}

test('ongoing-cards 服务：SGP 带 q_queueId 标签、队列官方中文名、汇总剔除重开而列表保留、段位文本正确', async () => {
  const { svc, calls } = makeServiceWithMocks()
  const res = await svc.loadCards({ puuids: ['me'], queueId: 2400 })
  assert.equal(res.queueInfo[2400].name, '海克斯大乱斗')
  assert.equal(calls.summaries.length, 1)
  assert.equal(calls.summaries[0].tag, 'q_2400')
  assert.equal(calls.summaries[0].count, 50)

  const entry = res.players.me
  assert.equal(entry.ok, true)
  assert.equal(entry.games.length, 3, '列表保留 3 场（含重开）')
  assert.ok(entry.games.some((g) => g.remake === true && g.result !== 'win'), '重开游戏在列表保留标记')
  assert.equal(entry.analysis.count, 2, '聚合只统计非重开/中止的有效对局')
  assert.equal(entry.analysis.map, undefined, '不下发单局 map 降低 IPC 体积')
  assert.equal(entry.ranked.solo.text, '翡翠 III 86')
  assert.equal(entry.ranked.flex.text, '黄金 I 94')
  assert.equal(entry.summoner.level, 655)

  // 缓存命中：同队列再次请求不重复调 SGP；切换队列重新请求
  await svc.loadCards({ puuids: ['me'], queueId: 2400 })
  assert.equal(calls.summaries.length, 1)
  await svc.loadCards({ puuids: ['me'], queueId: 450 })
  assert.equal(calls.summaries.length, 2)
  assert.equal(calls.summaries[1].tag, 'q_450')
})

test('ongoing-cards 服务：SGP 失败时 LCU 回退在本地按 queueId 过滤训练/自定义队列', async () => {
  const lcuMatches = {
    games: {
      games: [
        { gameId: 11, queueId: 3140, gameMode: 'PRACTICETOOL', gameCreation: 1000, gameDuration: 100, participants: [{ participantId: 1, championId: 1, stats: { kills: 0, deaths: 0, assists: 0, win: false } }], participantIdentities: [{ participantId: 1, player: { puuid: 'me', gameName: '我', tagLine: '1' } }] },
        { gameId: 12, queueId: 2400, gameMode: 'KIWI', gameCreation: 2000, gameDuration: 800, participants: [{ participantId: 1, championId: 103, stats: { kills: 9, deaths: 5, assists: 6, win: true } }], participantIdentities: [{ participantId: 1, player: { puuid: 'me', gameName: '我', tagLine: '1' } }] },
      ],
    },
  }
  const { svc } = makeServiceWithMocks({
    fetchSummaries: async () => { throw new Error('SGP down') },
    lcuMatches,
  })
  const res = await svc.loadCards({ puuids: ['me'], queueId: 2400 })
  const entry = res.players.me
  assert.equal(entry.ok, true)
  assert.equal(entry.source, 'lcu')
  assert.deepEqual(entry.games.map((g) => g.queueId), [2400], 'LCU 回退绝不混入 3140 训练模式')
  assert.equal(entry.games[0].kills, 9)
})

test('normalizeRankedQueueEntry 与纯前端卡片辅助函数', async () => {
  assert.equal(normalizeRankedQueueEntry({ tier: 'EMERALD', division: 'III', leaguePoints: 86 }).text, '翡翠 III 86')
  assert.equal(normalizeRankedQueueEntry({ tier: 'UNRANKED' }), null)
  assert.equal(normalizeRankedQueueEntry({ tier: 'CHALLENGER', division: 'NA', leaguePoints: 500 }).text, '王者 500')

  const lib = loadLib('src/lib/akariPlayerCard.js')
  const analysis = {
    count: 47,
    winLoss: { all: { count: 47, winRate: 0.57, wins: 27, losses: 20, winningStreak: 3, losingStreak: 0 } },
    summary: { avgSoloKills: 0.702, avgVisionScore: 0, avgKillDamageEfficiency: 1.4 },
  }
  const tags = lib.buildCardTags({ analysis, isSelf: true, squadLetter: 'A', privacy: 'PUBLIC' })
  assert.deepEqual(tags.map((t) => t.text), ['自己', '小队 A', '3 连胜', '0.7 单杀', '视野分 0', 'K 头'])
  assert.equal(lib.buildCardTags({ analysis, privacy: 'PRIVATE' }).some((t) => t.text === '生涯隐藏'), true)

  // KDA IQR：不足 5 人不判离群，超过 5 人正常识别极高 KDA
  assert.deepEqual(lib.kdaOutliersOf({ a: { analysis: { summary: { avgKda: 99 } } } }), {})
  const outliers = lib.kdaOutliersOf({
    a: { analysis: { summary: { avgKda: 2 } } },
    b: { analysis: { summary: { avgKda: 2.2 } } },
    c: { analysis: { summary: { avgKda: 2.4 } } },
    d: { analysis: { summary: { avgKda: 2.6 } } },
    e: { analysis: { summary: { avgKda: 2.8 } } },
    f: { analysis: { summary: { avgKda: 9 } } },
  })
  assert.equal(outliers.f, 'over')

  const match = lib.matchRowView({ queueId: 2400, creation: Date.UTC(2026, 11, 24, 9, 9), kills: 0, deaths: 0, assists: 0, winResult: 'remake' }, { 2400: { name: '海克斯大乱斗' } })
  assert.equal(match.modeName, '海克斯大乱斗')
  assert.equal(match.resultText, '重')
  assert.equal(match.theme, 'neutral')
})
