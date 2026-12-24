'use strict'

// 局内提醒场景（A3-4）：按 userdata/ai/coach-rules.json 的 live 段，
// 1) 进入对局/识别到敌方打野后，用阿卡丽（core/vendor/akari/analysis.js）对敌方打野最近对局的
//    前期抓人分析生成开局提醒；
// 2) 装备价值差超过阈值时提醒谨慎，按阶梯去重并带冷却。
// 只做判断与调用注入的 notify，不直接访问 LCU / SGP；所有异常在内部吞掉，不抛到主流程。

const { analyzeGames } = require('../../vendor/akari/analysis')

const DEFAULT_LIVE_CONFIG = Object.freeze({
  jungleGankReminder: true,
  equipmentLeadThreshold: 1500,
  equipmentLeadRepeatStep: 1500,
  cooldownSec: 60,
})

// 少于这个场数（有 details.jungle 的样本）不生成抓人提醒，不编造倾向
const MIN_SAMPLE_GAMES = 3
const EARLY_GANK_RATE_HINT = 0.5

const LANES = ['top', 'mid', 'bot']
const LANE_LABELS = Object.freeze({ top: '上路', mid: '中路', bot: '下路' })
const LANE_ALIASES = Object.freeze({
  TOP: 'top',
  上: 'top',
  上路: 'top',
  上单: 'top',
  MID: 'mid',
  MIDDLE: 'mid',
  中: 'mid',
  中路: 'mid',
  中单: 'mid',
  BOT: 'bot',
  BOTTOM: 'bot',
  ADC: 'bot',
  下: 'bot',
  下路: 'bot',
  射手: 'bot',
  UTILITY: 'bot',
  SUPPORT: 'bot',
  SUP: 'bot',
  辅助: 'bot',
})

const LIVE_CONFIG_KEYS = ['jungleGankReminder', 'equipmentLeadThreshold', 'equipmentLeadRepeatStep', 'cooldownSec']

function errorText(error) {
  return (error && error.message) || String(error || '未知错误')
}

function safeArray(value) {
  return Array.isArray(value) ? value : []
}

function normalizeLane(value) {
  if (value == null) return null
  const key = String(value).trim().toUpperCase()
  if (!key) return null
  return LANE_ALIASES[key] || null
}

function pickLiveSection(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  if (raw.live && typeof raw.live === 'object' && !Array.isArray(raw.live)) return raw.live
  if (LIVE_CONFIG_KEYS.some((key) => Object.prototype.hasOwnProperty.call(raw, key))) return raw
  return {}
}

function normalizeLiveConfig(raw) {
  const source = pickLiveSection(raw)
  const threshold = Number(source.equipmentLeadThreshold)
  const repeatStep = Number(source.equipmentLeadRepeatStep)
  const cooldownSec = Number(source.cooldownSec)
  return {
    jungleGankReminder: source.jungleGankReminder !== false,
    equipmentLeadThreshold:
      Number.isFinite(threshold) && threshold > 0 ? threshold : DEFAULT_LIVE_CONFIG.equipmentLeadThreshold,
    equipmentLeadRepeatStep:
      Number.isFinite(repeatStep) && repeatStep > 0 ? repeatStep : DEFAULT_LIVE_CONFIG.equipmentLeadRepeatStep,
    cooldownSec: Number.isFinite(cooldownSec) && cooldownSec >= 0 ? cooldownSec : DEFAULT_LIVE_CONFIG.cooldownSec,
  }
}

function laneSetFromPositions(positions) {
  const set = new Set()
  for (const item of safeArray(positions)) {
    const lane = normalizeLane(item && item.lane)
    if (lane) set.add(lane)
  }
  return set
}

function countLanesFromPositions(positions) {
  const counts = { top: 0, mid: 0, bot: 0 }
  for (const item of safeArray(positions)) {
    const lane = normalizeLane(item && item.lane)
    if (lane) counts[lane] += 1
  }
  return counts
}

function sumLanes(counts) {
  return LANES.reduce((sum, lane) => sum + (Number(counts[lane]) || 0), 0)
}

function pickTopLane(laneCounts) {
  let topLane = null
  let best = 0
  for (const lane of LANES) {
    const count = Number(laneCounts[lane]) || 0
    if (count > best) {
      best = count
      topLane = lane
    }
  }
  return topLane
}

// 从 analyzeGames 的结果 map 或单场分析对象里取带 details.jungle 的样本
function collectSingleSamples(analysis, games) {
  const samples = []
  const map = analysis && typeof analysis === 'object' ? analysis.map : null
  if (map && typeof map === 'object' && !Array.isArray(map)) {
    for (const single of Object.values(map)) {
      const details = single && single.details
      const jungle = details && details.jungle
      if (jungle && typeof jungle === 'object') samples.push({ jungle, details })
    }
  }
  if (!samples.length) {
    for (const item of safeArray(games)) {
      const single = item && item.single ? item.single : item
      const details = single && single.details
      const jungle = details && details.jungle
      if (jungle && typeof jungle === 'object') samples.push({ jungle, details })
    }
  }
  return samples
}

function summarizeSamples(samples) {
  const laneCounts = { top: 0, mid: 0, bot: 0 }
  let sampleCount = 0
  let earlyGankGames = 0
  let gankGames = 0
  let earlyDeathsSum = 0
  let earlyDeathsCount = 0
  for (const { jungle, details } of samples) {
    sampleCount += 1
    let lanes = laneSetFromPositions(jungle.gankPositions)
    if (!lanes.size) {
      lanes = laneSetFromPositions([
        ...safeArray(jungle.level3KillPositions),
        ...safeArray(jungle.level4KillPositions),
      ])
    }
    for (const lane of lanes) laneCounts[lane] += 1
    if (lanes.size) gankGames += 1
    if (jungle.level3GankDetected || jungle.level4GankDetected) earlyGankGames += 1
    const earlyDeaths = details ? details.earlyDeathsWithEnemyJunglerInvolved : null
    if (typeof earlyDeaths === 'number' && Number.isFinite(earlyDeaths)) {
      earlyDeathsSum += earlyDeaths
      earlyDeathsCount += 1
    }
  }
  return { laneCounts, sampleCount, earlyGankGames, gankGames, earlyDeathsSum, earlyDeathsCount }
}

// 只有聚合结果（没有逐场 map）时的兜底：按抓人次数估算各路线场数，封顶到样本场数
function summarizeAggregate(aggregate) {
  const sampleCount = Math.max(0, Math.floor(Number(aggregate.gamesAnalyzed) || 0))
  if (sampleCount <= 0) return null
  let laneCounts = countLanesFromPositions(aggregate.gankPositions)
  if (!sumLanes(laneCounts)) {
    const early = aggregate.earlyGank && typeof aggregate.earlyGank === 'object' ? aggregate.earlyGank : {}
    laneCounts = countLanesFromPositions([
      ...safeArray(early.level3KillPositions),
      ...safeArray(early.level4KillPositions),
    ])
  }
  if (!sumLanes(laneCounts)) {
    laneCounts = {
      top: Math.max(0, Math.floor(Number(aggregate.totalTopGanks) || 0)),
      mid: Math.max(0, Math.floor(Number(aggregate.totalMidGanks) || 0)),
      bot: Math.max(0, Math.floor(Number(aggregate.totalBotGanks) || 0)),
    }
  }
  for (const lane of LANES) laneCounts[lane] = Math.min(sampleCount, laneCounts[lane])
  const early = aggregate.earlyGank && typeof aggregate.earlyGank === 'object' ? aggregate.earlyGank : {}
  const rate3 = Number(early.level3GankRate)
  const rate4 = Number(early.level4GankRate)
  const rate = Math.max(Number.isFinite(rate3) ? rate3 : 0, Number.isFinite(rate4) ? rate4 : 0)
  const earlyGankRate = Math.min(1, Math.max(0, rate))
  const earlyGankGames = Math.round(earlyGankRate * sampleCount)
  const gankGames = Math.min(sampleCount, sumLanes(laneCounts))
  return { laneCounts, sampleCount, earlyGankGames, gankGames, earlyDeathsSum: 0, earlyDeathsCount: 0, earlyGankRate }
}

function buildTendencyNote({ sampleCount, laneCounts, earlyGankRate, earlyDeathsCount, earlyDeathsSum, approximate }) {
  const pct = Math.round(earlyGankRate * 100)
  let note =
    `近 ${sampleCount} 场${approximate ? '（按抓人次数估算）' : ''}前期抓人：` +
    `上路 ${laneCounts.top} 场、中路 ${laneCounts.mid} 场、下路 ${laneCounts.bot} 场；` +
    `前 4 分钟抓人率 ${pct}%`
  if (earlyDeathsCount > 0) {
    note += `；前 15 分钟平均被对方打野击杀 ${(earlyDeathsSum / earlyDeathsCount).toFixed(1)} 次`
  }
  return note
}

function extractJungleTendency(input = {}) {
  try {
    const source = input && typeof input === 'object' ? input : {}
    const championId = Number(source.enemyJunglerId) || 0
    if (championId <= 0) return null
    const games = Array.isArray(source.games) && source.games.length ? source.games : null
    let analysis = source.analysis && typeof source.analysis === 'object' ? source.analysis : null
    if (!analysis && games && source.puuid) {
      try {
        analysis = analyzeGames(games, String(source.puuid))
      } catch {
        analysis = null
      }
    }
    const samples = collectSingleSamples(analysis, games)
    let summary = null
    let approximate = false
    if (samples.length) {
      summary = summarizeSamples(samples)
    } else {
      const aggregate = analysis && analysis.jungle
      if (!aggregate || typeof aggregate !== 'object') return null
      summary = summarizeAggregate(aggregate)
      if (!summary) return null
      approximate = true
    }
    const { sampleCount, laneCounts, earlyGankGames, gankGames, earlyDeathsSum, earlyDeathsCount } = summary
    if (sampleCount < MIN_SAMPLE_GAMES) return null
    const earlyGankRate =
      summary.earlyGankRate != null
        ? summary.earlyGankRate
        : Math.round((earlyGankGames / sampleCount) * 1000) / 1000
    const topLane = pickTopLane(laneCounts)
    const avgEarlyDeaths =
      earlyDeathsCount > 0 ? Math.round((earlyDeathsSum / earlyDeathsCount) * 10) / 10 : null
    return {
      championId,
      sampleCount,
      topLane,
      laneCounts,
      earlyGankRate,
      earlyGankGames,
      gankGames,
      avgEarlyDeathsWithEnemyJungler: avgEarlyDeaths,
      approximate,
      note: buildTendencyNote({
        sampleCount,
        laneCounts,
        earlyGankRate,
        earlyDeathsCount,
        earlyDeathsSum,
        approximate,
      }),
    }
  } catch {
    return null
  }
}

function buildJungleGankReminder(input = {}) {
  try {
    const source = input && typeof input === 'object' ? input : {}
    const tendency = source.tendency
    if (!tendency || typeof tendency !== 'object') return null
    const sampleCount = Number(tendency.sampleCount) || 0
    if (sampleCount < MIN_SAMPLE_GAMES) return null
    const laneCounts =
      tendency.laneCounts && typeof tendency.laneCounts === 'object' ? tendency.laneCounts : {}
    const selfLane = normalizeLane(source.selfLane)
    const topLane = normalizeLane(tendency.topLane)
    if (!topLane) {
      return `对面打野前期没有明显的抓人路线（${sampleCount} 场样本），前 3 分钟按常规节奏做视野`
    }
    const topLabel = LANE_LABELS[topLane]
    const topCount = Math.max(0, Number(laneCounts[topLane]) || 0)
    const earlyRate = Number(tendency.earlyGankRate)
    const earlyGamesRaw = Number(tendency.earlyGankGames)
    const earlyGames = Number.isFinite(earlyGamesRaw)
      ? earlyGamesRaw
      : Number.isFinite(earlyRate)
        ? Math.round(earlyRate * sampleCount)
        : 0
    const base =
      Number.isFinite(earlyRate) && earlyRate >= EARLY_GANK_RATE_HINT && earlyGames > 0
        ? `对面打野 3 级就爱抓人（${earlyGames}/${sampleCount} 场），更常抓${topLabel}（${topCount}/${sampleCount} 场）`
        : `对面打野前期更常抓${topLabel}（${topCount}/${sampleCount} 场）`
    if (selfLane && selfLane === topLane) {
      return `${base}，你在${LANE_LABELS[selfLane]}前 3 分钟注意视野`
    }
    if (selfLane) {
      return `${base}，你在${LANE_LABELS[selfLane]}前 3 分钟留意河道视野，防被顺路抓`
    }
    return `${base}，前 3 分钟注意对应路线的视野`
  } catch {
    return null
  }
}

function equipmentLeadText(side, lead) {
  if (side === 'enemy') return `对方装备领先约 ${lead} 金，建议稳健为主，必要时呼叫打野支援`
  if (side === 'ally') return `我方装备领先约 ${lead} 金，保持节奏，稳健扩大优势`
  return ''
}

function evaluateEquipmentLead(input = {}) {
  const source = input && typeof input === 'object' ? input : {}
  const config = normalizeLiveConfig(source.config)
  const allyRaw = Number(source.allyGold)
  const enemyRaw = Number(source.enemyGold)
  const ally = Number.isFinite(allyRaw) ? Math.max(0, Math.round(allyRaw)) : 0
  const enemy = Number.isFinite(enemyRaw) ? Math.max(0, Math.round(enemyRaw)) : 0
  const diff = ally - enemy
  const lead = Math.abs(diff)
  const side = diff > 0 ? 'ally' : diff < 0 ? 'enemy' : 'even'
  if (side === 'even' || lead < config.equipmentLeadThreshold) {
    return { side, diff, lead, tier: 0, text: '', shouldNotify: false, reason: 'below-threshold' }
  }
  const tier = 1 + Math.floor((lead - config.equipmentLeadThreshold) / config.equipmentLeadRepeatStep)
  const text = equipmentLeadText(side, lead)
  const nowRaw = Number(source.now)
  const at = Number.isFinite(nowRaw) ? nowRaw : Date.now()
  const prev = source.state && typeof source.state === 'object' ? source.state : {}
  const prevSide = prev.side || null
  const prevTier = Number(prev.tier) || 0
  const prevAt = Number(prev.notifiedAt) || 0
  const cooldownMs = config.cooldownSec * 1000
  let shouldNotify = true
  let reason = 'threshold-crossed'
  if (prevSide === side && prevTier > 0) {
    if (tier > prevTier) {
      shouldNotify = true
      reason = 'tier-up'
    } else if (tier === prevTier) {
      const elapsed = at - prevAt
      if (cooldownMs > 0 && elapsed >= 0 && elapsed < cooldownMs) {
        shouldNotify = false
        reason = 'cooldown'
      } else {
        shouldNotify = true
        reason = 'cooldown-elapsed'
      }
    } else {
      shouldNotify = false
      reason = 'tier-down'
    }
  } else if (prevSide && prevSide !== side) {
    reason = 'side-changed'
  }
  return { side, diff, lead, tier, text, shouldNotify, reason }
}

function emptyEquipmentState() {
  return { side: null, tier: 0, notifiedAt: 0 }
}

function createLiveRemindScenario(options = {}) {
  const getConfig = typeof options.getConfig === 'function' ? options.getConfig : () => null
  const notify = typeof options.notify === 'function' ? options.notify : null
  const now = typeof options.now === 'function' ? options.now : Date.now
  const getEnemyJunglerGames =
    typeof options.getEnemyJunglerGames === 'function' ? options.getEnemyJunglerGames : null
  const getEconomy = typeof options.getEconomy === 'function' ? options.getEconomy : null
  const getSelfLane = typeof options.getSelfLane === 'function' ? options.getSelfLane : null

  const state = {
    inGame: false,
    startedAt: null,
    session: 0,
    enemyJunglerId: 0,
    tendency: null,
    jungleReminder: '',
    junglePending: false,
    equipment: emptyEquipmentState(),
    lastEconomy: null,
    lastNotifyAt: null,
    lastText: '',
    notifiedCount: 0,
    lastError: '',
  }

  function currentTime() {
    try {
      const value = now()
      if (Number.isFinite(value)) return value
    } catch { /* 回退系统时间 */ }
    return Date.now()
  }

  function readConfig() {
    try {
      return normalizeLiveConfig(getConfig())
    } catch {
      return normalizeLiveConfig(null)
    }
  }

  function emitNotify(text, meta) {
    const at = currentTime()
    state.lastNotifyAt = at
    state.lastText = text
    state.notifiedCount += 1
    if (!notify) return
    try {
      notify(text, { ...meta, at })
    } catch (error) {
      state.lastError = `通知发送失败：${errorText(error)}`
    }
  }

  function resolveSelfLane(event, facts) {
    if (getSelfLane) {
      try {
        const lane = normalizeLane(getSelfLane(event, facts))
        if (lane) return lane
      } catch { /* 回退事件事实 */ }
    }
    return normalizeLane(facts && (facts.selfLane || facts.selfPosition || facts.position))
  }

  function resolveEnemyJunglerId(facts, allowChampion) {
    const source = facts && typeof facts === 'object' ? facts : {}
    const raw = allowChampion
      ? source.championId ?? source.enemyJunglerId ?? source.enemyJunglerChampionId
      : source.enemyJunglerId ?? source.enemyJunglerChampionId
    const id = Number(raw) || 0
    return id > 0 ? id : 0
  }

  function applyJungleSource(source, enemyJunglerId, event, facts, session) {
    if (session !== state.session) return { action: 'skipped', reason: 'stale-session' }
    state.junglePending = false
    if (state.jungleReminder) return { action: 'skipped', reason: 'already-reminded' }
    if (!source || typeof source !== 'object') return { action: 'skipped', reason: 'no-data' }
    const args = Array.isArray(source)
      ? { enemyJunglerId, games: source }
      : {
          enemyJunglerId,
          games: Array.isArray(source.games) ? source.games : undefined,
          analysis: source.analysis || (source.jungle ? source : null),
          puuid: source.puuid,
        }
    const tendency = extractJungleTendency(args)
    state.tendency = tendency
    if (!tendency) return { action: 'skipped', reason: 'insufficient-sample' }
    const text = buildJungleGankReminder({ tendency, selfLane: resolveSelfLane(event, facts) })
    if (!text) return { action: 'skipped', reason: 'no-reminder' }
    state.jungleReminder = text
    emitNotify(text, { kind: 'jungle-gank', ruleId: 'live.jungle-gank-reminder', championId: enemyJunglerId })
    return { action: 'notified', kind: 'jungle-gank', ruleId: 'live.jungle-gank-reminder', text, tendency }
  }

  function attemptJungleReminder(event, facts) {
    const config = readConfig()
    if (!config.jungleGankReminder) return { action: 'ignored', reason: 'disabled' }
    if (state.jungleReminder) return { action: 'skipped', reason: 'already-reminded' }
    if (state.junglePending) return { action: 'pending' }
    if (!getEnemyJunglerGames) return { action: 'skipped', reason: 'no-provider' }
    const enemyJunglerId = resolveEnemyJunglerId(facts, true) || state.enemyJunglerId
    if (enemyJunglerId <= 0) return { action: 'skipped', reason: 'no-enemy-jungler' }
    state.enemyJunglerId = enemyJunglerId
    const session = state.session
    let source
    try {
      source = getEnemyJunglerGames(enemyJunglerId, { event, facts })
    } catch (error) {
      state.lastError = errorText(error)
      return { action: 'error', error: state.lastError }
    }
    if (source && typeof source.then === 'function') {
      state.junglePending = true
      try {
        source.then(
          (resolved) => {
            try {
              applyJungleSource(resolved, enemyJunglerId, event, facts, session)
            } catch (error) {
              state.junglePending = false
              state.lastError = errorText(error)
            }
          },
          (error) => {
            state.junglePending = false
            state.lastError = errorText(error)
          }
        )
      } catch (error) {
        state.junglePending = false
        state.lastError = errorText(error)
        return { action: 'error', error: state.lastError }
      }
      return { action: 'pending', kind: 'jungle-gank', championId: enemyJunglerId }
    }
    return applyJungleSource(source, enemyJunglerId, event, facts, session)
  }

  function resetEquipment() {
    state.equipment = emptyEquipmentState()
    state.lastEconomy = null
  }

  function clearGame() {
    state.inGame = false
    state.startedAt = null
    state.session += 1
    state.enemyJunglerId = 0
    state.tendency = null
    state.jungleReminder = ''
    state.junglePending = false
    resetEquipment()
  }

  function handleGameStarted(event, facts) {
    const at = currentTime()
    const wasInGame = state.inGame
    state.inGame = true
    state.startedAt = at
    resetEquipment()
    if (!wasInGame) {
      state.session += 1
      state.enemyJunglerId = 0
      state.tendency = null
      state.jungleReminder = ''
      state.junglePending = false
    }
    const enemyId = resolveEnemyJunglerId(facts, false)
    if (enemyId) state.enemyJunglerId = enemyId
    const jungle = attemptJungleReminder(event, facts)
    return { action: 'game-started', at, jungle }
  }

  function handleEnemyJunglerIdentified(event, facts) {
    const enemyId = resolveEnemyJunglerId(facts, true)
    if (enemyId) state.enemyJunglerId = enemyId
    return attemptJungleReminder(event, facts)
  }

  function readEconomyFromProvider() {
    if (!getEconomy) return null
    let raw
    try {
      raw = getEconomy()
    } catch (error) {
      state.lastError = errorText(error)
      return null
    }
    if (!raw || typeof raw !== 'object') return null
    if (raw.available === false) return null
    const ally = Number(raw.allyValue ?? raw.allyGold ?? raw.ally)
    const enemy = Number(raw.enemyValue ?? raw.enemyGold ?? raw.enemy)
    if (!Number.isFinite(ally) || !Number.isFinite(enemy)) return null
    return { allyGold: ally, enemyGold: enemy }
  }

  function runEquipment({ allyGold, enemyGold, at, source, force = false }) {
    if (!force && !state.inGame) {
      return { action: 'skipped', reason: 'not-in-game', side: 'even', diff: 0, tier: 0, text: '', shouldNotify: false }
    }
    const config = readConfig()
    const result = evaluateEquipmentLead({
      allyGold,
      enemyGold,
      config,
      state: state.equipment,
      now: at,
    })
    state.lastEconomy = { ...result, at, allyGold, enemyGold, source }
    if (result.tier === 0) {
      resetEquipment()
      state.lastEconomy = { ...result, at, allyGold, enemyGold, source }
      return { action: 'skipped', reason: 'below-threshold', ...result }
    }
    if (!result.shouldNotify) {
      return { action: 'skipped', reason: result.reason || 'duplicate', ...result }
    }
    state.equipment = { side: result.side, tier: result.tier, notifiedAt: at }
    emitNotify(result.text, {
      kind: 'equipment-lead',
      ruleId: 'live.equipment-lead',
      side: result.side,
      diff: result.diff,
      tier: result.tier,
    })
    return { action: 'notified', kind: 'equipment-lead', ruleId: 'live.equipment-lead', ...result }
  }

  function handleEquipmentLeadChanged(event, facts) {
    const at = currentTime()
    let allyGold = Number(facts && facts.allyValue)
    let enemyGold = Number(facts && facts.enemyValue)
    if (!Number.isFinite(allyGold) || !Number.isFinite(enemyGold)) {
      const economy = readEconomyFromProvider()
      if (!economy) return { action: 'skipped', reason: 'no-economy', side: 'even', diff: 0, tier: 0, text: '', shouldNotify: false }
      allyGold = economy.allyGold
      enemyGold = economy.enemyGold
    }
    if (!state.inGame) {
      state.inGame = true
      state.session += 1
      state.jungleReminder = ''
      state.junglePending = false
      state.tendency = null
      state.enemyJunglerId = 0
    }
    return runEquipment({ allyGold, enemyGold, at, source: 'event', force: true })
  }

  function evaluate(nowArg) {
    try {
      const at = Number.isFinite(Number(nowArg)) ? Number(nowArg) : currentTime()
      if (!state.inGame) {
        return { action: 'skipped', reason: 'not-in-game', side: 'even', diff: 0, tier: 0, text: '', shouldNotify: false }
      }
      const economy = readEconomyFromProvider()
      if (!economy) {
        return { action: 'skipped', reason: 'no-economy', side: 'even', diff: 0, tier: 0, text: '', shouldNotify: false }
      }
      return runEquipment({ allyGold: economy.allyGold, enemyGold: economy.enemyGold, at, source: 'evaluate' })
    } catch (error) {
      state.lastError = errorText(error)
      return { action: 'error', error: state.lastError }
    }
  }

  function dispatch(event) {
    if (!event || typeof event !== 'object') return { action: 'ignored', reason: 'invalid-event' }
    const type = typeof event.type === 'string' ? event.type : ''
    if (!type) return { action: 'ignored', reason: 'invalid-event' }
    const facts = event.facts && typeof event.facts === 'object' ? event.facts : {}
    if (type === 'live.game_started') return handleGameStarted(event, facts)
    if (type === 'live.enemy_jungler_identified') return handleEnemyJunglerIdentified(event, facts)
    if (type === 'live.equipment_lead_changed') return handleEquipmentLeadChanged(event, facts)
    if (type === 'live.game_ended') {
      clearGame()
      return { action: 'game-ended' }
    }
    return { action: 'ignored', reason: 'unhandled-type' }
  }

  function onEvent(event) {
    try {
      return dispatch(event)
    } catch (error) {
      state.lastError = errorText(error)
      return { action: 'error', error: state.lastError }
    }
  }

  function getState() {
    return {
      inGame: state.inGame,
      startedAt: state.startedAt,
      session: state.session,
      enemyJunglerId: state.enemyJunglerId,
      tendency: state.tendency
        ? { ...state.tendency, laneCounts: { ...state.tendency.laneCounts } }
        : null,
      jungleReminder: state.jungleReminder,
      equipment: { ...state.equipment },
      lastEconomy: state.lastEconomy ? { ...state.lastEconomy } : null,
      lastNotifyAt: state.lastNotifyAt,
      lastText: state.lastText,
      notifiedCount: state.notifiedCount,
      lastError: state.lastError,
    }
  }

  return { onEvent, evaluate, getState }
}

module.exports = {
  DEFAULT_LIVE_CONFIG,
  MIN_SAMPLE_GAMES,
  EARLY_GANK_RATE_HINT,
  LANES,
  LANE_LABELS,
  normalizeLane,
  normalizeLiveConfig,
  extractJungleTendency,
  buildJungleGankReminder,
  evaluateEquipmentLead,
  createLiveRemindScenario,
}
