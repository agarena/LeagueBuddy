'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createClipTriggerDetector } = require('../core/in-game/clip-trigger')
const { normalizeSettings } = require('../core/app-settings')
const {
  clipFileName,
  formatClipStamp,
  normalizeClipDuration,
  createClipService,
} = require('../electron/clip-service')
const { createInGameService } = require('../electron/in-game-service')

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function mkPlayer(patch = {}) {
  return {
    puuid: 'self',
    team: 'ORDER',
    riotId: 'Self#0001',
    riotIdGameName: 'Self',
    summonerName: 'Self#0001',
    championName: 'Ahri',
    rawChampionName: 'game_character_displayname_Ahri',
    position: 'MIDDLE',
    isDead: false,
    respawnTimer: 0,
    level: 10,
    scores: { kills: 0, deaths: 0, assists: 0, creepScore: 0 },
    ...patch,
  }
}

function makeRaw({ time = 100, selfDead = false, events = [], extraPlayers = [] }) {
  return {
    gameData: { gameTime: time, mapName: 'Map11', gameMode: 'CLASSIC' },
    activePlayer: { summonerName: 'Self#0001', riotId: 'Self#0001', championName: 'Ahri' },
    allPlayers: [
      mkPlayer({ isDead: selfDead, respawnTimer: selfDead ? 12 : 0 }),
      mkPlayer({ puuid: 'enemy-1', team: 'CHAOS', riotId: 'Enemy#0002', riotIdGameName: 'Enemy', summonerName: 'Enemy#0002', championName: 'Garen', rawChampionName: 'game_character_displayname_Garen' }),
      ...extraPlayers,
    ],
    events: { Events: events, events },
  }
}

function multikill(id, time, killer, streak) {
  return { EventID: id, EventName: 'Multikill', EventTime: time, KillerName: killer, KillStreak: streak }
}

test('紧急录制文件命名与时长规范化', () => {
  const at = new Date(2026, 11, 23, 15, 4, 5).getTime()
  assert.equal(formatClipStamp(at), '20261223-150405')
  assert.equal(clipFileName('pentakill', at), 'LeagueBuddy-五杀-20261223-150405.webm')
  assert.equal(clipFileName('death', at), 'LeagueBuddy-阵亡-20261223-150405.webm')
  assert.equal(clipFileName('unknown', at), 'LeagueBuddy-紧急-20261223-150405.webm')
  assert.equal(normalizeClipDuration(undefined), 20)
  assert.equal(normalizeClipDuration(1), 5)
  assert.equal(normalizeClipDuration(999), 120)
  assert.equal(normalizeClipDuration(30), 30)

  const def = normalizeSettings({})
  assert.deepEqual(def.clipRecorder, { enabled: false, onPentakill: true, onDeath: true, durationSec: 20 })
  const custom = normalizeSettings({ clipRecorder: { enabled: true, onDeath: false, durationSec: 999 } })
  assert.equal(custom.clipRecorder.enabled, true)
  assert.equal(custom.clipRecorder.onPentakill, true)
  assert.equal(custom.clipRecorder.onDeath, false)
  assert.equal(custom.clipRecorder.durationSec, 120)
})

test('触发器：自己五杀与自己阵亡各触发一次，敌方五杀/连杀不足 5/首帧阵亡不触发', () => {
  const detector = createClipTriggerDetector()
  // 首帧自己已阵亡：只做基准
  assert.deepEqual(detector.update(makeRaw({ time: 100, selfDead: true })), [])
  // 复活
  assert.deepEqual(detector.update(makeRaw({ time: 110 })), [])
  // 敌方五杀、自己四杀都不触发
  let triggers = detector.update(makeRaw({
    time: 120,
    events: [multikill(1, 119, 'Enemy#0002', 5), multikill(2, 119, 'Self#0001', 4)],
  }))
  assert.deepEqual(triggers, [])
  // 自己五杀触发
  triggers = detector.update(makeRaw({ time: 130, events: [multikill(3, 129, 'Self#0001', 5)] }))
  assert.equal(triggers.length, 1)
  assert.equal(triggers[0].reason, 'pentakill')
  assert.equal(triggers[0].gameTime, 129)
  // 同一事件不重复触发
  assert.deepEqual(detector.update(makeRaw({ time: 131, events: [multikill(3, 129, 'Self#0001', 5)] })), [])
  // PentaKill 变体 + 名字按 gameName 匹配（无标签）
  triggers = detector.update(makeRaw({ time: 132, events: [{ EventID: 4, EventName: 'PentaKill', EventTime: 132, KillerName: 'Self' }] }))
  assert.equal(triggers.length, 1)
  assert.equal(triggers[0].reason, 'pentakill')
  // 自己阵亡触发一次，持续阵亡不重复
  triggers = detector.update(makeRaw({ time: 140, selfDead: true }))
  assert.equal(triggers.length, 1)
  assert.equal(triggers[0].reason, 'death')
  assert.deepEqual(detector.update(makeRaw({ time: 141, selfDead: true })), [])
  // 复活后再阵亡再次触发
  assert.deepEqual(detector.update(makeRaw({ time: 150, selfDead: false })), [])
  triggers = detector.update(makeRaw({ time: 160, selfDead: true }))
  assert.equal(triggers.length, 1)
  assert.equal(triggers[0].reason, 'death')
  // 新一局（时间倒退）清空，首帧不误报
  assert.deepEqual(detector.update(makeRaw({ time: 10, selfDead: true })), [])
  assert.equal(detector.getState().initialized, true)
})

function fakeTimers() {
  const list = []
  return {
    list,
    timers: {
      setTimeout(fn, ms) {
        const entry = { fn, ms, cleared: false }
        list.push(entry)
        return entry
      },
      clearTimeout(entry) {
        if (entry) entry.cleared = true
      },
    },
    active() {
      return list.filter((entry) => !entry.cleared && !entry.fired)
    },
    fire(entry) {
      entry.fired = true
      entry.fn()
    },
  }
}

test('片段服务：触发录制、延长录制、收到数据后落盘并广播', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lb-clip-'))
  try {
    const logs = []
    const ft = fakeTimers()
    const fixedAt = new Date(2026, 11, 23, 15, 4, 5).getTime()
    const service = createClipService({
      clipsDir: dir,
      broadcast: (channel, payload) => logs.push({ channel, payload }),
      now: () => fixedAt,
      timers: ft.timers,
    })
    const first = service.requestClip({ reason: 'pentakill', durationSec: 20, gameTime: 600 })
    assert.equal(first.ok, true)
    assert.equal(service.getState().recording.reason, 'pentakill')
    const starts = logs.filter((item) => item.channel === 'clip:record:start')
    assert.equal(starts.length, 1)
    assert.equal(starts[0].payload.durationSec, 20)
    assert.equal(starts[0].payload.label, '五杀')
    assert.equal(ft.active().length, 1)
    assert.equal(ft.active()[0].ms, 20000)

    // 录制中再次触发：延长本次录制（新时长从最新触发重新计）
    const second = service.requestClip({ reason: 'death', durationSec: 15, gameTime: 610 })
    assert.equal(second.extended, true)
    assert.equal(ft.list.filter((entry) => entry.cleared).length, 1)
    assert.equal(ft.active().length, 1)
    assert.equal(ft.active()[0].ms, 15000)
    assert.equal(service.getState().recording.reason, 'death')

    // 时长到点：通知渲染端停止，并启动保存超时
    ft.fire(ft.active()[0])
    const stops = logs.filter((item) => item.channel === 'clip:record:stop')
    assert.equal(stops.length, 1)
    assert.equal(stops[0].payload.reason, 'death')
    assert.equal(ft.active().length, 1)
    assert.equal(ft.active()[0].ms, 15000)

    // 渲染端回传片段数据
    const result = service.saveClip({ buffer: Uint8Array.from([1, 2, 3, 4]), reason: 'death', at: fixedAt })
    assert.equal(result.ok, true)
    assert.equal(result.fileName, 'LeagueBuddy-阵亡-20261223-150405.webm')
    assert.equal(result.size, 4)
    assert.deepEqual([...fs.readFileSync(result.path)], [1, 2, 3, 4])
    assert.equal(service.getState().recording, null)
    assert.equal(service.getState().lastSaved.fileName, result.fileName)
    assert.ok(logs.some((item) => item.channel === 'clip:saved' && item.payload.fileName === result.fileName))
    assert.ok(logs.some((item) => item.channel === 'ingame:notice' && item.payload.type === 'clip' && /已保存阵亡片段/.test(item.payload.text)))

    // 同一秒再次保存：自动加后缀不覆盖
    const again = service.saveClip({ buffer: Buffer.from([9]), reason: 'death', at: fixedAt })
    assert.equal(again.ok, true)
    assert.equal(again.fileName, 'LeagueBuddy-阵亡-20261223-150405-2.webm')

    // 列表能看到保存的片段
    const listed = service.listClips()
    assert.equal(listed.clipsDir, dir)
    assert.equal(listed.items.length, 2)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('片段服务：空内容/渲染端失败给出失败广播并复位状态', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lb-clip-fail-'))
  try {
    const logs = []
    const ft = fakeTimers()
    const service = createClipService({
      clipsDir: dir,
      broadcast: (channel, payload) => logs.push({ channel, payload }),
      timers: ft.timers,
    })
    service.requestClip({ reason: 'death', durationSec: 10 })
    const empty = service.saveClip({ buffer: new Uint8Array(0), reason: 'death' })
    assert.equal(empty.ok, false)
    assert.equal(service.getState().recording, null)
    assert.ok(logs.some((item) => item.channel === 'clip:failed'))

    service.requestClip({ reason: 'pentakill', durationSec: 10 })
    const failed = service.handleFailed({ error: '当前环境不支持屏幕录制', reason: 'pentakill' })
    assert.equal(failed.ok, false)
    assert.equal(service.getState().recording, null)
    assert.ok(logs.some((item) => item.channel === 'ingame:notice' && item.payload.ok === false && /紧急录制失败/.test(item.payload.text)))

    // 停止后一直没收到数据：超时复位
    service.requestClip({ reason: 'death', durationSec: 5 })
    ft.fire(ft.active()[0])
    ft.fire(ft.active()[0])
    assert.equal(service.getState().recording, null)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

function buildClipService({ clipRecorder, liveRef, clipCalls }) {
  const settings = {
    defaultLoadCount: 50,
    champSelect: { overlayEnabled: true, floatExpanded: false, showTeammates: true, showEnemies: true, showSide: true, showItems: true, showCommonChampions: true, inGameCapsule: true, suggestButton: true },
    automation: { autoAccept: false, autoStartMatchmaking: false, autoReturnToLobby: false },
    autoPickBan: { enabled: false, mode: 'just-show', picks: {}, bans: [] },
    clipRecorder,
  }
  const settingsStore = { get: () => settings, save: () => settings }
  const flowSession = {
    phase: 'InProgress',
    gameData: {
      gameId: 1,
      queue: { id: 420, gameMode: 'CLASSIC' },
      gameMode: 'CLASSIC',
      teamOne: [{ puuid: 'self', championId: 103, team: 100 }],
      teamTwo: [{ puuid: 'enemy-1', championId: 86, team: 200 }],
      playerChampionSelections: [],
    },
  }
  const request = async (_conn, apiPath) => {
    if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: 'InProgress' }
    if (apiPath === '/lol-gameflow/v1/session') return { status: 200, json: flowSession }
    if (apiPath.startsWith('/lol-summoner/v2/summoners/puuid/')) return { status: 200, json: { gameName: '玩家', tagLine: '0001', summonerLevel: 100 } }
    if (apiPath.startsWith('/lol-ranked/v1/ranked-stats/')) return { status: 200, json: { queueMap: {} } }
    return { status: 404, json: null }
  }
  return createInGameService({
    dataDir: null,
    request,
    discover: async () => ({ port: 1, token: 't', summoner: { puuid: 'self' } }),
    settingsStore,
    broadcast: () => {},
    chatService: null,
    clipService: { requestClip: (payload) => { clipCalls.push(payload); return { ok: true } } },
    fetchLiveGameData: async () => liveRef.raw,
    loadTeammateStore: async () => ({ store: { games: {}, participants: {} } }),
    watch: { start() {}, stop() {}, setPhase() {} },
    now: () => 1000000,
  })
}

test('主进程接入：对局轮询触发自己五杀与阵亡的录制请求，关闭时不触发', async () => {
  const liveRef = { raw: makeRaw({ time: 100 }) }
  const clipCalls = []
  const service = buildClipService({ clipRecorder: { enabled: true, onPentakill: true, onDeath: true, durationSec: 15 }, liveRef, clipCalls })
  service.start()
  await delay(80)
  assert.equal(clipCalls.length, 0, '首帧只建基准')

  liveRef.raw = makeRaw({ time: 110, selfDead: true, events: [multikill(1, 109, 'Self#0001', 5)] })
  await delay(1250)
  assert.equal(clipCalls.length, 2)
  assert.ok(clipCalls.some((call) => call.reason === 'pentakill' && call.durationSec === 15))
  assert.ok(clipCalls.some((call) => call.reason === 'death' && call.durationSec === 15))
  service.stop()

  const liveRef2 = { raw: makeRaw({ time: 100 }) }
  const clipCalls2 = []
  const service2 = buildClipService({ clipRecorder: { enabled: false, onPentakill: true, onDeath: true, durationSec: 15 }, liveRef: liveRef2, clipCalls: clipCalls2 })
  service2.start()
  await delay(80)
  liveRef2.raw = makeRaw({ time: 110, selfDead: true })
  await delay(1250)
  assert.equal(clipCalls2.length, 0)
  service2.stop()
})
