'use strict'

const fs = require('node:fs')
const path = require('node:path')
const https = require('node:https')

const DEFAULT_URL = 'https://skin-advisor-58797.app.workbuddy.host/api/latest.json?sharecode=2SLFJLFSPC'
const CHECK_INTERVAL = 24 * 60 * 60 * 1000
const RETRY_AFTER_FAIL = 6 * 60 * 60 * 1000
const MAX_BYTES = 64 * 1024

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

function validate(obj) {
  if (!obj || obj.schemaVersion !== 1) return null
  const version = String(obj.version || '').trim()
  if (!/^\d+\.\d+\.\d+(?:[-+].+)?$/.test(version)) return null
  const downloadUrl = String(obj.downloadUrl || '')
  if (!/^https?:\/\//i.test(downloadUrl)) return null
  return {
    version,
    publishedAt: typeof obj.publishedAt === 'string' ? obj.publishedAt : '',
    notes: typeof obj.notes === 'string' ? obj.notes.slice(0, 8000) : '',
    downloadUrl,
    sha256: typeof obj.sha256 === 'string' ? obj.sha256 : '',
    size: Number(obj.size) || 0,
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
          return reject(new Error('HTTP ' + code))
        }
        let size = 0
        const chunks = []
        res.on('data', (d) => {
          size += d.length
          if (size > MAX_BYTES) {
            req.destroy()
            reject(new Error('数据过大'))
            return
          }
          chunks.push(d)
        })
        res.on('end', () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
          } catch {
            reject(new Error('不是合法 JSON'))
          }
        })
      }
    )
    req.on('timeout', () => req.destroy(new Error('请求超时')))
    req.on('error', reject)
  })
}

async function check(force = false) {
  if (!conf) {
    return { hasUpdate: false, currentVersion: '0.0.0', latest: null, error: '未初始化' }
  }
  const state = readJson(conf.stateFile) || {}
  const at = Number(state.at) || 0
  if (!force && lastResult && Date.now() - at < CHECK_INTERVAL) return lastResult
  if (!force && Date.now() - at < CHECK_INTERVAL) {
    return {
      hasUpdate: false,
      currentVersion: conf.currentVersion,
      latest: state.latest || null,
      skipped: true,
    }
  }

  try {
    const latest = validate(await requestJson(conf.url))
    if (!latest) throw new Error('版本信息格式不正确')
    const result = {
      hasUpdate: compareVersion(latest.version, conf.currentVersion) > 0,
      currentVersion: conf.currentVersion,
      latest,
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
      error: (e && e.message) || String(e),
    }
  }
}

module.exports = { configure, check, compareVersion, validate, DEFAULT_URL }
