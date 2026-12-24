'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')
const { buildSync } = require('esbuild')

const ROOT = path.resolve(__dirname, '..')

function loadBundled(relativePath) {
  const filename = path.join(ROOT, relativePath)
  const out = buildSync({ entryPoints: [filename], bundle: true, format: 'cjs', platform: 'node', target: 'node18', loader: { '.css': 'empty' }, write: false, logLevel: 'silent' })
  const loaded = new Module(filename, module)
  loaded.filename = filename
  loaded.paths = Module._nodeModulePaths(path.dirname(filename))
  loaded._compile(out.outputFiles[0].text, filename)
  return loaded.exports
}

const {
  cardFromStats,
  cardFromLiveHistory,
  currentTimeSlot,
  streakOf,
  teamSummaryOf,
  timeSlotOf,
  wrClass,
  shanghaiHour,
} = loadBundled('src/lib/playerCardStats.js')

const atHour = (hour) => Date.UTC(2026, 11, 24, hour - 8, 10, 0) // 北京时间 2026-12-24 hour:10

test('时段按北京时间每 6 小时一段', () => {
  assert.equal(shanghaiHour(atHour(0)), 0)
  assert.equal(shanghaiHour(atHour(23)), 23)
  assert.equal(timeSlotOf(atHour(13)).label, '12:00–18:00')
  assert.equal(timeSlotOf(atHour(6)).startHour, 6)
  assert.equal(timeSlotOf(atHour(5)).startHour, 0)
  assert.equal(currentTimeSlot(atHour(20)).startHour, 18)
})

test('胜率配色阈值', () => {
  assert.equal(wrClass(null), 'wr-na')
  assert.equal(wrClass(55), 'wr-pos')
  assert.equal(wrClass(50), 'wr-mid')
  assert.equal(wrClass(44.9), 'wr-neg')
})

test('当前连胜连跪从最近一场起数', () => {
  assert.deepEqual(streakOf([]), null)
  assert.deepEqual(streakOf([{ win: true }, { win: true }, { win: false }]), { win: true, n: 2 })
  assert.deepEqual(streakOf([{ win: false }, { win: false }, { win: false }, { win: true }]), { win: false, n: 3 })
})

test('统计接口的返回整理成战绩卡：总胜率、时段、分路、英雄、近期 20 场', () => {
  const recentGames = Array.from({ length: 30 }, (_, i) => ({
    gameId: i, creation: atHour(14) - i * 36e5, queueId: 440, championId: 100 + (i % 3), position: i % 2 ? 'MIDDLE' : 'JUNGLE',
    kills: 3, deaths: 2, assists: 4, win: i < 12, soloKills: i, visionScore: i * 2
  }))
  const stats = {
    mode: 'flex',
    summary: { games: 300, wins: 165, winRate: 0.55 },
    overview: { avgKda: 3.25 },
    champions: [{ championId: 101, games: 80, wins: 44, winRate: 0.55 }, { championId: 102, games: 40, wins: 20, winRate: 0.5 }],
    lanes: [{ position: 'MIDDLE', games: 200, wins: 110, winRate: 0.55 }, { position: 'JUNGLE', games: 100, wins: 40, winRate: 0.4 }],
    timeGrid: { cells: [{ weekday: 0, timeBucket: 2, games: 10, wins: 7 }, { weekday: 3, timeBucket: 2, games: 10, wins: 3 }, { weekday: 0, timeBucket: 1, games: 50, wins: 50 }] },
    recentGames
  }
  const card = cardFromStats(stats, { mode: 'flex', now: atHour(15) })
  assert.equal(card.total.games, 300)
  assert.equal(card.total.winRate, 55)
  assert.equal(card.kda, 3.25)
  assert.equal(card.recent.games, 20, '近期胜率取最近 20 场')
  assert.equal(card.recent.winRate, 60)
  assert.equal(card.timeSlot.games, 20, '时段统计覆盖整个统计窗口，不只最近 50 场')
  assert.equal(card.timeSlot.winRate, 50)
  assert.equal(card.timeSlot.label, '12:00–18:00')
  assert.deepEqual(card.lanes.map((l) => [l.label, l.games, l.winRate]), [['中路', 200, 55], ['打野', 100, 40]])
  assert.deepEqual(card.champs.map((c) => c.championId), [101, 102])
  assert.equal(card.recentGames.length, 8, '战绩卡最多带 8 场明细')
  assert.deepEqual(card.streak, { win: true, n: 12 }, '连胜按最近 20 场算，不受卡片展示行数限制')
  assert.equal(card.avgSoloKills, 3.5)
  assert.equal(card.avgVisionScore, 7)
  assert.equal(card.lastChampionId, 100)
  assert.equal(card.scope, 'mode')
})

test('当前模式没有记录时切到全部模式：优先用单独加载的全部模式数据', () => {
  const modeStats = { mode: 'flex', summary: { games: 0, wins: 0, winRate: 0 }, recentGames: [], champions: [] }
  const allStats = { mode: 'all', summary: { games: 15, wins: 9, winRate: 0.6 }, overview: { avgKda: 2.5 }, recentGames: [{ gameId: 1, creation: 1, queueId: 430, championId: 5, position: 'TOP', kills: 1, deaths: 1, assists: 1, win: true }], champions: [] }
  const modeCard = cardFromStats(modeStats, { mode: 'flex' })
  assert.equal(modeCard.hasData, false)
  const allCard = cardFromStats(modeStats, { mode: 'flex', scope: 'all', allStats })
  assert.equal(allCard.scope, 'all')
  assert.equal(allCard.total.games, 15)
  assert.equal(allCard.total.winRate, 60)
  assert.equal(allCard.hasData, true)
})

test('没有全部模式数据时用接口自带的各模式汇总兜底，不拿当前模式冒充', () => {
  const stats = {
    mode: 'flex',
    summary: { games: 0, wins: 0, winRate: 0 },
    modeOverview: { flex: { games: 0, wins: 0 }, solo: { games: 10, wins: 4 } },
    recentGames: [],
    recentGamesAll: [{ gameId: 2, creation: atHour(3), queueId: 420, championId: 9, position: 'BOTTOM', kills: 2, deaths: 3, assists: 5, win: false }],
    champions: [{ championId: 77, games: 9, wins: 9, winRate: 1 }]
  }
  const card = cardFromStats(stats, { mode: 'flex', scope: 'all', now: atHour(4) })
  assert.equal(card.total.games, 10, '总场次来自各模式汇总')
  assert.equal(card.total.winRate, 40)
  assert.deepEqual(card.champs.map((c) => c.championId), [9], '英雄只从全部模式的对局里算，不带当前模式的英雄')
  assert.equal(card.timeSlot.games, 1, '没有时段表时只按已有的对局算')
})

test('局内实时接口的近期战绩整理成战绩卡：样本只有这份列表', () => {
  const recent = [
    { creation: 300, queueId: 450, championId: 1, position: 'UTILITY', kills: 1, deaths: 2, assists: 9, win: true },
    { creation: 200, queueId: 450, championId: 2, position: 'UTILITY', kills: 0, deaths: 5, assists: 3, win: false },
    { creation: 100, queueId: 420, championId: 3, position: 'TOP', kills: 9, deaths: 0, assists: 2, win: true }
  ]
  const card = cardFromLiveHistory({ recent, count: 3, winRate: 2 / 3, avgKda: 3, champions: [{ championId: 1, games: 1, wins: 1, winRate: 1 }] }, { mode: 'aram', now: 500 })
  assert.equal(card.scope, 'mode')
  assert.equal(card.total.games, 2, '按当前模式过滤')
  assert.equal(card.recentGames.length, 2)
  assert.equal(card.lanes[0].label, '辅助')
  assert.equal(card.lanes[0].winRate, 50)
  assert.equal(card.kda, 13 / 7, '过滤后 KDA 按过滤后的对局重算')
  assert.equal(card.sampleLimited, true)
  assert.equal(card.avgSoloKills, null, '这份来源没有单杀数据时留空')
  const none = cardFromLiveHistory({ recent: [], count: 0 }, { mode: 'flex' })
  assert.equal(none.hasData, false)
  assert.equal(cardFromLiveHistory(null), null)
})

test('队伍汇总按场数加权', () => {
  const summary = teamSummaryOf([
    { total: { games: 10, winRate: 60 }, kda: 2 },
    { total: { games: 30, winRate: 40 }, kda: 4 },
    null
  ])
  assert.equal(summary.winRate, 45)
  assert.equal(summary.kda, 3)
  assert.deepEqual(teamSummaryOf([]), { winRate: null, kda: null })
})
