'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createLootService, registerLootIpc } = require('../electron/loot-service')

const ROOT = path.resolve(__dirname, '..')

function rawShard(id, name, count, value, upgrade) {
  return {
    type: 'CHAMPION_RENTAL',
    lootId: `CHAMPION_RENTAL_${id}`,
    localizedName: name,
    count,
    storeItemId: id,
    disenchantValue: value,
    disenchantRecipeName: 'CHAMPION_RENTAL_disenchant',
    upgradeEssenceValue: upgrade,
    upgradeEssenceName: 'CURRENCY_champion',
    redeemableStatus: 'ALREADY_OWNED',
  }
}

function elevenRaw() {
  return [
    rawShard(103, '九尾妖狐', 4, 90, 270),
    rawShard(157, '疾风剑豪', 3, 270, 810),
    rawShard(99, '光辉女郎', 2, 630, 1890),
    rawShard(64, '盲僧', 2, 1260, 3780),
  ]
}

const REROLL_RECIPE = {
  recipeName: 'CHAMPION_RENTAL_reroll',
  type: 'REROLL',
  description: 'Requires 3 Champion Permanents or Shards',
  slots: [{ quantity: 3 }],
  outputs: [{ lootName: 'CHAMPION_157', quantity: 1 }],
}

function picksFrom(raw) {
  return raw.map((item) => ({ lootId: item.lootId, count: item.count }))
}

test('loot service lists shards, summarizes and previews the 11-to-9 plan', async () => {
  const raw = elevenRaw()
  const calls = []
  let wallet = 5000
  const request = async (conn, apiPath) => {
    calls.push(apiPath)
    if (apiPath === '/lol-loot/v1/player-loot') return { status: 200, json: JSON.parse(JSON.stringify(raw)) }
    if (apiPath === '/lol-inventory/v1/wallet/IP') return { status: 200, json: { lol_blue_essence: wallet } }
    if (apiPath === '/lol-loot/v1/refresh?force=true') return { status: 200, json: {} }
    return { status: 404, json: null }
  }
  const service = createLootService({
    discover: async () => ({ port: 51000 }),
    request,
    clearCollectionCache: () => {},
  })
  const listed = await service.list({ force: true })
  assert.equal(listed.items.length, 4)
  assert.equal(listed.summary.shardTotal, 11)
  assert.equal(listed.summary.totalBlueEssence, 4950)
  assert.equal(listed.wallet.ip, 5000)
  assert.equal(calls[0], '/lol-loot/v1/refresh?force=true')
  assert.equal(calls.filter((p) => p === '/lol-loot/v1/player-loot').length, 1)

  const preview = await service.preview({ mode: 'reroll', picks: picksFrom(raw) })
  assert.equal(preview.ok, true)
  assert.equal(preview.useCount, 9)
  assert.equal(preview.leftoverCount, 2)
  assert.equal(preview.groups.length, 3)
  assert.equal(preview.leftoverItems[0].lootId, 'CHAMPION_RENTAL_64')
  assert.equal(preview.wallet.ip, 5000)
  assert.match(preview.fingerprint, /^reroll;11;9;2;4950;/)
  assert.equal(calls.filter((p) => p === '/lol-loot/v1/player-loot').length, 1)
})

test('loot service reroll executes groups, refreshes and returns outcomes plus leftover shards', async () => {
  const raw = elevenRaw()
  const wal = { ip: 5000 }
  const progress = []
  const craftBodies = []
  let cleared = 0
  const craftResults = [
    [157, '疾风剑豪'],
    [99, '光辉女郎'],
    [64, '盲僧'],
  ]
  const request = async (conn, apiPath, options = {}) => {
    if (apiPath === '/lol-loot/v1/player-loot') return { status: 200, json: JSON.parse(JSON.stringify(raw)) }
    if (apiPath === '/lol-inventory/v1/wallet/IP') return { status: 200, json: { lol_blue_essence: wal.ip } }
    if (apiPath === '/lol-loot/v1/refresh?force=true') return { status: 200, json: {} }
    if (apiPath === '/lol-loot/v1/recipes/initial-item/CHAMPION_RENTAL_103') return { status: 200, json: [REROLL_RECIPE] }
    if (apiPath === '/lol-loot/v1/recipes/CHAMPION_RENTAL_reroll/craft?repeat=1') {
      craftBodies.push(options.body)
      for (const lootId of options.body) {
        const row = raw.find((item) => item.lootId === lootId)
        row.count -= 1
      }
      const [championId, name] = craftResults[craftBodies.length - 1]
      return {
        status: 200,
        json: {
          added: [
            {
              deltaCount: 1,
              playerLoot: {
                type: 'CHAMPION',
                lootId: `CHAMPION_${championId}`,
                localizedName: name,
                storeItemId: championId,
                redeemableStatus: championId === 64 ? 'REDEEMABLE' : 'ALREADY_OWNED',
              },
            },
          ],
        },
      }
    }
    return { status: 404, json: null }
  }
  const service = createLootService({
    discover: async () => ({ port: 51001 }),
    request,
    clearCollectionCache: () => { cleared += 1 },
    onProgress: (event) => progress.push(event),
  })

  const preview = await service.preview({ mode: 'reroll', picks: picksFrom(raw) })
  const result = await service.start({
    mode: 'reroll',
    picks: picksFrom(raw),
    expectedFingerprint: preview.fingerprint,
  })

  assert.equal(result.status, 'completed')
  assert.equal(result.ok, true)
  assert.equal(result.completedSteps, 3)
  assert.equal(result.completedCount, 3)
  assert.equal(result.outcomes.length, 3)
  assert.deepEqual(result.outcomes.map((item) => item.name), ['疾风剑豪', '光辉女郎', '盲僧'])
  assert.equal(result.outcomes[2].owned, false)
  assert.equal(result.leftoverCount, 2)
  assert.equal(result.leftoverItems[0].lootId, 'CHAMPION_RENTAL_64')
  assert.equal(result.leftoverItems[0].count, 2)
  assert.equal(result.snapshot.items.length, 1)
  assert.equal(result.snapshot.items[0].count, 2)
  assert.equal(result.snapshot.summary.shardTotal, 2)
  assert.equal(result.gainedBlueEssence, 0)
  assert.equal(result.walletBefore.ip, 5000)
  assert.equal(result.walletAfter.ip, 5000)
  assert.equal(cleared, 1)
  assert.deepEqual(progress.map((event) => event.done), [0, 1, 2, 3])
  assert.equal(progress[0].mode, 'reroll')
  assert.equal(craftBodies.length, 3)
  assert.deepEqual(craftBodies[0], ['CHAMPION_RENTAL_103', 'CHAMPION_RENTAL_103', 'CHAMPION_RENTAL_103'])
  assert.equal(service.status().running, false)
})

test('loot service stops before crafting when the preview is stale', async () => {
  const raw = [rawShard(103, '九尾妖狐', 2, 90, 270)]
  let craftCalls = 0
  const request = async (conn, apiPath, options = {}) => {
    if (apiPath === '/lol-loot/v1/player-loot') return { status: 200, json: JSON.parse(JSON.stringify(raw)) }
    if (apiPath === '/lol-inventory/v1/wallet/IP') return { status: 200, json: { lol_blue_essence: 5000 } }
    if (apiPath === '/lol-loot/v1/refresh?force=true') return { status: 200, json: {} }
    if (apiPath.includes('/craft') || options.method === 'POST') {
      craftCalls += 1
      return { status: 200, json: {} }
    }
    return { status: 404, json: null }
  }
  const service = createLootService({ discover: async () => ({ port: 51002 }), request, clearCollectionCache: () => {} })
  const picks = [{ lootId: 'CHAMPION_RENTAL_103', count: 2 }]
  const preview = await service.preview({ mode: 'disenchant', picks })
  raw[0].disenchantValue = 180
  const result = await service.start({ mode: 'disenchant', picks, expectedFingerprint: preview.fingerprint })
  assert.equal(result.status, 'failed')
  assert.equal(result.stale, true)
  assert.equal(result.failures[0].code, 'LOOT_CHANGED')
  assert.equal(craftCalls, 0)
  assert.equal(result.snapshot.items[0].disenchantValue, 180)

  raw[0].count = 1
  const insufficient = await service.start({ mode: 'disenchant', picks, expectedFingerprint: preview.fingerprint })
  assert.equal(insufficient.status, 'failed')
  assert.equal(insufficient.failures[0].code, 'ITEM_CHANGED')
  assert.equal(craftCalls, 0)
})

test('loot service disenchant returns actual essence and completed items', async () => {  const raw = [rawShard(103, '九尾妖狐', 2, 90, 270)]
  const wal = { ip: 5000 }
  const request = async (conn, apiPath, options = {}) => {
    if (apiPath === '/lol-loot/v1/player-loot') return { status: 200, json: JSON.parse(JSON.stringify(raw)) }
    if (apiPath === '/lol-inventory/v1/wallet/IP') return { status: 200, json: { lol_blue_essence: wal.ip } }
    if (apiPath === '/lol-loot/v1/refresh?force=true') return { status: 200, json: {} }
    if (apiPath === '/lol-loot/v1/recipes/CHAMPION_RENTAL_disenchant/craft?repeat=2') {
      raw[0].count = 0
      wal.ip += 180
      return {
        status: 200,
        json: {
          added: [{ deltaCount: 180, playerLoot: { lootId: 'CURRENCY_champion', type: 'CURRENCY' } }],
          removed: [{ deltaCount: 2, playerLoot: { lootId: 'CHAMPION_RENTAL_103' } }],
        },
      }
    }
    return { status: 404, json: null }
  }
  const service = createLootService({ discover: async () => ({ port: 51003 }), request, clearCollectionCache: () => {} })
  const result = await service.start({ mode: 'disenchant', picks: [{ lootId: 'CHAMPION_RENTAL_103', count: 2 }] })
  assert.equal(result.status, 'completed')
  assert.equal(result.gainedBlueEssence, 180)
  assert.equal(result.completedItems.length, 1)
  assert.equal(result.completedItems[0].count, 2)
  assert.equal(result.completedItems[0].gainedBlueEssence, 180)
  assert.equal(result.walletAfter.ip, 5180)
  assert.equal(result.snapshot.items.length, 0)
  assert.equal(result.outcomes.length, 0)
})

test('loot IPC and preload expose list, preview, start and progress', async () => {
  const handlers = new Map()
  const calls = []
  registerLootIpc((channel, fn) => handlers.set(channel, fn), {
    list: async (payload) => calls.push(['list', payload]),
    preview: async (payload) => calls.push(['preview', payload]),
    start: async (payload) => calls.push(['start', payload]),
  })
  await handlers.get('loot:list')({ force: true })
  await handlers.get('loot:preview')({ mode: 'reroll', picks: [] })
  await handlers.get('loot:start')({ mode: 'reroll', picks: [], expectedFingerprint: 'x' })
  assert.deepEqual(calls.map(([name]) => name), ['list', 'preview', 'start'])

  const preload = fs.readFileSync(path.join(ROOT, 'electron/preload.js'), 'utf8')
  assert.match(preload, /lootList:/)
  assert.match(preload, /lootPreview:/)
  assert.match(preload, /lootStart:/)
  assert.match(preload, /onLootProgress:/)

  const main = fs.readFileSync(path.join(ROOT, 'electron/main.js'), 'utf8')
  assert.match(main, /registerLootIpc\(handle, lootService\)/)
  assert.match(main, /'loot:progress'/)
})

test('loot service disenchants permanent champions with their own recipe and reports orange essence', async () => {
  const raw = [
    {
      type: 'CHAMPION',
      lootId: 'CHAMPION_103',
      localizedName: '九尾妖狐 阿狸',
      count: 1,
      storeItemId: 103,
      disenchantValue: 90,
      disenchantRecipeName: 'CHAMPION_disenchant',
      redeemableStatus: 'ALREADY_OWNED',
    },
    {
      type: 'SKIN_RENTAL',
      lootId: 'CHAMPION_SKIN_RENTAL_103001',
      localizedName: '九尾妖狐 阿狸 皮肤碎片',
      count: 1,
      disenchantValue: 270,
      disenchantRecipeName: 'SKIN_RENTAL_disenchant',
      redeemableStatus: 'REDEEMABLE',
    },
  ]
  const calls = []
  const request = async (conn, apiPath, options = {}) => {
    if (apiPath === '/lol-loot/v1/player-loot') return { status: 200, json: JSON.parse(JSON.stringify(raw)) }
    if (apiPath === '/lol-inventory/v1/wallet/IP') return { status: 200, json: { lol_blue_essence: 5000 } }
    if (apiPath === '/lol-loot/v1/refresh?force=true') return { status: 200, json: {} }
    if (apiPath.includes('/craft')) {
      calls.push({ path: apiPath, body: options.body })
      const isChampion = options.body[0] === 'CHAMPION_103'
      return {
        status: 200,
        json: {
          added: [
            isChampion
              ? { deltaCount: 90, playerLoot: { lootId: 'CURRENCY_champion', type: 'CURRENCY' } }
              : { deltaCount: 270, playerLoot: { lootId: 'CURRENCY_cosmetic', type: 'CURRENCY' } },
          ],
        },
      }
    }
    return { status: 404, json: null }
  }
  const service = createLootService({ discover: async () => ({ port: 51004 }), request, clearCollectionCache: () => {} })
  const listed = await service.list({ force: true })
  assert.equal(listed.items.length, 2)
  assert.equal(listed.summary.totalBlueEssence, 90)
  assert.equal(listed.summary.totalOrangeEssence, 270)
  assert.equal(listed.summary.rerollGroups, 0)
  const result = await service.start({
    mode: 'disenchant',
    picks: raw.map((item) => ({ lootId: item.lootId, count: item.count })),
  })
  assert.equal(result.status, 'completed')
  assert.equal(result.gainedBlueEssence, 90)
  assert.equal(result.gainedOrangeEssence, 270)
  assert.deepEqual(calls.map((call) => call.path), [
    '/lol-loot/v1/recipes/CHAMPION_disenchant/craft?repeat=1',
    '/lol-loot/v1/recipes/SKIN_RENTAL_disenchant/craft?repeat=1',
  ])
  assert.equal(result.completedItems.length, 2)
  assert.equal(result.completedItems[1].currency, 'orange')
  assert.equal(result.completedItems[1].gainedOrangeEssence, 270)
})
