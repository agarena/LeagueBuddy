'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')

const { createKnowledgeStore, loadKnowledgeStore } = require('../core/knowledge')
const {
  loadLiveCatalog,
  normalizeLiveGameData,
  fetchLiveGameData,
  resolveAugment,
} = require('../core/in-game/live-client')
const { createLiveGameService, normalizeAugmentInput } = require('../electron/live-game-service')

function olafGame({ mode = 'KIWI', items = [], gameTime = 120 } = {}) {
  return {
    activePlayer: { summonerName: 'Tester', currentGold: 1350, level: 7 },
    allPlayers: [
      { summonerName: 'Tester', championName: 'Olaf', rawChampionName: 'game_character_displayname_Olaf', level: 7, items },
      { summonerName: 'Enemy', championName: 'Annie', level: 6, items: [] },
    ],
    gameData: { gameMode: mode, gameTime, mapName: 'Map12', mapNumber: 12 },
  }
}

test('knowledge store matches rules by Riot ID and respects trigger roles', () => {
  const store = loadKnowledgeStore()
  const meta = store.getMeta()
  assert.equal(meta.available, true)
  assert.equal(meta.scope.mode, 'aram-mayhem')
  assert.ok(meta.fact_count >= 1300)
  assert.ok(meta.indexed_entity_keys > 0)

  const saved = store.query({ championId: 2, augmentIds: [3039] })
  const sample = saved.facts.find((f) => f.bvid === 'BV1ANyAzkEK5' && f.claim.includes('拯救'))
  assert.ok(sample, '应命中“奥拉夫 + 拯救”的规则')
  assert.deepEqual(
    sample.matched_entities.map((e) => `${e.id_key}:${e.role}`).sort(),
    ['champion:2:subject', 'hextech:3039:object']
  )

  const byContext = store.query({ championId: 555 })
  assert.equal(byContext.facts.some((f) => f.uid === sample.uid), false)
  const withContext = store.query({ championId: 555, includeContext: true })
  const ctx = withContext.facts.find((f) => f.uid === sample.uid)
  assert.ok(ctx)
  assert.equal(ctx.matched_entities[0].role, 'context')

  const byItem = store.query({ itemId: 3031 })
  assert.ok(byItem.total > 0)
  for (const fact of byItem.facts) {
    assert.ok(fact.matched_entities.some((e) => e.id_key === 'item:3031'))
    assert.ok(fact.matched_entities.every((e) => e.role === 'subject' || e.role === 'object'))
  }

  assert.equal(store.query({}).total, 0)
  assert.equal(store.query({ championId: 999999 }).total, 0)
  assert.equal(createKnowledgeStore({ facts: [] }).getMeta().available, true)
})

test('live client data normalizes champion, scope and mode-specific item IDs', () => {
  const catalog = loadLiveCatalog()
  const raw = olafGame({
    items: [
      { itemID: 223084, displayName: '心之钢', count: 1, slot: 0 },
      { itemID: 3031, displayName: '无尽之刃', count: 1, slot: 1 },
      { itemID: 999999, displayName: '未知装备', count: 1, slot: 2 },
    ],
  })
  const out = normalizeLiveGameData(raw, catalog)
  assert.equal(out.connected, true)
  assert.equal(out.inScope, true)
  assert.equal(out.game.mode, 'KIWI')
  assert.equal(out.game.time, 120)
  assert.equal(out.self.championId, 2)
  assert.equal(out.self.championName, '奥拉夫')
  assert.equal(out.self.items.length, 3)
  assert.equal(out.self.items[0].canonical_item_id, 3084)
  assert.equal(out.self.items[0].id_key, 'item:3084')
  assert.equal(out.self.items[0].name, '心之钢')
  assert.equal(out.self.items[1].canonical_item_id, 3031)
  assert.equal(out.self.items[2].canonical_item_id, null)
  assert.equal(out.self.items[2].id_key, null)

  const classic = normalizeLiveGameData(olafGame({ mode: 'CLASSIC' }), catalog)
  assert.equal(classic.inScope, false)

  const fallback = normalizeLiveGameData(
    {
      activePlayer: { summonerName: 'Tester' },
      allPlayers: [{ summonerName: 'Tester', championName: 'UnknownChampion', items: [] }],
      gameData: { gameMode: 'KIWI', gameTime: 1 },
    },
    catalog,
    { fallbackChampionId: 119 }
  )
  assert.equal(fallback.self.championId, 119)
  assert.equal(fallback.self.championName, '德莱文')
  assert.equal(resolveAugment(catalog, '拯救').id, 3039)
  assert.equal(resolveAugment(catalog, 3039).name, '拯救')
})

test('fetchLiveGameData uses injectable requester and swallows failures', async () => {
  const ok = await fetchLiveGameData({ requestJson: async (url) => ({ url }) })
  assert.match(ok.url, /^https:\/\/127\.0\.0\.1:2999\/liveclientdata\/allgamedata$/)
  assert.equal(await fetchLiveGameData({ requestJson: async () => { throw new Error('down') } }), null)
  assert.equal(await fetchLiveGameData({ requestJson: async () => null }), null)
})

test('live game service polls, pushes matched rules and item changes', async () => {
  const store = loadKnowledgeStore()
  const catalog = loadLiveCatalog()
  let raw = olafGame({ items: [{ itemID: 3031, displayName: '无尽之刃', count: 1, slot: 0 }] })
  const emitted = []
  const service = createLiveGameService({
    knowledge: store,
    catalog,
    emit: (channel, payload) => emitted.push({ channel, payload }),
    fetchRaw: async () => raw,
    now: () => 1000,
  })

  await service.refresh()
  let state = service.getState()
  assert.equal(state.connected, true)
  assert.equal(state.inScope, true)
  assert.equal(state.self.championId, 2)
  assert.equal(state.self.items[0].canonical_item_id, 3031)
  assert.ok(state.rules.length > 0)
  assert.equal(emitted.at(-1).channel, 'knowledge:live')

  const aug = service.setAugments([3039])
  assert.deepEqual(aug.augmentIds, [3039])
  state = service.getState()
  const sample = state.rules.find((f) => f.bvid === 'BV1ANyAzkEK5' && f.claim.includes('拯救'))
  assert.ok(sample, '注入海克斯 ID 后应立即命中联动规则')
  assert.ok(sample.matched_entities.some((e) => e.id_key === 'hextech:3039'))

  raw = olafGame({ items: [
    { itemID: 3031, displayName: '无尽之刃', count: 1, slot: 0 },
    { itemID: 223084, displayName: '心之钢', count: 1, slot: 1 },
  ] })
  await service.refresh()
  state = service.getState()
  assert.deepEqual(state.changes.itemsAdded.map((item) => item.canonical_item_id), [3084])
  assert.deepEqual(state.changes.itemsRemoved, [])
  assert.deepEqual(state.self.augmentIds, [3039])

  raw = olafGame({ items: [{ itemID: 223084, displayName: '心之钢', count: 1, slot: 1 }] })
  await service.refresh()
  state = service.getState()
  assert.deepEqual(state.changes.itemsRemoved, [3031])

  raw = olafGame({ mode: 'CLASSIC', items: [{ itemID: 3031 }] })
  await service.refresh()
  state = service.getState()
  assert.equal(state.connected, true)
  assert.equal(state.inScope, false)
  assert.equal(state.ruleCount, 0)
  assert.deepEqual(state.rules, [])

  raw = olafGame({ gameTime: 5, items: [] })
  await service.refresh()
  state = service.getState()
  assert.equal(state.inScope, true)
  assert.deepEqual(state.self.augmentIds, [], '新一局开始时应清空上一局注入的海克斯')

  raw = null
  await service.refresh()
  state = service.getState()
  assert.equal(state.connected, false)
  assert.equal(state.ruleCount, 0)
  assert.equal(state.self, null)
  assert.equal(normalizeAugmentInput(['拯救', 3039, 'bad'], catalog).length, 1)
})
