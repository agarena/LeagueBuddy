'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { createConnectionManager } = require('../core/lcu/connection-manager')

function makeSocket() {
  const ws = new EventEmitter()
  ws.closed = false
  ws.close = () => {
    if (ws.closed) return
    ws.closed = true
    ws.emit('close')
  }
  ws.removeAllListeners = EventEmitter.prototype.removeAllListeners.bind(ws)
  return ws
}

function createHarness() {
  let clients = []
  let probe = { uxProcessCount: 0, clientProcessCount: 0, hasClientWithoutCommandLine: false, elevated: false, ok: true }
  const sockets = []
  const verified = []
  const saves = []
  const clears = []
  const manager = createConnectionManager({
    listClients: async () => ({ ...probe, clients: clients.slice(), uxProcessCount: probe.uxProcessCount ?? clients.length }),
    verifyClient: async (client) => {
      verified.push(client)
      if (client.forceVerifyFail) return null
      return { ...client, summoner: { summonerId: client.pid || 1, gameName: '测试', tagLine: '0001', summonerLevel: 30 } }
    },
    createSocket: () => {
      const ws = makeSocket()
      sockets.push(ws)
      setImmediate(() => {
        if (!ws.closed) ws.emit('open')
      })
      return ws
    },
    lastStore: { load: () => null, save: (c) => saves.push(c), clear: () => clears.push(true) },
    logger: () => {},
    disconnectedPollMs: 60_000,
    connectedPollMs: 60_000,
    retryInterval: 20,
    connectTimeout: 500,
  })
  return {
    manager,
    sockets,
    verified,
    saves,
    clears,
    setClients(next, nextProbe = {}) {
      clients = next.slice()
      probe = { ...probe, ...nextProbe, clients: clients.slice() }
    },
    setProbe(next) {
      probe = { ...probe, ...next }
    },
  }
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitFor(fn, timeout = 1500) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    if (fn()) return true
    await wait(5)
  }
  return fn()
}

test('app first then client starts: connects automatically after client appears', async () => {
  const h = createHarness()
  try {
    h.manager.start()
    await h.manager.flush()
    await wait(10)
    let status = h.manager.getStatus()
    assert.equal(status.connected, false)
    assert.equal(status.code, 'CLIENT_NOT_RUNNING')
    assert.equal(status.clientRunning, false)

    h.setClients([{ pid: 111, port: 52345, token: 'secret-token', source: 'process', region: 'HN1' }], { uxProcessCount: 1 })
    await h.manager.pollNow({ force: true })
    await h.manager.flush()
    assert.equal(await waitFor(() => h.manager.getStatus().connected), true)
    status = h.manager.getStatus()
    assert.equal(status.connected, true)
    assert.equal(status.port, 52345)
    assert.equal(status.summoner.gameName, '测试')
    assert.equal(status.client.pid, 111)
    assert.equal(JSON.stringify(status).includes('secret-token'), false, 'status must not expose LCU token')
    assert.equal(h.saves.length, 1)
  } finally {
    h.manager.stop()
  }
})

test('client first then app: connects on startup', async () => {
  const h = createHarness()
  try {
    h.setClients([{ pid: 222, port: 51000, token: 'secret-2', source: 'process' }], { uxProcessCount: 1 })
    h.manager.start()
    await h.manager.flush()
    await wait(10)
    await h.manager.flush()
    assert.equal(await waitFor(() => h.manager.getStatus().connected), true)
    assert.equal(h.manager.getStatus().client.pid, 222)
    assert.equal(JSON.stringify(h.manager.getStatus()).includes('secret-2'), false)
  } finally {
    h.manager.stop()
  }
})

test('closing game disconnects and reopening reconnects automatically without manual action', async () => {
  const h = createHarness()
  try {
    const client = { pid: 333, port: 52001, token: 'token-3', source: 'process' }
    h.setClients([client], { uxProcessCount: 1 })
    h.manager.start()
    await h.manager.flush()
    await wait(10)
    await h.manager.flush()
    assert.equal(await waitFor(() => h.manager.getStatus().connected), true)
    const ws = h.sockets[h.sockets.length - 1]
    assert.ok(ws)

    // 游戏关闭：WebSocket 关闭并清空客户端列表
    h.setClients([], { uxProcessCount: 0, clientProcessCount: 0 })
    ws.close()
    await wait(10)
    await h.manager.flush()
    let status = h.manager.getStatus()
    assert.equal(status.connected, false)
    assert.equal(status.reason.includes('断开') || status.code === 'CLIENT_NOT_RUNNING' || status.reason.length > 0, true)

    // 游戏重新打开：新 PID / 新端口，自动重连
    h.setClients([{ pid: 334, port: 52002, token: 'token-4', source: 'process' }], { uxProcessCount: 1 })
    await h.manager.pollNow({ force: true })
    await h.manager.flush()
    assert.equal(await waitFor(() => h.manager.getStatus().connected), true)
    status = h.manager.getStatus()
    assert.equal(status.client.pid, 334)
    assert.equal(status.port, 52002)
  } finally {
    h.manager.stop()
  }
})

test('multiple clients require selection and never leak tokens', async () => {
  const h = createHarness()
  try {
    h.setClients([
      { pid: 401, port: 50001, token: 'a', source: 'process' },
      { pid: 402, port: 50002, token: 'b', source: 'process' },
    ], { uxProcessCount: 2 })
    h.manager.start()
    await h.manager.flush()
    let status = h.manager.getStatus()
    assert.equal(status.connected, false)
    assert.equal(status.clients.length, 2)
    assert.equal(status.code, 'MULTIPLE_CLIENTS')
    assert.ok(status.known)
    assert.equal(status.reason.includes('多个'), true)
    assert.equal(status.clients.every((client) => client.summoner && client.summoner.gameName === '测试'), true, '候选列表带回账号名便于选择')
    assert.equal(JSON.stringify(status).includes('50001'), true)
    assert.equal(JSON.stringify(status).includes('"a"'), false)

    await h.manager.connect(402)
    await h.manager.flush()
    assert.equal(await waitFor(() => h.manager.getStatus().connected), true)
    status = h.manager.getStatus()
    assert.equal(status.client.pid, 402)
    assert.equal(status.port, 50002)
  } finally {
    h.manager.stop()
  }
})

test('multiple candidates auto-connect when only one is reachable', async () => {
  const h = createHarness()
  try {
    h.setClients([
      { pid: 411, port: 50011, token: 'a', source: 'process' },
      { pid: 412, port: 50012, token: 'b', source: 'lockfile', forceVerifyFail: true },
    ], { uxProcessCount: 1 })
    h.manager.start()
    await h.manager.flush()
    assert.equal(await waitFor(() => h.manager.getStatus().connected), true)
    const status = h.manager.getStatus()
    assert.equal(status.client.pid, 411)
    assert.equal(status.port, 50011)
    assert.equal(h.verified.some((client) => client.pid === 412), true, '先校验候选是否真的可连接')
  } finally {
    h.manager.stop()
  }
})

test('multiple candidates all unreachable wait and auto-connect once one is ready', async () => {
  const h = createHarness()
  try {
    h.setClients([
      { pid: 421, port: 50021, token: 'a', source: 'lockfile', forceVerifyFail: true },
      { pid: 422, port: 50022, token: 'b', source: 'process', forceVerifyFail: true },
    ], { uxProcessCount: 1 })
    h.manager.start()
    await h.manager.flush()
    await wait(10)
    let status = h.manager.getStatus()
    assert.equal(status.connected, false)
    assert.equal(status.code, 'CLIENT_STARTING', '客户端还在启动时不应误报多个客户端')
    assert.equal(status.clients.length, 0)
    assert.equal(status.reason.includes('多个'), false)

    h.setClients([
      { pid: 421, port: 50021, token: 'a', source: 'lockfile', forceVerifyFail: true },
      { pid: 422, port: 50022, token: 'b', source: 'process' },
    ], { uxProcessCount: 1 })
    await h.manager.pollNow({ force: true })
    await h.manager.flush()
    assert.equal(await waitFor(() => h.manager.getStatus().connected), true)
    status = h.manager.getStatus()
    assert.equal(status.client.pid, 422)
  } finally {
    h.manager.stop()
  }
})

test('needs elevation is reported only after 3 consecutive command-line failures', async () => {
  const h = createHarness()
  try {
    h.setClients([], { uxProcessCount: 1, hasClientWithoutCommandLine: true, elevated: false })
    h.manager.start()
    await h.manager.flush()
    await wait(10)
    let status = h.manager.getStatus()
    assert.notEqual(status.code, 'CLIENT_RUNNING_NO_ACCESS', '单次读不到命令行先不弹权限提示')
    assert.equal(status.needsElevation, false)

    await h.manager.pollNow({ force: true })
    status = h.manager.getStatus()
    assert.notEqual(status.code, 'CLIENT_RUNNING_NO_ACCESS', '第 2 次仍不确认')
    await h.manager.pollNow({ force: true })
    status = h.manager.getStatus()
    assert.equal(status.connected, false)
    assert.equal(status.needsElevation, true)
    assert.equal(status.code, 'CLIENT_RUNNING_NO_ACCESS')
    assert.ok(status.known)
    assert.equal(status.known.actions.includes('elevate'), true)

    h.setProbe({ elevated: true, hasClientWithoutCommandLine: true })
    await h.manager.pollNow({ force: true })
    await wait(5)
    status = h.manager.getStatus()
    assert.equal(status.code, 'LOCKFILE_EMPTY')
    assert.equal(status.needsElevation, false)
  } finally {
    h.manager.stop()
  }
})

test('failed connection reports error and retries when target recovers', async () => {
  const h = createHarness()
  try {
    const bad = { pid: 501, port: 53001, token: 't', source: 'process', forceVerifyFail: true }
    h.setClients([bad], { uxProcessCount: 1 })
    h.manager.start()
    await h.manager.flush()
    await waitFor(() => h.manager.getStatus().code === 'LCU_CONNECT_FAILED')
    let status = h.manager.getStatus()
    assert.equal(status.connected, false)
    assert.equal(status.code, 'LCU_CONNECT_FAILED')

    // 恢复后下一次轮询自动连上
    h.setClients([{ pid: 501, port: 53001, token: 't', source: 'process' }], { uxProcessCount: 1 })
    await h.manager.pollNow({ force: true })
    await h.manager.flush()
    assert.equal(await waitFor(() => h.manager.getStatus().connected), true)
  } finally {
    h.manager.stop()
  }
})

test('target disappearing while connecting aborts cleanly', async () => {
  const h = createHarness()
  try {
    const slowSocket = new EventEmitter()
    slowSocket.closed = false
    slowSocket.close = () => {
      slowSocket.closed = true
      slowSocket.emit('close')
    }
    slowSocket.removeAllListeners = EventEmitter.prototype.removeAllListeners.bind(slowSocket)
    const manager = createConnectionManager({
      listClients: async () => ({ clients: current.slice(), uxProcessCount: current.length, clientProcessCount: 0, elevated: false, ok: true }),
      verifyClient: async (c) => ({ ...c, summoner: { gameName: 'x' } }),
      createSocket: () => slowSocket,
      logger: () => {},
      disconnectedPollMs: 60_000,
      connectedPollMs: 60_000,
      retryInterval: 60_000,
      connectTimeout: 200,
    })
    let current = [{ pid: 601, port: 54001, token: 't', source: 'process' }]
    try {
      manager.start()
      await wait(10)
      assert.equal(manager.getStatus().state, 'connecting')
      current = []
      await manager.pollNow({ force: true })
      await wait(10)
      await manager.flush()
      assert.equal(manager.getStatus().connected, false)
      assert.notEqual(manager.getStatus().state, 'connecting')
    } finally {
      manager.stop()
    }
  } finally {
    // no temp resources
  }
})

test('probed.ok=false 连续 3 次才报 PROCESS_PROBE_FAILED，不再误判为需要管理员权限', async () => {
  const h = createHarness()
  try {
    h.setClients([], {
      ok: false,
      uxProcessCount: 0,
      clientProcessCount: 0,
      hasClientWithoutCommandLine: false,
      elevated: false,
      error: '通道=native 耗时=1ms 结果=失败；通道=powershell 耗时=15000ms 结果=失败 killed=true signal=SIGTERM',
      attempts: [
        { channel: 'native', ok: false, elapsedMs: 1, error: '原生进程模块不可用', exitCode: null, killed: false, signal: null },
        { channel: 'powershell', ok: false, elapsedMs: 15000, error: 'timeout', exitCode: null, killed: true, signal: 'SIGTERM' },
      ],
    })
    h.manager.start()
    await h.manager.flush()
    await wait(10)
    let status = h.manager.getStatus()
    assert.notEqual(status.code, 'PROCESS_PROBE_FAILED', '单次探测失败不立即切换状态')
    await h.manager.pollNow({ force: true })
    assert.notEqual(h.manager.getStatus().code, 'PROCESS_PROBE_FAILED')
    await h.manager.pollNow({ force: true })
    status = h.manager.getStatus()
    assert.equal(status.connected, false)
    assert.equal(status.code, 'PROCESS_PROBE_FAILED')
    assert.equal(status.needsElevation, false, '探测失败不能引导提权')
    assert.equal(status.clientRunning, false)
    assert.ok(status.known)
    assert.equal(status.known.title, '暂时无法检测客户端进程')
    assert.match(status.reason, /无法检测客户端进程/)
    assert.match(status.error, /killed=true/)

    // 已经是管理员时同样报 PROCESS_PROBE_FAILED，保留真实原因
    h.setProbe({ elevated: true })
    await h.manager.pollNow({ force: true })
    status = h.manager.getStatus()
    assert.equal(status.code, 'PROCESS_PROBE_FAILED')
    assert.equal(status.needsElevation, false)
    assert.match(status.reason, /无法检测客户端进程/)
    assert.match(status.error, /通道=powershell/)
  } finally {
    h.manager.stop()
  }
})

test('已连接时单次探测失败不打断连接，连续 3 次失败才切到 PROCESS_PROBE_FAILED', async () => {
  const h = createHarness()
  try {
    h.setClients([{ pid: 701, port: 55001, token: 'tok', source: 'process' }], { uxProcessCount: 1 })
    h.manager.start()
    await h.manager.flush()
    await wait(10)
    await h.manager.flush()
    assert.equal(await waitFor(() => h.manager.getStatus().connected), true)

    h.setClients([], { ok: false, uxProcessCount: 0, clientProcessCount: 0, error: '通道=native 结果=失败' })
    await h.manager.pollNow({ force: true })
    assert.equal(h.manager.getStatus().connected, true, '第 1 次抖动保持连接')
    await h.manager.pollNow({ force: true })
    assert.equal(h.manager.getStatus().connected, true, '第 2 次抖动保持连接')
    await h.manager.pollNow({ force: true })
    const status = h.manager.getStatus()
    assert.equal(status.connected, false)
    assert.equal(status.code, 'PROCESS_PROBE_FAILED')
    assert.equal(status.needsElevation, false)
  } finally {
    h.manager.stop()
  }
})

test('探测失败限频写日志（约 30 秒一次），包含通道、耗时、exitCode、killed、signal', async () => {
  let current = 1000
  const logs = []
  const manager = createConnectionManager({
    listClients: async () => ({
      ok: false,
      clients: [],
      uxProcessCount: 0,
      clientProcessCount: 0,
      hasClientWithoutCommandLine: false,
      elevated: false,
      error: '探测失败',
      attempts: [
        { channel: 'native', ok: false, elapsedMs: 2, error: '原生进程模块不可用', exitCode: null, killed: false, signal: null },
        { channel: 'powershell', ok: false, elapsedMs: 15000, error: 'timeout', exitCode: 1, killed: true, signal: 'SIGTERM' },
      ],
    }),
    verifyClient: async () => null,
    createSocket: () => makeSocket(),
    lastStore: { load: () => null, save: () => {}, clear: () => {} },
    logger: (line) => logs.push(line),
    now: () => current,
    disconnectedPollMs: 60_000,
    connectedPollMs: 60_000,
  })
  try {
    manager.start()
    await manager.flush()
    await manager.pollNow({ force: true })
    await manager.pollNow({ force: true })
    const failures = () => logs.filter((line) => line.includes('探测客户端进程失败'))
    assert.equal(failures().length, 1, '连续失败只在首轮写一条限频日志')
    assert.match(failures()[0], /连续 1 次/)
    assert.match(failures()[0], /通道=native/)
    assert.match(failures()[0], /耗时=15000ms/)
    assert.match(failures()[0], /exitCode=1/)
    assert.match(failures()[0], /killed=true/)
    assert.match(failures()[0], /signal=SIGTERM/)
    assert.match(failures()[0], /通道=powershell/)

    current += 31000
    await manager.pollNow({ force: true })
    assert.equal(failures().length, 2, '超过 30 秒后再次记录')
  } finally {
    manager.stop()
  }
})
