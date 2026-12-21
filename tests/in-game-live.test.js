'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { normalizeLiveGame, matchLivePlayer } = require('../core/in-game/in-game-live')
const { createInGameService } = require('../electron/in-game-service')

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const CHAMPS_MY = [
  [103, '阿狸'], [105, '菲兹'], [120, '赫卡里姆'], [69, '卡西奥佩娅'], [875, '瑟提'],
]
const CHAMPS_ENEMY = [
  [119, '德莱文'], [777, '永恩'], [412, '锤石'], [61, '奥莉安娜'], [86, '盖伦'],
]

function liveRaw() {
  const make = (team, list, offset) => list.map(([id, name], index) => ({
    team,
    championName: name,
    rawChampionName: `game_character_displayname_${id}`,
    summonerName: `玩家${team === 'ORDER' ? 'my' : 'enemy'}${index}`,
    scores: { kills: [3, 2, 5, 0, 1][index] + offset, deaths: 1 + index, assists: [6, 8, 9, 1, 2][index], creepScore: 40 + index * 10 },
    level: 9 + index,
    isDead: index === 3,
  }))
  return {
    gameData: { gameTime: 755, mapName: 'Map11', gameMode: 'CLASSIC' },
    activePlayer: { summonerName: '玩家my0' },
    allPlayers: [...make('ORDER', CHAMPS_MY, 0), ...make('CHAOS', CHAMPS_ENEMY, 1)],
  }
}

function fakeStore(puuid, championId, wins = 30, games = 50) {
  const gamesMap = {}
  const participants = {}
  for (let i = 1; i <= games; i += 1) {
    const gameId = 1000 + i
    gamesMap[String(gameId)] = {
      gameId, creation: 1700000000000 + i * 1000, queueId: 420, gameMode: 'CLASSIC', kind: 'matched', durationSec: 1800,
    }
    participants[String(gameId)] = [{
      puuid, teamId: 100, win: i <= wins, kills: 5, deaths: 2, assists: 6, cs: 200,
      damageDealt: 12000, damageTaken: 8000, goldEarned: 12000, visionScore: 20, totalHeal: 1000,
      position: 'MIDDLE', championId, items: [],
    }]
  }
  return { games: gamesMap, participants }
}

function buildService(extra = {}) {
  const settings = {
    defaultLoadCount: 50,
    champSelect: {
      overlayEnabled: true, floatExpanded: false, showTeammates: true, showEnemies: true, showSide: true,
      showItems: true, showCommonChampions: true, inGameCapsule: true, suggestButton: true,
    },
    automation: { autoAccept: false, autoStartMatchmaking: false, autoReturnToLobby: false },
    autoPickBan: { enabled: false, mode: 'just-show', picks: {}, bans: [] },
  }
  const settingsStore = {
    get: () => settings,
    save: (patch) => {
      for (const [key, value] of Object.entries(patch || {})) {
        if (value && typeof value === 'object') settings[key] = { ...settings[key], ...value }
        else settings[key] = value
      }
      return settings
    },
  }
  const allMy = CHAMPS_MY.map(([id], index) => ({ puuid: `my-${index}`, championId: id, index }))
  const allEnemy = CHAMPS_ENEMY.map(([id], index) => ({ puuid: `enemy-${index}`, championId: id, index }))
  const flowSession = {
    phase: 'InProgress',
    gameData: {
      gameId: 999,
      queue: { id: 420, gameMode: 'CLASSIC' },
      gameMode: 'CLASSIC',
      teamOne: allMy.map((p) => ({ puuid: p.puuid, championId: p.championId, team: 100 })),
      teamTwo: allEnemy.map((p) => ({ puuid: p.puuid, championId: p.championId, team: 200 })),
      playerChampionSelections: [],
    },
  }
  const request = async (_conn, apiPath) => {
    if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: 'InProgress' }
    if (apiPath === '/lol-gameflow/v1/session') return { status: 200, json: flowSession }
    if (apiPath.startsWith('/lol-summoner/v2/summoners/puuid/')) {
      const puuid = decodeURIComponent(apiPath.split('/').pop())
      return { status: 200, json: { gameName: `玩家${puuid}`, tagLine: '0001', summonerLevel: 200 } }
    }
    if (apiPath.startsWith('/lol-ranked/v1/ranked-stats/')) {
      return { status: 200, json: { queueMap: { RANKED_SOLO_5x5: { tier: 'EMERALD', division: 'II', leaguePoints: 24 } } } }
    }
    return { status: 404, json: null }
  }
  const floatWindow = {
    states: [], panels: [], shown: 0, hidden: 0, expandedCalls: [],
    show() { this.shown += 1 },
    hide() { this.hidden += 1 },
    sendState(state) { this.states.push(state) },
    sendPanel(panel) { this.panels.push(panel) },
    setExpanded(flag) { this.expandedCalls.push(flag) },
  }
  const chunks = liveRaw().allPlayers
  const service = createInGameService({
    request,
    discover: async () => ({ port: 1, token: 't', summoner: { puuid: 'my-0' } }),
    settingsStore,
    broadcast: () => {},
    floatWindow,
    fetchLiveGameData: async () => liveRaw(),
    loadTeammateStore: async ({ puuid }) => {
      const all = [...allMy, ...allEnemy]
      const hit = all.find((p) => p.puuid === puuid) || all[0]
      return { store: fakeStore(puuid, hit.championId) }
    },
    watch: { start() {}, stop() {}, setPhase() {} },
    now: () => 1000000,
    ...extra,
  })
  return { service, settings, settingsStore, floatWindow, chunks }
}

test('局内实时数据：解析时间、双方击杀、KDA/补刀并识别自己', () => {
  const live = normalizeLiveGame(liveRaw())
  assert.equal(live.time, 755)
  assert.equal(live.players.length, 10)
  assert.equal(live.teamKills['TEAM-100'], 3 + 2 + 5 + 0 + 1)
  assert.equal(live.teamKills['TEAM-200'], 4 + 3 + 6 + 1 + 2)
  const self = live.self
  assert.equal(self.championName, '阿狸')
  assert.equal(self.kills, 3)
  assert.equal(self.deaths, 1)
  assert.equal(self.assists, 6)
  assert.equal(self.cs, 40)
  const matched = matchLivePlayer({ puuid: 'enemy-1', championId: 777, teamKey: 'TEAM-200' }, live, ['玩家enemy1'])
  assert.equal(matched.championId, 777)
  assert.equal(matched.kills, 3)
  assert.equal(normalizeLiveGame(null), null)
})

test('对局中胶囊：保留在线，展开后拼出双方 10 人的段位、近期战绩与实时 KDA', async () => {
  const { service, floatWindow, settings } = buildService()
  service.start()
  await delay(60)
  const entering = floatWindow.states[floatWindow.states.length - 1]
  assert.equal(entering.phaseLabel, '对局中')
  assert.equal(entering.visible, true)
  assert.equal(entering.inGame.time, 755)
  assert.equal(entering.inGame.allyKills, 11)
  assert.equal(entering.inGame.enemyKills, 16)
  assert.deepEqual(entering.inGame.self, { championName: '阿狸', kills: 3, deaths: 1, assists: 6 })

  service.setExpanded(true)
  await service.tick()
  await delay(160)
  const panel = service.getPanel()
  assert.ok(panel, '对局中应返回 10 人面板')
  assert.equal(panel.stage, 'in-game')
  assert.equal(panel.myTeam.length, 5)
  assert.equal(panel.theirTeam.length, 5)
  const selfRow = panel.myTeam.find((row) => row.isSelf)
  assert.ok(selfRow, '我方应包含自己')
  assert.equal(selfRow.championName, '阿狸')
  assert.equal(selfRow.playerName, '玩家my-0')
  assert.equal(selfRow.rankText, '翡翠 II')
  assert.equal(selfRow.sample.limit, 50)
  assert.equal(selfRow.sample.games, 50)
  assert.equal(selfRow.sample.wins, 30)
  assert.equal(selfRow.sample.losses, 20)
  assert.equal(selfRow.live.kills, 3)
  assert.equal(selfRow.live.cs, 40)
  const enemyTop = panel.theirTeam.find((row) => row.championId === 119)
  assert.ok(enemyTop, '敌方应带英雄与玩家信息')
  assert.equal(enemyTop.playerName, '玩家enemy-0')
  assert.equal(enemyTop.live.kills, 4)
  assert.equal(enemyTop.rankText, '翡翠 II')
  assert.equal(panel.game.allyIsBlue, true)
  assert.equal(panel.game.queueLabel, '单双排位')
  assert.equal(panel.settings.suggestButton, true)
  assert.equal(settings.champSelect.inGameCapsule, true)
  service.stop()
})

test('进入对局时自动收起之前展开的选人面板，对局中保留胶囊关闭时不显示', async () => {
  const { service, settings, floatWindow } = buildService()
  service.setExpanded(true)
  service.start()
  await delay(60)
  assert.deepEqual(floatWindow.expandedCalls, [false], '进入对局自动收起胶囊')
  assert.equal(settings.champSelect.floatExpanded, false)
  assert.equal(service.getExpanded(), false)
  service.stop()

  const second = buildService()
  second.settings.champSelect.inGameCapsule = false
  second.service.start()
  await delay(60)
  const state = second.service.getState()
  assert.equal(state.visible, false, '关闭「对局中保留胶囊」后对局中不显示')
  second.service.stop()
})

test('对局中面板沿用选人阶段的分路并透传敌方梯度数据', async () => {
  const positions = ['MIDDLE', 'BOTTOM', 'JUNGLE', 'UTILITY', 'TOP']
  let phase = 'ChampSelect'
  const selectSession = {
    localPlayerCellId: 1,
    myTeam: CHAMPS_MY.map(([, ], index) => ({
      cellId: index + 1,
      puuid: `my-${index}`,
      team: 100,
      championId: 0,
      assignedPosition: positions[index],
    })),
    theirTeam: CHAMPS_ENEMY.map(([id], index) => ({
      cellId: index + 6,
      puuid: `enemy-${index}`,
      team: 200,
      championId: id,
      assignedPosition: '',
    })),
  }
  const gameFlow = {
    phase: 'InProgress',
    gameData: {
      gameId: 999,
      queue: { id: 420, gameMode: 'CLASSIC' },
      gameMode: 'CLASSIC',
      teamOne: CHAMPS_MY.map(([id], index) => ({ puuid: `my-${index}`, championId: id, team: 100 })),
      teamTwo: CHAMPS_ENEMY.map(([id], index) => ({ puuid: `enemy-${index}`, championId: id, team: 200 })),
      playerChampionSelections: [],
    },
  }
  const request = async (_conn, apiPath) => {
    if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: phase }
    if (apiPath === '/lol-champ-select/v1/session') return phase === 'ChampSelect' ? { status: 200, json: selectSession } : { status: 404, json: null }
    if (apiPath === '/lol-gameflow/v1/session') {
      return { status: 200, json: phase === 'ChampSelect' ? { phase: 'ChampSelect', gameData: { queue: { id: 420 }, gameMode: 'CLASSIC' } } : gameFlow }
    }
    return { status: 404, json: null }
  }
  const { service } = buildService({ request })
  service.start()
  await delay(80)
  phase = 'InProgress'
  await service.tick()
  service.setExpanded(true)
  await service.tick()
  await delay(160)
  const panel = service.getPanel()
  assert.ok(panel)
  const selfRow = panel.myTeam.find((row) => row.isSelf)
  assert.equal(selfRow.assignedPosition, 'MIDDLE')
  assert.equal(selfRow.assignedPositionLabel, '中路')
  assert.equal(selfRow.roleKey, 'mid')
  assert.equal(panel.myTeam.find((row) => row.puuid === 'my-1').roleKey, 'bottom')
  assert.equal(panel.myTeam.find((row) => row.puuid === 'my-4').roleKey, 'top')
  const enemyRow = panel.theirTeam.find((row) => row.championId === 119)
  assert.equal(enemyRow.roleKey, '')
  assert.equal('opgg' in enemyRow, true)
  service.stop()
})

test('匹配中展开面板：显示队伍成员的昵称、段位、近期战绩、常用位置与常用英雄', async () => {
  const lobby = {
    partyId: 'party-1',
    gameConfig: { queueId: 420, maxLobbySize: 2 },
    members: [
      { puuid: 'my-0', summonerId: 7, gameName: '剑吼西风', assignedPosition: 'MIDDLE' },
      { puuid: 'mate-1', summonerId: 8, gameName: '玫瑰与海', assignedPosition: 'BOTTOM' },
    ],
  }
  const request = async (_conn, apiPath) => {
    if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: '"Matchmaking"' }
    if (apiPath === '/lol-lobby/v2/lobby') return { status: 200, json: lobby }
    if (apiPath.startsWith('/lol-summoner/v2/summoners/puuid/')) {
      const puuid = decodeURIComponent(apiPath.split('/').pop())
      return { status: 200, json: { gameName: puuid === 'my-0' ? '剑吼西风' : '玫瑰与海', tagLine: '0001', summonerLevel: 200 } }
    }
    if (apiPath.startsWith('/lol-ranked/v1/ranked-stats/')) {
      return { status: 200, json: { queueMap: { RANKED_SOLO_5x5: { tier: 'EMERALD', division: 'II', leaguePoints: 24 } } } }
    }
    return { status: 404, json: null }
  }
  const { service } = buildService({
    request,
    discover: async () => ({ port: 1, token: 't', summoner: { puuid: 'my-0', summonerId: 7 } }),
  })
  service.setExpanded(true)
  service.start()
  await delay(60)
  await service.tick()
  await delay(180)
  const panel = service.getPanel()
  assert.ok(panel, '匹配中应返回队伍面板')
  assert.equal(panel.stage, 'lobby')
  assert.equal(panel.active, true)
  assert.equal(panel.queueLabel, '单双排位')
  assert.equal(panel.searching, true)
  assert.equal(panel.myTeam.length, 2)
  assert.equal(panel.theirTeam.length, 0)
  const selfRow = panel.myTeam.find((row) => row.isSelf)
  assert.ok(selfRow, '应识别自己')
  assert.equal(selfRow.playerName, '剑吼西风')
  assert.equal(selfRow.rankText, '翡翠 II')
  assert.equal(selfRow.assignedPositionLabel, '中路')
  assert.equal(selfRow.roleKey, 'mid')
  assert.equal(selfRow.sample.limit, 50)
  assert.equal(selfRow.sample.games, 50)
  assert.equal(selfRow.sample.wins, 30)
  assert.equal(selfRow.sample.losses, 20)
  assert.ok(selfRow.sample.avgKda > 0, '应带场均 KDA')
  assert.ok(Array.isArray(selfRow.commonChampions) && selfRow.commonChampions.length > 0)
  assert.equal(typeof selfRow.commonChampions[0].name, 'string')
  assert.ok(selfRow.commonChampions[0].name.length > 0)
  assert.equal(selfRow.loading, false)
  const mateRow = panel.myTeam.find((row) => row.puuid === 'mate-1')
  assert.ok(mateRow)
  assert.equal(mateRow.isSelf, false)
  assert.equal(mateRow.playerName, '玫瑰与海')
  assert.equal(mateRow.assignedPositionLabel, '下路')
  assert.equal(mateRow.roleKey, 'bottom')
  assert.equal(mateRow.sample.games, 50)
  assert.equal(panel.settings.showTeammates, true)
  service.stop()
})
