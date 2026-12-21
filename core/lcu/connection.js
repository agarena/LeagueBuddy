'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { execFile, execFileSync } = require('node:child_process')

const CACHE_TTL = 4000
let cache = { at: 0, conn: null }

const os = require('node:os')
const CONN_CACHE_FILE = path.join(os.tmpdir(), 'lol-lcu-conn-cache.json')
const CONN_CACHE_TTL = 24 * 60 * 60 * 1000

function diagnosticCache(conn, at = Date.now()) {
  return {
    port: conn.port,
    region: conn.region || null,
    rsoPlatformId: conn.rsoPlatformId || null,
    at
  }
}

function sanitizeConnCache() {
  try {
    const raw = fs.readFileSync(CONN_CACHE_FILE, 'utf8').replace(/^\uFEFF/, '')
    const j = JSON.parse(raw)
    if (!j || !j.port || Date.now() - (j.at || 0) >= CONN_CACHE_TTL) {
      fs.rmSync(CONN_CACHE_FILE, { force: true })
      return
    }
    fs.writeFileSync(CONN_CACHE_FILE, JSON.stringify(diagnosticCache(j, j.at)), 'utf8')
  } catch {
    /* 没有缓存或无法清理 */
  }
}

function writeConnCache(conn) {
  try {
    fs.writeFileSync(CONN_CACHE_FILE, JSON.stringify(diagnosticCache(conn)), 'utf8')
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
  for (const d of listDrives()) {
    for (const r of rel) roots.push(`${d}\\${r}`)
  }

  for (const env of ['ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432']) {
    const b = process.env[env]
    if (b) {
      roots.push(path.join(b, 'Tencent', '英雄联盟', 'LeagueClient'))
      roots.push(path.join(b, 'Riot Games', 'League of Legends'))
    }
  }
  return [...new Set(roots.map((p) => path.join(p, 'lockfile')))]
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
  return { port, token, protocol: parts[4] || 'https', lockfile: file }
}

function parseUxCommandLine(line) {
  if (!line) return null
  const pick = (flag) => {
    const m = line.match(new RegExp(`${flag}=("[^"]+"|\\S+)`))
    return m ? m[1].replace(/^"|"$/g, '') : null
  }
  const port = Number(pick('--app-port'))
  const token = pick('--remoting-auth-token')
  if (!port || !token) return null
  const dir = pick('--install-directory') || pick('--product-install-directory')
  return {
    port,
    token,
    protocol: 'https',
    source: 'process',
    installDir: dir,
    region: pick('--region'),
    rsoPlatformId: pick('--rso_platform_id')
  }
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
          rsoPlatformId: (raw.match(/--rso_platform_id=([A-Za-z0-9_]+)/) || [])[1] || null,
        }
      }
    }
  }
  return null
}

function fromProcess() {
  return new Promise((resolve) => {
    const ps =
      "Get-CimInstance Win32_Process -Filter \"Name='LeagueClientUx.exe'\" " +
      '| Select-Object -ExpandProperty CommandLine'
    execFile(
      'powershell.exe',

      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps],
      { windowsHide: true, timeout: 12000, windowsVerbatimArguments: false },
      (err, stdout) => {
        if (err || !stdout) return resolve([])
        const list = String(stdout)
          .split(/\r?\n/)
          .map((line) => parseUxCommandLine(line.trim()))
          .filter(Boolean)
        resolve(list)
      }
    )
  })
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

let pendingDiscover = null

async function discover({ force = false } = {}) {
  if (!force && cache.conn && Date.now() - cache.at < CACHE_TTL) return cache.conn
  if (pendingDiscover) return pendingDiscover
  pendingDiscover = doDiscover({ force }).finally(() => {
    pendingDiscover = null
  })
  return pendingDiscover
}

async function withProcessRouting(conn) {
  if (!conn || (conn.region && conn.rsoPlatformId)) return conn
  const procs = await fromProcess()
  const proc = procs.find((item) => item && item.port === conn.port)
  if (!proc) return conn
  return {
    ...conn,
    region: conn.region || proc.region,
    rsoPlatformId: conn.rsoPlatformId || proc.rsoPlatformId
  }
}

async function verifyCandidate(conn) {
  if (!conn) return null
  const verified = await verify(conn)
  if (!verified) return null
  return withProcessRouting(verified)
}

async function doDiscover({ force = false } = {}) {

  sanitizeConnCache()

  let ok = null
  for (const file of lockfileCandidates()) {
    const conn = parseLockfile(file)
    if (!conn) continue
    ok = await verifyCandidate({ ...conn, source: 'lockfile' })
    if (ok) break
  }
  if (!ok) {
    for (const proc of await fromProcess()) {
      ok = await verifyCandidate(proc)
      if (ok) break
    }
  }
  if (!ok && process.env.LEAGUEBUDDY_LOG_FALLBACK === '1') {
    ok = await verifyCandidate(fromClientLogs())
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
      clientRunning: false,
      needsElevation: false,
      elevated,
      lockfile: present[0]?.file || empty[0]?.file || null,
      reason: '没检测到英雄联盟客户端，请先启动客户端并登录到大厅。',
    }
  }
  if (!present.length) {
    return {
      clientRunning: true,
      pid,
      needsElevation: !elevated,
      elevated,
      lockfile: empty[0]?.file || null,
      reason: elevated
        ? '客户端在运行，但 lockfile 为空。当前已经是管理员权限，仍然读不到凭据：请退出 WeGame 后直接启动客户端，登录到大厅再点右上角刷新。'
        : '客户端在运行，但 lockfile 为空（国服 TCLS 客户端常见），凭据只能从进程启动参数读取。请点「以管理员身份重启」，在 UAC 弹窗里选“是”。',
    }
  }
  return {
    clientRunning: true,
    pid,
    needsElevation: !elevated,
    elevated,
    lockfile: present[0].file,
    reason: elevated
      ? '检测到客户端但建立连接失败。当前已经是管理员权限，请重启客户端后点右上角刷新；如果由 WeGame 启动，试试退出 WeGame 后用客户端登录。'
      : '检测到客户端但建立连接失败，尝试以管理员身份重启本工具。',
  }
}

module.exports = { discover, verify, invalidate, parseLockfile, parseUxCommandLine, lockfileCandidates, diagnose, isElevated }
