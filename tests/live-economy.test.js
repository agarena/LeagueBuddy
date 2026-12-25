'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const economy = require('../core/in-game/live-economy')

test('经济估值：装备按商店价累计，等级按英雄成长属性折算', () => {
  assert.equal(economy.itemGoldValue(1001, 1), 300)
  assert.equal(economy.itemGoldValue(1001, 2), 600)
  assert.equal(economy.itemGoldValue(999999, 1), 0)
  const lv2 = economy.levelGoldValue(103, 2)
  const lv18 = economy.levelGoldValue(103, 18)
  assert.ok(lv2 > 400 && lv2 < 600, `lv2=${lv2}`)
  assert.ok(lv18 > lv2 * 15, `lv18=${lv18}`)
  assert.equal(economy.levelGoldValue(103, 1), 0)
  // 没有成长数据的英雄用全英雄平均折算
  assert.ok(economy.levelGoldValue(99999, 2) > 300)
})

test('live 经济数据：解析全部 10 人装备/等级并合并到阵容算队伍差值', () => {
  const raw = {
    allPlayers: [
      {
        puuid: 'p-self',
        summonerName: '甲',
        team: 'ORDER',
        rawChampionName: 'Ahri',
        level: 8,
        isDead: false,
        scores: { kills: 4, deaths: 1, assists: 7 },
        items: [{ itemID: 1001, count: 1, slot: 0 }, { itemID: 3153, count: 1, slot: 1 }],
      },
      {
        puuid: 'p-foe',
        summonerName: '乙',
        team: 'CHAOS',
        rawChampionName: 'Ahri',
        level: 6,
        isDead: true,
        respawnTimer: 12,
        items: [{ itemID: 1001, count: 1, slot: 0 }],
      },
    ],
  }
  const players = [
    { puuid: 'p-self', teamKey: 'TEAM-100', championId: 103, name: '甲', displayName: '甲' },
    { puuid: 'p-foe', teamKey: 'TEAM-200', championId: 103, name: '乙', displayName: '乙' },
  ]
  const teams = [
    { key: 'TEAM-100', side: 'ally', players: [players[0]] },
    { key: 'TEAM-200', side: 'enemy', players: [players[1]] },
  ]
  const result = economy.attachLiveEconomy(players, teams, raw)
  assert.ok(result)
  assert.equal(result.matched, 2)
  assert.ok(players[0].economy.totalValue > players[1].economy.totalValue)
  assert.equal(players[0].economy.items.length, 2)
  assert.equal(players[1].economy.dead, true)
  assert.equal(players[1].respawnTimer, 12)
  assert.deepEqual(players[0].liveKda, { kills: 4, deaths: 1, assists: 7 })
  assert.equal(players[1].liveKda, undefined, '没有 scores 的玩家不编本局 KDA')
  assert.equal(result.summary.available, true)
  assert.equal(result.summary.allyValue, players[0].economy.totalValue)
  assert.equal(result.summary.enemyValue, players[1].economy.totalValue)
  assert.equal(result.summary.diff, players[0].economy.totalValue - players[1].economy.totalValue)
  assert.ok(teams[0].economy && teams[1].economy)
})

test('对局中接入：getLiveGame 合并 live 经济，对局页面显示经济估值差', () => {
  const root = path.join(__dirname, '..')
  const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')
  const live = read('core/matches/live.js')
  assert.ok(live.includes('attachLiveEconomy'))
  assert.ok(live.includes('fetchLiveGameData'))
  assert.ok(live.includes('economy,'))
  const screen = read('src/client/game/IngameScreen.jsx')
  for (const text of ['formatGold', 'lb-econ-summary', '经济估值差', 'economy.totalValue', 'valueTitle']) {
    assert.ok(screen.includes(text), `IngameScreen missing ${text}`)
  }
  const data = JSON.parse(read('data/champion-growth.json'))
  assert.ok(Object.keys(data.champions).length > 150)
  assert.ok(data.fallbackGoldPerLevel > 300)
})
