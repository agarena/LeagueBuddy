'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const Module = require('node:module')
const { transformSync } = require('esbuild')

function loadSource(relativePath) {
  const filename = path.join(__dirname, '..', relativePath)
  const { code } = transformSync(fs.readFileSync(filename, 'utf8'), { loader: 'js', format: 'cjs', target: 'node18' })
  const loaded = new Module(filename, module)
  loaded.filename = filename
  loaded.paths = Module._nodeModulePaths(path.dirname(filename))
  loaded._compile(code, filename)
  return loaded.exports
}

test('历史投降率：只统计有效对局里的己方投降场次', () => {
  const { surrenderRateFromStats } = loadSource('src/lib/surrenderVotes.js')
  const r = surrenderRateFromStats({
    recentGames: [
      { result: 'loss', isSurrender: true },
      { result: 'loss', isSurrender: false },
      { result: 'win', isSurrender: false },
      { result: 'remake', isSurrender: true },
      { result: 'abort', isSurrender: true },
      { result: 'loss', isSurrender: true },
    ],
  })
  assert.deepEqual(r, { games: 4, surrenders: 2, rate: 0.5 })
  assert.deepEqual(surrenderRateFromStats(null), { games: 0, surrenders: 0, rate: null })
})

test('谁没投降：按历史投降率从低到高，最低的 5-N 人标未投降，其余 N 人标同意', () => {
  const { computeSurrenderMarks } = loadSource('src/lib/surrenderVotes.js')
  const players = [
    { puuid: 'a', rate: 0.5 },
    { puuid: 'b', rate: 0.1 },
    { puuid: 'c', rate: 0.3 },
    { puuid: 'd', rate: 0.2 },
    { puuid: 'e', rate: 0.4 },
  ]
  const n2 = computeSurrenderMarks(players, 2)
  assert.deepEqual(n2.map((p) => p.puuid), ['b', 'd', 'c', 'e', 'a'])
  assert.deepEqual(n2.map((p) => p.marked), ['not_surrender', 'not_surrender', 'not_surrender', 'agree', 'agree'])
  const n5 = computeSurrenderMarks(players, 5)
  assert.ok(n5.every((p) => p.marked === 'agree'))
  const n0 = computeSurrenderMarks(players, 0)
  assert.ok(n0.every((p) => p.marked === 'not_surrender'))
  const unset = computeSurrenderMarks(players, null)
  assert.ok(unset.every((p) => p.marked === ''))
  assert.deepEqual(unset.map((p) => p.puuid), ['b', 'd', 'c', 'e', 'a'])
  // 没有历史数据的玩家排在有数据的后面（不优先判为未投降）
  const withNull = computeSurrenderMarks([
    { puuid: 'x', rate: null },
    { puuid: 'y', rate: 0.2 },
  ], 1)
  assert.deepEqual(withNull.map((p) => [p.puuid, p.marked]), [['y', 'not_surrender'], ['x', 'agree']])
})

test('投降投票记录存储：按本局标识保存并读回', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lb-surrender-votes-'))
  const store = require('../core/surrender-votes')
  store.configure({ dataDir: dir })
  const saved = store.saveRecord('match-1', {
    agreedCount: 2,
    source: 'manual',
    players: [{ puuid: 'p1', name: '甲', championId: 103, rate: 0.1, games: 50, surrenders: 5, marked: 'not_surrender' }],
  })
  assert.equal(saved.agreedCount, 2)
  assert.equal(saved.players[0].marked, 'not_surrender')
  const loaded = store.getRecord('match-1')
  assert.equal(loaded.players[0].name, '甲')
  assert.equal(loaded.players[0].rate, 0.1)
  assert.equal(store.getRecord('missing'), null)
  assert.throws(() => store.saveRecord('', {}), /缺少本局标识/)
})

test('对局中页面接入：谁没投降面板与本地记录 IPC', () => {
  const root = path.join(__dirname, '..')
  const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')
  const screen = read('src/client/game/IngameScreen.jsx')
  for (const text of ['谁没投降', 'computeSurrenderMarks', 'surrenderVotesLoad', 'surrenderVotesSave', '未投降', '投降率']) {
    assert.ok(screen.includes(text), `IngameScreen missing ${text}`)
  }
  assert.ok(read('electron/main.js').includes('surrenderVotes:save'))
  assert.ok(read('electron/preload.js').includes('surrenderVotesSave'))
})
