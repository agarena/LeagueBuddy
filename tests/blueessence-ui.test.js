'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const { transformSync } = require('esbuild')

const ROOT = path.resolve(__dirname, '..')

function load(filename) {
  filename = path.join(ROOT, filename)
  const { code } = transformSync(fs.readFileSync(filename, 'utf8'), { loader: filename.endsWith('.jsx') ? 'jsx' : 'js', format: 'cjs', target: 'node18', jsx: 'automatic' })
  const loaded = new Module(filename, module)
  loaded.filename = filename
  loaded.paths = Module._nodeModulePaths(path.dirname(filename))
  loaded._compile(code, filename)
  return loaded.exports
}

const {
  buildBlueEssenceCategories,
  buildBlueEssenceChromaCards,
  buildBlueEssencePriceOptions,
  buildBlueEssenceSkinItems,
  calculateSelection,
  filterBlueEssenceView,
  formatBlueEssence,
} = load('src/lib/blueEssence.js')

function item(overrides = {}) {
  return {
    key: 'CHAMPION_SKIN:RECOLOR:1',
    inventoryType: 'CHAMPION_SKIN',
    itemId: 1,
    subInventoryType: 'RECOLOR',
    category: 'chroma',
    categoryLabel: '炫彩',
    name: '永恒之森 孙悟空 秋临',
    championId: 62,
    championName: '孙悟空',
    skinId: 62016,
    baseSkinOwned: false,
    price: 2000,
    currency: 'IP',
    owned: false,
    limited: false,
    imagePath: '/lol-game-data/assets/v1/champion/splashes/MonkeyKing_0.jpg',
    splashPath: '',
    tilePath: '',
    ...overrides,
  }
}

function skin(overrides = {}) {
  return item({ key: 'skin-base', category: 'skin', categoryLabel: '皮肤', subInventoryType: '', itemId: 62016, skinId: 62016, name: '永恒之森 孙悟空', price: 5000, baseSkinOwned: null, splashPath: '/splash.jpg', ...overrides })
}

test('blue essence chroma cards group chromas under their carrier skin without sharing skin item data', () => {
  const base = skin({ owned: true })
  const chromaA = item({ key: 'chroma-a', itemId: 1, name: '永恒之森 孙悟空 秋临', owned: false })
  const chromaB = item({ key: 'chroma-b', itemId: 2, name: '永恒之森 孙悟空 冬雪', owned: true })
  const orphanA = item({ key: 'orphan-a', skinId: 63001, championId: 63, championName: '莫甘娜', name: '黑棘 莫甘娜 甲', owned: true, baseSkinOwned: true })
  const orphanB = item({ key: 'orphan-b', skinId: 63001, championId: 63, championName: '莫甘娜', name: '黑棘 莫甘娜 乙', owned: true, baseSkinOwned: true })
  const cards = buildBlueEssenceChromaCards([chromaA, base, chromaB, orphanA, orphanB])

  assert.equal(cards.length, 2)
  const normal = cards.find((card) => card.skinId === 62016)
  assert.equal(normal.carrier.key, 'skin-base')
  assert.deepEqual(normal.chromas.map((entry) => entry.key).sort(), ['chroma-a', 'chroma-b'])
  assert.equal(normal.baseOwned, true)
  assert.equal(normal.chromaOwned, 1)
  assert.equal(normal.chromaTotal, 2)
  assert.equal(normal.unownedCount, 1)
  assert.equal(normal.artPath, '/splash.jpg')
  assert.equal(normal.hasBaseInStore, true)
  assert.equal('owned' in normal, false)
  assert.equal('price' in normal, false)

  const orphan = cards.find((card) => card.skinId === 63001)
  assert.equal(orphan.carrier, null)
  assert.equal(orphan.name, '黑棘 莫甘娜')
  assert.equal(orphan.hasBaseInStore, false)
  assert.equal(orphan.baseOwned, true)
  assert.equal(orphan.unownedCount, 0)
})

test('chroma carrier card uses the skin name instead of the first chroma full name', () => {
  const withSkinName = item({
    key: 'chroma-79028',
    itemId: 79028,
    skinId: 79020,
    championId: 79,
    championName: '酒桶',
    name: '太空律动 “电音酒桶” 古拉加斯 彩虹摇摇乐',
    skinName: '太空律动 “电音酒桶” 古拉加斯',
  })
  const cardWithName = buildBlueEssenceChromaCards([withSkinName])[0]
  assert.equal(cardWithName.name, '太空律动 “电音酒桶” 古拉加斯')

  const withoutSkinName = item({
    key: 'chroma-79021',
    itemId: 79021,
    skinId: 79020,
    championId: 79,
    championName: '酒桶',
    name: '太空律动 “电音酒桶” 古拉加斯 草莓摇摇乐',
  })
  const cardWithoutName = buildBlueEssenceChromaCards([withoutSkinName])[0]
  assert.equal(cardWithoutName.name, '太空律动 “电音酒桶” 古拉加斯')
})

test('blue essence keeps skin items and chroma carrier cards as two independent lists', () => {
  const baseA = skin({ key: 'skin-a', itemId: 62016, skinId: 62016, owned: false })
  const chromaA = item({ key: 'chroma-a', itemId: 1, skinId: 62016, owned: false, baseSkinOwned: false })
  const baseB = skin({ key: 'skin-b', itemId: 63001, skinId: 63001, championId: 63, championName: '莫甘娜', name: '黑棘 莫甘娜', owned: true })
  const chromaB = item({ key: 'chroma-b', itemId: 2, skinId: 63001, championId: 63, championName: '莫甘娜', name: '黑棘 莫甘娜 甲', owned: false, baseSkinOwned: true })
  const baseC = skin({ key: 'skin-c', itemId: 64001, skinId: 64001, championId: 64, championName: '莫甘娜', name: '黑棘 莫甘娜 至臻', owned: true })
  const chromaC = item({ key: 'chroma-c', itemId: 3, skinId: 64001, championId: 64, championName: '莫甘娜', name: '黑棘 莫甘娜 至臻 甲', owned: true, baseSkinOwned: true })
  const baseD = skin({ key: 'skin-d', itemId: 65001, skinId: 65001, championId: 65, championName: '阿狸', name: '偶像歌手 阿狸', owned: false })
  const orphan = item({ key: 'orphan', itemId: 4, skinId: 66001, championId: 66, championName: '娑娜', name: '琴瑟仙女 娑娜 甲', owned: false, baseSkinOwned: false })
  const champion = item({ key: 'champion', category: 'champion', categoryLabel: '英雄', name: '孙悟空', championId: 62, skinId: null, baseSkinOwned: null })
  const statstone = item({ key: 'stat', category: 'statstone', categoryLabel: '星碑', name: '星碑 · 万象', championId: null, skinId: null, baseSkinOwned: null })
  const rune = item({ key: 'rune', category: 'rune', categoryLabel: '符文页', name: '符文页 · 进阶', championId: null, skinId: null, baseSkinOwned: null })
  const other = item({ key: 'other', category: 'other', categoryLabel: '其他', name: '传送门万能卡', championId: null, skinId: null, baseSkinOwned: null })
  const items = [baseA, chromaA, baseB, chromaB, baseC, chromaC, baseD, orphan, champion, statstone, rune, other]
  const skins = buildBlueEssenceSkinItems(items)
  const chromas = buildBlueEssenceChromaCards(items)

  assert.deepEqual(skins.map((entry) => entry.key).sort(), ['skin-a', 'skin-b', 'skin-c', 'skin-d'])
  assert.deepEqual(chromas.map((card) => card.skinId).sort((a, b) => a - b), [62016, 63001, 64001, 66001])

  const all = filterBlueEssenceView(items, skins, chromas, {})
  assert.deepEqual(all.skins.map((entry) => entry.key).sort(), ['skin-a', 'skin-b', 'skin-c', 'skin-d'])
  assert.deepEqual(all.chromas.map((card) => card.skinId).sort((a, b) => a - b), [62016, 63001, 66001])
  assert.deepEqual(all.others.map((entry) => entry.key).sort(), ['champion', 'other', 'rune', 'stat'])

  const onlySkin = filterBlueEssenceView(items, skins, chromas, { category: 'skin' })
  assert.equal(onlySkin.skins.length, 4)
  assert.equal(onlySkin.chromas.length, 0)
  assert.equal(onlySkin.others.length, 0)

  const onlyChroma = filterBlueEssenceView(items, skins, chromas, { category: 'chroma' })
  assert.equal(onlyChroma.skins.length, 0)
  assert.equal(onlyChroma.chromas.length, 3)
  assert.equal(onlyChroma.others.length, 0)

  assert.deepEqual(filterBlueEssenceView(items, skins, chromas, { category: 'champion' }).others.map((entry) => entry.key), ['champion'])
  assert.deepEqual(filterBlueEssenceView(items, skins, chromas, { category: 'statstone' }).others.map((entry) => entry.key), ['stat'])

  assert.deepEqual(buildBlueEssenceCategories(items, skins, chromas), [
    ['all', '全部', 12],
    ['champion', '英雄', 1],
    ['skin', '皮肤', 4],
    ['chroma', '炫彩', 4],
    ['statstone', '星碑', 1],
    ['rune', '符文页', 1],
    ['other', '其他', 1],
  ])
})

test('blue essence ownership filter applies to skin items and chroma cards separately', () => {
  const baseA = skin({ key: 'skin-a', itemId: 62016, skinId: 62016, owned: false })
  const chromaA = item({ key: 'chroma-a', itemId: 1, skinId: 62016, owned: false, baseSkinOwned: false })
  const baseB = skin({ key: 'skin-b', itemId: 63001, skinId: 63001, championId: 63, championName: '莫甘娜', name: '黑棘 莫甘娜', owned: true })
  const chromaB = item({ key: 'chroma-b', itemId: 2, skinId: 63001, championId: 63, championName: '莫甘娜', name: '黑棘 莫甘娜 甲', owned: false, baseSkinOwned: true })
  const baseC = skin({ key: 'skin-c', itemId: 64001, skinId: 64001, championId: 64, championName: '莫甘娜', name: '黑棘 莫甘娜 至臻', owned: true })
  const chromaC = item({ key: 'chroma-c', itemId: 3, skinId: 64001, championId: 64, championName: '莫甘娜', name: '黑棘 莫甘娜 至臻 甲', owned: true, baseSkinOwned: true })
  const items = [baseA, chromaA, baseB, chromaB, baseC, chromaC]
  const skins = buildBlueEssenceSkinItems(items)
  const chromas = buildBlueEssenceChromaCards(items)

  const unowned = filterBlueEssenceView(items, skins, chromas, { owned: false })
  assert.deepEqual(unowned.skins.map((entry) => entry.key), ['skin-a'])
  assert.deepEqual(unowned.chromas.map((card) => card.skinId).sort((a, b) => a - b), [62016, 63001])

  const owned = filterBlueEssenceView(items, skins, chromas, { owned: true })
  assert.deepEqual(owned.skins.map((entry) => entry.key).sort(), ['skin-b', 'skin-c'])
  assert.deepEqual(owned.chromas.map((card) => card.skinId), [64001])
})

test('base skin filter only applies to the chroma list', () => {
  const baseA = skin({ key: 'skin-a', itemId: 62016, skinId: 62016, owned: false })
  const chromaA = item({ key: 'chroma-a', itemId: 1, skinId: 62016, owned: false, baseSkinOwned: false })
  const baseB = skin({ key: 'skin-b', itemId: 63001, skinId: 63001, championId: 63, championName: '莫甘娜', name: '黑棘 莫甘娜', owned: true })
  const chromaB = item({ key: 'chroma-b', itemId: 2, skinId: 63001, championId: 63, championName: '莫甘娜', name: '黑棘 莫甘娜 甲', owned: false, baseSkinOwned: true })
  const baseC = skin({ key: 'skin-c', itemId: 65001, skinId: 65001, championId: 65, championName: '阿狸', name: '偶像歌手 阿狸', owned: false })
  const items = [baseA, chromaA, baseB, chromaB, baseC]
  const skins = buildBlueEssenceSkinItems(items)
  const chromas = buildBlueEssenceChromaCards(items)

  const missing = filterBlueEssenceView(items, skins, chromas, { baseSkin: 'missing' })
  assert.deepEqual(missing.chromas.map((card) => card.skinId), [62016])
  assert.equal(missing.skins.length, 3)

  const ownedBase = filterBlueEssenceView(items, skins, chromas, { baseSkin: 'owned' })
  assert.deepEqual(ownedBase.chromas.map((card) => card.skinId), [63001])
  assert.equal(ownedBase.skins.length, 3)
})

test('blue essence search matches names in both skin and chroma lists', () => {
  const base = skin({ owned: false })
  const chroma = item({ name: '永恒之森 孙悟空 秋临', owned: false })
  const items = [base, chroma]
  const skins = buildBlueEssenceSkinItems(items)
  const chromas = buildBlueEssenceChromaCards(items)

  const byChroma = filterBlueEssenceView(items, skins, chromas, { search: '秋临' })
  assert.equal(byChroma.chromas.length, 1)
  assert.equal(byChroma.skins.length, 0)

  const byChampion = filterBlueEssenceView(items, skins, chromas, { search: '孙悟空' })
  assert.equal(byChampion.skins.length, 1)
  assert.equal(byChampion.chromas.length, 1)

  assert.equal(filterBlueEssenceView(items, skins, chromas, { search: '不存在' }).skins.length, 0)
})

test('blue essence price filter applies to skins, chromas and other items', () => {
  const baseA = skin({ key: 'skin-a', itemId: 62016, skinId: 62016, price: 450, owned: false })
  const chromaA = item({ key: 'chroma-a', itemId: 1, skinId: 62016, price: 450, owned: false })
  const baseB = skin({ key: 'skin-b', itemId: 63001, skinId: 63001, championId: 63, championName: '莫甘娜', name: '黑棘 莫甘娜', price: 1350, owned: false })
  const chromaB = item({ key: 'chroma-b', itemId: 2, skinId: 63001, championId: 63, championName: '莫甘娜', name: '黑棘 莫甘娜 甲', price: 2000, owned: false })
  const champion = item({ key: 'champion', category: 'champion', categoryLabel: '英雄', name: '孙悟空', championId: 62, skinId: null, baseSkinOwned: null, price: 450 })
  const items = [baseA, chromaA, baseB, chromaB, champion]
  const skins = buildBlueEssenceSkinItems(items)
  const chromas = buildBlueEssenceChromaCards(items)

  const view = filterBlueEssenceView(items, skins, chromas, { price: '450' })
  assert.deepEqual(view.skins.map((entry) => entry.key), ['skin-a'])
  assert.deepEqual(view.chromas.map((card) => card.skinId), [62016])
  assert.deepEqual(view.others.map((entry) => entry.key), ['champion'])
})

test('blue essence sort uses the carrier skin meta instead of the chroma name', () => {
  const a = {
    key: 'chroma:1',
    skinId: 1,
    name: '皮肤 A',
    championName: '阿狸',
    chromas: [item({ key: 'ca', skinId: 1, name: '皮肤 A 炫彩 甲', owned: false })],
    chromaTotal: 1,
    unownedCount: 1,
    sortRelease: 100,
    sortScore: 10,
    sortRarity: 1,
    sortRole: 0,
    sortMastery: 1,
    sortSeries: 'A',
  }
  const b = {
    ...a,
    key: 'chroma:2',
    skinId: 2,
    name: '皮肤 B',
    chromas: [item({ key: 'cb', skinId: 2, name: '皮肤 B 炫彩 乙', owned: false })],
    sortRelease: 200,
    sortScore: 20,
    sortRarity: 2,
    sortRole: 1,
    sortMastery: 2,
    sortSeries: 'B',
  }
  assert.deepEqual(filterBlueEssenceView([], [], [a, b], { sort: 'year' }).chromas.map((card) => card.key), ['chroma:2', 'chroma:1'])
  assert.deepEqual(filterBlueEssenceView([], [], [a, b], { sort: 'score' }).chromas.map((card) => card.key), ['chroma:2', 'chroma:1'])
  assert.deepEqual(filterBlueEssenceView([], [], [a, b], { sort: 'rarity' }).chromas.map((card) => card.key), ['chroma:2', 'chroma:1'])
})

test('price options follow the current filters and count individual items', () => {
  const baseA = skin({ key: 'skin-a', itemId: 62016, skinId: 62016, price: 450, owned: false })
  const chromaA = item({ key: 'chroma-a', itemId: 1, skinId: 62016, price: 450, owned: false })
  const baseB = skin({ key: 'skin-b', itemId: 63001, skinId: 63001, championId: 63, championName: '莫甘娜', name: '黑棘 莫甘娜', price: 1350, owned: false })
  const chromaB = item({ key: 'chroma-b', itemId: 2, skinId: 63001, championId: 63, championName: '莫甘娜', name: '黑棘 莫甘娜 甲', price: 2000, owned: false })
  const champion = item({ key: 'champion', category: 'champion', categoryLabel: '英雄', name: '孙悟空', championId: 62, skinId: null, baseSkinOwned: null, price: 450 })
  const items = [baseA, chromaA, baseB, chromaB, champion]
  const skins = buildBlueEssenceSkinItems(items)
  const chromas = buildBlueEssenceChromaCards(items)

  assert.deepEqual(buildBlueEssencePriceOptions(items, skins, chromas, { owned: 'no' }), [
    { value: '450', count: 3 },
    { value: '1350', count: 1 },
    { value: '2000', count: 1 },
  ])

  assert.deepEqual(buildBlueEssencePriceOptions(items, skins, chromas, { owned: 'no', championId: '62' }), [
    { value: '450', count: 3 },
  ])
})

test('blue essence selection calculates count, total and remaining balance', () => {
  const items = [item(), item({ key: 'second', itemId: 2, price: 500 })]
  const result = calculateSelection(items, new Set([items[0].key, items[1].key]), 3000)
  assert.equal(result.count, 2)
  assert.equal(result.total, 2500)
  assert.equal(result.afterBalance, 500)
  assert.equal(result.affordable, true)
  assert.equal(formatBlueEssence(1285), '1,285')
})

test('blue essence selection buys a base skin before its chromas', () => {
  const base = skin({ key: 'skin-base', price: 5000 })
  const chroma = item({ key: 'chroma-a', itemId: 1, price: 2000 })
  const result = calculateSelection([chroma, base], new Set([chroma.key, base.key]), 7000)
  assert.deepEqual(result.items.map((entry) => entry.key), ['skin-base', 'chroma-a'])
})

test('blue essence page renders skin, chroma and other sections', () => {
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === '../components/BlueEssenceCard.jsx') return { __esModule: true, default: ({ entry }) => React.createElement('div', null, entry.name) }
    if (request === '../components/BlueEssenceSkinCard.jsx') return { __esModule: true, default: ({ card }) => React.createElement('div', null, card.name) }
    if (request === '../components/BlueEssenceFilterPanel.jsx') return { __esModule: true, default: () => React.createElement('aside', { className: 'filter-panel' }, '筛选') }
    if (request === '../components/LoadingState.jsx') return { __esModule: true, default: () => null }
    if (request === '../components/NotConnected.jsx') return { __esModule: true, default: () => null }
    if (request === '../components/deck/index.js') return { PageHead: ({ title, actions }) => React.createElement('div', { className: 'cd-scope-head' }, title, actions) }
    if (request === '../components/ChromaHoverZoom.jsx') return { __esModule: true, default: () => null }
    if (request === '../components/Icon.jsx') return { IconSearch: () => null, IconRefresh: () => null }
    if (request === '../lib.js') return { ROLE_ORDER: [] }
    if (request === '../lib/skinCardData.js') return { buildChampInfoMap: () => ({}), buildChromaMap: () => ({}) }
    if (request === '../lib/score.js') return { buildCtxMap: () => ({ byRarity: {} }), scoreOf: () => ({ total: 0 }) }
    if (request === '../lib/blueEssence.js') {
      return {
        __esModule: true,
        buildBlueEssenceCategories: () => [['all', '全部', 0]],
        buildBlueEssenceSkinItems: () => [],
        buildBlueEssenceChromaCards: () => [],
        buildBlueEssencePriceOptions: () => [],
        filterBlueEssenceView: () => ({ skins: [], chromas: [], others: [] }),
        calculateSelection: () => ({ count: 0, total: 0, balance: 0, afterBalance: 0, affordable: false, items: [] }),
        formatBlueEssence,
      }
    }
    return originalLoad.call(this, request, parent, isMain)
  }
  let Page
  try {
    Page = load('src/pages/BlueEssencePage.jsx').default
  } finally {
    Module._load = originalLoad
  }
  const html = renderToStaticMarkup(React.createElement(Page, { visible: true, api: {} }))
  assert.match(html, /余额/)
  assert.match(html, /store-layout/)
  assert.match(html, /购物车/)
  assert.match(html, /0\.5～1\.5 秒/)
  assert.match(html, /当前筛选下没有可购买商品/)
  assert.doesNotMatch(html, /be-skin-grid/)

  const source = fs.readFileSync(path.join(ROOT, 'src/pages/BlueEssencePage.jsx'), 'utf8')
  assert.match(source, /SectionHead title="皮肤"/)
  assert.match(source, /SectionHead title="炫彩"/)
  assert.match(source, /SectionHead title="其他道具"/)
  assert.match(source, /onHoverOpen/)
  assert.match(source, /be-bottom-cart-panel/)
  assert.match(source, /be-selected-toggle/)
  assert.match(source, /EMPTY_FILTERS = \{[^}]*owned: 'no'/)
  assert.match(source, /'score', '推荐值'/)
  assert.match(source, /priceOptions=\{prices\}/)
})

test('blue essence purchase flow shows live progress and a dismissible result summary', () => {
  const source = fs.readFileSync(path.join(ROOT, 'src/pages/BlueEssencePage.jsx'), 'utf8')
  // 确认框在发起购买前就关闭，购买过程有加载态
  assert.ok(source.indexOf('setConfirm(null)') >= 0 && source.indexOf('setConfirm(null)') < source.indexOf('bePurchaseStart'))
  assert.match(source, /be-spin/)
  assert.match(source, /购买中/)
  assert.match(source, /已成功 \$\{/)
  // 完成后弹出结果通知，关闭即清理
  assert.match(source, /aria-label="购买结果"/)
  assert.match(source, /购买成功/)
  assert.match(source, /setSummary\(buildSummary\(data\)\)/)
  assert.match(source, /progress && !summary/)
  assert.doesNotMatch(source, /失败或结果不明确会立即停止/)

  const styles = fs.readFileSync(path.join(ROOT, 'src/styles.css'), 'utf8')
  // 炫彩徽标/抽屉层级必须低于购物车遮罩(8)与面板(9)
  assert.match(styles, /\.be-chroma-open \{[^}]*z-index: 7/)
  assert.match(styles, /\.be-chroma-drawer \{[^}]*z-index: 6/)
})

const skinCardMocks = {
  '../lib.js': {
    rarityClass: () => 'rb-none',
    rarityHex: () => '#8b98a8',
    tileUrl: (value) => value || '',
    fmtRp: (value) => String(value),
  },
  '../lib/score.js': { scoreOf: () => ({ total: 0 }) },
  '../lib/videos.js': { openSkinVideo: () => {} },
  './Thumb.jsx': { __esModule: true, default: () => null },
}

function loadWithMocks(filename, mocks) {
  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (Object.prototype.hasOwnProperty.call(mocks, request)) return mocks[request]
    return originalLoad.call(this, request, parent, isMain)
  }
  try {
    return load(filename)
  } finally {
    Module._load = originalLoad
  }
}

test('tileUrl keeps remote and data URLs intact for chroma fallbacks', () => {
  const { tileUrl } = load('src/lib.js')
  assert.equal(tileUrl('https://raw.communitydragon.org/16.1/a.png'), 'https://raw.communitydragon.org/16.1/a.png')
  assert.equal(tileUrl('data:image/png;base64,abc'), 'data:image/png;base64,abc')
  assert.equal(tileUrl('/lol-game-data/assets/a.png'), 'lcu://lol-game-data/assets/a.png')
})

test('wallet essence keeps two decimals with W above 10000', () => {
  const { formatWalletEssence } = load('src/lib.js')
  assert.equal(formatWalletEssence(9999), '9,999')
  assert.equal(formatWalletEssence(10000), '1.00W')
  assert.equal(formatWalletEssence(179876), '17.99W')
  assert.equal(formatWalletEssence(19385), '1.94W')
  assert.equal(formatWalletEssence(null), '—')
})

test('skin card supports blue essence pricing, price text and an internal children slot', () => {
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const SkinCard = loadWithMocks('src/components/SkinCard.jsx', skinCardMocks).default
  const base = {
    skinId: 62016,
    name: '永恒之森 孙悟空',
    championName: '孙悟空',
    splashPath: '/skin.png',
    owned: false,
    rarity: '',
    rarityLabel: '',
  }
  const html = renderToStaticMarkup(React.createElement(SkinCard, {
    skin: { ...base, purchasable: true },
    selectable: true,
    selected: true,
    selectionKey: 'be-skin',
    priceValue: 12345,
    priceFormatter: formatBlueEssence,
    currencyLabel: '蓝色精粹',
  }, React.createElement('div', { className: 'probe-slot' }, 'slot')))
  assert.match(html, /12,345/)
  assert.match(html, /蓝色精粹/)
  assert.match(html, /probe-slot/)

  const orphanHtml = renderToStaticMarkup(React.createElement(SkinCard, {
    skin: { ...base, purchasable: false },
    priceValue: null,
    priceFormatter: formatBlueEssence,
    currencyLabel: '蓝色精粹',
    priceText: '原皮肤不在蓝色精粹商城',
  }))
  assert.match(orphanHtml, /原皮肤不在蓝色精粹商城/)
})

test('skin card renders square item icons contained and missing images as letter tile', () => {
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const SkinCard = loadWithMocks('src/components/SkinCard.jsx', skinCardMocks).default
  const base = { skinId: 3001, name: '星碑 · 万象', championName: '', owned: false, rarity: '', rarityLabel: '' }
  const iconHtml = renderToStaticMarkup(React.createElement(SkinCard, { skin: { ...base, iconPath: '/lol-game-data/assets/v1/items/3001.png' } }))
  assert.match(iconHtml, /icon-bg/)
  assert.match(iconHtml, /items\/3001\.png/)
  assert.doesNotMatch(iconHtml, /bg-empty/)
  const emptyHtml = renderToStaticMarkup(React.createElement(SkinCard, { skin: { ...base } }))
  assert.match(emptyHtml, /bg-empty/)
  assert.match(emptyHtml, /星/)
})

test('chroma carrier card renders one standard card with a multi-line name drawer', () => {
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const BlueEssenceSkinCard = loadWithMocks('src/components/BlueEssenceSkinCard.jsx', {
    ...skinCardMocks,
    '../lib/blueEssence.js': { formatBlueEssence },
    './SkinCard.jsx': {
      __esModule: true,
      default: ({ children, priceText, skin }) => React.createElement('div', { className: 'skin-card', 'data-price': priceText }, skin.categoryLabel, children),
    },
  }).default
  const card = {
    key: 'chroma:62016',
    skinId: 62016,
    carrier: skin({ key: 'skin-base', owned: false }),
    chromas: [
      item({ key: 'chroma-owned', itemId: 2, name: '永恒之森 孙悟空 冬雪', owned: true }),
      item({ key: 'chroma-unowned', itemId: 1, name: '永恒之森 孙悟空 秋临', owned: false, baseSkinOwned: true, price: 1800 }),
    ],
    name: '永恒之森 孙悟空',
    championId: 62,
    championName: '孙悟空',
    artPath: '/splash.jpg',
    hasBaseInStore: true,
    baseOwned: false,
    limited: false,
    saleEnd: null,
    chromaOwned: 1,
    chromaTotal: 2,
    unownedCount: 1,
  }
  const html = renderToStaticMarkup(React.createElement(BlueEssenceSkinCard, { card, selectedKeys: new Set(['chroma-unowned']), onToggle: () => {}, open: true }))
  const rowsIndex = html.indexOf('be-drawer-rows')
  const unownedIndex = html.indexOf('class="be-chroma-row', rowsIndex)
  const ownedIndex = html.indexOf('已拥有', unownedIndex)
  assert.ok(unownedIndex > rowsIndex)
  assert.ok(ownedIndex > unownedIndex)
  assert.match(html, /1,800/)
  assert.match(html, /be-chroma-row selected/)
  assert.match(html, /be-chroma-main/)
  assert.match(html, /be-chroma-action/)
  assert.match(html, /be-chroma-drawer open/)
  assert.match(html, /炫彩 1/)
  assert.match(html, /点开选择炫彩/)
  assert.doesNotMatch(html, /be-skin-card/)

  const orphanCard = {
    ...card,
    key: 'chroma:63001',
    skinId: 63001,
    carrier: null,
    hasBaseInStore: false,
    chromas: [item({ key: 'orphan-chroma', skinId: 63001, name: '黑棘 莫甘娜 马樱丹', owned: false })],
    name: '黑棘 莫甘娜 马樱丹',
    baseOwned: false,
    chromaOwned: 0,
    chromaTotal: 1,
    unownedCount: 1,
  }
  const orphanHtml = renderToStaticMarkup(React.createElement(BlueEssenceSkinCard, { card: orphanCard }))
  assert.match(orphanHtml, /原皮肤不在蓝色精粹商城/)

  const source = fs.readFileSync(path.join(ROOT, 'src/components/BlueEssenceSkinCard.jsx'), 'utf8')
  assert.match(source, /onMouseEnter/)
  assert.match(source, /onHoverOpen/)
  assert.match(source, /onOpenChamp/)
  assert.match(source, /raw\.communitydragon\.org/)
})

test('chroma carrier locks unowned-base rows and keeps them out of selection', () => {
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const BlueEssenceSkinCard = loadWithMocks('src/components/BlueEssenceSkinCard.jsx', {
    ...skinCardMocks,
    '../lib/blueEssence.js': { formatBlueEssence },
    './SkinCard.jsx': {
      __esModule: true,
      default: ({ children, priceText, skin }) => React.createElement('div', { className: 'skin-card', 'data-price': priceText }, skin.categoryLabel, children),
    },
  }).default
  const lockedChroma = item({ key: 'chroma-locked', itemId: 240022, name: '狗粮克烈 吃了更健康！', owned: false, baseSkinOwned: false, price: 2000 })
  const ownedChroma = item({ key: 'chroma-owned', itemId: 240019, name: '狗粮克烈 吃了更热血！', owned: true, baseSkinOwned: false, price: 2000 })
  const card = {
    key: 'chroma:240018',
    skinId: 240018,
    carrier: skin({ key: 'skin-base', itemId: 240018, name: '狗粮克烈', owned: false }),
    chromas: [lockedChroma, ownedChroma],
    name: '狗粮克烈',
    championId: 240,
    championName: '暴怒骑士',
    artPath: '/splash.jpg',
    hasBaseInStore: true,
    baseOwned: false,
    limited: false,
    saleEnd: null,
    chromaOwned: 0,
    chromaTotal: 2,
    unownedCount: 2,
  }
  const html = renderToStaticMarkup(React.createElement(BlueEssenceSkinCard, {
    card,
    selectedKeys: new Set(['chroma-locked']),
    onToggle: () => {},
    open: true,
  }))
  assert.match(html, /be-chroma-row locked/)
  assert.match(html, /be-chroma-locked/)
  assert.match(html, /需先拥有原皮肤/)
  assert.doesNotMatch(html, /be-chroma-row locked selected/)
  assert.doesNotMatch(html, /data-price="点开选择炫彩"/)
  assert.match(html, /data-price="需先拥有原皮肤"/)
  assert.match(html, /需先拥有原皮肤才可购买/)
  assert.doesNotMatch(html, /2 件炫彩可购/)

  const componentSource = fs.readFileSync(path.join(ROOT, 'src/components/BlueEssenceSkinCard.jsx'), 'utf8')
  assert.match(componentSource, /chroma\.baseSkinOwned === false/)
  assert.match(componentSource, /if \(!chroma\.owned && !locked\) onToggle\?\.\(chroma\.key\)/)
  const pageSource = fs.readFileSync(path.join(ROOT, 'src/pages/BlueEssencePage.jsx'), 'utf8')
  assert.match(pageSource, /!chroma\.owned && chroma\.baseSkinOwned !== false/)
  assert.match(pageSource, /item\.category !== 'chroma' \|\| item\.owned \|\| item\.baseSkinOwned !== false/)
})

test('blue essence filter panel uses the store filter structure and purchase-specific groups', () => {
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const BlueEssenceFilterPanel = loadWithMocks('src/components/BlueEssenceFilterPanel.jsx', {
    './ChampAvatar.jsx': { __esModule: true, default: () => null },
    '../lib/blueEssence.js': { formatBlueEssence },
  }).default
  const html = renderToStaticMarkup(React.createElement(BlueEssenceFilterPanel, {
    items: [],
    categories: [
      ['all', '全部'],
      ['champion', '英雄'],
      ['skin', '皮肤'],
      ['chroma', '炫彩'],
      ['statstone', '星碑'],
      ['rune', '符文页'],
      ['other', '其他'],
    ],
    prices: [450, 1350, 2000],
    priceOptions: [
      { value: '450', count: 3 },
      { value: '1350', count: 2 },
      { value: '2000', count: 1 },
    ],
    filters: { category: 'all', search: '', championId: '', owned: 'no', baseSkin: 'all', price: 'all' },
    onChange: () => {},
    champions: [],
  }))
  assert.match(html, /filter-panel/)
  assert.match(html, /快速视图/)
  assert.match(html, /精粹价格/)
  assert.match(html, /全部（6）/)
  assert.match(html, /450（3）/)
  assert.match(html, /1,350（2）/)
  assert.match(html, /2,000（1）/)
  assert.match(html, /皮肤/)
  assert.match(html, /炫彩/)
  assert.match(html, /只看未拥有/)
  assert.match(html, /是否有原皮肤/)
  assert.match(html, /已有原皮肤/)
  assert.doesNotMatch(html, /缺少原皮肤/)
  assert.doesNotMatch(html, /拥有状态/)
  assert.doesNotMatch(html, /只看限时/)
})

test('mock API exposes grouped blue essence catalog data for UI preview', async () => {
  const { mockApi } = load('src/mock.js')
  const response = await mockApi.beCatalog()
  assert.equal(response.ok, true)
  assert.ok(response.data.balance > 0)
  assert.ok(response.data.items.some((item) => item.category === 'skin'))
  assert.ok(response.data.items.some((item) => item.category === 'chroma'))
  assert.ok(response.data.items.some((item) => item.category === 'champion'))
})

test('App navigation includes the independent blue essence purchase tab', () => {
  const source = fs.readFileSync(path.join(ROOT, 'src/App.jsx'), 'utf8')
  assert.match(source, /key:\s*'blueEssence'/)
  assert.match(source, /label:\s*'蓝色精粹购买'/)
})

test('App header shows all four currencies', () => {
  const source = fs.readFileSync(path.join(ROOT, 'src/App.jsx'), 'utf8')
  assert.match(source, /蓝色精粹/)
  assert.match(source, /橙色精粹/)
  assert.match(source, /神话精萃/)
  assert.match(source, /summoner\.ip/)
  assert.match(source, /summoner\.orange/)
  assert.match(source, /essence-group/)
  assert.match(source, /nav-scroll/)
  assert.match(source, /formatWalletEssence/)
})

test('blue essence service clears the collection cache after every purchase result', async () => {
  const { createBlueEssenceService } = require('../electron/blueessence-service')
  const events = []
  const original = createBlueEssenceService({
    discover: async () => ({ port: 1234 }),
    request: async (_conn, apiPath) => {
      if (apiPath === '/lol-inventory/v1/wallet/IP') return { status: 200, json: { lol_blue_essence: 10000 } }
      if (apiPath === '/lol-inventory/v2/inventory/CHAMPION_SKIN') return { status: 200, json: [] }
      if (apiPath.startsWith('/lol-purchase-widget/v1/purchasable-item')) {
        return {
          status: 200,
          json: {
            item: { owned: false },
            purchaseOptions: [{ priceDetails: [{ itemKey: { inventoryType: 'CHAMPION_SKIN', itemId: 1, subInventoryType: 'RECOLOR' }, price: { currencyType: 'IP', originalPrice: 2000, price: 2000 } }] }],
            validationErrors: [],
          },
        }
      }
      if (apiPath === '/lol-purchase-widget/v2/purchaseItems') return { status: 400, json: { message: '需要先拥有原皮肤' } }
      throw new Error(`unexpected ${apiPath}`)
    },
    clearCollectionCache: () => events.push('cache-cleared'),
    onProgress: (event) => events.push(event.status),
  })
  const result = await original.start([item({ baseSkinOwned: false, category: 'chroma' })])
  assert.equal(result.ok, true)
  assert.equal(result.skipped, 1)
  assert.deepEqual(events, ['checking', 'buying', 'skipped', 'done', 'cache-cleared'])
})

test('blue essence IPC and preload expose catalog, preview, purchase, stop and status', async () => {
  const { registerBlueEssenceIpc } = require('../electron/blueessence-service')
  const handlers = new Map()
  const calls = []
  registerBlueEssenceIpc((channel, fn) => handlers.set(channel, fn), {
    catalog: async () => calls.push(['catalog']),
    preview: async (items) => calls.push(['preview', items]),
    start: async (items) => calls.push(['start', items]),
    stop: async () => calls.push(['stop']),
    status: () => calls.push(['status']),
  })
  await handlers.get('be:catalog')()
  await handlers.get('be:purchase:preview')([item()])
  await handlers.get('be:purchase:start')([item()])
  await handlers.get('be:purchase:stop')()
  await handlers.get('be:purchase:status')()
  assert.deepEqual(calls.map(([name]) => name), ['catalog', 'preview', 'start', 'stop', 'status'])

  const preload = fs.readFileSync(path.join(ROOT, 'electron/preload.js'), 'utf8')
  assert.match(preload, /beCatalog/)
  assert.match(preload, /bePurchasePreview/)
  assert.match(preload, /bePurchaseStart/)
  assert.match(preload, /bePurchaseStop/)
  assert.match(preload, /bePurchaseStatus/)
})
