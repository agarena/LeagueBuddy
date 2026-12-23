'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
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

const assets = { champions: { 103: { name: '阿狸' }, 266: { name: '亚托克斯' }, 14: { name: '塞恩' } } }

function stats(extra = {}) {
  return {
    overview: {
      games: 50,
      wins: 30,
      losses: 20,
      winRate: 0.6,
      avgKda: 3.2,
      avgKp: 0.65,
      avgDamageShare: 0.28,
      avgTakenShare: 0.22,
      avgGoldShare: 0.21,
      avgCsPerMin: 6.4,
      mainPosition: 'MIDDLE',
      mainPositionLabel: '中路',
    },
    champions: [
      { championId: 103, games: 12 },
      { championId: 266, games: 5 },
      { championId: 14, games: 1 },
    ],
    summary: { games: 50, winRate: 0.6, kda: 3.2 },
    ...extra,
  }
}

test('rating 预设：按阿卡丽格式生成默认行（胜率/KDA/主玩英雄/主玩位置）', () => {
  const { buildRatingLines } = loadSource('src/lib/ratingPreset.js')
  const lines = buildRatingLines({
    assets,
    players: [{ puuid: 'p1', gameName: '123', tagLine: '87166', championId: 103, stats: stats() }],
  })
  assert.equal(lines.length, 1)
  assert.equal(lines[0], '阿狸：50场对局，胜率60%，KDA3.20，主玩英雄[阿狸，亚托克斯]，主玩位置[中路]')
})

test('rating 预设：同名英雄回退到玩家名，可切换选项与无战绩文案', () => {
  const { buildRatingLines } = loadSource('src/lib/ratingPreset.js')
  const lines = buildRatingLines({
    assets,
    options: {
      winRate: true,
      kda: false,
      avgSoloKills: false,
      mainChampions: false,
      mainPositions: false,
      avgChampionDamage: true,
      avgKillParticipation: true,
      nameDisplayStrategy: 'preferChampionName',
    },
    players: [
      { puuid: 'p1', gameName: '甲', tagLine: '0001', championId: 103, stats: stats() },
      { puuid: 'p2', gameName: '乙', tagLine: '0002', championId: 103, stats: stats() },
      { puuid: 'p3', gameName: '丙', tagLine: '0003', championId: 266, stats: null },
    ],
  })
  assert.equal(lines[0], '甲#0001：50场对局，胜率60%，伤害28%，参团率65%')
  assert.equal(lines[1], '乙#0002：50场对局，胜率60%，伤害28%，参团率65%')
  assert.equal(lines[2], '亚托克斯：近期没有对局记录')
})

test('选人页自动发送接入：chat:send 支持多行长消息', () => {
  const root = path.join(__dirname, '..')
  const screen = fs.readFileSync(path.join(root, 'src/client/draft/DraftScreen.jsx'), 'utf8')
  assert.ok(screen.includes('buildRatingLines'))
  assert.ok(screen.includes('chat:send'))
  assert.ok(screen.includes('ratingKeyRef'))
  const { planAction } = require('../core/client/room')
  const text = '队友1：50场对局，胜率55%\n队友2：50场对局，胜率50%\n队友3：50场对局，胜率45%\n队友4：50场对局，胜率40%'
  const plan = planAction({ type: 'chat:send', text, chatRoom: 'room-1', summonerId: 1 })
  assert.equal(plan.requests[0].body.body, text)
})
