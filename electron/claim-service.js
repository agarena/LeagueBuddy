'use strict'

const connection = require('../core/lcu/connection')
const collection = require('../core/lcu/collection')
const { createClaimCenter, ACTION_ORDER } = require('../core/claim-center')
const { createAutoClaimStore, actionsForConfig, categorySelectionForConfig, localDateKey } = require('../core/auto-claim')
const { buildClaimNotification } = require('../core/claim-notify')

const ACTION_LABELS = {
  signin: '喜庆魄罗签到',
  tiers: '喜庆魄罗礼物档位',
  chest: '商城每日宝箱',
  shop: '赏金魄罗商店兑换',
  missions: '任务',
  grants: '奖励',
  events: '事件中心',
}

function serviceError(message, code) {
  return Object.assign(new Error(message), { code })
}

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function createClaimService(options = {}) {
  const discover = options.discover || connection.discover
  const dataDir = options.dataDir
  const onAutoResult = options.onAutoResult || (() => {})
  const onQueueUpdate = options.onQueueUpdate || (() => {})
  const loadCollection = options.loadCollection || collection.getCollection
  const center = options.center || createClaimCenter({ loadCollection: options.loadCollection || ((conn, opts) => loadCollection(conn, opts)) })
  const store = createAutoClaimStore({ dataDir })
  const now = typeof options.now === 'function' ? options.now : Date.now
  // 连接到客户端后稍等片刻再开始领取，避免连接刚建立、客户端还没完全就绪
  const connectDelay = options.connectDelay == null ? 1500 : options.connectDelay
  const maxJobs = options.maxJobs == null ? 8 : options.maxJobs

  let jobSeq = 0
  let jobs = []
  const queue = []
  let processing = false
  let activeJob = null

  let stopped = false
  let connectTimer = null

  function taskStatus(task) {
    if (task.status) return task.status
    if (task.ok === false) return 'failed'
    if (task.skipped) return 'skipped'
    return 'ok'
  }

  function publicTask(task) {
    return {
      id: task.id,
      action: task.action,
      key: task.key,
      label: task.label,
      category: task.category,
      status: taskStatus(task),
      ok: task.ok !== false,
      skipped: !!task.skipped,
      summary: task.summary || '',
      startedAt: task.startedAt || null,
      finishedAt: task.finishedAt || null,
    }
  }

  function publicJob(job) {
    const tasks = (job.tasks || []).map(publicTask)
    const succeeded = tasks.filter((task) => task.ok)
    const failed = tasks.filter((task) => !task.ok)
    return {
      id: job.id,
      source: job.source,
      manual: !!job.manual,
      createdAt: job.createdAt,
      startedAt: job.startedAt || null,
      finishedAt: job.finishedAt || null,
      status: job.status,
      ok: job.ok,
      actions: job.actions,
      tasks,
      counts: { total: tasks.length, succeeded: succeeded.length, failed: failed.length },
    }
  }

  function queueState() {
    return {
      active: !!processing,
      activeJobId: activeJob ? activeJob.id : null,
      jobs: jobs.slice(0, maxJobs).map(publicJob),
    }
  }

  function emitQueue() {
    try {
      onQueueUpdate(queueState())
    } catch {
      /* 推送失败不影响队列 */
    }
  }

  async function connect() {
    const conn = await discover({ force: false })
    if (!conn || !conn.port) throw serviceError('未检测到游戏客户端，请先启动并登录英雄联盟', 'NO_CLIENT')
    return conn
  }

  async function status(payload = {}) {
    const conn = await connect()
    return center.overview(conn, { force: !!payload.force })
  }

  function makePlaceholder(jobId, action, index) {
    const label = ACTION_LABELS[action] || action
    return {
      id: `${jobId}-${action}-${index}`,
      action,
      key: action,
      label,
      category: action,
      status: 'queued',
      ok: true,
      skipped: false,
      summary: '排队中',
      startedAt: null,
      finishedAt: null,
    }
  }

  function shopPlaceholders(jobId, payload, startIndex) {
    const items = Array.isArray(payload && payload.shopItems)
      ? payload.shopItems.filter((item) => item && Number(item.goodsId))
      : []
    if (!items.length) return null
    return items.map((item, i) => {
      const goodsId = Number(item.goodsId)
      const name = String(item.name || `商品 ${goodsId}`).trim() || `商品 ${goodsId}`
      return {
        id: `${jobId}-shop-${goodsId}-${startIndex + i}`,
        action: 'shop',
        key: `shop-${goodsId}`,
        label: `赏金魄罗商店·${name}`,
        category: 'shop',
        status: 'queued',
        ok: true,
        skipped: false,
        summary: '排队中',
        startedAt: null,
        finishedAt: null,
        shopItem: { goodsId, name, quantity: Math.max(1, Number(item.quantity) || 1) },
      }
    })
  }

  function enqueueJob({ actions, payload, source, manual = false }) {
    const requested = Array.isArray(actions) ? actions.filter((a) => ACTION_ORDER.includes(a)) : []
    const ordered = ACTION_ORDER.filter((a) => requested.includes(a))
    if (!ordered.length) return null
    const id = `job-${Date.now()}-${++jobSeq}`
    const tasks = []
    for (const action of ordered) {
      if (action === 'shop') {
        const rows = shopPlaceholders(id, payload, tasks.length)
        if (rows) {
          tasks.push(...rows)
          continue
        }
      }
      tasks.push(makePlaceholder(id, action, tasks.length))
    }
    const job = {
      id,
      source,
      manual,
      createdAt: Date.now(),
      startedAt: null,
      finishedAt: null,
      status: 'queued',
      ok: null,
      actions: ordered,
      tasks,
      payload: { ...payload },
      dry: !!payload.dry,
    }
    jobs.unshift(job)
    if (jobs.length > maxJobs * 2) jobs = jobs.slice(0, maxJobs * 2)
    queue.push(job)
    emitQueue()
    kickWorker()
    return job
  }

  function taskFromResult(job, action, task, index) {
    const startAt = Date.now()
    return {
      id: `${job.id}-${action}-${index}`,
      action,
      key: task.key || action,
      label: task.label || ACTION_LABELS[action] || action,
      category: task.category || action,
      status: task.ok === false ? 'failed' : task.skipped ? 'skipped' : 'ok',
      ok: task.ok !== false,
      skipped: !!task.skipped,
      summary: task.summary || (task.ok !== false ? (task.skipped ? '已跳过' : '已完成') : '未确认成功'),
      startedAt: startAt,
      finishedAt: Date.now(),
    }
  }

  async function runJob(job) {
    job.status = 'running'
    job.startedAt = Date.now()
    activeJob = job
    emitQueue()

    let conn = null
    let connectError = ''
    try {
      conn = await connect()
    } catch (error) {
      connectError = (error && error.message) || String(error || '未检测到游戏客户端')
    }

    if (!conn) {
      for (const task of job.tasks) {
        task.status = 'failed'
        task.ok = false
        task.summary = `未执行：${connectError}`
        task.finishedAt = Date.now()
      }
      finishJob(job)
      return
    }

    for (let index = 0; index < job.tasks.length; index += 1) {
      const task = job.tasks[index]
      if (!task || task.status !== 'queued') continue
      task.status = 'running'
      task.summary = '正在执行…'
      task.startedAt = Date.now()
      emitQueue()
      try {
        const stepPayload = {
          ...job.payload,
          actions: [task.action],
          startedAt: Date.now(),
          dry: job.dry,
        }
        if (task.action === 'shop' && task.shopItem) stepPayload.shopItems = [task.shopItem]
        const result = await center.run(conn, stepPayload)
        const subtasks = Array.isArray(result && result.tasks) ? result.tasks : []
        if (!subtasks.length) {
          task.status = 'ok'
          task.ok = true
          task.summary = '已完成'
          task.finishedAt = Date.now()
        } else if (subtasks.length === 1) {
          const next = taskFromResult(job, task.action, subtasks[0], index)
          next.id = task.id
          next.label = subtasks[0].label || task.label
          next.startedAt = task.startedAt
          job.tasks[index] = next
        } else {
          const rows = subtasks.map((sub, subIndex) => {
            const row = taskFromResult(job, task.action, sub, subIndex)
            row.id = `${job.id}-${task.action}-${index}-${subIndex}`
            row.startedAt = task.startedAt
            return row
          })
          job.tasks.splice(index, 1, ...rows)
          index += rows.length - 1
        }
      } catch (error) {
        task.status = 'failed'
        task.ok = false
        task.summary = (error && error.message) || String(error || '领取失败')
        task.finishedAt = Date.now()
      }
      emitQueue()
    }

    finishJob(job)
  }

  function finishJob(job) {
    const tasks = (job.tasks || []).map(publicTask)
    const succeeded = tasks.filter((task) => task.ok)
    const failed = tasks.filter((task) => !task.ok)
    job.status = failed.length === 0 ? 'completed' : succeeded.length ? 'partial' : 'failed'
    job.ok = failed.length === 0
    job.finishedAt = Date.now()
    activeJob = null
    const result = {
      ok: job.ok,
      dry: job.dry,
      manual: !!job.manual,
      startedAt: job.startedAt,
      finishedAt: job.finishedAt,
      actions: job.actions,
      tasks,
      succeeded,
      failed,
      counts: { total: tasks.length, succeeded: succeeded.length, failed: failed.length },
    }
    if (job.source === 'auto' || job.source === 'auto-manual') {
      try {
        const last = store.saveLast(result)
        const final = { ...result, last }
        onAutoResult(final)
        job.last = last
      } catch {
        /* 记录失败不影响结果 */
      }
    }
    emitQueue()
  }

  function kickWorker() {
    if (processing) return
    processing = true
    Promise.resolve()
      .then(async () => {
        while (queue.length) {
          const job = queue.shift()
          try {
            await runJob(job)
          } catch {
            if (job) finishJob(job)
          }
        }
      })
      .finally(() => {
        processing = false
        activeJob = null
        emitQueue()
      })
  }

  function run(payload = {}) {
    const job = enqueueJob({
      actions: payload.actions,
      payload: { ...payload, actions: undefined },
      source: 'manual',
    })
    if (!job) return { ok: false, error: '没有选择可领取的项目' }
    return { ok: true, queued: true, job: publicJob(job) }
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

  function emptyAutoResult() {
    return {
      ok: true,
      empty: true,
      manual: true,
      tasks: [],
      succeeded: [],
      failed: [],
      counts: { total: 0, succeeded: 0, failed: 0 },
      startedAt: Date.now(),
      finishedAt: Date.now(),
    }
  }

  function runAuto({ manual = false } = {}) {
    const config = store.getConfig()
    const actions = actionsForConfig({ ...config, enabled: true })
    if (!actions.length) return emptyAutoResult()
    const selection = categorySelectionForConfig(config)
    const job = enqueueJob({
      actions,
      payload: Object.keys(selection).length ? { selection } : {},
      source: manual ? 'auto-manual' : 'auto',
      manual: !!manual,
    })
    if (!job) return emptyAutoResult()
    return { ok: true, queued: true, manual: !!manual, job: publicJob(job) }
  }

  function clearConnectTimer() {
    if (connectTimer) clearTimeout(connectTimer)
    connectTimer = null
  }

  // 自动领取条件：开关已开、有勾选项目、今天还没自动领取过
  function autoRunEligible() {
    if (stopped) return false
    const config = store.getConfig()
    if (!config.enabled) return false
    if (!actionsForConfig(config).length) return false
    const today = localDateKey(now())
    const daily = store.getDaily()
    if (daily && daily.date === today) return false
    return true
  }

  // 由主进程在连接状态变化时调用：连上客户端后才开始计时，断开就取消尚未触发的计时；
  // 每天只在首次连上客户端时执行一次自动领取，当天后续打开/重连不再执行也不发通知。
  function onConnectionChange(status) {
    if (stopped) return false
    if (!status || !status.connected) {
      clearConnectTimer()
      return false
    }
    if (!autoRunEligible()) return false
    if (connectTimer) return true
    connectTimer = setTimeout(async () => {
      connectTimer = null
      if (stopped) return
      if (!autoRunEligible()) return
      try {
        const conn = await discover({ force: false })
        if (!conn || !conn.port) return
        if (!autoRunEligible()) return
        const today = localDateKey(now())
        const result = runAuto({ manual: false })
        if (result && (result.queued || result.empty)) store.markDaily(today, new Date(now()).toISOString())
      } catch {
        /* 连接瞬间断开：不提示错误，等下一次连接事件 */
      }
    }, Math.max(0, connectDelay))
    if (connectTimer && typeof connectTimer.unref === 'function') connectTimer.unref()
    return true
  }

  function stop() {
    stopped = true
    clearConnectTimer()
  }

  return {
    status,
    run,
    gameClaims,
    autoConfigGet,
    autoConfigSave,
    runAuto,
    queueState,
    onConnectionChange,
    autoRunEligible,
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
  handle('claim:queue:get', () => (service.queueState ? service.queueState() : { active: false, jobs: [] }))
}

function notificationForResult(result) {
  return buildClaimNotification(result)
}

module.exports = { createClaimService, registerClaimIpc, notificationForResult, ACTION_LABELS }
