'use strict'

const fs = require('node:fs')
const path = require('node:path')
const https = require('node:https')

const DEFAULT_URL = 'https://skin-advisor-58797.app.workbuddy.host/api/bili-map.json?sharecode=2SLFJLFSPC'
const CHECK_INTERVAL = 7 * 24 * 60 * 60 * 1000
const RETRY_AFTER_FAIL = 24 * 60 * 60 * 1000
const MAX_BYTES = 2 * 1024 * 1024
const MIN_ITEMS = 100

let conf = null
let cache = null

function configure({ bundledFile, userDataDir, url }) {
  conf = {
    bundledFile,
    userDataFile: path.join(userDataDir, 'data', 'bili-map.json'),
    lastCheckFile: path.join(userDataDir, 'data', 'bili-last-check.json'),
    url: url || DEFAULT_URL,
  }
  cache = null
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  } catch {
    return null
  }
}

function validate(obj) {
  if (!obj || obj.schemaVersion !== 1 || !obj.items || typeof obj.items !== 'object') return null
  const items = {}
  let n = 0
  for (const [k, v] of Object.entries(obj.items)) {
    const id = Number(k)
    if (!Number.isInteger(id) || id <= 0) continue
    const bvid = v && typeof v.bvid === 'string' ? v.bvid : ''
    if (!/^BV[0-9A-Za-z]{10}$/.test(bvid)) continue
    items[id] = { bvid, title: typeof v.title === 'string' ? v.title.slice(0, 120) : '' }
    n++
  }
  if (n < MIN_ITEMS) return null
  return {
    schemaVersion: 1,
    generatedAt: Number(obj.generatedAt) || 0,
    sourceMid: Number(obj.sourceMid) || 0,
    count: n,
    items,
  }
}

function getMap() {
  if (cache) return cache
  if (!conf) return { generatedAt: 0, sourceMid: 0, count: 0, items: {} }
  const bundled = validate(readJson(conf.bundledFile))
  const local = validate(readJson(conf.userDataFile))
  if (local && (!bundled || local.generatedAt >= bundled.generatedAt)) cache = local
  else cache = bundled
  return cache || { generatedAt: 0, sourceMid: 0, count: 0, items: {} }
}

function writeJsonAtomic(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = file + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(obj), 'utf8')
  fs.renameSync(tmp, file)
}

function requestJson(url, redirects = 3) {
  const mod = url.startsWith('https:') ? https : require('node:http')
  return new Promise((resolve, reject) => {
    const req = mod.get(
      url,
      {
        timeout: 12000,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'LeagueBuddy/1.0 (video map updater)',
        },
      },
      (res) => {
        const code = res.statusCode || 0
        if (code >= 300 && code < 400 && res.headers.location && redirects > 0) {
          res.resume()
          return resolve(requestJson(new URL(res.headers.location, url).href, redirects - 1))
        }
        if (code !== 200) {
          res.resume()
          return reject(new Error('HTTP ' + code))
        }
        let size = 0
        const chunks = []
        res.on('data', (d) => {
          size += d.length
          if (size > MAX_BYTES) {
            req.destroy()
            reject(new Error('数据超过 2MB'))
            return
          }
          chunks.push(d)
        })
        res.on('end', () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
          } catch (e) {
            reject(new Error('不是合法 JSON'))
          }
        })
      }
    )
    req.on('timeout', () => req.destroy(new Error('请求超时')))
    req.on('error', reject)
  })
}

async function refresh(force = false) {
  if (!conf) return { updated: false, skipped: true, count: 0, generatedAt: 0 }
  const last = readJson(conf.lastCheckFile) || {}
  const at = Number(last.at) || 0
  if (!force && Date.now() - at < CHECK_INTERVAL) {
    return { updated: false, skipped: true, count: getMap().count, generatedAt: getMap().generatedAt }
  }

  try {
    const remote = validate(await requestJson(conf.url))
    if (!remote) throw new Error('数据格式不正确')
    const local = getMap()
    if (local.generatedAt >= remote.generatedAt) {
      writeJsonAtomic(conf.lastCheckFile, { at: Date.now() })
      return { updated: false, count: local.count, generatedAt: local.generatedAt }
    }
    writeJsonAtomic(conf.userDataFile, remote)
    cache = remote
    writeJsonAtomic(conf.lastCheckFile, { at: Date.now() })
    return { updated: true, count: remote.count, generatedAt: remote.generatedAt }
  } catch (e) {

    writeJsonAtomic(conf.lastCheckFile, { at: Date.now() - CHECK_INTERVAL + RETRY_AFTER_FAIL })
    return {
      updated: false,
      count: getMap().count,
      generatedAt: getMap().generatedAt,
      error: (e && e.message) || String(e),
    }
  }
}

module.exports = { configure, getMap, refresh, validate, DEFAULT_URL, CHECK_INTERVAL }
