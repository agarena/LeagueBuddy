'use strict'

// 常驻队友口径（统一以客户端好友列表为准）：
//   - 入列：客户端好友列表中，当前模式窗口内与我同队 ≥5 场的好友（全部展示，不截断；非好友不参与）
//   - 好友单排：该好友当前模式最近 1000 场有效对局中，我不在场的对局
//   - 标签：精确分数比较，差值严格 >1 个百分点才标「内鬼」/「混子」，其余不标

const { primaryModeOf } = require('./duo')
const { collectStreams, MODE_QUEUES, queueTag } = require('./mode-sync')
const soloStoreMod = require('./teammate-solo-store')

const MIN_DUO_GAMES = 5
const LABEL_THRESHOLD = 0.01

function effectiveTeam(game, participant) {
  return game.isCherrySubteam ? `S${participant.playerSubteamId}` : `T${participant.teamId}`
}

function fmtName(p) {
  if (!p) return ''
  return p.gameName ? `${p.gameName}${p.tagLine ? `#${p.tagLine}` : ''}` : p.puuid
}

function validSelfGame(store, game, selfPuuid, mode) {
  if (!game || game.kind !== 'matched') return null
  if (mode && mode !== 'all' && primaryModeOf(game) !== mode) return null
  const rows = (store.participants && store.participants[String(game.gameId)]) || []
  const self = rows.find((p) => p.puuid === selfPuuid)
  if (!self || self.remake || self.abort) return null
  return { self, rows }
}

function toFriendSet(input) {
  if (!input) return new Set()
  if (input instanceof Set) return new Set([...input].map(String).filter(Boolean))
  if (Array.isArray(input)) {
    return new Set(
      input
        .map((item) => (typeof item === 'string' ? item : item && item.puuid))
        .filter(Boolean)
        .map(String)
    )
  }
  return new Set()
}

function friendDirectoryOf(list) {
  const map = new Map()
  for (const friend of Array.isArray(list) ? list : []) {
    if (friend && friend.puuid) map.set(String(friend.puuid), friend)
  }
  return map
}

function fmtFriend(friend) {
  if (!friend) return ''
  if (friend.name) return friend.name
  const gameName = friend.gameName || ''
  const tagLine = friend.tagLine || ''
  if (gameName && tagLine) return `${gameName}#${tagLine}`
  return gameName || ''
}

function listQualifiedTeammates(store, options = {}) {
  const selfPuuid = options.selfPuuid || store.puuid
  const mode = options.mode ? String(options.mode).toLowerCase() : null
  const minDuoGames = Number.isInteger(options.minDuoGames) && options.minDuoGames > 0 ? options.minDuoGames : MIN_DUO_GAMES
  if (!selfPuuid) throw Object.assign(new Error('缺少 selfPuuid'), { code: 'NO_SELF' })
  // 统一好友口径：只统计客户端好友列表中的人；未提供/好友列表不可用时为空集合
  const friendSet = options.friendPuuids instanceof Set
    ? new Set([...options.friendPuuids].map(String).filter(Boolean))
    : toFriendSet(options.friendPuuids || options.friends)
  const directory = friendDirectoryOf(options.friends)
  const byPuuid = new Map()
  const games = Object.values(store.games || {}).sort((a, b) => b.creation - a.creation || Number(b.gameId) - Number(a.gameId))
  for (const game of games) {
    const ctx = validSelfGame(store, game, selfPuuid, mode)
    if (!ctx) continue
    const myTeam = effectiveTeam(game, ctx.self)
    for (const p of ctx.rows) {
      if (p.puuid === selfPuuid) continue
      if (!friendSet.has(String(p.puuid))) continue
      if (effectiveTeam(game, p) !== myTeam) continue
      const info = directory.get(String(p.puuid)) || null
      const baseName = (info && (fmtFriend(info) || fmtName(info))) || fmtName(p)
      const row = byPuuid.get(p.puuid) || {
        puuid: p.puuid,
        name: baseName,
        gameName: (info && info.gameName) || p.gameName || '',
        tagLine: (info && info.tagLine) || p.tagLine || '',
        duoGames: 0,
        duoWins: 0,
        lastPlayedAt: 0
      }
      if (!row.gameName && (info?.gameName || p.gameName)) row.gameName = info?.gameName || p.gameName
      if (info && fmtFriend(info)) row.name = fmtFriend(info)
      else if (!row.gameName && p.gameName) row.name = fmtName(p)
      row.duoGames += 1
      if (ctx.self.win === true) row.duoWins += 1
      if (Number(game.creation) > row.lastPlayedAt) row.lastPlayedAt = Number(game.creation)
      byPuuid.set(p.puuid, row)
    }
  }
  const all = [...byPuuid.values()]
  const qualified = all
    .filter((row) => row.duoGames >= minDuoGames)
    .map((row) => ({
      ...row,
      duoLosses: row.duoGames - row.duoWins,
      duoWinRate: row.duoGames ? row.duoWins / row.duoGames : null
    }))
    .sort((a, b) => b.duoGames - a.duoGames || (b.duoWinRate || 0) - (a.duoWinRate || 0) || a.name.localeCompare(b.name))
    .map((row, index) => ({ ...row, rank: index + 1 }))
  return {
    qualified,
    excludedCount: all.length - qualified.length,
    minDuoGames,
    friendCount: friendSet.size,
    friendsPlayedCount: all.length
  }
}

function compareRates(soloWins, soloGames, duoWins, duoGames) {
  if (!soloGames || !duoGames) return 0
  const diff = soloWins * duoGames - duoWins * soloGames
  const denom = soloGames * duoGames
  if (diff * 100 > denom) return 1
  if (diff * 100 < -denom) return -1
  return 0
}

function verdictOf({ soloWins, soloGames, duoWins, duoGames }) {
  const cmp = compareRates(soloWins, soloGames, duoWins, duoGames)
  if (cmp > 0) return { verdict: 'traitor', label: '内鬼' }
  if (cmp < 0) return { verdict: 'fish', label: '混子' }
  return { verdict: null, label: null }
}

const SOLO_MODE_KEYS = ['normal', 'solo', 'flex', 'aram']

// “全部”模式的单排样本由四个模式各自缓存的记录合并，按 gameId 去重。
function getSoloEntryForMode(soloStore, mode, puuid) {
  if (mode !== 'all') return soloStoreMod.getSoloEntry(soloStore, mode, puuid)
  const entries = SOLO_MODE_KEYS.map((key) => soloStoreMod.getSoloEntry(soloStore, key, puuid)).filter(Boolean)
  if (!entries.length) return null
  const byId = new Map()
  const okEntries = entries.filter((entry) => entry.status === 'ok')
  for (const entry of entries) {
    for (const record of Array.isArray(entry.records) ? entry.records : []) {
      if (record && record.gameId != null) byId.set(String(record.gameId), record)
    }
  }
  const fetchedAt = Math.max(...entries.map((entry) => Number(entry.fetchedAt) || 0), 0)
  if (!okEntries.length) {
    return {
      status: 'error',
      error: entries.map((entry) => entry.error).filter(Boolean)[0] || null,
      fetchedAt,
      records: [...byId.values()]
    }
  }
  return {
    status: 'ok',
    error: null,
    fetchedAt: Math.max(...okEntries.map((entry) => Number(entry.fetchedAt) || 0), 0),
    records: [...byId.values()]
  }
}

function computeTeammateRows(store, soloStore, options = {}) {
  const selfPuuid = options.selfPuuid || store.puuid
  const mode = String(options.mode || store.mode || '').toLowerCase()
  const list = listQualifiedTeammates(store, {
    selfPuuid,
    mode,
    minDuoGames: options.minDuoGames,
    friendPuuids: options.friendPuuids,
    friends: options.friends
  })
  const now = Number.isFinite(options.now) ? options.now : Date.now()
  const ttlMs = Number.isFinite(options.ttlMs) ? options.ttlMs : soloStoreMod.SOLO_TTL_MS
  const teammates = list.qualified.map((row) => {
    const entry = soloStore ? getSoloEntryForMode(soloStore, mode, row.puuid) : null
    const records = entry && Array.isArray(entry.records) ? entry.records : []
    const soloRecords = records.filter((record) => record && record.selfPresent !== true)
    const soloGames = soloRecords.length
    const soloWins = soloRecords.filter((record) => record.win === true).length
    const soloWinRate = soloGames ? soloWins / soloGames : null
    const duoWinRate = row.duoWinRate

    let sampleState = 'pending'
    if (entry) {
      if (entry.status === 'error' && soloGames === 0) sampleState = 'unavailable'
      else if (soloGames === 0) sampleState = 'insufficient'
      else sampleState = 'ready'
    }
    const canJudge = sampleState === 'ready' && soloWinRate != null && duoWinRate != null
    const verdict = canJudge ? verdictOf({ soloWins, soloGames, duoWins: row.duoWins, duoGames: row.duoGames }) : { verdict: null, label: null }
    const delta = soloWinRate != null && duoWinRate != null ? soloWinRate - duoWinRate : null
    return {
      puuid: row.puuid,
      name: row.name,
      gameName: row.gameName,
      tagLine: row.tagLine,
      rank: row.rank,
      lastPlayedAt: row.lastPlayedAt,
      duoGames: row.duoGames,
      duoWins: row.duoWins,
      duoLosses: row.duoLosses,
      duoWinRate,
      soloGames,
      soloWins,
      soloLosses: soloGames - soloWins,
      soloWinRate,
      delta,
      verdict: verdict.verdict,
      label: verdict.label,
      sampleState,
      soloFetchedAt: entry ? entry.fetchedAt || 0 : 0,
      soloStale: !!(entry && entry.status !== 'ok'),
      soloError: entry ? entry.error || null : null,
      soloFresh: soloStoreMod.isEntryFresh(entry, now, ttlMs)
    }
  })
  return {
    mode,
    selfPuuid,
    minDuoGames: list.minDuoGames,
    threshold: LABEL_THRESHOLD,
    qualifiedCount: teammates.length,
    excludedCount: list.excludedCount,
    friendCount: list.friendCount,
    friendsPlayedCount: list.friendsPlayedCount,
    teammates
  }
}

async function fetchPlayerModeRecords({
  puuid,
  selfPuuid,
  mode,
  serverId,
  http,
  fetchPage,
  existingRecords = [],
  limit = soloStoreMod.SOLO_LIMIT,
  pageSize = 1000,
  maxPages = 60
}) {
  const existingIds = new Set((existingRecords || []).map((record) => String(record.gameId)))
  const queues = MODE_QUEUES[mode] || []
  let collected = null
  let source = 'sgp-tag'
  let tagSupported = true

  try {
    collected = await collectStreams({
      streams: queues.map((queueId) => ({ key: String(queueId), tag: queueTag(queueId), cursor: 0, pages: 0, exhausted: false })),
      mode,
      puuid,
      existingIds,
      limit,
      pageSize,
      maxPages,
      fetchPage,
      http,
      serverId,
      incremental: existingRecords.length > 0
    })
  } catch (tagError) {
    collected = null
    source = 'sgp-scan'
    tagSupported = false
  }

  if (!collected) {
    collected = await collectStreams({
      streams: [{ key: 'all', tag: null, cursor: 0, pages: 0, exhausted: false }],
      mode,
      puuid,
      existingIds,
      limit,
      pageSize,
      maxPages,
      fetchPage,
      http,
      serverId,
      incremental: existingRecords.length > 0
    })
  }

  const incoming = []
  for (const item of collected.collected.values()) {
    const player = item.participants.find((p) => p.puuid === puuid)
    if (!player) continue
    incoming.push({
      gameId: item.game.gameId,
      creation: item.game.creation,
      queueId: item.game.queueId,
      gameMode: item.game.gameMode,
      win: player.win === true,
      selfPresent: item.participants.some((p) => p.puuid === selfPuuid)
    })
  }
  const records = soloStoreMod.mergeSoloRecords(existingRecords, incoming, { limit })
  return {
    records,
    added: Math.max(0, records.length - Math.min(existingRecords.length, limit)),
    source,
    tagSupported,
    capped: collected.capped,
    exhausted: collected.exhausted,
    partial: collected.partial,
    requests: collected.requests
  }
}

module.exports = {
  MIN_DUO_GAMES,
  LABEL_THRESHOLD,
  effectiveTeam,
  fmtName,
  listQualifiedTeammates,
  compareRates,
  verdictOf,
  getSoloEntryForMode,
  computeTeammateRows,
  fetchPlayerModeRecords,
  defaultDataDir: soloStoreMod.getDataDir
}
