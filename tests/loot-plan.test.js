'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const {
  normalizePicks,
  summarizeItems,
  buildPlan,
  planFingerprint,
} = require('../core/lcu/loot-plan')

function shard(overrides = {}) {
  return {
    lootId: 'CHAMPION_RENTAL_103',
    name: '九尾妖狐',
    championId: 103,
    count: 1,
    disenchantValue: 90,
    disenchantRecipeName: 'CHAMPION_RENTAL_disenchant',
    upgradeEssenceValue: 270,
    canDisenchant: true,
    owned: true,
    ...overrides,
  }
}

function elevenItems() {
  return [
    shard({ lootId: 'CHAMPION_RENTAL_103', name: '九尾妖狐', count: 4, disenchantValue: 90, upgradeEssenceValue: 270 }),
    shard({ lootId: 'CHAMPION_RENTAL_157', name: '疾风剑豪', count: 3, disenchantValue: 270, upgradeEssenceValue: 810 }),
    shard({ lootId: 'CHAMPION_RENTAL_99', name: '光辉女郎', count: 2, disenchantValue: 630, upgradeEssenceValue: 1890 }),
    shard({ lootId: 'CHAMPION_RENTAL_64', name: '盲僧', count: 2, disenchantValue: 1260, upgradeEssenceValue: 3780 }),
  ]
}

test('normalizePicks merges duplicates, drops invalid rows and accepts object maps', () => {
  assert.deepEqual(
    normalizePicks([
      { lootId: 'a', count: 2 },
      { lootId: 'a', count: 1 },
      { lootId: 'b', count: 0 },
      { lootId: '', count: 3 },
      { lootId: 'c', count: '2' },
    ]),
    [
      { lootId: 'a', count: 3 },
      { lootId: 'c', count: 2 },
    ]
  )
  assert.deepEqual(normalizePicks({ b: 2, a: 1 }), [
    { lootId: 'a', count: 1 },
    { lootId: 'b', count: 2 },
  ])
})

test('summarizeItems totals shards, blue essence and reroll groups', () => {
  const summary = summarizeItems(elevenItems())
  assert.equal(summary.championCount, 4)
  assert.equal(summary.shardTotal, 11)
  assert.equal(summary.totalBlueEssence, 4950)
  assert.equal(summary.rerollGroups, 3)
  assert.equal(summary.ownedShards, 11)
  assert.equal(summary.unownedShards, 0)
})

test('reroll uses the lowest-value nine shards and leaves the highest-value tail', () => {
  const items = elevenItems()
  const picks = items.map((item) => ({ lootId: item.lootId, count: item.count }))
  const plan = buildPlan(items, picks, 'reroll')

  assert.equal(plan.ok, true)
  assert.equal(plan.selectedCount, 11)
  assert.equal(plan.useCount, 9)
  assert.equal(plan.leftoverCount, 2)
  assert.equal(plan.groups.length, 3)
  assert.deepEqual(plan.groups.map((group) => group.lootIds), [
    ['CHAMPION_RENTAL_103', 'CHAMPION_RENTAL_103', 'CHAMPION_RENTAL_103'],
    ['CHAMPION_RENTAL_103', 'CHAMPION_RENTAL_157', 'CHAMPION_RENTAL_157'],
    ['CHAMPION_RENTAL_157', 'CHAMPION_RENTAL_99', 'CHAMPION_RENTAL_99'],
  ])
  assert.equal(plan.leftoverItems.length, 1)
  assert.equal(plan.leftoverItems[0].lootId, 'CHAMPION_RENTAL_64')
  assert.equal(plan.leftoverItems[0].count, 2)
  assert.equal(plan.leftoverBlueEssence, 2520)
  assert.equal(plan.totalBlueEssence, 4950)
  assert.deepEqual(plan.errors, [])
})

test('reroll reports every leftover champion and count when the remainder spans stacks', () => {
  const items = [
    shard({ lootId: 'CHAMPION_RENTAL_103', count: 2, disenchantValue: 90 }),
    shard({ lootId: 'CHAMPION_RENTAL_157', count: 1, disenchantValue: 270 }),
    shard({ lootId: 'CHAMPION_RENTAL_99', count: 3, disenchantValue: 630 }),
  ]
  const plan = buildPlan(items, [{ lootId: 'CHAMPION_RENTAL_99', count: 2 }, { lootId: 'CHAMPION_RENTAL_103', count: 2 }], 'reroll')
  assert.equal(plan.ok, true)
  assert.equal(plan.useCount, 3)
  assert.equal(plan.leftoverCount, 1)
  assert.equal(plan.leftoverItems.length, 1)
  assert.equal(plan.leftoverItems[0].lootId, 'CHAMPION_RENTAL_99')
  assert.deepEqual(plan.groups[0].lootIds, ['CHAMPION_RENTAL_103', 'CHAMPION_RENTAL_103', 'CHAMPION_RENTAL_99'])
})

test('reroll needs at least three shards and returns a clear error', () => {
  const items = elevenItems()
  for (const count of [0, 1, 2]) {
    const picks = count ? [{ lootId: 'CHAMPION_RENTAL_103', count }] : []
    const plan = buildPlan(items, picks, 'reroll')
    assert.equal(plan.ok, false)
    assert.equal(plan.useCount, 0)
    assert.equal(plan.leftoverCount, count)
    assert.equal(plan.errors[0].code, count ? 'NOT_ENOUGH' : 'NO_SELECTION')
  }
})

test('disenchant totals every selected shard and rejects items without a recipe', () => {
  const items = elevenItems()
  const picks = items.map((item) => ({ lootId: item.lootId, count: item.count }))
  const plan = buildPlan(items, picks, 'disenchant')
  assert.equal(plan.ok, true)
  assert.equal(plan.useCount, 11)
  assert.equal(plan.groups.length, 4)
  assert.equal(plan.totalBlueEssence, 4950)
  assert.equal(plan.leftoverCount, 0)

  const blocked = buildPlan(
    [shard({ lootId: 'broken', canDisenchant: false, disenchantRecipeName: '' })],
    [{ lootId: 'broken', count: 1 }],
    'disenchant'
  )
  assert.equal(blocked.ok, false)
  assert.equal(blocked.errors[0].code, 'DISENCHANT_UNAVAILABLE')
})

test('stale or missing picks fail before producing an executable plan', () => {
  const items = elevenItems()
  const changed = buildPlan(items, [{ lootId: 'CHAMPION_RENTAL_103', count: 9 }], 'disenchant')
  assert.equal(changed.ok, false)
  assert.equal(changed.errors[0].code, 'ITEM_CHANGED')
  const missing = buildPlan(items, [{ lootId: 'gone', count: 1 }], 'reroll')
  assert.equal(missing.ok, false)
  assert.equal(missing.errors[0].code, 'ITEM_MISSING')
})

test('plan fingerprint changes when counts, values or leftovers change', () => {
  const items = elevenItems()
  const picks = items.map((item) => ({ lootId: item.lootId, count: item.count }))
  const plan = buildPlan(items, picks, 'reroll')
  const same = buildPlan(items, [...picks].reverse(), 'reroll')
  assert.equal(planFingerprint(plan), planFingerprint(same))

  const fewer = buildPlan(items, [{ lootId: 'CHAMPION_RENTAL_103', count: 4 }, { lootId: 'CHAMPION_RENTAL_157', count: 3 }], 'reroll')
  assert.notEqual(planFingerprint(plan), planFingerprint(fewer))

  const cheaper = buildPlan(
    items.map((item) => (item.lootId === 'CHAMPION_RENTAL_64' ? { ...item, disenchantValue: 960 } : item)),
    picks,
    'reroll'
  )
  assert.notEqual(planFingerprint(plan), planFingerprint(cheaper))
})
