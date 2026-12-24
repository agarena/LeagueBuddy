'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const {
  STATE_FILE,
  PHASES,
  appVersion,
  phaseOf,
  buildStateSnapshot,
  createStateWriter,
  resolveStateFile,
} = require('../core/ai/state')
const pkg = require('../package.json')

const ROOT = path.resolve(__dirname, '..')
const CLI = path.join(ROOT, 'cli', 'lol.js')
const SECRET_PUUID = 'SECRET-PUUID-0000'
const SECRET_TOKEN = 'secret-token-value'

const TOP_KEYS = [
  'schemaVersion',
  'generatedAt',
  'generatedAtMs',
  'version',
  'connection',
  'phase',
  'lcuPhase',
  'lobby',
  'champSelect',
  'live',
  'automation',
  'gate',
  'recentError',
]

function tmpDir(prefix = 'lb-ai-state-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}

function cleanDir(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true })
  } catch {
    /* ignore */
  }
}

function baseSettings() {
  return {
    automation: {
      autoAccept: true,
      autoStartMatchmaking: false,
      autoReturnToLobby: true,
      autoHonor: false,
      autoReconnect: true,
      autoAcceptDelaySec: 2,
      autoStartDelaySec: 5,
    },
    banQuery: { provider: '4png', token: SECRET_TOKEN },
    voiceInput: { hotwords: 'secret-hotword' },
  }
}

function baseClientState(overrides = {}) {
  return {
    connected: true,
    phase: 'Lobby',
    stage: 'lobby',
    summoner: {
      summonerId: 12345,
      puuid: SECRET_PUUID,
      gameName: '测试玩家',
      tagLine: '8888',
      displayName: '测试玩家',
      level: 321,
    },
    lobby: {
      exists: true,
      lobbyId: 'lobby-1',
      queueId: 420,
      queueName: '排位赛 单排/双排',
      isCustom: false,
      isLeader: true,
      canStartActivity: true,
      localReady: true,
      maxLobbySize: 2,
      members: [
        { summonerId: 12345, puuid: SECRET_PUUID, name: '测试玩家#8888', gameName: '测试玩家', tagLine: '8888', isSelf: true, isLeader: true, ready: true, position: 'mid' },
        { summonerId: 22222, puuid: 'OTHER-SECRET-PUUID', name: '队友#1111', gameName: '队友', tagLine: '1111', isSelf: false, isLeader: false, ready: true, position: 'top' },
      ],
    },
    search: { searching: false, state: '', startedAt: 0 },
    readyCheck: { active: false, state: '', playerResponse: 'None', accepted: false, declined: false, deadlineAt: 0, declinerIds: [] },
    champSelect: null,
    autoStartPause: null,
    ...overrides,
  }
}

function champSelectState(overrides = {}) {
  return {
    active: true,
    queueId: 420,
    gameMode: 'CLASSIC',
    side: 'blue',
    localCellId: 1,
    localAction: { id: 0, actorCellId: 1, type: 'pick', championId: 103, completed: false, isInProgress: true, isAlly: true, isLocal: true },
    currentAction: { id: 0, actorCellId: 1, type: 'pick', championId: 103, completed: false, isInProgress: true, isAlly: true, isLocal: true },
    turn: { active: true, type: 'pick', side: 'ally', actorCellId: 1, isLocal: true, championId: 103 },
    currentChampion: 103,
    myTeam: [
      { cellId: 1, puuid: SECRET_PUUID, isSelf: true, summonerId: 12345, championId: 103, pickIntentId: 0, revealedChampionId: 103, isLocked: true, assignedPosition: 'mid', isActing: true, playerName: '测试玩家' },
      { cellId: 2, puuid: 'OTHER-SECRET-PUUID', isSelf: false, summonerId: 22222, championId: 0, pickIntentId: 0, revealedChampionId: 0, isLocked: false, assignedPosition: 'top', isActing: false },
    ],
    theirTeam: [
      { cellId: 6, puuid: 'ENEMY-SECRET-PUUID', championId: 157, isLocked: true, assignedPosition: 'top', isActing: false },
    ],
    bans: { myTeam: [10, 20], theirTeam: [30] },
    timer: { phase: 'BAN_PICK', leftMs: 24000, totalMs: 30000, isInfinite: false },
    ...overrides,
  }
}

function ingameState(overrides = {}) {
  return {
    connected: true,
    phase: 'InProgress',
    phaseLabel: '对局中',
    visible: true,
    countdownSec: 0,
    sideLabel: '',
    queueSec: 0,
    inGame: {
      time: 754,
      allyKills: 12,
      enemyKills: 9,
      allyIsBlue: true,
      queueLabel: '排位赛 单排/双排',
      self: { championName: '阿狸', kills: 4, deaths: 1, assists: 6 },
    },
    readyCheckPending: false,
    updatedAt: 1700000000000,
    ...overrides,
  }
}

function liveState() {
  return {
    connected: true,
    inGame: true,
    inScope: true,
    game: { mode: 'CLASSIC', time: 760, mapName: "Summoner's Rift", mapNumber: 11 },
    self: { summonerName: '测试玩家', championId: 103, championName: '阿狸', level: 9, currentGold: 950 },
    players: [
      { team: 'ally', championId: 103, championName: '阿狸', summonerName: '测试玩家', isSelf: true },
      { team: 'ally', championId: 266, championName: '暗裔剑魔', summonerName: '队友' },
      { team: 'enemy', championId: 157, championName: '疾风剑豪', summonerName: '对手' },
    ],
  }
}

test('phaseOf 归类六种阶段与断开', () => {
  assert.equal(phaseOf({ clientState: baseClientState({ phase: 'Lobby' }) }), 'lobby')
  assert.equal(phaseOf({ clientState: baseClientState({ phase: 'Matchmaking', stage: 'searching' }) }), 'matchmaking')
  assert.equal(phaseOf({ clientState: baseClientState({ phase: 'ReadyCheck', stage: 'found' }) }), 'readyCheck')
  assert.equal(phaseOf({ clientState: baseClientState({ phase: 'ChampSelect', stage: 'bp' }) }), 'champSelect')
  assert.equal(phaseOf({ clientState: baseClientState({ phase: 'InProgress', stage: 'ingame' }) }), 'inGame')
  assert.equal(phaseOf({ clientState: baseClientState({ phase: 'GameStart', stage: 'ingame' }) }), 'inGame')
  assert.equal(phaseOf({ clientState: baseClientState({ phase: 'WaitingForStats', stage: 'result' }) }), 'result')
  assert.equal(phaseOf({ clientState: baseClientState({ phase: 'EndOfGame', stage: 'result' }) }), 'result')
  assert.equal(phaseOf({ clientState: { connected: false, phase: '', stage: 'lobby' } }), 'disconnected')
  assert.equal(phaseOf({}), 'disconnected')
  // 客户端已断开但局内服务仍在运行
  assert.equal(phaseOf({ clientState: { connected: false, phase: '', stage: 'lobby' }, ingameState: ingameState() }), 'inGame')
  // 没有 phase 时按 stage 兜底
  assert.equal(phaseOf({ clientState: { connected: true, phase: '', stage: 'bp' } }), 'champSelect')
  assert.equal(phaseOf({ clientState: { connected: true, phase: '', stage: 'searching' } }), 'matchmaking')
  // 已连接但空闲
  assert.equal(phaseOf({ clientState: { connected: true, phase: 'None', stage: 'lobby' } }), 'lobby')
})

test('快照结构固定、可序列化、不含敏感字段（各阶段）', () => {
  const phases = [
    ['disconnected', { connected: false, phase: '', stage: 'lobby', summoner: null, lobby: { exists: false }, champSelect: null }, null],
    ['lobby', baseClientState(), null],
    ['matchmaking', baseClientState({ phase: 'Matchmaking', stage: 'searching', search: { searching: true, state: 'Searching', startedAt: 1 } }), null],
    ['readyCheck', baseClientState({ phase: 'ReadyCheck', stage: 'found', readyCheck: { active: true, state: 'InProgress', playerResponse: 'None', accepted: false, declined: false, deadlineAt: 1700000010000, declinerIds: [] } }), null],
    ['champSelect', baseClientState({ phase: 'ChampSelect', stage: 'bp', champSelect: champSelectState() }), null],
    ['inGame', baseClientState({ phase: 'InProgress', stage: 'ingame', lobby: { exists: false }, champSelect: null }), ingameState()],
    ['result', baseClientState({ phase: 'WaitingForStats', stage: 'result', lobby: { exists: false }, champSelect: null }), null],
  ]
  for (const [expected, clientState, ig] of phases) {
    const snapshot = buildStateSnapshot({
      clientState,
      ingameState: ig,
      settings: baseSettings(),
      gate: { writeEnabled: true, stopped: false },
      now: 1700000000000,
      extra: { connection: { connected: clientState.connected, port: 54321, source: 'lockfile', reason: clientState.connected ? '' : '未检测到客户端', needsElevation: false }, live: expected === 'inGame' ? liveState() : null },
    })
    assert.equal(snapshot.phase, expected)
    assert.ok(PHASES.includes(snapshot.phase))
    for (const key of TOP_KEYS) assert.ok(key in snapshot, `missing ${key} in ${expected}`)
    assert.equal(snapshot.schemaVersion, 1)
    assert.equal(snapshot.version, pkg.version)
    assert.equal(snapshot.generatedAt, new Date(1700000000000).toISOString())
    assert.equal(snapshot.generatedAtMs, 1700000000000)
    assert.equal(snapshot.automation.autoAccept, true)
    assert.equal(snapshot.automation.autoStartMatchmaking, false)
    assert.equal(snapshot.automation.autoReturnToLobby, true)
    assert.equal(snapshot.automation.autoHonor, false)
    assert.equal(snapshot.automation.autoReconnect, true)
    assert.equal(snapshot.gate.writeEnabled, true)
    assert.equal(snapshot.gate.stopped, false)
    assert.equal(snapshot.connection.port, 54321)
    assert.equal(snapshot.connection.source, 'lockfile')
    const json = JSON.stringify(snapshot)
    assert.deepEqual(JSON.parse(json), snapshot)
    assert.ok(!json.includes(SECRET_PUUID), `${expected} 泄露 puuid`)
    assert.ok(!json.includes('OTHER-SECRET-PUUID'), `${expected} 泄露队友 puuid`)
    assert.ok(!json.includes('ENEMY-SECRET-PUUID'), `${expected} 泄露敌方 puuid`)
    assert.ok(!json.includes(SECRET_TOKEN), `${expected} 泄露 token`)
    assert.ok(!json.includes('secret-hotword'), `${expected} 泄露设置内容`)
    assert.ok(!/puuid/i.test(json), `${expected} 出现 puuid 字段`)
  }
})

test('房间与选人快照字段精简、与契约口径一致', () => {
  const lobby = buildStateSnapshot({
    clientState: baseClientState(),
    settings: baseSettings(),
    gate: { writeEnabled: false, stopped: true, reason: '用户停止' },
    now: 1700000000000,
    extra: { connection: { connected: true, port: 1234, source: 'client-log' } },
  })
  assert.equal(lobby.connection.connected, true)
  assert.deepEqual(lobby.connection.summoner, {
    summonerId: 12345,
    gameName: '测试玩家',
    tagLine: '8888',
    displayName: '测试玩家',
    level: 321,
  })
  assert.equal(lobby.lobby.exists, true)
  assert.equal(lobby.lobby.lobbyId, 'lobby-1')
  assert.equal(lobby.lobby.queueId, 420)
  assert.equal(lobby.lobby.queueName, '排位赛 单排/双排')
  assert.equal(lobby.lobby.isLeader, true)
  assert.equal(lobby.lobby.isCustom, false)
  assert.equal(lobby.lobby.members.length, 2)
  assert.deepEqual(lobby.lobby.members[0], {
    summonerId: 12345,
    name: '测试玩家#8888',
    gameName: '测试玩家',
    tagLine: '8888',
    isSelf: true,
    isLeader: true,
    ready: true,
    position: 'mid',
  })
  assert.equal(lobby.champSelect.active, false)
  assert.deepEqual(lobby.champSelect.myTeam, [])
  assert.deepEqual(lobby.champSelect.theirTeam, [])
  assert.equal(lobby.champSelect.timer, null)
  assert.equal(lobby.gate.writeEnabled, false)
  assert.equal(lobby.gate.stopped, true)
  assert.equal(lobby.gate.reason, '用户停止')

  const cs = buildStateSnapshot({
    clientState: baseClientState({ phase: 'ChampSelect', stage: 'bp', champSelect: champSelectState() }),
    settings: baseSettings(),
    now: 1700000000000,
    extra: { connection: { connected: true } },
  })
  assert.equal(cs.phase, 'champSelect')
  assert.equal(cs.champSelect.active, true)
  assert.equal(cs.champSelect.queueId, 420)
  assert.equal(cs.champSelect.gameMode, 'CLASSIC')
  assert.equal(cs.champSelect.side, 'blue')
  assert.equal(cs.champSelect.localCellId, 1)
  assert.equal(cs.champSelect.localAction.actionId, 0)
  assert.equal(cs.champSelect.localAction.type, 'pick')
  assert.equal(cs.champSelect.localAction.championId, 103)
  assert.equal(cs.champSelect.turn.isLocal, true)
  assert.equal(cs.champSelect.myTeam.length, 2)
  assert.equal(cs.champSelect.theirTeam.length, 1)
  assert.equal(cs.champSelect.theirTeamCount, 1)
  assert.equal(cs.champSelect.myTeam[0].isSelf, true)
  assert.equal(cs.champSelect.myTeam[0].isLocked, true)
  assert.equal(cs.champSelect.myTeam[0].assignedPosition, 'mid')
  assert.equal(cs.champSelect.theirTeam[0].championId, 157)
  assert.deepEqual(cs.champSelect.bans, { myTeam: [10, 20], theirTeam: [30] })
  assert.deepEqual(cs.champSelect.timer, {
    phase: 'BAN_PICK',
    adjustedTimeLeftInPhase: 24000,
    totalTimeInPhase: 30000,
    isInfinite: false,
  })
  for (const member of [...cs.champSelect.myTeam, ...cs.champSelect.theirTeam]) {
    assert.ok(!('puuid' in member))
  }
})

test('局内快照带对局摘要、自己与双方英雄', () => {
  const snapshot = buildStateSnapshot({
    clientState: baseClientState({ phase: 'InProgress', stage: 'ingame', lobby: { exists: false }, champSelect: null }),
    ingameState: ingameState(),
    settings: baseSettings(),
    now: 1700000000000,
    extra: {
      connection: { connected: true, port: 54321, source: 'client-log' },
      live: liveState(),
    },
  })
  assert.equal(snapshot.phase, 'inGame')
  assert.equal(snapshot.live.inGame, true)
  assert.equal(snapshot.live.connected, true)
  assert.equal(snapshot.live.gameMode, 'CLASSIC')
  assert.equal(snapshot.live.mapName, "Summoner's Rift")
  assert.equal(snapshot.live.gameTime, 760)
  assert.equal(snapshot.live.queueLabel, '排位赛 单排/双排')
  assert.equal(snapshot.live.allyKills, 12)
  assert.equal(snapshot.live.enemyKills, 9)
  assert.equal(snapshot.live.allyIsBlue, true)
  assert.deepEqual(snapshot.live.self, {
    championId: 103,
    championName: '阿狸',
    level: 9,
    kills: 4,
    deaths: 1,
    assists: 6,
    currentGold: 950,
  })
  assert.equal(snapshot.live.allyChampions.length, 2)
  assert.equal(snapshot.live.enemyChampions.length, 1)
  assert.equal(snapshot.live.enemyChampions[0].championName, '疾风剑豪')
  assert.ok(!JSON.stringify(snapshot).includes('puuid'))
})

test('缺数据与异常输入不抛异常', () => {
  for (const input of [undefined, null, {}, { clientState: null }, { clientState: 'x', ingameState: 42, settings: [], gate: 'bad' }]) {
    const snapshot = buildStateSnapshot(input)
    assert.equal(snapshot.phase, 'disconnected')
    assert.equal(snapshot.connection.connected, false)
    assert.deepEqual(snapshot.lobby.members, [])
    assert.deepEqual(snapshot.champSelect.myTeam, [])
    assert.equal(snapshot.automation.autoAccept, false)
    assert.equal(snapshot.gate.writeEnabled, false)
    assert.equal(snapshot.recentError, null)
    assert.ok(JSON.stringify(snapshot))
  }
  const withError = buildStateSnapshot({
    clientState: baseClientState(),
    now: 1700000000000,
    extra: { recentError: { message: '客户端连接中断' } },
  })
  assert.equal(withError.recentError, '客户端连接中断')
  const paused = buildStateSnapshot({
    clientState: baseClientState({ autoStartPause: { reason: 'declined', partyId: 'p1', at: 1700000000000 } }),
    settings: baseSettings(),
  })
  assert.equal(paused.automation.autoStartPaused, true)
  assert.deepEqual(paused.automation.autoStartPause, { reason: 'declined', at: 1700000000000 })
})

test('状态写入器：原子写入、节流、flush 与 dispose', () => {
  const dir = tmpDir()
  try {
    const writer = createStateWriter({ dir, throttleMs: 60000, now: () => 1700000000000 })
    assert.equal(writer.filePath, path.join(dir, STATE_FILE))
    assert.equal(writer.update({ clientState: baseClientState({ phase: 'Lobby' }), now: 1700000000000 }), true)
    const first = JSON.parse(fs.readFileSync(writer.filePath, 'utf8'))
    assert.equal(first.phase, 'lobby')
    assert.equal(first.generatedAt, new Date(1700000000000).toISOString())

    // 节流窗口内不立即写文件
    assert.equal(writer.update({ clientState: baseClientState({ phase: 'Matchmaking', stage: 'searching' }), now: 1700000000100 }), true)
    const stillFirst = JSON.parse(fs.readFileSync(writer.filePath, 'utf8'))
    assert.equal(stillFirst.phase, 'lobby')
    assert.equal(writer.getSnapshot().phase, 'matchmaking')

    assert.equal(writer.flush(), true)
    const second = JSON.parse(fs.readFileSync(writer.filePath, 'utf8'))
    assert.equal(second.phase, 'matchmaking')
    assert.equal(second.generatedAt, new Date(1700000000100).toISOString())
    assert.equal(writer.getLastError(), null)
    assert.ok(writer.getLastWrittenAt() > 0)

    assert.equal(writer.dispose(), true)
    assert.equal(writer.isDisposed(), true)
    assert.equal(writer.update({ clientState: baseClientState() }), false)

    const files = fs.readdirSync(dir)
    assert.deepEqual(files, [STATE_FILE], '不应残留临时文件')
  } finally {
    cleanDir(dir)
  }
})

test('状态写入器：节流到期自动写最新快照', async () => {
  const dir = tmpDir()
  try {
    const writer = createStateWriter({ dir, throttleMs: 40 })
    assert.equal(writer.update({ clientState: baseClientState({ phase: 'Lobby' }) }), true)
    assert.equal(writer.update({ clientState: baseClientState({ phase: 'ReadyCheck', stage: 'found' }) }), true)
    assert.equal(JSON.parse(fs.readFileSync(writer.filePath, 'utf8')).phase, 'lobby')
    await new Promise((resolve) => setTimeout(resolve, 120))
    assert.equal(JSON.parse(fs.readFileSync(writer.filePath, 'utf8')).phase, 'readyCheck')
    writer.dispose()
  } finally {
    cleanDir(dir)
  }
})

test('状态写入器：写失败不抛异常、返回 false 并记录 lastError、清理临时文件', () => {
  const dir = tmpDir()
  try {
    // 目标位置被目录占用，rename 会失败
    fs.mkdirSync(path.join(dir, STATE_FILE))
    const writer = createStateWriter({ dir, throttleMs: 0 })
    assert.equal(writer.update({ clientState: baseClientState() }), false)
    assert.match(writer.getLastError(), /.+/)
    const leftovers = fs.readdirSync(dir).filter((name) => name.endsWith('.tmp'))
    assert.deepEqual(leftovers, [])

    // 自定义 write 抛错同样被吞掉
    const failing = createStateWriter({
      dir,
      throttleMs: 0,
      write() {
        throw new Error('磁盘已满')
      },
    })
    assert.equal(failing.update({ clientState: baseClientState() }), false)
    assert.equal(failing.getLastError(), '磁盘已满')
    assert.equal(failing.flush(), false)

    fs.rmSync(path.join(dir, STATE_FILE), { recursive: true, force: true })
    assert.equal(writer.update({ clientState: baseClientState() }), true)
    assert.equal(writer.getLastError(), null)
    assert.ok(fs.existsSync(path.join(dir, STATE_FILE)))
    writer.dispose()
  } finally {
    cleanDir(dir)
  }
})

test('resolveStateFile：显式路径、环境变量、已有文件优先与缺失兜底', () => {
  const dir = tmpDir()
  try {
    const missing = path.join(dir, 'nope.json')
    const explicit = resolveStateFile({ explicit: missing, cwd: dir, env: {} })
    assert.equal(explicit.file, missing)
    assert.equal(explicit.exists, false)
    assert.equal(explicit.source, 'explicit')

    const envPath = path.join(dir, 'env-state.json')
    const byEnv = resolveStateFile({ cwd: dir, env: { LEAGUEBUDDY_AI_STATE: envPath } })
    assert.equal(byEnv.file, envPath)
    assert.equal(byEnv.source, 'env')

    const portableDir = path.join(dir, 'release', 'current', 'LeagueBuddy', '程序文件', 'userdata')
    fs.mkdirSync(portableDir, { recursive: true })
    const portableFile = path.join(portableDir, STATE_FILE)
    fs.writeFileSync(portableFile, '{"phase":"lobby"}', 'utf8')
    const found = resolveStateFile({ cwd: dir, env: {}, appRoot: path.join(dir, 'app-root') })
    assert.equal(found.file, portableFile)
    assert.equal(found.exists, true)
    assert.equal(found.source, 'portable-release')

    fs.rmSync(portableFile)
    const fallback = resolveStateFile({ cwd: dir, env: {}, appRoot: path.join(dir, 'app-root') })
    assert.equal(fallback.exists, false)
    assert.equal(fallback.file, portableFile)
    assert.ok(fallback.candidates.length > 0)
  } finally {
    cleanDir(dir)
  }
})

test('CLI state：读取快照文件输出 JSON 与人类可读摘要', () => {
  const dir = tmpDir()
  try {
    const file = path.join(dir, STATE_FILE)
    const snapshot = buildStateSnapshot({
      clientState: baseClientState({ phase: 'ChampSelect', stage: 'bp', champSelect: champSelectState() }),
      settings: baseSettings(),
      gate: { writeEnabled: true, stopped: false },
      now: 1700000000000,
      extra: { connection: { connected: true, port: 54321, source: 'lockfile' } },
    })
    fs.writeFileSync(file, JSON.stringify(snapshot, null, 2), 'utf8')

    const jsonRun = spawnSync(process.execPath, [CLI, 'state', '--json', '--file', file], { cwd: ROOT, encoding: 'utf8', timeout: 30000 })
    assert.equal(jsonRun.status, 0, jsonRun.stderr)
    const parsed = JSON.parse(jsonRun.stdout)
    assert.equal(parsed.phase, 'champSelect')
    assert.equal(parsed.champSelect.myTeam.length, 2)
    assert.ok(!jsonRun.stdout.includes(SECRET_PUUID))

    const humanRun = spawnSync(process.execPath, [CLI, 'state', '--file', file], { cwd: ROOT, encoding: 'utf8', timeout: 30000 })
    assert.equal(humanRun.status, 0, humanRun.stderr)
    assert.match(humanRun.stdout, /状态快照/)
    assert.match(humanRun.stdout, /阶段：选人/)
    assert.match(humanRun.stdout, /房间：排位赛 单排\/双排/)
    assert.match(humanRun.stdout, /选人：CLASSIC/)
    assert.match(humanRun.stdout, /测试玩家#8888/)
  } finally {
    cleanDir(dir)
  }
})

test('CLI state：文件缺失时用 core.status 兜底并提示', () => {
  const dir = tmpDir()
  try {
    const missing = path.join(dir, 'missing-state.json')
    const corePath = path.join(ROOT, 'core', 'index.js')
    const runWithStatus = (argv, status) => {
      const script = `
        const corePath = ${JSON.stringify(corePath)};
        require.cache[corePath] = {
          id: corePath,
          filename: corePath,
          loaded: true,
          exports: {
            configure() {},
            async status() { return ${JSON.stringify(status)}; }
          }
        };
        process.argv = ['node', 'cli/lol.js', ...${JSON.stringify(argv)}];
        require(${JSON.stringify(CLI)});
      `
      return spawnSync(process.execPath, ['-e', script], {
        cwd: ROOT,
        encoding: 'utf8',
        env: { ...process.env, LOL_CLI_ELEVATED: '1' },
        timeout: 30000,
      })
    }

    const disconnected = runWithStatus(['state', '--json', '--file', missing], {
      connected: false,
      reason: '未检测到客户端',
      needsElevation: false,
    })
    assert.equal(disconnected.status, 0, disconnected.stderr)
    const payload = JSON.parse(disconnected.stdout)
    assert.equal(payload.snapshotAvailable, false)
    assert.equal(payload.snapshotFile, missing)
    assert.equal(payload.phase, 'disconnected')
    assert.equal(payload.connection.connected, false)
    assert.equal(payload.connection.reason, '未检测到客户端')
    assert.equal(payload.recentError, '未检测到客户端')
    assert.match(payload.notice, /主程序未运行或尚未写出状态快照/)

    const connected = runWithStatus(['state', '--json', '--file', missing], {
      connected: true,
      port: 54321,
      source: 'lockfile',
      summoner: { summonerId: 1, puuid: SECRET_PUUID, gameName: '测试玩家', tagLine: '8888', level: 100 },
    })
    assert.equal(connected.status, 0, connected.stderr)
    const connectedPayload = JSON.parse(connected.stdout)
    assert.equal(connectedPayload.connection.connected, true)
    assert.equal(connectedPayload.phase, 'lobby')
    assert.equal(connectedPayload.connection.summoner.gameName, '测试玩家')
    assert.ok(!connected.stdout.includes(SECRET_PUUID))

    const human = runWithStatus(['state', '--file', missing], { connected: false, reason: '未检测到客户端' })
    assert.equal(human.status, 0, human.stderr)
    assert.match(human.stdout, /主程序未运行或尚未写出状态快照/)
    assert.match(human.stdout, /未连接/)
  } finally {
    cleanDir(dir)
  }
})

test('版本号与 package.json 一致', () => {
  assert.equal(appVersion(), pkg.version)
})
