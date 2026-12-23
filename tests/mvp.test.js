'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { pickTeamAward, isTeamWin, scorePlayer } = require('../core/matches/mvp')

const ROOT = path.resolve(__dirname, '..')

function player(name, stats = {}) {
  return {
    puuid: name,
    gameName: name,
    kills: 2,
    deaths: 4,
    assists: 4,
    killParticipation: 0.4,
    damageDealt: 12000,
    damageTaken: 12000,
    goldEarned: 9000,
    visionScore: 10,
    cs: 120,
    ccSeconds: 5,
    totalHeal: 500,
    doubleKills: 0,
    tripleKills: 0,
    quadraKills: 0,
    pentaKills: 0,
    ...stats,
  }
}

test('MVP/SVP 评分选出每队综合表现最高者，缺失字段也能稳定计算', () => {
  const team = [
    player('top', { kills: 2, deaths: 5, assists: 3, damageDealt: 9000 }),
    player('carry', { kills: 12, deaths: 2, assists: 8, killParticipation: 0.8, damageDealt: 32000, goldEarned: 15000, visionScore: 20, cs: 240, tripleKills: 1 }),
    player('support', { kills: 1, deaths: 4, assists: 14, killParticipation: 0.7, damageDealt: 6000, damageTaken: 16000, visionScore: 35, totalHeal: 3000, ccSeconds: 25 }),
  ]
  const award = pickTeamAward(team, { durationSec: 1800 })
  assert.equal(award.index, 1)
  assert.equal(award.player.puuid, 'carry')
  assert.ok(award.score > scorePlayer(team[2], { kills: 15, damage: 47000, taken: 40000, gold: 30000, vision: 65, cc: 30, heal: 3500, minutes: 30 }))
  assert.equal(pickTeamAward([]), null)
  assert.equal(pickTeamAward(null), null)
  const sparse = pickTeamAward([{ puuid: 'a' }, { puuid: 'b', kills: 3 }], { durationSec: 0 })
  assert.equal(sparse.index, 1)
})

test('胜负判断优先读取队伍成员 win/result，缺失时使用回退值', () => {
  assert.equal(isTeamWin([{ win: true }, { win: false }], false), true)
  assert.equal(isTeamWin([{ result: 'loss' }, { result: 'loss' }], true), false)
  assert.equal(isTeamWin([{}, {}], true), true)
  assert.equal(isTeamWin([{}, {}], false), false)
  assert.equal(isTeamWin([{}, {}], null), null)
})

test('战绩卡片接入 MVP/SVP 徽章与说明', () => {
  const card = fs.readFileSync(path.join(ROOT, 'src', 'components', 'MatchListCard.jsx'), 'utf8')
  assert.match(card, /pickTeamAward\(team, \{ durationSec: row\.durationSec \}\)/)
  assert.match(card, /isMvp \? 'MVP' : 'SVP'/)
  assert.match(card, /mc-award-badge/)
  const panel = fs.readFileSync(path.join(ROOT, 'src', 'components', 'match', 'MatchLogPanel.jsx'), 'utf8')
  assert.match(panel, /MVP\/SVP = 胜方\/败方综合评分最高/)
  const css = fs.readFileSync(path.join(ROOT, 'src', 'styles', 'deck', 'matches.css'), 'utf8')
  assert.match(css, /\.mc-award-badge\.is-mvp/)
  assert.match(css, /\.mc-award-badge\.is-svp/)
})
