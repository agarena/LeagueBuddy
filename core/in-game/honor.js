'use strict'

// 对局结算自动点赞：归一化客户端点赞投票（/lol-honor-v2/v1/ballot/）并按 Akari
// auto-gameflow honor-controller 的选择顺序产出点赞目标：房间内己方 → 非房间己方 → 非房间对方。
// 纯数据模块，网络请求由调用方发送：/lol-honor/v1/honor 与 /lol-honor/v1/ballot。

const HONOR_TYPE = 'HEART'

function normalizeHonorBallot(raw) {
  if (!raw || typeof raw !== 'object') return null
  const gameId = raw.gameId != null ? String(raw.gameId) : ''
  if (!gameId || gameId === '0' || gameId === 'null') return null
  const allies = (Array.isArray(raw.eligibleAllies) ? raw.eligibleAllies : [])
    .filter((player) => player && !player.botPlayer && player.puuid)
    .map((player) => String(player.puuid))
  const opponents = (Array.isArray(raw.eligibleOpponents) ? raw.eligibleOpponents : [])
    .filter((player) => player && !player.botPlayer && player.puuid)
    .map((player) => String(player.puuid))
  const votes = Math.max(0, Number(raw.votePool && raw.votePool.votes != null ? raw.votePool.votes : raw.votes) || 0)
  return { gameId, allies, opponents, votes }
}

function honorKey(ballot) {
  if (!ballot) return ''
  return `${ballot.gameId}|${ballot.votes}|${ballot.allies.join(',')}|${ballot.opponents.join(',')}`
}

function normalizeEogMembers(eogStatus) {
  if (!eogStatus || typeof eogStatus !== 'object') return []
  const out = new Set()
  for (const key of ['eogPlayers', 'leftPlayers', 'readyPlayers']) {
    for (const value of Array.isArray(eogStatus[key]) ? eogStatus[key] : []) {
      if (value) out.add(String(value))
    }
  }
  return [...out]
}

function shuffleTake(list, count, rng = Math.random) {
  const arr = [...list]
  const n = Math.min(Math.max(0, count), arr.length)
  for (let i = 0; i < n; i += 1) {
    const j = i + Math.floor(rng() * (arr.length - i))
    const swap = arr[i]
    arr[i] = arr[j]
    arr[j] = swap
  }
  return arr.slice(0, n)
}

function pickHonorCandidates({ ballot, lobbyMembers = [], rng = Math.random } = {}) {
  if (!ballot) return []
  const votes = Math.max(0, Number(ballot.votes) || 0)
  if (!votes) return []
  const members = new Set((Array.isArray(lobbyMembers) ? lobbyMembers : []).map(String))
  const picked = []
  const lobbyAllies = ballot.allies.filter((puuid) => members.has(puuid))
  const firstBatch = Math.min(votes, lobbyAllies.length)
  if (firstBatch > 0) picked.push(...shuffleTake(lobbyAllies, firstBatch, rng))
  const remainingAfterFirst = votes - picked.length
  if (remainingAfterFirst > 0) {
    const otherAllies = ballot.allies.filter((puuid) => !members.has(puuid) && !picked.includes(puuid))
    const secondBatch = Math.min(remainingAfterFirst, otherAllies.length)
    if (secondBatch > 0) picked.push(...shuffleTake(otherAllies, secondBatch, rng))
  }
  const remainingAfterSecond = votes - picked.length
  if (remainingAfterSecond > 0) {
    const otherOpponents = ballot.opponents.filter((puuid) => !members.has(puuid) && !picked.includes(puuid))
    const thirdBatch = Math.min(remainingAfterSecond, otherOpponents.length)
    if (thirdBatch > 0) picked.push(...shuffleTake(otherOpponents, thirdBatch, rng))
  }
  return picked
}

function buildHonorPlan({ ballot, lobbyMembers = [], rng = Math.random } = {}) {
  const candidates = pickHonorCandidates({ ballot, lobbyMembers, rng })
  return {
    gameId: ballot ? ballot.gameId : '',
    honorType: HONOR_TYPE,
    candidates,
    requests: candidates.map((puuid) => ({
      method: 'POST',
      path: '/lol-honor/v1/honor',
      body: { honorType: HONOR_TYPE, recipientPuuid: puuid },
    })),
  }
}

function honorBallotRequest() {
  return { method: 'POST', path: '/lol-honor/v1/ballot', body: null }
}

module.exports = {
  HONOR_TYPE,
  normalizeHonorBallot,
  honorKey,
  normalizeEogMembers,
  pickHonorCandidates,
  buildHonorPlan,
  honorBallotRequest,
}
