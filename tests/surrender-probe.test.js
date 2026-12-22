'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {
  createSurrenderProbe,
  PROBE_SUBSCRIPTIONS,
  compact,
  messageKey,
} = require('../core/in-game/surrender-probe')

function readLines(file) {
  return fs.readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line))
}

test('surrender probe stays silent when disabled', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lb-probe-'))
  const file = path.join(dir, 'surrender-probe.log')
  const probe = createSurrenderProbe({ enabled: false, file, request: async () => ({ status: 200, json: [] }) })
  probe.mark('start')
  probe.onEvent('/lol-chat/v1/conversations', { x: 1 })
  await probe.poll({ port: 1 })
  assert.equal(fs.existsSync(file), false)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('surrender probe records events, conversations and new messages once', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lb-probe-'))
  const file = path.join(dir, 'nested', 'surrender-probe.log')
  const calls = []
  const request = async (_conn, apiPath) => {
    calls.push(apiPath)
    if (apiPath === '/lol-chat/v1/conversations') {
      return { status: 200, json: [{ id: 'c1', type: 'group', gameName: '队伍', ignoredField: 'x' }] }
    }
    if (apiPath === '/lol-chat/v1/conversations/c1/messages') {
      return {
        status: 200,
        json: [
          { id: 'm1', timestamp: 't1', body: '第一票', fromSummonerName: 'A' },
          { id: 'm2', timestamp: 't2', body: '第二票', fromSummonerName: 'B' },
        ],
      }
    }
    return { status: 404, json: null }
  }
  let clock = 1000
  const probe = createSurrenderProbe({ enabled: true, file, request, now: () => clock, intervalMs: 1000 })
  probe.mark('service-start')
  probe.onEvent('OnJsonApiEvent_lol-game-client-chat_v1_party-messages', { body: '投降投票' })
  await probe.poll({ port: 1 })
  clock += 200
  await probe.poll({ port: 1 })
  assert.equal(calls.filter((p) => p === '/lol-chat/v1/conversations').length, 1, 'poll is throttled')
  clock += 2000
  await probe.poll({ port: 1 })
  const lines = readLines(file)
  const conv = lines.find((line) => line.kind === 'conversations')
  assert.equal(conv.count, 1)
  assert.equal(conv.conversations[0].id, 'c1')
  assert.equal(conv.conversations[0].ignoredField, undefined)
  const messageLines = lines.filter((line) => line.kind === 'messages')
  assert.equal(messageLines.length, 1, 'messages are only written once')
  assert.deepEqual(messageLines[0].messages.map((m) => m.id), ['m1', 'm2'])
  const event = lines.find((line) => line.kind === 'event')
  assert.equal(event.uri, 'OnJsonApiEvent_lol-game-client-chat_v1_party-messages')
  assert.equal(lines[0].kind, 'mark')
  fs.rmSync(dir, { recursive: true, force: true })
})

test('surrender probe caps oversized payloads and exposes probe subscriptions', () => {
  assert.equal(PROBE_SUBSCRIPTIONS.includes('OnJsonApiEvent_lol-game-client-chat_v2_in-session-notifications'), true)
  const big = compact({ body: 'x'.repeat(100) }, 20)
  assert.equal(typeof big, 'string')
  assert.equal(big.endsWith('…(truncated)'), true)
  assert.deepEqual(compact({ a: 1 }, 20), { a: 1 })
  assert.notEqual(messageKey({ id: 'm1', timestamp: 't1', body: 'a' }), messageKey({ id: 'm1', timestamp: 't1', body: 'b' }))
})

test('in-game service polls conversations only in game when probe is enabled', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lb-probe-svc-'))
  const probeLogPath = path.join(dir, 'surrender-probe.log')
  const { createInGameService } = require('../electron/in-game-service')
  const settings = {
    defaultLoadCount: 50,
    champSelect: { overlayEnabled: true, floatExpanded: false, showTeammates: true, showEnemies: true, showSide: true, showItems: true, showCommonChampions: true },
    automation: { autoAccept: false, autoStartMatchmaking: false, autoReturnToLobby: false },
    autoPickBan: { enabled: false, mode: 'just-show', picks: {}, bans: [] },
  }
  let phase = 'Lobby'
  const calls = []
  const request = async (_conn, apiPath) => {
    calls.push(apiPath)
    if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: phase }
    if (apiPath === '/lol-chat/v1/conversations') return { status: 200, json: [] }
    if (apiPath === '/lol-champ-select/v1/session') return { status: 200, json: null }
    return { status: 200, json: {} }
  }
  const watch = { start() {}, stop() {}, setPhase() {} }
  const service = createInGameService({
    request,
    discover: async () => ({ port: 1, token: 't' }),
    settingsStore: { get: () => settings, save: () => settings },
    broadcast: () => {},
    watch,
    surrenderProbe: true,
    probeLogPath,
    now: () => Date.now(),
  })
  service.start()
  await service.tick()
  assert.equal(calls.includes('/lol-chat/v1/conversations'), false, 'no chat polling outside a match')
  phase = 'InProgress'
  await service.tick()
  assert.equal(calls.includes('/lol-chat/v1/conversations'), true, 'chat polling starts in game')
  service.stop()
  const lines = readLines(probeLogPath)
  assert.equal(lines.some((line) => line.kind === 'conversations'), true)
  assert.equal(lines.some((line) => line.kind === 'mark' && line.text === 'service-stop'), true)
  fs.rmSync(dir, { recursive: true, force: true })
})
