'use strict'

// Elo 实验室数学核心：纯 JS、确定性、零依赖。
// 提供：L2 逻辑回归（IRLS）、预测区间、因子贡献、walk-forward 回测与指标、
// Wilson 区间、bootstrap 均值 CI、停手 hazard 封装、同局 10 人表现分。

const EPS = 1e-9

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function sigmoid(z) {
  if (z >= 0) return 1 / (1 + Math.exp(-z))
  const e = Math.exp(z)
  return e / (1 + e)
}

function logit(p) {
  const q = clamp(p, 1e-6, 1 - 1e-6)
  return Math.log(q / (1 - q))
}

// 确定性 PRNG（mulberry32），用于 bootstrap 等需要可复现的场合
function mulberry32(seed) {
  let a = (seed >>> 0) || 1
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function mean(values) {
  if (!values.length) return 0
  let sum = 0
  for (const v of values) sum += v
  return sum / values.length
}

function sampleStd(values, avg) {
  const m = avg == null ? mean(values) : avg
  if (values.length < 2) return 0
  let sum = 0
  for (const v of values) sum += (v - m) * (v - m)
  return Math.sqrt(sum / (values.length - 1))
}

function solveLinearSystem(matrix, vector) {
  const n = vector.length
  const a = matrix.map((row, i) => [...row, vector[i]])
  for (let col = 0; col < n; col += 1) {
    let pivot = col
    for (let r = col + 1; r < n; r += 1) {
      if (Math.abs(a[r][col]) > Math.abs(a[pivot][col])) pivot = r
    }
    if (Math.abs(a[pivot][col]) < 1e-12) {
      return null
    }
    if (pivot !== col) {
      const tmp = a[col]
      a[col] = a[pivot]
      a[pivot] = tmp
    }
    const div = a[col][col]
    for (let j = col; j <= n; j += 1) a[col][j] /= div
    for (let r = 0; r < n; r += 1) {
      if (r === col) continue
      const factor = a[r][col]
      if (!factor) continue
      for (let j = col; j <= n; j += 1) a[r][j] -= factor * a[col][j]
    }
  }
  return a.map((row) => row[n])
}

function invertMatrix(matrix) {
  const n = matrix.length
  const aug = matrix.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))])
  for (let col = 0; col < n; col += 1) {
    let pivot = col
    for (let r = col + 1; r < n; r += 1) {
      if (Math.abs(aug[r][col]) > Math.abs(aug[pivot][col])) pivot = r
    }
    if (Math.abs(aug[pivot][col]) < 1e-12) return null
    if (pivot !== col) {
      const tmp = aug[col]
      aug[col] = aug[pivot]
      aug[pivot] = tmp
    }
    const div = aug[col][col]
    for (let j = 0; j < 2 * n; j += 1) aug[col][j] /= div
    for (let r = 0; r < n; r += 1) {
      if (r === col) continue
      const factor = aug[r][col]
      if (!factor) continue
      for (let j = 0; j < 2 * n; j += 1) aug[r][j] -= factor * aug[col][j]
    }
  }
  return aug.map((row) => row.slice(n))
}

function featureVector(features, featureNames) {
  return featureNames.map((name) => {
    const v = features[name]
    return Number.isFinite(v) ? v : 0
  })
}

// 训练 L2 逻辑回归。行格式 { y: 0|1, features: { name: number } }。
// 特征在训练集内标准化；截距不惩罚。返回参数、标准化参数与协方差矩阵（用于区间/CI）。
function trainLogistic(rows, featureNames, options = {}) {
  const l2 = Number.isFinite(options.l2) ? options.l2 : 1
  const maxIter = Number.isInteger(options.maxIter) ? options.maxIter : 50
  const tol = Number.isFinite(options.tol) ? options.tol : 1e-8
  const names = [...featureNames]
  const pcount = names.length + 1 // 末位为截距

  if (!rows || rows.length < 2) {
    return {
      featureNames: names,
      means: names.map(() => 0),
      stds: names.map(() => 1),
      weights: names.map(() => 0),
      intercept: 0,
      cov: Array.from({ length: pcount }, () => Array.from({ length: pcount }, () => 0)),
      n: rows ? rows.length : 0,
      iterations: 0,
      converged: false
    }
  }

  const raw = rows.map((row) => featureVector(row.features, names))
  const means = names.map((_, j) => mean(raw.map((row) => row[j])))
  const stds = names.map((_, j) => {
    const sd = sampleStd(raw.map((row) => row[j]), means[j])
    return sd > 1e-9 ? sd : 1
  })
  const zRows = raw.map((row) => {
    const z = names.map((_, j) => (row[j] - means[j]) / stds[j])
    z.push(1) // 截距
    return z
  })
  const ys = rows.map((row) => (row.y ? 1 : 0))

  let beta = new Array(pcount).fill(0)
  let converged = false
  let iterations = 0
  let hessian = null
  for (let iter = 0; iter < maxIter; iter += 1) {
    iterations = iter + 1
    const grad = new Array(pcount).fill(0)
    hessian = Array.from({ length: pcount }, () => new Array(pcount).fill(0))
    for (let i = 0; i < zRows.length; i += 1) {
      const z = zRows[i]
      let eta = 0
      for (let j = 0; j < pcount; j += 1) eta += beta[j] * z[j]
      const p = sigmoid(eta)
      const diff = p - ys[i]
      const w = Math.max(p * (1 - p), 1e-9)
      for (let j = 0; j < pcount; j += 1) {
        grad[j] += diff * z[j]
        for (let k = j; k < pcount; k += 1) hessian[j][k] += w * z[j] * z[k]
      }
    }
    for (let j = 0; j < pcount; j += 1) {
      for (let k = 0; k < j; k += 1) hessian[j][k] = hessian[k][j]
      if (j < names.length) {
        grad[j] += l2 * beta[j]
        hessian[j][j] += l2
      }
      hessian[j][j] += 1e-8 // 数值稳定
    }
    const step = solveLinearSystem(hessian, grad)
    if (!step) break
    let maxStep = 0
    for (let j = 0; j < pcount; j += 1) {
      beta[j] -= step[j]
      if (Math.abs(step[j]) > maxStep) maxStep = Math.abs(step[j])
    }
    if (maxStep < tol) {
      converged = true
      break
    }
  }

  let cov = hessian ? invertMatrix(hessian) : null
  if (!cov) cov = Array.from({ length: pcount }, () => new Array(pcount).fill(0))
  return {
    featureNames: names,
    means,
    stds,
    weights: beta.slice(0, names.length),
    intercept: beta[names.length],
    cov,
    hessian: hessian || null,
    n: rows.length,
    iterations,
    converged,
    l2
  }
}

function standardizedValue(model, name, value) {
  const idx = model.featureNames.indexOf(name)
  if (idx < 0) return 0
  const v = Number.isFinite(value) ? value : model.means[idx] || 0
  const sd = model.stds[idx] || 1
  return (v - model.means[idx]) / sd
}

function linearPredictor(model, features) {
  let z = model.intercept
  for (let i = 0; i < model.featureNames.length; i += 1) {
    const name = model.featureNames[i]
    z += model.weights[i] * standardizedValue(model, name, features[name])
  }
  return z
}

function predictLogistic(model, features) {
  return sigmoid(linearPredictor(model, features))
}

// 预测概率与区间：logit 方差 = vᵀ Cov v（delta 方法），z 默认 1.2816（80% 区间）。
function predictWithInterval(model, features, options = {}) {
  const zMult = Number.isFinite(options.z) ? options.z : 1.2816
  const names = model.featureNames
  const pcount = names.length + 1
  const v = new Array(pcount).fill(0)
  for (let i = 0; i < names.length; i += 1) v[i] = standardizedValue(model, names[i], features[names[i]])
  v[names.length] = 1
  const eta = linearPredictor(model, features)
  let variance = 0
  if (Array.isArray(model.cov)) {
    for (let i = 0; i < pcount; i += 1) {
      for (let j = 0; j < pcount; j += 1) {
        variance += v[i] * (model.cov[i]?.[j] || 0) * v[j]
      }
    }
  }
  const se = Math.sqrt(Math.max(0, variance))
  const probability = clamp(sigmoid(eta), 0.01, 0.99)
  const low = clamp(sigmoid(eta - zMult * se), 0.01, 0.99)
  const high = clamp(sigmoid(eta + zMult * se), 0.01, 0.99)
  return { probability, low: Math.min(low, probability), high: Math.max(high, probability), eta, se }
}

// 因子贡献：把每个特征相对训练集均值的偏离换算成 logit 贡献与相对平均状态的百分点差。
function factorContributions(model, features) {
  const base = sigmoid(model.intercept)
  const rows = []
  for (let i = 0; i < model.featureNames.length; i += 1) {
    const name = model.featureNames[i]
    const stdValue = standardizedValue(model, name, features[name])
    const contribution = model.weights[i] * stdValue
    const deltaPp = (sigmoid(model.intercept + contribution) - base) * 100
    rows.push({
      key: name,
      value: Number.isFinite(features[name]) ? features[name] : model.means[i],
      stdValue,
      weight: model.weights[i],
      contribution,
      deltaPp
    })
  }
  return rows.sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution))
}

function coefficientStats(model) {
  const rows = []
  const seIntercept = Math.sqrt(Math.max(0, model.cov?.[model.featureNames.length]?.[model.featureNames.length] || 0))
  for (let i = 0; i < model.featureNames.length; i += 1) {
    const se = Math.sqrt(Math.max(0, model.cov?.[i]?.[i] || 0))
    const coef = model.weights[i]
    // 每 +1 标准差对胜率的影响（相对平均状态，百分点）
    const deltaPp = (sigmoid(model.intercept + coef) - sigmoid(model.intercept)) * 100
    const loPp = (sigmoid(model.intercept + coef - 1.96 * se) - sigmoid(model.intercept)) * 100
    const hiPp = (sigmoid(model.intercept + coef + 1.96 * se) - sigmoid(model.intercept)) * 100
    rows.push({
      key: model.featureNames[i],
      coefStd: coef,
      se,
      ci95: [coef - 1.96 * se, coef + 1.96 * se],
      deltaPp,
      deltaPpCi95: [loPp, hiPp],
      significant: Math.abs(coef) > 1.96 * se
    })
  }
  return { intercept: model.intercept, interceptSe: seIntercept, rows }
}

function brierScore(preds) {
  if (!preds.length) return null
  let sum = 0
  for (const row of preds) sum += (row.p - row.y) * (row.p - row.y)
  return sum / preds.length
}

function logLoss(preds) {
  if (!preds.length) return null
  let sum = 0
  for (const row of preds) {
    const p = clamp(row.p, 1e-6, 1 - 1e-6)
    sum += -(row.y * Math.log(p) + (1 - row.y) * Math.log(1 - p))
  }
  return sum / preds.length
}

function accuracy(preds, threshold = 0.5) {
  if (!preds.length) return null
  let hits = 0
  for (const row of preds) {
    if ((row.p >= threshold ? 1 : 0) === row.y) hits += 1
  }
  return hits / preds.length
}

function aucScore(preds) {
  if (!preds.length) return null
  const positives = preds.filter((row) => row.y === 1).length
  const negatives = preds.length - positives
  if (!positives || !negatives) return null
  const sorted = [...preds].sort((a, b) => a.p - b.p)
  let rankSum = 0
  let i = 0
  while (i < sorted.length) {
    let j = i
    while (j + 1 < sorted.length && sorted[j + 1].p === sorted[i].p) j += 1
    const avgRank = (i + j) / 2 + 1
    for (let k = i; k <= j; k += 1) {
      if (sorted[k].y === 1) rankSum += avgRank
    }
    i = j + 1
  }
  return (rankSum - (positives * (positives + 1)) / 2) / (positives * negatives)
}

const CALIBRATION_BINS = [
  { key: 'lt45', label: '<45%', min: 0, max: 0.45 },
  { key: '45to48', label: '45–48%', min: 0.45, max: 0.48 },
  { key: '48to52', label: '48–52%', min: 0.48, max: 0.52 },
  { key: '52to55', label: '52–55%', min: 0.52, max: 0.55 },
  { key: 'gt55', label: '≥55%', min: 0.55, max: 1.01 }
]

function calibrationTable(preds) {
  return CALIBRATION_BINS.map((bin) => {
    const rows = preds.filter((row) => row.p >= bin.min && row.p < bin.max)
    const n = rows.length
    return {
      key: bin.key,
      label: bin.label,
      n,
      predicted: n ? mean(rows.map((row) => row.p)) : null,
      actual: n ? mean(rows.map((row) => row.y)) : null
    }
  })
}

function bootstrapMeanCI(values, options = {}) {
  if (!values.length) return [0, 0]
  const B = Number.isInteger(options.B) ? options.B : 2000
  const seed = options.seed == null ? 20261216 : options.seed
  const rand = mulberry32(seed)
  const means = new Array(B)
  const n = values.length
  for (let b = 0; b < B; b += 1) {
    let sum = 0
    for (let i = 0; i < n; i += 1) sum += values[Math.floor(rand() * n)]
    means[b] = sum / n
  }
  means.sort((a, b) => a - b)
  const alpha = options.alpha == null ? 0.05 : options.alpha
  const lo = means[Math.floor((alpha / 2) * (B - 1))]
  const hi = means[Math.floor((1 - alpha / 2) * (B - 1))]
  return [lo, hi]
}

function bootstrapDiffCI(preds, pKey, baselineKey, options = {}) {
  const diffs = []
  for (const row of preds) {
    const p = clamp(row[pKey], 1e-6, 1 - 1e-6)
    const b = clamp(row[baselineKey], 1e-6, 1 - 1e-6)
    const loss = (q) => -(row.y * Math.log(q) + (1 - row.y) * Math.log(1 - q))
    diffs.push({
      brierDiff: (row.y - b) ** 2 - (row.y - p) ** 2, // 正值=模型更好
      logLossDiff: loss(b) - loss(p)
    })
  }
  return {
    brierDiff: mean(diffs.map((d) => d.brierDiff)),
    brierCi95: bootstrapMeanCI(diffs.map((d) => d.brierDiff), options),
    logLossDiff: mean(diffs.map((d) => d.logLossDiff)),
    logLossCi95: bootstrapMeanCI(diffs.map((d) => d.logLossDiff), options)
  }
}

function summarizeMetrics(preds, pKey = 'p') {
  const rows = preds.map((row) => ({ ...row, p: row[pKey] }))
  return {
    n: rows.length,
    brier: brierScore(rows),
    logLoss: logLoss(rows),
    auc: aucScore(rows),
    accuracy: accuracy(rows),
    meanPredicted: rows.length ? mean(rows.map((row) => row.p)) : null,
    actualWinRate: rows.length ? mean(rows.map((row) => row.y)) : null
  }
}

// Walk-forward 因果回测：从 minTrain 起每 refitEvery 局用当时已有历史重训，预测随后若干局。
// 同时生成三个因果基线：50%、历史基准率（拉普拉斯平滑）、近 10 场收缩胜率。
function walkForwardLogistic(rows, featureNames, options = {}) {
  const minTrain = Number.isInteger(options.minTrain) ? options.minTrain : 60
  const refitEvery = Number.isInteger(options.refitEvery) ? options.refitEvery : 10
  const l2 = Number.isFinite(options.l2) ? options.l2 : 1
  const predictions = []
  if (!Array.isArray(rows) || rows.length <= minTrain) {
    return { predictions, model: null }
  }
  let currentModel = null
  let lastTrainAt = -Infinity
  let winSum = 0
  const recentWindow = []

  for (let i = 0; i < rows.length; i += 1) {
    if (i >= minTrain) {
      if (!currentModel || i - lastTrainAt >= refitEvery) {
        currentModel = trainLogistic(rows.slice(0, i), featureNames, { l2 })
        lastTrainAt = i
      }
      const row = rows[i]
      const p = predictLogistic(currentModel, row.features)
      const nPrev = i
      const baseRate = (winSum + 1) / (nPrev + 2)
      const recentWins = recentWindow.reduce((a, b) => a + b, 0)
      const recentN = recentWindow.length
      const recentRate = (recentWins + 2.5) / (recentN + 5)
      predictions.push({
        index: i,
        gameId: row.gameId,
        y: row.y ? 1 : 0,
        p,
        pCoin: 0.5,
        pBase: baseRate,
        pRecent: recentRate
      })
    }
    winSum += rows[i].y ? 1 : 0
    recentWindow.push(rows[i].y ? 1 : 0)
    if (recentWindow.length > 10) recentWindow.shift()
  }

  const finalModel = trainLogistic(rows, featureNames, { l2 })
  return { predictions, model: finalModel }
}

function evaluateBacktest(predictions, options = {}) {
  const n = predictions.length
  if (!n) {
    return {
      n: 0,
      model: null,
      baselines: null,
      bestBaseline: null,
      deltaVsBest: null,
      calibration: [],
      hasSignal: false
    }
  }
  const model = summarizeMetrics(predictions, 'p')
  const baselines = {
    coin: summarizeMetrics(predictions, 'pCoin'),
    baseRate: summarizeMetrics(predictions, 'pBase'),
    recent10: summarizeMetrics(predictions, 'pRecent')
  }
  const candidates = [
    ['coin', baselines.coin],
    ['baseRate', baselines.baseRate],
    ['recent10', baselines.recent10]
  ]
  const bestEntry = candidates.reduce((best, cur) => (cur[1].brier < best[1].brier ? cur : best))
  const [bestKey, bestMetrics] = bestEntry
  const deltaVsBest = bootstrapDiffCI(predictions, 'p', bestKey === 'coin' ? 'pCoin' : bestKey === 'baseRate' ? 'pBase' : 'pRecent', options)
  const minSignalN = Number.isInteger(options.minSignalN) ? options.minSignalN : 60
  const hasSignal = n >= minSignalN && deltaVsBest.brierCi95[0] > 0 && deltaVsBest.logLossCi95[0] > 0
  return {
    n,
    model,
    baselines,
    bestBaseline: bestKey,
    deltaVsBest: {
      brier: deltaVsBest.brierDiff,
      brierCi95: deltaVsBest.brierCi95,
      logLoss: deltaVsBest.logLossDiff,
      logLossCi95: deltaVsBest.logLossCi95
    },
    calibration: calibrationTable(predictions),
    hasSignal
  }
}

function wilsonInterval(successes, total, z = 1.96) {
  if (!total) return [0, 0]
  const p = successes / total
  const denom = 1 + (z * z) / total
  const center = (p + (z * z) / (2 * total)) / denom
  const half = (z * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total))) / denom
  return [clamp(center - half, 0, 1), clamp(center + half, 0, 1)]
}

function trainStopHazard(samples, featureNames, options = {}) {
  const rows = samples.map((sample) => ({ y: sample.stopped ? 1 : 0, features: sample.features }))
  return trainLogistic(rows, featureNames, { l2: options.l2 == null ? 1 : options.l2 })
}

// 同局 10 人表现分（0–100，独立于胜负标记）：各项指标在局内做 z-score 后取均值再映射。
const PERFORMANCE_METRICS = [
  { key: 'ka', value: (p) => (Number(p.kills) || 0) + (Number(p.assists) || 0) },
  { key: 'damage', value: (p, minutes) => (Number(p.damageDealt) || 0) / minutes },
  { key: 'gold', value: (p, minutes) => (Number(p.goldEarned) || 0) / minutes },
  { key: 'vision', value: (p, minutes) => (Number(p.visionScore) || 0) / minutes },
  { key: 'kp', value: (p) => (Number.isFinite(Number(p.killParticipation)) ? Number(p.killParticipation) : null) }
]

function buildPerformanceScores(participants, durationSec) {
  const list = Array.isArray(participants) ? participants : []
  const minutes = Math.max(1, (Number(durationSec) || 0) / 60)
  const composite = list.map((p) => ({ puuid: p.puuid, zSum: 0, zCount: 0 }))
  for (const metric of PERFORMANCE_METRICS) {
    const values = list.map((p) => {
      const v = metric.value(p, minutes)
      return Number.isFinite(v) ? v : null
    })
    const valid = values.filter((v) => v != null)
    if (valid.length < 4) continue
    const avg = mean(valid)
    const sd = sampleStd(valid, avg)
    if (sd < 1e-9) continue
    values.forEach((v, idx) => {
      if (v == null) return
      composite[idx].zSum += (v - avg) / sd
      composite[idx].zCount += 1
    })
  }
  const result = new Map()
  for (const row of composite) {
    const z = row.zCount ? row.zSum / row.zCount : 0
    result.set(row.puuid, Math.round(clamp(50 + z * 15, 5, 95) * 10) / 10)
  }
  return result
}



// ===== 贝叶斯逻辑回归 / 经验贝叶斯先验 / 模型平均 =====

function logDetSPD(matrix) {
  const n = matrix.length
  const L = Array.from({ length: n }, () => new Array(n).fill(0))
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j <= i; j += 1) {
      let sum = matrix[i][j]
      for (let k = 0; k < j; k += 1) sum -= L[i][k] * L[j][k]
      if (i === j) {
        if (sum <= 1e-12) return null
        L[i][j] = Math.sqrt(sum)
      } else {
        L[i][j] = sum / L[j][j]
      }
    }
  }
  let logDet = 0
  for (let i = 0; i < n; i += 1) logDet += Math.log(L[i][i])
  return logDet
}

function choleskyWithJitter(matrix) {
  const n = matrix.length
  for (const jitter of [0, 1e-10, 1e-8, 1e-6, 1e-4]) {
    const L = Array.from({ length: n }, () => new Array(n).fill(0))
    let ok = true
    for (let i = 0; i < n && ok; i += 1) {
      for (let j = 0; j <= i; j += 1) {
        let sum = matrix[i][j] + (i === j ? jitter : 0)
        for (let k = 0; k < j; k += 1) sum -= L[i][k] * L[j][k]
        if (i === j) {
          if (sum <= 1e-12) {
            ok = false
            break
          }
          L[i][j] = Math.sqrt(sum)
        } else {
          L[i][j] = sum / L[j][j]
        }
      }
    }
    if (ok) return L
  }
  return null
}

function normalDraw(rand) {
  let u = 0
  while (u <= 1e-12) u = rand()
  const v = rand()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

// 从后验 N(β_MAP, Cov) 抽样参数向量（权重在前、截距在末），确定性种子
function samplePosteriorParams(model, options = {}) {
  const samples = Number.isInteger(options.samples) ? options.samples : 512
  const rand = mulberry32(options.seed == null ? 20261216 : options.seed)
  const pcount = model.featureNames.length + 1
  const mean = [...model.weights, model.intercept]
  const L = choleskyWithJitter(model.cov)
  if (!L) return Array.from({ length: samples }, () => mean.slice())
  const draws = []
  for (let s = 0; s < samples; s += 1) {
    const z = new Array(pcount)
    for (let i = 0; i < pcount; i += 1) z[i] = normalDraw(rand)
    const draw = new Array(pcount)
    for (let i = 0; i < pcount; i += 1) {
      let value = mean[i]
      for (let j = 0; j <= i; j += 1) value += L[i][j] * z[j]
      draw[i] = value
    }
    draws.push(draw)
  }
  return draws
}

function standardizedVector(model, features) {
  const v = new Array(model.featureNames.length + 1)
  for (let i = 0; i < model.featureNames.length; i += 1) {
    const name = model.featureNames[i]
    const raw = Number.isFinite(features[name]) ? features[name] : model.means[i] || 0
    v[i] = (raw - model.means[i]) / (model.stds[i] || 1)
  }
  v[model.featureNames.length] = 1
  return v
}

// 后验预测分布：对后验参数抽样并积分 E[sigmoid(η)]，返回均值、区间（默认 80%）与排序样本
function posteriorPredictive(model, features, options = {}) {
  const samples = Number.isInteger(options.samples) ? options.samples : 512
  const v = standardizedVector(model, features)
  const draws = samplePosteriorParams(model, { samples, seed: options.seed })
  const values = draws.map((beta) => {
    let eta = 0
    for (let i = 0; i < v.length; i += 1) eta += beta[i] * v[i]
    return sigmoid(eta)
  }).sort((a, b) => a - b)
  const probability = clamp(mean(values), 0.01, 0.99)
  const lowQ = options.lowQ == null ? 0.1 : options.lowQ
  const highQ = options.highQ == null ? 0.9 : options.highQ
  const low = clamp(values[Math.floor(lowQ * (values.length - 1))], 0.01, 0.99)
  const high = clamp(values[Math.floor(highQ * (values.length - 1))], 0.01, 0.99)
  return {
    probability,
    low: Math.min(low, probability),
    high: Math.max(high, probability),
    samples: values
  }
}

// 逻辑正态近似（用于回测中的快速后验预测积分）：
// E[sigmoid(η)] ≈ sigmoid(E[η] / sqrt(1 + π·Var(η)/8))
function predictBayesApprox(model, features) {
  const v = standardizedVector(model, features)
  let eta = 0
  for (let i = 0; i < v.length; i += 1) {
    const coef = i < model.weights.length ? model.weights[i] : model.intercept
    eta += coef * v[i]
  }
  let variance = 0
  if (Array.isArray(model.cov)) {
    for (let i = 0; i < v.length; i += 1) {
      for (let j = 0; j < v.length; j += 1) variance += v[i] * (model.cov[i]?.[j] || 0) * v[j]
    }
  }
  const scale = 1 / Math.sqrt(1 + (Math.PI / 8) * Math.max(0, variance))
  return clamp(sigmoid(eta * scale), 0.01, 0.99)
}

function modelLogLikelihood(model, rows) {
  let sum = 0
  for (const row of rows) {
    const p = clamp(predictLogistic(model, row.features), 1e-6, 1 - 1e-6)
    sum += row.y ? Math.log(p) : Math.log(1 - p)
  }
  return sum
}

// 经验贝叶斯：在候选先验精度 α（=1/τ²）中，用拉普拉斯近似边际似然（evidence）选最优
function selectPriorPrecision(rows, featureNames, options = {}) {
  const candidates = Array.isArray(options.l2Candidates) && options.l2Candidates.length
    ? options.l2Candidates
    : [0.5, 1, 2, 4, 8]
  const d = featureNames.length
  let best = null
  const scored = []
  for (const alpha of candidates) {
    const model = trainLogistic(rows, featureNames, {
      l2: alpha,
      maxIter: options.maxIter || 40,
      tol: options.tol
    })
    const logLik = modelLogLikelihood(model, rows)
    let ss = 0
    for (const w of model.weights) ss += w * w
    const logDet = model.hessian ? logDetSPD(model.hessian) : null
    // 忽略与 α 无关的常数项：log p(y|w) - 0.5α||w||² + 0.5d·log α - 0.5 log|H|
    const evidence = logLik - 0.5 * alpha * ss + 0.5 * d * Math.log(alpha) - 0.5 * (logDet == null ? 0 : logDet)
    scored.push({ alpha, evidence, model })
    if (!best || evidence > best.evidence) best = { alpha, evidence, model }
  }
  return {
    alpha: best ? best.alpha : 1,
    model: best ? best.model : trainLogistic(rows, featureNames, { l2: 1 }),
    evidence: best ? best.evidence : null,
    scored: scored.map((item) => ({ alpha: item.alpha, evidence: item.evidence }))
  }
}

const ENSEMBLE_KEYS = ['coin', 'baseRate', 'recent10', 'bayes']

function updateEnsembleWeights(weights, probabilities, y, eta = 0.5) {
  const next = weights.map((w, i) => {
    const p = clamp(probabilities[i], 1e-6, 1 - 1e-6)
    const lik = y ? p : 1 - p
    return w * Math.pow(lik, eta)
  })
  const total = next.reduce((a, b) => a + b, 0)
  if (!(total > 0) || !Number.isFinite(total)) return weights.map(() => 1 / weights.length)
  return next.map((w) => w / total)
}

function mixProbabilities(weights, probabilities) {
  let p = 0
  for (let i = 0; i < weights.length; i += 1) p += weights[i] * probabilities[i]
  return clamp(p, 0.01, 0.99)
}

// 加权分位（用于模型平均的后验预测区间：贝叶斯样本 + 基线点质量）
function weightedQuantile(pairs, q) {
  const sorted = [...pairs].sort((a, b) => a.value - b.value)
  let acc = 0
  for (const item of sorted) {
    acc += item.weight
    if (acc >= q) return item.value
  }
  return sorted.length ? sorted[sorted.length - 1].value : 0.5
}

// Walk-forward 贝叶斯模型平均：
// 候选 = 硬币 50% / 历史基准率 / 近 10 场收缩胜率 / 贝叶斯个人模型（经验贝叶斯先验 + 后验预测近似）。
// 权重从均匀先验开始，每局只根据此前已发生的预测似然做温和贝叶斯更新（η=0.5 防过度自信）。
function walkForwardBayesEnsemble(rows, featureNames, options = {}) {
  const minTrain = Number.isInteger(options.minTrain) ? options.minTrain : 60
  const refitEvery = Number.isInteger(options.refitEvery) ? options.refitEvery : 20
  const l2Candidates = Array.isArray(options.l2Candidates) ? options.l2Candidates : [0.5, 1, 2, 4, 8]
  const eta = Number.isFinite(options.eta) ? options.eta : 0.5
  const predictions = []
  let weights = ENSEMBLE_KEYS.map(() => 1 / ENSEMBLE_KEYS.length)
  if (!Array.isArray(rows) || rows.length <= minTrain) {
    return { predictions, finalFit: null, weights, alphaHistory: [] }
  }
  let currentFit = null
  let lastTrainAt = -Infinity
  let winSum = 0
  const recentWindow = []
  const alphaHistory = []

  for (let i = 0; i < rows.length; i += 1) {
    if (i >= minTrain) {
      if (!currentFit || i - lastTrainAt >= refitEvery) {
        currentFit = selectPriorPrecision(rows.slice(0, i), featureNames, { l2Candidates })
        lastTrainAt = i
        alphaHistory.push({ index: i, alpha: currentFit.alpha })
      }
      const row = rows[i]
      const y = row.y ? 1 : 0
      const pCoin = 0.5
      const pBase = (winSum + 1) / (i + 2)
      const recentWins = recentWindow.reduce((a, b) => a + b, 0)
      const recentN = recentWindow.length
      const pRecent = (recentWins + 2.5) / (recentN + 5)
      const pState = predictLogistic(currentFit.model, row.features)
      const pBayes = predictBayesApprox(currentFit.model, row.features)
      const pEnsemble = mixProbabilities(weights, [pCoin, pBase, pRecent, pBayes])
      predictions.push({
        index: i,
        gameId: row.gameId,
        y,
        p: pEnsemble,
        pEnsemble,
        pCoin,
        pBase,
        pRecent,
        pState,
        pBayes,
        weights: weights.slice()
      })
      weights = updateEnsembleWeights(weights, [pCoin, pBase, pRecent, pBayes], y, eta)
    }
    winSum += rows[i].y ? 1 : 0
    recentWindow.push(rows[i].y ? 1 : 0)
    if (recentWindow.length > 10) recentWindow.shift()
  }
  const finalFit = selectPriorPrecision(rows, featureNames, { l2Candidates })
  return { predictions, finalFit, weights, alphaHistory }
}

function evaluateForecastBacktest(predictions, options = {}) {
  const n = predictions.length
  const keys = {
    ensemble: 'pEnsemble',
    coin: 'pCoin',
    baseRate: 'pBase',
    recent10: 'pRecent',
    state: 'pState',
    bayes: 'pBayes'
  }
  if (!n) {
    return {
      n: 0,
      model: null,
      candidates: {},
      baselines: {},
      bestBaseline: null,
      deltaVsBest: null,
      calibration: [],
      hasSignal: false,
      highConfidence: null,
      confidenceMargin: options.confidenceMargin == null ? 0.05 : options.confidenceMargin
    }
  }
  const candidates = {}
  for (const [name, key] of Object.entries(keys)) {
    candidates[name] = summarizeMetrics(predictions, key)
  }
  const baselineNames = Array.isArray(options.baselineKeys) && options.baselineKeys.length
    ? options.baselineKeys
    : ['coin', 'baseRate', 'recent10']
  const bestName = baselineNames.reduce((best, name) => {
    if (!best) return name
    return (candidates[name]?.brier ?? 1) < (candidates[best]?.brier ?? 1) ? name : best
  }, null)
  const delta = bootstrapDiffCI(predictions, keys.ensemble, keys[bestName], options)
  const minSignalN = Number.isInteger(options.minSignalN) ? options.minSignalN : 60
  const hasSignal = n >= minSignalN && delta.brierCi95[0] > 0 && delta.logLossCi95[0] > 0
  const margin = Number.isFinite(options.confidenceMargin) ? options.confidenceMargin : 0.05
  const confident = predictions.filter((row) => Math.abs(row.pEnsemble - 0.5) >= margin - 1e-12)
  const hits = confident.filter((row) => (row.pEnsemble >= 0.5 ? 1 : 0) === row.y).length
  const highConfidence = {
    margin,
    n: confident.length,
    hits,
    hitRate: confident.length ? hits / confident.length : null,
    ci: confident.length ? wilsonInterval(hits, confident.length) : null,
    coverage: confident.length / n,
    sufficient: confident.length >= 20
  }
  return {
    n,
    model: candidates.ensemble,
    candidates,
    baselines: candidates,
    bestBaseline: bestName,
    deltaVsBest: {
      brier: delta.brierDiff,
      brierCi95: delta.brierCi95,
      logLoss: delta.logLossDiff,
      logLossCi95: delta.logLossCi95
    },
    calibration: calibrationTable(predictions.map((row) => ({ y: row.y, p: row.pEnsemble }))),
    hasSignal,
    highConfidence,
    confidenceMargin: margin
  }
}

module.exports = {
  EPS,
  clamp,
  sigmoid,
  logit,
  mulberry32,
  mean,
  sampleStd,
  solveLinearSystem,
  invertMatrix,
  trainLogistic,
  predictLogistic,
  predictWithInterval,
  factorContributions,
  coefficientStats,
  brierScore,
  logLoss,
  accuracy,
  aucScore,
  calibrationTable,
  bootstrapMeanCI,
  bootstrapDiffCI,
  summarizeMetrics,
  walkForwardLogistic,
  evaluateBacktest,
  wilsonInterval,
  trainStopHazard,
  buildPerformanceScores,
  logDetSPD,
  choleskyWithJitter,
  samplePosteriorParams,
  posteriorPredictive,
  predictBayesApprox,
  modelLogLikelihood,
  selectPriorPrecision,
  ENSEMBLE_KEYS,
  updateEnsembleWeights,
  mixProbabilities,
  weightedQuantile,
  walkForwardBayesEnsemble,
  evaluateForecastBacktest
}
