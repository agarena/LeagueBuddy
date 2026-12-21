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

test('两视图切换组件渲染两个页签与滑块索引', () => {
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const Switcher = loadBundled('src/components/match/MatchViewSwitcher.jsx').default
  const html = renderToStaticMarkup(React.createElement(Switcher, { value: 'archive', autoSync: { stage: 'auto-sync-done', result: { added: 1 } } }))
  for (const text of ['战绩指挥台', '详细战绩', 'rd-viewsw-thumb', '--rd-view-index:1', 'role="tablist"', '对局已结束，战绩已自动刷新']) {
    assert.ok(html.includes(text), `missing ${text}`)
  }
  assert.equal(html.includes('当前对局'), false, '当前对局已并入对局胶囊')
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
