'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const {
  parseChampSelectState,
  mergeOverlayPayload,
  computePartyGroups,
} = require('../core/in-game/champ-select')
const { createInGameService } = require('../electron/in-game-service')

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function gameStore(puuid, partnerPlan, { queueId = 420, teamId = 100 } = {}) {
  const games = {}
  const participants = {}
  for (let i = 1; i <= 50; i += 1) {
    const gameId = 5000 + i
    games[String(gameId)] = {
      gameId,
      creation: 1700000000000 + i * 1000,
      queueId,
      gameMode: 'CLASSIC',
      kind: 'matched',
      durationSec: 1800,
    }
    const rows = [{
      puuid, teamId, win: i % 2 === 0, kills: 5, deaths: 2, assists: 6, cs: 180,
      damageDealt: 12000, damageTaken: 8000, goldEarned: 12000, visionScore: 20, totalHeal: 1000,
      position: 'MIDDLE', championId: 103, items: [],
    }]
    for (const plan of partnerPlan) {
      if (plan.partner && plan.games.includes(i)) {
        rows.push({
          puuid: plan.partner, teamId: plan.teamId != null ? plan.teamId : teamId, win: i % 2 === 0, kills: 4, deaths: 3, assists: 5, cs: 150,
          damageDealt: 10000, damageTaken: 9000, goldEarned: 11000, visionScore: 18, totalHeal: 800,
          position: 'JUNGLE', championId: 120, items: [],
        })
      }
    }
    participants[String(gameId)] = rows
  }
  return { games, participants }
}

test('选人会话：亮出英雄优先取已锁定，其次当前选人动作（悬停），再次预选意图', () => {
  const session = {
    localPlayerCellId: 1,
    myTeam: [
      { cellId: 1, puuid: 'self', team: 1, championId: 103, championPickIntent: 0, assignedPosition: 'MIDDLE' },
      { cellId: 2, puuid: 'mate1', team: 1, championId: 0, championPickIntent: 120, assignedPosition: 'JUNGLE' },
      { cellId: 3, puuid: 'mate2', team: 1, championId: 0, championPickIntent: 0, assignedPosition: 'TOP' },
      { cellId: 4, puuid: 'mate3', team: 1, championId: 0, championPickIntent: 0, assignedPosition: 'BOTTOM' },
      { cellId: 5, puuid: 'mate4', team: 1, championId: 0, championPickIntent: 0, assignedPosition: 'UTILITY' },
    ],
    theirTeam: [],
    actions: [
      [{ actorCellId: 3, type: 'pick', championId: 61, isInProgress: true, completed: false }],
      [{ actorCellId: 1, type: 'ban', championId: 266, completed: true }],
      [{ actorCellId: 2, type: 'pick', championId: 0, isInProgress: false, completed: false }],
    ],
  }
  const state = parseChampSelectState({ session, selfPuuid: 'self' })
  const byPuuid = Object.fromEntries(state.myTeam.map((m) => [m.puuid, m]))
  assert.equal(byPuuid.self.revealedChampionId, 103)
  assert.equal(byPuuid.self.revealedSource, 'locked')
  assert.equal(byPuuid.self.isLocked, true)
  assert.equal(byPuuid.mate1.revealedChampionId, 120)
  assert.equal(byPuuid.mate1.revealedSource, 'intent')
  assert.equal(byPuuid.mate2.revealedChampionId, 61)
  assert.equal(byPuuid.mate2.revealedSource, 'hover')
  assert.equal(byPuuid.mate3.revealedChampionId, 0)
  assert.equal(byPuuid.mate3.revealedSource, '')

  const names = { names: { 103: '阿狸', 120: '战争之影', 61: '发条魔灵' } }
  const groups = { self: { id: 1, kind: 'party', size: 2 }, mate1: { id: 1, kind: 'party', size: 2 } }
  const payload = mergeOverlayPayload({ state, names, playerNames: { self: '剑吼西风', mate1: '玫瑰与海' }, partyGroups: groups })
  assert.equal(payload.myTeam[0].revealedChampionName, '阿狸')
  assert.equal(payload.myTeam[0].playerName, '剑吼西风')
  assert.deepEqual(payload.myTeam[0].partyGroup, groups.self)
  assert.equal(payload.myTeam[1].revealedChampionName, '战争之影')
  assert.equal(payload.myTeam[1].playerName, '玫瑰与海')
  assert.equal(payload.myTeam[2].revealedChampionName, '发条魔灵')
  assert.equal(payload.myTeam[3].playerName, '')
  assert.equal(payload.myTeam[3].partyGroup, null)
  assert.equal(payload.myTeam[3].loading, true)
  const failed = mergeOverlayPayload({ state, names, loadErrors: { mate3: 'SGP 403' } })
  assert.equal(failed.myTeam[3].loading, false, '读取失败后不再一直显示加载中')
  assert.equal(failed.myTeam[3].sampleError, 'SGP 403')
})

test('组队判断：大厅确认自己的组队，其他人按近期多次同队推断，异队不算', () => {
  const myTeam = ['self', 'mate', 'a', 'b', 'c'].map((puuid) => ({ puuid }))
  const storesByPuuid = {
    a: gameStore('a', [{ partner: 'b', games: [1, 2, 3, 4] }, { partner: 'c', games: [5, 6] }, { partner: 'mate', games: [1, 2, 3] }]),
    b: gameStore('b', [{ partner: 'a', games: [1, 2, 3, 4] }]),
    c: gameStore('c', [{ partner: 'a', games: [5, 6] }]),
    mate: gameStore('mate', [{ partner: 'a', games: [1, 2, 3] }]),
  }
  const groups = computePartyGroups({
    myTeam,
    partyPuids: ['self', 'mate'],
    storesByPuuid,
    mode: 'solo',
    limit: 50,
    queueId: 420,
  })
  assert.deepEqual(groups.self, { id: 1, kind: 'party', size: 2 })
  assert.deepEqual(groups.mate, { id: 1, kind: 'party', size: 2 })
  assert.deepEqual(groups.a, { id: 2, kind: 'inferred', size: 2 })
  assert.deepEqual(groups.b, { id: 2, kind: 'inferred', size: 2 })
  assert.equal(groups.c, undefined)
  assert.equal('mate' in groups && groups.mate.kind === 'party', true)

  const opponentOnly = computePartyGroups({
    myTeam: [{ puuid: 'x' }, { puuid: 'y' }],
    partyPuids: [],
    storesByPuuid: {
      x: gameStore('x', [{ partner: 'y', games: [1, 2, 3, 4, 5], teamId: 200 }]),
      y: gameStore('y', [{ partner: 'x', games: [1, 2, 3, 4, 5], teamId: 200 }]),
    },
    mode: 'solo',
    limit: 50,
    queueId: 420,
  })
  assert.deepEqual(opponentOnly, {}, '只当过对手不算组队')
})

test('组队判断：单双排最多两人一组，不会连锁拼成三人队', () => {
  const myTeam = [{ puuid: 'a' }, { puuid: 'b' }, { puuid: 'c' }]
  const storesByPuuid = {
    a: gameStore('a', [{ partner: 'b', games: [1, 2, 3, 4, 5] }, { partner: 'c', games: [6, 7, 8, 9] }]),
    b: gameStore('b', [{ partner: 'a', games: [1, 2, 3, 4, 5] }, { partner: 'c', games: [1, 2, 3, 4, 5, 6] }]),
    c: gameStore('c', [{ partner: 'a', games: [6, 7, 8, 9] }, { partner: 'b', games: [1, 2, 3, 4, 5, 6] }]),
  }
  const solo = computePartyGroups({ myTeam, partyPuids: [], storesByPuuid, mode: 'solo', limit: 50, queueId: 420 })
  const soloKeys = Object.keys(solo)
  assert.equal(soloKeys.length, 2, '单双排只能凑出一对双排')
  assert.equal(solo[soloKeys[0]].id, solo[soloKeys[1]].id)
  assert.equal(solo[soloKeys[0]].size, 2)
  assert.equal(solo[soloKeys[0]].kind, 'inferred')
  const flex = computePartyGroups({ myTeam, partyPuids: [], storesByPuuid, mode: 'solo', limit: 50, queueId: 440 })
  assert.equal(flex.a.id, flex.b.id)
  assert.equal(flex.b.id, flex.c.id)
  assert.equal(flex.a.size, 3)
  assert.equal(flex.a.kind, 'inferred')
})

test('选人面板：返回玩家昵称、亮出英雄与组队标记', async () => {
  const session = {
    localPlayerCellId: 1,
    timer: { phase: 'BAN_PICK', adjustedTimeLeftInPhase: 20000, internalNowInEpochMs: 1000 },
    myTeam: [
      { cellId: 1, puuid: 'self', team: 1, championId: 103, championPickIntent: 0, assignedPosition: 'MIDDLE' },
      { cellId: 2, puuid: 'mate1', team: 1, championId: 0, championPickIntent: 120, assignedPosition: 'JUNGLE' },
      { cellId: 3, puuid: 'mate2', team: 1, championId: 0, championPickIntent: 0, assignedPosition: 'TOP' },
      { cellId: 4, puuid: 'mate3', team: 1, championId: 0, championPickIntent: 0, assignedPosition: 'BOTTOM' },
      { cellId: 5, puuid: 'mate4', team: 1, championId: 0, championPickIntent: 0, assignedPosition: 'UTILITY' },
    ],
    theirTeam: [
      { cellId: 6, puuid: 'enemy-a', team: 2, championId: 119, assignedPosition: '' },
      { cellId: 7, puuid: 'enemy-b', team: 2, championId: 777, assignedPosition: '' },
      { cellId: 8, puuid: '', team: 2, championId: 412, assignedPosition: '' },
    ],
    actions: [[{ actorCellId: 3, type: 'pick', championId: 61, isInProgress: true, completed: false }]],
  }
  const lobby = {
    partyId: 'party-1',
    gameConfig: { queueId: 420, maxLobbySize: 2 },
    members: [{ puuid: 'self', summonerId: 1 }, { puuid: 'mate1', summonerId: 2 }],
  }
  const request = async (_conn, apiPath) => {
    if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: '"ChampSelect"' }
    if (apiPath === '/lol-champ-select/v1/session') return { status: 200, json: session }
    if (apiPath === '/lol-gameflow/v1/session') return { status: 200, json: { phase: 'ChampSelect', gameData: { queue: { id: 420 }, gameMode: 'CLASSIC' } } }
    if (apiPath === '/lol-lobby/v2/lobby') return { status: 200, json: lobby }
    if (apiPath.startsWith('/lol-summoner/v2/summoners/puuid/')) {
      const puuid = decodeURIComponent(apiPath.split('/').pop())
      const names = { self: '剑吼西风', mate1: '玫瑰与海', mate2: '夜航船', mate3: '十四行诗', mate4: '一拳开天门', 'enemy-a': '敌方A', 'enemy-b': '敌方B' }
      return { status: 200, json: { gameName: names[puuid] || puuid, tagLine: '0001', summonerLevel: 200 } }
    }
    return { status: 404, json: null }
  }
  const settings = {
    defaultLoadCount: 50,
    champSelect: {
      overlayEnabled: true, floatExpanded: true, showTeammates: true, showEnemies: true, showSide: true,
      showItems: true, showCommonChampions: true, inGameCapsule: true, suggestButton: true,
    },
    automation: { autoAccept: false, autoStartMatchmaking: false, autoReturnToLobby: false },
    autoPickBan: { enabled: false, mode: 'just-show', picks: {}, bans: [] },
  }
  const settingsStore = { get: () => settings, save: (patch) => Object.assign(settings, patch) }
  const floatWindow = {
    states: [], panels: [],
    show() {}, hide() {}, sendState(s) { this.states.push(s) }, sendPanel(p) { this.panels.push(p) }, setExpanded() {},
  }
  const service = createInGameService({
    request,
    discover: async () => ({ port: 1, token: 't', summoner: { puuid: 'self', summonerId: 1 } }),
    settingsStore,
    broadcast: () => {},
    floatWindow,
    loadTeammateStore: async ({ puuid }) => {
      const partner = puuid === 'enemy-a' ? 'enemy-b' : (puuid === 'enemy-b' ? 'enemy-a' : 'mate2')
      return { store: gameStore(puuid, [{ partner, games: [1, 2, 3, 4] }]) }
    },
    watch: { start() {}, stop() {}, setPhase() {} },
    now: () => 1000000,
  })
  service.start()
  await delay(140)
  const panel = service.getPanel()
  assert.ok(panel, '选人阶段应返回面板')
  assert.equal(panel.stage, undefined)
  const rows = Object.fromEntries(panel.myTeam.map((row) => [row.puuid, row]))
  assert.equal(rows.self.playerName, '剑吼西风')
  assert.equal(rows.self.revealedChampionId, 103)
  assert.equal(rows.self.revealedChampionName, '阿狸')
  assert.equal(rows.self.revealedSource, 'locked')
  assert.equal(rows.self.partyGroup.id, 1)
  assert.equal(rows.self.partyGroup.kind, 'party')
  assert.equal(rows.mate1.playerName, '玫瑰与海')
  assert.equal(rows.mate1.revealedChampionId, 120)
  assert.equal(rows.mate1.revealedChampionName, '赫卡里姆')
  assert.equal(rows.mate1.revealedSource, 'intent')
  assert.equal(rows.mate1.partyGroup.id, 1)
  assert.equal(rows.mate2.playerName, '夜航船')
  assert.equal(rows.mate2.revealedChampionId, 61)
  assert.equal(rows.mate2.revealedChampionName, '奥莉安娜')
  assert.equal(rows.mate2.revealedSource, 'hover')
  assert.equal(rows.mate3.playerName, '十四行诗')
  assert.equal(rows.mate3.revealedChampionId, 0)
  assert.equal(rows.mate2.partyGroup.id, 2)
  assert.equal(rows.mate2.partyGroup.kind, 'inferred')
  assert.equal(rows.mate3.partyGroup.id, 2)
  assert.equal(rows.mate4.partyGroup, null)
  const enemies = Object.fromEntries(panel.theirTeam.map((row) => [row.cellId, row]))
  assert.equal(enemies[6].sample.games, 50, '能拿到 puuid 的敌人也一并拉取')
  assert.equal(enemies[6].playerName, '敌方A')
  assert.equal(enemies[6].partyGroup.id, 1)
  assert.equal(enemies[6].partyGroup.kind, 'inferred')
  assert.equal(enemies[7].partyGroup.id, 1)
  assert.equal(enemies[8].sample, null, '拿不到 puuid 的敌人不拉取也不报错')
  assert.equal(enemies[8].partyGroup, null)
  service.stop()
})

test('进入选人即提前拉取全队战绩（不点开胶囊也会开始加载）', async () => {
  const session = {
    localPlayerCellId: 1,
    myTeam: [
      { cellId: 1, puuid: 'self', team: 1, championId: 103, assignedPosition: 'MIDDLE' },
      { cellId: 2, puuid: 'mate1', team: 1, championId: 0, assignedPosition: 'JUNGLE' },
      { cellId: 3, puuid: 'mate2', team: 1, championId: 0, assignedPosition: 'TOP' },
      { cellId: 4, puuid: 'mate3', team: 1, championId: 0, assignedPosition: 'BOTTOM' },
      { cellId: 5, puuid: 'mate4', team: 1, championId: 0, assignedPosition: 'UTILITY' },
    ],
    theirTeam: [
      { cellId: 6, puuid: 'enemy-visible', team: 2, championId: 119 },
      { cellId: 7, puuid: '', team: 2, championId: 777 },
    ],
    actions: [],
  }
  const request = async (_conn, apiPath) => {
    if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: '"ChampSelect"' }
    if (apiPath === '/lol-champ-select/v1/session') return { status: 200, json: session }
    if (apiPath === '/lol-gameflow/v1/session') return { status: 200, json: { phase: 'ChampSelect', gameData: { queue: { id: 420 }, gameMode: 'CLASSIC' } } }
    if (apiPath.startsWith('/lol-summoner/v2/summoners/puuid/')) {
      const puuid = decodeURIComponent(apiPath.split('/').pop())
      return { status: 200, json: { gameName: `玩家${puuid}`, tagLine: '0001', summonerLevel: 200 } }
    }
    return { status: 404, json: null }
  }
  const settings = {
    defaultLoadCount: 50,
    champSelect: {
      overlayEnabled: true, floatExpanded: false, showTeammates: true, showEnemies: true, showSide: true,
      showItems: true, showCommonChampions: true, inGameCapsule: true, suggestButton: true,
    },
    automation: { autoAccept: false, autoStartMatchmaking: false, autoReturnToLobby: false },
    autoPickBan: { enabled: false, mode: 'just-show', picks: {}, bans: [] },
  }
  const settingsStore = { get: () => settings, save: (patch) => Object.assign(settings, patch) }
  const loaded = []
  const floatWindow = {
    states: [], panels: [],
    show() {}, hide() {}, sendState(s) { this.states.push(s) }, sendPanel(p) { this.panels.push(p) }, setExpanded() {},
  }
  const service = createInGameService({
    request,
    discover: async () => ({ port: 1, token: 't', summoner: { puuid: 'self', summonerId: 1 } }),
    settingsStore,
    broadcast: () => {},
    floatWindow,
    loadTeammateStore: async ({ puuid }) => {
      loaded.push(puuid)
      return { store: gameStore(puuid, []) }
    },
    watch: { start() {}, stop() {}, setPhase() {} },
    now: () => 1000000,
  })
  service.start()
  await delay(160)
  assert.equal(service.getExpanded(), false, '胶囊未展开')
  assert.deepEqual([...loaded].sort(), ['enemy-visible', 'mate1', 'mate2', 'mate3', 'mate4', 'self'])
  assert.equal(loaded.includes(''), false, '拿不到 puuid 的敌人跳过')
  service.stop()
})

test('队友战绩加载：一次拉满 200 场且不写巨型原始缓存，第二次直接命中紧凑缓存', async () => {
  const { loadTeammateStore } = require('../core/in-game/teammate-sample')
  const store = gameStore('p1', [])
  const calls = []
  const saved = {}
  const fakeCache = {
    DEFAULT_TTL_MS: 600000,
    readTeammateStoreCache: ({ puuid }) => saved[puuid] || null,
    writeTeammateStoreCache: (payload) => { saved[payload.puuid] = { ...payload, fetchedAt: 1000 } },
  }
  const loadArchive = async (opts) => {
    calls.push(opts)
    return { store, exhausted: true, loaded: 200 }
  }
  const first = await loadTeammateStore({ puuid: 'p1', mode: 'solo', limit: 50 }, { loadArchive, cache: fakeCache, now: () => 1000 })
  assert.equal(first.count, 200)
  assert.equal(first.cached, undefined)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].count, 200, '一次直接请求 200 场，避免 100→200 两轮网络')
  assert.equal(calls[0].persist, false, '不落盘 20MB 级原始摘要缓存')
  assert.equal(saved.p1.count, 200)

  const second = await loadTeammateStore({ puuid: 'p1', mode: 'solo', limit: 50 }, { loadArchive, cache: fakeCache, now: () => 1000 })
  assert.equal(second.cached, true)
  assert.equal(calls.length, 1, '命中缓存后不再请求网络')

  const forced = await loadTeammateStore({ puuid: 'p1', mode: 'solo', limit: 50, force: true }, { loadArchive, cache: fakeCache, now: () => 1000 })
  assert.equal(forced.cached, undefined)
  assert.equal(calls.length, 2)
})
