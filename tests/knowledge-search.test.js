'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const { loadKnowledgeStore } = require('../core/knowledge')

const ROSTER = [
  { championId: 777, championName: '永恩', team: 'self' },
  { championId: 119, championName: '德莱文', team: 'ally' },
  { championId: 2, championName: '奥拉夫', team: 'enemy' },
]

test('Chinese entity search covers champions, items and hextech with aliases', () => {
  const store = loadKnowledgeStore()
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'data', 'knowledge-aliases.json')))

  const byAlias = store.searchEntities({ query: '诺手', type: 'champion' })
  assert.equal(byAlias.entities.champions[0].id, 122)
  assert.equal(byAlias.entities.champions[0].name, '德莱厄斯')
  assert.ok(byAlias.entities.champions[0].aliases.includes('诺手'))

  const hex = store.searchEntities({ query: '拯救', type: 'hextech' })
  assert.deepEqual(hex.entities.hextech.map((e) => [e.id, e.id_key]), [[3039, 'hextech:3039']])

  const item = store.searchEntities({ query: '无尽', type: 'item' })
  assert.ok(item.entities.items.some((e) => e.id === 3031 && e.name === '无尽之刃'))

  const all = store.searchEntities({ query: '' })
  assert.ok(all.counts.champion > 100)
  assert.ok(all.counts.item > 100)
  assert.ok(all.counts.hextech > 300)
  assert.equal(all.total, all.counts.champion + all.counts.item + all.counts.hextech)

  const mixed = store.searchEntities({ query: '无尽' })
  assert.ok(mixed.type === 'all')
  assert.ok(mixed.entities.items.length > 0)
})

test('champion entity list orders self, teammates then enemies before other champions', () => {
  const store = loadKnowledgeStore()
  const result = store.searchEntities({ type: 'champion', roster: ROSTER })
  const top = result.entities.champions.slice(0, 3)
  assert.deepEqual(top.map((e) => e.id), [777, 119, 2])
  assert.deepEqual(top.map((e) => e.team), ['self', 'ally', 'enemy'])
  assert.deepEqual(top.map((e) => e.roster_rank), [0, 1, 2])
  assert.equal(result.entities.champions[3].roster_rank, null)
  assert.equal(result.roster[0].championId, 777)
})

test('rule search accepts Chinese names, empty filters and keyword queries', () => {
  const store = loadKnowledgeStore()

  const all = store.searchFacts({})
  assert.equal(all.total, 1302)
  assert.equal(all.facts.length, 1302)
  assert.ok(all.facts[0].upload_date >= all.facts[all.facts.length - 1].upload_date)

  const named = store.searchFacts({ championName: '奥拉夫', augmentName: '拯救' })
  assert.equal(named.total, 1)
  const sample = named.facts[0]
  assert.equal(sample.bvid, 'BV1ANyAzkEK5')
  assert.deepEqual(sample.matched_entities.map((e) => e.id_key).sort(), ['champion:2', 'hextech:3039'])

  const aliasNamed = store.searchFacts({ championName: '诺手' })
  const idNamed = store.searchFacts({ championId: 122 })
  assert.ok(aliasNamed.total > 0)
  assert.equal(aliasNamed.total, idNamed.total)

  const byItem = store.searchFacts({ itemName: '无尽之刃' })
  assert.ok(byItem.total > 0)
  assert.ok(byItem.facts.every((f) => f.matched_entities.some((e) => e.id_key === 'item:3031')))

  const oneFilter = store.searchFacts({ championName: '奥拉夫' })
  assert.ok(oneFilter.total > 0)

  const keyword = store.searchFacts({ query: '奥拉夫 拯救' })
  assert.ok(keyword.facts.some((f) => f.bvid === 'BV1ANyAzkEK5'))

  const byChampionWord = store.searchFacts({ query: '诺手' })
  assert.ok(byChampionWord.total > 0)

  assert.equal(store.searchFacts({ championName: '不存在的英雄xyz' }).total, 0)

  const paged = store.searchFacts({ limit: 5, offset: 3 })
  assert.equal(paged.total, 1302)
  assert.equal(paged.facts.length, 5)
})

test('rule search excludes context by default and can include it', () => {
  const store = loadKnowledgeStore()
  const normal = store.searchFacts({ championName: '派克' })
  const withContext = store.searchFacts({ championName: '派克', includeContext: true })
  const isSample = (f) => f.bvid === 'BV1ANyAzkEK5' && f.claim.includes('拯救')
  assert.equal(normal.facts.some(isSample), false)
  assert.equal(withContext.facts.some(isSample), true)
  assert.ok(withContext.total > normal.total)
})

test('in-game service exposes champion-select roster in self/ally/enemy order', async () => {
  const { createInGameService } = require('../electron/in-game-service')
  const session = {
    localPlayerCellId: 1,
    gameConfig: { queueId: 2400 },
    myTeam: [
      { cellId: 1, puuid: 'SELF', championId: 777, team: 1 },
      { cellId: 2, puuid: 'A1', championId: 119, team: 1 },
      { cellId: 3, puuid: 'A2', championId: 103, team: 1 },
      { cellId: 4, puuid: 'A3', championId: 0, championPickIntent: 22, team: 1 },
      { cellId: 5, puuid: 'A4', championId: 12, team: 1 },
    ],
    theirTeam: [
      { cellId: 6, puuid: 'E1', championId: 2, team: 2 },
      { cellId: 7, puuid: 'E2', championId: 122, team: 2 },
      { cellId: 8, puuid: 'E3', championId: 555, team: 2 },
      { cellId: 9, puuid: 'E4', championId: 103, team: 2 },
      { cellId: 10, puuid: 'E5', championId: 84, team: 2 },
    ],
  }
  const service = createInGameService({
    request: async (_conn, apiPath) => {
      if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: 'ChampSelect' }
      if (apiPath === '/lol-champ-select/v1/session') return { status: 200, json: session }
      if (apiPath === '/lol-gameflow/v1/session') return { status: 200, json: { gameData: { queue: { id: 2400 }, gameMode: 'KIWI' } } }
      return { status: 200, json: null }
    },
    discover: async () => ({ summoner: { puuid: 'SELF' } }),
    watch: { start() {}, stop() {}, setPhase() {} },
    settingsStore: { get: () => ({ champSelect: {}, defaultLoadCount: 50 }) },
    now: () => 1000,
  })
  service.start()
  await new Promise((resolve) => setTimeout(resolve, 30))
  service.stop()
  const roster = service.getRoster()
  assert.equal(roster.entries.length, 10)
  assert.deepEqual(roster.entries.map((e) => e.championId), [777, 119, 103, 22, 12, 2, 122, 555, 103, 84])
  assert.equal(roster.entries[0].team, 'self')
  assert.ok(roster.entries.slice(1, 5).every((e) => e.team === 'ally'))
  assert.ok(roster.entries.slice(5).every((e) => e.team === 'enemy'))
})
