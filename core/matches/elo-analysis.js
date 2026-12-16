'use strict'

// Elo 实验室分析编排：特征 → 因果回测/模型 → 下一局预测 → 节奏画像 → 「系统安排」检验。
// 只使用胜负、表现与时间数据；不读取 LP/胜点。

const {
  sigmoid,
  mean,
  sampleStd,
  trainLogistic,
  predictLogistic,
  predictWithInterval,
  posteriorPredictive,
  factorContributions,
  coefficientStats,
  walkForwardLogistic,
  evaluateBacktest,
  walkForwardBayesEnsemble,
  evaluateForecastBacktest,
  mixProbabilities,
  weightedQuantile,
  clamp,
  wilsonInterval,
  bootstrapMeanCI,
  trainStopHazard,
  buildPerformanceScores
} = require('./elo-model')
const {
  buildEloRows,
  buildNextEloFeatures,
  normalizeScope,
  SCOPE_LABELS,
  FEATURE_LABELS,
  TIME_SLOT_LABELS,
  WEEKDAY_LABELS,
  MODE_DUMMIES,
  quantile,
  shanghaiParts
} = require('./elo-dataset')

const MODEL_VERSION = 'elo-v2'
const MIN_MODEL_GAMES = 60
const MIN_TRAIN = 60
const REFIT_EVERY = 20
const L2_CANDIDATES = [1, 4, 16, 64, 256]
const ENSEMBLE_ETA = 0.5
const EMBEDDED_WEIGHT_KEYS = ['coin', 'baseRate', 'recent10', 'bayes']
const CONFIDENCE_MARGIN = 0.05
const HAZARD_FEATURES = ['afterGames', 'loseStreak', 'winStreak', 'lateNight']

const STATE_BUCKETS = [
  { key: 'loss2', label: '连败 ≥2', when: (s) => s <= -2 },
  { key: 'loss1', label: '连败 1', when: (s) => s === -1 },
  { key: 'win1', label: '连胜 1', when: (s) => s === 1 },
  { key: 'win2', label: '连胜 ≥2', when: (s) => s >= 2 }
]

const REST_BUCKETS = [
  { key: 'short', label: '立刻再开（<10 分钟）', when: (g) => g < 10 },
  { key: 'medium', label: '短休（10–60 分钟）', when: (g) => g >= 10 && g <= 60 },
  { key: 'long', label: '长休（>60 分钟/跨 session）', when: (g) => g > 60 }
]

function round(value, digits = 4) {
  if (!Number.isFinite(value)) return null
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function pct(value) {
  if (!Number.isFinite(value)) return '—'
  return `${Math.round(value * 1000) / 10}%`
}

function formatRest(logValue) {
  const minutes = Math.expm1(Math.max(0, Number(logValue) || 0))
  return `${Math.round(minutes)} 分钟`
}

function describeFactor(key, value) {
  const v = Number.isFinite(value) ? value : 0
  if (key === 'streak') {
    if (v > 0) return `当前 ${v} 连胜`
    if (v < 0) return `当前 ${-v} 连败`
    return '当前无连胜/连败'
  }
  if (key === 'sessionIndex') return v <= 0 ? '新 session 首局' : `本次连续第 ${v + 1} 局`
  if (key === 'restLog') return v >= Math.log1p(1440) - 1e-6 ? '距上局结束超过 24 小时' : `距上局结束 ${formatRest(v)}`
  if (key === 'newSession') return v ? '新开启一个 session' : '连续作战中'
  if (key === 'gamesToday') return v <= 0 ? '今天首局' : `今天此前已打 ${v} 局`
  if (key === 'weekend') return v ? '周末' : '工作日'
  if (key === 'recentWinRate10') return `近 10 场胜率 ${pct(v + 0.5)}`
  if (key === 'recentForm') return `近期个人状态 ${v >= 0 ? '+' : ''}${v.toFixed(2)}`
  if (key.startsWith('slot_')) {
    const idx = Number(key.slice(5))
    return `时段 ${TIME_SLOT_LABELS[idx] || key}`
  }
  if (key.startsWith('mode_')) {
    const labels = { mode_solo: '单排', mode_flex: '灵活组排', mode_aram: '大乱斗', mode_normal: '普通匹配' }
    return `模式：${labels[key] || key}`
  }
  return FEATURE_LABELS[key] || key
}

function stateKey(streakAfter) {
  if (streakAfter <= -2) return 'loss2'
  if (streakAfter === -1) return 'loss1'
  if (streakAfter === 1) return 'win1'
  return 'win2'
}

function activeFactorRows(model, features) {
  const all = factorContributions(model, features)
  return all
    .filter((row) => {
      if (row.key.startsWith('slot_')) return row.value >= 0.5
      if (row.key.startsWith('mode_')) return row.value >= 0.5
      return true
    })
    .filter((row) => Math.abs(row.contribution) > 0.002)
    .map((row) => ({
      key: row.key,
      label: describeFactor(row.key, row.value),
      value: round(row.value, 4),
      contribution: round(row.contribution, 4),
      deltaPp: round(row.deltaPp, 2)
    }))
}

function buildRhythm(dataset, nextInfo) {
  const rows = dataset.rows
  const sessions = dataset.sessions
  if (!rows.length) {
    return {
      sessions: { count: 0, meanGames: null, medianGames: null, histogram: [] },
      stopHazard: { columns: STATE_BUCKETS.map((b) => ({ key: b.key, label: b.label })), rows: [], model: null },
      remaining: { inSession: false, played: 0, expectedMore: null },
      gap: { medianMin: null, p25Min: null, p75Min: null, p90Min: null, withinCount: 0 },
      wait: null,
      nextStart: { totalSessions: 0, slotShares: [], topWindows: [] },
      restEffect: [],
      restTakeaway: null
    }
  }

  // 会话长度分布
  const lengths = sessions.map((s) => s.games.length)
  const totalSessions = sessions.length
  const histogram = []
  for (let bucket = 1; bucket <= 7; bucket += 1) {
    const count = lengths.filter((n) => n === bucket).length
    histogram.push({ key: String(bucket), label: `${bucket} 局`, games: bucket, count, share: totalSessions ? count / totalSessions : 0 })
  }
  const tail = lengths.filter((n) => n >= 8).length
  histogram.push({ key: '8+', label: '8+ 局', games: 8, count: tail, share: totalSessions ? tail / totalSessions : 0 })
  const sortedLengths = [...lengths].sort((a, b) => a - b)
  const sessionsSummary = {
    count: totalSessions,
    meanGames: totalSessions ? round(mean(lengths), 2) : null,
    medianGames: quantile(sortedLengths, 0.5),
    histogram
  }

  // 停手样本：最后一局的最后一个 session 为右删失，不进入训练；之前每个 session 最后一局记为停手
  const byGameId = new Map(rows.map((row) => [row.gameId, row]))
  const samples = []
  const stopCells = new Map()
  const addCell = (afterGames, state, stopped) => {
    const key = `${Math.min(6, afterGames)}:${state}`
    const cell = stopCells.get(key) || { afterGames: Math.min(6, afterGames), state, n: 0, stops: 0 }
    cell.n += 1
    if (stopped) cell.stops += 1
    stopCells.set(key, cell)
  }
  sessions.forEach((session, sIdx) => {
    const isFinalSession = sIdx === sessions.length - 1
    session.games.forEach((item, gIdx) => {
      const isLastOfSession = gIdx === session.games.length - 1
      if (isFinalSession && isLastOfSession) return
      const row = byGameId.get(item.gameId)
      if (!row) return
      const meta = row.meta
      const stopped = isLastOfSession ? 1 : 0
      const afterGames = Math.min(6, meta.sessionGameNumber)
      const state = stateKey(meta.streakAfter)
      addCell(afterGames, state, stopped)
      samples.push({
        stopped,
        features: {
          afterGames: Math.min(6, meta.sessionGameNumber),
          loseStreak: meta.streakAfter < 0 ? Math.min(3, -meta.streakAfter) : 0,
          winStreak: meta.streakAfter > 0 ? Math.min(3, meta.streakAfter) : 0,
          lateNight: meta.slot === 0 ? 1 : 0
        }
      })
    })
  })
  const stopModel = samples.length >= 20 ? trainStopHazard(samples, HAZARD_FEATURES, { l2: 1 }) : null
  const stopRows = []
  for (let afterGames = 1; afterGames <= 6; afterGames += 1) {
    const cells = {}
    let hasAny = false
    for (const bucket of STATE_BUCKETS) {
      const cell = stopCells.get(`${afterGames}:${bucket.key}`)
      if (!cell || !cell.n) {
        cells[bucket.key] = { n: 0, stops: 0, stopRate: null, ci: null }
        continue
      }
      hasAny = true
      const rate = cell.stops / cell.n
      cells[bucket.key] = {
        n: cell.n,
        stops: cell.stops,
        stopRate: round(rate, 4),
        ci: wilsonInterval(cell.stops, cell.n).map((v) => round(v, 4)),
        sufficient: cell.n >= 10
      }
    }
    if (hasAny) stopRows.push({ afterGames, label: afterGames >= 6 ? '6+' : String(afterGames), cells })
  }

  // 预计还会打几局
  let remaining = { inSession: false, played: 0, expectedMore: null }
  if (nextInfo && nextInfo.context.inSession) {
    const ctx = nextInfo.context
    const played = ctx.playedInSession
    let expectedMore = null
    if (stopModel) {
      const nowHour = shanghaiParts(ctx.now).hour
      const features = {
        afterGames: 1,
        loseStreak: ctx.streakAfter < 0 ? Math.min(3, -ctx.streakAfter) : 0,
        winStreak: ctx.streakAfter > 0 ? Math.min(3, ctx.streakAfter) : 0,
        lateNight: Math.floor(nowHour / 6) === 0 ? 1 : 0
      }
      let survival = 1
      let sum = 0
      for (let j = 1; j <= 20; j += 1) {
        features.afterGames = Math.min(6, played + j - 1)
        const stopProb = predictLogistic(stopModel, features)
        survival *= 1 - Math.min(0.999, Math.max(0.001, stopProb))
        sum += survival
      }
      expectedMore = round(sum, 2)
    }
    remaining = { inSession: true, played, expectedMore }
  }

  // 局间间隔
  const withinGaps = []
  for (let i = 1; i < rows.length; i += 1) {
    if (rows[i].features.newSession === 0) withinGaps.push(rows[i].meta.restMin)
  }
  const sortedGaps = [...withinGaps].sort((a, b) => a - b)
  const gap = {
    medianMin: round(quantile(sortedGaps, 0.5), 1),
    p25Min: round(quantile(sortedGaps, 0.25), 1),
    p75Min: round(quantile(sortedGaps, 0.75), 1),
    p90Min: round(quantile(sortedGaps, 0.9), 1),
    withinCount: sortedGaps.length
  }

  // 当前已停多久 → 还会不会接着开
  let wait = null
  if (nextInfo) {
    const elapsed = nextInfo.context.gapMin
    const sampleN = sortedGaps.filter((g) => g > elapsed).length
    let continueProb = null
    if (elapsed <= 120 && sampleN > 0) {
      const within = sortedGaps.filter((g) => g > elapsed && g <= 120).length
      continueProb = round(within / sampleN, 4)
    }
    wait = { elapsedMin: round(elapsed, 1), continueProb, sampleN }
  }

  // 开打时段节律
  const slotCounts = [0, 0, 0, 0]
  const windowMap = new Map()
  for (const session of sessions) {
    slotCounts[session.startSlot] += 1
    const key = `${session.weekday}:${session.startSlot}`
    const item = windowMap.get(key) || { weekday: session.weekday, slot: session.startSlot, sessions: 0 }
    item.sessions += 1
    windowMap.set(key, item)
  }
  const slotShares = slotCounts.map((count, slot) => ({
    slot,
    label: TIME_SLOT_LABELS[slot],
    sessions: count,
    share: totalSessions ? round(count / totalSessions, 4) : 0
  }))
  const topWindows = [...windowMap.values()]
    .sort((a, b) => b.sessions - a.sessions || a.weekday - b.weekday || a.slot - b.slot)
    .slice(0, 3)
    .map((item) => ({
      weekday: item.weekday,
      weekdayLabel: WEEKDAY_LABELS[item.weekday],
      slot: item.slot,
      slotLabel: TIME_SLOT_LABELS[item.slot],
      sessions: item.sessions,
      share: totalSessions ? round(item.sessions / totalSessions, 4) : 0
    }))
  const nextStart = { totalSessions, slotShares, topWindows }

  // 休息效应：上局胜/负 × 间隔档 → 下一局胜率
  const restEffect = []
  for (const last of ['win', 'loss']) {
    for (const bucket of REST_BUCKETS) {
      const bucketRows = []
      for (let i = 1; i < rows.length; i += 1) {
        const prevWin = rows[i - 1].y === 1
        if ((last === 'win') !== prevWin) continue
        if (!bucket.when(rows[i].meta.restMin)) continue
        bucketRows.push(rows[i].y)
      }
      const n = bucketRows.length
      const wins = bucketRows.reduce((a, b) => a + b, 0)
      restEffect.push({
        last,
        bucket: bucket.key,
        label: bucket.label,
        n,
        wins,
        winRate: n ? round(wins / n, 4) : null,
        ci: n ? wilsonInterval(wins, n).map((v) => round(v, 4)) : null,
        sufficient: n >= 10
      })
    }
  }
  const lossShort = restEffect.find((g) => g.last === 'loss' && g.bucket === 'short')
  const lossLong = restEffect.find((g) => g.last === 'loss' && g.bucket === 'long')
  let restTakeaway = null
  if (lossShort && lossLong && lossShort.sufficient && lossLong.sufficient && lossShort.winRate != null && lossLong.winRate != null) {
    const diff = (lossLong.winRate - lossShort.winRate) * 100
    if (diff >= 3) {
      restTakeaway = `上局输了之后：立刻再开下一局胜率 ${pct(lossShort.winRate)}（${lossShort.n} 局），休息 1 小时以上或隔天再开是 ${pct(lossLong.winRate)}（${lossLong.n} 局），休息后明显更好。`
    } else if (diff <= -3) {
      restTakeaway = `上局输了之后：立刻再开下一局胜率 ${pct(lossShort.winRate)}（${lossShort.n} 局），休息 1 小时以上或隔天再开是 ${pct(lossLong.winRate)}（${lossLong.n} 局），你的数据里立刻再开反而更好。`
    } else {
      restTakeaway = `上局输了之后：立刻再开 ${pct(lossShort.winRate)}（${lossShort.n} 局）与休息后再开 ${pct(lossLong.winRate)}（${lossLong.n} 局）差别不大。`
    }
  }

  return {
    sessions: sessionsSummary,
    stopHazard: { columns: STATE_BUCKETS.map((b) => ({ key: b.key, label: b.label })), rows: stopRows, model: stopModel ? { n: stopModel.n } : null },
    remaining,
    gap,
    wait,
    nextStart,
    restEffect,
    restTakeaway
  }
}

function buildArrangement(store, dataset) {
  const groupsMap = new Map(STATE_BUCKETS.map((b) => [b.key, { ally: [], enemy: [], diff: [] }]))
  const allAlly = []
  const allEnemy = []
  const allDiff = []
  for (const row of dataset.rows) {
    const participants = (store.participants && store.participants[String(row.gameId)]) || []
    if (participants.length < 4) continue
    const self = participants.find((p) => p.puuid === store.puuid)
    if (!self) continue
    const scores = buildPerformanceScores(participants, row.meta.durationSec)
    const ally = []
    const enemy = []
    for (const p of participants) {
      if (p.puuid === self.puuid) continue
      const score = scores.get(p.puuid)
      if (score == null) continue
      if (p.teamId === self.teamId) ally.push(score)
      else enemy.push(score)
    }
    if (!ally.length || !enemy.length) continue
    const allyAvg = mean(ally)
    const enemyAvg = mean(enemy)
    const diff = allyAvg - enemyAvg
    const bucket = STATE_BUCKETS.find((b) => b.when(row.features.streak))
    if (!bucket) continue
    const group = groupsMap.get(bucket.key)
    group.ally.push(allyAvg)
    group.enemy.push(enemyAvg)
    group.diff.push(diff)
    allAlly.push(allyAvg)
    allEnemy.push(enemyAvg)
    allDiff.push(diff)
  }
  const summarize = (ally, enemy, diff) => {
    const n = diff.length
    if (!n) return { n: 0, allyScore: null, enemyScore: null, diff: null, diffCi: null, sufficient: false, significant: false }
    const ci = bootstrapMeanCI(diff, { B: 1000, seed: 20261216 })
    const sufficient = n >= 20
    const roundCi = [round(ci[0], 2), round(ci[1], 2)]
    return {
      n,
      allyScore: round(mean(ally), 1),
      enemyScore: round(mean(enemy), 1),
      diff: round(mean(diff), 2),
      diffCi: roundCi,
      sufficient,
      significant: sufficient && (roundCi[0] > 0 || roundCi[1] < 0)
    }
  }
  const groups = STATE_BUCKETS.map((bucket) => {
    const group = groupsMap.get(bucket.key)
    return { state: bucket.key, label: bucket.label, ...summarize(group.ally, group.enemy, group.diff) }
  })
  const overall = summarize(allAlly, allEnemy, allDiff)
  const verdict = groups.some((g) => g.significant) ? 'evidence' : 'no_evidence'
  return {
    groups,
    overall,
    verdict,
    note: '表现分由同局 10 人的击杀+助攻、分均伤害、分均经济、分均视野、参团率标准化得到（未直接使用胜负标记）；同局表现仍与胜负相关，结果仅作相关性描述，不代表因果。'
  }
}

function buildAdvice(dataset, nextInfo, nextGame, rhythm) {
  if (!nextInfo || !nextGame) return ''
  const ctx = nextInfo.context
  const probText = pct(nextGame.probability)
  const lossShort = rhythm.restEffect.find((g) => g.last === 'loss' && g.bucket === 'short')
  const lossLong = rhythm.restEffect.find((g) => g.last === 'loss' && g.bucket === 'long')

  if (ctx.streakAfter <= -2 && lossShort && lossLong && lossShort.sufficient && lossLong.sufficient && lossLong.winRate - lossShort.winRate >= 0.03) {
    return `你正处在 ${-ctx.streakAfter} 连败：历史上告负后立刻再开下一局胜率 ${pct(lossShort.winRate)}（${lossShort.n} 局），休息 1 小时以上再开是 ${pct(lossLong.winRate)}（${lossLong.n} 局）。模型给下一局 ${probText}，建议先歇一歇。`
  }
  if (ctx.inSession && ctx.playedInSession >= 2 && rhythm.remaining.expectedMore != null) {
    return `本 session 已连打 ${ctx.playedInSession} 局，按停手模型预计还会再打 ${rhythm.remaining.expectedMore} 局；模型给下一局胜率 ${probText}。`
  }
  if (nextGame.confidence === 'strong') {
    const top = nextGame.factors[0]
    return `模型给下一局胜率 ${probText}${top ? `，主要因子是「${top.label}」` : ''}。预测已记录，下一局结束后自动对账。`
  }
  return `当前状态和你的日常平均差别不大，这局接近五五开（模型 ${probText}）；预测会记下来，下一局打完后自动对账。`
}

function emptyAnalysis(scope, now) {
  return {
    meta: {
      scope,
      scopeLabel: SCOPE_LABELS[scope],
      validGames: 0,
      wins: 0,
      losses: 0,
      winRate: null,
      firstCreation: null,
      lastCreation: null,
      sufficient: false,
      minModelGames: MIN_MODEL_GAMES,
      modelVersion: MODEL_VERSION,
      generatedAt: new Date(now).toISOString()
    },
    nextGame: null,
    backtest: { n: 0, model: null, baselines: null, candidates: {}, bestBaseline: null, deltaVsBest: null, calibration: [], hasSignal: false, highConfidence: null, weights: null },
    factors: [],
    rhythm: buildRhythm({ rows: [], sessions: [] }, null),
    arrangement: { groups: [], overall: { n: 0 }, verdict: 'no_evidence', note: '' },
    lineup: { gameId: null, available: false, reason: 'NOT_FETCHED' }
  }
}

function analyzeElo(store, options = {}) {
  const scope = normalizeScope(options.scope)
  const now = Number.isFinite(options.now) ? options.now : Date.now()
  if (!store || !store.puuid) {
    return emptyAnalysis(scope, now)
  }
  const dataset = buildEloRows(store, { scope, now })
  const rows = dataset.rows
  if (!rows.length) return emptyAnalysis(scope, now)

  const wins = rows.reduce((a, r) => a + r.y, 0)
  const meta = {
    scope,
    scopeLabel: SCOPE_LABELS[scope],
    validGames: rows.length,
    wins,
    losses: rows.length - wins,
    winRate: round(wins / rows.length, 4),
    firstCreation: dataset.range.first,
    lastCreation: dataset.range.last,
    sufficient: rows.length >= MIN_MODEL_GAMES,
    minModelGames: MIN_MODEL_GAMES,
    modelVersion: MODEL_VERSION,
    generatedAt: new Date(now).toISOString()
  }

  const nextInfo = buildNextEloFeatures(dataset, now)
  const rhythm = buildRhythm(dataset, nextInfo)
  const arrangement = buildArrangement(store, dataset)
  const lineup = { gameId: rows[rows.length - 1].gameId, available: false, reason: 'NOT_FETCHED' }

  if (!meta.sufficient) {
    return {
      meta,
      nextGame: null,
      backtest: { n: 0, model: null, baselines: null, candidates: {}, bestBaseline: null, deltaVsBest: null, calibration: [], hasSignal: false, highConfidence: null, weights: null },
      factors: [],
      rhythm,
      arrangement,
      lineup
    }
  }

  const featureNames = dataset.featureNames
  // 贝叶斯模型平均：硬币 / 历史基准率 / 近 10 场收缩胜率 / 贝叶斯个人状态模型（经验贝叶斯先验）
  const wf = walkForwardBayesEnsemble(rows, featureNames, {
    minTrain: MIN_TRAIN,
    refitEvery: REFIT_EVERY,
    l2Candidates: L2_CANDIDATES,
    eta: ENSEMBLE_ETA
  })
  const backtest = evaluateForecastBacktest(wf.predictions, {
    B: 2000,
    minSignalN: 60,
    baselineKeys: ['coin', 'baseRate', 'recent10', 'state', 'bayes'],
    confidenceMargin: CONFIDENCE_MARGIN
  })
  const finalFit = wf.finalFit || { alpha: 1, model: trainLogistic(rows, featureNames, { l2: 1 }) }
  const model = finalFit.model
  const weights = wf.weights
  const weightsObj = Object.fromEntries(EMBEDDED_WEIGHT_KEYS.map((key, i) => [key, round(weights[i], 4)]))
  const stats = coefficientStats(model)
  const factors = stats.rows.map((row) => ({
    key: row.key,
    label: FEATURE_LABELS[row.key] || row.key,
    coefStd: round(row.coefStd, 4),
    se: round(row.se, 4),
    ci95: row.ci95.map((v) => round(v, 4)),
    deltaPp: round(row.deltaPp, 2),
    deltaPpCi95: row.deltaPpCi95.map((v) => round(v, 2)),
    significant: row.significant
  }))

  // 下一局：各候选预测 → 模型平均概率；区间由贝叶斯后验样本 + 基线点质量按权重混合
  const recentRows = rows.slice(-10)
  const recentWins = recentRows.reduce((a, r) => a + r.y, 0)
  const pCoin = 0.5
  const pBase = (wins + 1) / (rows.length + 2)
  const pRecent = (recentWins + 2.5) / (recentRows.length + 5)
  const bayes = posteriorPredictive(model, nextInfo.features, { samples: 512, seed: 20261216 })
  const ensembleProbability = mixProbabilities(weights, [pCoin, pBase, pRecent, bayes.probability])
  const mixturePairs = []
  const bayesWeight = weights[3] || 0
  for (const value of bayes.samples) mixturePairs.push({ value, weight: bayesWeight / bayes.samples.length })
  mixturePairs.push({ value: pCoin, weight: weights[0] || 0 })
  mixturePairs.push({ value: pBase, weight: weights[1] || 0 })
  mixturePairs.push({ value: pRecent, weight: weights[2] || 0 })
  const mixLow = clamp(weightedQuantile(mixturePairs, 0.1), 0.01, 0.99)
  const mixHigh = clamp(weightedQuantile(mixturePairs, 0.9), 0.01, 0.99)

  const factorRows = activeFactorRows(model, nextInfo.features)
  const topFactors = factorRows.filter((row) => Math.abs(row.deltaPp) >= 0.05).slice(0, 4)
  const confidence = backtest.hasSignal ? 'strong' : 'weak'
  const nextGame = {
    probability: round(ensembleProbability, 4),
    low: round(Math.min(mixLow, ensembleProbability), 4),
    high: round(Math.max(mixHigh, ensembleProbability), 4),
    modelProbability: round(bayes.probability, 4),
    confidence,
    weights: weightsObj,
    components: {
      coin: round(pCoin, 4),
      baseRate: round(pBase, 4),
      recent10: round(pRecent, 4),
      bayes: round(bayes.probability, 4)
    },
    factors: topFactors,
    allFactors: factorRows.slice(0, 8),
    context: {
      inSession: nextInfo.context.inSession,
      playedInSession: nextInfo.context.playedInSession,
      streakAfter: nextInfo.context.streakAfter,
      gapMin: round(nextInfo.context.gapMin, 1),
      lastMode: nextInfo.context.lastMode
    },
    advice: ''
  }
  nextGame.advice = buildAdvice(dataset, nextInfo, nextGame, rhythm)

  const roundMetrics = (metrics) => (metrics ? {
    brier: round(metrics.brier, 4),
    logLoss: round(metrics.logLoss, 4),
    auc: round(metrics.auc, 4),
    accuracy: round(metrics.accuracy, 4),
    meanPredicted: round(metrics.meanPredicted, 4),
    actualWinRate: round(metrics.actualWinRate, 4)
  } : null)

  return {
    meta,
    nextGame,
    backtest: {
      n: backtest.n,
      model: roundMetrics(backtest.model),
      baselines: backtest.baselines ? Object.fromEntries(Object.entries(backtest.baselines).map(([key, value]) => [key, roundMetrics(value)])) : null,
      candidates: backtest.candidates ? Object.fromEntries(Object.entries(backtest.candidates).map(([key, value]) => [key, roundMetrics(value)])) : {},
      bestBaseline: backtest.bestBaseline,
      deltaVsBest: backtest.deltaVsBest ? {
        brier: round(backtest.deltaVsBest.brier, 4),
        brierCi95: backtest.deltaVsBest.brierCi95.map((v) => round(v, 4)),
        logLoss: round(backtest.deltaVsBest.logLoss, 4),
        logLossCi95: backtest.deltaVsBest.logLossCi95.map((v) => round(v, 4))
      } : null,
      calibration: backtest.calibration.map((row) => ({
        key: row.key,
        label: row.label,
        n: row.n,
        predicted: round(row.predicted, 4),
        actual: round(row.actual, 4)
      })),
      hasSignal: backtest.hasSignal,
      highConfidence: backtest.highConfidence ? {
        margin: backtest.highConfidence.margin,
        n: backtest.highConfidence.n,
        hits: backtest.highConfidence.hits,
        hitRate: round(backtest.highConfidence.hitRate, 4),
        ci: backtest.highConfidence.ci ? backtest.highConfidence.ci.map((v) => round(v, 4)) : null,
        coverage: round(backtest.highConfidence.coverage, 4),
        sufficient: backtest.highConfidence.sufficient
      } : null,
      weights: { ...weightsObj, priorAlpha: finalFit.alpha }
    },
    factors,
    rhythm,
    arrangement,
    lineup
  }
}

module.exports = {
  MODEL_VERSION,
  MIN_MODEL_GAMES,
  analyzeElo,
  buildRhythm,
  buildArrangement,
  describeFactor,
  pct
}
