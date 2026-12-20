'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const Module = require('node:module')
const { buildSync } = require('esbuild')

function loadBundled(relativePath) {
  const filename = path.join(__dirname, '..', relativePath)
  const out = buildSync({ entryPoints: [filename], bundle: true, format: 'cjs', platform: 'node', target: 'node18', jsx: 'automatic', write: false, logLevel: 'silent' })
  const loaded = new Module(filename, module)
  loaded.filename = filename
  loaded.paths = Module._nodeModulePaths(path.dirname(filename))
  loaded._compile(out.outputFiles[0].text, filename)
  return loaded.exports
}

test('当前对局文案：阶段标题、空态、玩家名与时间格式', () => {
  const live = loadBundled('src/lib/liveGame.js')
  assert.equal(live.liveStageLabel({ stage: 'champ-select', phase: 'ChampSelect' }), '英雄选择中')
  assert.equal(live.liveStageLabel({ stage: 'in-game', phase: 'GameStart' }), '对局即将开始')
  assert.equal(live.liveStageLabel({ stage: 'in-game', phase: 'WaitingForStats' }), '对局结算中')
  assert.equal(live.liveStageLabel({ stage: 'in-game', phase: 'InProgress' }), '对局进行中')
  assert.equal(live.liveStageLabel({ stage: 'lobby', phase: 'Matchmaking' }), '正在匹配中')
  assert.equal(live.liveStageTone({ stage: 'in-game' }), 'live')
  assert.equal(live.liveEmptyCopy({ stage: 'disconnected' }).title, '客户端未连接')
  assert.match(live.liveEmptyCopy({ stage: 'idle' }).title, /当前没有进行中的对局/)
  assert.equal(live.playerDisplayName({ hidden: true }), '隐藏玩家')
  assert.equal(live.playerDisplayName({ gameName: '甲', tagLine: '0001' }), '甲#0001')
  assert.match(live.formatClockTime(new Date(2026, 11, 19, 9, 5, 7).getTime()), /^09:05:07$/)
  assert.match(live.historyCountLabel({ count: 0, error: 'x' }), /无法加载/)
  assert.match(live.historyCountLabel({ count: 10, wins: 6, losses: 4 }), /10 场[\s\S]*6 胜 4 负/)
})

test('当前对局数据映射：段位行、常用英雄、近期对局与分路文本', () => {
  const live = loadBundled('src/lib/liveGame.js')
  const assets = {
    champions: {
      103: { name: '九尾妖狐', icon: 'icon-103' },
      12: { name: '牛头酋长', icon: 'icon-12' },
    },
  }
  const rows = live.playerRankRows({ ranked: { solo: { text: '黄金 II 46', tier: 'GOLD' }, flex: null } })
  assert.deepEqual(rows.map((row) => [row.key, row.text, row.empty]), [['solo', '黄金 II 46', false], ['flex', '未定级', true]])

  const history = {
    count: 3,
    wins: 2,
    losses: 1,
    winRate: 2 / 3,
    avgKda: 3.2,
    champions: [
      { championId: 103, games: 2, wins: 2, winRate: 1 },
      { championId: 12, games: 1, wins: 0, winRate: 0 },
    ],
    recent: [
      { gameId: 1, creation: Date.now() - 1000, championId: 103, queueId: 420, kills: 4, deaths: 2, assists: 6, win: true, result: 'win', position: 'MIDDLE' },
      { gameId: 2, creation: Date.now() - 2000, championId: 12, queueId: 450, kills: 1, deaths: 5, assists: 8, win: false, result: 'loss', position: 'UTILITY' },
    ],
    mainPosition: 'MIDDLE',
  }
  const champs = live.historyChampions(history, assets, 5)
  assert.equal(champs[0].name, '九尾妖狐')
  assert.equal(champs[0].icon, 'icon-103')
  assert.equal(champs[0].tone, 'up')
  assert.equal(champs[1].tone, 'down')
  const recent = live.recentMatchRows(history, assets, 6)
  assert.equal(recent.length, 2)
  assert.equal(recent[0].resultLabel, '胜')
  assert.equal(recent[0].name, '九尾妖狐')
  assert.equal(recent[0].kdaShort, '4/2/6')
  assert.match(recent[0].queue, /单排/)
  assert.equal(recent[1].resultLabel, '负')
  assert.match(live.playerPositionText({ position: 'MIDDLE' }, history), /本局 中路[\s\S]*常玩 中路/)
})

test('模式标签“全部”汇总四模式场次，模式 meta 含全部', () => {
  const deck = loadBundled('src/lib/matchDeck.js')
  assert.equal(deck.MODE_META.all.label, '全部')
  assert.equal(deck.MODE_META.all.code, 'ALL')
  const overview = { normal: { games: 10 }, solo: { games: 40 }, flex: { games: 5 }, aram: { games: 100 } }
  const all = deck.modeTabSummary(overview, 'all')
  assert.equal(all.games, 155)
  assert.equal(all.level.key, 'ok')
  assert.equal(deck.modeTabSummary(overview, 'flex').games, 5)
  assert.equal(deck.modeTabSummary(overview, 'flex').level.key, 'low')
})

test('自动刷新文案区分开始、完成、跳过与失败', () => {
  const { describeAutoSync } = loadBundled('src/lib/matchStats.js')
  assert.match(describeAutoSync({ stage: 'auto-sync-start' }), /正在自动刷新/)
  assert.match(describeAutoSync({ stage: 'auto-sync-done', result: { added: 2, updated: 1 } }), /新增 2 场[\s\S]*更新 1 场/)
  assert.match(describeAutoSync({ stage: 'auto-sync-skip', skipReason: 'cooldown' }), /跳过重复同步/)
  assert.match(describeAutoSync({ stage: 'auto-sync-skip', skipReason: 'busy' }), /已有同步在进行/)
  assert.match(describeAutoSync({ stage: 'auto-sync-error', error: '网络失败' }), /自动刷新失败：网络失败/)
})

test('三视图切换组件渲染三个页签与滑块索引', () => {
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const Switcher = loadBundled('src/components/match/MatchViewSwitcher.jsx').default
  const html = renderToStaticMarkup(React.createElement(Switcher, { value: 'archive', autoSync: { stage: 'auto-sync-done', result: { added: 1 } } }))
  for (const text of ['战绩指挥台', '详细战绩', '当前对局', 'rd-viewsw-thumb', '--rd-view-index:1', 'role="tablist"', '对局已结束，战绩已自动刷新']) {
    assert.ok(html.includes(text), `missing ${text}`)
  }
  assert.equal((html.match(/rd-viewsw-btn[^"]*is-active/g) || []).length, 1)
  assert.equal((html.match(/rd-mode[^"]*is-active/g) || []).length <= 1, true)
})

test('顶栏模式切换与三视图合并同一行渲染，模式按活跃度排序', () => {
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const Switcher = loadBundled('src/components/match/MatchViewSwitcher.jsx').default
  const html = renderToStaticMarkup(React.createElement(Switcher, {
    value: 'dashboard',
    mode: 'solo',
    modeOrder: ['solo', 'aram', 'normal', 'flex'],
    overview: { solo: { games: 475 }, aram: { games: 442 }, normal: { games: 13 }, flex: { games: 42 } },
  }))
  assert.ok(html.includes('rd-modes'))
  for (const text of ['全部', '单排/双排', '匹配', '大乱斗', '灵活组排', '475', '442', '13', '42']) {
    assert.ok(html.includes(text), `missing ${text}`)
  }
  assert.equal((html.match(/rd-mode[^"]*is-active/g) || []).length, 1)
})

test('当前对局页面使用真实英雄图标链并在窄屏下不横向溢出', () => {
  const live = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'match', 'LiveGamePage.jsx'), 'utf8')
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles', 'deck', 'matches.css'), 'utf8')
  for (const text of ['loadLiveGame', 'onMatchLiveEvent', 'championIconUrl', 'assets', 'rd-live-team-grid', 'rd-live-card', 'rd-live-recent', 'rd-live-art-fallback']) {
    assert.ok(live.includes(text), `LiveGamePage missing ${text}`)
  }
  assert.match(live, /const candidates = useMemo\(\(\) => \{[\s\S]*assets\.champions[\s\S]*championIconUrl\(championId\)/)
  assert.match(live, /aria-hidden="true"[\s\S]*<i \/>/)
  for (const selector of ['.rd-viewsw-thumb', '.rd-mode-thumb', '.rd-live-card', '.rd-live-team-grid', '@media (max-width: 620px)', 'grid-template-columns: minmax(0, 1fr)']) {
    assert.ok(css.includes(selector), `matches.css missing ${selector}`)
  }
})

test('mock 演示接口覆盖全部模式、当前对局实时数据与事件订阅', async () => {
  const { mockApi } = loadBundled('src/mock.js')
  assert.equal(typeof mockApi.matchLive, 'function')
  assert.equal(typeof mockApi.onMatchLiveEvent, 'function')
  assert.equal(typeof mockApi.onMatchAuto, 'function')
  const live = (await mockApi.matchLive()).data
  assert.equal(live.stage, 'in-game')
  assert.equal(live.teams.length, 2)
  assert.equal(live.players.length, 10)
  assert.ok(live.players.every((player) => player.history && Array.isArray(player.history.recent)))
  const allStats = (await mockApi.matchLocal({ mode: 'all', count: 1000 })).data
  assert.equal(allStats.mode, 'all')
  assert.ok(allStats.summary.games > 0)
  const allGames = (await mockApi.matchGames({ mode: 'all', count: 1000 })).data
  assert.equal(allGames.mode, 'all')
  assert.ok(allGames.games.length > 0)
  const allTeammates = (await mockApi.matchTeammates({ mode: 'all' })).data
  assert.equal(allTeammates.mode, 'all')
})

test('当前对局 IPC 与预加载监听已接通', () => {
  const { registerMatchStatsIpc } = require('../electron/match-stats-ipc')
  const channels = []
  registerMatchStatsIpc((channel) => channels.push(channel))
  assert.ok(channels.includes('matches:live'))
  let exposed
  const context = {
    require: (name) => {
      assert.equal(name, 'electron')
      return {
        contextBridge: { exposeInMainWorld: (_name, api) => { exposed = api } },
        ipcRenderer: { invoke: async () => ({ ok: true }), on() {}, removeListener() {} },
      }
    },
  }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'electron', 'preload.js'), 'utf8'), context)
  assert.equal(typeof exposed.matchLive, 'function')
  assert.equal(typeof exposed.onMatchLiveEvent, 'function')
  assert.equal(typeof exposed.onMatchAuto, 'function')
  const main = fs.readFileSync(path.join(__dirname, '..', 'electron', 'main.js'), 'utf8')
  assert.match(main, /createLiveBridge/)
  assert.match(main, /startLiveBridge\(\)/)
  assert.match(main, /liveBridge\?\.stop\(\)/)
})
