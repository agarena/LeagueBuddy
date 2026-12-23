'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const {
  normalizeShard,
  normalizeShards,
  loadShards,
  pickRerollRecipe,
  resolveRerollRecipe,
  executePlan,
  extractOutcomes,
} = require('../core/lcu/loot-shards')
const { buildPlan } = require('../core/lcu/loot-plan')

function rawShard(overrides = {}) {
  return {
    type: 'CHAMPION_RENTAL',
    lootId: 'CHAMPION_RENTAL_103',
    lootName: 'CHAMPION_RENTAL_103',
    localizedName: '九尾妖狐 阿狸',
    count: 1,
    storeItemId: 103,
    disenchantValue: 90,
    disenchantRecipeName: 'CHAMPION_RENTAL_disenchant',
    upgradeEssenceValue: 270,
    upgradeEssenceName: 'CURRENCY_champion',
    upgradeRecipeName: 'CHAMPION_RENTAL_upgrade',
    redeemableStatus: 'ALREADY_OWNED',
    tilePath: '/lol-game-data/assets/v1/champion-icons/103.png',
    ...overrides,
  }
}

function normalizedItem(overrides = {}) {
  return normalizeShard(rawShard(overrides))
}

function elevenItems() {
  const rows = [
    { id: 103, name: '九尾妖狐', count: 4, value: 90, upgrade: 270 },
    { id: 157, name: '疾风剑豪', count: 3, value: 270, upgrade: 810 },
    { id: 99, name: '光辉女郎', count: 2, value: 630, upgrade: 1890 },
    { id: 64, name: '盲僧', count: 2, value: 1260, upgrade: 3780 },
  ]
  return rows.map((row) =>
    normalizedItem({
      lootId: `CHAMPION_RENTAL_${row.id}`,
      storeItemId: row.id,
      localizedName: row.name,
      count: row.count,
      disenchantValue: row.value,
      upgradeEssenceValue: row.upgrade,
    })
  )
}

const REROLL_RECIPE = {
  recipeName: 'CHAMPION_RENTAL_reroll',
  type: 'REROLL',
  description: 'Requires 3 Champion Permanents or Shards',
  slots: [{ lootIds: ['CHAMPION_RENTAL_103'], quantity: 3, slotNumber: 1 }],
  outputs: [{ lootName: 'CHAMPION_157', quantity: 1 }],
}

test('normalization keeps every loot type, merges duplicates and marks available actions', () => {
  const items = normalizeShards([
    rawShard({ count: 2 }),
    rawShard({ count: 1 }),
    rawShard({
      lootId: 'CHAMPION_RENTAL_157',
      storeItemId: 0,
      localizedName: '',
      itemDesc: '疾风剑豪 亚索碎片',
      redeemableStatus: 'REDEEMABLE',
      disenchantRecipeName: '',
      upgradeEssenceValue: 0,
    }),
    rawShard({ lootId: 'CHAMPION_RENTAL_0', count: 0 }),
    rawShard({
      type: 'CHAMPION',
      lootId: 'CHAMPION_103',
      localizedName: '九尾妖狐 阿狸',
      disenchantRecipeName: 'CHAMPION_disenchant',
      redeemableStatus: 'ALREADY_OWNED',
    }),
    rawShard({
      type: 'SKIN_RENTAL',
      lootId: 'CHAMPION_SKIN_RENTAL_103001',
      localizedName: '九尾妖狐 阿狸 皮肤碎片',
      disenchantRecipeName: 'SKIN_RENTAL_disenchant',
      redeemableStatus: 'REDEEMABLE',
    }),
    rawShard({ type: 'CURRENCY', lootId: 'CURRENCY_champion', localizedName: '', disenchantRecipeName: '', disenchantValue: 0 }),
  ])

  assert.equal(items.length, 5)
  const ahri = items.find((item) => item.lootId === 'CHAMPION_RENTAL_103')
  assert.equal(ahri.count, 3)
  assert.equal(ahri.owned, true)
  assert.equal(ahri.championId, 103)
  assert.equal(ahri.iconPath, '/lol-game-data/assets/v1/champion-icons/103.png')
  assert.equal(ahri.canDisenchant, true)
  assert.equal(ahri.canReroll, true)
  assert.equal(ahri.disenchantValue, 90)
  assert.equal(ahri.upgradeEssenceValue, 270)
  assert.equal(ahri.category, 'championShard')

  const yasuo = items.find((item) => item.lootId === 'CHAMPION_RENTAL_157')
  assert.equal(yasuo.championId, 157)
  assert.equal(yasuo.name, '疾风剑豪 亚索碎片')
  assert.equal(yasuo.owned, false)
  assert.equal(yasuo.canDisenchant, false)
  assert.equal(yasuo.upgradeEssenceValue, null)
  assert.equal(yasuo.iconPath, '/lol-game-data/assets/v1/champion-icons/157.png')

  const permanent = items.find((item) => item.lootId === 'CHAMPION_103')
  assert.equal(permanent.category, 'championPermanent')
  assert.equal(permanent.canReroll, false)
  assert.equal(permanent.canDisenchant, true)
  assert.equal(permanent.disenchantCurrency, 'blue')
  assert.equal(permanent.owned, true)

  const skin = items.find((item) => item.lootId === 'CHAMPION_SKIN_RENTAL_103001')
  assert.equal(skin.category, 'skinShard')
  assert.equal(skin.canReroll, true)
  assert.equal(skin.rerollKind, 'skin')
  assert.equal(skin.disenchantCurrency, 'orange')
  assert.equal(skin.canDisenchant, true)

  const currency = items.find((item) => item.lootId === 'CURRENCY_champion')
  assert.equal(currency.category, 'currency')
  assert.equal(currency.name, '蓝色精粹')
  assert.equal(currency.canDisenchant, false)
  assert.equal(currency.canReroll, false)
})

test('loadShards reads loot and wallet, summarizes and reports failures', async () => {
  const calls = []
  const request = async (conn, path) => {
    calls.push(path)
    if (path === '/lol-loot/v1/player-loot') {
      return { status: 200, json: [rawShard({ count: 2 }), rawShard({ type: 'SKIN_RENTAL', lootId: 'skin' })] }
    }
    if (path === '/lol-inventory/v1/wallet/IP') return { status: 200, json: { lol_blue_essence: 25680 } }
    return { status: 404, json: null }
  }
  const loaded = await loadShards({ port: 1 }, { request })
  assert.equal(loaded.ok, true)
  assert.equal(loaded.items.length, 2)
  assert.equal(loaded.summary.shardTotal, 2)
  assert.equal(loaded.summary.totalBlueEssence, 180)
  assert.equal(loaded.summary.totalOrangeEssence, 90)
  assert.equal(loaded.wallet.ip, 25680)
  assert.deepEqual(calls.sort(), ['/lol-inventory/v1/wallet/IP', '/lol-loot/v1/player-loot'])

  const failed = await loadShards({ port: 1 }, { request: async () => ({ status: 500, json: null }) })
  assert.equal(failed.ok, false)
  assert.equal(failed.code, 'LOOT_READ_FAILED')
  assert.deepEqual(failed.items, [])
})

test('reroll recipe is chosen from client recipes without relying on a hardcoded name', () => {
  const recipes = [
    {
      recipeName: 'CHAMPION_RENTAL_disenchant',
      type: 'DISENCHANT',
      slots: [{ quantity: 1 }],
      outputs: [{ lootName: 'CURRENCY_champion', quantity: 90 }],
    },
    {
      recipeName: 'CHAMPION_RENTAL_upgrade',
      type: 'UPGRADE',
      slots: [{ quantity: 1 }],
      outputs: [{ lootName: 'CHAMPION_103', quantity: 1 }],
    },
    {
      recipeName: 'OTHER_RECIPE',
      slots: [{ quantity: 3 }],
      outputs: [{ lootName: 'CHAMPION_103', quantity: 1 }],
    },
    REROLL_RECIPE,
  ]
  assert.equal(pickRerollRecipe(recipes), 'CHAMPION_RENTAL_reroll')

  const noHint = [
    { recipeName: 'SOMETHING_NEW', slots: [{ quantity: 3 }], outputs: [{ lootName: 'CHAMPION_103', quantity: 1 }] },
    recipes[0],
  ]
  assert.equal(pickRerollRecipe(noHint), 'SOMETHING_NEW')
  assert.equal(pickRerollRecipe([recipes[0], recipes[1]]), '')
})

test('resolveRerollRecipe fetches initial-item once and caches the result', async () => {
  const calls = []
  const cache = {}
  const request = async (conn, path) => {
    calls.push(path)
    if (path.startsWith('/lol-loot/v1/recipes/initial-item/')) return { status: 200, json: [REROLL_RECIPE, { recipeName: 'CHAMPION_RENTAL_disenchant', type: 'DISENCHANT', slots: [{ quantity: 1 }], outputs: [{ lootName: 'CURRENCY_champion' }] }] }
    return { status: 404 }
  }
  const first = await resolveRerollRecipe({ port: 1 }, 'CHAMPION_RENTAL_103', { request, cache })
  const second = await resolveRerollRecipe({ port: 1 }, 'CHAMPION_RENTAL_157', { request, cache })
  assert.equal(first.ok, true)
  assert.equal(first.recipeName, 'CHAMPION_RENTAL_reroll')
  assert.equal(second.recipeName, 'CHAMPION_RENTAL_reroll')
  assert.equal(calls.length, 1)
  assert.equal(calls[0], '/lol-loot/v1/recipes/initial-item/CHAMPION_RENTAL_103')

  const missing = await resolveRerollRecipe({ port: 1 }, 'CHAMPION_RENTAL_103', { request: async () => ({ status: 404 }) })
  assert.equal(missing.ok, false)
  assert.match(missing.error, /HTTP 404/)
})

test('disenchant sends one request per stack in value order and sums actual essence', async () => {
  const items = [
    normalizedItem({ lootId: 'CHAMPION_RENTAL_157', storeItemId: 157, localizedName: '疾风剑豪', count: 1, disenchantValue: 270 }),
    normalizedItem({ lootId: 'CHAMPION_RENTAL_103', storeItemId: 103, localizedName: '九尾妖狐', count: 2, disenchantValue: 90 }),
    normalizedItem({ lootId: 'CHAMPION_RENTAL_99', storeItemId: 99, localizedName: '光辉女郎', count: 1, disenchantValue: 630 }),
  ]
  const plan = buildPlan(items, items.map((item) => ({ lootId: item.lootId, count: item.count })), 'disenchant')
  const calls = []
  const progress = []
  const request = async (conn, path, options) => {
    calls.push({ path, method: options.method, body: options.body })
    const count = Number(/repeat=(\d+)/.exec(path)[1])
    const lootId = options.body[0]
    const value = items.find((item) => item.lootId === lootId).disenchantValue
    return {
      status: 200,
      json: { added: [{ deltaCount: value * count, playerLoot: { lootId: 'CURRENCY_champion', type: 'CURRENCY' } }] },
    }
  }
  const result = await executePlan({ conn: { port: 1 }, plan, request, onProgress: (p) => progress.push(p) })
  assert.equal(result.ok, true)
  assert.equal(result.status, 'completed')
  assert.equal(result.steps.length, 3)
  assert.equal(result.gainedBlueEssence, 1080)
  assert.equal(result.done, 4)
  assert.deepEqual(calls.map((call) => call.path), [
    '/lol-loot/v1/recipes/CHAMPION_RENTAL_disenchant/craft?repeat=2',
    '/lol-loot/v1/recipes/CHAMPION_RENTAL_disenchant/craft?repeat=1',
    '/lol-loot/v1/recipes/CHAMPION_RENTAL_disenchant/craft?repeat=1',
  ])
  assert.deepEqual(calls.map((call) => call.body), [
    ['CHAMPION_RENTAL_103'],
    ['CHAMPION_RENTAL_157'],
    ['CHAMPION_RENTAL_99'],
  ])
  assert.deepEqual(progress.map((p) => p.done), [0, 2, 3, 4])
  assert.equal(progress.at(-1).total, 4)
})

test('disenchant stops on the first failure and reports completed work', async () => {
  const items = elevenItems()
  const plan = buildPlan(items, items.map((item) => ({ lootId: item.lootId, count: item.count })), 'disenchant')
  let craftCalls = 0
  const request = async (conn, path) => {
    craftCalls += 1
    if (craftCalls === 2) return { status: 500, json: { message: 'boom' }, error: '' }
    return { status: 200, json: { added: [] } }
  }
  const result = await executePlan({ conn: { port: 1 }, plan, request })
  assert.equal(result.ok, false)
  assert.equal(result.status, 'partial')
  assert.equal(result.steps.length, 1)
  assert.equal(result.failures.length, 1)
  assert.equal(result.failures[0].step, 2)
  assert.match(result.failures[0].message, /boom/)
  assert.equal(craftCalls, 2)
  assert.equal(result.gainedBlueEssence, 360)
  assert.equal(result.done, 4)
})

test('reroll discovers the recipe, crafts each group of three and stops on failure', async () => {
  const items = elevenItems()
  const picks = items.map((item) => ({ lootId: item.lootId, count: item.count }))
  const plan = buildPlan(items, picks, 'reroll')
  const calls = []
  const progress = []
  const request = async (conn, path, options) => {
    calls.push({ path, method: options.method, body: options.body })
    if (path.startsWith('/lol-loot/v1/recipes/initial-item/')) return { status: 200, json: [REROLL_RECIPE] }
    const index = calls.filter((call) => call.path.includes('/craft')).length
    return {
      status: 200,
      json: {
        added: [
          {
            deltaCount: 1,
            playerLoot: {
              type: 'CHAMPION',
              lootId: `CHAMPION_${[103, 157, 99][index - 1]}`,
              localizedName: ['九尾妖狐', '疾风剑豪', '光辉女郎'][index - 1],
              storeItemId: [103, 157, 99][index - 1],
              redeemableStatus: 'ALREADY_OWNED',
            },
          },
        ],
      },
    }
  }
  const result = await executePlan({ conn: { port: 1 }, plan, request, onProgress: (p) => progress.push(p) })
  assert.equal(result.ok, true)
  assert.equal(result.status, 'completed')
  assert.equal(result.recipeName, 'CHAMPION_RENTAL_reroll')
  assert.equal(result.gainedBlueEssence, 0)
  assert.equal(calls.length, 4)
  assert.equal(calls[0].path, '/lol-loot/v1/recipes/initial-item/CHAMPION_RENTAL_103')
  assert.equal(calls[0].method, undefined)
  assert.deepEqual(calls.slice(1).map((call) => call.path), [
    '/lol-loot/v1/recipes/CHAMPION_RENTAL_reroll/craft?repeat=1',
    '/lol-loot/v1/recipes/CHAMPION_RENTAL_reroll/craft?repeat=1',
    '/lol-loot/v1/recipes/CHAMPION_RENTAL_reroll/craft?repeat=1',
  ])
  assert.deepEqual(calls[1].body, ['CHAMPION_RENTAL_103', 'CHAMPION_RENTAL_103', 'CHAMPION_RENTAL_103'])
  assert.deepEqual(calls[2].body, ['CHAMPION_RENTAL_103', 'CHAMPION_RENTAL_157', 'CHAMPION_RENTAL_157'])
  assert.deepEqual(calls[3].body, ['CHAMPION_RENTAL_157', 'CHAMPION_RENTAL_99', 'CHAMPION_RENTAL_99'])
  assert.deepEqual(progress.map((p) => p.done), [0, 1, 2, 3])
  assert.equal(progress.at(-1).unit, 'group')

  const failCalls = []
  const failRequest = async (conn, path, options) => {
    failCalls.push(path)
    if (path.startsWith('/lol-loot/v1/recipes/initial-item/')) return { status: 200, json: [REROLL_RECIPE] }
    if (failCalls.filter((p) => p.includes('/craft')).length === 2) return { status: 400, json: { message: 'not enough loot' } }
    return { status: 200, json: { added: [] } }
  }
  const partial = await executePlan({ conn: { port: 1 }, plan, request: failRequest })
  assert.equal(partial.ok, false)
  assert.equal(partial.status, 'partial')
  assert.equal(partial.steps.length, 1)
  assert.equal(partial.done, 1)
  assert.equal(partial.failures.length, 1)
  assert.equal(partial.failures[0].lootIds.length, 3)
  assert.equal(failCalls.filter((p) => p.includes('/craft')).length, 2)
})

test('extractOutcomes reads craft responses and falls back to a before/after diff', () => {
  const outcomes = extractOutcomes(
    [
      {
        type: 'reroll',
        ok: true,
        response: {
          json: {
            added: [
              {
                deltaCount: 1,
                playerLoot: {
                  type: 'CHAMPION',
                  lootId: 'CHAMPION_157',
                  localizedName: '疾风剑豪',
                  storeItemId: 157,
                  redeemableStatus: 'ALREADY_OWNED',
                },
              },
            ],
          },
        },
      },
      { type: 'reroll', ok: true, response: { json: { added: [] } } },
    ],
    [{ type: 'CHAMPION', lootId: 'CHAMPION_103', count: 1 }],
    [
      { type: 'CHAMPION', lootId: 'CHAMPION_103', count: 1 },
      { type: 'CHAMPION', lootId: 'CHAMPION_64', localizedName: '盲僧', storeItemId: 64, count: 1, redeemableStatus: 'REDEEMABLE' },
    ]
  )
  assert.equal(outcomes.length, 2)
  assert.equal(outcomes[0].name, '疾风剑豪')
  assert.equal(outcomes[0].owned, true)
  assert.equal(outcomes[0].iconPath, '/lol-game-data/assets/v1/champion-icons/157.png')
  assert.equal(outcomes[1].name, '盲僧')
  assert.equal(outcomes[1].owned, false)

  const generic = extractOutcomes(
    [{ type: 'reroll', ok: true, response: { json: { added: [] } } }],
    [],
    []
  )
  assert.equal(generic.length, 1)
  assert.equal(generic[0].name, '永久英雄')
  assert.equal(generic[0].championId, null)
})


const SKIN_REROLL_RECIPE = {
  recipeName: 'SKIN_RENTAL_reroll',
  type: 'REROLL',
  description: 'Requires 3 Skin Shards',
  slots: [{ quantity: 3 }],
  outputs: [{ lootName: 'SKIN_103001', quantity: 1 }],
}

function skinShard(overrides = {}) {
  return normalizeShard(rawShard({
    type: 'SKIN_RENTAL',
    lootId: 'CHAMPION_SKIN_RENTAL_103001',
    localizedName: '九尾妖狐 阿狸 皮肤碎片',
    storeItemId: 103001,
    disenchantValue: 450,
    disenchantRecipeName: 'SKIN_RENTAL_disenchant',
    upgradeEssenceValue: 1350,
    tilePath: '/lol-game-data/assets/v1/champion-splashes/103/103001.jpg',
    ...overrides,
  }))
}

test('皮肤碎片按类型分组三合一，配方按类型分别选择与缓存', () => {
  const recipes = [
    REROLL_RECIPE,
    SKIN_REROLL_RECIPE,
    { recipeName: 'SKIN_RENTAL_disenchant', type: 'DISENCHANT', slots: [{ quantity: 1 }], outputs: [{ lootName: 'CURRENCY_cosmetic' }] },
  ]
  assert.equal(pickRerollRecipe(recipes, 'champion'), 'CHAMPION_RENTAL_reroll')
  assert.equal(pickRerollRecipe(recipes, 'skin'), 'SKIN_RENTAL_reroll')

  const items = [
    normalizedItem({ lootId: 'CHAMPION_RENTAL_103', storeItemId: 103, count: 3 }),
    skinShard({ lootId: 'CHAMPION_SKIN_RENTAL_103001', count: 4 }),
    skinShard({ lootId: 'CHAMPION_SKIN_RENTAL_157001', localizedName: '疾风剑豪 亚索 皮肤碎片', storeItemId: 157001, disenchantValue: 900, count: 1 }),
  ]
  const picks = items.map((item) => ({ lootId: item.lootId, count: item.count }))
  const plan = buildPlan(items, picks, 'reroll')
  assert.equal(plan.ok, true)
  assert.equal(plan.useCount, 6)
  assert.equal(plan.leftoverCount, 2)
  assert.deepEqual(plan.groups.map((group) => group.kind), ['champion', 'skin'])
  assert.deepEqual(plan.groups.map((group) => group.kindLabel), ['英雄碎片', '皮肤碎片'])
  assert.deepEqual(plan.groups[1].lootIds, [
    'CHAMPION_SKIN_RENTAL_103001',
    'CHAMPION_SKIN_RENTAL_103001',
    'CHAMPION_SKIN_RENTAL_103001',
  ])
  assert.equal(plan.leftoverItems.length, 2)
  assert.equal(plan.leftoverItems.find((item) => item.lootId === 'CHAMPION_SKIN_RENTAL_103001').count, 1)
  assert.equal(plan.leftoverItems.find((item) => item.lootId === 'CHAMPION_SKIN_RENTAL_157001').count, 1)

  const split = buildPlan(
    [normalizedItem({ lootId: 'CHAMPION_RENTAL_103', count: 2 }), skinShard({ count: 2 })],
    [{ lootId: 'CHAMPION_RENTAL_103', count: 2 }, { lootId: 'CHAMPION_SKIN_RENTAL_103001', count: 2 }],
    'reroll'
  )
  assert.equal(split.ok, false)
  assert.equal(split.errors[0].code, 'NOT_ENOUGH')
  assert.equal(split.groups.length, 0)
})

test('混合三合一按组使用对应配方执行，并识别皮肤产出', async () => {
  const items = [
    normalizedItem({ lootId: 'CHAMPION_RENTAL_103', storeItemId: 103, count: 3 }),
    skinShard({ lootId: 'CHAMPION_SKIN_RENTAL_103001', count: 3 }),
  ]
  const plan = buildPlan(items, items.map((item) => ({ lootId: item.lootId, count: 3 })), 'reroll')
  const calls = []
  const cache = {}
  const request = async (conn, path, options = {}) => {
    calls.push({ path, method: options.method, body: options.body })
    if (path.startsWith('/lol-loot/v1/recipes/initial-item/')) {
      if (path.includes('CHAMPION_SKIN_RENTAL')) return { status: 200, json: [SKIN_REROLL_RECIPE] }
      return { status: 200, json: [REROLL_RECIPE] }
    }
    if (path.includes('SKIN_RENTAL_reroll/craft')) {
      return {
        status: 200,
        json: {
          added: [{
            deltaCount: 1,
            playerLoot: {
              type: 'SKIN',
              lootId: 'SKIN_103001',
              localizedName: '九尾妖狐 阿狸 皮肤',
              storeItemId: 103001,
              tilePath: '/lol-game-data/assets/v1/champion-splashes/103/103001.jpg',
              redeemableStatus: 'ALREADY_OWNED',
            },
          }],
        },
      }
    }
    return {
      status: 200,
      json: {
        added: [{
          deltaCount: 1,
          playerLoot: { type: 'CHAMPION', lootId: 'CHAMPION_157', localizedName: '疾风剑豪', storeItemId: 157, redeemableStatus: 'ALREADY_OWNED' },
        }],
      },
    }
  }
  const progress = []
  const result = await executePlan({ conn: { port: 1 }, plan, request, recipeCache: cache, onProgress: (event) => progress.push(event) })
  assert.equal(result.ok, true)
  assert.equal(result.status, 'completed')
  assert.equal(result.steps.length, 2)
  assert.deepEqual(result.steps.map((step) => step.kind), ['champion', 'skin'])
  assert.deepEqual(result.steps.map((step) => step.recipeName), ['CHAMPION_RENTAL_reroll', 'SKIN_RENTAL_reroll'])
  assert.equal(calls.filter((call) => call.path.startsWith('/lol-loot/v1/recipes/initial-item/')).length, 2)
  assert.ok(calls.some((call) => call.path === '/lol-loot/v1/recipes/SKIN_RENTAL_reroll/craft?repeat=1'))
  assert.ok(calls.some((call) => call.path === '/lol-loot/v1/recipes/CHAMPION_RENTAL_reroll/craft?repeat=1'))
  assert.equal(progress[1].current.kindLabel, '皮肤碎片')
  assert.equal(cache.rerollRecipes.skin, 'SKIN_RENTAL_reroll')

  const outcomes = extractOutcomes(result.steps, [], [])
  assert.equal(outcomes.length, 2)
  assert.equal(outcomes[1].kind, 'skin')
  assert.equal(outcomes[1].kindLabel, '永久皮肤')
  assert.equal(outcomes[1].name, '九尾妖狐 阿狸 皮肤')
  assert.equal(outcomes[1].championId, null)
  assert.equal(outcomes[1].iconPath, '/lol-game-data/assets/v1/champion-splashes/103/103001.jpg')
  assert.equal(outcomes[1].owned, true)
})
