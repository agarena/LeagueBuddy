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

async function getFriends({ force = false, dataDir } = {}, deps = {}) {
  const now = Date.now()
  if (!force && memory.data && now - memory.at < MEM_TTL_MS) return memory.data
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
          puuid: (conn.summoner && conn.summoner.puuid) || deps.selfPuuid || null,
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
  if (cached) return { ...cached, error }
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
  clearFriendsCache,
  cacheFile
}
