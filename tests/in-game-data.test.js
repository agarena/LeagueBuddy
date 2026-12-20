'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { loadItemStats, loadGoldRates, itemScores, scoreGameItems, computeBuildTendency, roundToHundred } = require('../core/in-game/build-tendency')
const { normalizeEntry, selectRoleRows, toTier, getModeData, configure, clearMemory } = require('../core/in-game/opgg-kr')
const { buildSuggestionLines } = require('../core/in-game/suggestion')
const { modeForQueue, summarizeTeammateSample, positionLabel, canonicalPosition } = require('../core/in-game/teammate-sample')

const NAMES = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'champion-names.json'), 'utf8'))

test('Data Dragon Chinese real names are used instead of LCU titles', () => {
  assert.equal(NAMES.names['119'], '德莱文')
  assert.equal(NAMES.names['103'], '阿狸')
  assert.equal(NAMES.names['777'], '永恩')
  assert.equal(NAMES.names['80'], '潘森')
  assert.equal(NAMES.names['50'], '斯维因')
  assert.equal(NAMES.titles['119'], '荣耀行刑官')
})

test('build tendency uses panel stats and base component gold rates', () => {
  const stats = loadItemStats()
  const rates = loadGoldRates()
  assert.equal(rates.ad, 35)
  assert.equal(rates.ap, 20)
  assert.equal(rates.armor, 20)
  assert.equal(rates.mr, 20)
  assert.equal(rates.hp, 8 / 3)
  assert.equal(stats['3089'].ap, 130)
  assert.equal(stats['3031'].ad, 75)
  assert.equal(stats['3068'].armor, 50)
  assert.equal(stats['3068'].hp, 350)
  const hat = itemScores('3089', stats, rates)
  assert.ok(Math.abs(hat.ap - 2600) < 1e-6)
  assert.equal(hat.ad, 0)
  const ie = itemScores('3031', stats, rates)
  assert.equal(ie.ad, 2625)
  const sunfire = itemScores('3068', stats, rates)
  assert.ok(Math.abs(sunfire.tank - (350 * 8 / 3 + 50 * 20)) < 1e-6)
})

test('single item and whole build percentages round to 100', () => {
  const tendency = (items) => computeBuildTendency([items])
  assert.deepEqual(
    { ad: tendency([3116]).ad, ap: tendency([3116]).ap, tank: tendency([3116]).tank },
    { ad: 0, ap: 55, tank: 45 }
  )
  assert.deepEqual(
    { ad: tendency([3157]).ad, ap: tendency([3157]).ap, tank: tendency([3157]).tank },
    { ad: 0, ap: 68, tank: 32 }
  )
  assert.deepEqual(
    { ad: tendency([3078]).ad, ap: tendency([3078]).ap, tank: tendency([3078]).tank },
    { ad: 59, ap: 0, tank: 41 }
  )
  assert.deepEqual(
    { ad: tendency([3124]).ad, ap: tendency([3124]).ap, tank: tendency([3124]).tank },
    { ad: 64, ap: 36, tank: 0 }
  )
  assert.deepEqual(
    { ad: tendency([6333]).ad, ap: tendency([6333]).ap, tank: tendency([6333]).tank },
    { ad: 68, ap: 0, tank: 32 }
  )
  assert.deepEqual(
    { ad: tendency([3053]).ad, ap: tendency([3053]).ap, tank: tendency([3053]).tank },
    { ad: 0, ap: 0, tank: 100 }
  )

  const tankBuild = computeBuildTendency([[3068, 3143, 3065, 3047, 3053, 3078]])
  assert.equal(tankBuild.ad, 12)
  assert.equal(tankBuild.ap, 0)
  assert.equal(tankBuild.tank, 88)
  const mageBuild = computeBuildTendency([[3089, 3020, 6655, 3157, 3116, 3102]])
  assert.equal(mageBuild.ad, 0)
  assert.equal(mageBuild.ap, 78)
  assert.equal(mageBuild.tank, 22)
  assert.equal(mageBuild.ad + mageBuild.ap + mageBuild.tank, 100)
})

test('build tendency ignores empty/trinket/consumable items and averages per-game ratios', () => {
  const customStats = {
    1: { ad: 10, ap: 0, armor: 0, mr: 0, hp: 0, tags: [] },
    2: { ad: 0, ap: 20, armor: 0, mr: 0, hp: 0, tags: [] },
    3: { ad: 0, ap: 0, armor: 15, mr: 0, hp: 0, tags: [] },
    4: { ad: 100, ap: 100, armor: 0, mr: 0, hp: 0, tags: ['Trinket'] },
    5: { ad: 100, ap: 0, armor: 0, mr: 0, hp: 0, tags: ['Consumable'] },
  }
  const opts = { itemStats: customStats, rates: { ad: 35, ap: 20, armor: 20, mr: 20, hp: 8 / 3 } }
  const g1 = scoreGameItems([1, 4, 5, 0, null], opts)
  assert.ok(g1.ad > 0 && g1.ap === 0 && g1.tank === 0, 'trinkets and consumables must not count')
  const result = computeBuildTendency([[1], [2], [3], []], opts)
  assert.equal(result.samples, 3)
  assert.equal(result.ad + result.ap + result.tank, 100)
  assert.equal(result.ad, 34)
  assert.equal(result.ap, 33)
  assert.equal(result.tank, 33)
  const empty = computeBuildTendency([[], [0, null]], opts)
  assert.equal(empty.empty, true)
  assert.equal(empty.samples, 0)
  assert.deepEqual(roundToHundred([0, 0, 0]), [0, 0, 0])
})

function dravenEntry() {
  return normalizeEntry({
    id: 119,
    positions: [
      {
        name: 'ADC',
        stats: { play: 3305, win_rate: 0.491982, role_rate: 0.926289, tier_data: { tier: 5 } },
        counters: [
          { champion_id: 115, play: 42, win: 15 },
          { champion_id: 429, play: 119, win: 50 },
          { champion_id: 15, play: 51, win: 22 },
        ],
      },
      {
        name: 'MID',
        stats: { play: 120, win_rate: 0.45, role_rate: 0.04, tier_data: { tier: 5 } },
        counters: [],
      },
    ],
  })
}

test('OP.GG roles are normalized and thresholded to at most two common roles', () => {
  const entry = dravenEntry()
  assert.equal(entry.positions[0].role, 'ADC')
  assert.equal(entry.positions[0].tier, 'T5')
  const rows = selectRoleRows(entry)
  assert.equal(rows.length, 1, 'small secondary roles must be dropped')
  assert.equal(rows[0].role, 'ADC')

  const yone = normalizeEntry({
    id: 777,
    positions: [
      { name: 'MID', stats: { play: 16555, win_rate: 0.475, role_rate: 0.481, tier_data: { tier: 2 } }, counters: [{ champion_id: 161, play: 500, win: 200 }, { champion_id: 234, play: 400, win: 150 }, { champion_id: 711, play: 300, win: 100 }] },
      { name: 'TOP', stats: { play: 17565, win_rate: 0.503, role_rate: 0.503, tier_data: { tier: 3 } }, counters: [{ champion_id: 17, play: 500, win: 200 }, { champion_id: 164, play: 400, win: 150 }, { champion_id: 62, play: 300, win: 100 }] },
      { name: 'JUNGLE', stats: { play: 800, win_rate: 0.45, role_rate: 0.12, tier_data: { tier: 5 } }, counters: [] },
    ],
  })
  const yoneRows = selectRoleRows(yone)
  assert.deepEqual(yoneRows.map((r) => r.role), ['TOP', 'MID'])
  assert.equal(toTier(1), 'T1')
  assert.equal(toTier('T3'), 'T3')
  assert.equal(toTier(null), '')
})

test('suggestion lines match the agreed chat format and examples', () => {
  assert.deepEqual(
    buildSuggestionLines({ championId: 119, entry: dravenEntry(), names: NAMES }),
    ['德莱文，下路T5，建议选择：吉格斯、卡莉丝塔、希维尔']
  )
  const yone = normalizeEntry({
    id: 777,
    positions: [
      { name: 'TOP', stats: { play: 17565, win_rate: 0.503, role_rate: 0.503, tier_data: { tier: 3 } }, counters: [{ champion_id: 17, play: 500, win: 200 }, { champion_id: 164, play: 400, win: 150 }, { champion_id: 62, play: 300, win: 100 }] },
      { name: 'MID', stats: { play: 16555, win_rate: 0.475, role_rate: 0.481, tier_data: { tier: 2 } }, counters: [{ champion_id: 161, play: 500, win: 200 }, { champion_id: 234, play: 400, win: 150 }, { champion_id: 711, play: 300, win: 100 }] },
    ],
  })
  assert.deepEqual(
    buildSuggestionLines({ championId: 777, entry: yone, names: NAMES }),
    ['永恩，上路T3，建议选择：提莫、卡蜜尔、孙悟空', '永恩，中路T2，建议选择：维克兹、佛耶戈、薇古丝']
  )
  assert.deepEqual(
    buildSuggestionLines({ championId: 50, entry: null, names: NAMES }),
    ['斯维因，暂无韩服数据']
  )
  const noCounters = normalizeEntry({
    id: 80,
    positions: [{ name: 'SUPPORT', stats: { play: 7698, win_rate: 0.392, role_rate: 0.392, tier_data: { tier: 5 } }, counters: [] }],
  })
  assert.deepEqual(
    buildSuggestionLines({ championId: 80, entry: noCounters, names: NAMES }),
    ['潘森，辅助T5，暂无克制数据']
  )
})

test('OP.GG cache falls back to stale data when refresh fails', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opgg-kr-'))
  try {
    configure({ dataDir: dir })
    clearMemory()
    let calls = 0
    const requestJson = async () => {
      calls += 1
      return { data: [{ id: 119, positions: [{ name: 'ADC', stats: { play: 3305, win_rate: 0.49, role_rate: 0.92, tier_data: { tier: 5 } }, counters: [{ champion_id: 115, play: 42, win: 15 }] }] }] }
    }
    const first = await getModeData('ranked', { dataDir: dir, requestJson, now: () => 1000, ttlMs: 10 })
    assert.equal(first.list.length, 1)
    assert.equal(first.data[119].positions[0].role, 'ADC')
    assert.equal(calls, 1)
    const second = await getModeData('ranked', { dataDir: dir, requestJson, now: () => 1005, ttlMs: 10 })
    assert.equal(calls, 1, 'fresh memory cache avoids refetch')
    assert.equal(second.list.length, 1)
    clearMemory()
    const third = await getModeData('ranked', { dataDir: dir, requestJson, now: () => 1012, ttlMs: 10 })
    assert.equal(calls, 2)
    assert.equal(third.list.length, 1)
    const failing = async () => { throw new Error('network down') }
    clearMemory()
    const stale = await getModeData('ranked', { dataDir: dir, requestJson: failing, now: () => 9999999, ttlMs: 10 })
    assert.equal(stale.stale, true)
    assert.equal(stale.list.length, 1)
    assert.match(stale.error, /network down/)
  } finally {
    clearMemory()
    configure({ dataDir: path.join(os.tmpdir(), 'leaguebuddy-opgg') })
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('champ select queue maps to the five primary modes and position aliases normalize', () => {
  assert.equal(modeForQueue(420), 'solo')
  assert.equal(modeForQueue(440), 'flex')
  assert.equal(modeForQueue(430), 'normal')
  assert.equal(modeForQueue(480), 'normal')
  assert.equal(modeForQueue(450), 'aram')
  assert.equal(modeForQueue(2400), 'aram')
  assert.equal(modeForQueue(490), 'all')
  assert.equal(canonicalPosition('MID'), 'MIDDLE')
  assert.equal(canonicalPosition('SUPPORT'), 'UTILITY')
  assert.equal(canonicalPosition('BOTTOM'), 'BOTTOM')
  assert.equal(positionLabel('MIDDLE'), '中路')
  assert.equal(positionLabel('adc'), '下路')
})

function buildSampleStore() {
  const games = {}
  const participants = {}
  const puuid = 'mate-puuid'
  let id = 1
  const positions = ['JUNGLE', 'JUNGLE', 'MIDDLE', 'JUNGLE', 'UTILITY', 'MIDDLE', 'JUNGLE', 'JUNGLE']
  for (let i = 0; i < 20; i += 1) {
    id += 1
    const win = i % 2 === 0
    games[id] = { gameId: id, queueId: 420, gameMode: 'CLASSIC', kind: 'matched', creation: 1000 + i, durationSec: 1800 }
    participants[id] = [
      {
        puuid, teamId: 100, championId: i % 3 === 0 ? 80 : 119, win, kills: 6, deaths: 2, assists: 5, cs: 180,
        goldEarned: 12000, damageDealt: 20000, damageTaken: 16000, totalHeal: 800, visionScore: 20,
        killParticipation: 0.6, position: positions[i % positions.length], items: [3068, 3143, 3065, 3047, 3053, 3078, 3340],
      },
      { puuid: 'other', teamId: 100, championId: 103, win, kills: 2, deaths: 4, assists: 3, cs: 120, goldEarned: 8000, damageDealt: 10000, damageTaken: 12000, totalHeal: 300, visionScore: 10, killParticipation: 0.4, position: 'MIDDLE', items: [] },
    ]
  }
  id += 1
  games[id] = { gameId: id, queueId: 440, gameMode: 'CLASSIC', kind: 'matched', creation: 2000, durationSec: 1800 }
  participants[id] = [{ puuid, teamId: 100, championId: 80, win: true, kills: 1, deaths: 1, assists: 1, position: 'TOP', items: [3089] }]
  return { games, participants }
}

test('teammate sample summarizes recent N games, positions, current champion and build tendency', () => {
  const store = buildSampleStore()
  const sample = summarizeTeammateSample({ store, puuid: 'mate-puuid', mode: 'solo', limit: 20, currentChampionId: 80 })
  assert.equal(sample.games, 20)
  assert.equal(sample.wins, 10)
  assert.equal(sample.winRate, 0.5)
  assert.equal(sample.positions.length, 2)
  assert.equal(sample.positions[0].label, '打野')
  assert.ok(sample.positions[0].games > sample.positions[1].games)
  assert.ok(Math.abs(sample.positions[0].share - sample.positions[0].games / 20) < 1e-9)
  assert.equal(sample.currentChampion.games, 7)
  assert.ok(sample.currentChampion.akariScore > 0)
  assert.equal(sample.currentChampion.championId, 80)
  assert.equal(sample.buildTendency.basis, 'champion')
  assert.equal(sample.buildTendency.ad, 12)
  assert.equal(sample.buildTendency.tank, 88)
  assert.equal(sample.commonChampions.length, 2)
  assert.equal(sample.commonChampions[0].championId, 119)

  const otherChampion = summarizeTeammateSample({ store, puuid: 'mate-puuid', mode: 'solo', limit: 20, currentChampionId: 103 })
  assert.equal(otherChampion.currentChampion.games, 0)
  assert.equal(otherChampion.buildTendency.basis, 'none')
  assert.equal(otherChampion.buildTendency.empty, true)
  assert.equal(otherChampion.buildTendency.samples, 0)
  const noChampion = summarizeTeammateSample({ store, puuid: 'mate-puuid', mode: 'solo', limit: 10 })
  assert.equal(noChampion.games, 10)
  assert.equal(noChampion.currentChampion, null)
  assert.equal(noChampion.buildTendency.basis, 'none')
  assert.equal(noChampion.buildTendency.empty, true)
})
