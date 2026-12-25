'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const {
  CAPSULE_PHASES,
  phaseLabel,
  isCapsulePhase,
  remainingSeconds,
  championLabel,
  pickBanSummary,
  buildCapsuleState,
} = require('../core/in-game/capsule')
const { createLcuWatch, DEFAULT_SUBSCRIPTIONS } = require('../core/in-game/lcu-watch')

test('capsule helpers label phases and count down from timer data', () => {
  assert.deepEqual(CAPSULE_PHASES, ['Lobby', 'Matchmaking', 'ReadyCheck', 'ChampSelect'])
  assert.equal(phaseLabel('ChampSelect'), '英雄选择')
  assert.equal(phaseLabel('InProgress'), '对局中')
  assert.equal(phaseLabel('WeirdPhase'), 'WeirdPhase')
  assert.equal(isCapsulePhase('ReadyCheck'), true)
  assert.equal(isCapsulePhase('InProgress'), true)
  assert.equal(remainingSeconds(null), 0)
  assert.equal(remainingSeconds({ adjustedTimeLeftInPhase: 12000, internalNowInEpochMs: 1000 }, 4000), 9)
  assert.equal(remainingSeconds({ adjustedTimeLeftInPhase: 1000, internalNowInEpochMs: 1000 }, 9000), 0)
  assert.equal(championLabel(103, { names: { 103: '阿狸' } }), '阿狸')
  assert.equal(championLabel(0, null), '')
})

test('capsule state reflects lobby automation and pick/ban summary', () => {
  const settings = {
    automation: { autoAccept: true, autoStartMatchmaking: true },
    autoPickBan: {
      enabled: true,
      mode: 'show-and-lock-in',
      picks: { mid: [103, 777], jungle: [120] },
      bans: [122, 35],
    },
  }
  const names = { names: { 103: '阿狸', 777: '永恩', 120: '赫卡里姆', 122: '诺克萨斯之手', 35: '恶魔小丑' } }
  const summary = pickBanSummary(settings, names)
  assert.equal(summary.enabled, true)
  assert.equal(summary.modeLabel, '展示并锁定')
  assert.deepEqual(summary.picks, [
    { role: 'jungle', roleLabel: '打野', champions: ['赫卡里姆'] },
    { role: 'mid', roleLabel: '中路', champions: ['阿狸', '永恩'] },
  ])
  assert.deepEqual(summary.bans, ['诺克萨斯之手', '恶魔小丑'])

  const lobbyState = buildCapsuleState({
    phase: 'Lobby',
    connected: true,
    lobby: { isLeader: true, canStartActivity: true },
    searching: false,
    settings,
    now: 1000,
  })
  assert.equal(lobbyState.visible, true)
  assert.equal(lobbyState.phaseLabel, '大厅')
  assert.equal(lobbyState.autoAccept.enabled, true)
  assert.equal(lobbyState.autoStart.enabled, true)
  assert.equal(lobbyState.autoStart.leader, true)
  assert.equal(lobbyState.autoStart.canStart, true)
  assert.equal(lobbyState.countdownSec, 0)

  const readyState = buildCapsuleState({
    phase: 'ReadyCheck',
    connected: true,
    readyCheck: { state: 'InProgress', playerResponse: 'None' },
    settings,
    now: 1000,
  })
  assert.equal(readyState.readyCheckPending, true)
  assert.equal(readyState.autoAccept.pending, true)

  const selectState = buildCapsuleState({
    phase: 'ChampSelect',
    connected: true,
    timer: { adjustedTimeLeftInPhase: 20000, internalNowInEpochMs: 1000 },
    sideLabel: '蓝色方（左下侧）',
    settings,
    names,
    now: 5000,
  })
  assert.equal(selectState.countdownSec, 16)
  assert.equal(selectState.sideLabel, '蓝色方（左下侧）')
  assert.equal(selectState.pickBan.picks.length, 2)

  const inGame = buildCapsuleState({ phase: 'InProgress', connected: true, settings, now: 1000 })
  assert.equal(inGame.visible, true)
  assert.equal(inGame.phaseLabel, '对局中')
  const inGameOff = buildCapsuleState({ phase: 'InProgress', connected: true, settings: { ...settings, champSelect: { ...settings.champSelect, inGameCapsule: false } }, now: 1000 })
  assert.equal(inGameOff.visible, false)
  assert.equal(buildCapsuleState({ phase: 'Lobby', connected: false, settings }).visible, false)
})

function createTimers() {
  let id = 0
  const timeouts = new Map()
  const intervals = new Map()
  return {
    timeouts,
    intervals,
    setTimeout(fn, ms) {
      id += 1
      timeouts.set(id, { fn, ms })
      return id
    },
    clearTimeout(timerId) { timeouts.delete(timerId) },
    setInterval(fn, ms) {
      id += 1
      intervals.set(id, { fn, ms })
      return id
    },
    clearInterval(timerId) { intervals.delete(timerId) },
    runTimeouts() {
      for (const [key, entry] of [...timeouts]) {
        timeouts.delete(key)
        entry.fn()
      }
    },
    runIntervals() {
      for (const entry of [...intervals.values()]) entry.fn()
    },
  }
}

function createFakeSocket() {
  const ws = new EventEmitter()
  ws.sent = []
  ws.closed = false
  ws.send = (data) => ws.sent.push(data)
  ws.close = () => {
    if (ws.closed) return
    ws.closed = true
    ws.emit('close')
  }
  return ws
}

const flush = () => new Promise((resolve) => setImmediate(resolve))

test('lcu watch subscribes once connected, forwards events and phase changes, and stops cleanly', async () => {
  const timers = createTimers()
  const sockets = []
  const events = []
  const phases = []
  const fallbacks = []
  let connectedCount = 0
  const watch = createLcuWatch({
    discover: async () => ({ port: 1234, token: 'tok' }),
    request: async () => ({ status: 200, json: 'Lobby' }),
    createSocket: () => {
      const ws = createFakeSocket()
      sockets.push(ws)
      return ws
    },
    subscriptions: ['OnJsonApiEvent_lol-gameflow_v1_gameflow-phase'],
    timers,
    fallbackMs: 4000,
    reconnectMs: 5000,
    onEvent: (uri, data) => events.push({ uri, data }),
    onPhase: (phase) => phases.push(phase),
    onFallback: () => fallbacks.push(Date.now()),
    onConnected: () => { connectedCount += 1 },
  })
  watch.start()
  await flush()
  assert.equal(sockets.length, 1)
  const ws = sockets[0]
  ws.emit('open')
  await flush()
  assert.equal(connectedCount, 1)
  assert.equal(watch.connected, true)
  assert.deepEqual(ws.sent.map((s) => JSON.parse(s)), [[5, 'OnJsonApiEvent_lol-gameflow_v1_gameflow-phase']])
  assert.equal(watch.phase, 'Lobby')
  assert.deepEqual(phases, ['Lobby'])

  ws.emit('message', Buffer.from(JSON.stringify([8, '/lol-gameflow/v1/gameflow-phase', { uri: '/lol-gameflow/v1/gameflow-phase', data: 'ChampSelect' }])))
  assert.equal(watch.phase, 'ChampSelect')
  assert.deepEqual(phases, ['Lobby', 'ChampSelect'])
  assert.equal(events.length, 1)
  assert.equal(events[0].data, 'ChampSelect')

  ws.emit('message', Buffer.from(JSON.stringify([8, '/lol-champ-select/v1/session', { uri: '/lol-champ-select/v1/session', data: { timer: { adjustedTimeLeftInPhase: 1000 } } }])))
  assert.equal(events.length, 2)
  ws.emit('message', 'not-json')
  ws.emit('message', Buffer.from(JSON.stringify([8, '/ignored', null])))
  assert.equal(events.length, 2)

  timers.runIntervals()
  assert.equal(fallbacks.length, 1)
  watch.setPhase('InProgress')
  timers.runIntervals()
  assert.equal(fallbacks.length, 1, 'fallback is skipped outside relevant phases')

  watch.stop()
  assert.equal(watch.connected, false)
  assert.equal(timers.intervals.size, 0)
  assert.equal(ws.closed, true)
})

test('lcu watch schedules reconnect when discovery fails and clears timer on stop', async () => {
  const timers = createTimers()
  let attempts = 0
  const watch = createLcuWatch({
    discover: async () => {
      attempts += 1
      throw new Error('client offline')
    },
    timers,
    reconnectMs: 5000,
  })
  watch.start()
  await flush()
  assert.equal(attempts, 1)
  assert.equal(timers.timeouts.size, 1)
  assert.equal([...timers.timeouts.values()][0].ms, 5000)
  watch.stop()
  assert.equal(timers.timeouts.size, 0)
  assert.equal(timers.intervals.size, 0)
})

test('lcu watch reconnects after socket close and removes reconnect timer when stopped', async () => {
  const timers = createTimers()
  const sockets = []
  const watch = createLcuWatch({
    discover: async () => ({ port: 1, token: 't' }),
    request: async () => ({ status: 200, json: 'Lobby' }),
    createSocket: () => {
      const ws = createFakeSocket()
      sockets.push(ws)
      return ws
    },
    timers,
    reconnectMs: 5000,
  })
  watch.start()
  await flush()
  sockets[0].emit('open')
  await flush()
  sockets[0].emit('error', new Error('reset'))
  assert.equal(timers.timeouts.size, 1)
  assert.equal(watch.connected, false)
  timers.runTimeouts()
  await flush()
  assert.equal(sockets.length, 2)
  watch.stop()
  assert.equal(timers.timeouts.size, 0)
  assert.equal(DEFAULT_SUBSCRIPTIONS.length, 6)
})

test('in-game service：手动拒绝后暂停自动开始匹配（开关不变），下次开始匹配后恢复', async () => {
  const { createInGameService } = require('../electron/in-game-service')
  const autoStartPause = require('../core/in-game/auto-start-pause')
  autoStartPause.resetAutoStartPause()
  const settings = {
    defaultLoadCount: 50,
    champSelect: { overlayEnabled: false },
    automation: { autoAccept: true, autoStartMatchmaking: true, autoReturnToLobby: false },
    autoPickBan: { enabled: false },
  }
  const settingsStore = { get: () => settings, save: (patch) => { Object.assign(settings, patch || {}); return settings } }
  let phase = 'Lobby'
  let now = 1000
  let readyCheck = { state: 'InProgress', playerResponse: 'None' }
  const calls = []
  const notices = []
  const request = async (_conn, apiPath, opts = {}) => {
    calls.push(`${opts.method || 'GET'} ${apiPath}`)
    if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: phase }
    if (apiPath === '/lol-matchmaking/v1/ready-check') return { status: 200, json: readyCheck }
    if (apiPath === '/lol-matchmaking/v1/ready-check/accept') return { status: 204, json: {} }
    if (apiPath === '/lol-lobby/v2/lobby') return { status: 200, json: { partyId: 'p1', isLeader: true, canStartActivity: true } }
    if (apiPath === '/lol-lobby/v2/lobby/matchmaking/search/state') return { status: 200, json: 'Invalid' }
    if (apiPath === '/lol-lobby/v2/lobby/matchmaking/search') return { status: 201, json: {} }
    return { status: 404, json: null }
  }
  const service = createInGameService({
    request,
    discover: async () => ({ port: 1, token: 't' }),
    settingsStore,
    broadcast: (channel, payload) => notices.push({ channel, payload }),
    floatWindow: { show() {}, hide() {}, sendState() {}, sendPanel() {} },
    now: () => now,
    watch: { start() {}, stop() {}, setPhase() {} },
  })
  service.start()
  await new Promise((resolve) => setTimeout(resolve, 30))
  await service.tick()
  // 匹配成功，自己手动拒绝
  phase = 'ReadyCheck'
  readyCheck = { state: 'InProgress', playerResponse: 'Declined', declinerIds: [1] }
  await service.tick()
  assert.equal(autoStartPause.isAutoStartPaused(), true, '手动拒绝后进入临时暂停')
  assert.ok(notices.some((n) => n.channel === 'ingame:notice' && n.payload && n.payload.type === 'auto-start-paused'), '提示手动拒绝、临时停止')
  assert.equal(settings.automation.autoStartMatchmaking, true, '自动开始匹配开关保持不变')
  // 回到大厅，过了延迟也不再自动开始匹配
  phase = 'Lobby'
  now += 5000
  await service.tick()
  now += 5000
  await service.tick()
  assert.equal(calls.filter((c) => c === 'POST /lol-lobby/v2/lobby/matchmaking/search').length, 0, '临时暂停期间不自动开始匹配')
  // 自己重新开始匹配 → 清掉暂停
  phase = 'Matchmaking'
  readyCheck = { state: 'InProgress', playerResponse: 'None' }
  await service.tick()
  assert.equal(autoStartPause.isAutoStartPaused(), false, '重新开始匹配后恢复自动匹配')
  // 匹配中取消回到大厅：暂停自动开始，不会刚退出就被重新排上
  phase = 'Lobby'
  await service.tick()
  assert.equal(autoStartPause.isAutoStartPaused(), true, '取消匹配回到大厅后暂停自动开始匹配')
  assert.equal(autoStartPause.getAutoStartPause().reason, 'cancelled')
  now += 5000
  await service.tick()
  assert.equal(calls.filter((c) => c === 'POST /lol-lobby/v2/lobby/matchmaking/search').length, 0, '取消匹配后不自动重新开始匹配')
  // 手动开始匹配（queue:start 会清掉暂停）后回到大厅，仍按自动开始匹配处理
  autoStartPause.clearAutoStartPause()
  phase = 'Matchmaking'
  await service.tick()
  phase = 'Lobby'
  await service.tick()
  autoStartPause.clearAutoStartPause()
  now += 5000
  await service.tick()
  assert.equal(calls.filter((c) => c === 'POST /lol-lobby/v2/lobby/matchmaking/search').length, 1, '恢复后回到大厅会自动开始匹配')
  service.stop()
  autoStartPause.resetAutoStartPause()
})

test('in-game service：关闭匹配音乐后匹配中静音客户端，离开匹配自动恢复', async () => {
  const { createInGameService } = require('../electron/in-game-service')
  const autoStartPause = require('../core/in-game/auto-start-pause')
  autoStartPause.resetAutoStartPause()
  const settings = {
    defaultLoadCount: 50,
    champSelect: { overlayEnabled: false },
    automation: { autoAccept: true, autoStartMatchmaking: false, queueMusic: false },
    autoPickBan: { enabled: false },
  }
  const settingsStore = { get: () => settings, save: (patch) => { Object.assign(settings, patch || {}); return settings } }
  let phase = 'Lobby'
  let soundEnabled = true
  const audioPatches = []
  const request = async (_conn, apiPath, opts = {}) => {
    if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: phase }
    if (apiPath === '/lol-matchmaking/v1/ready-check') return { status: 404, json: null }
    if (apiPath === '/lol-lobby/v2/lobby') return { status: 200, json: { partyId: 'p1', isLeader: true, canStartActivity: true } }
    if (apiPath === '/lol-lobby/v2/lobby/matchmaking/search/state') return { status: 200, json: 'Invalid' }
    if (apiPath === '/lol-settings/v1/local/lol-audio') {
      if (opts.method === 'PATCH') {
        soundEnabled = !!(opts.body && opts.body.data && opts.body.data.masterSoundEnabled)
        audioPatches.push(soundEnabled)
        return { status: 204, json: null }
      }
      return { status: 200, json: { data: { masterSoundEnabled: soundEnabled }, schemaVersion: 5 } }
    }
    return { status: 404, json: null }
  }
  const service = createInGameService({
    request,
    discover: async () => ({ port: 1, token: 't' }),
    settingsStore,
    broadcast: () => {},
    floatWindow: { show() {}, hide() {}, sendState() {}, sendPanel() {} },
    now: () => 1000,
    watch: { start() {}, stop() {}, setPhase() {} },
  })
  service.start()
  await new Promise((resolve) => setTimeout(resolve, 30))
  await service.tick()
  assert.equal(audioPatches.length, 0, '大厅不动客户端声音')
  phase = 'Matchmaking'
  await service.tick()
  assert.equal(soundEnabled, false, '匹配中静音客户端')
  await service.tick()
  assert.equal(audioPatches.length, 1, '已静音后不重复请求')
  phase = 'ReadyCheck'
  await service.tick()
  assert.equal(soundEnabled, true, '离开匹配后恢复客户端声音')
  phase = 'Matchmaking'
  await service.tick()
  assert.equal(soundEnabled, false, '再次匹配重新静音')
  service.stop()
  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.equal(soundEnabled, true, '停止服务时恢复客户端声音')
  autoStartPause.resetAutoStartPause()
})

test('in-game service drives the capsule from LCU events and dedupes pushes', async () => {
  const { createInGameService } = require('../electron/in-game-service')
  const settings = {
    defaultLoadCount: 50,
    champSelect: { overlayEnabled: true, floatExpanded: false, showTeammates: true, showEnemies: true, showSide: true, showItems: true, showCommonChampions: true },
    automation: { autoAccept: true, autoStartMatchmaking: true, autoReturnToLobby: false },
    autoPickBan: { enabled: false, mode: 'just-show', picks: {}, bans: [] },
  }
  const settingsStore = {
    get: () => settings,
    save: (patch) => {
      for (const [key, value] of Object.entries(patch || {})) {
        if (value && typeof value === 'object') settings[key] = { ...settings[key], ...value }
        else settings[key] = value
      }
      return settings
    },
  }
  let phase = 'Lobby'
  let now = 1000
  const calls = []
  let session = null
  const request = async (_conn, apiPath, opts = {}) => {
    calls.push(`${opts.method || 'GET'} ${apiPath}`)
    if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: phase }
    if (apiPath === '/lol-matchmaking/v1/ready-check') return { status: 200, json: { state: 'InProgress', playerResponse: 'None' } }
    if (apiPath === '/lol-matchmaking/v1/ready-check/accept') return { status: 204, json: {} }
    if (apiPath === '/lol-lobby/v2/lobby') return { status: 200, json: { partyId: 'p1', isLeader: true, canStartActivity: true } }
    if (apiPath === '/lol-lobby/v2/lobby/matchmaking/search/state') return { status: 200, json: 'Invalid' }
    if (apiPath === '/lol-lobby/v2/lobby/matchmaking/search') return { status: 201, json: {} }
    if (apiPath === '/lol-champ-select/v1/session') return { status: 200, json: session }
    if (apiPath === '/lol-gameflow/v1/session') return { status: 200, json: { phase, gameData: { queue: { id: 420 }, gameMode: 'CLASSIC' } } }
    return { status: 404, json: null }
  }
  const floatWindow = {
    shown: [],
    hidden: 0,
    states: [],
    panels: [],
    show(state) { this.shown.push(state) },
    hide() { this.hidden += 1 },
    sendState(state) { this.states.push(state) },
    sendPanel(panel) { this.panels.push(panel) },
  }
  const notices = []
  let watchStopped = false
  const watch = { start() {}, stop() { watchStopped = true }, setPhase() {} }
  const service = createInGameService({
    request,
    discover: async () => ({ port: 1, token: 't' }),
    settingsStore,
    broadcast: (channel, payload) => notices.push({ channel, payload }),
    floatWindow,
    now: () => now,
    watch,
  })
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  service.start()
  await delay(40)
  assert.equal(calls.includes('POST /lol-matchmaking/v1/ready-check/accept'), true)
  assert.equal(floatWindow.shown.length >= 1, true)
  assert.equal(floatWindow.states.length, 1)
  const lobbyState = floatWindow.states[0]
  assert.equal(lobbyState.phaseLabel, '大厅')
  assert.equal(lobbyState.autoAccept.enabled, true)
  assert.equal(lobbyState.autoStart.leader, true)
  assert.equal(lobbyState.visible, true)

  await service.tick()
  await service.tick()
  assert.equal(floatWindow.states.length, 1, 'identical capsule payloads are not pushed again')
  assert.equal(calls.filter((c) => c === 'POST /lol-lobby/v2/lobby/matchmaking/search').length, 0, 'auto start waits 1.5s after entering lobby')

  now += 2000
  await service.tick()
  assert.equal(calls.filter((c) => c === 'POST /lol-lobby/v2/lobby/matchmaking/search').length, 1)
  assert.equal(floatWindow.states.length, 2)
  assert.equal(floatWindow.states[1].autoStart.searching, true)

  phase = 'InProgress'
  await service.tick()
  const gameState = floatWindow.states[floatWindow.states.length - 1]
  assert.equal(gameState.visible, true, '进入对局后胶囊继续保留')
  assert.equal(gameState.phaseLabel, '对局中')

  service.stop()
  assert.equal(watchStopped, true)
})
