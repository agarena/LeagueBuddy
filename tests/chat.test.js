'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const presets = require('../core/chat/presets')
const { sendPresetLines, createChatService } = require('../core/chat/service')

function tempStore(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lol-chat-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return path.join(dir, 'presets.json')
}

function conversation(id, type, name) {
  return { id, type, name }
}

function serviceOverrides(extra = {}) {
  return {
    discoverContext: async () => ({
      phase: 'lobby',
      summonerId: 42,
      conversations: [conversation('custom-id', 'customGame', '自定义')],
    }),
    chatApi: { chatSend: async () => ({}) },
    getGamePid: async () => 123,
    getKeyStates: () => [],
    sendKey: async () => {},
    isGameForeground: async () => true,
    sleep: async () => {},
    ...extra,
  }
}

test('presets: validates empty lines, control characters, length and duplicate ids', () => {
  for (const text of ['', '   ', 'a\nb', 'a\rb', 'a\u0000b', 'a\u001bb']) {
    assert.throws(() => presets.validatePresets([{ id: 'a', text }]), /控制字符|空行/)
  }
  assert.throws(() => presets.validatePresets(Array.from({ length: 11 }, (_, i) => ({ id: String(i), text: 'x' }))), /10/)
  assert.throws(() => presets.validatePresets([{ id: 'a', text: 'x' }, { id: 'a', text: 'y' }]), /重复/)
})

test('presets: persists CRUD, reorder and enabled state in local JSON', (t) => {
  const file = tempStore(t)
  assert.deepEqual(presets.loadPresets(file), [])
  const a = presets.createPreset(file, { text: '你好' })
  const b = presets.createPreset(file, { text: '加油', enabled: false })
  presets.updatePreset(file, a.id, { text: '大家好' })
  presets.movePreset(file, b.id, -1)
  presets.setPresetEnabled(file, b.id, true)
  let all = presets.loadPresets(file)
  assert.deepEqual(all.map((x) => x.text), ['加油', '大家好'])
  assert.equal(all[0].enabled, true)
  assert.ok(fs.existsSync(file))
  presets.removePreset(file, b.id)
  all = presets.loadPresets(file)
  assert.equal(all.length, 1)
  assert.throws(() => presets.removePreset(file, b.id), /不存在/)
})

test('presets: rejects invalid saves without overwriting existing file', (t) => {
  const file = tempStore(t)
  presets.savePresets(file, [{ id: 'a', text: 'safe', enabled: true }])
  assert.throws(() => presets.savePresets(file, [{ id: 'a', text: 'bad\nline' }]))
  assert.equal(presets.loadPresets(file)[0].text, 'safe')
})

test('sendPresetLines: sends sequentially and returns per-line status', async () => {
  const seen = []
  const result = await sendPresetLines(['一', '二'], {
    signal: new AbortController().signal,
    send: async (line) => { seen.push(line); return { transport: 'lcu' } },
  })
  assert.deepEqual(seen, ['一', '二'])
  assert.deepEqual(result, {
    ok: true,
    results: [
      { line: '一', ok: true, status: 'sent', transport: 'lcu' },
      { line: '二', ok: true, status: 'sent', transport: 'lcu' },
    ],
    sent: 2,
  })
})

test('sendPresetLines: stops at first failure and skips remaining lines', async () => {
  const seen = []
  const result = await sendPresetLines(['一', '二', '三'], {
    send: async (line) => {
      seen.push(line)
      if (line === '二') throw Object.assign(new Error('拒绝'), { code: 'DENIED' })
    },
  })
  assert.deepEqual(seen, ['一', '二'])
  assert.equal(result.ok, false)
  assert.equal(result.sent, 1)
  assert.equal(result.results[1].status, 'failed')
  assert.equal(result.results[1].error, '拒绝')
  assert.equal(result.results[2].status, 'skipped')
})

test('sendPresetLines: validates input and aborts before and during sending', async () => {
  let calls = 0
  await assert.rejects(sendPresetLines(['bad\nline'], { send: async () => calls++ }), /空行|控制字符/)
  const controller = new AbortController()
  controller.abort()
  const result = await sendPresetLines(['一', '二'], {
    signal: controller.signal,
    send: async () => calls++,
  })
  assert.equal(result.ok, false)
  assert.equal(result.results[0].status, 'aborted')
  assert.equal(calls, 0)

  const second = new AbortController()
  const during = await sendPresetLines(['一', '二'], {
    signal: second.signal,
    send: async () => { calls++; second.abort() },
  })
  assert.equal(during.results[0].status, 'sent')
  assert.equal(during.results[1].status, 'aborted')
  assert.equal(calls, 1)
})

test('service: discovers champion-select and lobby conversations', async () => {
  const seen = []
  const service = createChatService(serviceOverrides({
    chatApi: { chatSend: async (...args) => { seen.push(args); return {} } },
  }))
  await service.sendLines(['hello'])
  assert.equal(seen[0][0], 'custom-id')
  assert.equal(seen[0][1], 'hello')
  assert.equal(seen[0][2], 'chat')
  assert.equal(seen[0][4], 42)

  const contexts = []
  const champ = createChatService({
    ...serviceOverrides(),
    discoverContext: async () => ({
      phase: 'champ-select', summonerId: 9,
      conversations: [conversation('bp-id', 'championSelect', '选人')],
    }),
    chatApi: { chatSend: async (...args) => { contexts.push(args); return {} } },
  })
  await champ.sendLines(['bp'])
  assert.equal(contexts[0][0], 'bp-id')
})

test('service: uses vendored ChatHttpApi LCU message payload', async () => {
  const { ChatHttpApi } = require('../core/vendor/akari/chat')
  let request
  const api = new ChatHttpApi({
    post: async (url, body, options) => { request = { url, body, options }; return {} },
  })
  const service = createChatService(serviceOverrides({ chatApi: api }))
  await service.sendLines(['payload'])
  assert.equal(request.url, '/lol-chat/v1/conversations/custom-id/messages')
  assert.deepEqual(request.body, {
    body: 'payload', fromId: 42, fromPid: '', fromSummonerId: 42,
    id: 'custom-id', isHistorical: false, timestamp: '', type: 'chat',
  })
})

test('service: refuses in-game sends without a gate', async () => {
  let nativeCalls = 0
  const service = createChatService(serviceOverrides({
    discoverContext: async () => ({ phase: 'in-game', conversations: [] }),
    getKeyStates: () => { nativeCalls++; return [] },
  }))
  const result = await service.sendLines(['x'])
  assert.equal(result.ok, false)
  assert.equal(result.results[0].status, 'failed')
  assert.equal(nativeCalls, 0)
})

test('service: lazily starts/stops injected native gate for in-game batches', async () => {
  const events = []
  const service = createChatService(serviceOverrides({
    discoverContext: async () => ({ phase: 'in-game', conversations: [] }),
    createGate: () => ({
      start: async () => events.push('start'),
      stop: async () => events.push('stop'),
      sendLinesWithInputGate: async (lines) => { events.push(['send', ...lines]); return { ok: true } },
    }),
  }))
  assert.deepEqual(events, [])
  const result = await service.sendLines(['a', 'b'])
  assert.equal(result.ok, true)
  assert.equal(result.sent, 2)
  assert.deepEqual(events, ['start', ['send', 'a'], ['send', 'b'], 'stop'])
})

test('service: stop cancels active batch and waits for gate cleanup', async () => {
  const events = []
  let release
  const service = createChatService(serviceOverrides({
    discoverContext: async () => ({ phase: 'in-game', conversations: [] }),
    createGate: () => ({
      start: async () => { events.push('start') },
      stop: async () => { events.push('stop') },
      sendLinesWithInputGate: async () => new Promise((resolve) => { release = () => { events.push('finish'); resolve({ ok: false, reason: 'abort' }) } }),
    }),
  }))
  const pending = service.sendLines(['a'])
  await new Promise((resolve) => setImmediate(resolve))
  const stopping = service.stop()
  release()
  await stopping
  const result = await pending
  assert.equal(result.ok, false)
  assert.equal(result.results[0].status, 'aborted')
  assert.deepEqual(events, ['start', 'finish', 'stop'])
})

test('service: missing conversation fails closed', async () => {
  const service = createChatService(serviceOverrides({
    discoverContext: async () => ({ phase: 'lobby', conversations: [] }),
  }))
  const result = await service.sendLines(['x'])
  assert.equal(result.ok, false)
  assert.equal(result.results[0].status, 'failed')
})

test('electron adapter: discovers LCU context and reuses ChatHttpApi with authenticated Axios', async () => {
  const { createElectronChatService } = require('../electron/chat-service')
  const calls = []
  const service = createElectronChatService({
    connection: { discover: async () => ({ port: 1234, token: 'secret', summoner: { summonerId: 7 } }) },
    request: async (conn, url) => {
      calls.push([conn, url])
      if (url.endsWith('gameflow-phase')) return { status: 200, json: '"lobby"' }
      if (url.endsWith('conversations')) return { status: 200, json: [conversation('room', 'customGame', '房间')] }
      if (url.endsWith('/me')) return { status: 200, json: { summonerId: 7 } }
      throw new Error(`unexpected ${url}`)
    },
    ChatHttpApi: class {
      constructor(http) { this.http = http }
      async chatSend(id, text, type, historical, summonerId) {
        calls.push(['send', id, text, type, historical, summonerId])
      }
    },
    getGamePid: async () => 9,
  })
  await service.sendLines(['x'])
  assert.deepEqual(calls.map((c) => Array.isArray(c) ? c[1] : c[0]), [
    '/lol-gameflow/v1/gameflow-phase', '/lol-chat/v1/conversations', '/lol-chat/v1/me', 'room',
  ])
  assert.deepEqual(calls[3], ['send', 'room', 'x', 'chat', false, 7])
})

test('electron adapter: parses game PID from tasklist CSV output', async () => {
  const { parseGamePid } = require('../electron/chat-service')
  assert.equal(parseGamePid('"League of Legends.exe","8888","Console","1","12,345 K"'), 8888)
  assert.equal(parseGamePid('"League of Legends.exe","1234","Console","1","1,000 K"'), 1234)
  assert.equal(parseGamePid('INFO: No tasks are running.'), null)
})

test('IPC: forwards presets load/save and chat send/stop arguments', async () => {
  const { registerChatIpc } = require('../electron/chat-service')
  const calls = []
  const handlers = new Map()
  registerChatIpc((channel, fn) => handlers.set(channel, fn), {
    presets: {
      load: async () => [],
      save: async (items) => { calls.push(['save', items]); return items },
    },
    service: {
      sendLines: async (lines) => { calls.push(['send', lines]); return { ok: true } },
      stop: async () => { calls.push(['stop']); return true },
    },
  })
  await handlers.get('chat:presets:load')()
  await handlers.get('chat:presets:save')([{ id: 'a', text: 'x', enabled: true }])
  await handlers.get('chat:send')(['x'], {})
  await handlers.get('chat:stop')()
  assert.deepEqual(calls[0], ['save', [{ id: 'a', text: 'x', enabled: true }]])
  assert.deepEqual(calls[1], ['send', ['x']])
  assert.deepEqual(calls[2], ['stop'])
})

test('vendored ChatHttpApi: supports explicit sender identity and omits fromId when set to undefined', async () => {
  const { ChatHttpApi } = require('../core/vendor/akari/chat')
  const requests = []
  const api = new ChatHttpApi({
    post: async (url, body, options) => { requests.push({ url, body, options }); return {} },
  })
  await api.chatSend('room', 'hello', 'chat', false, 42, { fromId: 'me@pvp.net', fromPid: 'me@pvp.net' })
  assert.equal(requests[0].body.fromId, 'me@pvp.net')
  assert.equal(requests[0].body.fromPid, 'me@pvp.net')
  assert.equal(requests[0].body.fromSummonerId, 42)
  await api.chatSend('room', 'plain', 'chat', false, 42, { fromId: undefined, fromPid: undefined })
  assert.equal('fromId' in requests[1].body, true)
  assert.equal(requests[1].body.fromId, undefined)
  assert.equal(requests[1].body.fromPid, '')
})

test('electron adapter: 选人阶段发送带聊天身份，400 时回退为无 fromId 的旧载荷', async () => {
  const { createElectronChatService } = require('../electron/chat-service')
  const makeService = (chatSendImpl) => createElectronChatService({
    connection: { discover: async () => ({ port: 1234, token: 'secret', summoner: { summonerId: 7 } }) },
    request: async (conn, url) => {
      if (url.endsWith('gameflow-phase')) return { status: 200, json: '"ChampSelect"' }
      if (url.endsWith('conversations')) return { status: 200, json: [conversation('room', 'championSelect', '选人')] }
      if (url.endsWith('/me')) return { status: 200, json: { summonerId: 7, id: 'me@pvp.net', pid: 'me@pvp.net' } }
      throw new Error(`unexpected ${url}`)
    },
    ChatHttpApi: class {
      constructor(http) { this.http = http }
      async chatSend(id, text, type, historical, summonerId, options) {
        return chatSendImpl({ id, text, type, historical, summonerId, options })
      }
    },
    getGamePid: async () => 9,
  })

  const seen = []
  const ok = makeService(async (call) => { seen.push(call); return {} })
  const result = await ok.sendLines(['x'])
  assert.equal(result.ok, true)
  assert.equal(seen.length, 1)
  assert.equal(seen[0].summonerId, 7)
  assert.equal(seen[0].options.fromId, 'me@pvp.net')
  assert.equal(seen[0].options.fromPid, 'me@pvp.net')

  const fallbackCalls = []
  const fallback = makeService(async (call) => {
    fallbackCalls.push(call)
    if (fallbackCalls.length === 1) {
      throw Object.assign(new Error('Request failed with status code 400'), {
        response: { status: 400, data: { message: 'invalid fromId' } },
      })
    }
    return {}
  })
  const fallbackResult = await fallback.sendLines(['y'])
  assert.equal(fallbackResult.ok, true)
  assert.equal(fallbackCalls.length, 2)
  assert.equal(fallbackCalls[0].options.fromId, 'me@pvp.net')
  assert.equal(fallbackCalls[1].options.fromId, undefined)
  assert.equal(fallbackCalls[1].options.fromPid, undefined)
  assert.equal(fallbackCalls[1].summonerId, 7)

  const failedCalls = []
  const failed = makeService(async (call) => {
    failedCalls.push(call)
    throw Object.assign(new Error('Request failed with status code 400'), {
      response: { status: 400, data: { message: 'invalid fromId' } },
    })
  })
  const failedResult = await failed.sendLines(['z'])
  assert.equal(failedResult.ok, false)
  assert.equal(failedCalls.length, 2)
  assert.match(failedResult.results[0].error, /聊天接口返回 400/)
  assert.match(failedResult.results[0].error, /invalid fromId/)
  assert.equal(failedResult.results[0].code, 'LCU_CHAT_SEND_FAILED')
})

test('electron adapter: 发送建议把多行拆成逐条发送并去掉换行', async () => {
  const { createElectronChatService } = require('../electron/chat-service')
  const sent = []
  const service = createElectronChatService({
    connection: { discover: async () => ({ port: 1234, token: 'secret', summoner: { summonerId: 7 } }) },
    request: async (conn, url) => {
      if (url.endsWith('gameflow-phase')) return { status: 200, json: '"ChampSelect"' }
      if (url.endsWith('conversations')) return { status: 200, json: [conversation('room', 'championSelect', '选人')] }
      if (url.endsWith('/me')) return { status: 200, json: { summonerId: 7, id: 'me@pvp.net', pid: 'me@pvp.net' } }
      throw new Error(`unexpected ${url}`)
    },
    ChatHttpApi: class {
      constructor(http) { this.http = http }
      async chatSend(id, text) { sent.push({ id, text }); return {} }
    },
    getGamePid: async () => 9,
  })
  const result = await service.sendSuggestionLines(['德莱文，下路T5，建议选择。\n克制：吉格斯、卡莉丝塔、希维尔', '  ', '第二行'])
  assert.equal(result.transport, 'lcu')
  assert.deepEqual(sent.map((row) => row.text), ['德莱文，下路T5，建议选择。', '克制：吉格斯、卡莉丝塔、希维尔', '第二行'])
  assert.equal(sent.every((row) => row.id === 'room'), true)
})
