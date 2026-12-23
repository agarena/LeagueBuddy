'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const {
  normalizeEventRules,
  renderTemplate,
  extractSnapshot,
  createEventRuleEngine,
} = require('../core/in-game/event-rules')
const { normalizeSettings } = require('../core/app-settings')
const { createInGameService } = require('../electron/in-game-service')

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function mkPlayer({ puuid, team = 'ORDER', riotId, champion = 'Ahri', position = '', dead = false, respawn = 0 }) {
  return {
    puuid,
    team,
    riotId,
    riotIdGameName: String(riotId).split('#')[0],
    summonerName: riotId,
    championName: champion,
    rawChampionName: `game_character_displayname_${champion}`,
    position,
    isDead: dead,
    respawnTimer: respawn,
    level: 10,
    scores: { kills: 0, deaths: 0, assists: 0, creepScore: 0 },
  }
}

function basePlayers(overrides = {}) {
  const list = [
    mkPlayer({ puuid: 'self', team: 'ORDER', riotId: 'Self#0001', champion: 'Ahri', position: 'MIDDLE' }),
    mkPlayer({ puuid: 'party-top', team: 'ORDER', riotId: 'Top#0001', champion: 'Garen', position: 'TOP' }),
    mkPlayer({ puuid: 'friend-jg', team: 'ORDER', riotId: 'Friend#0001', champion: 'Olaf', position: 'JUNGLE' }),
    mkPlayer({ puuid: 'ally-bot', team: 'ORDER', riotId: 'Bot#0001', champion: 'Ashe', position: 'BOTTOM' }),
    mkPlayer({ puuid: 'ally-sup', team: 'ORDER', riotId: 'Sup#0001', champion: 'Annie', position: 'UTILITY' }),
    mkPlayer({ puuid: 'enemy-top', team: 'CHAOS', riotId: 'EnemyTop#0002', champion: 'Galio', position: 'TOP' }),
    mkPlayer({ puuid: 'enemy-jg', team: 'CHAOS', riotId: 'EnemyJg#0002', champion: 'Fizz', position: 'JUNGLE' }),
    mkPlayer({ puuid: 'enemy-mid', team: 'CHAOS', riotId: 'EnemyMid#0002', champion: 'Draven', position: 'MIDDLE' }),
    mkPlayer({ puuid: 'enemy-bot', team: 'CHAOS', riotId: 'EnemyBot#0002', champion: 'Heimerdinger', position: 'BOTTOM' }),
    mkPlayer({ puuid: 'enemy-sup', team: 'CHAOS', riotId: 'EnemySup#0002', champion: 'Lulu', position: 'UTILITY' }),
  ]
  return list.map((row) => {
    const patch = overrides[row.puuid]
    if (!patch) return row
    const next = { ...row, ...patch }
    if (patch.dead != null) next.isDead = !!patch.dead
    if (patch.respawn != null) next.respawnTimer = Number(patch.respawn)
    if (patch.champion != null) {
      next.championName = patch.champion
      next.rawChampionName = `game_character_displayname_${patch.champion}`
    }
    return next
  })
}

function makeRaw({ time = 100, players, events = [] }) {
  return {
    gameData: { gameTime: time, mapName: 'Map11', gameMode: 'CLASSIC' },
    allPlayers: players || basePlayers(),
    events: { Events: events, events },
  }
}

function dragonKill(id, time, killer, type = 'Fire') {
  return { EventID: id, EventName: 'DragonKill', EventTime: time, KillerName: killer, DragonType: type, Stolen: 'False' }
}

function championKill(id, time, killer, victim, assists = []) {
  return { EventID: id, EventName: 'ChampionKill', EventTime: time, KillerName: killer, VictimName: victim, Assisters: assists }
}

const CONTEXT = {
  selfPuuid: 'self',
  partyPuuids: ['self', 'party-top'],
  friendPuuids: ['friend-jg'],
}

const DRAGON_RULE = {
  id: 'dragon',
  name: '敌方听牌龙提醒',
  type: 'dragon_soul',
  enabled: true,
  params: { team: 'enemy', threshold: 2, soulCount: 4, leadSeconds: 10, respawnSeconds: 300, firstSpawnSeconds: 300, text: '下一条是{teamLabel}听牌龙，{seconds} 秒后刷新' },
  actions: [{ type: 'notice' }],
}

const SOLO_RULE = {
  id: 'solo',
  name: '上单被单杀时稳住',
  type: 'solo_kill',
  enabled: true,
  params: { team: 'ally', position: 'TOP', soloOnly: true, text: '稳住，别急' },
  actions: [{ type: 'notice' }, { type: 'chat', channel: 'team', text: '稳住，别急' }],
}

const DEATH_RULE = {
  id: 'death',
  name: '关注玩家阵亡提醒',
  type: 'death',
  enabled: true,
  params: {
    target: { self: false, party: true, friends: true, ids: ['WatchedId#1234'], championIds: [86] },
    text: '{name}（{champion}）阵亡了',
  },
  actions: [{ type: 'notice' }, { type: 'chat', channel: 'team', text: '{name} 阵亡了' }, { type: 'question', channel: 'team' }, { type: 'mark' }],
}

function feed(engine, raw, rules) {
  return engine.update(raw, { ...CONTEXT, enabled: true, rules })
}

test('规则配置：默认规则齐全，非法字段被规范，未知类型被丢弃', () => {
  const def = normalizeEventRules(null)
  assert.equal(def.enabled, false)
  assert.equal(def.rules.length, 3)
  assert.deepEqual(def.rules.map((rule) => rule.type), ['dragon_soul', 'solo_kill', 'death'])

  const custom = normalizeEventRules({
    enabled: true,
    rules: [
      { id: 'same', type: 'dragon_soul', params: { threshold: 99, leadSeconds: -5, team: 'bogus' }, actions: [{ type: 'notice' }, { type: 'bogus' }] },
      { id: 'same', type: 'solo_kill', enabled: false, params: { position: 'sup' } },
      { id: 'same', type: 'unknown_type' },
      { type: 'death', params: { target: { party: true, ids: [' a ', 'a', ''], championIds: [86, '86', 'x'] } } },
    ],
  })
  assert.equal(custom.enabled, true)
  assert.equal(custom.rules.length, 3)
  assert.equal(custom.rules[0].params.threshold, 4)
  assert.equal(custom.rules[0].params.leadSeconds, 0)
  assert.equal(custom.rules[0].params.team, 'enemy')
  assert.deepEqual(custom.rules[0].actions, [{ type: 'notice' }])
  assert.equal(custom.rules[1].id, 'same-2')
  assert.equal(custom.rules[1].enabled, false)
  assert.equal(custom.rules[1].params.position, 'UTILITY')
  assert.deepEqual(custom.rules[2].params.target, { self: false, party: true, friends: false, ids: ['a'], championIds: [86] })

  const normalized = normalizeSettings({ eventRules: { enabled: true, rules: [DRAGON_RULE] } })
  assert.equal(normalized.eventRules.enabled, true)
  assert.equal(normalized.eventRules.rules.length, 1)
  assert.equal(normalized.eventRules.rules[0].type, 'dragon_soul')
})

test('模板渲染：替换占位符，缺省替换为空', () => {
  assert.equal(renderTemplate('下一条是{teamLabel}听牌龙，{seconds} 秒后刷新', { teamLabel: '敌方', seconds: 8 }), '下一条是敌方听牌龙，8 秒后刷新')
  assert.equal(renderTemplate('{a}-{missing}', { a: 'x' }), 'x-')
})

test('敌方听牌龙：拿到两条后在下条刷新前 10 秒提醒一次，已拿灵魂后不再提醒', () => {
  const engine = createEventRuleEngine()
  const events = [dragonKill(1, 300, 'EnemyTop#0002'), dragonKill(2, 600, 'EnemyJg#0002')]
  // 首帧：时间 700，已有两条龙，下条刷新 900，还没到提前量
  let res = feed(engine, makeRaw({ time: 700, events }), [DRAGON_RULE])
  assert.equal(res.hits.length, 0)
  assert.deepEqual(res.dragons.counts, { 'TEAM-200': 2 })

  // 剩余 20 秒：不提醒
  res = feed(engine, makeRaw({ time: 880, events }), [DRAGON_RULE])
  assert.equal(res.hits.length, 0)

  // 剩余 8 秒：提醒一次
  res = feed(engine, makeRaw({ time: 892, events }), [DRAGON_RULE])
  assert.equal(res.hits.length, 1)
  const hit = res.hits[0]
  assert.equal(hit.ruleId, 'dragon')
  assert.equal(hit.type, 'dragon_soul')
  assert.equal(hit.text, '下一条是敌方听牌龙，8 秒后刷新')
  assert.deepEqual(hit.actions, [{ type: 'notice', text: '下一条是敌方听牌龙，8 秒后刷新' }])

  // 同一波刷新不重复提醒
  res = feed(engine, makeRaw({ time: 893, events }), [DRAGON_RULE])
  assert.equal(res.hits.length, 0)

  // 敌方拿到第三条龙（900），下条 1200；剩余 5 秒时再次提醒（仍 < 灵魂数 4）
  events.push(dragonKill(3, 900, 'EnemyMid#0002'))
  res = feed(engine, makeRaw({ time: 950, events }), [DRAGON_RULE])
  assert.equal(res.hits.length, 0)
  res = feed(engine, makeRaw({ time: 1195, events }), [DRAGON_RULE])
  assert.equal(res.hits.length, 1)
  assert.match(res.hits[0].text, /5 秒后刷新/)

  // 敌方拿满 4 条龙（灵魂）后不再提醒
  events.push(dragonKill(4, 1200, 'EnemyMid#0002'))
  res = feed(engine, makeRaw({ time: 1201, events }), [DRAGON_RULE])
  assert.equal(res.hits.length, 0)
  res = feed(engine, makeRaw({ time: 1495, events }), [DRAGON_RULE])
  assert.equal(res.hits.length, 0)
})

test('听牌龙：我方拿龙不触发敌方规则；Elder 不计入龙数', () => {
  const engine = createEventRuleEngine()
  const events = [dragonKill(1, 300, 'Top#0001'), dragonKill(2, 600, 'Friend#0001'), dragonKill(3, 900, 'EnemyTop#0002', 'Elder')]
  const res = feed(engine, makeRaw({ time: 1195, events }), [DRAGON_RULE])
  assert.equal(res.dragons.counts['TEAM-100'], 2)
  assert.equal(res.dragons.counts['TEAM-200'], undefined)
  assert.equal(res.hits.length, 0)
})

test('被单杀安抚：我方上单被单杀触发并输出提醒+队伍聊天，有助攻不算单杀', () => {
  const engine = createEventRuleEngine()
  let res = feed(engine, makeRaw({ time: 100, events: [] }), [SOLO_RULE])
  assert.equal(res.hits.length, 0)

  res = feed(engine, makeRaw({ time: 110, events: [championKill(1, 109, 'EnemyTop#0002', 'Top#0001')] }), [SOLO_RULE])
  assert.equal(res.hits.length, 1)
  assert.equal(res.hits[0].type, 'solo_kill')
  assert.equal(res.hits[0].text, '稳住，别急')
  assert.deepEqual(res.hits[0].actions, [
    { type: 'notice', text: '稳住，别急' },
    { type: 'chat', text: '稳住，别急', channel: 'team' },
  ])
  assert.equal(res.hits[0].player.puuid, 'party-top')

  res = feed(engine, makeRaw({ time: 120, events: [championKill(2, 119, 'EnemyJg#0002', 'Top#0001', ['EnemyTop#0002'])] }), [SOLO_RULE])
  assert.equal(res.hits.length, 0, '有助攻不触发单杀规则')

  res = feed(engine, makeRaw({ time: 130, events: [championKill(3, 129, 'EnemyMid#0002', 'Self#0001')] }), [SOLO_RULE])
  assert.equal(res.hits.length, 0, '非上单不触发上路规则')

  res = feed(engine, makeRaw({ time: 140, events: [championKill(4, 139, 'Top#0001', 'EnemyTop#0002')] }), [SOLO_RULE])
  assert.equal(res.hits.length, 0, '敌方被单杀不触发我方规则')

  // 关闭 soloOnly 后，有助攻也触发
  const loose = { ...SOLO_RULE, params: { ...SOLO_RULE.params, soloOnly: false } }
  res = feed(engine, makeRaw({ time: 150, events: [championKill(5, 149, 'EnemyJg#0002', 'Top#0001', ['EnemyTop#0002'])] }), [loose])
  assert.equal(res.hits.length, 1)
})

test('关注玩家阵亡：组队/好友/特定 ID/特定英雄命中，首帧已有死亡不误报，并标记存活状态', () => {
  const engine = createEventRuleEngine()
  // 首帧：party-top 已经阵亡，不应触发
  const first = makeRaw({ time: 100, players: basePlayers({ 'party-top': { dead: true, respawn: 20 } }) })
  let res = feed(engine, first, [DEATH_RULE])
  assert.equal(res.hits.length, 0)
  assert.equal(res.watched.length, 3, '组队（含自己）+ 好友进入关注列表')
  assert.equal(res.watched.find((row) => row.puuid === 'party-top').alive, false)
  assert.equal(res.watched.find((row) => row.puuid === 'party-top').respawnTimer, 20)
  assert.equal(res.watched.find((row) => row.puuid === 'friend-jg').alive, true)

  // 复活：状态更新为存活，不触发
  res = feed(engine, makeRaw({ time: 130, events: [] }), [DEATH_RULE])
  assert.equal(res.hits.length, 0)
  assert.equal(res.watched.find((row) => row.puuid === 'party-top').alive, true)

  // 组队队友阵亡：触发提醒 + 聊天 + 问号 + 标记
  res = feed(engine, makeRaw({ time: 150, players: basePlayers({ 'party-top': { dead: true, respawn: 25 } }) }), [DEATH_RULE])
  assert.equal(res.hits.length, 1)
  const hit = res.hits[0]
  assert.equal(hit.type, 'death')
  assert.equal(hit.text, 'Top#0001（盖伦）阵亡了')
  assert.deepEqual(hit.actions, [
    { type: 'notice', text: 'Top#0001（盖伦）阵亡了' },
    { type: 'chat', text: 'Top#0001 阵亡了', channel: 'team' },
    { type: 'question', text: '?', channel: 'team' },
    { type: 'mark' },
  ])
  assert.equal(res.watched.find((row) => row.puuid === 'party-top').alive, false)

  // 好友阵亡（上一帧 party-top 已复活）
  res = feed(engine, makeRaw({ time: 170, players: basePlayers({ 'friend-jg': { dead: true, respawn: 10 } }) }), [DEATH_RULE])
  assert.equal(res.hits.length, 1, 'friend-jg 新阵亡命中')
  assert.equal(res.hits[0].player.puuid, 'friend-jg')

  // 特定 ID（按 riotId 匹配）与特定英雄（盖伦 86 在敌方，不在组队/好友里）阵亡
  res = feed(engine, makeRaw({
    time: 190,
    players: basePlayers({
      'friend-jg': { dead: true, respawn: 5 },
      'ally-sup': { dead: true, respawn: 8, riotId: 'WatchedId#1234' },
      'enemy-top': { dead: true, respawn: 15, champion: 'Garen' },
    }),
  }), [DEATH_RULE])
  assert.equal(res.hits.length, 2)
  assert.ok(res.hits.some((row) => row.player && row.player.puuid === 'ally-sup'))
  assert.ok(res.hits.some((row) => row.player && row.player.puuid === 'enemy-top'))

  // 新一局（时间倒退）清空状态
  res = feed(engine, makeRaw({ time: 50, events: [] }), [DEATH_RULE])
  assert.equal(res.hits.length, 0)
  assert.equal(res.watched.length, 3)
  assert.ok(res.watched.every((row) => row.alive))
})

test('规则停用或总开关关闭时不产出动作', () => {
  const engine = createEventRuleEngine()
  feed(engine, makeRaw({ time: 100, events: [] }), [])
  const off = { ...SOLO_RULE, enabled: false }
  let res = feed(engine, makeRaw({ time: 110, events: [championKill(1, 109, 'EnemyTop#0002', 'Top#0001')] }), [off])
  assert.equal(res.hits.length, 0)

  const raw = makeRaw({ time: 120, events: [championKill(2, 119, 'EnemyTop#0002', 'Top#0001')] })
  res = engine.update(raw, { ...CONTEXT, enabled: false, rules: [SOLO_RULE] })
  assert.equal(res.hits.length, 0)

  res = engine.update(raw, { ...CONTEXT, enabled: true, rules: [SOLO_RULE] })
  assert.equal(res.hits.length, 0, '事件已被处理过，重新开启不会补发旧事件')
})

test('extractSnapshot：解析玩家英雄、阵营、位置与事件列表', () => {
  const raw = makeRaw({
    time: 321,
    events: [championKill(2, 310, 'EnemyTop#0002', 'Top#0001'), dragonKill(1, 300, 'EnemyJg#0002')],
  })
  const snap = extractSnapshot(raw)
  assert.equal(snap.time, 321)
  assert.equal(snap.players.length, 10)
  const top = snap.players.find((row) => row.puuid === 'party-top')
  assert.equal(top.championId, 86)
  assert.equal(top.championName, '盖伦')
  assert.equal(top.teamKey, 'TEAM-100')
  assert.equal(top.position, 'TOP')
  assert.deepEqual(snap.events.map((ev) => ev.name), ['DragonKill', 'ChampionKill'])
})

function buildRuleService({ rules, liveRef, broadcastLog, chatLog }) {
  const settings = {
    defaultLoadCount: 50,
    champSelect: { overlayEnabled: true, floatExpanded: false, showTeammates: true, showEnemies: true, showSide: true, showItems: true, showCommonChampions: true, inGameCapsule: true, suggestButton: true },
    automation: { autoAccept: false, autoStartMatchmaking: false, autoReturnToLobby: false },
    autoPickBan: { enabled: false, mode: 'just-show', picks: {}, bans: [] },
    eventRules: { enabled: true, rules },
  }
  const settingsStore = {
    get: () => settings,
    save: () => settings,
  }
  const flowSession = {
    phase: 'InProgress',
    gameData: {
      gameId: 1,
      queue: { id: 420, gameMode: 'CLASSIC' },
      gameMode: 'CLASSIC',
      teamOne: [{ puuid: 'self', championId: 103, team: 100 }],
      teamTwo: [{ puuid: 'enemy-top', championId: 3, team: 200 }],
      playerChampionSelections: [],
    },
  }
  const request = async (_conn, apiPath) => {
    if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: 'InProgress' }
    if (apiPath === '/lol-gameflow/v1/session') return { status: 200, json: flowSession }
    if (apiPath.startsWith('/lol-summoner/v2/summoners/puuid/')) return { status: 200, json: { gameName: '玩家', tagLine: '0001', summonerLevel: 100 } }
    if (apiPath.startsWith('/lol-ranked/v1/ranked-stats/')) return { status: 200, json: { queueMap: {} } }
    if (apiPath.startsWith('/lol-match-history/')) return { status: 404, json: null }
    return { status: 404, json: null }
  }
  const service = createInGameService({
    dataDir: null,
    request,
    discover: async () => ({ port: 1, token: 't', summoner: { puuid: 'self' } }),
    settingsStore,
    broadcast: (channel, payload) => { broadcastLog.push({ channel, payload }) },
    chatService: {
      sendLines: async (lines, options) => {
        chatLog.push({ lines, options })
        return { ok: true }
      },
    },
    fetchLiveGameData: async () => liveRef.raw,
    loadTeammateStore: async ({ puuid }) => ({ store: { games: {}, participants: {} } }),
    watch: { start() {}, stop() {}, setPhase() {} },
    now: () => 1000000,
  })
  return service
}

test('主进程接入：实时轮询把事件规则命中转成弹窗提醒、局内发言并广播状态', async () => {
  const liveRef = { raw: makeRaw({ time: 100, events: [] }) }
  const broadcastLog = []
  const chatLog = []
  const service = buildRuleService({ rules: [SOLO_RULE], liveRef, broadcastLog, chatLog })
  service.start()
  await delay(80)
  const seedStates = broadcastLog.filter((item) => item.channel === 'ingame:rules:state')
  assert.ok(seedStates.length <= 1)
  if (seedStates.length) assert.equal(seedStates[0].payload.recent.length, 0, '首帧只做基准')
  assert.equal(broadcastLog.filter((item) => item.channel === 'ingame:notice').length, 0)

  liveRef.raw = makeRaw({ time: 110, events: [championKill(1, 109, 'EnemyTop#0002', 'Top#0001')] })
  await delay(1250)

  const notices = broadcastLog.filter((item) => item.channel === 'ingame:notice')
  assert.ok(notices.some((item) => item.payload && item.payload.type === 'rule' && item.payload.text === '稳住，别急'))
  assert.deepEqual(chatLog[0].lines, ['稳住，别急'])
  assert.equal(chatLog[0].options.channel, 'team')
  assert.equal(chatLog[0].options.purpose, 'rule')

  const states = broadcastLog.filter((item) => item.channel === 'ingame:rules:state')
  assert.ok(states.length > 0)
  const last = states[states.length - 1].payload
  assert.equal(last.enabled, true)
  assert.equal(last.active, true)
  assert.ok(last.recent.some((hit) => hit.type === 'solo_kill' && hit.text === '稳住，别急'))

  const snapshot = service.getRulesState()
  assert.equal(snapshot.enabled, true)
  assert.ok(snapshot.recent.length > 0)
  service.stop()
})
