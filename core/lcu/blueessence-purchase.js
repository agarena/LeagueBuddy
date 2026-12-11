'use strict'

function cancellation(code, message) {
  return Object.assign(new Error(message), { code })
}

function validateItems(items) {
  if (!Array.isArray(items) || !items.length) throw cancellation('INVALID_ITEMS', '请先选择要购买的商品')
  for (const item of items) {
    if (!item || !Number.isInteger(Number(item.itemId)) || !item.inventoryType) {
      throw cancellation('INVALID_ITEMS', '商品信息不完整')
    }
    if (item.currency !== 'IP') throw cancellation('ONLY_BLUE_ESSENCE', '该功能只支持蓝色精粹购买')
    if (!Number.isFinite(Number(item.price)) || Number(item.price) <= 0) {
      throw cancellation('INVALID_PRICE', '商品价格无效')
    }
  }
}

function defaultSleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(cancellation('ABORTED', '购买已停止'))
    }
    if (signal?.aborted) onAbort()
    else signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function createBlueEssencePurchaseService({ discover, request, sleep = defaultSleep, random = Math.random, now = Date.now } = {}) {
  let activeController = null

  async function wallet(conn) {
    const response = await request(conn, '/lol-inventory/v1/wallet/IP', { timeout: 8000 })
    const balance = Number(response?.json?.lol_blue_essence)
    if (!response || response.status !== 200 || !Number.isFinite(balance)) {
      throw cancellation('WALLET_UNAVAILABLE', '无法读取蓝色精粹余额')
    }
    return balance
  }

  async function purchasable(conn, item) {
    const query = new URLSearchParams({ inventoryType: item.inventoryType, itemId: String(item.itemId) })
    const response = await request(conn, `/lol-purchase-widget/v1/purchasable-item?${query.toString()}`, { timeout: 10000 })
    if (!response || response.status !== 200 || !response.json) {
      throw cancellation('PURCHASE_CHECK_FAILED', '购买前校验失败')
    }
    return response.json
  }

  function ipPrice(info, item) {
    for (const option of info?.purchaseOptions || []) {
      for (const detail of option.priceDetails || []) {
        const key = detail.itemKey || {}
        if (Number(key.itemId) !== Number(item.itemId) || key.inventoryType !== item.inventoryType) continue
        if (String(key.subInventoryType || '') !== String(item.subInventoryType || '')) continue
        if (detail.price?.currencyType === 'IP') return detail.price
      }
    }
    return null
  }

  async function preview(items) {
    validateItems(items)
    const conn = await discover({ force: false })
    if (!conn) throw cancellation('NO_CLIENT', '未检测到客户端')
    const balance = await wallet(conn)
    const total = items.reduce((sum, item) => sum + Number(item.price), 0)
    return { total, balance, afterBalance: balance - total, affordable: balance >= total, currency: 'IP' }
  }

  async function purchase(items, { signal, onProgress = () => {} } = {}) {
    validateItems(items)
    if (activeController) throw cancellation('PURCHASE_BUSY', '已有购买任务正在进行')
    const controller = new AbortController()
    activeController = controller
    const abort = () => controller.abort()
    if (signal?.aborted) controller.abort()
    else signal?.addEventListener('abort', abort, { once: true })

    const results = []
    let sent = 0
    let balance = null
    let failure = null
    let currentIndex = -1
    const emit = (event) => {
      try { onProgress(event) } catch { /* progress observers cannot break purchasing */ }
    }

    try {
      if (controller.signal.aborted) throw cancellation('ABORTED', '购买已停止')
      const conn = await discover({ force: false })
      if (!conn) throw cancellation('NO_CLIENT', '未检测到客户端')
      balance = await wallet(conn)

      for (let index = 0; index < items.length; index += 1) {
        currentIndex = index
        if (controller.signal.aborted) throw cancellation('ABORTED', '购买已停止')
        const item = items[index]
        emit({ status: 'checking', index, total: items.length, item, balance })
        const info = await purchasable(conn, item)
        if (info.item?.owned) {
          results.push({ item, status: 'skipped', reason: 'already-owned' })
          emit({ status: 'skipped', index, total: items.length, item, balance, reason: 'already-owned' })
          continue
        }
        if (Array.isArray(info.validationErrors) && info.validationErrors.length) {
          throw cancellation('NOT_PURCHASABLE', `${item.name} 当前不可购买`)
        }
        const price = ipPrice(info, item)
        if (!price || !price.purchasable) throw cancellation('NOT_PURCHASABLE', `${item.name} 当前不可购买`)
        if (Number(price.price) !== Number(item.price)) {
          throw cancellation('PRICE_CHANGED', `${item.name} 价格已变化，请刷新后重试`)
        }
        if (balance < Number(price.price)) throw cancellation('INSUFFICIENT_BALANCE', '蓝色精粹不足')

        const purchaseItem = {
          itemKey: {
            inventoryType: item.inventoryType,
            itemId: Number(item.itemId),
            subInventoryType: item.subInventoryType || '',
          },
          purchaseCurrencyInfo: {
            currencyType: 'IP',
            originalPrice: Number(price.originalPrice),
            price: Number(price.price),
            purchasable: true,
          },
          quantity: 1,
        }
        emit({ status: 'buying', index, total: items.length, item, balance })
        const response = await request(conn, '/lol-purchase-widget/v2/purchaseItems', {
          method: 'POST',
          body: { items: [purchaseItem] },
          timeout: 15000,
        })
        if (!response || response.status !== 200 || !response.json) {
          throw cancellation('PURCHASE_FAILED', `${item.name} 购买请求失败`)
        }
        if (response.json.useRMSConfirmation) {
          throw cancellation('CLIENT_CONFIRMATION_REQUIRED', `${item.name} 需要在客户端内确认`)
        }
        if (!Array.isArray(response.json.transactions) || !response.json.transactions.length) {
          throw cancellation('PURCHASE_UNKNOWN', `${item.name} 未返回明确交易结果，已停止以避免重复购买`)
        }

        const verified = await purchasable(conn, item)
        if (['champion', 'skin', 'chroma'].includes(item.category) && !verified.item?.owned) {
          throw cancellation('PURCHASE_UNKNOWN', `${item.name} 交易已提交但拥有状态未确认，已停止`)
        }
        balance = await wallet(conn)
        sent += 1
        results.push({ item, status: 'sent', transactionId: response.json.transactions[0].transactionId || '' })
        emit({ status: 'sent', index, total: items.length, item, balance })

        if (index < items.length - 1) {
          const delay = Math.round(500 + random() * 1000)
          await sleep(delay, controller.signal)
        }
      }
    } catch (error) {
      failure = error
      if (currentIndex >= 0 && results.length === currentIndex) {
        results.push({ item: items[currentIndex], status: 'failed', code: error.code || 'PURCHASE_FAILED', error: error.message })
        emit({ status: 'failed', index: currentIndex, total: items.length, item: items[currentIndex], code: error.code, error: error.message, balance })
      }
    } finally {
      signal?.removeEventListener('abort', abort)
      if (activeController === controller) activeController = null
    }

    if (failure) {
      return { ok: false, code: failure.code || 'PURCHASE_FAILED', error: failure.message, sent, results, balance }
    }
    emit({ status: 'done', total: items.length, sent, balance })
    return { ok: true, sent, results, balance }
  }

  return {
    preview,
    purchase,
    stop() {
      activeController?.abort()
    },
    isRunning() {
      return !!activeController
    },
  }
}

module.exports = { createBlueEssencePurchaseService }
