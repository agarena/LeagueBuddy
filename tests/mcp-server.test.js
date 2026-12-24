'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')

const ROOT = path.resolve(__dirname, '..')
const SERVER = path.join(ROOT, 'tools', 'mcp-server.mjs')
const { CAPABILITIES, EVENTS } = require('../core/ai/contracts')
const { buildStateSnapshot } = require('../core/ai/state')
const { createEventLog } = require('../core/ai/event-log')

const EXPECTED_CONTRACT_TOOLS = [
  'status.get',
  'collection.get',
  'matches.list',
  'mastery.get',
  'lobby.getState',
  'champSelect.getState',
  'live.getState',
  'coach.getAdvice',
]

const LOCAL_TOOLS = ['events.recent', 'config.get']

function createClient({ userdata, framing = 'line' } = {}) {
  const args = [SERVER]
  if (userdata) args.push('--userdata', userdata)
  const env = { ...process.env }
  delete env.LEAGUEBUDDY_AI_STATE
  delete env.LOL_AI_STATE_FILE
  if (userdata) env.LEAGUEBUDDY_USERDATA = userdata
  else delete env.LEAGUEBUDDY_USERDATA
  const child = spawn(process.execPath, args, { cwd: ROOT, env, stdio: ['pipe', 'pipe', 'pipe'] })
  let stderr = ''
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString('utf8')
  })
  let outBuf = Buffer.alloc(0)
  const messages = []
  const waiters = []
  let nextId = 1
  const exitPromise = new Promise((resolve) => {
    child.on('exit', (code, signal) => resolve({ code, signal }))
  })

  function notifyMessage(message) {
    messages.push(message)
    for (const waiter of waiters.slice()) {
      if (waiter.pred(message)) {
        waiters.splice(waiters.indexOf(waiter), 1)
        waiter.resolve(message)
      }
    }
  }

  function drain() {
    for (;;) {
      let skip = 0
      while (skip < outBuf.length) {
        const byte = outBuf[skip]
        if (byte === 10 || byte === 13 || byte === 32 || byte === 9) skip += 1
        else break
      }
      if (skip > 0) outBuf = outBuf.subarray(skip)
      if (!outBuf.length) return
      const head = outBuf.subarray(0, Math.min(outBuf.length, 32)).toString('utf8')
      if (/^content-length:/i.test(head)) {
        const sep = outBuf.indexOf('\r\n\r\n')
        if (sep === -1) return
        const matched = /content-length:\s*(\d+)/i.exec(outBuf.subarray(0, sep).toString('utf8'))
        const length = matched ? Number(matched[1]) : NaN
        const start = sep + 4
        if (!Number.isFinite(length) || outBuf.length < start + length) return
        const body = outBuf.subarray(start, start + length).toString('utf8')
        outBuf = outBuf.subarray(start + length)
        try {
          notifyMessage(JSON.parse(body))
        } catch (error) {
          notifyMessage({ parseError: error.message, raw: body })
        }
        continue
      }
      const nl = outBuf.indexOf(10)
      if (nl === -1) return
      const line = outBuf.subarray(0, nl).toString('utf8').trim()
      outBuf = outBuf.subarray(nl + 1)
      if (!line) continue
      try {
        notifyMessage(JSON.parse(line))
      } catch (error) {
        notifyMessage({ parseError: error.message, raw: line })
      }
    }
  }

  child.stdout.on('data', (chunk) => {
    outBuf = Buffer.concat([outBuf, chunk])
    drain()
  })

  function sendRaw(text) {
    child.stdin.write(text)
  }

  function send(obj) {
    const json = JSON.stringify(obj)
    if (framing === 'content-length') {
      child.stdin.write(`Content-Length: ${Buffer.byteLength(json, 'utf8')}\r\n\r\n${json}`)
    } else {
      child.stdin.write(`${json}\n`)
    }
  }

  function waitFor(pred, timeout = 15000) {
    const hit = messages.find(pred)
    if (hit) return Promise.resolve(hit)
    return new Promise((resolve, reject) => {
      const waiter = {
        pred,
        resolve: (message) => {
          clearTimeout(timer)
          resolve(message)
        },
      }
      const timer = setTimeout(() => {
        const idx = waiters.indexOf(waiter)
        if (idx >= 0) waiters.splice(idx, 1)
        reject(new Error(`等待响应超时（stderr: ${stderr.slice(-500)}）`))
      }, timeout)
      waiters.push(waiter)
    })
  }

  function request(method, params) {
    const id = nextId
    nextId += 1
    const payload = { jsonrpc: '2.0', id, method }
    if (params !== undefined) payload.params = params
    send(payload)
    return waitFor((message) => message && message.id === id)
  }

  function notify(method, params) {
    const payload = { jsonrpc: '2.0', method }
    if (params !== undefined) payload.params = params
    send(payload)
  }

  async function close() {
    child.stdin.end()
    const result = await Promise.race([
      exitPromise,
      new Promise((resolve) => setTimeout(() => resolve({ code: 'timeout', signal: null }), 10000)),
    ])
    if (result.code === 'timeout') child.kill()
    return result
  }

  return {
    child,
    request,
    notify,
    waitFor,
    send,
    sendRawText: sendRaw,
    close,
    exitPromise,
    messages,
    getStderr: () => stderr,
  }
}

function toolPayload(response) {
  assert.ok(response && response.result, `应返回 result，收到：${JSON.stringify(response)}`)
  assert.ok(Array.isArray(response.result.content) && response.result.content.length > 0, '应包含 content')
  assert.equal(response.result.content[0].type, 'text')
  return JSON.parse(response.result.content[0].text)
}

function createFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lb-mcp-test-'))
  const snapshot = buildStateSnapshot({
    now: 1766500000000,
    clientState: {
      connected: true,
      phase: 'InProgress',
      connection: {
        connected: true,
        port: 12345,
        source: 'lockfile',
        summoner: { summonerId: 1, gameName: 'Tester', tagLine: '0001', level: 30 },
      },
      lobby: {
        exists: true,
        lobbyId: 'lobby-1',
        queueId: 420,
        queueName: '单双排位',
        isLeader: true,
        canStartActivity: true,
        localReady: true,
        members: [
          { summonerId: 1, name: 'Tester#0001', isSelf: true, isLeader: true, ready: true },
          { summonerId: 2, name: 'Friend#0002', isSelf: false, isLeader: false, ready: true },
        ],
      },
      champSelect: {
        active: true,
        phase: 'ChampSelect',
        queueId: 420,
        gameMode: 'CLASSIC',
        side: 'blue',
        localCellId: 0,
        myTeam: [{ cellId: 0, puuid: 'p1', isSelf: true, championId: 103, isLocked: false, assignedPosition: 'MIDDLE' }],
        theirTeam: [{ cellId: 5, puuid: 'p2', championId: 238, assignedPosition: 'MIDDLE' }],
        timer: { phase: 'BAN_PICK', adjustedTimeLeftInPhase: 20000, totalTimeInPhase: 30000 },
      },
    },
    ingameState: {
      connected: true,
      phase: 'InProgress',
      inGame: {
        inGame: true,
        gameMode: 'CLASSIC',
        mapName: '召唤师峡谷',
        time: 125,
        allyKills: 3,
        enemyKills: 2,
        self: { championId: 103, championName: '阿狸', level: 6, kills: 2, deaths: 1, assists: 1 },
      },
    },
    settings: { automation: { autoAccept: true, autoStartMatchmaking: false } },
    gate: { writeEnabled: false, stopped: false },
  })
  fs.writeFileSync(path.join(dir, 'ai-state.json'), `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8')

  const eventLog = createEventLog({ dir })
  eventLog.append(
    'room.member_joined',
    {
      at: 1766500000000,
      summonerId: 2,
      puuid: 'p2',
      name: 'Friend#0002',
      gameName: 'Friend',
      tagLine: '0002',
      isLeader: false,
      partyId: 'lobby-1',
      memberCount: 2,
    },
    { occurredAt: 1766500000000, source: 'test' }
  )
  eventLog.append(
    'champSelect.my_turn',
    { at: 1766500001000, actionId: 0, actionType: 'pick', championId: 103, remainingMs: 20000 },
    { occurredAt: 1766500001000, source: 'test' }
  )

  fs.mkdirSync(path.join(dir, 'ai'), { recursive: true })
  fs.writeFileSync(
    path.join(dir, 'ai', 'coach-rules.json'),
    `${JSON.stringify(
      {
        version: 1,
        habits: { flashSlot: 'D', runePageId: 0, itemSetId: 0, preferredChampions: { all: [103] } },
        autoStart: { enabled: false, friendIds: ['Friend#0002'], restartOnDecline: true },
        champSelect: { enabled: false },
        live: { jungleGankReminder: true, equipmentLeadThreshold: 2000, equipmentLeadRepeatStep: 1500, cooldownSec: 30 },
        rules: [],
      },
      null,
      2
    )}\n`,
    'utf8'
  )
  return dir
}

test('initialize / tools/list / resources 通过 Content-Length framing 工作，进程正常退出', async (t) => {
  const dir = createFixture()
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const client = createClient({ userdata: dir, framing: 'content-length' })
  try {
    const init = await client.request('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'test-client', version: '1.0.0' },
    })
    assert.equal(init.jsonrpc, '2.0')
    assert.equal(init.result.protocolVersion, '2025-06-18')
    assert.ok(init.result.capabilities.tools)
    assert.ok(init.result.capabilities.resources)
    assert.equal(init.result.serverInfo.name, 'leaguebuddy-mcp')
    assert.ok(init.result.serverInfo.version)

    client.notify('notifications/initialized')
    const ping = await client.request('ping')
    assert.deepEqual(ping.result, {})

    const list = await client.request('tools/list')
    const tools = list.result.tools
    assert.ok(Array.isArray(tools))
    const names = tools.map((tool) => tool.name)
    for (const name of [...EXPECTED_CONTRACT_TOOLS, ...LOCAL_TOOLS]) {
      assert.ok(names.includes(name), `工具清单缺少 ${name}`)
    }
    assert.ok(!names.includes('notify.send'), '不应暴露 notify.send')
    const contractRead = CAPABILITIES.filter((cap) => cap.risk === 'read' && cap.name !== 'notify.send').map((cap) => cap.name)
    for (const name of contractRead) assert.ok(names.includes(name), `契约只读能力 ${name} 未暴露`)
    for (const tool of tools) {
      assert.equal(tool.inputSchema.type, 'object', `${tool.name} inputSchema 应为 object`)
      assert.equal(typeof tool.inputSchema.properties, 'object')
      assert.equal(typeof tool.description, 'string')
      assert.ok(tool.description.length > 0)
    }
    const contractToolNames = tools.map((tool) => tool.name).filter((name) => !LOCAL_TOOLS.includes(name))
    for (const name of contractToolNames) {
      const cap = CAPABILITIES.find((item) => item.name === name)
      assert.ok(cap, `${name} 应来自契约`)
      assert.equal(cap.risk, 'read', `${name} 应为只读能力`)
    }
    const eventsTool = tools.find((tool) => tool.name === 'events.recent')
    assert.equal(eventsTool.inputSchema.properties.limit.type, 'number')
    assert.equal(eventsTool.inputSchema.properties.type.type, 'string')
    const coachTool = tools.find((tool) => tool.name === 'coach.getAdvice')
    assert.equal(coachTool.inputSchema.properties.championId.type, 'number')

    const resources = await client.request('resources/list')
    const uris = resources.result.resources.map((item) => item.uri)
    assert.deepEqual(uris.sort(), [
      'leaguebuddy://contracts/capabilities',
      'leaguebuddy://contracts/events',
      'leaguebuddy://events/recent',
      'leaguebuddy://state',
    ])
    for (const item of resources.result.resources) {
      assert.equal(item.mimeType, 'application/json')
      assert.ok(item.name)
      assert.ok(item.description)
    }

    assert.match(client.getStderr(), /leaguebuddy-mcp/)
  } finally {
    const exit = await client.close()
    assert.equal(exit.code, 0, `进程应正常退出，实际：${JSON.stringify(exit)}`)
  }
})

test('按行 JSON framing 兼容，ping 与未知方法返回标准错误', async (t) => {
  const dir = createFixture()
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const client = createClient({ userdata: dir, framing: 'line' })
  try {
    const init = await client.request('initialize', { protocolVersion: '2024-11-05', capabilities: {} })
    assert.equal(init.result.protocolVersion, '2024-11-05')
    client.notify('notifications/initialized')
    const ping = await client.request('ping')
    assert.deepEqual(ping.result, {})

    const unknown = await client.request('no/suchMethod', {})
    assert.equal(unknown.error.code, -32601)
    assert.ok(unknown.error.message.includes('no/suchMethod'))
  } finally {
    const exit = await client.close()
    assert.equal(exit.code, 0)
  }
})

test('tools/call 读状态快照、事件与规则配置（只读）', async (t) => {
  const dir = createFixture()
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const client = createClient({ userdata: dir })
  try {
    await client.request('initialize', { protocolVersion: '2025-03-26', capabilities: {} })

    const status = toolPayload(await client.request('tools/call', { name: 'status.get', arguments: {} }))
    assert.equal(status.connected, true)
    assert.equal(status.port, 12345)
    assert.equal(status.summoner.gameName, 'Tester')

    const lobby = toolPayload(await client.request('tools/call', { name: 'lobby.getState', arguments: {} }))
    assert.equal(lobby.exists, true)
    assert.equal(lobby.lobbyId, 'lobby-1')
    assert.equal(lobby.queueId, 420)
    assert.equal(lobby.isLeader, true)
    assert.equal(lobby.members.length, 2)
    assert.equal(lobby.members[1].name, 'Friend#0002')

    const champSelect = toolPayload(await client.request('tools/call', { name: 'champSelect.getState', arguments: {} }))
    assert.equal(champSelect.active, true)
    assert.equal(champSelect.myTeam[0].isSelf, true)
    assert.equal(champSelect.myTeam[0].championId, 103)
    assert.equal(champSelect.theirTeam[0].championId, 238)
    assert.equal(champSelect.timer.adjustedTimeLeftInPhase, 20000)

    const live = toolPayload(await client.request('tools/call', { name: 'live.getState', arguments: {} }))
    assert.equal(live.inGame, true)
    assert.equal(live.self.championName, '阿狸')
    assert.equal(live.allyKills, 3)

    const recent = toolPayload(await client.request('tools/call', { name: 'events.recent', arguments: {} }))
    assert.equal(recent.count, 2)
    assert.deepEqual(recent.events.map((item) => item.type), ['room.member_joined', 'champSelect.my_turn'])

    const recentOne = toolPayload(await client.request('tools/call', { name: 'events.recent', arguments: { limit: 1 } }))
    assert.equal(recentOne.count, 1)
    assert.equal(recentOne.events[0].type, 'champSelect.my_turn')

    const filtered = toolPayload(
      await client.request('tools/call', { name: 'events.recent', arguments: { type: 'room.member_joined' } })
    )
    assert.equal(filtered.count, 1)
    assert.equal(filtered.events[0].type, 'room.member_joined')

    const config = toolPayload(await client.request('tools/call', { name: 'config.get', arguments: {} }))
    assert.equal(config.status, 'ok')
    assert.equal(config.config.habits.flashSlot, 'D')
    assert.equal(config.config.live.equipmentLeadThreshold, 2000)
    assert.deepEqual(config.config.autoStart.friendIds, ['Friend#0002'])
  } finally {
    const exit = await client.close()
    assert.equal(exit.code, 0)
  }
})

test('config.get 对损坏配置只读回退，不改写文件', async (t) => {
  const dir = createFixture()
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const configFile = path.join(dir, 'ai', 'coach-rules.json')
  const broken = '{ broken json'
  fs.writeFileSync(configFile, broken, 'utf8')
  const client = createClient({ userdata: dir })
  try {
    await client.request('initialize', { protocolVersion: '2024-11-05', capabilities: {} })
    const config = toolPayload(await client.request('tools/call', { name: 'config.get', arguments: {} }))
    assert.equal(config.status, 'corrupt')
    assert.ok(config.errors.length > 0)
    assert.equal(fs.readFileSync(configFile, 'utf8'), broken, 'config.get 不应改写配置文件')
    assert.ok(!fs.existsSync(path.join(dir, 'ai', 'backups')), 'config.get 不应生成备份目录')
  } finally {
    const exit = await client.close()
    assert.equal(exit.code, 0)
  }
})

test('resources/read 返回状态、事件与契约内容；未知资源报错', async (t) => {
  const dir = createFixture()
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const client = createClient({ userdata: dir })
  try {
    await client.request('initialize', { protocolVersion: '2025-06-18', capabilities: {} })

    const stateRes = await client.request('resources/read', { uri: 'leaguebuddy://state' })
    const statePayload = JSON.parse(stateRes.result.contents[0].text)
    assert.equal(statePayload.snapshotAvailable, true)
    assert.equal(statePayload.snapshot.connection.connected, true)
    assert.equal(statePayload.snapshot.lobby.lobbyId, 'lobby-1')
    assert.equal(stateRes.result.contents[0].mimeType, 'application/json')

    const eventsRes = await client.request('resources/read', { uri: 'leaguebuddy://events/recent' })
    const eventsPayload = JSON.parse(eventsRes.result.contents[0].text)
    assert.equal(eventsPayload.count, 2)
    assert.equal(eventsPayload.events[0].type, 'room.member_joined')

    const capsRes = await client.request('resources/read', { uri: 'leaguebuddy://contracts/capabilities' })
    const capsPayload = JSON.parse(capsRes.result.contents[0].text)
    assert.equal(capsPayload.capabilities.length, CAPABILITIES.length)
    assert.ok(capsPayload.exposedTools.includes('status.get'))
    assert.ok(!capsPayload.exposedTools.includes('notify.send'))
    assert.deepEqual(capsPayload.excludedReadCapabilities, ['notify.send'])

    const eventsContract = await client.request('resources/read', { uri: 'leaguebuddy://contracts/events' })
    const eventsContractPayload = JSON.parse(eventsContract.result.contents[0].text)
    assert.equal(eventsContractPayload.events.length, EVENTS.length)
    assert.ok(eventsContractPayload.events.some((item) => item.type === 'room.member_joined'))

    const missing = await client.request('resources/read', { uri: 'leaguebuddy://nope' })
    assert.equal(missing.error.code, -32002)
  } finally {
    const exit = await client.close()
    assert.equal(exit.code, 0)
  }
})

test('未知工具、参数错误、畸形 JSON 都返回错误且进程不崩溃', async (t) => {
  const dir = createFixture()
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const client = createClient({ userdata: dir })
  try {
    await client.request('initialize', { protocolVersion: '2024-11-05', capabilities: {} })

    const unknownTool = await client.request('tools/call', { name: 'lobby.startMatchmaking', arguments: {} })
    assert.equal(unknownTool.error.code, -32602)
    assert.ok(unknownTool.error.message.includes('未知工具'))

    const unknownTool2 = await client.request('tools/call', { name: 'notify.send', arguments: { title: 'x' } })
    assert.equal(unknownTool2.error.code, -32602)

    const badArgs = await client.request('tools/call', { name: 'events.recent', arguments: { limit: 'abc' } })
    assert.equal(badArgs.error.code, -32602)
    assert.ok(badArgs.error.message.includes('参数错误'))

    const missingName = await client.request('tools/call', { arguments: {} })
    assert.equal(missingName.error.code, -32602)

    const missingUri = await client.request('resources/read', {})
    assert.equal(missingUri.error.code, -32602)

    client.sendRawText('{not valid json}\n')
    const parseError = await client.waitFor((message) => message && message.id === null && message.error)
    assert.equal(parseError.error.code, -32700)

    const ping = await client.request('ping')
    assert.deepEqual(ping.result, {})
  } finally {
    const exit = await client.close()
    assert.equal(exit.code, 0)
  }
})

test('matches.list 走 core 本地战绩库；collection.get 不可用时返回 isError 而非崩溃', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lb-mcp-core-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const client = createClient({ userdata: dir })
  try {
    await client.request('initialize', { protocolVersion: '2025-06-18', capabilities: {} })
    const matches = await client.request('tools/call', { name: 'matches.list', arguments: { count: 10 } })
    const payload = toolPayload(matches)
    assert.ok(Array.isArray(payload.games), 'matches.list 应返回 games 数组')
    assert.equal(payload.mode, 'all')
    assert.equal(typeof payload.storedCount, 'number')
    assert.equal(typeof payload.filteredTotal, 'number')
    assert.equal(matches.result.isError, false)

    const badMode = await client.request('tools/call', { name: 'matches.list', arguments: { mode: 'bogus' } })
    assert.equal(badMode.result.isError, true)
    assert.ok(toolPayload(badMode).error.includes('mode'))

    const collection = await client.request('tools/call', { name: 'collection.get', arguments: {} })
    assert.ok(collection.result && Array.isArray(collection.result.content), 'collection.get 应返回工具结果')
    const colPayload = toolPayload(collection)
    if (collection.result.isError) {
      assert.equal(typeof colPayload.error, 'string')
      assert.ok(colPayload.error.length > 0)
    } else {
      assert.ok(Array.isArray(colPayload.champions))
    }
  } finally {
    const exit = await client.close()
    assert.equal(exit.code, 0)
  }
})

test('状态文件不存在时状态工具回退 core.status()', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lb-mcp-fallback-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const client = createClient({ userdata: dir })
  try {
    await client.request('initialize', { protocolVersion: '2025-06-18', capabilities: {} })
    const statusRes = await client.request('tools/call', { name: 'status.get', arguments: {} })
    assert.equal(statusRes.result.isError, false)
    const status = toolPayload(statusRes)
    assert.equal(typeof status.connected, 'boolean')

    const lobbyRes = await client.request('tools/call', { name: 'lobby.getState', arguments: {} })
    assert.equal(lobbyRes.result.isError, false)
    const lobby = toolPayload(lobbyRes)
    assert.equal(typeof lobby.exists, 'boolean')
  } finally {
    const exit = await client.close()
    assert.equal(exit.code, 0)
  }
})

test('LEAGUEBUDDY_USERDATA 环境变量可作为 userdata 来源', async (t) => {
  const dir = createFixture()
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const args = [SERVER]
  const env = { ...process.env, LEAGUEBUDDY_USERDATA: dir }
  delete env.LEAGUEBUDDY_AI_STATE
  delete env.LOL_AI_STATE_FILE
  const child = spawn(process.execPath, args, { cwd: ROOT, env, stdio: ['pipe', 'pipe', 'pipe'] })
  let stdout = ''
  child.stdout.on('data', (chunk) => {
    stdout += chunk.toString('utf8')
  })
  const line = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'status.get', arguments: {} } })
  child.stdin.write(`${line}\n`)
  child.stdin.end()
  const exit = await new Promise((resolve) => child.on('exit', (code) => resolve(code)))
  assert.equal(exit, 0)
  const response = JSON.parse(stdout.trim())
  const payload = JSON.parse(response.result.content[0].text)
  assert.equal(payload.connected, true)
  assert.equal(payload.summoner.gameName, 'Tester')
})
