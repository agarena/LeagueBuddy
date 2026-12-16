'use strict'

// 预测账本（paper trading）：记录每次「预测下一把」并在后续对局落地后结算。
// 文件：<dataDir>/elo-predictions-<puuid8>.json；独立于对局库，只存预测与对账结果。

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { normalizeScope, buildEloRows } = require('./elo-dataset')
const { clamp } = require('./elo-model')

const LEDGER_VERSION = 1
let dataDir = path.join(os.homedir(), '.leaguebuddy')

function configure({ dataDir: dir } = {}) {
  if (dir) dataDir = dir
}

function getDataDir() {
  return dataDir
}

function sanitizeName(puuid) {
  return String(puuid || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'unknown'
}

function fileFor(puuid, dir) {
  return path.join(dir || dataDir, `elo-predictions-${sanitizeName(puuid)}.json`)
}

function createEmptyLedger({ puuid = null } = {}) {
  return { version: LEDGER_VERSION, puuid: puuid || null, updatedAt: 0, entries: [] }
}

function loadLedger({ puuid, dataDir: dir } = {}) {
  const file = fileFor(puuid, dir)
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (!data || data.version !== LEDGER_VERSION || !Array.isArray(data.entries)) {
      return { ledger: createEmptyLedger({ puuid }), file, existed: false }
    }
    if (!data.puuid) data.puuid = puuid || null
    return { ledger: data, file, existed: true }
  } catch {
    return { ledger: createEmptyLedger({ puuid }), file, existed: false }
  }
}

function saveLedger(ledger, options = {}) {
  const target = options.file || fileFor(ledger.puuid || options.puuid, options.dataDir)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  ledger.updatedAt = Date.now()
  const tmp = `${target}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(ledger), 'utf8')
  fs.renameSync(tmp, target)
  return target
}

function logLossOf(probability, y) {
  const p = clamp(probability, 1e-6, 1 - 1e-6)
  return -(y * Math.log(p) + (1 - y) * Math.log(1 - p))
}

function compactFactors(factors) {
  if (!Array.isArray(factors)) return []
  return factors.slice(0, 6).map((row) => ({
    key: row.key,
    label: row.label,
    deltaPp: row.deltaPp,
    contribution: row.contribution
  }))
}

// 新增一条 pending 预测；同 scope 旧的 pending 自动作废。
function createPrediction(ledger, payload = {}) {
  const now = Number.isFinite(payload.now) ? payload.now : Date.now()
  const scope = normalizeScope(payload.scope)
  const probability = Number(payload.probability)
  if (!Number.isFinite(probability) || probability <= 0 || probability >= 1) {
    throw Object.assign(new Error('预测概率无效'), { code: 'BAD_PROBABILITY' })
  }
  for (const entry of ledger.entries) {
    if (entry.status === 'pending' && entry.scope === scope) {
      entry.status = 'void'
      entry.voidedAt = now
      entry.voidReason = 'superseded'
    }
  }
  const entry = {
    id: `p${now.toString(36)}-${ledger.entries.length + 1}`,
    type: 'personal',
    scope,
    createdAt: now,
    probability,
    low: Number.isFinite(payload.low) ? payload.low : null,
    high: Number.isFinite(payload.high) ? payload.high : null,
    confidence: payload.confidence || null,
    modelVersion: payload.modelVersion || null,
    factors: compactFactors(payload.factors),
    predictedAtGameCount: Number.isFinite(payload.predictedAtGameCount) ? payload.predictedAtGameCount : null,
    status: 'pending',
    gameId: null,
    actualWin: null,
    gameCreation: null,
    settledAt: null,
    brier: null,
    logLoss: null,
    hit: null
  }
  ledger.entries.push(entry)
  return entry
}

function voidPending(ledger, options = {}) {
  const now = Number.isFinite(options.now) ? options.now : Date.now()
  const scope = options.scope == null ? null : normalizeScope(options.scope)
  let count = 0
  for (const entry of ledger.entries) {
    if (entry.status !== 'pending') continue
    if (scope && entry.scope !== scope) continue
    entry.status = 'void'
    entry.voidedAt = now
    entry.voidReason = options.reason || 'manual'
    count += 1
  }
  return count
}

// 结算 pending：匹配该 scope 中 creation >= 预测时间 的最早有效对局（且未被其他预测结算占用）。
// 返回 { settled, pending, settledIds }；幂等。
function settleLedger(ledger, store, options = {}) {
  const now = Number.isFinite(options.now) ? options.now : Date.now()
  const pending = ledger.entries.filter((entry) => entry.status === 'pending')
  if (!pending.length || !store) return { settled: 0, pending: 0, settledIds: [] }

  const rowsCache = new Map()
  const rowsForScope = (scope) => {
    if (!rowsCache.has(scope)) {
      const ds = buildEloRows(store, { scope, selfPuuid: options.selfPuuid })
      rowsCache.set(scope, ds.rows.map((row) => ({ gameId: row.gameId, creation: row.creation, y: row.y })))
    }
    return rowsCache.get(scope)
  }
  const usedGameIds = new Set(
    ledger.entries.filter((entry) => entry.status === 'settled' && entry.gameId != null).map((entry) => String(entry.gameId))
  )
  const settledIds = []
  for (const entry of pending) {
    const rows = rowsForScope(entry.scope)
    const target = rows.find((row) => row.creation >= entry.createdAt && !usedGameIds.has(String(row.gameId)))
    if (!target) continue
    usedGameIds.add(String(target.gameId))
    entry.status = 'settled'
    entry.gameId = target.gameId
    entry.gameCreation = target.creation
    entry.actualWin = target.y === 1
    entry.settledAt = now
    entry.brier = (entry.probability - target.y) ** 2
    entry.logLoss = logLossOf(entry.probability, target.y)
    entry.hit = (entry.probability >= 0.5 ? 1 : 0) === target.y
    settledIds.push(entry.id)
  }
  return {
    settled: settledIds.length,
    pending: ledger.entries.filter((entry) => entry.status === 'pending').length,
    settledIds
  }
}

function summarizeLedger(ledger) {
  const entries = Array.isArray(ledger && ledger.entries) ? ledger.entries : []
  const settled = entries.filter((entry) => entry.status === 'settled')
  const pending = entries.filter((entry) => entry.status === 'pending')
  const voided = entries.filter((entry) => entry.status === 'void')
  const n = settled.length
  return {
    total: entries.length,
    settled: n,
    pending: pending.length,
    voided: voided.length,
    hits: n ? settled.filter((entry) => entry.hit).length : 0,
    hitRate: n ? settled.filter((entry) => entry.hit).length / n : null,
    brier: n ? settled.reduce((sum, entry) => sum + (Number.isFinite(entry.brier) ? entry.brier : 0), 0) / n : null,
    logLoss: n ? settled.reduce((sum, entry) => sum + (Number.isFinite(entry.logLoss) ? entry.logLoss : 0), 0) / n : null,
    coinBrier: 0.25,
    coinLogLoss: Math.log(2)
  }
}

function ledgerView(ledger) {
  const entries = [...(ledger.entries || [])].sort((a, b) => b.createdAt - a.createdAt)
  return {
    version: ledger.version,
    updatedAt: ledger.updatedAt || 0,
    summary: summarizeLedger(ledger),
    entries
  }
}

module.exports = {
  LEDGER_VERSION,
  configure,
  getDataDir,
  fileFor,
  createEmptyLedger,
  loadLedger,
  saveLedger,
  createPrediction,
  voidPending,
  settleLedger,
  summarizeLedger,
  ledgerView
}
