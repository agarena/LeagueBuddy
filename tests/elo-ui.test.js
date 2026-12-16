'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const { transformSync } = require('esbuild')

function loadSource(relativePath, loader = 'js') {
  const filename = path.join(__dirname, '..', relativePath)
  const { code } = transformSync(fs.readFileSync(filename, 'utf8'), { loader, format: 'cjs', target: 'node18', jsx: 'automatic' })
  const loaded = new Module(filename, module)
  loaded.filename = filename
  loaded.paths = Module._nodeModulePaths(path.dirname(filename))
  loaded._compile(code, filename)
  return loaded.exports
}

test('概率/区间/百分点/时间格式化', () => {
  const elo = loadSource('src/lib/elo.js')
  assert.equal(elo.formatPercent(0.472), '47.2%')
  assert.equal(elo.formatPercent(null), '—')
  assert.equal(elo.formatPercent(0.5, 0), '50%')
  assert.equal(elo.formatPp(3.14), '+3.1pp')
  assert.equal(elo.formatPp(-2), '-2.0pp')
  assert.equal(elo.formatPp(null), '—')
  assert.equal(elo.formatInterval(0.404, 0.541), '40%–54%')
  assert.equal(elo.formatInterval(null, 0.5), '—')
  assert.equal(elo.formatSigned(0.25), '+0.25')
  assert.equal(elo.scopeLabel('ranked'), '排位单双')
  assert.equal(elo.scopeLabel('unknown'), 'unknown')
  const t = new Date(2026, 11, 16, 21, 5).getTime()
  assert.equal(elo.formatDateTime(t), '2026-12-16 21:05')
  assert.equal(elo.formatDateTime(null), '—')
})

test('信心档位 / 降级原因 / 结论徽章文案', () => {
  const elo = loadSource('src/lib/elo.js')
  assert.equal(elo.confidenceInfo('strong').label, '强信号')
  assert.equal(elo.confidenceInfo('weak').label, '弱信号')
  assert.equal(elo.confidenceInfo('unknown').cls, 'weak')
  assert.equal(elo.confidenceInfo('insufficient').label, '样本不足')
  assert.match(elo.describeFetchReason('NO_CLIENT'), /未检测到客户端/)
  assert.match(elo.describeFetchReason('SGP_RATE_LIMIT'), /频繁/)
  assert.match(elo.describeFetchReason('SOMETHING_ELSE'), /中性值/)
  assert.equal(elo.describeVerdict('evidence').label, '发现异常模式')
  assert.equal(elo.describeVerdict('no_evidence').label, '未发现显著证据')
})

test('预测账本按 scope 过滤并汇总命中率/Brier/LogLoss', () => {
  const elo = loadSource('src/lib/elo.js')
  const entries = [
    { id: 'a', scope: 'solo', status: 'settled', hit: true, brier: 0.2025, logLoss: 0.6, createdAt: 100 },
    { id: 'b', scope: 'solo', status: 'settled', hit: false, brier: 0.36, logLoss: 0.9, createdAt: 300 },
    { id: 'c', scope: 'solo', status: 'pending', createdAt: 200 },
    { id: 'd', scope: 'aram', status: 'settled', hit: true, brier: 0.1, logLoss: 0.2, createdAt: 400 },
    { id: 'e', scope: 'solo', status: 'void', createdAt: 50 }
  ]
  const filtered = elo.filterLedgerByScope(entries, 'solo')
  assert.deepEqual(filtered.map((e) => e.id), ['b', 'c', 'a', 'e'])
  const summary = elo.summarizeEntries(filtered)
  assert.equal(summary.total, 4)
  assert.equal(summary.settled, 2)
  assert.equal(summary.pending, 1)
  assert.equal(summary.voided, 1)
  assert.equal(summary.hits, 1)
  assert.equal(summary.hitRate, 0.5)
  assert.ok(Math.abs(summary.brier - (0.2025 + 0.36) / 2) < 1e-12)
  assert.ok(Math.abs(summary.logLoss - 0.75) < 1e-12)
  const empty = elo.summarizeEntries([])
  assert.equal(empty.hitRate, null)
  assert.equal(empty.brier, null)
  assert.equal(empty.logLoss, null)
})

test('账本条目状态文案', () => {
  const elo = loadSource('src/lib/elo.js')
  assert.equal(elo.entryStatusInfo({ status: 'pending' }).label, '待结算')
  assert.equal(elo.entryStatusInfo({ status: 'void', voidReason: 'superseded' }).detail, '被新的预测替换')
  const win = elo.entryStatusInfo({ status: 'settled', actualWin: true, hit: true })
  assert.equal(win.result, '胜')
  assert.equal(win.detail, '命中')
  assert.equal(win.hit, true)
  const loss = elo.entryStatusInfo({ status: 'settled', actualWin: false, hit: false })
  assert.equal(loss.result, '负')
  assert.equal(loss.detail, '未命中')
})
