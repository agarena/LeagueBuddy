'use strict'

// 战绩展开区（阿卡丽 MatchCardDetails）所需的原始 SGP 数据：
// 按 gameId 读取 SUMMARY 与 DETAILS（逐分钟帧、事件、挑战数据），按账号数据目录磁盘缓存。
const fs = require('node:fs')
const path = require('node:path')

const connection = require('../lcu/connection')
const matchStore = require('./store')
const { createMatchContext } = require('./service')
const { MatchHistoryQueryHttpApi, URL_PLACEHOLDER_SUB_ID } = require('../vendor/akari/sgp')
const { toBasicInfo, toParticipants, toTeams, toFrames } = require('../vendor/akari/analysis')

const TTL_MS = 30 * 24 * 60 * 60 * 1000
const memory = new Map()

function resolveSubId(serverId, config) {
  if (config && typeof config.regionPathParam === 'string' && config.regionPathParam) return config.regionPathParam
  const id = String(serverId || '').toUpperCase()
  if (id.startsWith('TENCENT_')) return id.slice('TENCENT_'.length)
  return id
}

function cacheFile(dataDir, gameId) {
  return path.join(dataDir, `lol-match-akari-${gameId}.json`)
}

function readCache(dataDir, gameId) {
  const file = cacheFile(dataDir, gameId)
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (!parsed || Number(parsed.gameId) !== Number(gameId) || !parsed.summary || !parsed.details || !parsed.adapted) return null
    if (Date.now() - Number(parsed.fetchedAt || 0) > TTL_MS) return null
    return parsed
  } catch {
    return null
  }
}

function writeCache(dataDir, payload) {
  try {
    fs.mkdirSync(dataDir, { recursive: true })
    const file = cacheFile(dataDir, payload.gameId)
    const tmp = `${file}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(payload), 'utf8')
    fs.renameSync(tmp, file)
  } catch {
    /* 缓存写入失败不影响本次返回 */
  }
}

function wrapPayload(data) {
  if (!data || typeof data !== 'object') return null
  return data.json && typeof data.json === 'object' ? data : { json: data }
}

async function fetchBundle(gameId, { conn, serverId, dataDir } = {}) {
  const ctx = await createMatchContext({ conn, serverId })
  const subId = resolveSubId(ctx.serverId, ctx.config)
  const http = {
    get(url, cfg) {
      const next = typeof url === 'string' && url.includes(URL_PLACEHOLDER_SUB_ID)
        ? url.split(URL_PLACEHOLDER_SUB_ID).join(subId)
        : url
      return ctx.http.get(next, cfg)
    }
  }
  const api = new MatchHistoryQueryHttpApi(http)
  const [summaryRes, detailsRes] = await Promise.all([
    api.getGameSummaryByGameId(gameId, { __sgpServerId: ctx.serverId }),
    api.getGameDetailsByGameId(gameId, { __sgpServerId: ctx.serverId })
  ])
  const summaryData = wrapPayload(summaryRes && summaryRes.data)
  const detailsData = wrapPayload(detailsRes && detailsRes.data)
  if (!summaryData || !summaryData.json) {
    throw Object.assign(new Error('SGP 对局摘要为空'), { code: 'SGP_SUMMARY_EMPTY' })
  }
  if (!detailsData || !detailsData.json) {
    throw Object.assign(new Error('SGP 对局详情为空'), { code: 'SGP_DETAILS_EMPTY' })
  }
  const summary = { gameId: Number(gameId), source: 'sgp', data: summaryData }
  const details = { gameId: Number(gameId), source: 'sgp', data: detailsData }
  let adapted = null
  try {
    const basicInfo = toBasicInfo(summary)
    const participants = toParticipants(summary, basicInfo)
    const teams = toTeams(summary, basicInfo, participants)
    const frames = toFrames(details)
    adapted = { basicInfo, participants, teams, frames }
  } catch (err) {
    adapted = null
  }
  return {
    gameId: Number(gameId),
    fetchedAt: Date.now(),
    summary,
    details,
    adapted
  }
}

async function getAkariGameBundle(gameId, options = {}) {
  const id = Number(gameId)
  if (!Number.isFinite(id)) throw Object.assign(new Error('缺少 gameId'), { code: 'BAD_GAME_ID' })
  const dataDir = options.dataDir || matchStore.getDataDir()

  const cached = memory.get(`${dataDir}|${id}`) || readCache(dataDir, id)
  if (cached && !options.force && cached.adapted) {
    memory.set(`${dataDir}|${id}`, cached)
    return cached
  }

  const conn = await connection.discover({ force: false })
  if (!conn) {
    throw Object.assign(new Error('未检测到客户端，暂时无法读取对局详情'), { code: 'NO_CLIENT' })
  }
  const bundle = await fetchBundle(id, { conn, serverId: options.serverId, dataDir })
  memory.set(`${dataDir}|${id}`, bundle)
  writeCache(dataDir, bundle)
  return bundle
}

function clearMemory() {
  memory.clear()
}

module.exports = { getAkariGameBundle, clearMemory }
