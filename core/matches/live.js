'use strict'

// 当前对局服务：按 LCU 阶段（大厅 / 选人 / 对局中）拼出双方阵容，并为每个可见玩家补充
// 召唤师信息、单双/灵活段位、近期战绩与常用英雄（对齐 Akari ongoing-game 面板的信息结构）。
// 只做只读查询，不向客户端写入任何状态。

const connection = require('../lcu/connection')
const { lcuRequest } = require('../lcu/api')
const { createMatchContext, fetchMatchSummaryPage } = require('./service')
const { normalizeSummary } = require('./normalize')

const IN_GAME_PHASES = new Set(['GameStart', 'InProgress', 'Reconnect', 'WaitingForStats', 'PreEndOfGame', 'EndOfGame'])
const LOBBY_PHASES = new Set(['Lobby', 'Matchmaking', 'ReadyCheck'])
const RECENT_LIMIT = 10
const HISTORY_COUNT = 20

const TIER_LABELS = {
  IRON: '黑铁',
  BRONZE: '青铜',
  SILVER: '白银',
  GOLD: '黄金',
  PLATINUM: '铂金',
  EMERALD: '翡翠',
  DIAMOND: '钻石',
  MASTER: '大师',
  GRANDMASTER: '宗师',
  CHALLENGER: '王者'
}

const CACHE_TTL = {
  summoner: 10 * 60 * 1000,
  ranked: 5 * 60 * 1000,
  history: 3 * 60 * 1000
}

function createCaches() {
  return {
    summoner: new Map(),
    ranked: new Map(),
    history: new Map(),
    champSelectSnapshot: null
  }
}

const defaultCaches = createCaches()

function clearLiveCaches() {
  defaultCaches.summoner.clear()
  defaultCaches.ranked.clear()
  defaultCaches.history.clear()
  defaultCaches.champSelectSnapshot = null
}

function isRealPuuid(value) {
  const s = String(value || '').trim()
  if (!s) return false
  if (/^0{8}-?0{4}-?0{4}-?0{4}-?0{12}$/i.test(s)) return false
  return true
}

function normalizePosition(value) {
  const raw = String(value || '').trim().toUpperCase()
  if (!raw) return ''
  if (raw === 'BOT' || raw === 'ADC') return 'BOTTOM'
  if (raw === 'SUP' || raw === 'SUPPORT') return 'UTILITY'
  if (raw === 'JUG') return 'JUNGLE'
  if (raw === 'MID') return 'MIDDLE'
  return raw
}

function normalizeChampionId(...values) {
  for (const value of values) {
    const id = Number(value)
    if (Number.isFinite(id) && id > 0) return id
  }
  return 0
}

function requestJson(request, conn, apiPath, timeout = 5000) {
  return Promise.resolve()
    .then(() => request(conn, apiPath, { timeout }))
    .then((res) => (res && res.status === 200 ? res.json : null))
    .catch(() => null)
}

function teamKeyOf(member, fallback) {
  const team = Number(member && member.team)
  if (team === 100 || team === 1) return 'TEAM-100'
  if (team === 200 || team === 2) return 'TEAM-200'
  return fallback
}

function makeMember(raw, { selfPuuid, teamKey, hidden = false, fallbackCellId = null }) {
  const puuid = hidden || !isRealPuuid(raw && raw.puuid) ? null : raw.puuid
  return {
    puuid,
    teamKey,
    hidden,
    cellId: raw && raw.cellId != null ? raw.cellId : fallbackCellId,
    championId: normalizeChampionId(raw && raw.championId, raw && raw.championPickIntent),
    position: normalizePosition(raw && (raw.assignedPosition || raw.selectedPosition || raw.position)),
    isAutofilled: !!(raw && raw.isAutofilled),
    spell1Id: Number(raw && raw.spell1Id) || 0,
    spell2Id: Number(raw && raw.spell2Id) || 0,
    summonerId: raw && raw.summonerId != null ? raw.summonerId : null,
    isSelf: !!(puuid && selfPuuid && puuid === selfPuuid)
  }
}

function buildChampSelectRoster(session, selfPuuid, gameflowSession) {
  if (!session || typeof session !== 'object') return null
  const myTeam = Array.isArray(session.myTeam) ? session.myTeam : []
  const theirTeam = Array.isArray(session.theirTeam) ? session.theirTeam : []
  if (!myTeam.length && !theirTeam.length) return null
  const localCellId = session.localPlayerCellId
  const localSelf = myTeam.find((member) => member && member.puuid === selfPuuid) ||
    myTeam.find((member) => member && member.cellId === localCellId)
  const selfKey = localSelf ? teamKeyOf(localSelf, 'TEAM-100') : 'TEAM-100'
  const otherKey = selfKey === 'TEAM-100' ? 'TEAM-200' : 'TEAM-100'
  const members = []
  for (const raw of myTeam) {
    if (!raw) continue
    const hidden = raw.nameVisibilityType === 'HIDDEN' || !isRealPuuid(raw.puuid)
    members.push(makeMember(raw, { selfPuuid, teamKey: selfKey, hidden }))
  }
  for (const raw of theirTeam) {
    if (!raw) continue
    const hidden = raw.nameVisibilityType === 'HIDDEN' || !isRealPuuid(raw.puuid)
    members.push(makeMember(raw, { selfPuuid, teamKey: otherKey, hidden }))
  }
  const gameData = gameflowSession && gameflowSession.gameData
  const queue = (session.gameConfig && session.gameConfig.queueId) || (gameData && gameData.queue && gameData.queue.id) || 0
  return {
    stage: 'champ-select',
    allyKey: selfKey,
    teams: buildTeamGroups(members),
    members,
    gameInfo: {
      gameId: (gameData && gameData.gameId) || null,
      queueId: Number(queue) || 0,
      gameMode: (gameData && gameData.gameMode) || (gameData && gameData.queue && gameData.queue.gameMode) || ''
    }
  }
}

function buildInGameRoster(session, selfPuuid) {
  const gameData = session && session.gameData
  if (!gameData) return null
  const selections = new Map()
  for (const entry of gameData.playerChampionSelections || []) {
    if (entry && entry.puuid) selections.set(entry.puuid, entry)
  }
  const collect = (list, teamKey) => {
    const out = []
    const seen = new Set()
    for (const raw of list || []) {
      if (!raw) continue
      const real = isRealPuuid(raw.puuid)
      const key = real ? raw.puuid : `bot:${teamKey}:${raw.cellId != null ? raw.cellId : out.length}`
      if (seen.has(key)) continue
      seen.add(key)
      const sel = real ? (selections.get(raw.puuid) || {}) : {}
      const member = makeMember({
        ...raw,
        championId: normalizeChampionId(raw.championId, sel.championId),
        spell1Id: raw.spell1Id || sel.spell1Id,
        spell2Id: raw.spell2Id || sel.spell2Id
      }, { selfPuuid, teamKey, hidden: !real })
      if (!real) {
        member.isBot = true
        member.botKey = key
        member.puuid = null
      }
      out.push(member)
    }
    return out
  }
  const teamOne = collect(gameData.teamOne, 'TEAM-100')
  const teamTwo = collect(gameData.teamTwo, 'TEAM-200')
  const members = [...teamOne, ...teamTwo]
  if (!members.length) return null
  const selfMember = members.find((member) => member.isSelf)
  const allyKey = selfMember ? selfMember.teamKey : 'TEAM-100'
  return {
    stage: 'in-game',
    allyKey,
    teams: buildTeamGroups(members),
    members,
    gameInfo: {
      gameId: gameData.gameId || null,
      queueId: Number(gameData.queue && gameData.queue.id) || 0,
      gameMode: (gameData.queue && gameData.queue.gameMode) || gameData.gameMode || ''
    }
  }
}

function buildLobbyRoster(lobby, selfPuuid) {
  if (!lobby || typeof lobby !== 'object') return null
  const list = Array.isArray(lobby.members) ? lobby.members : []
  if (!list.length) return null
  const members = []
  const seen = new Set()
  for (const raw of list) {
    if (!raw || !isRealPuuid(raw.puuid) || seen.has(raw.puuid)) continue
    seen.add(raw.puuid)
    members.push(makeMember({ ...raw, team: 100 }, { selfPuuid, teamKey: 'LOBBY' }))
  }
  if (!members.length) return null
  return {
    stage: 'lobby',
    allyKey: 'LOBBY',
    teams: [{ key: 'LOBBY', members }],
    members,
    gameInfo: {
      gameId: null,
      queueId: Number(lobby.gameConfig && lobby.gameConfig.queueId) || 0,
      gameMode: (lobby.gameConfig && lobby.gameConfig.gameMode) || ''
    }
  }
}

function buildTeamGroups(members) {
  const order = ['TEAM-100', 'TEAM-200', 'LOBBY']
  const map = new Map()
  for (const member of members) {
    if (!map.has(member.teamKey)) map.set(member.teamKey, [])
    map.get(member.teamKey).push(member)
  }
  return [...map.keys()]
    .sort((a, b) => {
      const ia = order.indexOf(a)
      const ib = order.indexOf(b)
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib)
    })
    .map((key) => ({ key, members: map.get(key) }))
}

// ---------- 段位 ----------

function normalizeRankedEntry(entry) {
  if (!entry) return null
  const tier = String(entry.tier || '').trim().toUpperCase()
  if (!tier || tier === 'NA' || tier === 'NONE' || tier === 'UNRANKED') return null
  const division = entry.division && entry.division !== 'NA' ? String(entry.division).toUpperCase() : ''
  const lp = Number(entry.leaguePoints != null ? entry.leaguePoints : entry.lp) || 0
  const label = `${TIER_LABELS[tier] || tier}${division ? ` ${division}` : ''}`
  return { tier, division, lp, label, text: `${label} ${lp}` }
}

function normalizeRankedStats(json) {
  const queueMap = (json && (json.queueMap || json.queues)) || {}
  return {
    solo: normalizeRankedEntry(queueMap.RANKED_SOLO_5x5 || queueMap['420']),
    flex: normalizeRankedEntry(queueMap.RANKED_FLEX_SR || queueMap['440'])
  }
}

// ---------- 近期战绩 ----------

function compactFromNormalized(item, puuid) {
  if (!item || !item.game) return null
  const self = (item.participants || []).find((player) => player.puuid === puuid)
  if (!self) return null
  return {
    gameId: Number(item.game.gameId) || 0,
    creation: Number(item.game.creation) || 0,
    queueId: Number(item.game.queueId) || 0,
    gameMode: item.game.gameMode || '',
    durationSec: Number(item.game.durationSec) || 0,
    championId: Number(self.championId) || 0,
    position: normalizePosition(self.position),
    kills: Number(self.kills) || 0,
    deaths: Number(self.deaths) || 0,
    assists: Number(self.assists) || 0,
    win: self.win === true,
    result: self.result || (self.win === true ? 'win' : 'loss'),
    remake: !!self.remake,
    abort: !!self.abort
  }
}

function normalizeLcuMatchHistory(json, puuid) {
  const list = Array.isArray(json && json.games && json.games.games)
    ? json.games.games
    : Array.isArray(json && json.games)
      ? json.games
      : Array.isArray(json)
        ? json
        : []
  const out = []
  for (const raw of list) {
    const gameId = Number(raw && raw.gameId)
    if (!Number.isFinite(gameId) || gameId <= 0) continue
    const participants = Array.isArray(raw.participants) ? raw.participants : []
    const identities = Array.isArray(raw.participantIdentities) ? raw.participantIdentities : []
    let identity = null
    let participant = null
    for (const ident of identities) {
      const player = ident && ident.player
      if (player && player.puuid === puuid) {
        identity = ident
        participant = participants.find((p) => p && p.participantId === ident.participantId) || null
        break
      }
    }
    if (!participant) participant = participants.find((p) => p && p.puuid === puuid) || null
    if (!participant) continue
    const stats = participant.stats || {}
    const kills = Number(stats.kills != null ? stats.kills : participant.kills) || 0
    const deaths = Number(stats.deaths != null ? stats.deaths : participant.deaths) || 0
    const assists = Number(stats.assists != null ? stats.assists : participant.assists) || 0
    const win = stats.win != null ? stats.win === true : participant.win === true
    const remake = stats.gameEndedInEarlySurrender === true
    const abort = stats.gameEndedInSurrender === true && deaths === 0 && kills === 0 && assists === 0 && (Number(raw.gameDuration) || 0) < 300
    out.push({
      gameId,
      creation: Number(raw.gameCreation || raw.gameCreationDate) || 0,
      queueId: Number(raw.queueId) || 0,
      gameMode: raw.gameMode || '',
      durationSec: Number(raw.gameDuration) || 0,
      championId: normalizeChampionId(participant.championId, raw.championId),
      position: normalizePosition(participant.timeline && participant.timeline.lane),
      kills,
      deaths,
      assists,
      win: win && !remake && !abort,
      result: remake ? 'remake' : abort ? 'abort' : win ? 'win' : 'loss',
      remake,
      abort,
      _identityTeamId: identity && identity.player ? identity.player.teamId : null
    })
  }
  // 排序稳定：以对局开始时间倒序
  return out.sort((a, b) => b.creation - a.creation || b.gameId - a.gameId).map(({ _identityTeamId, ...rest }) => rest)
}

function summarizeHistory(games, currentChampionId = 0) {
  const list = (Array.isArray(games) ? games : [])
    .slice()
    .sort((a, b) => (b.creation || 0) - (a.creation || 0) || (b.gameId || 0) - (a.gameId || 0))
  const count = list.length
  let wins = 0
  let sumKills = 0
  let sumDeaths = 0
  let sumAssists = 0
  const champions = new Map()
  const positions = new Map()
  for (const game of list) {
    const win = game && game.win === true
    if (win) wins += 1
    sumKills += Number(game.kills) || 0
    sumDeaths += Number(game.deaths) || 0
    sumAssists += Number(game.assists) || 0
    const championId = Number(game.championId) || 0
    if (championId > 0) {
      const row = champions.get(championId) || { championId, games: 0, wins: 0 }
      row.games += 1
      if (win) row.wins += 1
      champions.set(championId, row)
    }
    const position = String(game.position || '').toUpperCase()
    if (position) positions.set(position, (positions.get(position) || 0) + 1)
  }
  const championRows = [...champions.values()]
    .map((row) => ({ ...row, winRate: row.games ? row.wins / row.games : 0 }))
    .sort((a, b) => b.games - a.games || b.winRate - a.winRate || a.championId - b.championId)
  const positionRows = [...positions.entries()]
    .map(([position, gamesCount]) => ({ position, games: gamesCount }))
    .sort((a, b) => b.games - a.games || a.position.localeCompare(b.position))
  const current = currentChampionId > 0 ? championRows.find((row) => row.championId === Number(currentChampionId)) || null : null
  return {
    count,
    wins,
    losses: count - wins,
    winRate: count ? wins / count : null,
    avgKda: (sumKills + sumAssists) / Math.max(1, sumDeaths),
    kills: count ? sumKills / count : 0,
    deaths: count ? sumDeaths / count : 0,
    assists: count ? sumAssists / count : 0,
    recent: list.slice(0, RECENT_LIMIT),
    champions: championRows.slice(0, 6),
    currentChampion: current,
    positions: positionRows,
    mainPosition: positionRows[0] ? positionRows[0].position : '',
    source: '',
    stale: false,
    error: null
  }
}

function emptyHistory(error = null) {
  return {
    count: 0,
    wins: 0,
    losses: 0,
    winRate: null,
    avgKda: 0,
    kills: 0,
    deaths: 0,
    assists: 0,
    recent: [],
    champions: [],
    currentChampion: null,
    positions: [],
    mainPosition: '',
    source: 'none',
    stale: false,
    error
  }
}

// ---------- 玩家资料 ----------

function pickSummoner(json) {
  if (!json || typeof json !== 'object') return null
  const gameName = json.gameName || json.displayName || ''
  const tagLine = json.tagLine || ''
  return {
    gameName,
    tagLine,
    displayName: gameName ? `${gameName}${tagLine ? `#${tagLine}` : ''}` : '',
    level: Number(json.summonerLevel) || null,
    profileIconId: Number(json.profileIconId) || 0
  }
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length)
  let cursor = 0
  async function run() {
    while (cursor < items.length) {
      const index = cursor
      cursor += 1
      results[index] = await worker(items[index], index)
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => run())
  await Promise.all(workers)
  return results
}

function readCache(cache, key, now, ttl) {
  const entry = cache && cache.get(key)
  if (!entry) return null
  if (now() - entry.at >= ttl) return null
  return entry
}

function staleCache(cache, key) {
  const entry = cache && cache.get(key)
  return entry ? entry.value : null
}

async function loadSummoner(conn, member, deps) {
  const { request, caches, now } = deps
  const key = member.puuid || `summoner:${member.summonerId || ''}`
  const hit = readCache(caches.summoner, key, now, CACHE_TTL.summoner)
  if (hit) return hit.value
  let json = null
  if (member.puuid) {
    json = await requestJson(request, conn, `/lol-summoner/v2/summoners/puuid/${encodeURIComponent(member.puuid)}`, 5000)
  }
  if (!json && member.summonerId) {
    json = await requestJson(request, conn, `/lol-summoner/v1/summoners/${member.summonerId}`, 5000)
  }
  const value = pickSummoner(json)
  if (value) caches.summoner.set(key, { at: now(), value })
  return value || staleCache(caches.summoner, key)
}

async function loadRanked(conn, member, deps) {
  const { request, caches, now } = deps
  if (!member.puuid) return null
  const hit = readCache(caches.ranked, member.puuid, now, CACHE_TTL.ranked)
  if (hit) return hit.value
  const json = await requestJson(request, conn, `/lol-ranked/v1/ranked-stats/${encodeURIComponent(member.puuid)}`, 5000)
  if (!json) return staleCache(caches.ranked, member.puuid)
  const value = normalizeRankedStats(json)
  caches.ranked.set(member.puuid, { at: now(), value })
  return value
}

async function loadHistory(conn, member, deps) {
  const { request, caches, now, fetchPage, getSgp } = deps
  if (!member.puuid) return emptyHistory(null)
  const historyCount = Number.isInteger(deps.historyCount) && deps.historyCount > 0 ? deps.historyCount : HISTORY_COUNT
  const cacheKey = `${member.puuid}|${historyCount}`
  const hit = readCache(caches.history, cacheKey, now, CACHE_TTL.history)
  if (hit) return hit.value
  const stale = staleCache(caches.history, cacheKey)
  let compact = null
  let source = 'sgp'
  let lastError = null
  try {
    const ctx = await getSgp()
    if (!ctx) throw Object.assign(new Error('SGP 上下文不可用'), { code: 'SGP_UNAVAILABLE' })
    const page = await fetchPage({
      puuid: member.puuid,
      serverId: ctx.serverId,
      http: ctx.http,
      startIndex: 0,
      count: historyCount
    }, { maxRetries: 0 })
    const wrapped = (page && page.wrapped) || []
    compact = wrapped.map((item) => compactFromNormalized(normalizeSummary(item, member.puuid), member.puuid)).filter(Boolean)
  } catch (error) {
    lastError = error
  }
  if (!compact) {
    source = 'lcu'
    const json = await requestJson(request, conn, `/lol-match-history/v1/products/lol/${encodeURIComponent(member.puuid)}/matches?begIndex=0&endIndex=${historyCount - 1}`, 6000)
    if (json) compact = normalizeLcuMatchHistory(json, member.puuid)
  }
  if (!compact) {
    if (stale) return { ...stale, stale: true, error: (lastError && lastError.message) || '近期战绩读取失败' }
    return emptyHistory((lastError && lastError.message) || '近期战绩读取失败')
  }
  const summary = { ...summarizeHistory(compact, member.championId), source, stale: false, error: null }
  caches.history.set(cacheKey, { at: now(), value: summary })
  return summary
}

async function loadPlayerInfo(conn, member, deps) {
  if (member.isBot) {
    return {
      ...member,
      name: '',
      gameName: '',
      tagLine: '',
      displayName: '电脑',
      level: null,
      profileIconId: 0,
      summoner: null,
      ranked: null,
      history: null,
      loading: false
    }
  }
  if (member.hidden || !member.puuid) {
    return {
      ...member,
      name: '',
      gameName: '',
      tagLine: '',
      displayName: '隐藏玩家',
      level: null,
      profileIconId: 0,
      summoner: null,
      ranked: null,
      history: null,
      loading: false
    }
  }
  const [summoner, ranked, history] = await Promise.all([
    loadSummoner(conn, member, deps),
    loadRanked(conn, member, deps),
    loadHistory(conn, member, deps)
  ])
  return {
    ...member,
    name: summoner && summoner.gameName ? summoner.gameName : '',
    tagLine: summoner && summoner.tagLine ? summoner.tagLine : '',
    displayName: (summoner && summoner.displayName) || '未知玩家',
    level: summoner ? summoner.level : null,
    profileIconId: summoner ? summoner.profileIconId : 0,
    summoner,
    ranked,
    history,
    loading: false
  }
}

function summarizeTeam(players) {
  let games = 0
  let wins = 0
  let kdaWeighted = 0
  let kdaWeight = 0
  for (const player of players) {
    const history = player && player.history
    if (!history || !history.count) continue
    games += history.count
    wins += history.wins
    const weight = history.count
    kdaWeighted += (Number(history.avgKda) || 0) * weight
    kdaWeight += weight
  }
  return {
    games,
    wins,
    winRate: games ? wins / games : null,
    avgKda: kdaWeight ? kdaWeighted / kdaWeight : null
  }
}

function finalizeTeams(roster, playersByKey) {
  if (!roster) return []
  const allyKey = roster.allyKey || (roster.teams && roster.teams[0] && roster.teams[0].key)
  const multiTeam = roster.teams.length > 1
  return roster.teams.map((team, index) => {
    const players = playersByKey.get(team.key) || []
    const side = team.key === allyKey ? 'ally' : 'enemy'
    const label = team.key === 'LOBBY'
      ? '大厅队伍'
      : multiTeam
        ? `${side === 'ally' ? '我方' : '敌方'} · ${team.key === 'TEAM-100' ? '蓝色方' : '红色方'}`
        : '我方'
    return {
      key: team.key,
      label,
      side,
      sideColor: team.key === 'TEAM-200' ? 'red' : 'blue',
      order: index,
      players,
      summary: summarizeTeam(players)
    }
  })
}

async function getLiveGame(options = {}, dependencies = {}) {
  const request = dependencies.request || lcuRequest
  const getConnection = dependencies.getConnection || connection.discover
  const createContext = dependencies.createMatchContext || createMatchContext
  const fetchHistoryPage = dependencies.fetchHistoryPage || fetchMatchSummaryPage
  const now = dependencies.now || Date.now
  const caches = dependencies.caches || defaultCaches

  const conn = await getConnection({ force: false })
  if (!conn) {
    return {
      connected: false,
      fetchedAt: now(),
      stage: 'disconnected',
      phase: null,
      gameInfo: null,
      selfPuuid: null,
      teams: [],
      summary: null
    }
  }

  const phaseRaw = await requestJson(request, conn, '/lol-gameflow/v1/gameflow-phase', 4000)
  const phase = typeof phaseRaw === 'string' ? phaseRaw : (phaseRaw && phaseRaw.phase) || null
  let selfPuuid = (conn.summoner && conn.summoner.puuid) || conn.puuid || null
  if (!selfPuuid) {
    const me = await requestJson(request, conn, '/lol-summoner/v1/current-summoner', 4000)
    selfPuuid = (me && me.puuid) || null
  }

  const gameflowPhase = phase
  let roster = null
  let stage = 'idle'
  let gameflowSession = null

  if (phase === 'ChampSelect') {
    const [champSession, flowSession] = await Promise.all([
      requestJson(request, conn, '/lol-champ-select/v1/session', 5000),
      requestJson(request, conn, '/lol-gameflow/v1/session', 5000)
    ])
    gameflowSession = flowSession
    roster = buildChampSelectRoster(champSession, selfPuuid, flowSession)
    if (roster) {
      stage = 'champ-select'
      caches.champSelectSnapshot = { at: now(), roster }
    }
  } else if (IN_GAME_PHASES.has(phase)) {
    gameflowSession = await requestJson(request, conn, '/lol-gameflow/v1/session', 5000)
    stage = 'in-game'
    roster = buildInGameRoster(gameflowSession, selfPuuid)
    if (!roster) {
      const snapshot = caches.champSelectSnapshot
      if (snapshot && now() - snapshot.at < 20 * 60 * 1000) {
        roster = { ...snapshot.roster, stage: 'in-game', handoff: true }
      }
    }
  } else if (LOBBY_PHASES.has(phase)) {
    const lobby = await requestJson(request, conn, '/lol-lobby/v2/lobby', 5000)
    stage = 'lobby'
    roster = buildLobbyRoster(lobby, selfPuuid)
  }

  if (!roster) {
    return {
      connected: true,
      fetchedAt: now(),
      stage,
      phase,
      gameInfo: null,
      selfPuuid,
      teams: [],
      players: [],
      summary: null
    }
  }

  // 单次请求内复用 SGP 上下文；失败时自动回退 LCU 战绩接口
  let sgpPromise = null
  const getSgp = () => {
    if (!sgpPromise) {
      sgpPromise = Promise.resolve()
        .then(() => createContext({ conn, request }))
        .catch(() => null)
    }
    return sgpPromise
  }

  const historyCount = Number.isInteger(options.count) && options.count > 0
    ? Math.min(1000, options.count)
    : HISTORY_COUNT
  const deps = {
    request,
    caches,
    now,
    historyCount,
    fetchPage: fetchHistoryPage,
    getSgp
  }
  const sourceMembers = (roster.teams || []).flatMap((team) => team.members || [])
  const players = await mapLimit(sourceMembers, 3, (member) => loadPlayerInfo(conn, member, deps))

  const playersByKey = new Map()
  for (const player of players) {
    if (!playersByKey.has(player.teamKey)) playersByKey.set(player.teamKey, [])
    playersByKey.get(player.teamKey).push(player)
  }
  const teams = finalizeTeams(roster, playersByKey)
  let economy = null
  if (IN_GAME_PHASES.has(phase)) {
    const fetchLive = dependencies.fetchLiveClientData || require('../in-game/live-client').fetchLiveGameData
    let rawLive = null
    try { rawLive = await fetchLive({ timeout: 1500 }) } catch { rawLive = null }
    if (rawLive) {
      try {
        const attached = require('../in-game/live-economy').attachLiveEconomy(players, teams, rawLive, { catalog: options.liveCatalog })
        if (attached) economy = attached.summary
      } catch { economy = null }
    }
  }
  const allyTeam = teams.find((team) => team.side === 'ally') || teams[0] || null
  const expectedCount = phase === 'ChampSelect' ? 5 : 0

  return {
    connected: true,
    fetchedAt: now(),
    stage,
    phase: gameflowPhase,
    gameInfo: roster.gameInfo || null,
    selfPuuid,
    handoff: !!roster.handoff,
    teams,
    players,
    economy,
    summary: {
      allyTeam: allyTeam ? allyTeam.key : null,
      allyWinRate: allyTeam ? allyTeam.summary.winRate : null,
      allyKda: allyTeam ? allyTeam.summary.avgKda : null,
      playerCount: players.length,
      expectedPerTeam: expectedCount || null,
      hasHiddenPlayers: players.some((player) => player.hidden)
    }
  }
}

module.exports = {
  IN_GAME_PHASES,
  LOBBY_PHASES,
  TIER_LABELS,
  createCaches,
  clearLiveCaches,
  getLiveGame,
  isRealPuuid,
  normalizePosition,
  buildChampSelectRoster,
  buildInGameRoster,
  buildLobbyRoster,
  normalizeRankedEntry,
  normalizeRankedStats,
  compactFromNormalized,
  normalizeLcuMatchHistory,
  summarizeHistory,
  emptyHistory,
  pickSummoner,
  mapLimit
}
