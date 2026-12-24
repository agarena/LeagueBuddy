'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const { buildSync } = require('esbuild')

const ROOT = path.resolve(__dirname, '..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')

function loadBundled(relativePath) {
  const filename = path.join(ROOT, relativePath)
  const out = buildSync({ entryPoints: [filename], bundle: true, format: 'cjs', platform: 'node', target: 'node18', jsx: 'automatic', loader: { '.css': 'empty' }, external: ['react', 'react-dom'], write: false, logLevel: 'silent' })
  const loaded = new Module(filename, module)
  loaded.filename = filename
  loaded.paths = Module._nodeModulePaths(path.dirname(filename))
  loaded._compile(out.outputFiles[0].text, filename)
  return loaded.exports
}

test('共用战绩卡：近期对局行数上限按档位与可用高度自适应', () => {
  const mod = loadBundled('src/client/PlayerStatsCard.jsx')
  assert.equal(mod.recentRowCapFor(1440, 900), 5, '1440 宽最多 5 行')
  assert.equal(mod.recentRowCapFor(1920, 1080), 6, '1920 宽最多 6 行')
  assert.equal(mod.recentRowCapFor(2539, 1199), 8, '大屏可用高度 >=1100 放开到 8 行')
  assert.equal(mod.recentRowLimitFor(132, 5), 5)
  assert.equal(mod.recentRowLimitFor(172, 6), 6)
  assert.equal(mod.recentRowLimitFor(231, 8), 8)
  assert.equal(mod.recentRowLimitFor(20, 8), 1, '高度再小也至少显示 1 行')
  assert.equal(mod.recentRowLimitFor(999, 8), 8, '上限不超过 8 行')
})

test('共用战绩卡：无记录显示占位，有记录显示胜率 / KDA / 小队色条与近期对局', () => {
  const mod = loadBundled('src/client/PlayerStatsCard.jsx')
  const Card = mod.default
  const empty = renderToStaticMarkup(React.createElement(Card, { card: null, name: '测试#1', showName: true, roleLabel: '中单' }))
  assert.ok(empty.includes('d-tcard'))
  assert.ok(empty.includes('暂无记录'), '没有战绩时如实显示暂无记录')
  assert.ok(empty.includes('中单'))

  const hidden = renderToStaticMarkup(React.createElement(mod.HiddenPlayerCard, { index: 0 }))
  assert.ok(hidden.includes('未公开') && hidden.includes('进入游戏后可见'))

  const card = {
    hasData: true,
    kda: 3.25,
    recent: { games: 20, winRate: 55 },
    total: { games: 100, winRate: 60 },
    timeSlot: { games: 8, winRate: 50, label: '12:00–18:00' },
    lanes: [],
    champs: [],
    streak: { win: true, n: 3 },
    avgSoloKills: 1.2,
    avgVisionScore: 28,
    recentGames: [
      { gameId: 1, creation: Date.now(), queueId: 420, championId: 86, kills: 5, deaths: 2, assists: 9, win: true },
    ],
  }
  const html = renderToStaticMarkup(React.createElement(Card, {
    card,
    name: '午夜狐狸#5211',
    showName: true,
    roleLabel: '上单',
    isSelf: true,
    squad: { letter: 'A', cls: 'sq-a', inferred: false, label: '小队 A' },
    modeLabel: '全部模式',
  }))
  assert.ok(html.includes('sq-a'), '小队分组带颜色类')
  assert.ok(html.includes('小队 A'))
  assert.ok(html.includes('55%') && html.includes('3.25'), '显示近期胜率与 KDA')
  assert.ok(html.includes('3连胜'), '连胜标签')
  assert.ok(html.includes('暂无记录'), '没有分路 / 英雄数据时显示暂无记录')
})

test('BP 战绩查询：双方战绩板渲染不报错，点卡片走 onOpenStats 且不再使用旧弹窗', () => {
  const StatsTab = loadBundled('src/client/draft/StatsTab.jsx').default
  const source = read('src/client/draft/StatsTab.jsx')
  assert.equal(source.includes('cl-record-modal'), false)
  assert.ok(source.includes('onOpenStats'))
  const champSelect = {
    myTeam: [
      { cellId: 1, puuid: 'p1', roleKey: 'top', isSelf: true, championId: 86 },
      { cellId: 2, puuid: 'p2', roleKey: 'jungle' },
    ],
    theirTeam: Array.from({ length: 5 }, (_, i) => ({ cellId: 6 + i, puuid: '' })),
    localMember: { puuid: 'p1', isSelf: true },
  }
  const players = {
    summaries: {},
    names: {},
    nameOf: (member, index) => (member.puuid === 'p1' ? '测试召唤师#0823' : `队友 ${index + 1}`),
    iconOf: () => 0,
    loading: () => false,
  }
  const html = renderToStaticMarkup(React.createElement(StatsTab, {
    champSelect,
    assets: null,
    players,
    showName: true,
    squads: { p1: { letter: 'A', cls: 'sq-a', inferred: false, label: '小队 A' } },
    onOpenStats: () => {},
    now: Date.now(),
  }))
  assert.ok(html.includes('双方战绩'))
  assert.ok(html.includes('蓝队') && html.includes('红队'))
  assert.ok(html.includes('未公开'))
  assert.ok(html.includes('测试召唤师#0823'))
  assert.ok(html.includes('暂无记录'))
})

test('进入游戏页：渲染不报错，包含历史 / 对局页签、经济估值差、事件提醒与谁没投降', () => {
  const IngameScreen = loadBundled('src/client/game/IngameScreen.jsx').default
  const html = renderToStaticMarkup(React.createElement(IngameScreen, {
    api: null,
    visible: false,
    queue: { name: '排位赛 灵活排位', group: 'sr' },
    snapshot: {
      myTeam: [{ puuid: 'p1', name: '测试召唤师#0823', championId: 86, roleKey: 'top', isSelf: true }],
      theirTeam: [{ puuid: 'p2', name: '敌方玩家#0001', championId: 64, roleKey: 'jungle' }],
    },
    startedAt: 0,
    showName: true,
    assets: null,
    onOpenStats: () => {},
  }))
  for (const text of ['对局进行中', '历史', '对局', '经济估值差', '局内事件提醒', '谁没投降', '同意投降人数', '暂无历史', '测试召唤师#0823']) {
    assert.ok(html.includes(text), `IngameScreen 渲染缺少：${text}`)
  }
  const source = read('src/client/game/IngameScreen.jsx')
  for (const text of ['ig-live-grid', 'PlayerStatsCard', 'surrenderVotesSave', 'computeSurrenderMarks', 'ingameRulesState', 'onOpenStats']) {
    assert.ok(source.includes(text), `IngameScreen 缺少：${text}`)
  }
})

test('大乱斗与局内演示数据：mock 支持 aram 备选池换英雄与局内实时数据', () => {
  const mock = read('src/mock.js')
  for (const text of ["key === 'aram'", 'mockClientChampSelectAram', "type === 'champSelect:benchSwap'", "type === 'champSelect:benchPick'", 'mockIngameRulesStateData', 'ingamePartyState', 'matchTeamSynergy']) {
    assert.ok(mock.includes(text), `mock.js 缺少：${text}`)
  }
  const app = read('src/App.jsx')
  assert.match(app, /tab === 'client' \? null :/, '客户端页占满可用高度，不显示应用底栏')
})
