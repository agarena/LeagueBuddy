'use strict'

// 四模式同步的全局扫描游标：记录未被过滤的 SGP 历史已扫描到哪个下标，
// 让窗口未满的模式可以分批继续补足历史，同时让后续刷新只抓最新页。

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const STORE_VERSION = 2
const LEGACY_VERSIONS = new Set([1, 2])
let dataDir = path.join(os.homedir(), '.leaguebuddy')
const memory = new Map()

function configure({ dataDir: dir } = {}) {
  if (dir) {
    dataDir = dir
    memory.clear()
  }
}

function sanitizeName(puuid) {
  return String(puuid || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'unknown'
}

function fileFor({ puuid, dataDir: dir } = {}) {
  return path.join(dir || dataDir, `lol-matches-scan-${sanitizeName(puuid)}.json`)
}

function createEmptyScanState({ puuid = null } = {}) {
  return {
    version: STORE_VERSION,
    puuid: puuid || null,
    scanNextIndex: 0,
    scanExhausted: false,
    headGameId: null,
    updatedAt: 0
  }
}

function loadScanState({ puuid, dataDir: dir } = {}) {
  const file = fileFor({ puuid, dataDir: dir })
  let stat = null
  try {
    stat = fs.statSync(file)
  } catch {
    return { state: createEmptyScanState({ puuid }), file, existed: false }
  }
  const cached = memory.get(file)
  if (cached && cached.mtimeMs === stat.mtimeMs) return { state: cached.state, file, existed: true }
  let state = null
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (raw && LEGACY_VERSIONS.has(raw.version) && typeof raw === 'object') {
      const legacyExhausted = raw.version === 1 && raw.scanExhausted === true
      state = {
        ...createEmptyScanState({ puuid }),
        ...raw,
        version: STORE_VERSION,
        puuid: raw.puuid || puuid || null,
        scanNextIndex: Number.isFinite(Number(raw.scanNextIndex)) ? Math.max(0, Number(raw.scanNextIndex)) : 0,
        // v1 的 exhausted 可能是单次空页/503 误判；升级到 v2 后先解除标记，下一次同步从原游标重新探测
        scanExhausted: legacyExhausted ? false : raw.scanExhausted === true,
        headGameId: raw.headGameId != null ? String(raw.headGameId) : null
      }
    }
  } catch {
    state = null
  }
  if (!state) state = createEmptyScanState({ puuid })
  memory.set(file, { state, mtimeMs: stat.mtimeMs })
  return { state, file, existed: true }
}

function saveScanState(state, { file, dataDir: dir, now = Date.now() } = {}) {
  const target = file || fileFor({ puuid: state.puuid, dataDir: dir })
  fs.mkdirSync(path.dirname(target), { recursive: true })
  state.version = STORE_VERSION
  state.updatedAt = now
  const tmp = `${target}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(state), 'utf8')
  fs.renameSync(tmp, target)
  memory.set(target, { state, mtimeMs: fs.statSync(target).mtimeMs })
  return target
}

module.exports = {
  STORE_VERSION,
  configure,
  getDataDir: () => dataDir,
  fileFor,
  createEmptyScanState,
  loadScanState,
  saveScanState
}