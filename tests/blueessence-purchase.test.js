'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { createBlueEssencePurchaseService } = require('../core/lcu/blueessence-purchase')

function item(overrides = {}) {
  return {
    key: 'CHAMPION_SKIN:RECOLOR:10011',
    inventoryType: 'CHAMPION_SKIN',
    itemId: 10011,
    subInventoryType: 'RECOLOR',
    name: '测试炫彩',
    price: 2000,
    currency: 'IP',
    owned: false,
    ...overrides,
  }
}

function fixture(options = {}) {
  const calls = []
  const sleeps = []
  const progress = []
  let balance = options.balance ?? 10000
  let owned = new Set(options.owned || [])
  const inventoryIds = new Set(options.inventoryOwned || [])
  let submissions = 0
  let inventoryRequests = 0
  const purchasedIds = new Set()
  const checkCalls = new Map()
  const capCalls = []
  const request = async (conn, apiPath, config = {}) => {
    calls.push({ apiPath, config })
    if (apiPath === '/lol-inventory/v1/wallet/IP') {
      if (options.walletFails && submissions > 0) return { status: 500, json: null }
      return { status: 200, json: { lol_blue_essence: balance } }
    }
    if (apiPath.startsWith('/lol-inventory/v2/inventory/')) {
      inventoryRequests += 1
      const type = decodeURIComponent(apiPath.split('/').pop())
      if (options.inventoryFailTimes != null && inventoryRequests <= options.inventoryFailTimes) return { status: 500, json: null }
      if (options.inventoryFails) return { status: 500, json: null }
      return { status: 200, json: [...inventoryIds].map((id) => ({ itemId: id, owned: true, inventoryType: type })) }
    }
    if (apiPath.startsWith('/lol-purchase-widget/v1/purchasable-item')) {
      const url = new URL(apiPath, 'http://localhost')
      const itemId = Number(url.searchParams.get('itemId'))
      if (options.failCheckIds && options.failCheckIds.includes(itemId)) return { status: 500, json: null }
      const checkCount = (checkCalls.get(itemId) || 0) + 1
      checkCalls.set(itemId, checkCount)
      if (options.timeoutCheckOnce && options.timeoutCheckOnce.includes(itemId) && checkCount === 1) {
        return { status: 0, json: null, text: '', error: 'timeout' }
      }
      const current = options.items?.find((entry) => entry.itemId === itemId) || item({ itemId })
      const queryType = url.searchParams.get('inventoryType') || current.inventoryType
      const targetDetail = {
        itemKey: { inventoryType: queryType, itemId, subInventoryType: current.subInventoryType },
        price: { currencyType: options.noIpPrice ? 'RP' : 'IP', originalPrice: current.price, price: current.price, purchasable: !options.unpurchasable },
      }
      const bundleBase = Array.isArray(options.bundleItemIds) ? options.bundleItemIds.includes(itemId) : !!options.bundleWithBase
      const priceDetails = bundleBase
        ? [
            {
              itemKey: { inventoryType: 'CHAMPION_SKIN', itemId: 240018, subInventoryType: '' },
              price: { currencyType: 'RP', originalPrice: 8900, price: 8900, purchasable: false },
            },
            targetDetail,
          ]
        : [targetDetail]
      return {
        status: 200,
        json: {
          item: { owned: owned.has(itemId), inventoryType: queryType, itemId, subInventoryType: current.subInventoryType },
          dependencies: (options.dependenciesById && options.dependenciesById[itemId]) || options.dependencies || [],
          purchaseOptions: [{ priceDetails }],
          validationErrors: options.validationErrors || [],
        },
      }
    }
    if (apiPath === '/lol-store/v1/catalog') {
      return { status: 200, json: options.catalog || [] }
    }
    if (apiPath === '/lol-purchase-widget/v3/purchaseOfferViaCap') {
      capCalls.push(config.body)
      if (options.capError) return { status: options.capError.status || 500, json: options.capError.json || null }
      if (options.capNoOrder) return { status: 200, json: { legacy: false, orderDto: null } }
      const offer = (options.capOffers || {})[config.body.offerId]
      if (!offer) return { status: 400, json: { message: 'unknown offer' } }
      if (offer.price != null && Number(offer.price) !== Number(config.body.price)) {
        return { status: 400, json: { message: 'price mismatch' } }
      }
      const targetId = Number(offer.itemId)
      owned.add(targetId)
      inventoryIds.add(targetId)
      purchasedIds.add(targetId)
      balance -= Number(config.body.price)
      return { status: 200, json: { legacy: false, orderDto: { data: { id: `cap-${targetId}` } } } }
    }
    if (apiPath === '/lol-purchase-widget/v2/purchaseItems') {
      submissions += 1
      if (options.purchaseError) return { status: options.purchaseError.status, json: options.purchaseError.json || null, text: options.purchaseError.text || '' }
      if (options.purchaseStatus) return { status: options.purchaseStatus, json: null }
      const purchased = config.body.items[0].itemKey.itemId
      if (options.rejectIds && options.rejectIds.includes(purchased)) {
        return { status: 400, json: { message: '需要先拥有原皮肤' } }
      }
      purchasedIds.add(purchased)
      if (options.purchaseThrows) throw new Error('purchase failed')
      if (options.ownedAfterPurchase !== false) {
        owned.add(purchased)
        inventoryIds.add(purchased)
      }
      if (!options.noCharge) balance -= config.body.items[0].purchaseCurrencyInfo.price
      return { status: 200, json: { items: config.body.items, transactions: options.noTransactions ? [] : [{ transactionId: `tx-${purchased}`, itemKey: config.body.items[0].itemKey }], useRMSConfirmation: !!options.rms } }
    }
    throw new Error(`unexpected ${apiPath}`)
  }
  const service = createBlueEssencePurchaseService({
    discover: async () => ({ port: 1234 }),
    request,
    sleep: async (ms) => { sleeps.push(ms) },
    random: () => options.random ?? 0.5,
    now: () => 0,
  })
  return { service, calls, sleeps, progress, capCalls, getBalance: () => balance }
}

test('preview totals selected blue essence items and checks balance', async () => {
  const f = fixture({ balance: 5000 })
  const result = await f.service.preview([item(), item({ itemId: 10012, price: 2000 })])
  assert.equal(result.total, 4000)
  assert.equal(result.balance, 5000)
  assert.equal(result.afterBalance, 1000)
  assert.equal(result.affordable, true)
})

test('purchase validates each item, submits one at a time and waits random 500-1500ms', async () => {
  const f = fixture({ balance: 10000, random: 0.5 })
  const result = await f.service.purchase([item(), item({ itemId: 10012, price: 2000 })], { onProgress: (event) => f.progress.push(event) })
  assert.equal(result.ok, true)
  assert.equal(result.sent, 2)
  assert.deepEqual(f.sleeps, [1000])
  assert.equal(f.calls.filter((call) => call.apiPath === '/lol-purchase-widget/v2/purchaseItems').length, 2)
  assert.equal(f.progress.at(-1).status, 'done')
  assert.equal(f.getBalance(), 6000)
})

test('purchase skips an item whose price changed without touching the rest', async () => {
  const f = fixture({ balance: 10000, items: [item({ price: 2500 }), item({ itemId: 10012, price: 2000 })] })
  const result = await f.service.purchase([item({ price: 2000 }), item({ itemId: 10012, price: 2000 })])
  assert.equal(result.ok, true)
  assert.equal(result.sent, 1)
  assert.equal(result.results[0].status, 'skipped')
  assert.equal(result.results[0].code, 'PRICE_CHANGED')
  assert.equal(f.calls.filter((call) => call.apiPath === '/lol-purchase-widget/v2/purchaseItems').length, 1)
})

test('purchase preflight uses the client-supported item query without subInventoryType', async () => {
  const f = fixture({ balance: 10000 })
  const target = item({ itemId: 4020, name: '奥德赛 崔斯特 虫洞穿行者', category: 'chroma', baseSkinOwned: true })
  const result = await f.service.purchase([target])
  assert.equal(result.ok, true)
  const checks = f.calls.filter((call) => call.apiPath.startsWith('/lol-purchase-widget/v1/purchasable-item'))
  assert.ok(checks.length >= 1)
  for (const call of checks) {
    assert.equal(new URL(call.apiPath, 'http://localhost').searchParams.has('subInventoryType'), false)
  }
  const submission = f.calls.find((call) => call.apiPath === '/lol-purchase-widget/v2/purchaseItems')
  assert.equal(submission.config.body.items[0].itemKey.subInventoryType, 'RECOLOR')
})

test('purchase skips items that became owned and continues safely', async () => {
  const f = fixture({ balance: 10000, owned: [10011] })
  const result = await f.service.purchase([item(), item({ itemId: 10012, price: 2000 })])
  assert.equal(result.ok, true)
  assert.equal(result.sent, 1)
  assert.equal(result.results[0].status, 'skipped')
})

test('purchase keeps going after a per-item failure and reports final counts', async () => {
  const rejected = fixture({ balance: 10000, purchaseStatus: 400 })
  const rejectedResult = await rejected.service.purchase([item(), item({ itemId: 10012 })])
  assert.equal(rejectedResult.ok, true)
  assert.equal(rejectedResult.sent, 0)
  assert.equal(rejectedResult.results.length, 2)
  assert.equal(rejectedResult.results[0].status, 'skipped')
  assert.equal(rejectedResult.results[0].code, 'PURCHASE_REJECTED')

  const ownedFlag = fixture({ balance: 10000, validationErrors: [{ id: 'validation.item.owned' }] })
  const ownedResult = await ownedFlag.service.purchase([item()])
  assert.equal(ownedResult.results[0].status, 'skipped')
  assert.equal(ownedResult.results[0].code, 'ALREADY_OWNED')

  const poor = fixture({ balance: 1000, items: [item({ price: 3000 }), item({ itemId: 10012, price: 500 })] })
  const poorResult = await poor.service.purchase([item({ price: 3000 }), item({ itemId: 10012, price: 500 })])
  assert.equal(poorResult.ok, true)
  assert.equal(poorResult.failed, 1)
  assert.equal(poorResult.sent, 1)
  assert.equal(poorResult.results[0].status, 'failed')
  assert.equal(poorResult.results[0].code, 'INSUFFICIENT_BALANCE')
  assert.equal(poorResult.results[1].status, 'sent')
})

test('purchase ignores the purchasable flag and trusts the transaction result', async () => {
  const f = fixture({ balance: 10000, unpurchasable: true })
  const result = await f.service.purchase([item({ category: 'chroma', baseSkinOwned: true })])
  assert.equal(result.ok, true)
  assert.equal(result.sent, 1)
  assert.equal(result.results[0].status, 'sent')
})

test('purchase skips items without a blue essence price', async () => {
  const f = fixture({ balance: 10000, noIpPrice: true })
  const result = await f.service.purchase([item()])
  assert.equal(result.ok, true)
  assert.equal(result.sent, 0)
  assert.equal(result.results[0].code, 'NO_BLUE_ESSENCE_PRICE')
  assert.equal(f.calls.filter((call) => call.apiPath === '/lol-purchase-widget/v2/purchaseItems').length, 0)
})

test('purchase buys a chroma through the CAP order when its base skin is unowned', async () => {
  const chroma = item({
    key: 'CHAMPION_SKIN:RECOLOR:240022',
    itemId: 240022,
    name: '狗粮克烈 吃了更健康！',
    category: 'chroma',
    baseSkinOwned: false,
    offerId: 'offer-240022',
  })
  const other = item({ itemId: 10012, name: '另一件炫彩', category: 'chroma', baseSkinOwned: true })
  const f = fixture({
    balance: 10000,
    items: [chroma, other],
    bundleItemIds: [240022],
    dependenciesById: {
      240022: [
        { inventoryType: 'CHAMPION', itemId: 240, name: '暴怒骑士 克烈', owned: true },
        { inventoryType: 'CHAMPION_SKIN', itemId: 240018, name: '狗粮克烈', owned: false },
      ],
    },
    capOffers: { 'offer-240022': { itemId: 240022, price: 2000 } },
  })
  const result = await f.service.purchase([chroma, other])
  assert.equal(result.ok, true)
  assert.equal(result.sent, 2)
  assert.equal(result.skipped, 0)
  assert.equal(result.failed, 0)
  assert.equal(result.results[0].status, 'sent')
  assert.equal(result.results[0].transactionId, 'cap-240022')
  assert.equal(result.results[1].status, 'sent')
  assert.equal(f.capCalls.length, 1)
  assert.deepEqual(f.capCalls[0], { offerId: 'offer-240022', currencyType: 'IP', quantity: 1, price: 2000 })
  const submissions = f.calls.filter((call) => call.apiPath === '/lol-purchase-widget/v2/purchaseItems')
  assert.equal(submissions.length, 1)
  assert.equal(submissions[0].config.body.items[0].itemKey.itemId, 10012)
  assert.equal(f.getBalance(), 6000)
})

test('purchase does not CAP-buy a bundled chroma when the option has no IP price', async () => {
  const chroma = item({ itemId: 240022, name: '狗粮克烈 吃了更健康！', category: 'chroma', baseSkinOwned: false, offerId: 'offer-240022' })
  const f = fixture({
    balance: 10000,
    items: [chroma],
    bundleItemIds: [240022],
    noIpPrice: true,
    capOffers: { 'offer-240022': { itemId: 240022, price: 2000 } },
  })
  const result = await f.service.purchase([chroma])
  assert.equal(result.ok, true)
  assert.equal(result.sent, 0)
  assert.equal(result.results[0].status, 'skipped')
  assert.equal(result.results[0].code, 'NO_BLUE_ESSENCE_PRICE')
  assert.equal(f.capCalls.length, 0)
  assert.equal(f.calls.filter((call) => call.apiPath === '/lol-purchase-widget/v2/purchaseItems').length, 0)
})

test('purchase resolves offerId from the store catalog when the item lacks one', async () => {
  const chroma = item({ itemId: 240022, name: '狗粮克烈 吃了更健康！', category: 'chroma', baseSkinOwned: false })
  const f = fixture({
    balance: 10000,
    items: [chroma],
    bundleItemIds: [240022],
    catalog: [{ inventoryType: 'CHAMPION_SKIN', itemId: 240022, offerId: 'offer-from-catalog' }],
    capOffers: { 'offer-from-catalog': { itemId: 240022, price: 2000 } },
  })
  const result = await f.service.purchase([chroma])
  assert.equal(result.ok, true)
  assert.equal(result.sent, 1)
  assert.equal(f.capCalls.length, 1)
  assert.equal(f.capCalls[0].offerId, 'offer-from-catalog')
  assert.equal(f.calls.filter((call) => call.apiPath === '/lol-store/v1/catalog').length, 1)
})

test('purchase falls back to CAP order when V2 purchaseItems is refused by storefrontserver', async () => {
  const chroma = item({ itemId: 240022, name: '狗粮克烈 吃了更健康！', category: 'chroma', baseSkinOwned: true, offerId: 'offer-240022' })
  const f = fixture({
    balance: 10000,
    items: [chroma],
    capOffers: { 'offer-240022': { itemId: 240022, price: 2000 } },
    purchaseError: {
      status: 500,
      json: { errorCode: 'RPC_ERROR', message: 'Unsuccessful purchase request via store.storefrontserver' },
    },
  })
  const result = await f.service.purchase([chroma])
  assert.equal(result.ok, true)
  assert.equal(result.sent, 1)
  assert.equal(result.skipped, 0)
  assert.equal(result.failed, 0)
  assert.equal(result.results[0].transactionId, 'cap-240022')
  assert.equal(f.calls.filter((call) => call.apiPath === '/lol-purchase-widget/v2/purchaseItems').length, 1)
  assert.equal(f.capCalls.length, 1)
  assert.equal(f.getBalance(), 8000)
})

test('purchase treats a storefront server rejection as a per-item skip for non-chroma items', async () => {
  const first = item({ subInventoryType: '', name: '测试皮肤' })
  const second = item({ itemId: 10012, subInventoryType: '', name: '另一件皮肤' })
  const f = fixture({
    balance: 10000,
    items: [first, second],
    purchaseError: {
      status: 500,
      json: { errorCode: 'RPC_ERROR', message: 'Unsuccessful purchase request via store.storefrontserver' },
    },
  })
  const result = await f.service.purchase([first, second])
  assert.equal(result.ok, true)
  assert.equal(result.sent, 0)
  assert.equal(result.skipped, 2)
  assert.equal(result.failed, 0)
  assert.equal(result.results[0].status, 'skipped')
  assert.equal(result.results[0].code, 'PURCHASE_REJECTED')
  assert.match(result.results[0].reason, /客户端商城拒绝该笔交易/)
  assert.match(result.results[0].reason, /storefrontserver/)
  assert.equal(f.capCalls.length, 0)
  assert.equal(f.calls.filter((call) => call.apiPath === '/lol-purchase-widget/v2/purchaseItems').length, 2)
})

test('purchase submits chroma without owned base skin and lets the store decide', async () => {
  const chroma = item({ itemId: 555002, name: '怨之砂 派克 圣金', category: 'chroma', baseSkinOwned: false })
  const other = item({ itemId: 10012, name: '另一件炫彩', category: 'chroma', baseSkinOwned: true })
  const f = fixture({ balance: 10000, items: [chroma, other] })
  const result = await f.service.purchase([chroma, other])
  assert.equal(result.ok, true)
  assert.equal(result.sent, 2)
  assert.equal(f.calls.filter((call) => call.apiPath === '/lol-purchase-widget/v2/purchaseItems').length, 2)
})

test('purchase skips a chroma the store rejects and continues with the rest', async () => {
  const chroma = item({ itemId: 555002, name: '怨之砂 派克 圣金', category: 'chroma', baseSkinOwned: false })
  const other = item({ itemId: 10012, name: '另一件炫彩', category: 'chroma', baseSkinOwned: true })
  const f = fixture({ balance: 10000, items: [chroma, other], rejectIds: [555002] })
  const result = await f.service.purchase([chroma, other])
  assert.equal(result.ok, true)
  assert.equal(result.sent, 1)
  assert.equal(result.results[0].status, 'skipped')
  assert.equal(result.results[0].code, 'PURCHASE_REJECTED')
  assert.match(result.results[0].reason, /需要先拥有原皮肤/)
  assert.equal(f.calls.filter((call) => call.apiPath === '/lol-purchase-widget/v2/purchaseItems').length, 2)
})


test('purchase reports client-confirmation items as failures and continues', async () => {
  const f = fixture({ balance: 10000, rms: true })
  const result = await f.service.purchase([item()])
  assert.equal(result.ok, true)
  assert.equal(result.failed, 1)
  assert.equal(result.results[0].status, 'failed')
  assert.equal(result.results[0].code, 'CLIENT_CONFIRMATION_REQUIRED')
})

test('purchase reports pending items and final counts when stopped mid-batch', async () => {
  const f = fixture({ balance: 10000 })
  const controller = new AbortController()
  const targets = [item({ itemId: 4020 }), item({ itemId: 4021 }), item({ itemId: 4022 })]
  const result = await f.service.purchase(targets, {
    signal: controller.signal,
    onProgress: (event) => {
      f.progress.push(event)
      if (event.status === 'sent' && event.index === 0) controller.abort()
    },
  })
  assert.equal(result.ok, false)
  assert.equal(result.code, 'ABORTED')
  assert.equal(result.sent, 1)
  assert.equal(result.pending, 2)
  assert.deepEqual(result.results.map((row) => row.status), ['sent', 'pending', 'pending'])
  assert.equal(f.progress.at(-1).status, 'done')
  assert.equal(f.progress.at(-1).pending, 2)
})

test('purchase verifies delivery and wallet balance for statstones and rune pages', async () => {
  for (const target of [
    item({ inventoryType: 'STATSTONE', subInventoryType: '', itemId: 66600148, category: 'statstone', price: 2500 }),
    item({ inventoryType: 'SPELL_BOOK_PAGE', subInventoryType: '', itemId: 1, category: 'rune', price: 6300 }),
  ]) {
    const delivered = fixture({ balance: 10000, items: [target] })
    const result = await delivered.service.purchase([target])
    assert.equal(result.ok, true)
    assert.equal(result.sent, 1)
    assert.equal(result.results[0].note, undefined)
    assert.equal(delivered.getBalance(), 10000 - target.price)

    // 库存接口不跟踪该类型（如基础星碑），但扣款正确 → 按扣款确认成功。
    const chargeOnly = fixture({ balance: 10000, items: [target], ownedAfterPurchase: false })
    const chargeResult = await chargeOnly.service.purchase([target])
    assert.equal(chargeResult.ok, true)
    assert.equal(chargeResult.sent, 1)
    assert.match(chargeResult.results[0].note, /已按扣款金额确认成功/)
    assert.equal(chargeOnly.getBalance(), 10000 - target.price)

    // 交易返回成功但既没到账也没扣款 → 各件记失败，互不拖累，整批继续跑完。
    const undelivered = fixture({ balance: 10000, items: [target], ownedAfterPurchase: false, noCharge: true })
    const failed = await undelivered.service.purchase([target, item({ itemId: 10012 })])
    assert.equal(failed.ok, true)
    assert.equal(failed.failed, 2)
    assert.equal(failed.sent, 0)
    assert.equal(failed.results.every((row) => row.status === 'failed' && /未检测到扣款/.test(row.error)), true)
    assert.equal(undelivered.calls.filter((call) => call.apiPath === '/lol-purchase-widget/v2/purchaseItems').length, 2)
  }
})

test('purchase counts inventory-unreachable as success when the wallet confirms the charge', async () => {
  const f = fixture({ balance: 10000, inventoryFails: true })
  const result = await f.service.purchase([item(), item({ itemId: 10012 })], { onProgress: (event) => f.progress.push(event) })
  assert.equal(result.ok, true)
  assert.equal(result.sent, 2)
  assert.equal(f.getBalance(), 6000)
  const sentRows = result.results.filter((row) => row.status === 'sent')
  assert.equal(sentRows.length, 2)
  assert.match(sentRows[0].note, /已按扣款金额确认成功/)
})

test('purchase continues when inventory and wallet both cannot confirm the purchase', async () => {
  const f = fixture({ balance: 10000, inventoryFails: true, walletFails: true })
  const result = await f.service.purchase([item(), item({ itemId: 10012 })])
  assert.equal(result.ok, true)
  assert.equal(result.failed, 2)
  assert.equal(result.sent, 0)
  assert.equal(result.pending, 0)
  assert.equal(result.results[0].code, 'PURCHASE_UNKNOWN')
  assert.equal(f.calls.filter((call) => call.apiPath === '/lol-purchase-widget/v2/purchaseItems').length, 2)
})

test('purchase reports unclear transactions as per-item failures and continues the batch', async () => {
  const f = fixture({ balance: 10000, noTransactions: true })
  const result = await f.service.purchase([item(), item({ itemId: 10012 })])
  assert.equal(result.ok, true)
  assert.equal(result.failed, 2)
  assert.equal(result.sent, 0)
  assert.equal(result.results.every((row) => row.code === 'PURCHASE_UNKNOWN'), true)
  assert.equal(f.calls.filter((call) => call.apiPath === '/lol-purchase-widget/v2/purchaseItems').length, 2)
})

test('purchase re-checks inventory after a delay and succeeds when the grant appears', async () => {
  const f = fixture({ balance: 10000, inventoryFailTimes: 4 })
  const result = await f.service.purchase([item()])
  assert.equal(result.ok, true)
  assert.equal(result.sent, 1)
  assert.equal(result.results[0].note, undefined)
  assert.deepEqual(f.sleeps, [400, 400, 1200])
  const inventoryCalls = f.calls.filter((call) => call.apiPath.startsWith('/lol-inventory/v2/inventory/'))
  assert.equal(inventoryCalls.length, 5)
})

test('purchase converts an unclear transaction into a failure and keeps the batch running', async () => {
  const f = fixture({ balance: 10000, inventoryFailTimes: 7, walletFails: true })
  const result = await f.service.purchase([item(), item({ itemId: 10012 })])
  assert.equal(result.ok, true)
  assert.equal(result.failed, 1)
  assert.equal(result.sent, 1)
  assert.match(result.results[0].error, /库存与余额均未能确认/)
  assert.equal(result.results[1].status, 'sent')
  assert.match(result.results[1].note, /到账已确认；扣款金额未能核对/)
})

test('purchase confirms chroma delivery via CHAMPION_SKIN inventory when the store shell says not owned', async () => {
  const f = fixture({ balance: 10000 })
  const chroma = item({ inventoryType: 'RECOLOR', subInventoryType: '', itemId: 13026, name: '孤勇之隐 瑞兹 学识', category: 'chroma', baseSkinOwned: true })
  const result = await f.service.purchase([chroma])
  assert.equal(result.ok, true)
  assert.equal(result.sent, 1)
  assert.equal(result.results[0].note, undefined)
  const inventoryCalls = f.calls.filter((call) => call.apiPath.startsWith('/lol-inventory/v2/inventory/'))
  assert.equal(inventoryCalls.length, 2)
  for (const call of inventoryCalls) assert.ok(call.apiPath.endsWith('/inventory/CHAMPION_SKIN'))
})

test('purchase skips items already present in inventory before contacting the store', async () => {
  const f = fixture({ balance: 10000, inventoryOwned: [10011] })
  const result = await f.service.purchase([item(), item({ itemId: 10012 })])
  assert.equal(result.ok, true)
  assert.equal(result.sent, 1)
  assert.equal(result.results[0].status, 'skipped')
  assert.equal(result.results[0].code, 'ALREADY_OWNED')
  assert.equal(f.calls.filter((call) => call.apiPath.startsWith('/lol-purchase-widget/v1/purchasable-item')).filter((call) => new URL(call.apiPath, 'http://localhost').searchParams.get('itemId') === '10011').length, 0)
  assert.equal(f.calls.filter((call) => call.apiPath === '/lol-purchase-widget/v2/purchaseItems').length, 1)
})

test('purchase reports charge mismatches without stopping the batch', async () => {
  const noCharge = fixture({ balance: 10000, noCharge: true, ownedAfterPurchase: false })
  const noChargeResult = await noCharge.service.purchase([item()])
  assert.equal(noChargeResult.ok, true)
  assert.equal(noChargeResult.failed, 1)
  assert.equal(noChargeResult.results[0].status, 'failed')
  assert.equal(noChargeResult.results[0].code, 'PURCHASE_UNKNOWN')
  assert.match(noChargeResult.results[0].error, /未检测到扣款/)

  const wrongAmount = fixture({ balance: 10000, noCharge: true })
  const wrongAmountResult = await wrongAmount.service.purchase([item()])
  assert.equal(wrongAmountResult.ok, true)
  assert.equal(wrongAmountResult.sent, 1)
  assert.match(wrongAmountResult.results[0].note, /到账已确认，扣款金额与预期不符/)
  assert.equal(wrongAmount.getBalance(), 10000)
})

test('purchase retries a timed-out preflight check and still buys the item', async () => {
  const f = fixture({ balance: 10000, timeoutCheckOnce: [10011] })
  const result = await f.service.purchase([item()])
  assert.equal(result.ok, true)
  assert.equal(result.sent, 1)
  const checks = f.calls.filter((call) => call.apiPath.startsWith('/lol-purchase-widget/v1/purchasable-item'))
  assert.equal(checks.length, 2)
  assert.deepEqual(f.sleeps, [800])
})

test('purchase does not retry a deterministic check failure', async () => {
  const f = fixture({ balance: 10000, failCheckIds: [10011] })
  const result = await f.service.purchase([item(), item({ itemId: 10012 })])
  assert.equal(result.ok, true)
  assert.equal(result.sent, 1)
  assert.equal(result.results[0].status, 'failed')
  assert.equal(result.results[0].code, 'PURCHASE_CHECK_FAILED')
  const failedChecks = f.calls.filter((call) => call.apiPath.startsWith('/lol-purchase-widget/v1/purchasable-item')).filter((call) => new URL(call.apiPath, 'http://localhost').searchParams.get('itemId') === '10011')
  assert.equal(failedChecks.length, 1)
})

test('purchase honors abort before starting and stops without retry', async () => {
  const f = fixture({ balance: 10000 })
  const controller = new AbortController()
  controller.abort()
  const result = await f.service.purchase([item()], { signal: controller.signal })
  assert.equal(result.ok, false)
  assert.equal(result.code, 'ABORTED')
  assert.equal(f.calls.length, 0)
})
