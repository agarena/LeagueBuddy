'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const ledgerMod = require('../core/matches/elo-ledger')

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'lb-elo-ledger-'))
}

function makeStore() {
  const store = { version: 1, puuid: 'self', games: {}, participants: {} }
  const add = (gameId, creation, win, queueId = 420, gameMode = 'CLASSIC') => {
    store.games[String(gameId)] = { gameId, queueId, gameMode, creation, durationSec: 1800, kind: 'matched', isRanked: queueId === 420 }
    store.participants[String(gameId)] = [
      { puuid: 'self', teamId: 100, championId: 1, kills: 1, deaths: 1, assists: 1, damageDealt: 1, goldEarned: 1, cs: 1, visionScore: 1, killParticipation: 0.5, win, remake: false, abort: false }
    ]
  }
  add(1, 50000, false)
  add(2, 150000, false)
  add(3, 250000, true)
  add(4, 350000, true, 450, 'ARAM')
  return store
}

test('账本读写与新增预测：同 scope 旧 pending 自动作废', () => {
  const dir = tempDir()
  const { ledger, existed } = ledgerMod.loadLedger({ puuid: 'self', dataDir: dir })
  assert.equal(existed, false)
  assert.equal(ledger.entries.length, 0)

  const first = ledgerMod.createPrediction(ledger, {
    scope: 'solo',
    now: 100000,
    probability: 0.58,
    low: 0.5,
    high: 0.66,
    confidence: 'weak',
    modelVersion: 'elo-v1',
    factors: [{ key: 'streak', label: '当前 2 连败', deltaPp: -3.1, contribution: -0.12, extra: 'ignored' }],
    predictedAtGameCount: 10
  })
  assert.equal(first.status, 'pending')
  assert.equal(first.factors.length, 1)
  assert.equal(first.factors[0].extra, undefined)

  const second = ledgerMod.createPrediction(ledger, { scope: 'solo', now: 120000, probability: 0.61 })
  assert.equal(first.status, 'void')
  assert.equal(first.voidReason, 'superseded')
  assert.equal(second.status, 'pending')

  // 其他 scope 的 pending 不受影响
  const other = ledgerMod.createPrediction(ledger, { scope: 'aram', now: 130000, probability: 0.47 })
  assert.equal(other.status, 'pending')
  assert.equal(second.status, 'pending')

  assert.throws(() => ledgerMod.createPrediction(ledger, { scope: 'solo', probability: 1.2 }), /预测概率无效/)

  const file = ledgerMod.saveLedger(ledger, { dataDir: dir })
  assert.ok(fs.existsSync(file))
  const reloaded = ledgerMod.loadLedger({ puuid: 'self', dataDir: dir })
  assert.equal(reloaded.existed, true)
  assert.equal(reloaded.ledger.entries.length, 3)
  assert.equal(reloaded.ledger.entries[1].status, 'pending')
})

test('结算：按 scope 与预测时间匹配下一局，幂等且不重复占用对局', () => {
  const dir = tempDir()
  const { ledger } = ledgerMod.loadLedger({ puuid: 'self', dataDir: dir })
  const store = makeStore()

  const p1 = ledgerMod.createPrediction(ledger, { scope: 'solo', now: 100000, probability: 0.6 })
  let result = ledgerMod.settleLedger(ledger, store, { now: 1000000 })
  assert.equal(result.settled, 1)
  assert.equal(result.pending, 0)
  assert.equal(p1.status, 'settled')
  assert.equal(p1.gameId, 2) // creation 150000 >= 100000，早于 250000
  assert.equal(p1.actualWin, false)
  assert.ok(Math.abs(p1.brier - 0.36) < 1e-12)
  assert.equal(p1.hit, false)

  // 幂等：再次结算不会改变
  result = ledgerMod.settleLedger(ledger, store, { now: 1100000 })
  assert.equal(result.settled, 0)
  assert.equal(p1.gameId, 2)

  // 新预测不能复用已结算过的 gameId，应落到第 3 局
  const p2 = ledgerMod.createPrediction(ledger, { scope: 'solo', now: 160000, probability: 0.55 })
  result = ledgerMod.settleLedger(ledger, store, { now: 1200000 })
  assert.equal(result.settled, 1)
  assert.equal(p2.gameId, 3)
  assert.equal(p2.actualWin, true)
  assert.equal(p2.hit, true)
  assert.ok(Math.abs(p2.brier - 0.45 * 0.45) < 1e-12)

  // aram 预测只看 aram 对局（第 4 局）
  const p3 = ledgerMod.createPrediction(ledger, { scope: 'aram', now: 300000, probability: 0.42 })
  result = ledgerMod.settleLedger(ledger, store, { now: 1300000 })
  assert.equal(result.settled, 1)
  assert.equal(p3.gameId, 4)
  assert.equal(p3.actualWin, true)
  assert.ok(Math.abs(p3.brier - 0.58 * 0.58) < 1e-12)

  const view = ledgerMod.ledgerView(ledger)
  const summary = view.summary
  assert.equal(summary.total, 3)
  assert.equal(summary.settled, 3)
  assert.equal(summary.pending, 0)
  assert.equal(summary.hitRate, 1 / 3) // p1 未命中，p2/p3 命中
  assert.ok(Math.abs(summary.brier - (0.36 + 0.2025 + 0.3364) / 3) < 1e-12)
  assert.ok(summary.logLoss > 0)
  assert.equal(view.entries[0].id, p3.id)
})

test('未开打时保持 pending，可手动作废', () => {
  const dir = tempDir()
  const { ledger } = ledgerMod.loadLedger({ puuid: 'self', dataDir: dir })
  const p = ledgerMod.createPrediction(ledger, { scope: 'solo', now: 999999, probability: 0.5 })
  const result = ledgerMod.settleLedger(ledger, makeStore(), { now: 2000000 })
  assert.equal(result.settled, 0)
  assert.equal(result.pending, 1)
  assert.equal(p.status, 'pending')

  assert.equal(ledgerMod.voidPending(ledger, { scope: 'solo', now: 2100000 }), 1)
  assert.equal(p.status, 'void')
  assert.equal(p.voidReason, 'manual')
  const empty = ledgerMod.ledgerView(ledger).summary
  assert.equal(empty.settled, 0)
  assert.equal(empty.hitRate, null)
  assert.equal(empty.brier, null)
})
