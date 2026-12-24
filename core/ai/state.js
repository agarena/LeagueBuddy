'use strict'

const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')

const STATE_FILE = 'ai-state.json'
const SCHEMA_VERSION = 1
const DEFAULT_THROTTLE_MS = 300

const PHASES = Object.freeze([
  'disconnected',
  'lobby',
  'matchmaking',
  'readyCheck',
  'champSelect',
  'inGame',
  'result',
])

const LCU_PHASE_MAP = Object.freeze({
  Lobby: 'lobby',
  Matchmaking: 'matchmaking',
  ReadyCheck: 'readyCheck',
  ChampSelect: 'champSelect',
  GameStart: 'inGame',
  InProgress: 'inGame',
  Reconnect: 'inGame',
  WaitingForStats: 'result',
  PreEndOfGame: 'result',
  EndOfGame: 'result',
})

const STAGE_MAP = Object.freeze({
  lobby: 'lobby',
  searching: 'matchmaking',
  found: 'readyCheck',
  bp: 'champSelect',
  ingame: 'inGame',
  result: 'result',
})

const IN_GAME_LCU_PHASES = Object.freeze(['GameStart', 'InProgress', 'Reconnect'])
const ACTIVE_LCU_PHASES = new Set(['ChampSelect', 'Matchmaking', 'ReadyCheck'])

let cachedVersion = ''

function appVersion() {
  if (cachedVersion) return cachedVersion
  try {
    cachedVersion = String(require('../../package.json').version || '')
  } catch {
    cachedVersion = ''
  }
  return cachedVersion
}

function isObj(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function text(value, max = 200) {
  if (value == null) return ''
  return String(value).slice(0, max)
}

function integer(value) {
  if (value == null || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? Math.round(n) : null
}

function numberOrNull(value) {
  if (value == null || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function toMs(now) {
  if (typeof now === 'function') {
    try {
      const value = now()
      if (typeof value === 'function') return Date.now()
      return toMs(value)
    } catch {
      return Date.now()
    }
  }
  if (now instanceof Date) {
    const t = now.getTime()
    return Number.isFinite(t) ? t : Date.now()
  }
  const n = Number(now)
  return Number.isFinite(n) && n > 0 ? n : Date.now()
}

function emptyConnection() {
  return {
    connected: false,
    port: null,
    source: '',
    reason: '',
    needsElevation: false,
    summoner: null,
  }
}

function emptyLobby() {
  return {
    exists: false,
    lobbyId: '',
    queueId: null,
    queueName: '',
    isCustom: false,
    isLeader: false,
    canStartActivity: false,
    localReady: false,
    maxLobbySize: null,
    members: [],
  }
}

function emptyChampSelect() {
  return {
    active: false,
    phase: '',
    queueId: null,
    gameMode: '',
    side: 'unknown',
    localCellId: null,
    localAction: null,
    turn: null,
    currentChampion: 0,
    myTeam: [],
    theirTeam: [],
    theirTeamCount: 0,
    bans: { myTeam: [], theirTeam: [] },
    timer: null,
  }
}

function emptyLive() {
  return {
    inGame: false,
    connected: false,
    gameMode: '',
    mapName: '',
    gameTime: null,
    queueLabel: '',
    allyKills: null,
    enemyKills: null,
    allyIsBlue: null,
    self: null,
    allyChampions: [],
    enemyChampions: [],
  }
}

function emptyAutomation() {
  return {
    autoAccept: false,
    autoStartMatchmaking: false,
    autoReturnToLobby: false,
    autoHonor: false,
    autoReconnect: false,
    autoCreateRoom: true,
    autoAcceptDelaySec: 0,
    autoStartDelaySec: 0,
    autoStartPaused: false,
    autoStartPause: null,
  }
}

function emptyGate() {
  return { writeEnabled: false, stopped: false, reason: '' }
}

function phaseOf({ clientState, ingameState } = {}) {
  const cs = isObj(clientState) ? clientState : null
  const ig = isObj(ingameState) ? ingameState : null
  const rawPhase = text(cs && cs.phase, 60).trim()
  const mapped = LCU_PHASE_MAP[rawPhase] || ''
  const igPhase = text(ig && ig.phase, 60).trim()
  const igMapped = LCU_PHASE_MAP[igPhase] || ''
  const igActive = !!(
    ig &&
    (ig.inGame || (ig.connected && (igMapped === 'inGame' || IN_GAME_LCU_PHASES.includes(igPhase))))
  )
  if (igActive && !ACTIVE_LCU_PHASES.has(rawPhase)) return 'inGame'
  if (mapped) return mapped
  if (igMapped === 'inGame' && ig && ig.connected) return 'inGame'
  if (igMapped) return igMapped
  const stage = text(cs && cs.stage, 40).trim()
  const byStage = STAGE_MAP[stage] || ''
  if (byStage) {
    if (byStage === 'lobby' && cs && cs.connected === false) return 'disconnected'
    return byStage
  }
  if (cs && cs.connected === true) return 'lobby'
  if (cs && cs.connected === false) return 'disconnected'
  if (ig && ig.connected) return ig.inGame ? 'inGame' : 'lobby'
  return 'disconnected'
}

function buildConnection(clientState, extra) {
  const conn = isObj(extra && extra.connection)
    ? extra.connection
    : isObj(clientState && clientState.connection)
      ? clientState.connection
      : null
  const clientConnected = clientState && typeof clientState.connected === 'boolean' ? clientState.connected : null
  const connected = conn && typeof conn.connected === 'boolean'
    ? conn.connected
    : clientConnected != null
      ? clientConnected
      : false
  const summonerSrc = isObj(conn && conn.summoner)
    ? conn.summoner
    : isObj(clientState && clientState.summoner)
      ? clientState.summoner
      : null
  const summoner = summonerSrc
    ? {
        summonerId: integer(summonerSrc.summonerId),
        gameName: text(summonerSrc.gameName, 80),
        tagLine: text(summonerSrc.tagLine, 40),
        displayName: text(summonerSrc.displayName, 80),
        level: integer(summonerSrc.level),
      }
    : null
  return {
    connected: !!connected,
    port: integer(conn && (conn.port != null ? conn.port : conn.lcuPort)),
    source: text(conn && conn.source, 40),
    reason: text(conn && conn.reason, 300),
    needsElevation: !!(conn && conn.needsElevation),
    summoner,
  }
}

function memberName(member) {
  if (!isObj(member)) return ''
  if (member.name) return text(member.name, 80)
  const gameName = text(member.gameName, 80)
  const tagLine = text(member.tagLine, 40)
  if (gameName) return tagLine ? `${gameName}#${tagLine}` : gameName
  return text(member.displayName || member.summonerName, 80)
}

function buildLobby(clientState) {
  const src = isObj(clientState && clientState.lobby) ? clientState.lobby : null
  if (!src || !src.exists) return emptyLobby()
  const members = (Array.isArray(src.members) ? src.members : [])
    .filter(isObj)
    .map((m) => ({
      summonerId: integer(m.summonerId),
      name: memberName(m),
      gameName: text(m.gameName, 80),
      tagLine: text(m.tagLine, 40),
      isSelf: !!m.isSelf,
      isLeader: !!m.isLeader,
      ready: m.ready !== false,
      position: text(m.position, 20),
    }))
  return {
    exists: true,
    lobbyId: text(src.lobbyId || src.partyId, 80),
    queueId: integer(src.queueId),
    queueName: text(src.queueName, 80),
    isCustom: !!src.isCustom,
    isLeader: !!src.isLeader,
    canStartActivity: !!src.canStartActivity,
    localReady: !!src.localReady,
    maxLobbySize: integer(src.maxLobbySize),
    members,
  }
}

function normalizeAction(raw) {
  if (!isObj(raw)) return null
  const actionId = integer(raw.actionId != null ? raw.actionId : raw.id)
  if (actionId == null && !raw.type) return null
  return {
    actionId,
    actorCellId: integer(raw.actorCellId),
    type: text(raw.type, 20),
    championId: integer(raw.championId) || 0,
    completed: !!raw.completed,
    isInProgress: !!raw.isInProgress,
  }
}

function normalizeTurn(raw) {
  if (!isObj(raw) || raw.active === false) return null
  return {
    active: !!raw.active,
    type: text(raw.type, 20),
    side: text(raw.side, 20),
    actorCellId: integer(raw.actorCellId),
    isLocal: !!raw.isLocal,
    championId: integer(raw.championId) || 0,
  }
}

function normalizeChampMember(raw, withSelf) {
  if (!isObj(raw)) return null
  const row = {
    cellId: integer(raw.cellId),
    summonerId: integer(raw.summonerId),
    championId: integer(raw.championId) || 0,
    isLocked: !!raw.isLocked,
    assignedPosition: text(raw.assignedPosition, 20),
    isActing: !!raw.isActing,
  }
  if (withSelf) {
    row.isSelf = !!raw.isSelf
    row.pickIntentId = integer(raw.pickIntentId) || 0
    row.revealedChampionId = integer(raw.revealedChampionId) || 0
  }
  return row
}

function normalizeChampTimer(raw) {
  if (!isObj(raw)) return null
  return {
    phase: text(raw.phase, 40),
    adjustedTimeLeftInPhase: numberOrNull(raw.adjustedTimeLeftInPhase != null ? raw.adjustedTimeLeftInPhase : raw.leftMs) || 0,
    totalTimeInPhase: numberOrNull(raw.totalTimeInPhase != null ? raw.totalTimeInPhase : raw.totalMs) || 0,
    isInfinite: !!raw.isInfinite,
  }
}

function buildChampSelect(clientState, lcuPhase) {
  const src = isObj(clientState && clientState.champSelect) ? clientState.champSelect : null
  if (!src || !src.active) {
    const base = emptyChampSelect()
    base.phase = text(lcuPhase, 60)
    return base
  }
  const myTeam = (Array.isArray(src.myTeam) ? src.myTeam : []).map((m) => normalizeChampMember(m, true)).filter(Boolean)
  const theirTeam = (Array.isArray(src.theirTeam) ? src.theirTeam : []).map((m) => normalizeChampMember(m, false)).filter(Boolean)
  const localActionSrc = isObj(src.localAction)
    ? src.localAction
    : isObj(src.currentAction) && src.currentAction.isLocal
      ? src.currentAction
      : null
  const bans = isObj(src.bans) ? src.bans : {}
  return {
    active: true,
    phase: text(src.phase || lcuPhase, 60),
    queueId: integer(src.queueId),
    gameMode: text(src.gameMode, 40),
    side: text(src.side || 'unknown', 20),
    localCellId: integer(src.localCellId),
    localAction: normalizeAction(localActionSrc),
    turn: normalizeTurn(src.turn),
    currentChampion: integer(src.currentChampion) || 0,
    myTeam,
    theirTeam,
    theirTeamCount: theirTeam.length,
    bans: {
      myTeam: (Array.isArray(bans.myTeam) ? bans.myTeam : []).map((id) => integer(id)).filter((id) => id != null),
      theirTeam: (Array.isArray(bans.theirTeam) ? bans.theirTeam : []).map((id) => integer(id)).filter((id) => id != null),
    },
    timer: normalizeChampTimer(src.timer),
  }
}

function normalizeChampionEntry(raw) {
  if (!isObj(raw)) return null
  const championId = integer(raw.championId)
  const championName = text(raw.championName || raw.name, 80)
  if (!championId && !championName) return null
  return {
    championId: championId || 0,
    championName,
    summonerName: text(raw.summonerName || raw.playerName || raw.displayName, 80),
    isSelf: raw.isSelf === true,
  }
}

function teamSide(raw) {
  const tag = text(raw.team || raw.side || raw.teamKey, 30).toLowerCase()
  if (tag === 'ally' || tag === 'allyteam' || tag === 'blue' || tag === 'team-100') return 'ally'
  if (tag === 'enemy' || tag === 'enemyteam' || tag === 'red' || tag === 'team-200') return 'enemy'
  if (raw.isAlly === true) return 'ally'
  if (raw.isAlly === false) return 'enemy'
  return ''
}

function rowsOf(value) {
  if (Array.isArray(value)) return value
  if (!isObj(value)) return []
  if (Array.isArray(value.members)) return value.members
  if (Array.isArray(value.players)) return value.players
  return []
}

function collectLiveChampions(liveSrc, ingameState, igGame) {
  const ally = []
  const enemy = []
  const push = (list, raw) => {
    const row = normalizeChampionEntry(raw)
    if (row) list.push(row)
  }
  const pushBySide = (rows) => {
    for (const raw of rows) {
      if (!isObj(raw)) continue
      const side = teamSide(raw)
      if (side === 'ally') push(ally, raw)
      else if (side === 'enemy') push(enemy, raw)
    }
  }
  const rosters = [
    ingameState && ingameState.roster,
    ingameState && ingameState.members,
    ingameState && ingameState.players,
    liveSrc && liveSrc.roster,
    liveSrc && liveSrc.members,
  ]
  for (const roster of rosters) pushBySide(rowsOf(roster))
  if (liveSrc && Array.isArray(liveSrc.players)) pushBySide(liveSrc.players)

  const allyBlue = liveSrc && typeof liveSrc.allyIsBlue === 'boolean'
    ? liveSrc.allyIsBlue
    : igGame && typeof igGame.allyIsBlue === 'boolean'
      ? igGame.allyIsBlue
      : null
  const explicitAllyTeamId = integer(liveSrc && liveSrc.allyTeamId)
  const allyTeamId = explicitAllyTeamId != null ? explicitAllyTeamId : allyBlue === true ? 100 : allyBlue === false ? 200 : null

  for (const team of (liveSrc && Array.isArray(liveSrc.teams) ? liveSrc.teams : [])) {
    if (!isObj(team)) continue
    const rows = rowsOf(team)
    const tag = text(team.side || team.key || team.teamKey || team.team, 30).toLowerCase()
    const teamId = integer(team.teamId != null ? team.teamId : team.id)
    let side = ''
    if (tag === 'ally' || tag === 'allyteam') side = 'ally'
    else if (tag === 'enemy' || tag === 'enemyteam') side = 'enemy'
    else if (allyTeamId != null && teamId != null) side = teamId === allyTeamId ? 'ally' : 'enemy'
    for (const raw of rows) {
      if (side === 'ally') push(ally, raw)
      else if (side === 'enemy') push(enemy, raw)
    }
  }
  return { allyChampions: ally, enemyChampions: enemy }
}

function buildLive({ phase, ingameState, extra }) {
  const ig = isObj(ingameState) ? ingameState : {}
  const liveSrc = isObj(extra && extra.live)
    ? extra.live
    : isObj(ig.live)
      ? ig.live
      : null
  const igGame = isObj(ig.inGame) ? ig.inGame : null
  const liveGame = liveSrc && isObj(liveSrc.game) ? liveSrc.game : null
  const liveSelf = liveSrc && isObj(liveSrc.self) ? liveSrc.self : null
  const igSelf = igGame && isObj(igGame.self) ? igGame.self : null
  const inGame = phase === 'inGame'
  const liveConnected = !!(liveSrc && liveSrc.connected) || !!(ig.connected && inGame)
  const self = igSelf || liveSelf
    ? {
        championId: integer(liveSelf && liveSelf.championId != null ? liveSelf.championId : igSelf && igSelf.championId),
        championName: text((igSelf && igSelf.championName) || (liveSelf && liveSelf.championName), 80),
        level: integer(liveSelf && liveSelf.level),
        kills: integer(igSelf && igSelf.kills),
        deaths: integer(igSelf && igSelf.deaths),
        assists: integer(igSelf && igSelf.assists),
        currentGold: numberOrNull(liveSelf && liveSelf.currentGold),
      }
    : null
  const liveTime = liveGame ? (liveGame.time != null ? liveGame.time : liveGame.gameTime) : null
  const igTime = igGame && igGame.time != null ? igGame.time : ig.gameTime
  const champions = collectLiveChampions(liveSrc, ig, igGame)
  return {
    inGame,
    connected: liveConnected,
    gameMode: text(
      (liveGame && (liveGame.mode || liveGame.gameMode)) ||
        (igGame && igGame.gameMode) ||
        ig.gameMode ||
        (liveSrc && liveSrc.gameMode),
      40
    ),
    mapName: text((liveGame && liveGame.mapName) || (igGame && igGame.mapName) || ig.mapName, 60),
    gameTime: numberOrNull(liveTime != null ? liveTime : igTime),
    queueLabel: text(igGame && igGame.queueLabel, 60),
    allyKills: integer(igGame && igGame.allyKills),
    enemyKills: integer(igGame && igGame.enemyKills),
    allyIsBlue: igGame && typeof igGame.allyIsBlue === 'boolean' ? igGame.allyIsBlue : null,
    self,
    allyChampions: champions.allyChampions,
    enemyChampions: champions.enemyChampions,
  }
}

function buildAutomation(settings, clientState) {
  const auto = isObj(settings && settings.automation) ? settings.automation : {}
  const pauseSrc = isObj(clientState && clientState.autoStartPause) ? clientState.autoStartPause : null
  return {
    autoAccept: !!auto.autoAccept,
    autoStartMatchmaking: !!auto.autoStartMatchmaking,
    autoReturnToLobby: !!auto.autoReturnToLobby,
    autoHonor: !!auto.autoHonor,
    autoReconnect: !!auto.autoReconnect,
    autoCreateRoom: auto.autoCreateRoom !== false,
    autoAcceptDelaySec: numberOrNull(auto.autoAcceptDelaySec) || 0,
    autoStartDelaySec: numberOrNull(auto.autoStartDelaySec) || 0,
    autoStartPaused: !!pauseSrc,
    autoStartPause: pauseSrc
      ? { reason: text(pauseSrc.reason, 60), at: numberOrNull(pauseSrc.at) }
      : null,
  }
}

function buildGate(gate) {
  if (!isObj(gate)) return emptyGate()
  const writeEnabled = gate.writeEnabled != null ? gate.writeEnabled : gate.enabled
  return {
    writeEnabled: !!writeEnabled,
    stopped: !!gate.stopped,
    reason: text(gate.reason, 200),
  }
}

function recentErrorOf(clientState, ingameState, extra) {
  const candidates = [
    extra && extra.recentError,
    clientState && clientState.recentError,
    clientState && clientState.lastError,
    ingameState && ingameState.recentError,
    ingameState && ingameState.lastError,
  ]
  for (const item of candidates) {
    if (!item) continue
    if (isObj(item)) {
      const message = text(item.message || item.reason || item.error, 300)
      if (message) return message
    } else {
      const message = text(item, 300)
      if (message) return message
    }
  }
  return null
}

function buildSnapshotInner({ clientState, ingameState, settings, gate, now, extra }) {
  const cs = isObj(clientState) ? clientState : null
  const ig = isObj(ingameState) ? ingameState : null
  const ex = isObj(extra) ? extra : {}
  const ms = toMs(now)
  const phase = phaseOf({ clientState: cs, ingameState: ig })
  const lcuPhase = text((cs && cs.phase) || (ig && ig.phase) || '', 60)
  const connection = buildConnection(cs, ex)
  if (!connection.connected && !connection.reason && ig && ig.connected === false && ig.reason) {
    connection.reason = text(ig.reason, 300)
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    generatedAt: new Date(ms).toISOString(),
    generatedAtMs: ms,
    version: text(ex.version || appVersion(), 40),
    connection,
    phase,
    lcuPhase,
    lobby: buildLobby(cs),
    champSelect: buildChampSelect(cs, lcuPhase),
    live: buildLive({ phase, ingameState: ig, extra: ex }),
    automation: buildAutomation(settings, cs),
    gate: buildGate(gate),
    recentError: recentErrorOf(cs, ig, ex),
  }
}

function buildStateSnapshot(input = {}) {
  const args = isObj(input) ? input : {}
  try {
    return buildSnapshotInner(args)
  } catch (error) {
    const ms = toMs(args.now)
    return {
      schemaVersion: SCHEMA_VERSION,
      generatedAt: new Date(ms).toISOString(),
      generatedAtMs: ms,
      version: text((isObj(args.extra) && args.extra.version) || appVersion(), 40),
      connection: emptyConnection(),
      phase: 'disconnected',
      lcuPhase: '',
      lobby: emptyLobby(),
      champSelect: emptyChampSelect(),
      live: emptyLive(),
      automation: emptyAutomation(),
      gate: emptyGate(),
      recentError: text((error && error.message) || '状态快照生成失败', 300),
    }
  }
}

let tmpSeq = 0

function atomicWriteFile(filePath, content, fsImpl = fs) {
  const dir = path.dirname(filePath)
  fsImpl.mkdirSync(dir, { recursive: true })
  tmpSeq += 1
  const tmp = `${filePath}.${process.pid}.${tmpSeq}.tmp`
  try {
    fsImpl.writeFileSync(tmp, content, 'utf8')
    fsImpl.renameSync(tmp, filePath)
  } catch (error) {
    try {
      fsImpl.rmSync(tmp, { force: true })
    } catch {
      /* ignore */
    }
    throw error
  }
}

function createStateWriter(options = {}) {
  const opts = isObj(options) ? options : {}
  if (!opts.dir) throw new Error('缺少状态目录')
  const dir = path.resolve(String(opts.dir))
  const filePath = path.join(dir, STATE_FILE)
  const nowFn = typeof opts.now === 'function' ? opts.now : Date.now
  const throttleRaw = Number(opts.throttleMs)
  const throttleMs = Number.isFinite(throttleRaw) ? Math.max(0, throttleRaw) : DEFAULT_THROTTLE_MS
  const writeFn = typeof opts.write === 'function'
    ? opts.write
    : (target, content) => atomicWriteFile(target, content, opts.fs || fs)

  let timer = null
  let disposed = false
  let pendingText = null
  let pendingSnapshot = null
  let lastWriteAt = 0
  let lastError = null
  let lastWrittenAt = 0

  function currentMs() {
    try {
      const value = nowFn()
      const n = Number(value)
      return Number.isFinite(n) ? n : Date.now()
    } catch {
      return Date.now()
    }
  }

  function writePending() {
    if (pendingText == null) return true
    const content = pendingText
    try {
      writeFn(filePath, content)
      pendingText = null
      pendingSnapshot = null
      lastError = null
      lastWriteAt = currentMs()
      lastWrittenAt = lastWriteAt
      return true
    } catch (error) {
      lastError = text((error && error.message) || error || '写入失败', 300)
      return false
    }
  }

  function schedule(delay) {
    if (disposed || timer) return
    timer = setTimeout(() => {
      timer = null
      if (disposed) return
      writePending()
    }, Math.max(0, delay))
    if (timer && typeof timer.unref === 'function') timer.unref()
  }

  function update(input = {}) {
    if (disposed) return false
    const snapshot = buildStateSnapshot(input)
    pendingSnapshot = snapshot
    pendingText = `${JSON.stringify(snapshot, null, 2)}\n`
    const elapsed = lastWriteAt ? currentMs() - lastWriteAt : Infinity
    if (elapsed >= throttleMs) {
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
      return writePending()
    }
    schedule(throttleMs - Math.max(0, elapsed))
    return true
  }

  function flush() {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    if (pendingText == null) return true
    return writePending()
  }

  function dispose() {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    disposed = true
    if (pendingText != null) return writePending()
    return true
  }

  return {
    filePath,
    update,
    flush,
    dispose,
    getSnapshot: () => pendingSnapshot,
    getLastError: () => lastError,
    getLastWrittenAt: () => lastWrittenAt,
    isDisposed: () => disposed,
    get lastError() {
      return lastError
    },
    get lastWrittenAt() {
      return lastWrittenAt
    },
  }
}

function resolveStateFile({ explicit, cwd = process.cwd(), env = process.env, fsImpl = fs, exePath, appRoot: appRootOverride } = {}) {
  const isFile = (p) => {
    try {
      return fsImpl.existsSync(p) && fsImpl.statSync(p).isFile()
    } catch {
      return false
    }
  }
  const isDir = (p) => {
    try {
      return fsImpl.existsSync(p) && fsImpl.statSync(p).isDirectory()
    } catch {
      return false
    }
  }
  const root = path.resolve(String(cwd || process.cwd()))
  if (explicit) {
    const file = path.resolve(root, String(explicit))
    return { file, exists: isFile(file), source: 'explicit', candidates: [file] }
  }
  const envFile = env && (env.LEAGUEBUDDY_AI_STATE || env.LOL_AI_STATE_FILE)
  if (envFile) {
    const file = path.resolve(root, String(envFile))
    return { file, exists: isFile(file), source: 'env', candidates: [file] }
  }
  const candidates = []
  const add = (dir, source) => {
    if (!dir) return
    const file = path.join(dir, STATE_FILE)
    if (!candidates.some((item) => item.file === file)) candidates.push({ file, source })
  }
  const appRoot = appRootOverride ? path.resolve(String(appRootOverride)) : path.resolve(__dirname, '..', '..')
  add(path.join(root, 'release', 'current', 'LeagueBuddy', '程序文件', 'userdata'), 'portable-release')
  add(path.join(appRoot, 'release', 'current', 'LeagueBuddy', '程序文件', 'userdata'), 'portable-release')
  add(path.join(root, '程序文件', 'userdata'), 'portable')
  add(path.join(root, 'userdata'), 'portable')
  if (exePath) add(path.join(path.dirname(String(exePath)), 'userdata'), 'portable')
  add(path.join(root, '.dev-userdata'), 'dev')
  add(path.join(appRoot, '.dev-userdata'), 'dev')
  const local = env && (env.LOCALAPPDATA || env.APPDATA)
  if (local) add(path.join(local, 'LeagueBuddy'), 'localappdata')
  if (env && env.APPDATA) add(path.join(env.APPDATA, 'LeagueBuddy'), 'appdata')
  try {
    add(path.join(os.tmpdir(), 'LeagueBuddy'), 'temp')
  } catch {
    /* ignore */
  }
  const hit = candidates.find((item) => isFile(item.file))
  if (hit) {
    return { file: hit.file, exists: true, source: hit.source, candidates: candidates.map((item) => item.file) }
  }
  const dirHit = candidates.find((item) => isDir(path.dirname(item.file)))
  const fallback = dirHit || candidates[0]
  return {
    file: fallback.file,
    exists: false,
    source: fallback.source,
    candidates: candidates.map((item) => item.file),
  }
}

module.exports = {
  STATE_FILE,
  SCHEMA_VERSION,
  DEFAULT_THROTTLE_MS,
  PHASES,
  LCU_PHASE_MAP,
  STAGE_MAP,
  appVersion,
  phaseOf,
  buildStateSnapshot,
  createStateWriter,
  resolveStateFile,
  atomicWriteFile,
}
