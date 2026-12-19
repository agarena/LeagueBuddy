'use strict'

const connection = require('../core/lcu/connection')
const collection = require('../core/lcu/collection')
const { createClaimCenter } = require('../core/claim-center')
const { createAutoClaimStore, actionsForConfig } = require('../core/auto-claim')
const { buildClaimNotification } = require('../core/claim-notify')

function serviceError(message, code) {
  return Object.assign(new Error(message), { code })
}

function createClaimService(options = {}) {
  const discover = options.discover || connection.discover
  const dataDir = options.dataDir
  const onAutoResult = options.onAutoResult || (() => {})
  const loadCollection = options.loadCollection || collection.getCollection
  const center = options.center || createClaimCenter({ loadCollection: options.loadCollection || ((conn, opts) => loadCollection(conn, opts)) })
  const store = createAutoClaimStore({ dataDir })
  const startupDelay = options.startupDelay == null ? 4000 : options.startupDelay
  const retryDelay = options.retryDelay == null ? 10000 : options.retryDelay
  const maxRetries = options.maxRetries == null ? 18 : options.maxRetries

  let running = false
  let stopped = false
  let startupTimer = null
  let retryTimer = null

  async function connect() {
    const conn = await discover({ force: false })
    if (!conn || !conn.port) throw serviceError('未检测到游戏客户端，请先启动并登录英雄联盟', 'NO_CLIENT')
    return conn
  }

  async function status(payload = {}) {
    const conn = await connect()
    return center.overview(conn, { force: !!payload.force })
  }

  async function run(payload = {}) {
    if (running) throw serviceError('已有领取任务正在进行，请稍候', 'CLAIM_BUSY')
    running = true
    try {
      const conn = await connect()
      return await center.run(conn, { ...payload, startedAt: Date.now() })
    } finally {
      running = false
    }
  }

  function autoConfigGet() {
    return { config: store.getConfig(), last: store.getLast() }
  }

  function autoConfigSave(input) {
    return { config: store.saveConfig(input), last: store.getLast() }
  }

  async function gameClaims() {
    const conn = await connect()
    if (typeof center.gameClaims === 'function') return center.gameClaims(conn)
    const data = await center.overview(conn, { force: true })
    return data.gameClaims
  }

  async function runAuto({ manual = false } = {}) {
    if (running) return { ok: false, busy: true, error: '已有领取任务正在进行，请稍候', tasks: [], succeeded: [], failed: [], counts: { total: 0, succeeded: 0, failed: 0 } }
    const config = store.getConfig()
    const actions = actionsForConfig({ ...config, enabled: true })
    if (!actions.length) {
      return { ok: true, empty: true, tasks: [], succeeded: [], failed: [], counts: { total: 0, succeeded: 0, failed: 0 }, startedAt: Date.now(), finishedAt: Date.now() }
    }
    running = true
    try {
      const conn = await connect()
      const result = await center.run(conn, { actions, startedAt: Date.now() })
      const last = store.saveLast(result)
      const final = { ...result, last }
      if (!manual) onAutoResult(final)
      return final
    } finally {
      running = false
    }
  }

  function notifyFailure(error) {
    const text = (error && error.message) || String(error || '自动领取失败')
    onAutoResult({
      ok: false,
      tasks: [{ key: 'auto', label: '启动自动领取', ok: false, summary: `未执行：${text}` }],
      succeeded: [],
      failed: [{ key: 'auto', label: '启动自动领取', ok: false, summary: `未执行：${text}` }],
      counts: { total: 1, succeeded: 0, failed: 1 },
      startedAt: Date.now(),
      finishedAt: Date.now(),
    })
  }

  function scheduleStartupAutoRun() {
    if (stopped) return false
    const config = store.getConfig()
    if (!config.enabled) return false
    const actions = actionsForConfig(config)
    if (!actions.length) return false
    let attempts = 0
    const attempt = async () => {
      if (stopped) return
      attempts += 1
      try {
        const conn = await discover({ force: false })
        if (!conn || !conn.port) {
          if (attempts <= maxRetries) retryTimer = setTimeout(attempt, retryDelay)
          else notifyFailure(serviceError('等待客户端连接超时', 'NO_CLIENT'))
          return
        }
        const result = await runAuto({ manual: false })
        if (result && result.busy && attempts <= 2) retryTimer = setTimeout(attempt, retryDelay)
      } catch (error) {
        if (attempts <= maxRetries) retryTimer = setTimeout(attempt, retryDelay)
        else notifyFailure(error)
      }
    }
    startupTimer = setTimeout(attempt, startupDelay)
    return true
  }

  function stop() {
    stopped = true
    clearTimeout(startupTimer)
    clearTimeout(retryTimer)
    startupTimer = null
    retryTimer = null
  }

  return {
    status,
    run,
    gameClaims,
    autoConfigGet,
    autoConfigSave,
    runAuto,
    scheduleStartupAutoRun,
    stop,
  }
}

function registerClaimIpc(handle, service) {
  handle('claim:overview', (payload) => service.status(payload || {}))
  handle('claim:run', (payload) => service.run(payload || {}))
  handle('claim:game:list', () => service.gameClaims())
  handle('claim:auto:get', () => service.autoConfigGet())
  handle('claim:auto:save', (payload) => service.autoConfigSave(payload || {}))
  handle('claim:auto:run', (payload) => service.runAuto({ manual: true, ...(payload || {}) }))
}

function notificationForResult(result) {
  return buildClaimNotification(result)
}

module.exports = { createClaimService, registerClaimIpc, notificationForResult }
