'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { EVENTS } = require('../core/ai/contracts')
const {
  createEventLog,
  createEventEmitter,
  DEFAULT_MAX_BYTES,
  MAX_KEEP_FILES,
} = require('../core/ai/event-log')
const { createClientService } = require('../electron/client-service')
const { createInGameService } = require('../electron/in-game-service')

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'lb-ai-events-'))
}

function cleanup(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true })
  } catch { /* ignore */ }
}

function readEvents(file) {
  try {
    return fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line))
  } catch {
    return []
  }
}

test('事件流水：信封字段齐全，type 来自契约 EVENTS', () => {
  const dir = tmpDir()
  try {
    const log = createEventLog({ dir, now: () => 1700000000000, source: 'test' })
    assert.equal(log.getFile(), path.join(dir, 'ai-events.jsonl'))
    assert.equal(log.getStats().maxBytes, DEFAULT_MAX_BYTES)
    assert.equal(log.getStats().maxBytes, 2 * 1024 * 1024)
    assert.equal(log.getStats().keepFiles, MAX_KEEP_FILES)
    const env = log.append('room.member_joined', { at: 1, puuid: 'p-1', name: '折月#7712' }, {
      source: 'client-service',
      gameId: 'g-1',
      severity: 'info',
      traceId: 'trace-1',
    })
    assert.ok(env)
    assert.deepEqual(Object.keys(env).sort(), ['facts', 'gameId', 'id', 'occurredAt', 'severity', 'source', 'traceId', 'type'])
    assert.equal(env.type, 'room.member_joined')
    assert.equal(env.occurredAt, 1700000000000)
    assert.equal(env.source, 'client-service')
    assert.equal(env.gameId, 'g-1')
    assert.equal(env.severity, 'info')
    assert.equal(env.traceId, 'trace-1')
    assert.ok(typeof env.id === 'string' && env.id.length > 0)
    assert.deepEqual(env.facts, { at: 1, puuid: 'p-1', name: '折月#7712' })
    const rows = readEvents(log.getFile())
    assert.equal(rows.length, 1)
    assert.deepEqual(rows[0], env)

    // 默认 meta：source 用构造参数，gameId/traceId 为空，severity 为 info
    const plain = log.append('lobby.matchmaking_started', { queueId: 420 })
    assert.ok(plain)
    assert.equal(plain.source, 'test')
    assert.equal(plain.gameId, null)
    assert.equal(plain.traceId, null)
    assert.equal(plain.severity, 'info')
    assert.notEqual(plain.id, env.id, '每条事件 id 唯一')

    // 契约 EVENTS 里的每个类型都能写入
    for (const item of EVENTS) {
      assert.ok(log.append(item.type, { ok: true }), `契约事件 ${item.type} 应能写入`)
    }
    assert.equal(log.getStats().lines, 2 + EVENTS.length)
    assert.equal(log.getStats().appended, 2 + EVENTS.length)
  } finally {
    cleanup(dir)
  }
})

test('事件流水：未知 type 忽略并计数，不抛错', () => {
  const dir = tmpDir()
  try {
    const log = createEventLog({ dir, now: () => 1234 })
    assert.equal(log.append('room.self_invented', { a: 1 }), null)
    assert.equal(log.append('', {}), null)
    assert.equal(log.append(null), null)
    assert.equal(log.append(undefined), null)
    const stats = log.getStats()
    assert.equal(stats.ignoredUnknownType, 4)
    assert.equal(stats.ignored, 4)
    assert.equal(stats.appended, 0)
    assert.equal(log.recent(10).length, 0)
    assert.ok(log.append('lobby.matchmaking_started', { queueId: 420 }))
    assert.equal(log.getStats().lines, 1)
  } finally {
    cleanup(dir)
  }
})

test('事件流水：按 maxBytes 滚动，最多保留 2 份', () => {
  const dir = tmpDir()
  try {
    const log = createEventLog({ dir, now: () => 5000, maxBytes: 1500, keepFiles: 5 })
    assert.equal(log.getStats().keepFiles, 2, 'keepFiles 上限为 2')
    for (let i = 0; i < 40; i += 1) {
      log.append('room.member_joined', { at: i, puuid: `p-${i}`, name: `玩家${i}#0001` })
    }
    const stats = log.getStats()
    assert.ok(stats.rolls > 0, '超过上限后应发生滚动')
    assert.equal(stats.appended, 40)
    assert.ok(fs.existsSync(log.getFile()))
    assert.ok(fs.existsSync(`${log.getFile()}.1`))
    assert.ok(fs.existsSync(`${log.getFile()}.2`))
    assert.equal(fs.existsSync(`${log.getFile()}.3`), false, '最多保留 2 份滚动文件')
    assert.ok(fs.statSync(log.getFile()).size <= 1500)
    const recent = log.recent(5)
    assert.equal(recent.length, 5)
    assert.deepEqual(recent.map((e) => e.facts.at), [35, 36, 37, 38, 39])
    const more = log.recent(100)
    assert.ok(more.length > 5, 'recent 应能读到滚动文件里的旧事件')
    assert.ok(more.length < 40, '旧滚动文件已被清理，不会保留全部 40 条')
    for (const env of more) assert.equal(env.type, 'room.member_joined')
    assert.equal(log.recent(0).length, 0)
  } finally {
    cleanup(dir)
  }
})

test('事件流水：recent 跳过坏行，clear 清空当前与滚动文件', () => {
  const dir = tmpDir()
  try {
    const log = createEventLog({ dir, now: () => 9000, maxBytes: 600 })
    log.append('connection.lcu_established', { port: 1 })
    fs.appendFileSync(log.getFile(), 'not json at all\n{"type":""}\n[1,2,3]\n{"foo":"bar"}\n', 'utf8')
    log.append('connection.lcu_lost', { reason: 'closed' })
    const rows = log.recent(10)
    assert.deepEqual(rows.map((r) => r.type), ['connection.lcu_established', 'connection.lcu_lost'])
    assert.equal(log.getStats().appended, 2)

    // 制造一次滚动后清空
    for (let i = 0; i < 10; i += 1) log.append('room.member_left', { at: i, puuid: `p-${i}` })
    assert.ok(fs.existsSync(`${log.getFile()}.1`))
    assert.ok(log.clear() >= 2)
    assert.equal(log.recent(10).length, 0)
    assert.equal(fs.existsSync(log.getFile()), false)
    assert.equal(fs.existsSync(`${log.getFile()}.1`), false)
    assert.equal(log.getStats().lines, 0)
  } finally {
    cleanup(dir)
  }
})

test('事件发射器：1 秒内相同 type+facts 只记一次，窗口过后可再记', () => {
  const dir = tmpDir()
  try {
    let now = 10000
    const log = createEventLog({ dir, now: () => now })
    const emitter = createEventEmitter({ eventLog: log, now: () => now })
    const facts = { at: now, puuid: 'p-1' }
    assert.ok(emitter.emit('room.member_joined', facts))
    assert.equal(emitter.emit('room.member_joined', { puuid: 'p-1', at: now }), null, '键顺序不同但事实相同也去重')
    assert.equal(log.recent(10).length, 1)
    now += 999
    assert.equal(emitter.emit('room.member_joined', facts), null, '1 秒内仍去重')
    now += 2
    assert.ok(emitter.emit('room.member_joined', facts), '超过 1 秒后可再次记录')
    assert.ok(emitter.emit('room.member_joined', { puuid: 'p-2' }), '事实不同立即记录')
    assert.ok(emitter.emit('lobby.matchmaking_started', { at: now }), '类型不同立即记录')
    assert.equal(emitter.getStats().emitted, 4)
    assert.equal(emitter.getStats().deduped, 2)
    assert.equal(log.recent(10).length, 4)

    // 未注入 eventLog 时静默跳过
    const noop = createEventEmitter({ now: () => now })
    assert.equal(noop.emit('room.member_joined', facts), null)
    assert.equal(noop.getStats().skipped, 1)
    assert.equal(noop.getStats().emitted, 0)

    // 未知类型：log 忽略并计数，发射器返回 null
    assert.equal(emitter.emit('room.not_in_contract', { at: now }), null)
    assert.equal(log.getStats().ignoredUnknownType, 1)
  } finally {
    cleanup(dir)
  }
})

test('事件流水：写入失败不抛错，统计错误次数', () => {
  const dir = tmpDir()
  try {
    const failingFs = Object.create(fs)
    failingFs.appendFileSync = () => {
      throw new Error('EACCES: disk full')
    }
    const log = createEventLog({ dir, fs: failingFs, now: () => 1 })
    assert.equal(log.append('room.member_joined', { at: 1 }), null)
    const stats = log.getStats()
    assert.equal(stats.writeErrors, 1)
    assert.equal(stats.appended, 0)
    assert.match(stats.lastError, /EACCES/)
  } finally {
    cleanup(dir)
  }
})

function makeLobby(members, partyId = 'party-1', queueId = 420) {
  return {
    partyId,
    lobbyId: partyId,
    gameConfig: { queueId, maxTeamSize: 5, isLeader: true },
    isLeader: true,
    canStartActivity: true,
    localMember: members.find((m) => m.isLeader) || members[0],
    members,
  }
}

const SELF_MEMBER = { summonerId: 100, puuid: 'p-self', gameName: '晚风不渡', tagLine: '0520', isLeader: true, ready: true }
const FRIEND_MEMBER = { summonerId: 200, puuid: 'p-2', gameName: '折月', tagLine: '7712', isLeader: false, ready: true }

function makeSession({ now, actions = [], selfChampionId = 0 }) {
  return {
    localPlayerCellId: 0,
    queueId: 420,
    gameMode: 'CLASSIC',
    chatRoomName: '',
    myTeam: [
      { cellId: 0, puuid: 'p-self', team: 1, championId: selfChampionId, championPickIntent: 0, assignedPosition: 'MIDDLE' },
      { cellId: 1, puuid: 'p-ally', team: 1, championId: 0 },
    ],
    theirTeam: [
      { cellId: 5, puuid: 'p-enemy', team: 2, championId: 0 },
    ],
    actions,
    timer: { phase: 'BAN_PICK', adjustedTimeLeftInPhase: 25000, totalTimeInPhase: 30000, internalNowInEpochMs: now },
  }
}

test('客户端服务：状态变化触发事件（连接/房间/匹配/确认对局/选人）', async () => {
  const dir = tmpDir()
  try {
    let now = 200000
    let connected = true
    let phase = 'Lobby'
    let lobbyRaw = makeLobby([SELF_MEMBER])
    let readyCheckRaw = null
    let session = null
    let gameflow = { phase: 'Lobby', gameData: { queue: { id: 420 }, gameMode: 'CLASSIC' } }

    const request = async (_conn, apiPath) => {
      if (apiPath === '/lol-summoner/v1/current-summoner') {
        return { status: 200, json: { summonerId: 100, puuid: 'p-self', gameName: '晚风不渡', tagLine: '0520', summonerLevel: 300, profileIconId: 1 } }
      }
      if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: phase }
      if (apiPath === '/lol-gameflow/v1/session') return { status: 200, json: gameflow }
      if (apiPath === '/lol-lobby/v2/lobby') return lobbyRaw ? { status: 200, json: lobbyRaw } : { status: 404, json: null }
      if (apiPath === '/lol-lobby/v2/lobby/matchmaking/search/state') return { status: 200, json: 'Invalid' }
      if (apiPath === '/lol-matchmaking/v1/ready-check') return readyCheckRaw ? { status: 200, json: readyCheckRaw } : { status: 404, json: null }
      if (apiPath === '/lol-champ-select/v1/session') return session ? { status: 200, json: session } : { status: 404, json: null }
      if (apiPath === '/lol-chat/v1/friends') return { status: 200, json: [] }
      return { status: 404, json: null }
    }

    const log = createEventLog({ dir, now: () => now })
    const service = createClientService({
      request,
      discover: async () => (connected ? { port: 5123, token: 't', source: 'lockfile' } : null),
      broadcast: () => {},
      now: () => now,
      watch: false,
      eventLog: log,
    })
    service.start()

    // 1. 连接建立
    await service.tick()
    // 2. 有新成员进房
    now += 2000
    lobbyRaw = makeLobby([SELF_MEMBER, FRIEND_MEMBER])
    await service.tick()
    // 3. 成员离开
    now += 2000
    lobbyRaw = makeLobby([SELF_MEMBER])
    await service.tick()
    // 4. 开始匹配
    now += 2000
    phase = 'Matchmaking'
    await service.tick()
    // 5. 确认对局弹窗出现
    now += 2000
    phase = 'ReadyCheck'
    readyCheckRaw = { id: 'rc-1', state: 'InProgress', playerResponse: 'None', timer: 10, declinerIds: [] }
    await service.tick()
    // 6. 本人接受
    now += 2000
    readyCheckRaw = { id: 'rc-1', state: 'InProgress', playerResponse: 'Accepted', timer: 8, declinerIds: [], acceptedCount: 3 }
    await service.tick()
    // 7. 回到大厅（原因 other）
    now += 2000
    phase = 'Lobby'
    await service.tick()
    // 8. 再次开始匹配
    now += 2000
    phase = 'Matchmaking'
    await service.tick()
    // 9. 取消匹配
    now += 2000
    phase = 'Lobby'
    await service.tick()
    // 10. 再次开始匹配
    now += 2000
    phase = 'Matchmaking'
    await service.tick()
    // 11. 确认对局被队友拒绝
    now += 2000
    lobbyRaw = makeLobby([SELF_MEMBER, FRIEND_MEMBER])
    phase = 'ReadyCheck'
    readyCheckRaw = { id: 'rc-2', state: 'InProgress', playerResponse: 'None', timer: 10, declinerIds: [200] }
    await service.tick()
    // 12. 拒绝后回到大厅
    now += 2000
    phase = 'Lobby'
    await service.tick()
    // 13. 进入选人
    now += 2000
    phase = 'ChampSelect'
    gameflow = { phase: 'ChampSelect', gameData: { queue: { id: 420 }, gameMode: 'CLASSIC' } }
    session = makeSession({ now })
    await service.tick()
    // 14. 轮到自己选人
    now += 2000
    session = makeSession({ now, actions: [{ id: 5, actorCellId: 0, type: 'pick', championId: 0, isInProgress: true, completed: false }] })
    await service.tick()
    // 15. 锁定英雄
    now += 2000
    session = makeSession({
      now,
      selfChampionId: 103,
      actions: [{ id: 5, actorCellId: 0, type: 'pick', championId: 103, isInProgress: false, completed: true }],
    })
    await service.tick()
    // 16. 连接断开
    now += 2000
    connected = false
    await service.tick()
    service.stop()

    const events = log.recent(200)
    assert.deepEqual(events.map((e) => e.type), [
      'connection.lcu_established',
      'room.member_joined',
      'room.member_left',
      'lobby.matchmaking_started',
      'lobby.ready_check_shown',
      'lobby.ready_check_accepted',
      'lobby.returned_to_lobby',
      'lobby.matchmaking_started',
      'lobby.matchmaking_cancelled',
      'lobby.returned_to_lobby',
      'lobby.matchmaking_started',
      'room.member_joined',
      'lobby.ready_check_shown',
      'lobby.ready_check_declined',
      'lobby.returned_to_lobby',
      'champSelect.started',
      'champSelect.my_turn',
      'champSelect.champion_locked',
      'connection.lcu_lost',
    ])
    for (const event of events) {
      assert.equal(event.source, 'client-service')
      assert.ok(typeof event.id === 'string' && event.id)
      assert.ok(event.occurredAt >= 200000)
    }

    const established = events[0].facts
    assert.equal(established.port, 5123)
    assert.equal(established.source, 'lockfile')
    assert.equal(established.summonerName, '晚风不渡')
    assert.equal(established.summonerTag, '0520')

    const joined = events[1].facts
    assert.equal(joined.puuid, 'p-2')
    assert.equal(joined.summonerId, 200)
    assert.equal(joined.name, '折月#7712')
    assert.equal(joined.gameName, '折月')
    assert.equal(joined.tagLine, '7712')
    assert.equal(joined.partyId, 'party-1')
    assert.equal(joined.memberCount, 2)
    assert.equal(joined.isLeader, false)

    const left = events[2].facts
    assert.equal(left.puuid, 'p-2')
    assert.equal(left.partyId, 'party-1')
    assert.equal(left.memberCount, 1)

    const started = events[3].facts
    assert.equal(started.queueId, 420)
    assert.equal(started.queueName, '排位赛 单排/双排')
    assert.equal(started.partyId, 'party-1')
    assert.equal(started.memberCount, 1)

    const shown = events[4].facts
    assert.equal(shown.readyCheckId, 'rc-1')
    assert.equal(shown.queueId, 420)
    assert.ok(shown.deadlineAt > events[4].occurredAt)

    const accepted = events[5].facts
    assert.equal(accepted.readyCheckId, 'rc-1')
    assert.equal(accepted.bySelf, true)
    assert.equal(accepted.acceptedCount, 3)

    assert.equal(events[6].facts.reason, 'other')
    assert.equal(events[8].facts.queueId, 420)
    assert.equal(events[8].facts.elapsedSec, 2)
    assert.equal(events[9].facts.reason, 'matchmaking-cancelled')

    const declined = events[13].facts
    assert.equal(declined.readyCheckId, 'rc-2')
    assert.equal(declined.bySelf, false)
    assert.equal(declined.declinerSummonerId, 200)
    assert.equal(declined.declinerName, '折月#7712')
    assert.equal(events[14].facts.reason, 'ready-check-declined')

    const csStarted = events[15].facts
    assert.equal(csStarted.queueId, 420)
    assert.equal(csStarted.gameMode, 'CLASSIC')
    assert.equal(csStarted.side, 'blue')
    assert.equal(csStarted.localCellId, 0)

    const turn = events[16].facts
    assert.equal(turn.actionId, 5)
    assert.equal(turn.actionType, 'pick')
    assert.equal(turn.championId, 0)
    assert.equal(turn.remainingMs, 25000)

    const locked = events[17].facts
    assert.equal(locked.actionId, 5)
    assert.equal(locked.championId, 103)
    assert.equal(locked.championName, '阿狸')
    assert.equal(locked.bySelf, true)

    const lost = events[18].facts
    assert.equal(lost.code, 'CLIENT_NOT_RUNNING')
    assert.ok(typeof lost.reason === 'string' && lost.reason.length > 0)
    assert.equal(Object.prototype.hasOwnProperty.call(lost, 'clientRunning'), false, '未知的进程状态不写成事实')
  } finally {
    cleanup(dir)
  }
})

test('客户端服务：未注入 eventLog 时照常运行，不产生事件', async () => {
  const dir = tmpDir()
  try {
    let connected = true
    let phase = 'Lobby'
    const lobbyRaw = makeLobby([SELF_MEMBER])
    const request = async (_conn, apiPath) => {
      if (apiPath === '/lol-summoner/v1/current-summoner') return { status: 200, json: { summonerId: 100, puuid: 'p-self', gameName: '晚风不渡', tagLine: '0520' } }
      if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: phase }
      if (apiPath === '/lol-lobby/v2/lobby') return { status: 200, json: lobbyRaw }
      if (apiPath === '/lol-chat/v1/friends') return { status: 200, json: [] }
      return { status: 404, json: null }
    }
    const service = createClientService({
      request,
      discover: async () => (connected ? { port: 1, token: 't' } : null),
      broadcast: () => {},
      now: () => 1000,
      watch: false,
    })
    service.start()
    await service.tick()
    assert.equal(service.getState().connected, true)
    connected = false
    await service.tick()
    assert.equal(service.getState().connected, false)
    service.stop()
    assert.equal(fs.existsSync(path.join(dir, 'ai-events.jsonl')), false)
  } finally {
    cleanup(dir)
  }
})

test('局内服务：进入/离开对局写入 live.game_started 与 live.game_ended', async () => {
  const dir = tmpDir()
  try {
    let now = 300000
    let phase = 'InProgress'
    const settings = {
      defaultLoadCount: 50,
      champSelect: { overlayEnabled: false, floatExpanded: false, showTeammates: false, showEnemies: false, showSide: false, showItems: false, showCommonChampions: false },
      automation: { autoAccept: false, autoStartMatchmaking: false, autoReturnToLobby: false, autoHonor: false, autoReconnect: false },
      autoPickBan: { enabled: false },
    }
    const settingsStore = { get: () => settings, save: () => settings }
    const flow = {
      phase: 'InProgress',
      gameData: {
        gameId: 888,
        queue: { id: 420, gameMode: 'CLASSIC' },
        teamOne: [{ puuid: 'p-self', cellId: 0, championId: 103 }],
        teamTwo: [{ puuid: 'p-enemy', cellId: 5, championId: 84 }],
      },
    }
    const request = async (_conn, apiPath) => {
      if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: phase }
      if (apiPath === '/lol-gameflow/v1/session') return { status: 200, json: flow }
      return { status: 404, json: null }
    }
    const log = createEventLog({ dir, now: () => now })
    const service = createInGameService({
      request,
      discover: async () => ({ port: 1, token: 't', summoner: { puuid: 'p-self' } }),
      settingsStore,
      broadcast: () => {},
      floatWindow: null,
      fetchLiveGameData: async () => null,
      loadTeammateStore: async () => ({ store: { games: {}, participants: {} } }),
      watch: { start() {}, stop() {}, setPhase() {} },
      now: () => now,
      eventLog: log,
    })
    service.start()
    await service.tick()
    let events = log.recent(50)
    assert.deepEqual(events.map((e) => e.type), ['live.game_started'])
    assert.equal(events[0].source, 'in-game-service')
    assert.equal(events[0].gameId, 888)
    assert.equal(events[0].facts.queueId, 420)
    assert.equal(events[0].facts.gameMode, 'CLASSIC')
    assert.equal(events[0].facts.selfChampionId, 103)
    assert.equal(events[0].facts.selfChampionName, '阿狸')

    // 同一局内重复轮询不重复写
    now += 5000
    await service.tick()
    assert.equal(log.recent(50).length, 1)

    // 离开对局阶段 → 对局结束
    now += 5000
    phase = 'WaitingForStats'
    await service.tick()
    events = log.recent(50)
    assert.deepEqual(events.map((e) => e.type), ['live.game_started', 'live.game_ended'])
    const ended = events[1]
    assert.equal(ended.gameId, 888)
    assert.equal(ended.facts.queueId, 420)
    assert.equal(ended.facts.result, 'unknown')
    assert.equal(typeof ended.facts.gameTime, 'number')
    assert.equal(typeof ended.facts.allyKills, 'number')
    assert.equal(typeof ended.facts.enemyKills, 'number')

    // 结算阶段继续轮询不再写
    now += 5000
    await service.tick()
    assert.equal(log.recent(50).length, 2)
    service.stop()
  } finally {
    cleanup(dir)
  }
})
