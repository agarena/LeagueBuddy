'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const Module = require('node:module')
const { buildSync } = require('esbuild')

const ROOT = path.resolve(__dirname, '..')

function loadEsm(relativePath) {
  const full = path.join(ROOT, relativePath)
  const out = buildSync({
    entryPoints: [full],
    bundle: true,
    format: 'cjs',
    platform: 'node',
    target: 'node18',
    write: false,
    logLevel: 'silent'
  })
  const mod = new Module(full, module)
  mod.filename = full
  mod.paths = Module._nodeModulePaths(path.dirname(full))
  mod._compile(out.outputFiles[0].text, full)
  return mod.exports
}

const { buildRolling, buildTime, buildChampions, buildTeammates, buildDashboard, MODE_META, MODE_KEYS } = loadEsm('src/lib/matchDeck.js')

function game(i, win, extra = {}) {
  return { gameId: i, creation: 1_700_000_000_000 + i * 60_000, win, championId: 1000 + (i % 3), kills: 5, deaths: 2, assists: 8, killParticipation: 0.6, damageShare: 0.25, ...extra }
}

test('模式定义覆盖四个模式且显示完整中文名', () => {
  assert.deepEqual(MODE_KEYS, ['normal', 'solo', 'flex', 'aram'])
  assert.equal(MODE_META.solo.label, '单排/双排')
  assert.equal(MODE_META.flex.label, '灵活组排')
  assert.equal(MODE_META.normal.label, '匹配')
  assert.equal(MODE_META.aram.label, '大乱斗')
})

test('M2 走势：20 场以下用点阵，20–59 场滚 10，60 场以上滚 20', () => {
  const short = buildRolling(Array.from({ length: 13 }, (_, i) => game(i, i % 2 === 0)), 0.5)
  assert.equal(short.mode, 'dots')
  assert.equal(short.dots.length, 13)
  assert.equal(short.dots[0].win, true, '点阵按旧到新排列')

  const mid = buildRolling(Array.from({ length: 30 }, (_, i) => game(i, i % 2 === 0)), 0.5)
  assert.equal(mid.mode, 'line')
  assert.equal(mid.windowSize, 10)
  assert.equal(mid.points.length, 21)

  const long = buildRolling(Array.from({ length: 65 }, (_, i) => game(i, i % 3 === 0)), 0.5)
  assert.equal(long.mode, 'line')
  assert.equal(long.windowSize, 20)
  assert.equal(long.points.length, 41)
  assert.ok(long.points.every((point) => point.games === 20 && point.wins + point.losses === 20))
})

function grid(cells) {
  return {
    timeGrid: {
      timeBuckets: [
        { index: 0, label: '00:00-06:00', startHour: 0, endHour: 6 },
        { index: 1, label: '06:00-12:00', startHour: 6, endHour: 12 },
        { index: 2, label: '12:00-18:00', startHour: 12, endHour: 18 },
        { index: 3, label: '18:00-24:00', startHour: 18, endHour: 24 }
      ],
      weekdays: Array.from({ length: 7 }, (_, index) => ({ index, label: `周${index}` })),
      cells
    }
  }
}

test('M3 时段：00–06 无对局时不出现，列数随活跃时段自适应', () => {
  const cells = []
  for (let weekday = 0; weekday < 7; weekday += 1) {
    for (let timeBucket = 0; timeBucket < 4; timeBucket += 1) {
      const games = timeBucket === 0 ? 0 : (weekday === 5 && timeBucket === 3 ? 25 : (timeBucket === 3 ? 4 : 2))
      cells.push({ weekday, timeBucket, label: '', games, wins: games ? Math.ceil(games * 0.5) : 0, losses: 0, winRate: 0 })
    }
  }
  const time = buildTime(grid(cells), 74, 0.5)
  assert.deepEqual(time.activeBuckets.map((bucket) => bucket.index), [1, 2, 3])
  assert.equal(time.columns, 3)
  assert.equal(time.matrix.every((row) => row.cells.length === 3), true)
  assert.equal(time.activeBuckets.some((bucket) => bucket.label.includes('00:00')), false)
})

test('M4 英雄池：低样本英雄不参与胜率排序并统计长尾', () => {
  const champions = buildChampions([
    { championId: 1, games: 1, wins: 1, winRate: 1, kda: 9 },
    { championId: 2, games: 12, wins: 8, winRate: 8 / 12, kda: 3.2 },
    { championId: 3, games: 4, wins: 4, winRate: 1, kda: 5 }
  ], { champions: { 1: { name: '一场英雄' }, 2: { name: '主力英雄' }, 3: { name: '四场英雄' } } }, 17, 0.5)
  assert.deepEqual(champions.qualified.map((row) => row.championId), [2])
  assert.equal(champions.unqualifiedCount, 2)
  assert.equal(champions.unqualifiedGames, 5)
  assert.ok(champions.top5Share > 0.7)
  assert.match(champions.qualified[0].name, /主力英雄/)
})

test('M5 常驻队友：全部合格者都保留，不截断为前 4，并保留标签与样本状态', () => {
  const rows = Array.from({ length: 6 }, (_, index) => ({
    puuid: `p${index}`,
    name: `队友${index}`,
    duoGames: 10 - index,
    duoWins: 5,
    duoWinRate: 0.5,
    soloGames: 10,
    soloWins: 5,
    soloWinRate: 0.5,
    delta: 0,
    label: index === 0 ? '内鬼' : index === 1 ? '混子' : null,
    sampleState: index === 5 ? 'insufficient' : 'ready',
    sampleLabel: ''
  }))
  const built = buildTeammates({ teammates: rows, excludedCount: 12, minDuoGames: 5, window: { count: 100 } }, 0.5)
  assert.equal(built.qualifiedCount, 6)
  assert.equal(built.all.length, 6)
  assert.equal(built.excludedCount, 12)
  assert.equal(built.all[0].label, '内鬼')
  assert.equal(built.all[1].label, '混子')
  assert.equal(built.all[5].sampleLabel, '单排样本不足')
  assert.equal(built.all.length > 4, true)
})

test('大盘聚合：窗口、汇总与全部常驻队友共同生成', () => {
  const games = Array.from({ length: 25 }, (_, i) => game(i, i % 2 === 0))
  const stats = {
    mode: 'solo',
    puuid: 'me',
    window: { count: 25, limit: 1000, start: games[24].creation, end: games[0].creation },
    summary: { games: 25, wins: 13, losses: 12, winRate: 13 / 25 },
    champions: [{ championId: 1000, games: 9, wins: 5, winRate: 5 / 9, kda: 2 }],
    timeGrid: grid([]).timeGrid,
    modeOverview: { solo: { games: 25 } }
  }
  const dash = buildDashboard({
    stats,
    gamesDoc: { games },
    teammatesView: { teammates: [{ puuid: 'a', name: '甲', duoGames: 6, duoWins: 3, duoWinRate: 0.5, soloGames: 5, soloWins: 2, soloWinRate: 0.4, delta: -0.1, label: null, sampleState: 'ready' }], excludedCount: 0, minDuoGames: 5, window: { count: 25 } },
    assets: null
  })
  assert.equal(dash.total, 25)
  assert.equal(dash.rangeStart, games[24].creation)
  assert.equal(dash.rangeEnd, games[0].creation)
  assert.equal(dash.rolling.windowSize, 10)
  assert.equal(dash.teammates.all.length, 1)
  assert.ok(Math.abs(dash.teammates.all[0].duoDelta + 0.02) < 1e-9)
  assert.equal(dash.sampleLevel.label, '可参考')
})
