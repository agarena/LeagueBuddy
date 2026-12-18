'use strict'

function cancellation(code, message) {
  return Object.assign(new Error(message), { code })
}

// 这些失败只影响当前这一件：记失败后继续买剩下的，不中断整批。
// 商城服务端对已拥有的唯一性商品会拒绝重复购买，因此即使单件结果未知也不必停批。
const CONTINUE_ON_ERROR = new Set([
  'INSUFFICIENT_BALANCE',
  'PURCHASE_CHECK_FAILED',
  'PURCHASE_UNKNOWN',
  'CLIENT_CONFIRMATION_REQUIRED',
])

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

  // 购买前校验：只读 GET，瞬态超时（status 0）安全重试；明确拒绝（4xx/5xx）不重试。
  async function purchasable(conn, item, { signal } = {}) {
    const query = new URLSearchParams({ inventoryType: item.inventoryType, itemId: String(item.itemId) })
    let response = null
    for (let attempt = 0; attempt < 3; attempt += 1) {
      response = await request(conn, `/lol-purchase-widget/v1/purchasable-item?${query.toString()}`, { timeout: 10000 })
      if (response && response.status !== 0) break
      if (attempt < 2) await sleep(800, signal)
    }
    if (!response || response.status !== 200 || !response.json) {
      const status = response?.status || 0
      const detail = response?.text || response?.json?.message || response?.error || ''
      throw cancellation('PURCHASE_CHECK_FAILED', `购买前校验失败（HTTP ${status}${detail ? '：' + String(detail).slice(0, 160) : ''}）`)
    }
    return response.json
  }

  // 库存接口是到账确认的权威来源。实测（2026-12）：炫彩在库存服务里归属 CHAMPION_SKIN
  //（RECOLOR 类型查询返回空数组）；商城 purchasable-item 对已购/已下架商品返回空心壳
  //（owned=false + validation.item.not.active），因此商城接口不作为到账凭证。
  const RECEIPT_INVENTORY_QUERY_TYPE = new Map([['RECOLOR', 'CHAMPION_SKIN']])

  // 拉取某类型已拥有 itemId 集合；接口异常重试后仍失败返回 null（交由扣款核对仲裁）。
  // 传输层抛出的异常同样按"接口不可用"处理，绝不向上传播打断购买流程。
  async function inventoryOwnedIds(conn, queryType, signal, attempts = 3) {
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      let response = null
      try {
        response = await request(conn, `/lol-inventory/v2/inventory/${encodeURIComponent(queryType)}`, { timeout: 10000 })
      } catch {
        response = null
      }
      if (response && response.status === 200 && Array.isArray(response.json)) {
        const ids = new Set()
        for (const entry of response.json) {
          if (entry && entry.owned && Number.isFinite(Number(entry.itemId))) ids.add(Number(entry.itemId))
        }
        return ids
      }
      if (attempt < attempts - 1) await sleep(400, signal)
    }
    return null
  }

  // 只接受“只包含目标商品本身”的独立报价，用于常规 purchaseItems 提交。
  // 缺少原皮肤时，单商品查询会把原皮肤（RP）和炫彩（IP）放进同一个选项；
  // 这种组合价格不能当作常规独立报价，改走 CAP 订单入口（见 submitViaCap）。
  function matchesTarget(detail, item) {
    const key = detail?.itemKey || {}
    return key.inventoryType === item.inventoryType && Number(key.itemId) === Number(item.itemId)
  }

  function targetIpPrice(details, item) {
    for (const detail of details) {
      if (!matchesTarget(detail, item)) continue
      if (detail.price?.currencyType !== 'IP') continue
      const keySub = String(detail.itemKey?.subInventoryType || '')
      const itemSub = String(item.subInventoryType || '')
      if (keySub && itemSub && keySub !== itemSub) continue
      return detail.price
    }
    return null
  }

  function ipPrice(info, item) {
    for (const option of info?.purchaseOptions || []) {
      const details = Array.isArray(option.priceDetails) ? option.priceDetails : []
      if (!details.length) continue
      const onlyTarget = details.every((detail) => matchesTarget(detail, item))
      if (!onlyTarget) continue
      const price = targetIpPrice(details, item)
      if (price) return price
    }
    return null
  }

  function bundledIpPrice(info, item) {
    for (const option of info?.purchaseOptions || []) {
      const details = Array.isArray(option.priceDetails) ? option.priceDetails : []
      const price = targetIpPrice(details, item)
      if (price) return price
    }
    return null
  }

  function isChroma(item) {
    return item.inventoryType === 'CHAMPION_SKIN' && String(item.subInventoryType || '').toUpperCase() === 'RECOLOR'
  }

  // 原皮肤 / 英雄等前置商品未拥有时，常规 purchaseItems 会被 storefrontserver 拒绝；
  // 炫彩可改走官方 CAP 订单入口，仍按蓝色精粹扣款并正常入库。
  function unownedDependencies(info) {
    return (Array.isArray(info?.dependencies) ? info.dependencies : []).filter((dep) => dep && dep.owned === false)
  }

  function dependencyLabel(dep) {
    const name = String(dep?.name || '').trim()
    if (name) return name
    const kind = dep?.inventoryType === 'CHAMPION' ? '英雄' : '原皮肤'
    return `${kind} ${dep?.itemId != null ? dep.itemId : ''}`.trim()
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
    let skippedCount = 0
    let failedCount = 0
    let pendingCount = 0
    let balance = null
    let failure = null
    let currentIndex = -1
    let submittedIndex = -1
    // 本批次内按库存类型缓存已拥有集合；undefined=未拉取，null=接口异常，Set=可用。
    const inventoryCache = new Map()
    const emit = (event) => {
      try { onProgress(event) } catch { /* progress observers cannot break purchasing */ }
    }
    // 单件被客户端判定为不可购买属于确定性结果（没有产生交易），跳过它继续买剩下的，不中断整批。
    const skip = (item, index, code, reason) => {
      skippedCount += 1
      results.push({ index, item, status: 'skipped', code, reason })
      emit({ status: 'skipped', index, total: items.length, item, balance, code, reason })
    }

    const finalize = () => {
      const finished = new Set(results.map((row) => row.index))
      for (let index = 0; index < items.length; index += 1) {
        if (finished.has(index)) continue
        pendingCount += 1
        const reason = controller.signal.aborted ? '购买已停止，未提交' : '本批已停止，未提交'
        results.push({ index, item: items[index], status: 'pending', code: 'NOT_ATTEMPTED', reason })
        emit({ status: 'pending', index, total: items.length, item: items[index], balance, code: 'NOT_ATTEMPTED', reason })
      }
      results.sort((a, b) => a.index - b.index)
    }

    try {
      if (controller.signal.aborted) throw cancellation('ABORTED', '购买已停止')
      const conn = await discover({ force: false })
      if (!conn) throw cancellation('NO_CLIENT', '未检测到客户端')
      balance = await wallet(conn)

      let offerCatalog = null
      const offerIdCache = new Map()
      async function resolveOfferId(target) {
        if (target.offerId) return String(target.offerId)
        const cacheKey = `${target.inventoryType}:${target.itemId}`
        if (offerIdCache.has(cacheKey)) return offerIdCache.get(cacheKey)
        if (!offerCatalog) {
          try {
            const catalogResponse = await request(conn, '/lol-store/v1/catalog', { timeout: 20000 })
            if (catalogResponse && catalogResponse.status === 200 && Array.isArray(catalogResponse.json)) {
              offerCatalog = new Map()
              for (const entry of catalogResponse.json) {
                if (entry && entry.inventoryType && entry.itemId != null && entry.offerId) {
                  offerCatalog.set(`${entry.inventoryType}:${entry.itemId}`, String(entry.offerId))
                }
              }
            }
          } catch {
            offerCatalog = null
          }
        }
        const offerId = offerCatalog ? (offerCatalog.get(cacheKey) || '') : ''
        offerIdCache.set(cacheKey, offerId)
        return offerId
      }

      async function submitViaCap(target, price) {
        const offerId = await resolveOfferId(target)
        if (!offerId) return { ok: false, uncertain: false, message: '缺少商城报价编号，请刷新商城后重试' }
        const response = await request(conn, '/lol-purchase-widget/v3/purchaseOfferViaCap', {
          method: 'POST',
          body: { offerId, currencyType: 'IP', quantity: 1, price: Number(price.price) },
          timeout: 20000,
        })
        if (!response) return { ok: false, uncertain: true, message: '购买请求无响应，请稍后在客户端核对' }
        if (response.status !== 200 || !response.json) {
          const detail = response.json && (response.json.message || response.json.errorCode)
          return {
            ok: false,
            uncertain: false,
            message: `客户端拒绝购买（HTTP ${response.status}${detail ? '：' + String(detail).slice(0, 120) : ''}）`,
          }
        }
        const orderId = response.json.orderDto?.data?.id || response.json.orderDto?.id || ''
        if (!orderId) return { ok: false, uncertain: true, message: '商城未返回订单编号，请稍后在客户端核对' }
        return { ok: true, orderId }
      }

      const buyOne = async (item, index) => {
        const queryType = RECEIPT_INVENTORY_QUERY_TYPE.get(item.inventoryType) || item.inventoryType
        // 预检用缓存快照（单次尝试，失败不阻塞购买），到账确认时再拉最新数据。
        if (!inventoryCache.has(queryType)) {
          inventoryCache.set(queryType, await inventoryOwnedIds(conn, queryType, controller.signal, 1))
        }
        const cachedIds = inventoryCache.get(queryType)
        if (cachedIds && cachedIds.has(Number(item.itemId))) {
          skip(item, index, 'ALREADY_OWNED', '已拥有，已跳过')
          return
        }
        const info = await purchasable(conn, item, { signal: controller.signal })
        if (info.item?.owned) {
          skip(item, index, 'ALREADY_OWNED', '已拥有，已跳过')
          return
        }
        const errors = Array.isArray(info.validationErrors)
          ? info.validationErrors.map((entry) => entry && entry.id).filter(Boolean)
          : []
        if (errors.includes('validation.item.owned')) {
          skip(item, index, 'ALREADY_OWNED', '已拥有，已跳过')
          return
        }
        const missingDeps = unownedDependencies(info)
        const ownPrice = ipPrice(info, item)
        // 不以 purchasable 标志作为拦截条件：该标志对炫彩常因点券余额/礼包销售方式返回 false，
        // 但客户端仍接受蓝色精粹购买。真正的结果以实际提交后的交易/订单与到账为准。
        // 缺少原皮肤时，IP 报价会出现在“原皮肤+炫彩”组合选项里，常规 purchaseItems 会被拒；
        // 对炫彩仍允许使用该 IP 价格走官方 CAP 订单入口。
        const price = ownPrice || (isChroma(item) ? bundledIpPrice(info, item) : null)
        if (!price) {
          if (missingDeps.length) {
            const names = missingDeps.map(dependencyLabel).join('、')
            skip(item, index, 'MISSING_REQUIRED_ITEM', `需要先拥有「${names}」，已跳过`)
          } else {
            skip(item, index, 'NO_BLUE_ESSENCE_PRICE', '该商品不支持只用蓝色精粹单独购买，已跳过')
          }
          return
        }
        if (Number(price.price) !== Number(item.price)) {
          skip(item, index, 'PRICE_CHANGED', '价格已变化，已跳过')
          return
        }
        if (balance < Number(price.price)) {
          throw cancellation('INSUFFICIENT_BALANCE', `${item.name} 蓝色精粹不足，已跳过`)
        }

        const useCapFirst = !ownPrice && isChroma(item)
        const emitBuying = () => {
          if (controller.signal.aborted) throw cancellation('ABORTED', '购买已停止')
          submittedIndex = index
          emit({ status: 'buying', index, total: items.length, item, balance })
        }
        let transactionId = ''
        let viaCap = useCapFirst
        if (!useCapFirst) {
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
          emitBuying()
          const response = await request(conn, '/lol-purchase-widget/v2/purchaseItems', {
            method: 'POST',
            body: { items: [purchaseItem] },
            timeout: 15000,
          })
          if (!response) {
            throw cancellation('PURCHASE_FAILED', `${item.name} 购买请求失败`)
          }
          if (response.status !== 200 || !response.json) {
            const detail = response.json && (response.json.message || response.json.errorCode)
            const storefrontRejected = response.status >= 500 && /storefrontserver|RPC_ERROR/i.test(String(detail || ''))
            if (storefrontRejected && isChroma(item)) {
              // 常规入口被 storefrontserver 拒绝（常见于缺少原皮肤）：改走官方 CAP 订单入口。
              viaCap = true
            } else if (response.status >= 400) {
              const label = storefrontRejected ? '客户端商城拒绝该笔交易' : '客户端拒绝购买'
              skip(item, index, 'PURCHASE_REJECTED', `${label}（HTTP ${response.status}${detail ? '：' + String(detail).slice(0, 120) : ''}），已跳过`)
              return
            } else {
              throw cancellation('PURCHASE_FAILED', `${item.name} 购买请求失败（无有效响应）`)
            }
          } else {
            if (response.json.useRMSConfirmation) {
              throw cancellation('CLIENT_CONFIRMATION_REQUIRED', `${item.name} 需要在客户端内确认`)
            }
            if (!Array.isArray(response.json.transactions) || !response.json.transactions.length) {
              throw cancellation('PURCHASE_UNKNOWN', `${item.name} 未返回明确交易结果，已停止以避免重复购买`)
            }
            transactionId = response.json.transactions[0].transactionId || ''
          }
        }
        if (viaCap) {
          if (!isChroma(item)) {
            skip(item, index, 'NO_BLUE_ESSENCE_PRICE', '该商品不支持只用蓝色精粹单独购买，已跳过')
            return
          }
          emitBuying()
          const capResult = await submitViaCap(item, price)
          if (!capResult.ok) {
            if (capResult.uncertain) throw cancellation('PURCHASE_UNKNOWN', `${item.name} ${capResult.message}`)
            skip(item, index, 'PURCHASE_REJECTED', `${capResult.message}，已跳过`)
            return
          }
          transactionId = capResult.orderId
          // CAP 订单是异步落库的，给到账与扣款一点时间再进入统一核对。
          await sleep(1200, controller.signal)
        }

        const expectedBalance = balance - Number(price.price)
        const balanceBefore = balance

        // 到账确认：重新拉取库存拿最新事实（预检快照不含刚买的商品）。
        let freshIds = await inventoryOwnedIds(conn, queryType, controller.signal)
        let inventoryConfirmed = !!(freshIds && freshIds.has(Number(item.itemId)))
        if (freshIds) inventoryCache.set(queryType, freshIds)
        // 到账通常即时生效；未确认时短暂延迟后复查一次，消除到账延迟导致的误判。
        if (!inventoryConfirmed) {
          await sleep(1200, controller.signal)
          freshIds = await inventoryOwnedIds(conn, queryType, controller.signal)
          if (freshIds) {
            inventoryCache.set(queryType, freshIds)
            inventoryConfirmed = freshIds.has(Number(item.itemId))
          }
        }

        // 扣款核对（重试 3 次）；无论结果如何，继续下一件前以服务端余额为准重新同步。
        let nextBalance = null
        for (let attempt = 0; attempt < 3; attempt += 1) {
          try {
            nextBalance = await wallet(conn)
            break
          } catch {
            if (attempt < 2) await sleep(300, controller.signal)
          }
        }
        if (nextBalance !== null) balance = nextBalance

        if (nextBalance !== null && nextBalance === expectedBalance) {
          sent += 1
          if (inventoryConfirmed) {
            results.push({ index, item, status: 'sent', transactionId })
            emit({ status: 'sent', index, total: items.length, item, balance })
            return
          }
          const note = '库存校验未确认到账，已按扣款金额确认成功；藏品到账以客户端为准'
          results.push({ index, item, status: 'sent', transactionId, note })
          emit({ status: 'sent', index, total: items.length, item, balance, note })
          return
        }
        if (inventoryConfirmed) {
          // 到账已确认即购买成功；扣款核对失败只影响记账，不再中断。
          sent += 1
          const note = nextBalance === null
            ? '到账已确认；扣款金额未能核对，请以客户端余额为准'
            : `到账已确认，扣款金额与预期不符（预期 ${expectedBalance}，实际 ${nextBalance}）；以客户端实际扣款为准`
          results.push({ index, item, status: 'sent', transactionId, note })
          emit({ status: 'sent', index, total: items.length, item, balance, note })
          return
        }
        if (nextBalance === null) {
          throw cancellation('PURCHASE_UNKNOWN', `${item.name} 交易已提交，但库存与余额均未能确认，已记为失败；请稍后在客户端核对，未到账可重新购买`)
        }
        if (nextBalance === balanceBefore) {
          throw cancellation('PURCHASE_UNKNOWN', `${item.name} 交易返回成功，但未检测到扣款与到账，已记为失败；可稍后重新购买`)
        }
        throw cancellation('PURCHASE_UNKNOWN', `${item.name} 扣款金额与预期不符且到账未确认（预期 ${expectedBalance}，实际 ${nextBalance}），已记为失败；请核对后处理`)
      }

      for (let index = 0; index < items.length; index += 1) {
        if (controller.signal.aborted) throw cancellation('ABORTED', '购买已停止')
        currentIndex = index
        const item = items[index]
        emit({ status: 'checking', index, total: items.length, item, balance })
        try {
          await buyOne(item, index)
        } catch (error) {
          if (controller.signal.aborted && submittedIndex === index && error.code === 'ABORTED') {
            throw cancellation('PURCHASE_UNKNOWN', `${item.name} 购买请求已提交，停止时未能确认到账，请在客户端核对`)
          }
          // 用户主动停止：无论何种错误码都终止整批。
          if (controller.signal.aborted) throw error
          // 其余失败只影响当前这一件，记失败后继续下一件。
          if (!CONTINUE_ON_ERROR.has(error.code)) throw error
          failedCount += 1
          results.push({ index, item, status: 'failed', code: error.code, error: error.message })
          emit({ status: 'failed', index, total: items.length, item, code: error.code, error: error.message, balance })
          continue
        }
        if (index < items.length - 1) {
          const delay = Math.round(500 + random() * 1000)
          await sleep(delay, controller.signal)
        }
      }
    } catch (error) {
      failure = error
      if (currentIndex >= 0 && !results.some((row) => row.index === currentIndex)) {
        failedCount += 1
        results.push({ index: currentIndex, item: items[currentIndex], status: 'failed', code: error.code || 'PURCHASE_FAILED', error: error.message })
        emit({ status: 'failed', index: currentIndex, total: items.length, item: items[currentIndex], code: error.code, error: error.message, balance })
      }
    } finally {
      signal?.removeEventListener('abort', abort)
      finalize()
      if (activeController === controller) activeController = null
    }

    const summary = {
      total: items.length,
      sent,
      skipped: skippedCount,
      failed: failedCount,
      pending: pendingCount,
      results,
      balance,
    }
    if (failure) {
      const code = failure.code || 'PURCHASE_FAILED'
      const error = failure.message
      emit({ status: 'done', ...summary, ok: false, code, error })
      return { ok: false, code, error, ...summary }
    }
    emit({ status: 'done', ...summary, ok: true })
    return { ok: true, ...summary }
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
