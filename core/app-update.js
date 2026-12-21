'use strict'

const fs = require('node:fs')
const path = require('node:path')
const https = require('node:https')

const DEFAULT_URL = 'https://skin-advisor-58797.app.workbuddy.host/api/latest.json?sharecode=2SLFJLFSPC'
const CHECK_INTERVAL = 24 * 60 * 60 * 1000
const RETRY_AFTER_FAIL = 6 * 60 * 60 * 1000
const MAX_BYTES = 64 * 1024
const MAX_RELEASES = 30
const MAX_NOTES = 8000
const MAX_RELEASE_NOTES = 1600

let conf = null
let lastResult = null

function configure({ userDataDir, currentVersion, url }) {
  conf = {
    currentVersion: String(currentVersion || '0.0.0'),
    stateFile: path.join(userDataDir, 'data', 'app-update-check.json'),
    url: url || DEFAULT_URL,
  }
  lastResult = null
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  } catch {
    return null
  }
}

function writeJson(file, obj) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify(obj), 'utf8')
  } catch {
    /* 写不了就只影响节流 */
  }
}

function compareVersion(a, b) {
  const pa = String(a).split('-')[0].split('.').map((n) => parseInt(n, 10) || 0)
  const pb = String(b).split('-')[0].split('.').map((n) => parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0
    const y = pb[i] || 0
    if (x !== y) return x > y ? 1 : -1
  }
  return 0
}

function validVersion(value) {
  const version = String(value || '').trim()
  return /^\d+\.\d+\.\d+(?:[-+].+)?$/.test(version) ? version : ''
}

function normalizeSha256(value) {
  const raw = String(value || '').trim().toLowerCase()
  return /^[a-f0-9]{64}$/.test(raw) ? raw.toUpperCase() : ''
}

function normalizeDownloadUrl(value) {
  const raw = String(value || '').trim()
  if (!/^https?:\/\//i.test(raw)) return ''
  try {
    const u = new URL(raw)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return ''
    return raw
  } catch {
    return ''
  }
}

function validateRelease(item) {
  if (!item || typeof item !== 'object') return null
  const version = validVersion(item.version)
  if (!version) return null
  const downloadUrl = item.downloadUrl ? normalizeDownloadUrl(item.downloadUrl) : ''
  return {
    version,
    publishedAt: typeof item.publishedAt === 'string' ? item.publishedAt.slice(0, 64) : '',
    notes: typeof item.notes === 'string' ? item.notes.slice(0, MAX_RELEASE_NOTES) : '',
    ...(downloadUrl ? { downloadUrl } : {}),
    ...(normalizeSha256(item.sha256) ? { sha256: normalizeSha256(item.sha256) } : {}),
    ...(Number.isFinite(Number(item.size)) && Number(item.size) > 0 ? { size: Math.round(Number(item.size)) } : {}),
  }
}

function validate(obj) {
  if (!obj || obj.schemaVersion !== 1) return null
  const version = validVersion(obj.version)
  if (!version) return null
  const downloadUrl = normalizeDownloadUrl(obj.downloadUrl)
  if (!downloadUrl) return null
  const releases = Array.isArray(obj.releases)
    ? obj.releases
        .slice(0, MAX_RELEASES)
        .map(validateRelease)
        .filter(Boolean)
    : []
  return {
    version,
    publishedAt: typeof obj.publishedAt === 'string' ? obj.publishedAt.slice(0, 64) : '',
    notes: typeof obj.notes === 'string' ? obj.notes.slice(0, MAX_NOTES) : '',
    downloadUrl,
    sha256: normalizeSha256(obj.sha256),
    size: Math.max(0, Math.round(Number(obj.size) || 0)),
    releases,
  }
}

function requestJson(url, redirects = 3) {
  const mod = url.startsWith('https:') ? https : require('node:http')
  return new Promise((resolve, reject) => {
    const req = mod.get(
      url,
      {
        timeout: 10000,
        headers: { Accept: 'application/json', 'User-Agent': 'LeagueBuddy/' + (conf ? conf.currentVersion : '0') },
      },
      (res) => {
        const code = res.statusCode || 0
        if (code >= 300 && code < 400 && res.headers.location && redirects > 0) {
          res.resume()
          return resolve(requestJson(new URL(res.headers.location, url).href, redirects - 1))
        }
        if (code !== 200) {
          res.resume()
          return reject(Object.assign(new Error('HTTP ' + code), { code: 'UPDATE_CHECK_FAILED', status: code }))
        }
        let size = 0
        const chunks = []
        res.on('data', (d) => {
          size += d.length
          if (size > MAX_BYTES) {
            req.destroy()
            reject(Object.assign(new Error('数据过大'), { code: 'UPDATE_CHECK_FAILED' }))
            return
          }
          chunks.push(d)
        })
        res.on('end', () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
          } catch {
            reject(Object.assign(new Error('不是合法 JSON'), { code: 'UPDATE_CHECK_FAILED' }))
          }
        })
      }
    )
    req.on('timeout', () => req.destroy(Object.assign(new Error('请求超时'), { code: 'UPDATE_CHECK_FAILED' })))
    req.on('error', (err) => reject(Object.assign(err, { code: err.code || 'UPDATE_CHECK_FAILED' })))
  })
}

function getCachedLatest() {
  if (!conf) return null
  if (lastResult && lastResult.latest) return lastResult.latest
  const state = readJson(conf.stateFile) || {}
  return state.latest || null
}

async function check(force = false) {
  if (!conf) {
    return { hasUpdate: false, currentVersion: '0.0.0', latest: null, releases: [], error: '未初始化' }
  }
  const state = readJson(conf.stateFile) || {}
  const at = Number(state.at) || 0
  if (!force && lastResult && Date.now() - at < CHECK_INTERVAL) return lastResult
  if (!force && Date.now() - at < CHECK_INTERVAL) {
    const cached = state.latest || null
    return {
      hasUpdate: !!cached && compareVersion(cached.version, conf.currentVersion) > 0,
      currentVersion: conf.currentVersion,
      latest: cached,
      releases: (cached && cached.releases) || [],
      skipped: true,
    }
  }

  try {
    const latest = validate(await requestJson(conf.url))
    if (!latest) throw Object.assign(new Error('版本信息格式不正确'), { code: 'UPDATE_CHECK_FAILED' })
    const result = {
      hasUpdate: compareVersion(latest.version, conf.currentVersion) > 0,
      currentVersion: conf.currentVersion,
      latest,
      releases: latest.releases || [],
    }
    lastResult = result
    writeJson(conf.stateFile, { at: Date.now(), latest })
    return result
  } catch (e) {
    writeJson(conf.stateFile, {
      at: Date.now() - CHECK_INTERVAL + RETRY_AFTER_FAIL,
      latest: state.latest || null,
    })
    return {
      hasUpdate: false,
      currentVersion: conf.currentVersion,
      latest: state.latest || null,
      releases: (state.latest && state.latest.releases) || [],
      error: (e && e.message) || String(e),
      errorCode: 'UPDATE_CHECK_FAILED',
    }
  }
}

module.exports = { configure, check, compareVersion, validate, getCachedLatest, normalizeSha256, DEFAULT_URL, CHECK_INTERVAL, RETRY_AFTER_FAIL }
