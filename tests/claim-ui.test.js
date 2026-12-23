'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const { transformSync } = require('esbuild')

const ROOT = path.resolve(__dirname, '..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')

function load(filename) {
  const full = path.join(ROOT, filename)
  const { code } = transformSync(fs.readFileSync(full, 'utf8'), {
    loader: filename.endsWith('.jsx') ? 'jsx' : 'js',
    format: 'cjs',
    target: 'node18',
    jsx: 'automatic',
  })
  const loaded = new Module(full, module)
  loaded.filename = full
  loaded.paths = Module._nodeModulePaths(path.dirname(full))
  loaded._compile(code, full)
  return loaded.exports
}

const lib = load('src/lib/claim.js')

function shopItem(overrides = {}) {
  return {
    goodsId: 402,
    name: '蓝色精粹x100',
    price: 100,
    currency: 'silver',
    limitLeft: 3,
    exchangeable: true,
    ...overrides,
  }
}

test('shop cost clamps quantities to remaining limit and splits silver and gold', () => {
  const items = [
    shopItem(),
    shopItem({ goodsId: 405, name: '改名卡', price: 115, currency: 'gold', limitLeft: 2 }),
    shopItem({ goodsId: 406, name: '紫色宝箱', exchangeable: false, limitLeft: 0 }),
  ]
  const selected = new Map([
    [402, 9],
    [405, 2],
    [406, 5],
  ])
  const cost = lib.buildShopCost(items, selected)
  assert.equal(cost.count, 2)
  assert.equal(cost.silver, 300)
  assert.equal(cost.gold, 230)
  assert.deepEqual(cost.selections, [
    { goodsId: 402, name: '蓝色精粹x100', quantity: 3 },
    { goodsId: 405, name: '改名卡', quantity: 2 },
  ])
  assert.equal(lib.goodsQuantityLimit(items[2]), 0)
  assert.equal(lib.clampQuantity(items[0], 0), 1)
  assert.equal(lib.clampQuantity(items[0], -4), 1)
  assert.equal(lib.clampQuantity(items[0], 12), 3)
})

test('fragment progress and claimable counts stay readable for missing data', () => {
  assert.deepEqual(lib.fragmentProgress(40, 100), { current: 40, target: 100, percent: 40, ready: false })
  assert.deepEqual(lib.fragmentProgress(300, 300), { current: 300, target: 300, percent: 100, ready: true })
  assert.equal(lib.formatNumber(6875), '6,875')
  assert.equal(lib.currencyLabel('gold'), '赏金')
  assert.equal(lib.currencyLabel('silver'), '赏银')

  const data = {
    signin: { ok: true, signedToday: false, tiers: [{ claimable: true }, { claimable: false }] },
    chest: { ok: true, claimable: true },
    gameClaims: {
      missions: { available: true, items: [{ id: 'm1' }, { id: 'm2' }] },
      grants: { available: false, items: [{ id: 'g1' }] },
      events: { available: true, items: [] },
    },
  }
  assert.equal(lib.countClaimable(data), 5)
  assert.equal(lib.countClaimable(null), 0)
  assert.equal(lib.accountLabel({ credential: { kind: 'qq' } }), 'QQ 登录')
  assert.equal(lib.accountLabel({ credential: { kind: 'wx' } }), '微信登录')
  assert.equal(lib.accountLabel({ credential: null }), '未取得登录态')

  const groups = lib.splitTasksByCategory([
    { key: 'signin', category: 'signin' },
    { key: 'missions-m1', category: 'missions' },
    { key: 'shop-402', category: 'shop' },
    { key: 'chest', category: 'chest' },
  ])
  assert.deepEqual(groups.free.map((t) => t.key), ['signin', 'chest'])
  assert.deepEqual(groups.game.map((t) => t.key), ['missions-m1'])
  assert.deepEqual(groups.shop.map((t) => t.key), ['shop-402'])

  const displayed = lib.taskDisplay({
    label: '赏金魄罗商店·皮肤碎片-雪装 奈德丽',
    summary: '皮肤碎片-雪装 奈德丽：已达兑换上限，无法兑换',
  })
  assert.equal(displayed.name, '皮肤碎片-雪装 奈德丽')
  assert.equal(displayed.detail, '已达兑换上限，无法兑换')
})

test('claim page renders the reward center shell and uses real fragment images', () => {
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === '../lib/claim.js') return lib
    if (request === '../components/deck/index.js') return { PageHead: ({ title, actions }) => React.createElement('header', null, title, actions) }
    if (request === '../components/deck/Panel.jsx') return { __esModule: true, default: ({ children }) => React.createElement('section', null, children) }
    if (request === '../components/deck/StateView.jsx') return { __esModule: true, default: () => null }
    if (request === '../components/NotConnected.jsx') return { __esModule: true, default: () => null }
    if (request === '../components/deck/Overlay.jsx') return { __esModule: true, default: ({ children }) => React.createElement('div', null, children) }
    if (request === '../components/claim/ClaimQueueDock.jsx') return { __esModule: true, default: () => null }
    if (request === '../components/Icon.jsx') return { IconCheck: () => null, IconRefresh: () => null }
    if (request === '../lib/refreshStatus.js') return { reportRefresh: () => {} }
    if (request === './ActivityPage.jsx') return { __esModule: true, default: () => null }
    return originalLoad.call(this, request, parent, isMain)
  }
  let ClaimPage
  try {
    ClaimPage = load('src/pages/ClaimPage.jsx').default
  } finally {
    Module._load = originalLoad
  }
  const html = renderToStaticMarkup(React.createElement(ClaimPage, { api: {}, visible: false, connected: true }))
  assert.match(html, />领取</)
  assert.match(html, /一键领取免费项/)
  assert.equal(/单独刷新/.test(html), false)
  assert.equal(read('src/pages/ClaimPage.jsx').includes('刷新商城'), false)

  const source = read('src/pages/ClaimPage.jsx')
  assert.match(source, /可购买 \{item\.limitLeft\}/)
  assert.match(source, /item\.fragmentCount\}\/\{item\.fragmentNeed\}/)
  assert.match(source, /<GoodsThumb src=\{item\.image\}/)
  assert.match(source, /claim-tasks-strip/)
  assert.match(source, /claim-game-side/)
  assert.equal(source.includes('碎片背包'), false, '碎片背包已并入商店商品行')
  assert.match(source, /const icons = gameItemIcons\(item\)/)
  assert.match(source, /<GameIcon key=/)
  assert.match(source, /onError=\{\(\) => setFailed\(true\)\}/)
  assert.equal(/fragment\.name\s*\.slice\(/.test(source), false)
  assert.match(source, /function AutoExchangeDialog/)
  assert.match(source, /draggable=\{!saving\}/)
  assert.match(source, /moveListItem/)
  assert.match(source, /保存为启动自动兑换/)
  assert.match(source, /claim-auto-row/)
  assert.match(source, /const FREE_ACTIONS = \['signin', 'tiers', 'chest'\]/)
  assert.match(source, /claimGameList/)
  assert.match(source, /ClaimCheck/)
  assert.match(source, /toggleGameAll/)
  assert.match(source, /selection: \{ \[section\]: ids \}/)
  assert.match(source, /key: 'grants', label: '奖励'/)
  assert.match(source, /key: 'missions', label: '任务'/)
  assert.match(source, /key: 'events', label: '事件中心'/)
  assert.match(source, /ClaimQueueDock/)
  assert.match(source, /taskDisplay\(task\)/, '领取结果弹窗去重标签与说明')
  assert.match(read('src/components/claim/AutoClaimPanel.jsx'), /taskDisplay\(task\)/, '设置页最近结果去重')
  assert.match(read('src/components/claim/ClaimQueueDock.jsx'), /taskDisplay\(task\)/, '领取队列去重')
  assert.match(read('vite.config.mjs'), /claim-text/, '前端共用 core/claim-text.js')
  assert.match(read('core/claim-notify.js'), /taskDisplay/, '系统通知共用同一套文案整理')
  assert.match(source, /client\.claimQueueGet/)
  assert.match(source, /onClaimQueueUpdate/)
  assert.match(source, /has-queue/)
  assert.equal(source.includes('已过期'), false)
  assert.equal(source.includes('全部领取'), false)

  const config = JSON.parse(read('data/poro-fragments.json'))
  assert.equal(config.items.length, 12)
  for (const fragment of config.items) {
    const file = path.join(ROOT, 'public', fragment.image.replace(/^\.\//, ''))
    assert.ok(fs.existsSync(file), `missing fragment image ${fragment.image}`)
    const bytes = fs.readFileSync(file)
    assert.equal(bytes.slice(1, 4).toString('ascii'), 'PNG')
    assert.ok(bytes.length > 1000, `fragment image too small ${fragment.image}`)
  }
  const mock = read('src/mock.js')
  for (const fragment of config.items) {
    assert.ok(mock.includes(fragment.image), `mock missing fragment image ${fragment.image}`)
  }
})

test('auto claim panel renders options and defaults to free claims only', () => {
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const Panel = load('src/components/claim/AutoClaimPanel.jsx').default
  const html = renderToStaticMarkup(React.createElement(Panel, { api: {} }))
  assert.match(html, /启动时自动领取/)
  assert.match(html, /喜庆魄罗的礼物/)
  assert.match(html, /商城每日免费宝箱/)
  assert.match(html, /<b>奖励<\/b>/)
  assert.match(html, /<b>任务<\/b>/)
  assert.match(html, /<b>事件中心<\/b>/)
  assert.match(html, /魄罗商店自动兑换/)
  assert.match(html, /立即执行一次/)
  assert.match(html, /claim-auto-switch/)

  const source = read('src/components/claim/AutoClaimPanel.jsx')
  assert.match(source, /shop: false/)
  assert.match(source, /danger: true/)
})

test('QQ login is not blocked for write actions', () => {
  const poro = read('core/poro.js')
  assert.match(poro, /verified: true/)
  assert.equal(/kind\s*===\s*'wx'/.test(poro), false)
  assert.equal(/kind\s*!==\s*'wx'/.test(poro), false)
  assert.match(poro, /kind = 'qq'/)
  const center = read('core/claim-center.js')
  assert.match(center, /credential: cred \? \{ kind: cred\.kind, verified: true \}/)
})

test('claim styles keep responsive layouts that avoid horizontal overflow', () => {
  const css = read('src/styles/deck/claim.css')
  assert.match(css, /\.claim-page\s*\{[^}]*overflow:\s*hidden/s)
  assert.match(css, /\.claim-scroll\s*\{[^}]*overflow-y:\s*auto/s)
  assert.match(css, /@media \(max-width: 820px\)/)
  assert.match(css, /@media \(max-width: 620px\)/)
  assert.match(css, /\.claim-goods-list\s*\{[^}]*display:\s*grid/s)
  assert.match(css, /\.claim-goods-row\s*\{[^}]*min-width:\s*0/s)
  assert.match(css, /\.claim-goods-thumb\s*\{[^}]*overflow:\s*hidden/s)
  assert.match(css, /\.claim-shop-side\s*\{[^}]*border-left/s)
  assert.match(css, /\.claim-game-grid\s*\{[^}]*flex-direction:\s*column/s)
  assert.match(css, /\.claim-task-strip-list\s*\{[^}]*display:\s*grid/s)
  assert.match(css, /\.claim-auto-row\s*\{[^}]*min-width:\s*0/s)
  assert.match(css, /\.claim-game-icon\s*\{[^}]*object-fit:\s*cover/s)
  assert.equal(css.includes('claim-fragment'), false, '独立碎片背包样式已移除')
  const index = read('src/styles/deck/index.css')
  assert.match(index, /@import '\.\/claim\.css';/)
})

test('shop image helper maps Tencent pics to bundled icons and keeps remote fallback', () => {
  const poro = require('../core/poro')
  assert.deepEqual(poro.shopImageOf('//ossweb-img.qq.com/images/gameshop/lol/images/thumb/hextech_crafting_default.png'), {
    name: 'hextech_crafting_default.png',
    local: './poro-shop/hextech_crafting_default.png',
    remote: 'https://ossweb-img.qq.com/images/gameshop/lol/images/thumb/hextech_crafting_default.png',
  })
  assert.deepEqual(poro.shopImageOf('//ossweb-img.qq.com/images/gameshop/lol/images/thumb/new_item.png'), {
    name: 'new_item.png',
    local: '',
    remote: 'https://ossweb-img.qq.com/images/gameshop/lol/images/thumb/new_item.png',
  })
  assert.deepEqual(poro.shopImageOf(''), { name: '', local: '', remote: '' })

  const manifest = JSON.parse(read('data/poro-shop-images.json'))
  assert.ok(Array.isArray(manifest.files) && manifest.files.length >= 8)
  for (const file of manifest.files) {
    const full = path.join(ROOT, 'public', 'poro-shop', file)
    assert.ok(fs.existsSync(full), `missing shop image ${file}`)
    const bytes = fs.readFileSync(full)
    const isPng = bytes.slice(0, 4).toString('hex') === '89504e47'
    const isJpg = bytes[0] === 0xff && bytes[1] === 0xd8
    assert.ok(isPng || isJpg, `invalid image header ${file}`)
    assert.ok(bytes.length > 2000, `shop image too small ${file}`)
  }
  const poroSource = read('core/poro.js')
  assert.match(poroSource, /image: fragment \? fragment\.image : \(shopImage\.local \|\| shopImage\.remote\)/)
})

test('fragment order puts unowned high counts first and icon helpers resolve game assets', () => {
  const items = [
    { code: '1', count: 300, targetOwned: true, targetOwnedKnown: true, need: 300 },
    { code: '2', count: 6, targetOwned: false, targetOwnedKnown: true, need: 300 },
    { code: '3', count: 150, targetOwned: false, targetOwnedKnown: true, need: 300 },
    { code: '4', count: 40, targetOwned: null, targetOwnedKnown: false, need: 100 },
    { code: '5', count: 100, targetOwned: true, targetOwnedKnown: true, need: 100 },
  ]
  assert.deepEqual(lib.sortFragments(items).map((item) => item.code), ['3', '4', '2', '1', '5'])

  assert.equal(lib.resolveGameIconSrc('/lol-game-data/assets/v1/x.png'), 'lcu://lol-game-data/assets/v1/x.png')
  assert.equal(lib.resolveGameIconSrc('https://cdn.example/a.png'), 'https://cdn.example/a.png')
  assert.equal(lib.resolveGameIconSrc(''), '')
  const icons = lib.gameItemIcons({
    icon: '/lol-game-data/assets/v1/item.png',
    rewards: [
      { title: 'a', icon: '/lol-game-data/assets/v1/item.png' },
      { title: 'b', icon: './poro-fragments/x.png' },
      { title: 'c' },
    ],
  })
  assert.deepEqual(icons, ['lcu://lol-game-data/assets/v1/item.png', './poro-fragments/x.png'])

  const rows = [{ id: 1 }, { id: 2 }, { id: 3 }]
  assert.deepEqual(lib.moveListItem(rows, 0, 2).map((row) => row.id), [2, 3, 1])
  assert.deepEqual(lib.moveListItem(rows, 2, 0).map((row) => row.id), [3, 1, 2])
  assert.deepEqual(lib.moveListItem(rows, 1, 1).map((row) => row.id), [1, 2, 3])
  assert.deepEqual(lib.moveListItem(rows, -1, 2).map((row) => row.id), [1, 2, 3])
  assert.deepEqual(lib.moveListItem(rows, 0, 9).map((row) => row.id), [1, 2, 3])

  const autoCost = lib.buildAutoExchangeCost([
    { goodsId: 402, quantity: 2 },
    { goodsId: 405, quantity: 1 },
    { goodsId: 999, quantity: 5 },
  ], [
    { goodsId: 402, price: 100, currency: 'silver' },
    { goodsId: 405, price: 115, currency: 'gold' },
  ])
  assert.deepEqual(autoCost, { silver: 200, gold: 115, count: 2 })
})
