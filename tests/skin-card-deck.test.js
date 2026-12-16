'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const { transformSync } = require('esbuild')

const ROOT = path.resolve(__dirname, '..')

function loadWithMocks(filename, mocks) {
  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (Object.prototype.hasOwnProperty.call(mocks, request)) return mocks[request]
    return originalLoad.call(this, request, parent, isMain)
  }
  try {
    const full = path.join(ROOT, filename)
    const { code } = transformSync(fs.readFileSync(full, 'utf8'), { loader: 'jsx', format: 'cjs', target: 'node18', jsx: 'automatic' })
    const mod = new Module(full, module)
    mod.filename = full
    mod.paths = Module._nodeModulePaths(path.dirname(full))
    mod._compile(code, full)
    return mod.exports
  } finally {
    Module._load = originalLoad
  }
}

const mocks = {
  '../lib.js': {
    rarityClass: (rarity) => 'rb-' + (rarity || 'none'),
    rarityHex: () => '#c8aa6e',
    tileUrl: (value) => value || '',
    fmtRp: (value) => `${Number(value).toLocaleString('en-US')} 点券`
  },
  '../lib/score.js': { scoreOf: () => ({ total: 88 }) },
  '../lib/videos.js': { openSkinVideo: () => {} }
}

const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const SkinCard = loadWithMocks('src/components/SkinCard.jsx', mocks).default

const baseSkin = {
  skinId: 12345,
  name: '星界游神 测试皮肤',
  championName: '阿狸',
  splashPath: '/splash.jpg',
  owned: false,
  rarity: 'kLegendary',
  rarityLabel: '传说',
  rarityRank: 5,
  releaseLabel: '2021-03-04',
  baseSkinOwned: false
}

const baseChamp = {
  name: '阿狸',
  skinOwned: 2,
  skinTotal: 4,
  maxOwnedRank: 3,
  maxOwnedLabel: '史诗',
  hasSkin: true,
  tierRanked: 1,
  tierAram: 1,
  masteryLevel: 15
}

test('SkinCard 竖卡保留原卡全部角标、标签、价格分支与元信息', () => {
  const html = renderToStaticMarkup(React.createElement(SkinCard, {
    skin: {
      ...baseSkin,
      limitedTime: true,
      discountPct: 50,
      saleEnd: '2026-11-28',
      mythicSale: { price: 500, originalPrice: 1000, discountPct: 50 },
      categoryLabel: '限定'
    },
    champInfo: baseChamp,
    chromaInfo: { chromaOwned: 1, chromaTotal: 3, prestigeOwned: 1, prestigeTotal: 2 },
    ctxMap: { byRarity: { 103: { kLegendary: 1 } } },
    showCategoryTag: true
  }))
  assert.match(html, /cd-skin-card/)
  assert.match(html, /skin-card/)
  for (const text of [
    '限时销售', '-50%', '11-28结束',
    '星界游神 测试皮肤', '阿狸', '2/4', '传说',
    '限定', '缺少原皮肤', '排位T1', '乱斗T1', '未拥有高档（当前史诗）',
    '500', '1000', '神话精萃', '特效演示',
    'LV.15', '2021-03', '炫1/3', '臻1/2', '推荐', '88'
  ]) {
    assert.ok(html.includes(text), `missing ${text}`)
  }
})

test('SkinCard 已拥有、点券折扣、自定义价格、非直购与选中文案全部保留', () => {
  const owned = renderToStaticMarkup(React.createElement(SkinCard, {
    skin: { ...baseSkin, owned: true },
    champInfo: baseChamp
  }))
  assert.match(owned, /已拥有/)
  assert.match(owned, /cd-skin-ribbon/)
  assert.match(owned, /rd-date|2021-03/)

  const discounted = renderToStaticMarkup(React.createElement(SkinCard, {
    skin: { ...baseSkin, discountPct: 30, originalRp: 9900, purchasable: true },
    priceValue: 6900,
    currencyLabel: '点券'
  }))
  for (const text of ['6,900 点券', '9,900 点券', '-30%', '点券']) assert.ok(discounted.includes(text), `missing ${text}`)

  const custom = renderToStaticMarkup(React.createElement(SkinCard, {
    skin: { ...baseSkin, purchasable: false },
    priceValue: null,
    priceText: '蓝色精粹 2000'
  }))
  assert.match(custom, /蓝色精粹 2000/)

  const notDirect = renderToStaticMarkup(React.createElement(SkinCard, { skin: { ...baseSkin, purchasable: false } }))
  assert.match(notDirect, /非点券直购/)
})

test('SkinCard selectable 勾选态、children 插槽与可关闭特效演示均存在', () => {
  const html = renderToStaticMarkup(React.createElement(SkinCard, {
    skin: baseSkin,
    selectable: true,
    selected: true,
    selectionKey: 'entry-key',
    onToggle: () => {},
    hideDemo: true
  }, React.createElement('div', { className: 'probe-slot' }, '扩展槽内容')))
  assert.match(html, /selectable/)
  assert.match(html, /selected/)
  assert.match(html, /skin-card-check/)
  assert.match(html, /✓/)
  assert.match(html, /probe-slot/)
  assert.match(html, /扩展槽内容/)
  assert.doesNotMatch(html, /特效演示/)
  assert.doesNotMatch(html, /score-chip/, 'selectable 模式不计算推荐分')
})

test('皮肤卡样式保持 3:4 且覆盖旧 min-height，可见标签字号不低于 11px', () => {
  const css = fs.readFileSync(path.join(ROOT, 'src/styles/deck/skins.css'), 'utf8')
  assert.match(css, /aspect-ratio:\s*3 \/ 4/)
  assert.match(css, /min-height:\s*0/)
  assert.match(css, /\.cd-skin-overlay/)
  const sizes = [...css.matchAll(/font-size:\s*([0-9.]+)px/g)].map((m) => Number(m[1]))
  assert.ok(sizes.length > 0)
  assert.equal(sizes.some((size) => size < 11), false)
})

test('皮肤卡恢复稀有度彩色边框、旧版卡片尺寸与更清晰的字号层级', () => {
  const skins = fs.readFileSync(path.join(ROOT, 'src/styles/deck/skins.css'), 'utf8')
  const components = fs.readFileSync(path.join(ROOT, 'src/styles/deck/components.css'), 'utf8')
  assert.match(skins, /border:\s*2px solid var\(--rarity/)
  assert.match(skins, /\.skin-grid\s*\{[^}]*minmax\(245px, 1fr\)/)
  assert.match(skins, /@media \(min-width: 1600px\)[\s\S]*?\.skin-grid\s*\{[^}]*minmax\(300px, 1fr\)/)
  assert.match(skins, /@media \(min-width: 2300px\)[\s\S]*?\.skin-grid\s*\{[^}]*minmax\(340px, 1fr\)/)
  assert.equal(/\.skin-grid\s*\{[^}]*minmax\(186px/.test(skins), false, '皮肤网格不再缩到 186px')
  assert.match(skins, /\.cd-skin-name\s*\{[\s\S]*font-size:\s*15px/)
  assert.match(skins, /\.cd-skin-price \.price-now\s*\{[^}]*font-size:\s*17px/)
  assert.match(skins, /\.skin-card-name[\s\S]*font-weight:\s*800/)
  assert.match(components, /\.cd-page-title\s*\{[^}]*font-size:\s*27px/)
  const pages = fs.readFileSync(path.join(ROOT, 'src/styles/deck/pages.css'), 'utf8')
  assert.match(pages, /\.plan-skin-grid\s*\{[^}]*minmax\(214px, 1fr\)/)
})

test('皮肤页保留全部视图、筛选、再显示 240 与神话商店，并新增统计条和筛选控制台', () => {
  const store = fs.readFileSync(path.join(ROOT, 'src/pages/StorePage.jsx'), 'utf8')
  const filter = fs.readFileSync(path.join(ROOT, 'src/components/FilterPanel.jsx'), 'utf8')
  for (const text of ['全部皮肤', '神话商店', '精品推荐', '限时打折', '限时销售', '限定', '最新上市', '再显示 240 款', 'MythicBoard', 'ChampSkinPopover', 'ScorePopover', 'store-page', 'PageHead', 'cd-armory-bar']) {
    assert.ok(store.includes(text), `StorePage missing ${text}`)
  }
  for (const text of ['筛选控制台', '拥有状态', '获取方式', '皮肤系列', '稀有度', '上线年份', '方案', '搜索皮肤 / 英雄']) {
    assert.ok(filter.includes(text), `FilterPanel missing ${text}`)
  }
})
