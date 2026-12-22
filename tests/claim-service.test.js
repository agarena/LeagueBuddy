'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createClaimService, registerClaimIpc, notificationForResult } = require('../electron/claim-service')

const ROOT = path.resolve(__dirname, '..')

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'loot-claim-service-'))
}

async function waitFor(check, timeout = 1500) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    if (check()) return true
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error('waitFor timeout')
}

function fakeCenter(overrides = {}) {
  const calls = []
  return {
    calls,
    overview: async (conn, opts) => ({ fetchedAt: 1, credential: { kind: 'wx' }, force: opts.force }),
    run: async (conn, payload) => {
      calls.push(payload)
      const tasks = [{ key: 'signin', label: '喜庆魄罗签到', ok: true, summary: '签到成功' }]
      return { ok: true, actions: payload.actions, tasks, succeeded: tasks, failed: [], counts: { total: 1, succeeded: 1, failed: 0 } }
    },
    ...overrides,
  }
}

test('claim service exposes overview, manual batch and persisted auto settings', async () => {
  const dir = tempDir()
  try {
    const center = fakeCenter()
    const service = createClaimService({
      dataDir: dir,
      discover: async () => ({ port: 1234 }),
      center,
    })
    const overview = await service.status({ force: true })
    assert.equal(overview.force, true)
    const run = service.run({ actions: ['signin', 'chest'] })
    assert.equal(run.ok, true)
    assert.equal(run.queued, true)
    await waitFor(() => service.queueState().jobs[0] && service.queueState().jobs[0].status === 'completed')
    assert.deepEqual(center.calls.map((call) => call.actions), [['signin'], ['chest']])
    const job = service.queueState().jobs[0]
    assert.equal(job.counts.succeeded, 2)
    assert.equal(job.counts.failed, 0)

    const saved = service.autoConfigSave({ enabled: true, actions: { signin: true, chest: false, missions: true, grants: false, events: false, shop: false } })
    assert.equal(saved.config.enabled, true)
    assert.equal(saved.config.actions.chest, false)
    const loaded = service.autoConfigGet()
    assert.equal(loaded.config.actions.missions, true)
    assert.deepEqual(loaded.config.actions, { signin: true, chest: false, missions: true, grants: false, events: false, shop: false })

    const auto = service.runAuto({ manual: true })
    assert.equal(auto.ok, true)
    assert.equal(auto.queued, true)
    await waitFor(() => service.queueState().jobs[0] && service.queueState().jobs[0].status === 'completed')
    assert.deepEqual(center.calls.at(-1).actions, ['missions'])
    assert.equal(service.autoConfigGet().last.tasks[0].label, '喜庆魄罗签到')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('claim service refreshes game claims through center.gameClaims', async () => {
  const dir = tempDir()
  try {
    const game = { missions: { available: true, items: [] }, grants: { available: true, items: [] }, events: { available: true, items: [] } }
    const center = fakeCenter({ gameClaims: async (conn) => game })
    const service = createClaimService({ dataDir: dir, discover: async () => ({ port: 1234 }), center })
    assert.deepEqual(await service.gameClaims(), game)
    service.stop()
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('startup auto run waits for the client, runs once and reports the result', async () => {
  const dir = tempDir()
  try {
    let discoveries = 0
    const results = []
    const center = fakeCenter()
    const service = createClaimService({
      dataDir: dir,
      discover: async () => {
        discoveries += 1
        return discoveries >= 3 ? { port: 1234 } : null
      },
      center,
      startupDelay: 1,
      retryDelay: 2,
      maxRetries: 5,
      onAutoResult: (result) => results.push(result),
    })
    service.autoConfigSave({ enabled: true, actions: { signin: true, chest: true, missions: false, grants: false, events: false, shop: false } })
    assert.equal(service.scheduleStartupAutoRun(), true)
    await waitFor(() => results.length === 1)
    assert.equal(center.calls.length, 3)
    assert.deepEqual(center.calls.map((call) => call.actions), [['signin'], ['tiers'], ['chest']])
    assert.equal(results.length, 1)
    assert.equal(results[0].ok, true)
    assert.equal(service.autoConfigGet().last.ok, true)
    service.stop()
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('startup auto run stays off when disabled and reports failure after retry timeout', async () => {
  const dir = tempDir()
  try {
    const center = fakeCenter()
    const results = []
    const service = createClaimService({
      dataDir: dir,
      discover: async () => null,
      center,
      startupDelay: 1,
      retryDelay: 2,
      maxRetries: 2,
      onAutoResult: (result) => results.push(result),
    })
    assert.equal(service.scheduleStartupAutoRun(), false)
    service.autoConfigSave({ enabled: true, actions: { signin: true, chest: false, missions: false, grants: false, events: false, shop: false } })
    assert.equal(service.scheduleStartupAutoRun(), true)
    await new Promise((resolve) => setTimeout(resolve, 80))
    assert.equal(center.calls.length, 0)
    assert.equal(results.length, 1)
    assert.equal(results[0].ok, false)
    assert.match(results[0].failed[0].summary, /未执行/)
    assert.match(notificationForResult(results[0]).title, /未完成/)
    service.stop()
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('claim IPC, preload and main wire the new claim service, notifications and navigation', async () => {
  const handlers = new Map()
  const calls = []
  registerClaimIpc((channel, fn) => handlers.set(channel, fn), {
    status: async (p) => calls.push(['status', p]),
    run: async (p) => calls.push(['run', p]),
    gameClaims: async () => calls.push(['gameList']),
    autoConfigGet: async () => calls.push(['autoGet']),
    autoConfigSave: async (p) => calls.push(['autoSave', p]),
    runAuto: async (p) => calls.push(['autoRun', p]),
    queueState: async () => calls.push(['queueGet']),
  })
  await handlers.get('claim:overview')({ force: true })
  await handlers.get('claim:run')({ actions: ['signin'] })
  await handlers.get('claim:game:list')()
  await handlers.get('claim:auto:get')()
  await handlers.get('claim:auto:save')({ enabled: true })
  await handlers.get('claim:auto:run')({})
  await handlers.get('claim:queue:get')()
  assert.deepEqual(calls.map(([name]) => name), ['status', 'run', 'gameList', 'autoGet', 'autoSave', 'autoRun', 'queueGet'])

  const preload = fs.readFileSync(path.join(ROOT, 'electron/preload.js'), 'utf8')
  assert.match(preload, /claimOverview:/)
  assert.match(preload, /claimRun:/)
  assert.match(preload, /claimGameList: \(\) => ipcRenderer\.invoke\('claim:game:list'\)/)
  assert.match(preload, /claimAutoGet:/)
  assert.match(preload, /claimAutoSave:/)
  assert.match(preload, /claimAutoRun:/)
  assert.match(preload, /onClaimAutoResult:/)
  assert.match(preload, /claimQueueGet:/)
  assert.match(preload, /onClaimQueueUpdate:/)
  assert.match(preload, /onNavigate:/)

  const main = fs.readFileSync(path.join(ROOT, 'electron/main.js'), 'utf8')
  assert.match(main, /setAppUserModelId\('com\.yg\.leaguebuddy'\)/)
  assert.match(main, /new Notification\(/)
  assert.match(main, /scheduleStartupAutoRun\(\)/)
  assert.match(main, /claim:auto:result/)
  assert.match(main, /claim:queue:update/)
  assert.match(main, /app:navigate/)
  assert.match(main, /registerClaimIpc\(handle, claimService\)/)
})

test('claim queue isolates failures, expands multi-step results and pushes progress', async () => {
  const dir = tempDir()
  try {
    const updates = []
    const center = fakeCenter({
      run: async (conn, payload) => {
        const action = payload.actions[0]
        if (action === 'signin') return { ok: true, tasks: [{ key: 'signin', label: '喜庆魄罗签到', ok: true, summary: '已签到' }] }
        if (action === 'chest') throw new Error('商城接口超时')
        if (action === 'missions') {
          return {
            ok: true,
            tasks: [
              { key: 'missions-1', label: '任务·一', ok: true, summary: '已领取' },
              { key: 'missions-2', label: '任务·二', ok: true, summary: '已领取' },
              { key: 'missions-3', label: '任务·三', ok: false, summary: '未完成' },
            ],
          }
        }
        return { ok: true, tasks: [] }
      },
    })
    const service = createClaimService({
      dataDir: dir,
      discover: async () => ({ port: 1234 }),
      center,
      onQueueUpdate: (state) => updates.push(state),
    })
    service.run({ actions: ['signin', 'chest', 'missions'] })
    await waitFor(() => service.queueState().jobs[0] && service.queueState().jobs[0].status === 'partial')
    const job = service.queueState().jobs[0]
    assert.equal(job.counts.failed, 2)
    assert.equal(job.counts.succeeded, 3)
    assert.equal(job.tasks.length, 5)
    assert.equal(job.tasks.find((task) => task.action === 'chest').status, 'failed')
    assert.match(job.tasks.find((task) => task.action === 'chest').summary, /商城接口超时/)
    assert.equal(job.tasks.filter((task) => task.action === 'missions').length, 3)
    assert.equal(job.tasks.find((task) => task.key === 'missions-3').status, 'failed')
    assert.ok(updates.some((state) => state.active === true))
    assert.ok(updates.some((state) => state.jobs.some((row) => row.tasks.some((task) => task.status === 'running'))))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('manual shop purchase lists every selected item separately and keeps going after a failure', async () => {
  const dir = tempDir()
  try {
    const shopCalls = []
    const center = fakeCenter({
      run: async (conn, payload) => {
        if (payload.actions[0] !== 'shop') return { ok: true, tasks: [] }
        const item = payload.shopItems[0]
        shopCalls.push(item)
        if (item.goodsId === 101) throw new Error('皮肤碎片-圣诞开心鬼 提莫：已达兑换上限')
        return {
          ok: true,
          tasks: [{
            key: `shop-${item.goodsId}`,
            label: `赏金魄罗商店·${item.name}`,
            category: 'shop',
            ok: true,
            summary: `${item.name}：已兑换 1 件`,
          }],
        }
      },
    })
    const service = createClaimService({
      dataDir: dir,
      discover: async () => ({ port: 1234 }),
      center,
    })
    service.run({
      actions: ['shop'],
      shopItems: [
        { goodsId: 101, name: '皮肤碎片-圣诞开心鬼 提莫', quantity: 1 },
        { goodsId: 102, name: '皮肤碎片-雪装 奈德丽', quantity: 1 },
        { goodsId: 103, name: '召唤师图标-魄罗国王', quantity: 1 },
      ],
    })
    await waitFor(() => service.queueState().jobs[0] && ['partial', 'completed', 'failed'].includes(service.queueState().jobs[0].status))
    const job = service.queueState().jobs[0]
    assert.equal(job.status, 'partial')
    assert.equal(job.tasks.length, 3)
    assert.deepEqual(job.tasks.map((task) => task.label), [
      '赏金魄罗商店·皮肤碎片-圣诞开心鬼 提莫',
      '赏金魄罗商店·皮肤碎片-雪装 奈德丽',
      '赏金魄罗商店·召唤师图标-魄罗国王',
    ])
    assert.deepEqual(job.tasks.map((task) => task.status), ['failed', 'ok', 'ok'])
    assert.equal(job.counts.failed, 1)
    assert.equal(job.counts.succeeded, 2)
    assert.deepEqual(shopCalls.map((item) => item.goodsId), [101, 102, 103])
    assert.ok(shopCalls.every((item) => item && typeof item === 'object'), '每项单独调用且带完整商品信息')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
