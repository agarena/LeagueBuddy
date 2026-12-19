import fs from 'node:fs'
import path from 'node:path'
import https from 'node:https'
import http from 'node:http'
import { fileURLToPath } from 'node:url'
import { parseStamp, parseZipName } from './release-stamp.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SITE = path.join(ROOT, 'site')
const MAX_HOURS = 2
const HOUR_MS = 3600 * 1000

function request(url, { method = 'GET', maxBytes = 1024 * 1024, redirects = 3 } = {}) {
  const mod = url.startsWith('https:') ? https : http
  return new Promise((resolve, reject) => {
    const req = mod.request(url, { method, timeout: 15000, headers: { 'User-Agent': 'LeagueBuddy-release-check' } }, (res) => {
      const code = res.statusCode || 0
      if (code >= 300 && code < 400 && res.headers.location && redirects > 0) {
        res.resume()
        return resolve(request(new URL(res.headers.location, url).href, { method, maxBytes, redirects: redirects - 1 }))
      }
      const chunks = []
      let size = 0
      res.on('data', (chunk) => {
        size += chunk.length
        if (method === 'HEAD') return
        if (size > maxBytes) {
          req.destroy()
          reject(new Error(`${method} ${url} 响应体过大`))
          return
        }
        chunks.push(chunk)
      })
      res.on('end', () => resolve({ status: code, headers: res.headers, body: Buffer.concat(chunks) }))
    })
    req.on('timeout', () => req.destroy(new Error(`请求超时：${url}`)))
    req.on('error', reject)
    req.end()
  })
}

function formatDiff(ms) {
  const sign = ms >= 0 ? '+' : '-'
  const abs = Math.abs(ms)
  const hours = Math.floor(abs / HOUR_MS)
  const minutes = Math.round((abs % HOUR_MS) / 60000)
  return `${sign}${hours}h${String(minutes).padStart(2, '0')}m`
}

const local = JSON.parse(fs.readFileSync(path.join(SITE, 'api/latest.json'), 'utf8'))
const failures = []
const check = (ok, message) => {
  console.log(`${ok ? '✓' : '✗'} ${message}`)
  if (!ok) failures.push(message)
}

const localZipName = decodeURIComponent(String(local.downloadUrl || '').split('/').pop().split('?')[0])
const parsedName = parseZipName(localZipName)
check(Boolean(parsedName), `本地包名带合法时间戳后缀：${localZipName}`)
if (parsedName) check(parsedName.version === local.version, `包名版本 ${parsedName.version} 与 latest.json 版本 ${local.version} 一致`)
const packageStampMs = parsedName ? parseStamp(parsedName.stamp) : null
const localZipPath = path.join(SITE, 'assets/downloads', localZipName)
const localZipExists = fs.existsSync(localZipPath)
if (localZipExists) check(fs.statSync(localZipPath).size === local.size, `本地 zip 大小与 latest.json 一致（${local.size} B）`)

const base = new URL(local.downloadUrl)
const sharecode = base.searchParams.get('sharecode')
const withShare = (pathname) => `${base.origin}${pathname}${sharecode ? `?sharecode=${encodeURIComponent(sharecode)}` : ''}`
const indexUrl = withShare('/')
const latestUrl = withShare('/api/latest.json')
const zipUrl = withShare('/assets/downloads/' + encodeURIComponent(localZipName))

const [indexRes, latestRes, zipRes] = await Promise.all([
  request(indexUrl),
  request(latestUrl),
  request(zipUrl, { method: 'HEAD' }).catch(() => request(zipUrl, { method: 'GET', maxBytes: 1 })),
])

check(indexRes.status === 200, `线上首页可访问（HTTP ${indexRes.status}）`)
check(latestRes.status === 200, `线上 latest.json 可访问（HTTP ${latestRes.status}）`)

let online = null
if (latestRes.status === 200) {
  try {
    online = JSON.parse(latestRes.body.toString('utf8'))
  } catch {
    check(false, '线上 latest.json 不是合法 JSON')
  }
}
if (online) {
  check(online.version === local.version, `线上版本 ${online.version} 与本地 ${local.version} 一致`)
  const onlineZipName = decodeURIComponent(String(online.downloadUrl || '').split('/').pop().split('?')[0])
  check(onlineZipName === localZipName, `线上下载文件名 ${onlineZipName} 与本地 ${localZipName} 一致`)
  check(online.sha256 === local.sha256, '线上 latest.json 的 SHA256 与本地一致')
  check(online.size === local.size, `线上 latest.json 的大小 ${online.size} 与本地 ${local.size} 一致`)
}

if (indexRes.status === 200) {
  const html = indexRes.body.toString('utf8')
  check(html.includes(localZipName), `线上首页引用了最新包名 ${localZipName}`)
  check(html.includes(`v${local.version}`), `线上首页显示版本 v${local.version}`)
}

check(zipRes.status === 200, `线上 zip 可访问（HTTP ${zipRes.status}）`)
if (zipRes.status === 200) {
  const length = Number(zipRes.headers['content-length'])
  check(length === local.size, `线上 zip Content-Length ${length} 与本地大小 ${local.size} 一致`)
}

const lastModifiedSources = [
  ['首页', indexRes.headers['last-modified']],
  ['latest.json', latestRes.headers['last-modified']],
]
for (const [label, header] of lastModifiedSources) {
  const siteMs = header ? Date.parse(header) : NaN
  if (!Number.isFinite(siteMs)) {
    check(false, `线上 ${label} 缺少可解析的 Last-Modified`)
    continue
  }
  if (packageStampMs == null) {
    check(false, `无法计算包时间戳与线上 ${label} 的时间差`)
    continue
  }
  const diff = packageStampMs - siteMs
  const ok = Math.abs(diff) <= MAX_HOURS * HOUR_MS
  check(ok, `包时间戳与线上 ${label} 更新时间的差值为 ${formatDiff(diff)}（要求 ≤ ${MAX_HOURS} 小时；文件时间 ${header}）`)
}

if (failures.length) {
  console.error(`\n线上校验未通过：${failures.length} 项失败。`)
  process.exitCode = 1
} else {
  console.log(`\n线上校验通过：包 ${localZipName} 为线上最新版本。`)
}
