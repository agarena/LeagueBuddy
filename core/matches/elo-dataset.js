'use strict'

// Elo 建模特征层：从本地对局库构造按时间升序的「单局特征行」与会话（session）列表。
// 所有特征只用该局之前的历史计算（严格因果）；只用胜负与表现/时间数据，不读取 LP。

const { primaryModeOf } = require('./duo')
const { mean, sampleStd } = require('./elo-model')

const SESSION_GAP_MIN = 120 // 两局间隔超过 2 小时视为新 session
const MAX_REST_MIN = 1440 // 休息时长封顶 24 小时
const STREAK_CAP = 5
const SESSION_INDEX_CAP = 8
const GAMES_TODAY_CAP = 10
const RECENT_WINDOW = 10

const SCOPES = ['all', 'ranked', 'solo', 'aram']
const SCOPE_LABELS = {
  all: '全部有效对局',
  ranked: '排位单双',
  solo: '单排',
  aram: '大乱斗'
}

const TIME_SLOT_LABELS = ['00:00-06:00', '06:00-12:00', '12:00-18:00', '18:00-24:00']
const WEEKDAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
const MODE_DUMMIES = [
  { key: 'mode_solo', mode: 'solo' },
  { key: 'mode_flex', mode: 'flex' },
  { key: 'mode_aram', mode: 'aram' },
  { key: 'mode_normal', mode: 'normal' }
]

const BASE_FEATURES = [
  'streak',
  'sessionIndex',
  'restLog',
  'newSession',
  'gamesToday',
  'slot_0',
  'slot_1',
  'slot_2',
  'slot_3',
  'weekend',
  'recentWinRate10',
  'recentForm'
]

const FEATURE_LABELS = {
  streak: '连胜/连败',
  sessionIndex: '连续游玩局数',
  restLog: '休息时长',
  newSession: '新开一局（跨 session）',
  gamesToday: '当天已打局数',
  slot_0: '凌晨时段 00-06',
  slot_1: '上午时段 06-12',
  slot_2: '下午时段 12-18',
  slot_3: '晚间时段 18-24',
  weekend: '周末',
  recentWinRate10: '近 10 场胜率',
  recentForm: '近期个人状态',
  mode_solo: '单排模式',
  mode_flex: '灵活组排',
  mode_aram: '大乱斗模式',
  mode_normal: '普通匹配'
}

const partsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23'
})

function shanghaiParts(timestamp) {
  const date = new Date(timestamp)
  const parts = Object.fromEntries(partsFormatter.formatToParts(date).map((part) => [part.type, part.value]))
  const year = Number(parts.year)
  const month = Number(parts.month)
  const day = Number(parts.day)
  const hour = Number(parts.hour)
  const weekday = (new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7
  const padded = (n) => String(n).padStart(2, '0')
  return { year, month, day, hour, weekday, dayKey: `${year}-${padded(month)}-${padded(day)}` }
}

function normalizeScope(scope) {
  const value = scope == null || scope === '' ? 'all' : String(scope).toLowerCase()
  return SCOPES.includes(value) ? value : 'all'
}

function scopeMatches(scope, game) {
  if (scope === 'all') return true
  const mode = primaryModeOf(game)
  if (scope === 'solo') return mode === 'solo'
  if (scope === 'ranked') return mode === 'solo' || mode === 'flex'
  if (scope === 'aram') return mode === 'aram'
  return true
}

function featureNamesFor(scope) {
  return scope === 'all' ? [...BASE_FEATURES, ...MODE_DUMMIES.map((m) => m.key)] : [...BASE_FEATURES]
}

function modeDummies(mode) {
  const out = {}
  for (const item of MODE_DUMMIES) out[item.key] = item.mode === mode ? 1 : 0
  return out
}

// 个人单局原始表现分量（与胜负无关）：参战击杀、分均伤害、分均死亡（取负）、分均补刀
function selfFormComponents(self, durationSec) {
  const minutes = Math.max(1, (Number(durationSec) || 0) / 60)
  const kills = Number(self.kills) || 0
  const deaths = Number(self.deaths) || 0
  const assists = Number(self.assists) || 0
  const damage = Number(self.damageDealt) || 0
  const cs = Number(self.cs) || 0
  return [
    Math.log1p(kills + assists),
    damage / minutes,
    -(deaths / minutes),
    cs / minutes
  ]
}

function welfordZ(stats, values) {
  if (!stats.count || stats.count < 2) return 0
  const sd = Math.sqrt(stats.m2 / (stats.count - 1))
  if (sd < 1e-9) return 0
  return values.map((v, i) => (v - stats.mean[i]) / sd)
}

function welfordUpdate(stats, values) {
  stats.count += 1
  const n = stats.count
  for (let i = 0; i < values.length; i += 1) {
    const delta = values[i] - stats.mean[i]
    stats.mean[i] += delta / n
    stats.m2[i] += delta * (values[i] - stats.mean[i])
  }
}

function quantile(sorted, q) {
  if (!sorted.length) return null
  const pos = (sorted.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  if (lo === hi) return sorted[lo]
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

function extractValidGames(store, scope) {
  const selfPuuid = store.puuid
  const list = []
  for (const game of Object.values(store.games || {})) {
    if (game.kind !== 'matched') continue
    if (!scopeMatches(scope, game)) continue
    const rows = (store.participants && store.participants[String(game.gameId)]) || []
    const self = rows.find((p) => p.puuid === selfPuuid)
    if (!self) continue
    if (self.remake || self.abort) continue
    if (!Number.isFinite(Number(game.creation))) continue
    list.push({ game, self, rows })
  }
  list.sort((a, b) => a.game.creation - b.game.creation || a.game.gameId - b.game.gameId)
  return list
}

function buildEloRows(store, options = {}) {
  const puuid = options.selfPuuid || store.puuid
  if (puuid && store.puuid !== puuid) {
    // 调用方指定了其他 puuid 时按该身份扫描
    store = { ...store, puuid }
  }
  const scope = normalizeScope(options.scope)
  const games = extractValidGames(store, scope)
  const featureNames = featureNamesFor(scope)

  const rows = []
  const sessions = []
  let sessionId = 0
  let prev = null
  let streak = 0
  let recentOutcomes = []
  let recentForms = []
  const welford = { count: 0, mean: [0, 0, 0, 0], m2: [0, 0, 0, 0] }
  const dailyCounts = new Map()
  const championCounts = new Map()

  for (const { game, self } of games) {
    const creation = Number(game.creation)
    const durationSec = Math.max(0, Number(game.durationSec) || 0)
    const endAt = creation + durationSec * 1000
    const parts = shanghaiParts(creation)

    let gapMin = null
    if (prev) gapMin = (creation - prev.endAt) / 60000
    const newSession = !prev || gapMin == null || gapMin > SESSION_GAP_MIN || gapMin < 0
    if (newSession) {
      sessionId += 1
      sessions.push({
        id: sessionId,
        start: creation,
        end: endAt,
        games: [],
        wins: 0,
        losses: 0,
        startHour: parts.hour,
        startSlot: Math.floor(parts.hour / 6),
        weekday: parts.weekday,
        dayKey: parts.dayKey
      })
    }
    const session = sessions[sessions.length - 1]
    const sessionGameNumber = session.games.length + 1
    const restMin = gapMin == null ? MAX_REST_MIN : Math.max(0, Math.min(MAX_REST_MIN, gapMin))
    const dayKey = parts.dayKey
    const gamesToday = Math.min(GAMES_TODAY_CAP, dailyCounts.get(dayKey) || 0)
    const slot = Math.floor(parts.hour / 6)
    const recentWins = recentOutcomes.reduce((a, b) => a + b, 0)
    const recentN = recentOutcomes.length
    const recentWinRate10 = (recentWins + 2.5) / (recentN + 5) - 0.5
    const recentForm = recentForms.length ? mean(recentForms) : 0
    const mode = primaryModeOf(game)
    const streakBefore = streak
    const championId = Number(self.championId) || 0
    const features = {
      streak: Math.max(-STREAK_CAP, Math.min(STREAK_CAP, streak)),
      sessionIndex: Math.min(SESSION_INDEX_CAP, newSession ? 0 : sessionGameNumber - 1),
      restLog: Math.log1p(restMin),
      newSession: newSession ? 1 : 0,
      gamesToday,
      slot_0: slot === 0 ? 1 : 0,
      slot_1: slot === 1 ? 1 : 0,
      slot_2: slot === 2 ? 1 : 0,
      slot_3: slot === 3 ? 1 : 0,
      weekend: parts.weekday >= 5 ? 1 : 0,
      recentWinRate10,
      recentForm
    }
    if (scope === 'all') Object.assign(features, modeDummies(mode))
    const y = self.win ? 1 : 0

    // 更新状态（供之后的行使用）
    streak = y ? (streak > 0 ? streak + 1 : 1) : streak < 0 ? streak - 1 : -1
    recentOutcomes.push(y)
    if (recentOutcomes.length > RECENT_WINDOW) recentOutcomes.shift()

    const comps = selfFormComponents(self, durationSec)
    const z = welfordZ(welford, comps)
    const gameForm = z.length ? mean(z) : 0
    recentForms.push(gameForm)
    if (recentForms.length > RECENT_WINDOW) recentForms.shift()
    welfordUpdate(welford, comps)

    dailyCounts.set(dayKey, (dailyCounts.get(dayKey) || 0) + 1)
    championCounts.set(championId, (championCounts.get(championId) || 0) + 1)

    const nextWins = recentOutcomes.reduce((a, b) => a + b, 0)
    const nextN = recentOutcomes.length
    const recentWinRate10Next = (nextWins + 2.5) / (nextN + 5) - 0.5
    const recentFormNext = recentForms.length ? mean(recentForms) : 0

    session.games.push({ gameId: game.gameId, creation, win: y === 1, durationSec })
    if (y) session.wins += 1
    else session.losses += 1
    session.end = Math.max(session.end, endAt)

    rows.push({
      gameId: game.gameId,
      creation,
      y,
      features,
      meta: {
        gameId: game.gameId,
        creation,
        endAt,
        durationSec,
        queueId: game.queueId,
        gameMode: game.gameMode,
        mode,
        championId,
        position: self.position || null,
        win: y === 1,
        sessionId,
        sessionGameNumber,
        restMin,
        streakBefore,
        streakAfter: streak,
        hour: parts.hour,
        slot,
        weekday: parts.weekday,
        dayKey,
        recentWinRate10Next,
        recentFormNext,
        dailyCountAfter: dailyCounts.get(dayKey) || 0,
        championGamesBefore: championCounts.get(championId) - 1
      }
    })
    prev = { endAt }
  }

  return {
    scope,
    featureNames,
    rows,
    sessions,
    range: rows.length ? { first: rows[0].creation, last: rows[rows.length - 1].creation } : null,
    generatedAt: options.now || Date.now()
  }
}

// 由当前时刻推导「下一局」的特征向量（与训练行同口径）。
function buildNextEloFeatures(dataset, now = Date.now()) {
  const { rows, scope } = dataset
  if (!rows || !rows.length) return null
  const last = rows[rows.length - 1]
  const meta = last.meta
  const gapMin = Math.max(0, (now - meta.endAt) / 60000)
  const inSession = gapMin <= SESSION_GAP_MIN
  const parts = shanghaiParts(now)
  const slot = Math.floor(parts.hour / 6)
  const gamesToday = parts.dayKey === meta.dayKey ? Math.min(GAMES_TODAY_CAP, meta.dailyCountAfter) : 0
  const features = {
    streak: Math.max(-STREAK_CAP, Math.min(STREAK_CAP, meta.streakAfter)),
    sessionIndex: inSession ? Math.min(SESSION_INDEX_CAP, meta.sessionGameNumber) : 0,
    restLog: Math.log1p(Math.min(MAX_REST_MIN, gapMin)),
    newSession: inSession ? 0 : 1,
    gamesToday,
    slot_0: slot === 0 ? 1 : 0,
    slot_1: slot === 1 ? 1 : 0,
    slot_2: slot === 2 ? 1 : 0,
    slot_3: slot === 3 ? 1 : 0,
    weekend: parts.weekday >= 5 ? 1 : 0,
    recentWinRate10: meta.recentWinRate10Next,
    recentForm: meta.recentFormNext
  }
  if (scope === 'all') Object.assign(features, modeDummies(meta.mode))
  return {
    features,
    context: {
      now,
      gapMin,
      inSession,
      playedInSession: inSession ? meta.sessionGameNumber : 0,
      lastResultWin: meta.streakAfter > 0,
      streakAfter: meta.streakAfter,
      lastMode: meta.mode,
      lastChampionId: meta.championId,
      lastEndAt: meta.endAt
    }
  }
}

module.exports = {
  SESSION_GAP_MIN,
  MAX_REST_MIN,
  STREAK_CAP,
  SESSION_INDEX_CAP,
  GAMES_TODAY_CAP,
  SCOPES,
  SCOPE_LABELS,
  TIME_SLOT_LABELS,
  WEEKDAY_LABELS,
  FEATURE_LABELS,
  MODE_DUMMIES,
  normalizeScope,
  featureNamesFor,
  shanghaiParts,
  quantile,
  buildEloRows,
  buildNextEloFeatures,
  selfFormComponents
}
