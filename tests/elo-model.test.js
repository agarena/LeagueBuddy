'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')

const model = require('../core/matches/elo-model')

test('逻辑回归能恢复已知方向的权重并给出稳定预测', () => {
  const rand = model.mulberry32(7)
  const rows = []
  for (let i = 0; i < 3000; i += 1) {
    const x1 = rand() * 2 - 1
    const x2 = rand() * 2 - 1
    const p = model.sigmoid(0.8 * x1 - 0.7 * x2 + 0.3)
    rows.push({ y: rand() < p ? 1 : 0, features: { x1, x2 } })
  }
  const fitted = model.trainLogistic(rows, ['x1', 'x2'], { l2: 0.01 })
  assert.equal(fitted.converged, true)
  assert.ok(fitted.weights[0] > 0.2, `x1 权重应为正，实际 ${fitted.weights[0]}`)
  assert.ok(fitted.weights[1] < -0.2, `x2 权重应为负，实际 ${fitted.weights[1]}`)
  assert.ok(Math.abs(fitted.intercept - 0.3) < 0.2, `截距应接近 0.3，实际 ${fitted.intercept}`)

  const p = model.predictLogistic(fitted, { x1: 0.5, x2: -0.5 })
  const expected = model.sigmoid(0.8 * 0.5 - 0.7 * -0.5 + 0.3)
  assert.ok(Math.abs(p - expected) < 0.08, `${p} vs ${expected}`)
})

test('预测区间包含点估计且系数不确定性产生非零宽度', () => {
  const rows = []
  for (let i = 0; i < 120; i += 1) {
    const x = (i % 11) / 10 - 0.5
    rows.push({ y: i % 3 === 0 ? 1 : 0, features: { x } })
  }
  const fitted = model.trainLogistic(rows, ['x'], { l2: 1 })
  const out = model.predictWithInterval(fitted, { x: 0.2 })
  assert.ok(out.low <= out.probability && out.probability <= out.high)
  assert.ok(out.probability > 0.01 && out.probability < 0.99)
  assert.ok(out.se > 0)
  assert.ok(out.high > out.low)
})

test('因子贡献方向与加权贡献一致', () => {
  const rows = []
  const rand = model.mulberry32(11)
  for (let i = 0; i < 600; i += 1) {
    const x1 = rand() * 2 - 1
    rows.push({ y: rand() < model.sigmoid(x1) ? 1 : 0, features: { x1 } })
  }
  const fitted = model.trainLogistic(rows, ['x1'], { l2: 0.1 })
  const contribs = model.factorContributions(fitted, { x1: 0.9 })
  assert.equal(contribs.length, 1)
  assert.ok(contribs[0].contribution > 0)
  assert.ok(contribs[0].deltaPp > 0)
  const stats = model.coefficientStats(fitted)
  assert.equal(stats.rows.length, 1)
  assert.ok(stats.rows[0].ci95[0] <= stats.rows[0].coefStd && stats.rows[0].coefStd <= stats.rows[0].ci95[1])
  assert.ok(stats.rows[0].significant)
})

test('walk-forward 预测严格因果且基线口径正确', () => {
  const rows = []
  const rand = model.mulberry32(23)
  for (let i = 0; i < 100; i += 1) {
    const x = rand() * 2 - 1
    rows.push({ gameId: 1000 + i, y: rand() < model.sigmoid(x * 2) ? 1 : 0, features: { x }, meta: { x } })
  }
  const { predictions } = model.walkForwardLogistic(rows, ['x'], { minTrain: 40, refitEvery: 10, l2: 0.5 })
  assert.equal(predictions.length, 60)
  assert.equal(predictions[0].index, 40)
  const priorWins = rows.slice(0, 40).reduce((a, r) => a + r.y, 0)
  assert.ok(Math.abs(predictions[0].pBase - (priorWins + 1) / 42) < 1e-12)
  assert.equal(predictions[0].pCoin, 0.5)
  assert.ok(predictions.every((row) => row.p > 0 && row.p < 1))

  // 改动最后一行不影响之前所有预测（无未来信息泄漏）
  const mutated = rows.map((row) => ({ ...row }))
  mutated[99] = { ...mutated[99], y: 1 - mutated[99].y, features: { x: 99 } }
  const again = model.walkForwardLogistic(mutated, ['x'], { minTrain: 40, refitEvery: 10, l2: 0.5 }).predictions
  assert.deepEqual(predictions.slice(0, -1), again.slice(0, -1))
})

test('指标、校准与显著性判定', () => {
  assert.equal(model.brierScore([]), null)
  const preds = [
    { y: 1, p: 0.8 },
    { y: 0, p: 0.2 },
    { y: 1, p: 0.6 },
    { y: 0, p: 0.4 }
  ]
  const brier = model.brierScore(preds)
  assert.ok(Math.abs(brier - (0.04 + 0.04 + 0.16 + 0.16) / 4) < 1e-12)
  assert.ok(Math.abs(model.accuracy(preds) - 1) < 1e-12)
  const auc = model.aucScore(preds)
  assert.ok(auc > 0.5 && auc <= 1)
  const cal = model.calibrationTable(preds)
  assert.equal(cal.length, 5)
  assert.equal(cal.reduce((a, b) => a + b.n, 0), 4)

  // 模型明显优于硬币 → 检出信号
  const rand = model.mulberry32(31)
  const good = []
  for (let i = 0; i < 300; i += 1) {
    const p = i % 2 === 0 ? 0.68 : 0.32
    good.push({ y: rand() < p ? 1 : 0, p, pCoin: 0.5, pBase: 0.5, pRecent: 0.5 })
  }
  const result = model.evaluateBacktest(good, { B: 500 })
  assert.equal(result.hasSignal, true)
  assert.ok(result.deltaVsBest.brier > 0)
  assert.ok(result.deltaVsBest.brierCi95[0] > 0)

  // 与基线完全相同 → 无信号
  const flat = good.map((row) => ({ ...row, p: 0.5 }))
  const noSignal = model.evaluateBacktest(flat, { B: 300 })
  assert.equal(noSignal.hasSignal, false)
  assert.ok(Math.abs(noSignal.deltaVsBest.brier) < 1e-12)
})

test('Wilson 区间与 bootstrap 均值区间', () => {
  const [lo, hi] = model.wilsonInterval(50, 100)
  assert.ok(Math.abs(lo - 0.4038) < 0.01)
  assert.ok(Math.abs(hi - 0.5962) < 0.01)
  assert.deepEqual(model.wilsonInterval(0, 0), [0, 0])
  const [blo, bhi] = model.bootstrapMeanCI([1, 2, 3, 4, 5], { B: 200, seed: 9 })
  assert.ok(blo <= 3 && bhi >= 3)
  assert.ok(blo > 1 && bhi < 5)
})

test('停手 hazard 与同局表现分', () => {
  const samples = []
  for (let i = 0; i < 200; i += 1) {
    const index = i % 6
    const stopped = (i % 7 < index / 2 ? 1 : 0)
    samples.push({ stopped, features: { sessionIndex: index, losing: i % 2 } })
  }
  const hazard = model.trainStopHazard(samples, ['sessionIndex', 'losing'])
  const p = model.predictLogistic(hazard, { sessionIndex: 2, losing: 0 })
  assert.ok(p > 0 && p < 1)

  const participants = [
    { puuid: 'a', kills: 10, deaths: 1, assists: 8, damageDealt: 30000, goldEarned: 16000, visionScore: 20, killParticipation: 0.7 },
    { puuid: 'b', kills: 2, deaths: 6, assists: 3, damageDealt: 9000, goldEarned: 9000, visionScore: 8, killParticipation: 0.3 },
    { puuid: 'c', kills: 5, deaths: 3, assists: 5, damageDealt: 18000, goldEarned: 12000, visionScore: 25, killParticipation: 0.5 },
    { puuid: 'd', kills: 1, deaths: 5, assists: 2, damageDealt: 7000, goldEarned: 8000, visionScore: 12, killParticipation: 0.25 },
    { puuid: 'e', kills: 4, deaths: 4, assists: 6, damageDealt: 15000, goldEarned: 11000, visionScore: 30, killParticipation: 0.45 }
  ]
  const scores = model.buildPerformanceScores(participants, 1800)
  assert.equal(scores.size, 5)
  assert.ok(scores.get('a') > scores.get('b'))
  for (const score of scores.values()) {
    assert.ok(score >= 5 && score <= 95)
  }
  assert.deepEqual(model.buildPerformanceScores([], 1800).size, 0)
})

test('贝叶斯逻辑回归：经验贝叶斯先验、后验预测与近似积分', () => {
  const rand = model.mulberry32(41)
  const rows = []
  for (let i = 0; i < 400; i += 1) {
    const x1 = rand() * 2 - 1
    rows.push({ y: rand() < model.sigmoid(0.8 * x1) ? 1 : 0, features: { x1 } })
  }
  const fit = model.selectPriorPrecision(rows, ['x1'], { l2Candidates: [1, 16, 256] })
  assert.ok([1, 16, 256].includes(fit.alpha))
  assert.equal(fit.scored.length, 3)
  assert.ok(fit.scored.every((s) => Number.isFinite(s.evidence)))
  assert.ok(fit.model.converged)

  // 纯噪声数据应强烈收缩（倾向选更大的先验精度）
  const noise = []
  for (let i = 0; i < 300; i += 1) noise.push({ y: i % 2, features: { n1: rand(), n2: rand() } })
  const shrink = model.selectPriorPrecision(noise, ['n1', 'n2'], { l2Candidates: [1, 64] })
  assert.equal(shrink.alpha, 64)

  const pred = model.posteriorPredictive(fit.model, { x1: 0.9 }, { samples: 256, seed: 7 })
  assert.equal(pred.samples.length, 256)
  assert.ok(pred.low <= pred.probability && pred.probability <= pred.high)
  assert.ok(pred.probability > 0.5)
  const again = model.posteriorPredictive(fit.model, { x1: 0.9 }, { samples: 256, seed: 7 })
  assert.deepEqual(pred, again)
  const approx = model.predictBayesApprox(fit.model, { x1: 0.9 })
  assert.ok(Math.abs(approx - pred.probability) < 0.04, `${approx} vs ${pred.probability}`)

  // 先验极强时后验预测接近截距对应的常数概率
  const strong = model.trainLogistic(rows, ['x1'], { l2: 10000 })
  const flat = model.posteriorPredictive(strong, { x1: 0.9 }, { samples: 128, seed: 7 })
  assert.ok(Math.abs(flat.probability - model.sigmoid(strong.intercept)) < 0.03)
})

test('贝叶斯模型平均：权重更新、因果性与候选预测', () => {
  const weights = [0.25, 0.25, 0.25, 0.25]
  const updated = model.updateEnsembleWeights(weights, [0.5, 0.55, 0.6, 0.7], 1, 0.5)
  assert.ok(Math.abs(updated.reduce((a, b) => a + b, 0) - 1) < 1e-12)
  assert.ok(updated[3] > updated[0], '预测胜率更高的候选在赢了之后权重应更大')
  const mixed = model.mixProbabilities([0.5, 0.5, 0, 0], [0.4, 0.6, 0.9, 0.9])
  assert.ok(Math.abs(mixed - 0.5) < 1e-12)
  const q = model.weightedQuantile([
    { value: 0.1, weight: 0.2 },
    { value: 0.5, weight: 0.6 },
    { value: 0.9, weight: 0.2 }
  ], 0.5)
  assert.equal(q, 0.5)

  const rand = model.mulberry32(53)
  const rows = []
  for (let i = 0; i < 140; i += 1) {
    const x = rand() * 2 - 1
    rows.push({ gameId: 7000 + i, y: rand() < model.sigmoid(0.6 * x) ? 1 : 0, features: { x } })
  }
  const wf = model.walkForwardBayesEnsemble(rows, ['x'], {
    minTrain: 60,
    refitEvery: 20,
    l2Candidates: [1, 16],
    eta: 0.5
  })
  assert.equal(wf.predictions.length, 80)
  assert.equal(wf.predictions[0].index, 60)
  assert.ok(Math.abs(wf.weights.reduce((a, b) => a + b, 0) - 1) < 1e-12)
  assert.ok(wf.alphaHistory.length >= 1)
  assert.ok(wf.finalFit && wf.finalFit.model)
  for (const row of wf.predictions) {
    assert.ok(row.pEnsemble >= Math.min(row.pCoin, row.pBase, row.pRecent, row.pBayes) - 0.011)
    assert.ok(row.pEnsemble <= Math.max(row.pCoin, row.pBase, row.pRecent, row.pBayes) + 0.011)
    assert.ok(row.pBayes > 0 && row.pBayes < 1)
    assert.equal(row.weights.length, 4)
  }
  // 改动最后一局不应影响之前任何预测（无未来信息泄漏）
  const mutated = rows.map((r) => ({ ...r }))
  mutated[139] = { ...mutated[139], y: 1 - mutated[139].y, features: { x: 9 } }
  const again = model.walkForwardBayesEnsemble(mutated, ['x'], { minTrain: 60, refitEvery: 20, l2Candidates: [1, 16], eta: 0.5 })
  assert.deepEqual(wf.predictions.slice(0, -1), again.predictions.slice(0, -1))
})

test('模型平均回测评估：高信心命中率与候选对比', () => {
  const rand = model.mulberry32(67)
  const preds = []
  for (let i = 0; i < 200; i += 1) {
    const confident = i < 40
    const p = confident ? (i % 2 === 0 ? 0.62 : 0.38) : 0.5 + (rand() - 0.5) * 0.02
    const y = confident ? ((p > 0.5) === (i % 3 !== 0) ? 1 : 0) : (rand() < 0.5 ? 1 : 0)
    preds.push({ y, p: p, pEnsemble: p, pCoin: 0.5, pBase: 0.5, pRecent: 0.5, pState: 0.5, pBayes: p })
  }
  const ev = model.evaluateForecastBacktest(preds, { B: 200, baselineKeys: ['coin', 'baseRate', 'recent10', 'state', 'bayes'] })
  assert.equal(ev.n, 200)
  assert.ok(ev.candidates.ensemble && ev.candidates.coin && ev.candidates.bayes)
  assert.ok(ev.highConfidence.n >= 40)
  assert.ok(ev.highConfidence.hitRate > 0.5 && ev.highConfidence.hitRate < 1)
  assert.ok(ev.highConfidence.ci[0] <= ev.highConfidence.hitRate)
  assert.equal(ev.calibration.length, 5)

  const flat = model.evaluateForecastBacktest([], {})
  assert.equal(flat.n, 0)
  assert.equal(flat.hasSignal, false)
  assert.equal(flat.highConfidence, null)
})
