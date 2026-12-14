'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const {
  categorizeBlueEssenceItem,
  normalizeInactiveDate,
  buildBlueEssenceOwnedIndex,
  loadBlueEssenceItems,
  CATEGORY_LABELS,
} = require('../core/lcu/blueessence')

function catalogItem(overrides = {}) {
  return {
    inventoryType: 'CHAMPION',
    itemId: 1,
    subInventoryType: null,
    name: '黑暗之女 安妮',
    prices: [{ currency: 'IP', cost: 450 }],
    active: true,
    inactiveDate: null,
    ...overrides,
  }
}

test('blue essence catalog keeps only active items with a positive IP price', async () => {
  const request = async () => ({
    status: 200,
    json: [
      catalogItem(),
      catalogItem({ itemId: 2, prices: [{ currency: 'RP', cost: 1000 }] }),
      catalogItem({ itemId: 3, prices: [{ currency: 'IP', cost: 0 }] }),
      catalogItem({ itemId: 4, active: false }),
    ],
  })
  const result = await loadBlueEssenceItems({ request, collection: { champions: [], summoner: { ip: 1000 } }, catalog: { champions: {}, skins: {} } })
  assert.equal(result.items.length, 1)
  assert.equal(result.items[0].itemId, 1)
  assert.equal(result.balance, 1000)
  assert.equal(result.totalAvailable, 1)
})

test('blue essence categories cover current types and unknown types fall back to other', () => {
  assert.equal(categorizeBlueEssenceItem(catalogItem({ inventoryType: 'CHAMPION' })), 'champion')
  assert.equal(categorizeBlueEssenceItem(catalogItem({ inventoryType: 'CHAMPION_SKIN', subInventoryType: null })), 'skin')
  assert.equal(categorizeBlueEssenceItem(catalogItem({ inventoryType: 'CHAMPION_SKIN', subInventoryType: 'RECOLOR' })), 'chroma')
  assert.equal(categorizeBlueEssenceItem(catalogItem({ inventoryType: 'STATSTONE' })), 'statstone')
  assert.equal(categorizeBlueEssenceItem(catalogItem({ inventoryType: 'SPELL_BOOK_PAGE' })), 'rune')
  assert.equal(categorizeBlueEssenceItem(catalogItem({ inventoryType: 'BUNDLES', subInventoryType: 'RUNE_PAGE_BUNDLE' })), 'rune')
  assert.equal(categorizeBlueEssenceItem(catalogItem({ inventoryType: 'FUTURE_TYPE' })), 'other')
  assert.deepEqual(CATEGORY_LABELS, {
    champion: '英雄',
    skin: '皮肤',
    chroma: '炫彩',
    statstone: '星碑',
    rune: '符文页',
    other: '其他',
  })
})

test('inactive dates normalize sentinels, seconds, ISO strings and far-future placeholders', () => {
  const now = Date.parse('2026-12-10T00:00:00Z')
  assert.deepEqual(normalizeInactiveDate(null, now), { date: null, limited: false })
  assert.deepEqual(normalizeInactiveDate(18446744073709552000, now), { date: null, limited: false })
  assert.deepEqual(normalizeInactiveDate('1893376800', now), { date: new Date(1893376800000), limited: false })
  assert.deepEqual(normalizeInactiveDate('2027-01-06T15:59:00.000Z', now), { date: new Date('2027-01-06T15:59:00.000Z'), limited: true })
  assert.deepEqual(normalizeInactiveDate('2030-10-29T16:00:00.000Z', now), { date: new Date('2030-10-29T16:00:00.000Z'), limited: false })
})

test('owned index maps champions, skins and chroma parent skin ownership', () => {
  const collection = {
    champions: [
      {
        id: 62,
        owned: true,
        skins: [
          { id: 62016, owned: false, chromaList: [{ id: 62018, owned: false }, { id: 62019, owned: true }] },
          { id: 62001, owned: true, chromaList: [] },
        ],
      },
    ],
  }
  const index = buildBlueEssenceOwnedIndex(collection)
  assert.equal(index.champions.has(62), true)
  assert.equal(index.skins.has(62016), false)
  assert.equal(index.skins.has(62001), true)
  assert.deepEqual(index.chromas.get(62018), { skinId: 62016, championId: 62, baseSkinOwned: false, owned: false })
  assert.deepEqual(index.chromas.get(62019), { skinId: 62016, championId: 62, baseSkinOwned: false, owned: true })
})

test('loader merges catalog metadata and marks chroma base skin ownership', async () => {
  const request = async () => ({
    status: 200,
    json: [
      catalogItem({ itemId: 62, name: '孙悟空' }),
      catalogItem({ inventoryType: 'CHAMPION_SKIN', itemId: 62016, subInventoryType: null, name: '永恒之森 孙悟空' }),
      catalogItem({ inventoryType: 'CHAMPION_SKIN', itemId: 62018, subInventoryType: 'RECOLOR', name: '永恒之森 孙悟空 秋临' }),
    ],
  })
  const collection = {
    summoner: { ip: 1285 },
    champions: [{ id: 62, owned: false, skins: [{ id: 62016, owned: false, chromaList: [{ id: 62018, owned: false }] }] }],
  }
  const catalog = {
    champions: { 62: { id: 62, name: '孙悟空', alias: 'MonkeyKing' } },
    skins: { 62016: { id: 62016, name: '永恒之森 孙悟空', championId: 62, championName: '孙悟空', tilePath: '/skin.png', splashPath: '/splash.jpg' } },
  }
  const result = await loadBlueEssenceItems({ request, collection, catalog })
  const chroma = result.items.find((item) => item.itemId === 62018)
  assert.equal(chroma.category, 'chroma')
  assert.equal(chroma.championId, 62)
  assert.equal(chroma.skinId, 62016)
  assert.equal(chroma.baseSkinOwned, false)
  assert.equal(chroma.owned, false)
  assert.equal(chroma.price, 450)
  assert.equal(chroma.imagePath, '/lol-game-data/assets/v1/champion-chroma-images/62/62018.png')
  assert.equal(chroma.skinName, '永恒之森 孙悟空')
})

test('champion items fall back to client splash then icon when no store image', async () => {
  const request = async () => ({
    status: 200,
    json: [
      catalogItem({ itemId: 1 }),
      catalogItem({ itemId: 2, imagePath: '/custom.png' }),
      catalogItem({ itemId: 3, assets: [{ type: 'ICON', path: '/from-assets.png' }] }),
    ],
  })
  const result = await loadBlueEssenceItems({
    request,
    collection: { champions: [], summoner: { ip: 1000 } },
    catalog: { champions: { 1: { id: 1, name: '黑暗之女', alias: 'Annie' } }, skins: {} },
  })
  const byId = new Map(result.items.map((entry) => [entry.itemId, entry]))
  assert.equal(byId.get(1).imagePath, '/lol-game-data/assets/v1/champion/splashes/Annie_0.jpg')
  assert.equal(byId.get(2).imagePath, '/custom.png')
  assert.equal(byId.get(3).imagePath, '/from-assets.png')
})

test('champion items without catalog alias use the champion icon path', async () => {
  const request = async () => ({ status: 200, json: [catalogItem({ itemId: 9 })] })
  const result = await loadBlueEssenceItems({
    request,
    collection: { champions: [], summoner: { ip: 1000 } },
    catalog: { champions: {}, skins: {} },
  })
  assert.equal(result.items[0].imagePath, '/lol-game-data/assets/v1/champion-icons/9.png')
})

test('champion items prefer the catalog base-skin splash over guessed paths', async () => {
  const request = async () => ({ status: 200, json: [catalogItem({ itemId: 1 })] })
  const result = await loadBlueEssenceItems({
    request,
    collection: { champions: [], summoner: { ip: 1000 } },
    catalog: { champions: { 1: { id: 1, name: '黑暗之女', alias: 'Annie', splashPath: '/official-splash.jpg', portraitPath: '/portrait.png' } }, skins: {} },
  })
  const annie = result.items[0]
  assert.equal(annie.imagePath, '/official-splash.jpg')
  assert.equal(annie.splashPath, '/official-splash.jpg')
  assert.equal(annie.tilePath, '')
})

test('chroma image falls back to the unique client chroma preview path', async () => {
  const request = async () => ({
    status: 200,
    json: [
      catalogItem({ inventoryType: 'CHAMPION_SKIN', itemId: 62016, subInventoryType: null, name: '永恒之森 孙悟空' }),
      catalogItem({ inventoryType: 'CHAMPION_SKIN', itemId: 62018, subInventoryType: 'RECOLOR', name: '永恒之森 孙悟空 秋临' }),
    ],
  })
  const collection = {
    summoner: { ip: 1285 },
    champions: [{ id: 62, owned: false, skins: [{ id: 62016, owned: false, chromaList: [{ id: 62018, owned: false }] }] }],
  }
  const catalog = {
    champions: {},
    skins: { 62016: { id: 62016, name: '永恒之森 孙悟空', championId: 62, championName: '孙悟空', tilePath: '/skin-tile.png', splashPath: '/splash.jpg' } },
  }
  const result = await loadBlueEssenceItems({ request, collection, catalog })
  const chroma = result.items.find((item) => item.itemId === 62018)
  assert.equal(chroma.imagePath, '/lol-game-data/assets/v1/champion-chroma-images/62/62018.png')
  assert.equal(chroma.splashPath, '/splash.jpg')
  assert.equal(chroma.skinName, '永恒之森 孙悟空')
})

test('chroma image prefers the unique client preview over the store chromaPath', async () => {
  const request = async () => ({
    status: 200,
    json: [
      catalogItem({ inventoryType: 'CHAMPION_SKIN', itemId: 62016, subInventoryType: null, name: '永恒之森 孙悟空' }),
      catalogItem({
        inventoryType: 'CHAMPION_SKIN',
        itemId: 62018,
        subInventoryType: 'RECOLOR',
        name: '永恒之森 孙悟空 秋临',
        chromaPath: '/chroma.png',
        imagePath: '/chroma-image.png',
      }),
    ],
  })
  const collection = {
    summoner: { ip: 1285 },
    champions: [{ id: 62, owned: false, skins: [{ id: 62016, owned: false, chromaList: [{ id: 62018, owned: false }] }] }],
  }
  const catalog = {
    champions: {},
    skins: { 62016: { id: 62016, name: '永恒之森 孙悟空', championId: 62, championName: '孙悟空', tilePath: '/skin-tile.png', splashPath: '/splash.jpg' } },
  }
  const result = await loadBlueEssenceItems({ request, collection, catalog })
  const chroma = result.items.find((item) => item.itemId === 62018)
  assert.equal(chroma.imagePath, '/lol-game-data/assets/v1/champion-chroma-images/62/62018.png')
  assert.equal(chroma.chromaFallbackPath, '/chroma.png')
  assert.equal(chroma.splashPath, '/splash.jpg')
})

test('statstone and rune page ownership come from the client inventory, not the catalog', async () => {
  const conn = { port: 12345, token: 'test' }
  const calls = []
  const request = async (_conn, apiPath) => {
    calls.push(apiPath)
    if (apiPath === '/lol-inventory/v2/inventory/STATSTONE') {
      return { status: 200, json: [{ itemId: 66600148, owned: true, inventoryType: 'STATSTONE' }, { itemId: 66600149, owned: false }] }
    }
    if (apiPath === '/lol-inventory/v2/inventory/SPELL_BOOK_PAGE') {
      return { status: 200, json: [{ itemId: 1, owned: true, inventoryType: 'SPELL_BOOK_PAGE' }] }
    }
    return {
      status: 200,
      json: [
        catalogItem({ inventoryType: 'STATSTONE', itemId: 66600148, name: '阿狸 - 基础星碑', prices: [{ currency: 'IP', cost: 2500 }] }),
        catalogItem({ inventoryType: 'STATSTONE', itemId: 66600149, name: '布兰德 - 基础星碑', prices: [{ currency: 'IP', cost: 2500 }] }),
        catalogItem({ inventoryType: 'SPELL_BOOK_PAGE', itemId: 1, name: '额外的符文页', prices: [{ currency: 'IP', cost: 6300 }] }),
      ],
    }
  }
  const result = await loadBlueEssenceItems({ conn, request, collection: { champions: [], summoner: { ip: 1000 } }, catalog: { champions: {}, skins: {} }, force: true })
  const byId = new Map(result.items.map((item) => [item.itemId, item]))
  assert.equal(byId.get(66600148).owned, true)
  assert.equal(byId.get(66600149).owned, false)
  assert.equal(byId.get(1).owned, true)
  assert.ok(calls.includes('/lol-inventory/v2/inventory/STATSTONE'))
  assert.ok(calls.includes('/lol-inventory/v2/inventory/SPELL_BOOK_PAGE'))
})

test('inventory failures keep the catalog owned fallback instead of throwing', async () => {
  const conn = { port: 12346, token: 'test' }
  const request = async (_conn, apiPath) => {
    if (apiPath.startsWith('/lol-inventory/')) return { status: 500, json: null }
    return {
      status: 200,
      json: [
        catalogItem({ inventoryType: 'STATSTONE', itemId: 66600148, name: '阿狸 - 基础星碑', prices: [{ currency: 'IP', cost: 2500 }], owned: true }),
      ],
    }
  }
  const result = await loadBlueEssenceItems({ conn, request, collection: { champions: [], summoner: { ip: 1000 } }, catalog: { champions: {}, skins: {} }, force: true })
  assert.equal(result.items[0].owned, true)
})

test('owned all champion statstone bundle grants every base statstone', async () => {
  const conn = { port: 12348, token: 'test' }
  const request = async (_conn, apiPath) => {
    if (apiPath === '/lol-inventory/v2/inventory/STATSTONE') {
      return { status: 200, json: [{ itemId: 66700002, owned: true, inventoryType: 'STATSTONE' }] }
    }
    return {
      status: 200,
      json: [
        catalogItem({
          inventoryType: 'STATSTONE',
          itemId: 66700002,
          name: '全英雄基础星碑礼包',
          prices: [{ currency: 'IP', cost: 14750 }],
          tags: ['eternals-series-starter'],
        }),
        catalogItem({
          inventoryType: 'STATSTONE',
          itemId: 66600148,
          name: '阿狸 - 基础星碑',
          prices: [{ currency: 'IP', cost: 2500 }],
          tags: ['mage', 'assassin', 'eternals-series-starter'],
        }),
        catalogItem({
          inventoryType: 'STATSTONE',
          itemId: 66600001,
          name: '亚托克斯 - 第一系列星碑',
          prices: [{ currency: 'IP', cost: 2500 }],
          tags: ['fighter', 'eternals-series-1'],
        }),
      ],
    }
  }
  const result = await loadBlueEssenceItems({ conn, request, collection: { champions: [], summoner: { ip: 1000 } }, catalog: { champions: {}, skins: {} }, force: true })
  const byId = new Map(result.items.map((item) => [item.itemId, item]))
  assert.equal(byId.get(66700002).owned, true)
  assert.equal(byId.get(66600148).owned, true)
  assert.equal(byId.get(66600001).owned, false)
})

test('base statstones stay unowned when the bundle is not owned', async () => {
  const conn = { port: 12349, token: 'test' }
  const request = async (_conn, apiPath) => {
    if (apiPath === '/lol-inventory/v2/inventory/STATSTONE') return { status: 200, json: [] }
    return {
      status: 200,
      json: [
        catalogItem({
          inventoryType: 'STATSTONE',
          itemId: 66700002,
          name: '全英雄基础星碑礼包',
          prices: [{ currency: 'IP', cost: 14750 }],
          tags: ['eternals-series-starter'],
        }),
        catalogItem({
          inventoryType: 'STATSTONE',
          itemId: 66600148,
          name: '阿狸 - 基础星碑',
          prices: [{ currency: 'IP', cost: 2500 }],
          tags: ['mage', 'eternals-series-starter'],
        }),
      ],
    }
  }
  const result = await loadBlueEssenceItems({ conn, request, collection: { champions: [], summoner: { ip: 1000 } }, catalog: { champions: {}, skins: {} }, force: true })
  const byId = new Map(result.items.map((item) => [item.itemId, item]))
  assert.equal(byId.get(66700002).owned, false)
  assert.equal(byId.get(66600148).owned, false)
})

test('rune page bundle ownership comes from the client purchase widget, not the empty bundle inventory', async () => {
  const conn = { port: 12350, token: 'test' }
  const calls = []
  const request = async (_conn, apiPath) => {
    calls.push(apiPath)
    if (apiPath.startsWith('/lol-purchase-widget/v1/purchasable-item')) {
      return { status: 200, json: { item: { owned: true }, purchaseOptions: [], validationErrors: [{ id: 'validation.item.owned' }] } }
    }
    if (apiPath === '/lol-inventory/v2/inventory/BUNDLES') return { status: 200, json: [] }
    return {
      status: 200,
      json: [catalogItem({ inventoryType: 'BUNDLES', subInventoryType: 'RUNE_PAGE_BUNDLE', itemId: 245, name: '符文页X2大礼包', prices: [{ currency: 'IP', cost: 12600 }] })],
    }
  }
  const result = await loadBlueEssenceItems({ conn, request, collection: { champions: [], summoner: { ip: 100000 } }, catalog: { champions: {}, skins: {} }, force: true })
  assert.equal(result.items[0].owned, true)
  assert.ok(calls.some((path) => path.includes('inventoryType=BUNDLES') && path.includes('itemId=245')))
  assert.equal(calls.includes('/lol-inventory/v2/inventory/BUNDLES'), false)
})

test('collection categories never trigger inventory ownership requests', async () => {
  const conn = { port: 12347, token: 'test' }
  const calls = []
  const request = async (_conn, apiPath) => {
    calls.push(apiPath)
    return {
      status: 200,
      json: [
        catalogItem({ itemId: 62, name: '孙悟空' }),
        catalogItem({ inventoryType: 'CHAMPION_SKIN', itemId: 62016, name: '永恒之森 孙悟空' }),
      ],
    }
  }
  await loadBlueEssenceItems({ conn, request, collection: { champions: [], summoner: { ip: 1000 } }, catalog: { champions: {}, skins: {} }, force: true })
  assert.deepEqual(calls, ['/lol-store/v1/catalog'])
})
