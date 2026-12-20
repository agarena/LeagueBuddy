'use strict'

const connection = require('../core/lcu/connection')
const { lcuRequest } = require('../core/lcu/api')
const collection = require('../core/lcu/collection')
const { buildPlan, planFingerprint, summarizeItems } = require('../core/lcu/loot-plan')
const {
  normalizeShards,
  readPlayerLoot,
  readWallet,
  refreshLoot,
  executePlan,
  extractOutcomes,
} = require('../core/lcu/loot-shards')

function serviceError(message, code) {
  return Object.assign(new Error(message), { code })
}

function createLootService(options = {}) {
  const discover = options.discover || connection.discover
  const request = options.request || lcuRequest
  const clearCollectionCache = options.clearCollectionCache || collection.clearCollectionCache
  const onProgress = options.onProgress || (() => {})
  const snapshotTtl = options.snapshotTtl == null ? 15000 : options.snapshotTtl

  let cache = { port: null, at: 0, raw: [], items: [], wallet: { ip: null }, summary: summarizeItems([]) }
  const recipeCaches = new Map()
  let running = false

  async function connect() {
    const conn = await discover({ force: false })
    if (!conn || !conn.port) throw serviceError('未检测到游戏客户端，请先启动英雄联盟并登录', 'NO_CLIENT')
    if (cache.port !== conn.port) {
      cache = { port: conn.port, at: 0, raw: [], items: [], wallet: { ip: null }, summary: summarizeItems([]) }
    }
    return conn
  }

  function recipeCacheFor(conn) {
    if (!recipeCaches.has(conn.port)) recipeCaches.set(conn.port, {})
    return recipeCaches.get(conn.port)
  }

  function snapshotPayload(snapshot, fetchedAt = Date.now()) {
    return {
      items: snapshot.items,
      summary: snapshot.summary,
      wallet: snapshot.wallet,
      fetchedAt,
    }
  }

  async function fetchSnapshot(conn, { force = false } = {}) {
    if (!force && cache.port === conn.port && cache.at && Date.now() - cache.at < snapshotTtl) {
      return cache
    }
    if (force) await refreshLoot(conn, { request })
    const loot = await readPlayerLoot(conn, { request })
    if (!loot.ok) throw serviceError(loot.error, loot.code || 'LOOT_READ_FAILED')
    const wallet = await readWallet(conn, { request })
    const items = normalizeShards(loot.raw)
    cache = {
      port: conn.port,
      at: Date.now(),
      raw: loot.raw,
      items,
      wallet,
      summary: summarizeItems(items),
    }
    return cache
  }

  async function list(payload = {}) {
    const conn = await connect()
    const snapshot = await fetchSnapshot(conn, { force: !!payload.force })
    return snapshotPayload(snapshot, snapshot.at)
  }

  async function preview(payload = {}) {
    const conn = await connect()
    const snapshot = await fetchSnapshot(conn)
    const plan = buildPlan(snapshot.items, payload.picks, payload.mode || 'reroll')
    plan.fingerprint = planFingerprint(plan)
    plan.wallet = snapshot.wallet
    return plan
  }

  function failureResult(mode, message, code, snapshot, extra = {}) {
    return {
      ok: false,
      status: 'failed',
      mode,
      stale: false,
      failures: [{ step: 0, code, message }],
      outcomes: [],
      completedItems: [],
      completedSteps: 0,
      completedCount: 0,
      totalCount: 0,
      gainedBlueEssence: 0,
      gainedOrangeEssence: 0,
      walletBefore: snapshot ? snapshot.wallet : { ip: null },
      walletAfter: snapshot ? snapshot.wallet : { ip: null },
      snapshot: snapshot
        ? snapshotPayload(snapshot, Date.now())
        : { items: [], summary: summarizeItems([]), wallet: { ip: null }, fetchedAt: Date.now() },
      ...extra,
    }
  }

  async function start(payload = {}) {
    if (running) throw serviceError('已有战利品操作正在进行，请稍候', 'LOOT_BUSY')
    const mode = payload.mode || 'reroll'
    const conn = await connect()
    running = true
    try {
      const beforeLoot = await readPlayerLoot(conn, { request })
      const walletBefore = await readWallet(conn, { request })
      if (!beforeLoot.ok) throw serviceError(beforeLoot.error, beforeLoot.code || 'LOOT_READ_FAILED')
      const beforeItems = normalizeShards(beforeLoot.raw)
      const beforeSnapshot = {
        items: beforeItems,
        summary: summarizeItems(beforeItems),
        wallet: walletBefore,
      }
      const freshPlan = buildPlan(beforeItems, payload.picks, mode)
      freshPlan.fingerprint = planFingerprint(freshPlan)
      freshPlan.wallet = walletBefore

      if (!freshPlan.ok) {
        const first = freshPlan.errors[0] || { code: 'INVALID_PLAN', message: '没有可执行的操作' }
        return failureResult(mode, first.message, first.code, beforeSnapshot, {
          fingerprint: freshPlan.fingerprint,
          leftoverItems: freshPlan.leftoverItems,
          leftoverCount: freshPlan.leftoverCount,
        })
      }

      if (payload.expectedFingerprint && freshPlan.fingerprint !== payload.expectedFingerprint) {
        return failureResult(
          mode,
          '背包数据刚刚发生了变化，已刷新列表，请重新确认本次操作',
          'LOOT_CHANGED',
          beforeSnapshot,
          { stale: true, fingerprint: freshPlan.fingerprint, leftoverItems: freshPlan.leftoverItems, leftoverCount: freshPlan.leftoverCount }
        )
      }

      const exec = await executePlan({
        conn,
        plan: freshPlan,
        request,
        onProgress: (event) => onProgress({ ...event, mode }),
        recipeCache: recipeCacheFor(conn),
      })

      await refreshLoot(conn, { request })
      const afterLoot = await readPlayerLoot(conn, { request })
      const afterRaw = afterLoot.ok ? afterLoot.raw : []
      const afterItems = normalizeShards(afterRaw)
      const walletAfter = await readWallet(conn, { request })
      const outcomes = mode === 'reroll' ? extractOutcomes(exec.steps, beforeLoot.raw, afterRaw) : []
      const completedItems = exec.steps
        .filter((step) => step.type === 'disenchant')
        .map((step) => {
          const source = beforeItems.find((item) => item.lootId === step.lootId)
          const value = source ? source.disenchantValue : null
          return {
            lootId: step.lootId,
            name: step.name,
            count: step.count,
            currency: step.currency || 'blue',
            gainedBlueEssence: step.gainedBlueEssence || 0,
            gainedOrangeEssence: step.gainedOrangeEssence || 0,
            disenchantValue: value,
            value,
            iconPath: source ? source.iconPath : '',
            fallbackIconPath: source ? source.fallbackIconPath || '' : '',
            championId: source ? source.championId : null,
          }
        })

      const afterSnapshot = {
        items: afterItems,
        summary: summarizeItems(afterItems),
        wallet: walletAfter,
      }
      cache = {
        port: conn.port,
        at: Date.now(),
        raw: afterRaw,
        items: afterItems,
        wallet: walletAfter,
        summary: afterSnapshot.summary,
      }

      return {
        ok: exec.ok,
        status: exec.status,
        mode,
        stale: false,
        fingerprint: freshPlan.fingerprint,
        selectedCount: freshPlan.selectedCount,
        useCount: freshPlan.useCount,
        leftoverCount: freshPlan.leftoverCount,
        leftoverItems: freshPlan.leftoverItems,
        leftoverBlueEssence: freshPlan.leftoverBlueEssence,
        totalBlueEssence: freshPlan.totalBlueEssence,
        groups: mode === 'reroll' ? freshPlan.groups : [],
        completedSteps: exec.steps.length,
        completedCount: exec.done,
        totalCount: exec.total,
        gainedBlueEssence: mode === 'disenchant' ? exec.gainedBlueEssence : 0,
        gainedOrangeEssence: mode === 'disenchant' ? exec.gainedOrangeEssence || 0 : 0,
        outcomes,
        completedItems,
        failures: exec.failures,
        recipeName: exec.recipeName,
        walletBefore,
        walletAfter,
        refreshed: afterLoot.ok,
        snapshot: afterSnapshot,
      }
    } finally {
      running = false
      clearCollectionCache()
    }
  }

  return {
    list,
    preview,
    start,
    status: () => ({ running }),
  }
}

function registerLootIpc(handle, service) {
  handle('loot:list', (payload) => service.list(payload || {}))
  handle('loot:preview', (payload) => service.preview(payload || {}))
  handle('loot:start', (payload) => service.start(payload || {}))
}

module.exports = { createLootService, registerLootIpc }
