'use strict'

const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { execFileSync } = require('node:child_process')
const processProbe = require('./process-probe')
const { parseUxCommandLine } = require('./ux-command-line')

const CACHE_TTL = 4000
const CLIENTS_CACHE_TTL = 1200
let cache = { at: 0, conn: null }
let clientsCache = { at: 0, data: null }
let pendingClients = null
let pendingDiscover = null
let extraInstallDirs = []
const LEGACY_CONN_CACHE_FILE = path.join(os.tmpdir(), 'lol-lcu-conn-cache.json')
let connCacheFile = LEGACY_CONN_CACHE_FILE
const CONN_CACHE_TTL = 24 * 60 * 60 * 1000

function configure({ userDataDir } = {}) {
  if (!userDataDir) return
  const nextFile = path.join(userDataDir, 'cache', 'lol-lcu-conn-cache.json')
  connCacheFile = nextFile
  try {
    if (path.resolve(nextFile) !== path.resolve(LEGACY_CONN_CACHE_FILE)) {
      fs.rmSync(LEGACY_CONN_CACHE_FILE, { force: true })
    }
  } catch {
    /* 清理旧临时缓存失败不影响启动 */
  }
}

function diagnosticCache(conn, at = Date.now()) {
  return {
    port: conn.port,
    region: conn.region || null,
    rsoPlatformId: conn.rsoPlatformId || null,
    at,
  }
}

function sanitizeConnCache() {
  try {
    const raw = fs.readFileSync(connCacheFile, 'utf8').replace(/^\uFEFF/, '')
    const j = JSON.parse(raw)
    if (!j || !j.port || Date.now() - (j.at || 0) >= CONN_CACHE_TTL) {
      fs.rmSync(connCacheFile, { force: true })
      return
    }
    fs.mkdirSync(path.dirname(connCacheFile), { recursive: true })
    fs.writeFileSync(connCacheFile, JSON.stringify(diagnosticCache(j, j.at)), 'utf8')
  } catch {
    /* 没有缓存或无法清理 */
  }
}

function writeConnCache(conn) {
  try {
    fs.mkdirSync(path.dirname(connCacheFile), { recursive: true })
    fs.writeFileSync(connCacheFile, JSON.stringify(diagnosticCache(conn)), 'utf8')
  } catch {
    /* 写不了就算了 */
  }
}

function listDrives() {
  const out = []
  for (const L of 'CDEFGHIJKLMNOPQRSTUVWXYZ') {
    try {
      if (fs.existsSync(`${L}:\\`)) out.push(`${L}:`)
    } catch {
      /* ignore */
    }
  }
  return out
}

function installDirCandidates() {
  const out = []
  const add = (dir) => {
    if (!dir) return
    const normalized = path.normalize(String(dir))
    for (const p of [
      path.join(normalized, 'lockfile'),
      path.join(normalized, 'LeagueClient', 'lockfile'),
      path.join(normalized, 'Game', 'lockfile'),
    ]) {
      if (!out.includes(p)) out.push(p)
    }
  }
  for (const dir of extraInstallDirs) add(dir)
  return out
}

function rememberInstallDir(dir) {
  if (!dir) return
  const normalized = path.normalize(String(dir))
  if (extraInstallDirs.includes(normalized)) return
  extraInstallDirs.unshift(normalized)
  if (extraInstallDirs.length > 8) extraInstallDirs.length = 8
}

function lockfileCandidates() {
  const rel = [
    'WeGameApps\\英雄联盟\\LeagueClient',
    'WeGameApps\\League of Legends\\LeagueClient',
    'Program Files\\Tencent\\英雄联盟\\LeagueClient',
    'Program Files (x86)\\Tencent\\英雄联盟\\LeagueClient',
    '腾讯游戏\\英雄联盟\\LeagueClient',
    'Tencent\\英雄联盟\\LeagueClient',
    'Games\\英雄联盟\\LeagueClient',
    'Game\\英雄联盟\\LeagueClient',
    'LOL\\LeagueClient',
    'Program Files\\Riot Games\\League of Legends',
    'Program Files (x86)\\Riot Games\\League of Legends',
    'Riot Games\\League of Legends',
    'Games\\Riot Games\\League of Legends',
  ]
  const roots = []
  const dynamic = installDirCandidates()
  for (const d of listDrives()) {
    for (const r of rel) {
      const candidate = path.join(`${d}\\`, r, 'lockfile')
      if (!roots.includes(candidate)) roots.push(candidate)
    }
  }
  for (const env of ['ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432']) {
    const b = process.env[env]
    if (b) {
      roots.push(path.join(b, 'Tencent', '英雄联盟', 'LeagueClient', 'lockfile'))
      roots.push(path.join(b, 'Riot Games', 'League of Legends', 'lockfile'))
    }
  }
  return [...new Set([...dynamic, ...roots])]
}

function parseLockfile(file) {
  let raw
  try {
    raw = fs.readFileSync(file, 'utf8').trim()
  } catch {
    return null
  }
  if (!raw) return null
  const parts = raw.split(':')
  if (parts.length < 5) return null
  const port = Number(parts[2])
  const token = parts[3]
  if (!port || !token) return null
  return { port, token, protocol: parts[4] || 'https', lockfile: file, pid: null }
}

function fromClientLogs() {
  const dirs = [...new Set(lockfileCandidates().map((file) => path.dirname(file)))]
  for (const dir of dirs) {
    let files = []
    try {
      files = fs.readdirSync(dir)
        .filter((name) => /LeagueClientUx\.log$/i.test(name))
        .map((name) => {
          try {
            return { file: path.join(dir, name), mtime: fs.statSync(path.join(dir, name)).mtimeMs }
          } catch {
            return null
          }
        })
        .filter(Boolean)
        .sort((a, b) => b.mtime - a.mtime)
    } catch {
      continue
    }
    for (const entry of files.slice(0, 3)) {
      let raw = ''
      try {
        if (fs.statSync(entry.file).size > 30 * 1024 * 1024) continue
        raw = fs.readFileSync(entry.file, 'utf8')
      } catch {
        continue
      }
      const ports = [...raw.matchAll(/--app-port=(\d+)/g)]
      const tokens = [...raw.matchAll(/--remoting-auth-token=([^\s"&]+)/g)]
      const port = Number(ports.length ? ports[ports.length - 1][1] : 0)
      const token = tokens.length ? tokens[tokens.length - 1][1] : ''
      if (port && token) {
        return {
          port,
          token,
          protocol: 'https',
          source: 'client-log',
          region: (raw.match(/--region=([A-Za-z0-9_]+)/) || [])[1] || null,
          rsoPlatformId: (raw.match(/--rso[_-]platform[_-]id=([A-Za-z0-9_]+)/) || [])[1] || null,
          originalRsoPlatformId: (raw.match(/--rso[_-]original[_-]platform[_-]id=([A-Za-z0-9_]+)/) || [])[1] || null,
        }
      }
    }
  }
  return null
}

async function verify(conn, timeout = 4000) {
  if (!conn) return null
  try {
    const { lcuRequest } = require('./api')
    const r = await lcuRequest(conn, '/lol-summoner/v1/current-summoner', { timeout })
    if (r.status !== 200 || !r.json) return null
    return { ...conn, summoner: r.json }
  } catch {
    return null
  }
}

function clientKey(client) {
  return `${client.port || ''}:${client.pid || ''}:${client.lockfile || ''}`
}

async function probeClients({ force = false } = {}) {
  if (!force && clientsCache.data && Date.now() - clientsCache.at < CLIENTS_CACHE_TTL) return clientsCache.data
  if (pendingClients) return pendingClients
  pendingClients = (async () => {
    let proc = { ok: false, clients: [], uxProcessCount: 0, clientProcessCount: 0, hasClientWithoutCommandLine: false, error: '' }
    try {
      proc = await processProbe.probeClients({ force })
    } catch (error) {
      proc.error = (error && error.message) || String(error)
    }
    for (const c of proc.clients) rememberInstallDir(c.installDir)
    const byPid = new Map()
    for (const c of proc.clients) byPid.set(c.pid, c)
    const byPort = new Map()
    for (const c of proc.clients) byPort.set(c.port, c)

    const lockClients = []
    for (const file of lockfileCandidates()) {
      const conn = parseLockfile(file)
      if (!conn) continue
      rememberInstallDir(path.dirname(file))
      const procMatch = byPort.get(conn.port) || null
      lockClients.push({
        ...conn,
        pid: procMatch ? procMatch.pid : null,
        source: 'lockfile',
        region: procMatch ? procMatch.region : null,
        rsoPlatformId: procMatch ? procMatch.rsoPlatformId : null,
        originalRsoPlatformId: procMatch ? procMatch.originalRsoPlatformId || null : null,
        installDir: procMatch ? procMatch.installDir : path.dirname(file),
      })
    }
    const merged = []
    const seen = new Set()
    for (const c of [...lockClients, ...proc.clients]) {
      const key = c.port ? `port:${c.port}` : clientKey(c)
      if (seen.has(key)) continue
      seen.add(key)
      merged.push(c)
    }
    const data = {
      ok: proc.ok || merged.length > 0,
      clients: merged,
      uxProcessCount: proc.uxProcessCount || 0,
      clientProcessCount: proc.clientProcessCount || 0,
      hasClientWithoutCommandLine: !!proc.hasClientWithoutCommandLine,
      elevated: isElevated(),
      error: proc.error || '',
      at: Date.now(),
    }
    clientsCache = { at: Date.now(), data }
    return data
  })().finally(() => {
    pendingClients = null
  })
  return pendingClients
}

async function discover({ force = false } = {}) {
  if (!force && cache.conn && Date.now() - cache.at < CACHE_TTL) return cache.conn
  if (pendingDiscover) return pendingDiscover
  pendingDiscover = doDiscover({ force }).finally(() => {
    pendingDiscover = null
  })
  return pendingDiscover
}

async function doDiscover({ force = false } = {}) {
  sanitizeConnCache()
  const probed = await probeClients({ force })
  let ok = null
  for (const candidate of probed.clients) {
    const verified = await verify(candidate)
    if (verified) {
      ok = verified
      break
    }
  }
  if (!ok && !probed.clients.length && !probed.elevated) {
    // Process query may be blocked for non-admin process; try lockfile again with direct verify candidates
    for (const file of lockfileCandidates()) {
      const conn = parseLockfile(file)
      if (!conn) continue
      const verified = await verify({ ...conn, source: 'lockfile' })
      if (verified) {
        ok = verified
        break
      }
    }
  }
  if (!ok && process.env.LEAGUEBUDDY_LOG_FALLBACK === '1') {
    ok = await verify(fromClientLogs())
  }
  if (!ok) {
    cache = { at: Date.now(), conn: null }
    return null
  }
  writeConnCache(ok)
  cache = { at: Date.now(), conn: ok }
  return ok
}

function invalidate() {
  cache = { at: 0, conn: null }
  clientsCache = { at: 0, data: null }
}

let elevatedCache = null

function isElevated() {
  if (elevatedCache != null) return elevatedCache
  const probe = (cmd, args) => {
    try {
      execFileSync(cmd, args, { stdio: 'ignore', timeout: 4000, windowsHide: true })
      return true
    } catch {
      return false
    }
  }
  elevatedCache = probe('fltmc', []) || probe('net', ['session'])
  return elevatedCache
}

function diagnose() {
  const elevated = isElevated()
  const lfs = lockfileCandidates().map((f) => {
    let size = -1
    try {
      size = fs.statSync(f).size
    } catch {
      /* not found */
    }
    return { file: f, exists: size >= 0, size }
  })
  const present = lfs.filter((l) => l.exists && l.size > 0)
  const empty = lfs.filter((l) => l.exists && l.size === 0)

  let clientRunning = false
  let pid = null
  try {
    const out = execFileSync(
      'tasklist',
      ['/FI', 'IMAGENAME eq LeagueClientUx.exe', '/FO', 'CSV', '/NH'],
      { encoding: 'utf8', timeout: 6000, windowsHide: true }
    )
    if (/LeagueClientUx\.exe/i.test(out)) {
      clientRunning = true
      const m = out.match(/"LeagueClientUx\.exe","(\d+)"/i)
      if (m) pid = Number(m[1])
    }
  } catch {
    /* tasklist 不可用时忽略 */
  }

  if (!clientRunning) {
    return {
      code: 'CLIENT_NOT_RUNNING',
      clientRunning: false,
      needsElevation: false,
      elevated,
      lockfile: present[0]?.file || empty[0]?.file || null,
      reason: '没检测到英雄联盟客户端，请先启动 WeGame 并登录英雄联盟。',
    }
  }
  if (!present.length) {
    return {
      code: elevated ? 'LOCKFILE_EMPTY' : 'CLIENT_RUNNING_NO_ACCESS',
      clientRunning: true,
      pid,
      needsElevation: !elevated,
      elevated,
      lockfile: empty[0]?.file || null,
      reason: elevated
        ? '客户端在运行，但 lockfile 为空。请退出 WeGame 后重新登录英雄联盟，等待客户端进入大厅。'
        : '客户端在运行，但 lockfile 为空（国服客户端常见），凭据只能从进程启动参数读取。请点「以管理员身份重启」，在 UAC 弹窗里选“是”。',
    }
  }
  return {
    code: 'LCU_CONNECT_FAILED',
    clientRunning: true,
    pid,
    needsElevation: !elevated,
    elevated,
    lockfile: present[0].file,
    reason: elevated
      ? '检测到客户端但建立连接失败。请重启英雄联盟客户端后重试。'
      : '检测到客户端但建立连接失败，尝试以管理员身份重启本工具。',
  }
}

module.exports = {
  configure,
  discover,
  verify,
  invalidate,
  parseLockfile,
  parseUxCommandLine,
  lockfileCandidates,
  diagnose,
  isElevated,
  probeClients,
  getConnCacheFile: () => connCacheFile,
}
