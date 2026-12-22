'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { createClientService, QUEUE_CATALOG_TIMEOUT_MS, QUEUE_CATALOG_TTL_MS, QUEUE_CATALOG_RETRY_MS } = require('../electron/client-service')

// 模式目录：后台读取客户端队列列表；读不到时状态里必须带上来源与原因，页面据此明示当前显示的是内置模式。
const ARAM = { id: 450, gameMode: 'ARAM', mapId: 12, queueAvailability: 'Available', gameSelectCategory: 'kPvP', gameSelectModeGroup: 'kARAM', isVisible: true, name: '极地大乱斗' }

function makeFixture(queueHandler) {
  let now = 100000
  let connected = true
  const calls = []
  const logs = []
  const request = async (_conn, apiPath, opts = {}) => {
    calls.push(`${opts.method || 'GET'} ${apiPath}${opts.timeout ? ' t=' + opts.timeout : ''}`)
    if (apiPath === '/lol-game-queues/v1/queues') return queueHandler(opts)
    if (apiPath === '/lol-summoner/v1/current-summoner') return { status: 200, json: { summonerId: 100, puuid: 'p-self', gameName: '晚风不渡', tagLine: '0520' } }
    if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: 'Lobby' }
    if (apiPath === '/lol-chat/v1/friends') return { status: 200, json: [] }
    return { status: 404, json: null }
  }
  const service = createClientService({
    request,
    discover: async () => (connected ? { port: 1, token: 't' } : null),
    broadcast: () => {},
    now: () => now,
    watch: false,
    log: (line) => logs.push(line),
  })
  return {
    service,
    calls,
    logs,
    queueCalls: () => calls.filter((c) => c.startsWith('GET /lol-game-queues/v1/queues')).length,
    advance: (ms) => { now += ms },
    setConnected: (value) => { connected = value },
  }
}

// 等后台读取结束并随状态发布
async function settled(service, predicate = () => true) {
  for (let i = 0; i < 200; i += 1) {
    const st = service.getState()
    if (st.queueCatalog && !st.queueCatalog.loading && predicate(st)) return st
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  return service.getState()
}

test('模式目录：读到客户端列表后状态标明来源，训练模式始终可选', async () => {
  const { service, calls, logs } = makeFixture(() => ({ status: 200, json: [ARAM] }))
  service.start()
  await service.tick()
  const st = await settled(service, (s) => s.queueCatalog.source === 'client')
  assert.equal(st.queueCatalog.source, 'client')
  assert.equal(st.queueCatalog.error, '')
  assert.equal(st.queueCatalog.rawCount, 1)
  assert.equal(st.queueCatalog.loading, false)
  assert.deepEqual(st.queues.map((q) => q.key), ['aram', 'practice'], '客户端列表里没有训练项时补上训练模式')
  const call = calls.find((c) => c.startsWith('GET /lol-game-queues/v1/queues'))
  assert.ok(call.includes(`t=${QUEUE_CATALOG_TIMEOUT_MS}`), '列表接口的超时放宽到 15 秒')
  assert.ok(logs.some((line) => line.includes('已读取客户端列表') && line.includes('1 个队列')), '读取结果写进日志')
  await service.stop()
})

test('模式目录：列表读取在后台进行，不拖慢状态刷新', async () => {
  let release = () => {}
  const pending = new Promise((resolve) => { release = resolve })
  const { service, logs } = makeFixture(() => pending)
  service.start()
  const startedAt = Date.now()
  await service.tick()
  assert.ok(Date.now() - startedAt < 500, '状态刷新不等列表接口返回')
  let st = service.getState()
  assert.equal(st.connected, true)
  assert.equal(st.stage, 'lobby')
  assert.equal(st.queueCatalog.loading, true, '读取中如实标出')
  assert.equal(st.queueCatalog.source, 'fallback')
  assert.equal(logs.length, 0, '还没读完不写结论')
  release({ status: 200, json: [] })
  st = await settled(service)
  assert.equal(st.queueCatalog.source, 'fallback')
  assert.equal(st.queueCatalog.error, '客户端返回的模式列表为空')
  assert.equal(st.queues.filter((q) => q.category === 'training').length, 1, '内置模式里也有训练模式')
  assert.ok(logs[0].includes('显示内置模式') && logs[0].includes('客户端返回的模式列表为空'))
  await service.stop()
})

test('模式目录：读取超时后标明原因与来源，间隔后自动重试，手动重读不受间隔限制', async () => {
  let outcome = { status: 0, json: null, text: '', error: 'timeout' }
  const { service, queueCalls, advance, logs } = makeFixture(() => outcome)
  service.start()
  await service.tick()
  let st = await settled(service)
  assert.equal(st.queueCatalog.source, 'fallback')
  assert.match(st.queueCatalog.error, /15 秒内没有响应/)
  assert.equal(st.queueCatalog.status, 0)
  assert.equal(st.queues.length, 12, '内置目录：11 个常用模式 + 训练模式')
  assert.equal(queueCalls(), 1)
  assert.ok(logs[0].includes('连续第 1 次'))

  advance(QUEUE_CATALOG_RETRY_MS - 1000)
  await service.tick()
  await service.tick()
  assert.equal(queueCalls(), 1, '重试间隔内不再请求')

  advance(2000)
  await service.tick()
  st = await settled(service)
  assert.equal(queueCalls(), 2, '过了间隔自动重试')
  assert.equal(st.queueCatalog.source, 'fallback')
  assert.equal(logs.length, 1, '同一个原因的失败不重复刷日志')

  outcome = { status: 200, json: [ARAM] }
  const res = await service.runAction({ type: 'queues:refresh' })
  assert.equal(res.ok, true)
  assert.equal(queueCalls(), 3)
  assert.equal(service.getState().queueCatalog.loading, true, '点了重新读取立刻显示读取中')
  st = await settled(service, (s) => s.queueCatalog.source === 'client')
  assert.equal(st.queueCatalog.source, 'client')
  assert.equal(st.queueCatalog.error, '')
  assert.equal(st.queueCatalog.loading, false)
  await service.stop()
})

test('模式目录：读取失败但之前读到过客户端列表时沿用旧列表并标出过期', async () => {
  let outcome = { status: 200, json: [ARAM] }
  const { service, logs, advance } = makeFixture(() => outcome)
  service.start()
  await service.tick()
  let st = await settled(service, (s) => s.queueCatalog.source === 'client')
  assert.equal(st.queueCatalog.stale, undefined)

  advance(QUEUE_CATALOG_TTL_MS + 1000)
  outcome = { status: 404, json: null, text: '' }
  await service.tick()
  st = await settled(service, (s) => !!s.queueCatalog.error)
  assert.equal(st.queueCatalog.source, 'client')
  assert.equal(st.queueCatalog.stale, true)
  assert.equal(st.queueCatalog.error, '客户端返回 HTTP 404')
  assert.equal(st.queueCatalog.status, 404)
  assert.deepEqual(st.queues.map((q) => q.key), ['aram', 'practice'], '旧列表继续可用')
  assert.ok(logs.some((line) => line.includes('沿用上次读到的列表') && line.includes('HTTP 404')))
  await service.stop()
})

test('模式目录：断开连接后目录作废，重新连上时重新读取', async () => {
  let outcome = { status: 200, json: [ARAM] }
  const fx = makeFixture(() => outcome)
  const { service } = fx
  service.start()
  await service.tick()
  await settled(service, (s) => s.queueCatalog.source === 'client')

  fx.setConnected(false)
  await service.tick()
  assert.equal(service.getState().connected, false)
  assert.equal(service.getState().queueCatalog.source, 'fallback')
  assert.equal(service.getState().queues.length, 12)

  outcome = { status: 0, json: null, text: '', error: 'socket hang up' }
  fx.setConnected(true)
  await service.tick()
  const st = await settled(service, (s) => !!s.queueCatalog.error)
  assert.equal(st.connected, true)
  assert.equal(st.queueCatalog.source, 'fallback', '新连接没有沿用上次的客户端列表')
  assert.equal(st.queueCatalog.error, '连接客户端失败（socket hang up）')
  await service.stop()
})
