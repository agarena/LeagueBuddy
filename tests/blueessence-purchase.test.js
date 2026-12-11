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
  const request = async (conn, apiPath, config = {}) => {
    calls.push({ apiPath, config })
    if (apiPath === '/lol-inventory/v1/wallet/IP') return { status: 200, json: { lol_blue_essence: balance } }
    if (apiPath.startsWith('/lol-purchase-widget/v1/purchasable-item')) {
      const url = new URL(apiPath, 'http://localhost')
      const itemId = Number(url.searchParams.get('itemId'))
      const current = options.items?.find((entry) => entry.itemId === itemId) || item({ itemId })
      return {
        status: 200,
        json: {
          item: { owned: owned.has(itemId), inventoryType: current.inventoryType, itemId, subInventoryType: current.subInventoryType },
          purchaseOptions: [{ priceDetails: [{ itemKey: { inventoryType: current.inventoryType, itemId, subInventoryType: current.subInventoryType }, price: { currencyType: 'IP', originalPrice: current.price, price: current.price, purchasable: !options.unpurchasable } }] }],
          validationErrors: options.validationErrors || [],
        },
      }
    }
    if (apiPath === '/lol-purchase-widget/v2/purchaseItems') {
      const purchased = config.body.items[0].itemKey.itemId
      if (options.purchaseThrows) throw new Error('purchase failed')
      owned.add(purchased)
      balance -= config.body.items[0].purchaseCurrencyInfo.price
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
  return { service, calls, sleeps, progress, getBalance: () => balance }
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

test('purchase stops before submitting when the current price changes', async () => {
  const f = fixture({ balance: 10000, items: [item({ price: 2500 })] })
  const result = await f.service.purchase([item({ price: 2000 })])
  assert.equal(result.ok, false)
  assert.equal(result.code, 'PRICE_CHANGED')
  assert.equal(f.calls.filter((call) => call.apiPath === '/lol-purchase-widget/v2/purchaseItems').length, 0)
})

test('purchase skips items that became owned and continues safely', async () => {
  const f = fixture({ balance: 10000, owned: [10011] })
  const result = await f.service.purchase([item(), item({ itemId: 10012, price: 2000 })])
  assert.equal(result.ok, true)
  assert.equal(result.sent, 1)
  assert.equal(result.results[0].status, 'skipped')
})

test('purchase stops on validation errors and insufficient balance', async () => {
  const invalid = fixture({ balance: 10000, validationErrors: [{ id: 'validation.item.not.enough.currency' }] })
  const invalidResult = await invalid.service.purchase([item()])
  assert.equal(invalidResult.ok, false)
  assert.equal(invalidResult.code, 'NOT_PURCHASABLE')

  const poor = fixture({ balance: 1000 })
  const poorResult = await poor.service.purchase([item()])
  assert.equal(poorResult.ok, false)
  assert.equal(poorResult.code, 'INSUFFICIENT_BALANCE')
})

test('purchase treats missing transactions as unknown and never retries', async () => {
  const f = fixture({ balance: 10000, noTransactions: true })
  const result = await f.service.purchase([item(), item({ itemId: 10012 })])
  assert.equal(result.ok, false)
  assert.equal(result.code, 'PURCHASE_UNKNOWN')
  assert.equal(f.calls.filter((call) => call.apiPath === '/lol-purchase-widget/v2/purchaseItems').length, 1)
})

test('purchase stops when client-side RMS confirmation is required', async () => {
  const f = fixture({ balance: 10000, rms: true })
  const result = await f.service.purchase([item()])
  assert.equal(result.ok, false)
  assert.equal(result.code, 'CLIENT_CONFIRMATION_REQUIRED')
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
