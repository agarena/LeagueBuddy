'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')

const { analyzeGames } = require('../core/vendor/akari/analysis')
const {
  DEFAULT_LIVE_CONFIG,
  MIN_SAMPLE_GAMES,
  LANE_LABELS,
  normalizeLane,
  normalizeLiveConfig,
  extractJungleTendency,
  buildJungleGankReminder,
  evaluateEquipmentLead,
  createLiveRemindScenario,
} = require('../core/ai/scenarios/live-remind')

const ENEMY_PUUID = 'enemy-jungler-puuid'
const ENEMY_CHAMPION_ID = 64
const LANE_POSITION = {
  top: { x: 3000, y: 10000 },
  mid: { x: 7500, y: 7500 },
  bot: { x: 10000, y: 3000 },
}
const POSITIONS = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY']
const VICTIM_BY_LANE = { top: 1, mid: 3, bot: 4 }

function makeParticipant(id, overrides = {}) {
  return {
    puuid: `puuid-${id}`,
    participantId: id,
    teamId: id <= 5 ? 100 : 200,
    championId: 1,
    teamPosition: POSITIONS[(id - 1) % 5],
    spell1Id: 4,
    spell2Id: 14,
    riotIdGameName: `p${id}`,
    riotIdTagline: 'NA1',
    profileIcon: 0,
    kills: 0,
    deaths: 0,
    assists: 0,
    win: id <= 5,
    gameEndedInEarlySurrender: false,
    gameEndedInSurrender: false,
    teamEarlySurrendered: false,
    champLevel: 15,
    totalDamageDealtToChampions: 10000,
    physicalDamageDealtToChampions: 5000,
    magicDamageDealtToChampions: 5000,
    trueDamageDealtToChampions: 0,
    totalDamageTaken: 15000,
    physicalDamageTaken: 8000,
    magicDamageTaken: 7000,
    trueDamageTaken: 0,
    goldEarned: 12000,
    goldSpent: 11000,
    neutralMinionsKilled: 100,
    totalMinionsKilled: 20,
    damageDealtToTurrets: 1000,
    totalHeal: 2000,
    visionScore: 25,
    timeCCingOthers: 10,
    totalDamageShieldedOnTeammates: 0,
    item0: 0,
    item1: 0,
    item2: 0,
    item3: 0,
    item4: 0,
    item5: 0,
    item6: 0,
    doubleKills: 0,
    tripleKills: 0,
    quadraKills: 0,
    pentaKills: 0,
    allInPings: 0,
    assistMePings: 0,
    basicPings: 0,
    commandPings: 0,
    dangerPings: 0,
    enemyMissingPings: 0,
    enemyVisionPings: 0,
    getBackPings: 0,
    holdPings: 0,
    needVisionPings: 0,
    onMyWayPings: 0,
    pushPings: 0,
    retreatPings: 0,
    visionClearedPings: 0,
    ...overrides,
  }
}

// 构造一场带时间线的 SGP 对局：敌方打野（participantId 6）在指定时间/路线拿到击杀
function makeGame({ gameId, ganks = [], creation = 1700000000000, duration = 1800 }) {
  const participants = []
  for (let id = 1; id <= 10; id += 1) {
    const isEnemyJungler = id === 6
    participants.push(
      makeParticipant(id, {
        puuid: isEnemyJungler ? ENEMY_PUUID : `puuid-${id}`,
        championId: isEnemyJungler ? ENEMY_CHAMPION_ID : id + 10,
        teamPosition: isEnemyJungler ? 'JUNGLE' : POSITIONS[(id - 1) % 5],
        spell1Id: isEnemyJungler ? 11 : 4,
        spell2Id: isEnemyJungler ? 4 : 14,
      })
    )
  }
  const frames = []
  for (let minute = 0; minute <= 5; minute += 1) {
    const level = minute < 3 ? 2 : minute === 3 ? 3 : 4
    frames.push({
      timestamp: minute * 60000,
      participantFrames: {
        6: {
          position: { x: 7000, y: 7000 },
          level,
          minionsKilled: 0,
          jungleMinionsKilled: minute === 3 ? 15 : 6,
        },
      },
      events: [],
    })
  }
  for (const gank of ganks) {
    const timeMs = Math.round((Number(gank.timeSec) || 0) * 1000)
    const frameIndex = Math.min(5, Math.max(0, Math.floor(timeMs / 60000)))
    frames[frameIndex].events.push({
      type: 'CHAMPION_KILL',
      timestamp: timeMs,
      killerId: 6,
      victimId: VICTIM_BY_LANE[gank.lane] || 1,
      assistingParticipantIds: [],
      position: LANE_POSITION[gank.lane] || LANE_POSITION.mid,
    })
  }
  return {
    gameId,
    summary: {
      source: 'sgp',
      data: {
        json: {
          gameId,
          gameVersion: '14.1.1.1',
          gameMode: 'CLASSIC',
          gameType: 'MATCHED_GAME',
          mapId: 11,
          queueId: 420,
          gameCreation: creation,
          gameDuration: duration,
          endOfGameResult: 'GameComplete',
          participants,
        },
      },
    },
    details: { source: 'sgp', data: { json: { frames } } },
  }
}

function analyzeEnemyGames(gameSpecs) {
  const games = gameSpecs.map((spec, index) => makeGame({ gameId: 9000 + index, ...spec }))
  return analyzeGames(games, ENEMY_PUUID)
}

function handTendency(overrides = {}) {
  return {
    championId: ENEMY_CHAMPION_ID,
    sampleCount: 5,
    topLane: 'top',
    laneCounts: { top: 3, mid: 1, bot: 0 },
    earlyGankRate: 0.4,
    earlyGankGames: 2,
    gankGames: 4,
    avgEarlyDeathsWithEnemyJungler: null,
    note: '',
    ...overrides,
  }
}

// ---------- 抓人倾向提取 ----------

test('extractJungleTendency：经阿卡丽 analyzeGames 聚合，提取前期抓人路线', () => {
  const analysis = analyzeEnemyGames([
    { ganks: [{ timeSec: 150, lane: 'top' }] },
    { ganks: [{ timeSec: 160, lane: 'top' }, { timeSec: 200, lane: 'mid' }] },
    { ganks: [{ timeSec: 100, lane: 'top' }] },
  ])
  assert.ok(analysis, 'analyzeGames 应返回分析结果')
  assert.ok(analysis.jungle, '阿卡丽聚合应产出 jungle 字段')
  const tendency = extractJungleTendency({ enemyJunglerId: ENEMY_CHAMPION_ID, analysis })
  assert.ok(tendency, '三场样本应生成倾向')
  assert.equal(tendency.championId, ENEMY_CHAMPION_ID)
  assert.equal(tendency.sampleCount, 3)
  assert.equal(tendency.topLane, 'top')
  assert.deepEqual(tendency.laneCounts, { top: 3, mid: 1, bot: 0 })
  assert.equal(tendency.gankGames, 3)
  assert.equal(tendency.earlyGankRate, 1)
  assert.equal(tendency.earlyGankGames, 3)
  assert.equal(tendency.approximate, false)
  assert.match(tendency.note, /近 3 场/)
  assert.match(tendency.note, /上路 3 场/)
  assert.equal(tendency.avgEarlyDeathsWithEnemyJungler, null)
})

test('extractJungleTendency：抓人路线分布按场统计，未抓人的场不计入任何路线', () => {
  const analysis = analyzeEnemyGames([
    { ganks: [{ timeSec: 150, lane: 'top' }] },
    { ganks: [{ timeSec: 170, lane: 'top' }] },
    { ganks: [{ timeSec: 210, lane: 'mid' }] },
    { ganks: [{ timeSec: 300, lane: 'bot' }] },
    { ganks: [] },
  ])
  const tendency = extractJungleTendency({ enemyJunglerId: ENEMY_CHAMPION_ID, analysis })
  assert.equal(tendency.sampleCount, 5)
  assert.deepEqual(tendency.laneCounts, { top: 2, mid: 1, bot: 1 })
  assert.equal(tendency.topLane, 'top')
  assert.equal(tendency.gankGames, 4)
  assert.equal(tendency.earlyGankGames, 3)
  assert.equal(tendency.earlyGankRate, 0.6)
})

test('extractJungleTendency：14 分钟之后的击杀不计入前期抓人', () => {
  const analysis = analyzeEnemyGames([
    { ganks: [{ timeSec: 150, lane: 'top' }] },
    { ganks: [{ timeSec: 160, lane: 'top' }] },
    { ganks: [{ timeSec: 900, lane: 'bot' }] },
  ])
  const tendency = extractJungleTendency({ enemyJunglerId: ENEMY_CHAMPION_ID, analysis })
  assert.equal(tendency.sampleCount, 3)
  assert.deepEqual(tendency.laneCounts, { top: 2, mid: 0, bot: 0 })
  assert.equal(tendency.gankGames, 2)
})

test('extractJungleTendency：样本不足返回 null，不编造', () => {
  const analysis = analyzeEnemyGames([
    { ganks: [{ timeSec: 150, lane: 'top' }] },
    { ganks: [{ timeSec: 160, lane: 'top' }] },
  ])
  assert.ok(MIN_SAMPLE_GAMES >= 3)
  assert.equal(extractJungleTendency({ enemyJunglerId: ENEMY_CHAMPION_ID, analysis }), null)
  assert.equal(extractJungleTendency({ enemyJunglerId: ENEMY_CHAMPION_ID, analysis: null, games: [] }), null)
  assert.equal(extractJungleTendency({ enemyJunglerId: 0, analysis }), null)
})

test('extractJungleTendency：没有 details 的摘要对局（jungle 为 null）返回 null', () => {
  const games = [1, 2, 3].map((n) => ({ gameId: 9100 + n, summary: makeGame({ gameId: 9100 + n }).summary }))
  const analysis = analyzeGames(games, ENEMY_PUUID)
  assert.equal(analysis.jungle, null)
  assert.equal(extractJungleTendency({ enemyJunglerId: ENEMY_CHAMPION_ID, analysis }), null)
})

test('extractJungleTendency：只给 games + puuid 时内部调用 analyzeGames', () => {
  const games = [
    makeGame({ gameId: 9201, ganks: [{ timeSec: 150, lane: 'bot' }] }),
    makeGame({ gameId: 9202, ganks: [{ timeSec: 150, lane: 'bot' }] }),
    makeGame({ gameId: 9203, ganks: [{ timeSec: 210, lane: 'mid' }] }),
  ]
  const tendency = extractJungleTendency({ enemyJunglerId: ENEMY_CHAMPION_ID, games, puuid: ENEMY_PUUID })
  assert.equal(tendency.sampleCount, 3)
  assert.equal(tendency.topLane, 'bot')
  assert.deepEqual(tendency.laneCounts, { top: 0, mid: 1, bot: 2 })
})

test('extractJungleTendency：只有聚合 jungle 结果时按抓人次数估算', () => {
  const analysis = {
    jungle: {
      gamesAnalyzed: 5,
      gankPositions: [{ lane: 'top' }, { lane: 'top' }, { lane: 'mid' }],
      earlyGank: { level3GankRate: 0.4, level4GankRate: 0.2, level3KillPositions: [], level4KillPositions: [] },
      totalTopGanks: 2,
      totalMidGanks: 1,
      totalBotGanks: 0,
    },
  }
  const tendency = extractJungleTendency({ enemyJunglerId: ENEMY_CHAMPION_ID, analysis })
  assert.equal(tendency.sampleCount, 5)
  assert.equal(tendency.approximate, true)
  assert.deepEqual(tendency.laneCounts, { top: 2, mid: 1, bot: 0 })
  assert.equal(tendency.topLane, 'top')
  assert.equal(tendency.earlyGankRate, 0.4)
  assert.match(tendency.note, /估算/)
})

test('extractJungleTendency：异常输入不抛错', () => {
  assert.equal(extractJungleTendency(), null)
  assert.equal(extractJungleTendency(null), null)
  assert.equal(extractJungleTendency({ enemyJunglerId: ENEMY_CHAMPION_ID, analysis: 'bad' }), null)
  assert.equal(extractJungleTendency({ enemyJunglerId: ENEMY_CHAMPION_ID, analysis: { map: 'bad' } }), null)
  assert.equal(
    extractJungleTendency({ enemyJunglerId: ENEMY_CHAMPION_ID, games: [{ bad: true }], puuid: ENEMY_PUUID }),
    null
  )
})

// ---------- 抓人提醒文案 ----------

test('buildJungleGankReminder：自己在上路时给出对应路线提醒', () => {
  const text = buildJungleGankReminder({ tendency: handTendency(), selfLane: 'TOP' })
  assert.equal(text, '对面打野前期更常抓上路（3/5 场），你在上路前 3 分钟注意视野')
})

test('buildJungleGankReminder：自己不在被抓路线时提醒防顺路抓', () => {
  const text = buildJungleGankReminder({ tendency: handTendency(), selfLane: '下路' })
  assert.equal(text, '对面打野前期更常抓上路（3/5 场），你在下路前 3 分钟留意河道视野，防被顺路抓')
})

test('buildJungleGankReminder：辅助按在下路处理，打野/未知路线给通用提醒', () => {
  const support = buildJungleGankReminder({ tendency: handTendency(), selfLane: 'UTILITY' })
  assert.match(support, /你在下路前 3 分钟/)
  const generic = buildJungleGankReminder({ tendency: handTendency(), selfLane: 'JUNGLE' })
  assert.equal(generic, '对面打野前期更常抓上路（3/5 场），前 3 分钟注意对应路线的视野')
  const empty = buildJungleGankReminder({ tendency: handTendency() })
  assert.equal(empty, generic)
})

test('buildJungleGankReminder：前期抓人率高时提示 3 级抓人', () => {
  const text = buildJungleGankReminder({
    tendency: handTendency({ earlyGankRate: 0.6, earlyGankGames: 3 }),
    selfLane: 'top',
  })
  assert.equal(text, '对面打野 3 级就爱抓人（3/5 场），更常抓上路（3/5 场），你在上路前 3 分钟注意视野')
})

test('buildJungleGankReminder：样本里没有明确抓人路线时给通用文案', () => {
  const text = buildJungleGankReminder({
    tendency: handTendency({ topLane: null, laneCounts: { top: 0, mid: 0, bot: 0 } }),
    selfLane: 'top',
  })
  assert.equal(text, '对面打野前期没有明显的抓人路线（5 场样本），前 3 分钟按常规节奏做视野')
})

test('buildJungleGankReminder：样本不足或缺失返回 null', () => {
  assert.equal(buildJungleGankReminder({ tendency: null, selfLane: 'top' }), null)
  assert.equal(buildJungleGankReminder(), null)
  assert.equal(buildJungleGankReminder({ tendency: handTendency({ sampleCount: 2 }) }), null)
  assert.equal(buildJungleGankReminder({ tendency: 'bad' }), null)
})

test('normalizeLane / normalizeLiveConfig：口径与默认值', () => {
  assert.equal(normalizeLane('TOP'), 'top')
  assert.equal(normalizeLane('mid'), 'mid')
  assert.equal(normalizeLane('ADC'), 'bot')
  assert.equal(normalizeLane('辅助'), 'bot')
  assert.equal(normalizeLane('JUNGLE'), null)
  assert.equal(normalizeLane(''), null)
  assert.equal(LANE_LABELS.bot, '下路')
  assert.deepEqual(normalizeLiveConfig(null), DEFAULT_LIVE_CONFIG)
  assert.deepEqual(normalizeLiveConfig({ live: { equipmentLeadThreshold: 2000, cooldownSec: 0 } }), {
    jungleGankReminder: true,
    equipmentLeadThreshold: 2000,
    equipmentLeadRepeatStep: 1500,
    cooldownSec: 0,
  })
  assert.equal(normalizeLiveConfig({ jungleGankReminder: false }).jungleGankReminder, false)
  assert.equal(normalizeLiveConfig({ equipmentLeadThreshold: -5 }).equipmentLeadThreshold, 1500)
})

// ---------- 装备价值差 ----------

test('evaluateEquipmentLead：敌方领先达到阈值才提醒', () => {
  const config = { equipmentLeadThreshold: 1500, equipmentLeadRepeatStep: 1500, cooldownSec: 60 }
  const below = evaluateEquipmentLead({ allyGold: 10000, enemyGold: 11499, config, state: null, now: 1000 })
  assert.equal(below.side, 'enemy')
  assert.equal(below.diff, -1499)
  assert.equal(below.tier, 0)
  assert.equal(below.text, '')
  assert.equal(below.shouldNotify, false)

  const hit = evaluateEquipmentLead({ allyGold: 10000, enemyGold: 11500, config, state: null, now: 1000 })
  assert.equal(hit.side, 'enemy')
  assert.equal(hit.diff, -1500)
  assert.equal(hit.tier, 1)
  assert.equal(hit.text, '对方装备领先约 1500 金，建议稳健为主，必要时呼叫打野支援')
  assert.equal(hit.shouldNotify, true)
})

test('evaluateEquipmentLead：我方领先与持平', () => {
  const config = { equipmentLeadThreshold: 1500, equipmentLeadRepeatStep: 1500, cooldownSec: 60 }
  const ally = evaluateEquipmentLead({ allyGold: 12000, enemyGold: 10000, config, state: null, now: 1000 })
  assert.equal(ally.side, 'ally')
  assert.equal(ally.diff, 2000)
  assert.equal(ally.tier, 1)
  assert.equal(ally.text, '我方装备领先约 2000 金，保持节奏，稳健扩大优势')
  assert.equal(ally.shouldNotify, true)

  const even = evaluateEquipmentLead({ allyGold: 10000, enemyGold: 10000, config, state: null, now: 1000 })
  assert.equal(even.side, 'even')
  assert.equal(even.diff, 0)
  assert.equal(even.tier, 0)
  assert.equal(even.text, '')
  assert.equal(even.shouldNotify, false)
})

test('evaluateEquipmentLead：阶梯去重与冷却', () => {
  const config = { equipmentLeadThreshold: 1500, equipmentLeadRepeatStep: 1500, cooldownSec: 60 }
  const state = { side: 'enemy', tier: 1, notifiedAt: 100000 }

  // 同一阶梯，冷却内不重复
  const sameCooling = evaluateEquipmentLead({ allyGold: 10000, enemyGold: 12000, config, state, now: 130000 })
  assert.equal(sameCooling.tier, 1)
  assert.equal(sameCooling.shouldNotify, false)
  assert.equal(sameCooling.reason, 'cooldown')

  // 同一阶梯，冷却结束可再次提醒
  const sameAfter = evaluateEquipmentLead({ allyGold: 10000, enemyGold: 12000, config, state, now: 160001 })
  assert.equal(sameAfter.tier, 1)
  assert.equal(sameAfter.shouldNotify, true)

  // 超过 threshold + repeatStep 进入下一阶梯，冷却内也可提醒
  const tier2 = evaluateEquipmentLead({ allyGold: 10000, enemyGold: 13000, config, state, now: 110000 })
  assert.equal(tier2.tier, 2)
  assert.equal(tier2.text, '对方装备领先约 3000 金，建议稳健为主，必要时呼叫打野支援')
  assert.equal(tier2.shouldNotify, true)
  assert.equal(tier2.reason, 'tier-up')

  const tier3 = evaluateEquipmentLead({ allyGold: 10000, enemyGold: 14500, config, state, now: 110000 })
  assert.equal(tier3.tier, 3)

  // 领先回落到低阶梯不重复提醒
  const tierDown = evaluateEquipmentLead({
    allyGold: 10000,
    enemyGold: 12000,
    config,
    state: { side: 'enemy', tier: 2, notifiedAt: 110000 },
    now: 115000,
  })
  assert.equal(tierDown.tier, 1)
  assert.equal(tierDown.shouldNotify, false)
  assert.equal(tierDown.reason, 'tier-down')

  // 领先方切换视为新情况
  const sideChanged = evaluateEquipmentLead({ allyGold: 13000, enemyGold: 10000, config, state, now: 110000 })
  assert.equal(sideChanged.side, 'ally')
  assert.equal(sideChanged.shouldNotify, true)
  assert.equal(sideChanged.reason, 'side-changed')
})

test('evaluateEquipmentLead：自定义阈值/步长/冷却与非法输入', () => {
  const config = { equipmentLeadThreshold: 1000, equipmentLeadRepeatStep: 500, cooldownSec: 0 }
  const state = { side: 'enemy', tier: 1, notifiedAt: 100000 }
  const t2 = evaluateEquipmentLead({ allyGold: 0, enemyGold: 1500, config, state, now: 100000 })
  assert.equal(t2.tier, 2)
  assert.equal(t2.shouldNotify, true)
  const zeroCooldown = evaluateEquipmentLead({ allyGold: 0, enemyGold: 1200, config, state, now: 100000 })
  assert.equal(zeroCooldown.tier, 1)
  assert.equal(zeroCooldown.shouldNotify, true)

  const bad = evaluateEquipmentLead({ allyGold: 'x', enemyGold: undefined, config: null, state: null, now: NaN })
  assert.equal(bad.side, 'even')
  assert.equal(bad.diff, 0)
  assert.equal(bad.tier, 0)
  assert.equal(bad.shouldNotify, false)
  assert.equal(evaluateEquipmentLead().side, 'even')
})

// ---------- 场景：事件驱动 ----------

function makeScenario(options = {}) {
  const calls = []
  const config = {
    live: {
      jungleGankReminder: true,
      equipmentLeadThreshold: 1500,
      equipmentLeadRepeatStep: 1500,
      cooldownSec: 60,
      ...(options.live || {}),
    },
  }
  let clock = options.startAt || 1000000
  const scenario = createLiveRemindScenario({
    getConfig: options.getConfig || (() => config),
    notify: options.notify || ((text, meta) => calls.push({ text, meta })),
    now: () => clock,
    getEnemyJunglerGames: options.getEnemyJunglerGames,
    getEconomy: options.getEconomy,
    getSelfLane: options.getSelfLane,
  })
  return {
    scenario,
    calls,
    config,
    setClock: (value) => {
      clock = value
    },
  }
}

function enemyAnalysis(topCount = 3) {
  // 抓人都发生在 4 分钟之后、14 分钟之前：只计入抓人路线，不触发「3 级就爱抓人」文案
  const specs = []
  for (let i = 0; i < topCount; i += 1) specs.push({ ganks: [{ timeSec: 300, lane: 'top' }] })
  specs.push({ ganks: [{ timeSec: 320, lane: 'mid' }] })
  specs.push({ ganks: [{ timeSec: 340, lane: 'bot' }] })
  return analyzeEnemyGames(specs)
}

test('createLiveRemindScenario：game_started 拿到对面打野最近对局时生成开局提醒', () => {
  const analysis = enemyAnalysis()
  const asked = []
  const { scenario, calls } = makeScenario({
    getEnemyJunglerGames: (championId) => {
      asked.push(championId)
      return { analysis }
    },
    getSelfLane: () => 'TOP',
  })
  const result = scenario.onEvent({
    type: 'live.game_started',
    facts: { at: 1000000, selfChampionId: 1, enemyJunglerId: ENEMY_CHAMPION_ID },
  })
  assert.equal(result.action, 'game-started')
  assert.equal(result.jungle.action, 'notified')
  assert.deepEqual(asked, [ENEMY_CHAMPION_ID])
  assert.equal(calls.length, 1)
  assert.equal(calls[0].text, '对面打野前期更常抓上路（3/5 场），你在上路前 3 分钟注意视野')
  assert.equal(calls[0].meta.kind, 'jungle-gank')
  assert.equal(calls[0].meta.ruleId, 'live.jungle-gank-reminder')

  const state = scenario.getState()
  assert.equal(state.inGame, true)
  assert.equal(state.enemyJunglerId, ENEMY_CHAMPION_ID)
  assert.equal(state.tendency.sampleCount, 5)
  assert.equal(state.tendency.topLane, 'top')
  assert.equal(state.jungleReminder, calls[0].text)
  assert.equal(state.notifiedCount, 1)
})

test('createLiveRemindScenario：拿不到对面打野或数据时跳过，不编造', () => {
  const noJungler = makeScenario({ getEnemyJunglerGames: () => ({ analysis: enemyAnalysis() }) })
  const r1 = noJungler.scenario.onEvent({ type: 'live.game_started', facts: { at: 1 } })
  assert.equal(r1.jungle.action, 'skipped')
  assert.equal(r1.jungle.reason, 'no-enemy-jungler')
  assert.equal(noJungler.calls.length, 0)

  const noProvider = makeScenario()
  const r2 = noProvider.scenario.onEvent({
    type: 'live.game_started',
    facts: { enemyJunglerId: ENEMY_CHAMPION_ID },
  })
  assert.equal(r2.jungle.reason, 'no-provider')
  assert.equal(noProvider.calls.length, 0)

  const tooFew = makeScenario({
    getEnemyJunglerGames: () => ({ analysis: analyzeEnemyGames([{ ganks: [] }]) }),
  })
  const r3 = tooFew.scenario.onEvent({
    type: 'live.game_started',
    facts: { enemyJunglerId: ENEMY_CHAMPION_ID },
  })
  assert.equal(r3.jungle.action, 'skipped')
  assert.equal(r3.jungle.reason, 'insufficient-sample')
  assert.equal(tooFew.calls.length, 0)
  assert.equal(tooFew.scenario.getState().tendency, null)

  const nullData = makeScenario({ getEnemyJunglerGames: () => null })
  const r4 = nullData.scenario.onEvent({
    type: 'live.game_started',
    facts: { enemyJunglerId: ENEMY_CHAMPION_ID },
  })
  assert.equal(r4.jungle.reason, 'no-data')
  assert.equal(nullData.calls.length, 0)
})

test('createLiveRemindScenario：enemy_jungler_identified 触发提醒且同局只提醒一次', () => {
  const analysis = enemyAnalysis()
  const { scenario, calls } = makeScenario({
    getEnemyJunglerGames: () => ({ analysis }),
    getSelfLane: () => 'MIDDLE',
  })
  scenario.onEvent({ type: 'live.game_started', facts: { at: 1000000 } })
  assert.equal(calls.length, 0)
  const first = scenario.onEvent({
    type: 'live.enemy_jungler_identified',
    facts: { championId: ENEMY_CHAMPION_ID, championName: '李青', gameTime: 5 },
  })
  assert.equal(first.action, 'notified')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].text, '对面打野前期更常抓上路（3/5 场），你在中路前 3 分钟留意河道视野，防被顺路抓')
  const second = scenario.onEvent({
    type: 'live.enemy_jungler_identified',
    facts: { championId: ENEMY_CHAMPION_ID, gameTime: 6 },
  })
  assert.equal(second.action, 'skipped')
  assert.equal(second.reason, 'already-reminded')
  assert.equal(calls.length, 1)
  assert.equal(scenario.getState().notifiedCount, 1)
})

test('createLiveRemindScenario：jungleGankReminder 关闭时不生成抓人提醒', () => {
  const { scenario, calls } = makeScenario({
    live: { jungleGankReminder: false },
    getEnemyJunglerGames: () => ({ analysis: enemyAnalysis() }),
  })
  const r = scenario.onEvent({
    type: 'live.game_started',
    facts: { enemyJunglerId: ENEMY_CHAMPION_ID },
  })
  assert.equal(r.jungle.action, 'ignored')
  assert.equal(r.jungle.reason, 'disabled')
  assert.equal(calls.length, 0)
})

test('createLiveRemindScenario：getEnemyJunglerGames 返回 Promise 时异步提醒，不重复', async () => {
  const analysis = enemyAnalysis()
  let resolve
  const pending = new Promise((res) => {
    resolve = res
  })
  let providerCalls = 0
  const notified = []
  const scenario = createLiveRemindScenario({
    getConfig: () => null,
    notify: (text) => notified.push(text),
    now: () => 5000,
    getEnemyJunglerGames: () => {
      providerCalls += 1
      return pending
    },
  })
  const first = scenario.onEvent({
    type: 'live.enemy_jungler_identified',
    facts: { championId: ENEMY_CHAMPION_ID },
  })
  assert.equal(first.action, 'pending')
  const again = scenario.onEvent({
    type: 'live.enemy_jungler_identified',
    facts: { championId: ENEMY_CHAMPION_ID },
  })
  assert.equal(again.action, 'pending')
  assert.equal(providerCalls, 1)
  assert.equal(notified.length, 0)
  resolve({ analysis })
  await new Promise((r) => setImmediate(r))
  assert.equal(notified.length, 1)
  assert.match(notified[0], /对面打野前期更常抓上路/)
  assert.equal(scenario.getState().jungleReminder, notified[0])
})

test('createLiveRemindScenario：装备差事件达到阈值提醒，冷却内不刷屏，升级阶梯再提醒', () => {
  const { scenario, calls, setClock } = makeScenario()
  scenario.onEvent({ type: 'live.game_started', facts: { at: 1000000 } })

  // 未达阈值
  const below = scenario.onEvent({
    type: 'live.equipment_lead_changed',
    facts: { allyValue: 10000, enemyValue: 11000 },
  })
  assert.equal(below.action, 'skipped')
  assert.equal(below.reason, 'below-threshold')
  assert.equal(calls.length, 0)

  // 达到阈值
  const hit = scenario.onEvent({
    type: 'live.equipment_lead_changed',
    facts: { allyValue: 10000, enemyValue: 12000 },
  })
  assert.equal(hit.action, 'notified')
  assert.equal(hit.kind, 'equipment-lead')
  assert.equal(hit.side, 'enemy')
  assert.equal(hit.tier, 1)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].text, '对方装备领先约 2000 金，建议稳健为主，必要时呼叫打野支援')

  // 同一阶梯、冷却内重复事件不刷屏
  setClock(1000030)
  const repeat = scenario.onEvent({
    type: 'live.equipment_lead_changed',
    facts: { allyValue: 9900, enemyValue: 12000 },
  })
  assert.equal(repeat.action, 'skipped')
  assert.equal(repeat.reason, 'cooldown')
  assert.equal(calls.length, 1)

  // 领先扩大到下一阶梯，冷却内也再提醒一次
  setClock(1000040)
  const tier2 = scenario.onEvent({
    type: 'live.equipment_lead_changed',
    facts: { allyValue: 10000, enemyValue: 13500 },
  })
  assert.equal(tier2.action, 'notified')
  assert.equal(tier2.tier, 2)
  assert.equal(calls.length, 2)
  assert.equal(calls[1].text, '对方装备领先约 3500 金，建议稳健为主，必要时呼叫打野支援')

  // 同一阶梯冷却结束后可再次提醒
  setClock(1000040 + 60000)
  const later = scenario.onEvent({
    type: 'live.equipment_lead_changed',
    facts: { allyValue: 10000, enemyValue: 13500 },
  })
  assert.equal(later.action, 'notified')
  assert.equal(calls.length, 3)
})

test('createLiveRemindScenario：我方领先提醒，落后回到阈值以下后重新跨越可再次提醒', () => {
  const { scenario, calls, setClock } = makeScenario()
  scenario.onEvent({ type: 'live.game_started', facts: { at: 1000000 } })

  const ally = scenario.onEvent({
    type: 'live.equipment_lead_changed',
    facts: { allyValue: 12500, enemyValue: 10000 },
  })
  assert.equal(ally.action, 'notified')
  assert.equal(ally.side, 'ally')
  assert.match(calls[0].text, /^我方装备领先约 2500 金/)

  // 回落到阈值以下，重置去重状态
  setClock(1000010)
  const calm = scenario.onEvent({
    type: 'live.equipment_lead_changed',
    facts: { allyValue: 10500, enemyValue: 10000 },
  })
  assert.equal(calm.action, 'skipped')
  assert.equal(calm.reason, 'below-threshold')
  assert.equal(scenario.getState().equipment.tier, 0)

  // 敌方反超达到阈值，冷却内也应提醒（方向变化）
  setClock(1000020)
  const enemy = scenario.onEvent({
    type: 'live.equipment_lead_changed',
    facts: { allyValue: 10000, enemyValue: 11800 },
  })
  assert.equal(enemy.action, 'notified')
  assert.equal(enemy.side, 'enemy')
  assert.equal(calls.length, 2)
})

test('createLiveRemindScenario：主动 evaluate() 从 getEconomy 取数，未开局跳过', () => {
  let economy = { available: true, allyValue: 10000, enemyValue: 12000, diff: -2000 }
  const { scenario, calls } = makeScenario({ getEconomy: () => economy })

  const before = scenario.evaluate(1000)
  assert.equal(before.action, 'skipped')
  assert.equal(before.reason, 'not-in-game')

  scenario.onEvent({ type: 'live.game_started', facts: { at: 1000 } })
  const hit = scenario.evaluate(2000)
  assert.equal(hit.action, 'notified')
  assert.equal(hit.kind, 'equipment-lead')
  assert.equal(calls.length, 1)

  const repeat = scenario.evaluate(2010)
  assert.equal(repeat.action, 'skipped')
  assert.equal(repeat.reason, 'cooldown')

  economy = { available: false, allyValue: 0, enemyValue: 0 }
  const unavailable = scenario.evaluate(3000)
  assert.equal(unavailable.action, 'skipped')
  assert.equal(unavailable.reason, 'no-economy')

  economy = { allyGold: 9000, enemyGold: 12000 }
  const alias = scenario.evaluate(100000)
  assert.equal(alias.action, 'notified')
  assert.equal(alias.diff, -3000)
  assert.equal(calls.length, 2)
})

test('createLiveRemindScenario：装备差事件缺事实时回退 getEconomy', () => {
  const { scenario, calls } = makeScenario({
    getEconomy: () => ({ allyValue: 8000, enemyValue: 11000 }),
  })
  const result = scenario.onEvent({ type: 'live.equipment_lead_changed', facts: {} })
  assert.equal(result.action, 'notified')
  assert.equal(result.side, 'enemy')
  assert.equal(calls.length, 1)

  const missing = makeScenario()
  const none = missing.scenario.onEvent({ type: 'live.equipment_lead_changed', facts: {} })
  assert.equal(none.action, 'skipped')
  assert.equal(none.reason, 'no-economy')
  assert.equal(missing.calls.length, 0)
})

test('createLiveRemindScenario：game_ended 清空本局状态，下一局可重新提醒', () => {
  const analysis = enemyAnalysis()
  const { scenario, calls } = makeScenario({
    getEnemyJunglerGames: () => ({ analysis }),
    getSelfLane: () => 'TOP',
  })
  scenario.onEvent({ type: 'live.game_started', facts: { enemyJunglerId: ENEMY_CHAMPION_ID } })
  scenario.onEvent({
    type: 'live.equipment_lead_changed',
    facts: { allyValue: 10000, enemyValue: 12000 },
  })
  assert.equal(calls.length, 2)

  const ended = scenario.onEvent({
    type: 'live.game_ended',
    facts: { result: 'lose', allyKills: 10, enemyKills: 20 },
  })
  assert.equal(ended.action, 'game-ended')
  const state = scenario.getState()
  assert.equal(state.inGame, false)
  assert.equal(state.startedAt, null)
  assert.equal(state.enemyJunglerId, 0)
  assert.equal(state.tendency, null)
  assert.equal(state.jungleReminder, '')
  assert.deepEqual(state.equipment, { side: null, tier: 0, notifiedAt: 0 })
  assert.equal(state.lastEconomy, null)
  assert.equal(state.notifiedCount, 2)

  // 下一局同样的事件应重新提醒
  scenario.onEvent({ type: 'live.game_started', facts: { enemyJunglerId: ENEMY_CHAMPION_ID } })
  scenario.onEvent({
    type: 'live.equipment_lead_changed',
    facts: { allyValue: 10000, enemyValue: 12000 },
  })
  assert.equal(calls.length, 4)
})

test('createLiveRemindScenario：配置/回调异常不影响主流程', () => {
  const brokenConfig = makeScenario({
    getConfig: () => {
      throw new Error('配置读坏了')
    },
    getEnemyJunglerGames: () => ({ analysis: enemyAnalysis() }),
    getSelfLane: () => 'top',
  })
  const r1 = brokenConfig.scenario.onEvent({
    type: 'live.game_started',
    facts: { enemyJunglerId: ENEMY_CHAMPION_ID },
  })
  assert.equal(r1.jungle.action, 'notified')
  assert.equal(brokenConfig.calls.length, 1)

  const throwingProvider = makeScenario({
    getEnemyJunglerGames: () => {
      throw new Error('战绩读取失败')
    },
  })
  const r2 = throwingProvider.scenario.onEvent({
    type: 'live.game_started',
    facts: { enemyJunglerId: ENEMY_CHAMPION_ID },
  })
  assert.equal(r2.jungle.action, 'error')
  assert.match(r2.jungle.error, /战绩读取失败/)
  assert.match(throwingProvider.scenario.getState().lastError, /战绩读取失败/)

  const throwingNotify = makeScenario({
    notify: () => {
      throw new Error('通知通道异常')
    },
    getEnemyJunglerGames: () => ({ analysis: enemyAnalysis() }),
  })
  const r3 = throwingNotify.scenario.onEvent({
    type: 'live.enemy_jungler_identified',
    facts: { championId: ENEMY_CHAMPION_ID },
  })
  assert.equal(r3.action, 'notified')
  assert.match(throwingNotify.scenario.getState().lastError, /通知通道异常/)

  const throwingEconomy = makeScenario({
    getEconomy: () => {
      throw new Error('经济读取失败')
    },
  })
  throwingEconomy.scenario.onEvent({ type: 'live.game_started', facts: {} })
  const r4 = throwingEconomy.scenario.evaluate(1000)
  assert.equal(r4.action, 'skipped')
  assert.equal(r4.reason, 'no-economy')

  const weird = makeScenario()
  assert.equal(weird.scenario.onEvent(null).action, 'ignored')
  assert.equal(weird.scenario.onEvent({ type: 'room.member_joined' }).action, 'ignored')
  assert.equal(weird.scenario.onEvent({}).action, 'ignored')
  assert.equal(weird.scenario.evaluate('bad').action, 'skipped')
})
