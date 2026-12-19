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
    const run = await service.run({ actions: ['signin', 'chest'] })
    assert.equal(run.ok, true)
    assert.deepEqual(center.calls[0].actions, ['signin', 'chest'])

    const saved = service.autoConfigSave({ enabled: true, actions: { signin: true, chest: false, missions: true, grants: false, events: false, shop: false } })
    assert.equal(saved.config.enabled, true)
    assert.equal(saved.config.actions.chest, false)
    const loaded = service.autoConfigGet()
    assert.equal(loaded.config.actions.missions, true)
    assert.deepEqual(loaded.config.actions, { signin: true, chest: false, missions: true, grants: false, events: false, shop: false })

    const auto = await service.runAuto({ manual: true })
    assert.equal(auto.ok, true)
    assert.deepEqual(center.calls.at(-1).actions, ['signin', 'tiers', 'missions'])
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
    await new Promise((resolve) => setTimeout(resolve, 80))
    assert.equal(center.calls.length, 1)
    assert.deepEqual(center.calls[0].actions, ['signin', 'tiers', 'chest'])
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
  })
  await handlers.get('claim:overview')({ force: true })
  await handlers.get('claim:run')({ actions: ['signin'] })
  await handlers.get('claim:game:list')()
  await handlers.get('claim:auto:get')()
  await handlers.get('claim:auto:save')({ enabled: true })
  await handlers.get('claim:auto:run')({})
  assert.deepEqual(calls.map(([name]) => name), ['status', 'run', 'gameList', 'autoGet', 'autoSave', 'autoRun'])

  const preload = fs.readFileSync(path.join(ROOT, 'electron/preload.js'), 'utf8')
  assert.match(preload, /claimOverview:/)
  assert.match(preload, /claimRun:/)
  assert.match(preload, /claimGameList: \(\) => ipcRenderer\.invoke\('claim:game:list'\)/)
  assert.match(preload, /claimAutoGet:/)
  assert.match(preload, /claimAutoSave:/)
  assert.match(preload, /claimAutoRun:/)
  assert.match(preload, /onClaimAutoResult:/)
  assert.match(preload, /onNavigate:/)

  const main = fs.readFileSync(path.join(ROOT, 'electron/main.js'), 'utf8')
  assert.match(main, /setAppUserModelId\('com\.yg\.leaguebuddy'\)/)
  assert.match(main, /new Notification\(/)
  assert.match(main, /scheduleStartupAutoRun\(\)/)
  assert.match(main, /claim:auto:result/)
  assert.match(main, /app:navigate/)
  assert.match(main, /registerClaimIpc\(handle, claimService\)/)
})
