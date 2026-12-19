'use strict'

// 客户端好友列表（只读）：GET /lol-chat/v1/friends
// 连接时实时读取并落盘缓存；客户端未开时回退上次缓存，供战绩对局卡片标记「好友」。

const fs = require('node:fs')
const path = require('node:path')
const connection = require('../lcu/connection')
const { lcuRequest } = require('../lcu/api')
const modeStore = require('./mode-store')

const CACHE_FILE = 'lol-friends.json'
const MEM_TTL_MS = 60 * 1000
let memory = { at: 0, data: null }

function cacheFile(dataDir) {
  return path.join(dataDir || modeStore.getDataDir(), CACHE_FILE)
}

function normalizeFriend(raw) {
  if (!raw || typeof raw !== 'object') return null
  const puuid = raw.puuid ? String(raw.puuid) : ''
  const summonerId = Number(raw.summonerId ?? raw.id) || null
  if (!puuid && !summonerId) return null
  let gameName = String(raw.gameName || raw.name || raw.displayName || '').trim()
  let tagLine = String(raw.tagLine || raw.gameTag || '').trim()
  if (!tagLine && gameName.includes('#')) {
    const idx = gameName.lastIndexOf('#')
    tagLine = gameName.slice(idx + 1).trim()
    gameName = gameName.slice(0, idx).trim()
  }
  const displayName = gameName && tagLine ? `${gameName}#${tagLine}` : (gameName || puuid || String(summonerId || ''))
  return {
    puuid,
    summonerId,
    gameName,
    tagLine,
    name: displayName,
    availability: raw.availability ? String(raw.availability) : '',
    groupName: raw.groupName || raw.displayGroupName || '',
    icon: Number(raw.icon) || null
  }
}

function normalizeFriends(list) {
  const seen = new Set()
  const out = []
  for (const raw of Array.isArray(list) ? list : []) {
    const friend = normalizeFriend(raw)
    if (!friend) continue
    const key = friend.puuid || `sid:${friend.summonerId}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(friend)
  }
  return out
}

function readDisk(dataDir) {
  try {
    const raw = JSON.parse(fs.readFileSync(cacheFile(dataDir), 'utf8'))
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.friends)) return null
    return {
      puuid: raw.puuid || null,
      friends: normalizeFriends(raw.friends),
      fetchedAt: Number(raw.fetchedAt) || 0,
      source: 'cache',
      stale: true
    }
  } catch {
    return null
  }
}

function writeDisk(data, dataDir) {
  try {
    const file = cacheFile(dataDir)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.tmp`
    fs.writeFileSync(tmp, JSON.stringify({
      version: 1,
      puuid: data.puuid || null,
      fetchedAt: data.fetchedAt,
      friends: data.friends
    }), 'utf8')
    fs.renameSync(tmp, file)
  } catch {
    /* 写缓存失败不影响本次返回 */
  }
}

function clearFriendsCache() {
  memory = { at: 0, data: null }
}

function toFriendPuuids(input) {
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
  if (Array.isArray(input.friendPuuids)) return toFriendPuuids(input.friendPuuids)
  if (Array.isArray(input.friends)) return toFriendPuuids(input.friends)
  return new Set()
}

// 同步读取当前账号可用的好友快照：内存（本次刚拉取）优先，其次磁盘缓存；账号不一致视为不可用。
function getFriendSnapshot({ dataDir, selfPuuid } = {}) {
  const matchesSelf = (doc) => !doc || !selfPuuid || !doc.puuid || doc.puuid === selfPuuid
  if (memory.data && matchesSelf(memory.data)) {
    const friends = normalizeFriends(memory.data.friends)
    const friendPuuids = toFriendPuuids(friends)
    return {
      puuid: memory.data.puuid || null,
      friends,
      friendPuuids,
      fetchedAt: Number(memory.data.fetchedAt) || 0,
      source: 'lcu',
      stale: false
    }
  }
  const disk = readDisk(dataDir)
  if (disk && matchesSelf(disk)) {
    const friends = disk.friends
    return {
      puuid: disk.puuid || null,
      friends,
      friendPuuids: toFriendPuuids(friends),
      fetchedAt: disk.fetchedAt || 0,
      source: 'cache',
      stale: true
    }
  }
  return {
    puuid: null,
    friends: [],
    friendPuuids: new Set(),
    fetchedAt: 0,
    source: 'none',
    stale: true
  }
}

async function getFriends({ force = false, dataDir, selfPuuid } = {}, deps = {}) {
  const now = Date.now()
  const selfKey = selfPuuid ? String(selfPuuid) : null
  if (!force && memory.data && now - memory.at < MEM_TTL_MS && (!selfKey || !memory.data.puuid || memory.data.puuid === selfKey)) return memory.data
  const request = deps.request || lcuRequest
  const getConnection = deps.getConnection || connection.discover
  let error = null
  try {
    const conn = await getConnection({ force: false })
    if (!conn) {
      error = '客户端未连接'
    } else {
      const r = await request(conn, '/lol-chat/v1/friends', { timeout: 8000 })
      if (r && r.status === 200 && Array.isArray(r.json)) {
        const data = {
          puuid: (conn.summoner && conn.summoner.puuid) || deps.selfPuuid || selfPuuid || null,
          friends: normalizeFriends(r.json),
          fetchedAt: now,
          source: 'lcu',
          stale: false
        }
        memory = { at: now, data }
        writeDisk(data, dataDir)
        return data
      }
      error = r ? `好友列表接口返回 ${r.status}` : '好友列表读取失败'
    }
  } catch (e) {
    error = (e && e.message) || '好友列表读取失败'
  }
  const cached = readDisk(dataDir)
  if (cached && (!selfKey || !cached.puuid || cached.puuid === selfKey)) return { ...cached, error }
  return {
    puuid: null,
    friends: [],
    fetchedAt: 0,
    source: 'none',
    stale: true,
    error
  }
}

module.exports = {
  CACHE_FILE,
  normalizeFriend,
  normalizeFriends,
  getFriends,
  getFriendSnapshot,
  toFriendPuuids,
  clearFriendsCache,
  cacheFile
}
