'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const modeStore = require('../core/matches/mode-store')
const modeAnalysis = require('../core/matches/mode-analysis')
const { teammatesView } = require('../core/matches/teammate-sync')
const live = require('../core/matches/live')
const { createPhaseTracker, createAutoRefreshController } = require('../core/matches/auto-refresh')
const { createLiveBridge, SUBSCRIPTIONS } = require('../core/matches/live-bridge')

const SELF = 'self-puuid-0001'

function makeGame(gameId, queueId, gameMode, creation, { win = true, championId = 103, teammate = 'mate-0001' } = {}) {
  return {
    game: {
      gameId,
      queueId,
      gameMode,
      creation,
      durationSec: 1800,
      kind: 'matched',
      isRanked: queueId === 420 || queueId === 440,
      isCherrySubteam: false
    },
    participants: [
      { puuid: SELF, teamId: 100, championId, kills: 5, deaths: 2, assists: 7, win, result: win ? 'win' : 'loss' },
      { puuid: teammate, teamId: 100, gameName: '队友甲', tagLine: '0001', championId: 12, kills: 1, deaths: 4, assists: 9, win, result: win ? 'win' : 'loss' },
      { puuid: 'enemy-0001', teamId: 200, championId: 22, kills: 3, deaths: 5, assists: 1, win: !win, result: win ? 'loss' : 'win' }
    ]
  }
}

function makeModeStores() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lb-modes-all-'))
  const specs = {
    normal: [
      makeGame(1, 430, 'CLASSIC', 1000),
      makeGame(11, 430, 'CLASSIC', 1100),
      makeGame(12, 430, 'CLASSIC', 1200),
      makeGame(13, 430, 'CLASSIC', 1300),
      makeGame(14, 430, 'CLASSIC', 1400)
    ],
    solo: [makeGame(2, 420, 'CLASSIC', 4000, { win: false })],
    flex: [],
    aram: [makeGame(3, 450, 'ARAM', 3000)]
  }
  for (const [mode, items] of Object.entries(specs)) {
    const store = modeStore.createEmptyModeStore({ puuid: SELF, serverId: 'TENCENT', mode })
    modeStore.upsertModeGames(store, items)
    modeStore.updateModeMeta(store, { source: 'test', exhausted: true })
    store.syncedAt = items.length ? 5000 : 0
    modeStore.saveModeStore(store, { dataDir: dir })
  }
  return dir
}

test('模式“全部”合并四个模式库：统计、窗口、对局列表、队友视图', () => {
  const dataDir = makeModeStores()
  const stats = modeAnalysis.computeAllModeStatsData({ dataDir, puuid: SELF, count: 1000, now: 10000 })
  assert.equal(stats.mode, 'all')
  assert.equal(stats.summary.games, 7)
  assert.equal(stats.summary.wins, 6)
  assert.equal(stats.window.mode, 'all')
  assert.equal(stats.window.count, 7)
  assert.equal(stats.window.limit, 1000)
  assert.equal(stats.window.modes.solo, 1)
  assert.equal(stats.window.modes.normal, 5)
  assert.deepEqual(stats.modeOrder.length, 4)

  const list = modeAnalysis.listAllModeGamesData({ dataDir, puuid: SELF, count: 1000 })
  assert.equal(list.mode, 'all')
  assert.deepEqual(list.games.map((game) => game.gameId), [2, 3, 14, 13, 12, 11, 1])

  const limited = modeAnalysis.computeAllModeStatsData({ dataDir, puuid: SELF, count: 2, now: 10000 })
  assert.equal(limited.summary.games, 2)
  assert.equal(limited.window.count, 2)
  assert.equal(limited.window.capped, true)

  const view = teammatesView({ dataDir, puuid: SELF, mode: 'all', friendPuuids: ['mate-0001'] })
  assert.equal(view.mode, 'all')
  assert.equal(view.window.mode, 'all')
  assert.ok(view.teammates.some((row) => row.puuid === 'mate-0001' && row.duoGames === 7), '全部模式合并各模式同队场次')
  fs.rmSync(dataDir, { recursive: true, force: true })
})

test('选人阶段阵容：我方/敌方分组、隐藏对手与自检标记', () => {
  const session = {
    localPlayerCellId: 1,
    gameConfig: { queueId: 420 },
    myTeam: [
      { cellId: 1, team: 1, puuid: SELF, championId: 103, assignedPosition: 'middle', spell1Id: 4, spell2Id: 14 },
      { cellId: 2, team: 1, puuid: 'ally-2', championPickIntent: 12, assignedPosition: 'top', isAutofilled: true }
    ],
    theirTeam: [
      { cellId: 6, team: 2, puuid: '00000000-0000-0000-0000-000000000000', obfuscatedPuuid: 'x', nameVisibilityType: 'HIDDEN', championId: 22 },
      { cellId: 7, team: 2, puuid: 'enemy-7', championId: 157, assignedPosition: 'bottom' }
    ]
  }
  const roster = live.buildChampSelectRoster(session, SELF, null)
  assert.equal(roster.stage, 'champ-select')
  assert.equal(roster.allyKey, 'TEAM-100')
  assert.equal(roster.gameInfo.queueId, 420)
  assert.equal(roster.teams.length, 2)
  assert.equal(roster.members.length, 4)
  const self = roster.members.find((member) => member.puuid === SELF)
  assert.equal(self.isSelf, true)
  assert.equal(self.championId, 103)
  assert.equal(self.position, 'MIDDLE')
  const pickIntent = roster.members.find((member) => member.puuid === 'ally-2')
  assert.equal(pickIntent.championId, 12)
  assert.equal(pickIntent.isAutofilled, true)
  const hidden = roster.members.find((member) => member.hidden)
  assert.equal(hidden.puuid, null)
  assert.equal(hidden.championId, 22)
  assert.equal(hidden.teamKey, 'TEAM-200')
})

test('对局中阵容：合并 playerChampionSelections 的双招与英雄，假 puuid 保留为电脑占位', () => {
  const session = {
    gameData: {
      gameId: 7788,
      gameMode: 'CLASSIC',
      queue: { id: 440, gameMode: 'CLASSIC' },
      playerChampionSelections: [
        { puuid: SELF, championId: 164, spell1Id: 4, spell2Id: 12 },
        { puuid: 'enemy-a', championId: 22, spell1Id: 7, spell2Id: 4 }
      ],
      teamOne: [
        { puuid: SELF, championId: 0, selectedPosition: 'middle' },
        { puuid: '00000000-0000-0000-0000-000000000000', championId: 0 }
      ],
      teamTwo: [{ puuid: 'enemy-a', selectedPosition: 'bottom' }]
    }
  }
  const roster = live.buildInGameRoster(session, SELF)
  assert.equal(roster.stage, 'in-game')
  assert.equal(roster.allyKey, 'TEAM-100')
  assert.equal(roster.gameInfo.gameId, 7788)
  assert.equal(roster.gameInfo.queueId, 440)
  assert.equal(roster.members.length, 3)
  const bot = roster.members.find((member) => member.isBot === true)
  assert.ok(bot, '自定义/人机局里的电脑玩家保留为占位成员')
  assert.equal(bot.puuid, null)
  assert.equal(bot.teamKey, 'TEAM-100')
  assert.ok(bot.botKey && bot.botKey.startsWith('bot:TEAM-100:'))
  const self = roster.members.find((member) => member.puuid === SELF)
  assert.equal(self.championId, 164)
  assert.equal(self.spell1Id, 4)
  assert.equal(self.spell2Id, 12)
  const enemy = roster.members.find((member) => member.puuid === 'enemy-a')
  assert.equal(enemy.teamKey, 'TEAM-200')
  assert.equal(enemy.championId, 22)
})

test('段位归一化：中文段位文本与未定级', () => {
  const ranked = live.normalizeRankedStats({
    queueMap: {
      RANKED_SOLO_5x5: { tier: 'PLATINUM', division: 'I', leaguePoints: 88 },
      RANKED_FLEX_SR: { tier: 'NONE', division: 'NA', leaguePoints: 0 }
    }
  })
  assert.equal(ranked.solo.label, '铂金 I')
  assert.equal(ranked.solo.text, '铂金 I 88')
  assert.equal(ranked.flex, null)
  assert.equal(live.normalizeRankedEntry({ tier: 'CHALLENGER', division: 'NA', leaguePoints: 1200 }).text, '王者 1200')
})

test('近期战绩汇总：胜率、KDA、常用英雄、当前英雄与分路', () => {
  const games = [
    { gameId: 1, creation: 100, championId: 103, position: 'MIDDLE', kills: 8, deaths: 2, assists: 6, win: true },
    { gameId: 2, creation: 200, championId: 103, position: 'MIDDLE', kills: 2, deaths: 4, assists: 3, win: false },
    { gameId: 3, creation: 300, championId: 12, position: 'TOP', kills: 1, deaths: 1, assists: 10, win: true }
  ]
  const summary = live.summarizeHistory(games, 103)
  assert.equal(summary.count, 3)
  assert.equal(summary.wins, 2)
  assert.equal(summary.winRate, 2 / 3)
  assert.equal(summary.avgKda, (11 + 19) / 7)
  assert.equal(summary.recent[0].gameId, 3, '近期对局按时间倒序')
  assert.equal(summary.champions[0].championId, 103)
  assert.equal(summary.champions[0].games, 2)
  assert.equal(summary.currentChampion.games, 2)
  assert.equal(summary.mainPosition, 'MIDDLE')
  const empty = live.summarizeHistory([], 103)
  assert.equal(empty.count, 0)
  assert.equal(empty.winRate, null)
  assert.equal(empty.currentChampion, null)
})

test('LCU 战绩列表归一化：兼容 participantIdentities 结构并按时间倒序', () => {
  const json = {
    games: {
      games: [
        {
          gameId: 22,
          gameCreation: 500,
          queueId: 420,
          gameMode: 'CLASSIC',
          gameDuration: 1900,
          participants: [
            { participantId: 1, championId: 103, stats: { kills: 3, deaths: 5, assists: 8, win: false } }
          ],
          participantIdentities: [{ participantId: 1, player: { puuid: SELF, teamId: 200 } }]
        },
        {
          gameId: 21,
          gameCreation: 100,
          queueId: 430,
          gameMode: 'CLASSIC',
          gameDuration: 1500,
          participants: [
            { participantId: 1, championId: 12, stats: { kills: 9, deaths: 1, assists: 4, win: true } }
          ],
          participantIdentities: [{ participantId: 1, player: { puuid: SELF, teamId: 100 } }]
        }
      ]
    }
  }
  const result = live.normalizeLcuMatchHistory(json, SELF)
  assert.equal(result.length, 2)
  assert.equal(result[0].gameId, 22)
  assert.equal(result[0].win, false)
  assert.equal(result[1].gameId, 21)
  assert.equal(result[1].championId, 12)
})

test('getLiveGame 选人阶段拼出双方玩家资料，并把选人阵容交接给对局中阶段', async () => {
  const caches = live.createCaches()
  const calls = []
  const conn = { port: 2999, summoner: { puuid: SELF } }
  const request = async (_conn, apiPath) => {
    calls.push(apiPath)
    if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: phase }
    if (apiPath === '/lol-champ-select/v1/session') return { status: 200, json: champSession }
    if (apiPath === '/lol-gameflow/v1/session') return { status: 200, json: phase === 'InProgress' ? { phase, gameData: { gameId: 99, queue: { id: 420, gameMode: 'CLASSIC' }, teamOne: [], teamTwo: [] } } : null }
    if (apiPath.startsWith('/lol-summoner/v2/summoners/puuid/')) {
      const puuid = decodeURIComponent(apiPath.split('/').pop())
      return { status: 200, json: { gameName: puuid === SELF ? '自己' : '队友甲', tagLine: '0001', summonerLevel: 200, profileIconId: 1 } }
    }
    if (apiPath.startsWith('/lol-ranked/v1/ranked-stats/')) {
      return { status: 200, json: { queueMap: { RANKED_SOLO_5x5: { tier: 'GOLD', division: 'II', leaguePoints: 40 } } } }
    }
    if (apiPath.startsWith('/lol-match-history/v1/products/lol/')) {
      const puuid = decodeURIComponent(apiPath.split('/')[5])
      return {
        status: 200,
        json: {
          games: {
            games: [{
              gameId: puuid === SELF ? 501 : 502,
              gameCreation: 9000,
              queueId: 420,
              gameMode: 'CLASSIC',
              gameDuration: 1800,
              participants: [{ participantId: 1, championId: 103, stats: { kills: 4, deaths: 2, assists: 6, win: true } }],
              participantIdentities: [{ participantId: 1, player: { puuid, teamId: 100 } }]
            }]
          }
        }
      }
    }
    return { status: 404, json: null }
  }
  let phase = 'ChampSelect'
  const champSession = {
    localPlayerCellId: 1,
    gameConfig: { queueId: 420 },
    myTeam: [
      { cellId: 1, team: 1, puuid: SELF, championId: 103, assignedPosition: 'middle' },
      { cellId: 2, team: 1, puuid: 'ally-2', championId: 12, assignedPosition: 'top' }
    ],
    theirTeam: []
  }
  const deps = {
    getConnection: async () => conn,
    request,
    createMatchContext: async () => { throw new Error('sgp unavailable') },
    now: () => 10000,
    caches
  }
  const result = await live.getLiveGame({}, deps)
  assert.equal(result.connected, true)
  assert.equal(result.stage, 'champ-select')
  assert.equal(result.teams.length, 1)
  assert.equal(result.teams[0].players.length, 2)
  const self = result.teams[0].players.find((player) => player.puuid === SELF)
  assert.equal(self.isSelf, true)
  assert.equal(self.displayName, '自己#0001')
  assert.equal(self.ranked.solo.text, '黄金 II 40')
  assert.equal(self.history.count, 1)
  assert.equal(self.history.winRate, 1)
  assert.equal(self.history.source, 'lcu')
  assert.equal(result.teams[0].summary.winRate, 1)

  phase = 'InProgress'
  const inGame = await live.getLiveGame({}, deps)
  assert.equal(inGame.stage, 'in-game')
  assert.equal(inGame.handoff, true, '对局刚开始 gameData 为空时沿用选人阵容')
  assert.equal(inGame.teams.length, 1)
  assert.equal(inGame.teams[0].players.length, 2)
})

test('getLiveGame 未连接时返回 disconnected 空态', async () => {
  const result = await live.getLiveGame({}, { getConnection: async () => null, now: () => 123 })
  assert.equal(result.connected, false)
  assert.equal(result.stage, 'disconnected')
  assert.deepEqual(result.teams, [])
})

test('getLiveGame 自定义/人机局：假 puuid 电脑玩家保留占位，十人齐全且不查资料', async () => {
  const caches = live.createCaches()
  const BOT_PUUID = '00000000-0000-0000-0000-000000000000'
  let summonerCalls = 0
  const conn = { port: 2999, summoner: { puuid: SELF } }
  const request = async (_conn, apiPath) => {
    if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: 'InProgress' }
    if (apiPath === '/lol-gameflow/v1/session') {
      return {
        status: 200,
        json: {
          gameData: {
            gameId: 8899,
            queue: { id: 3270, gameMode: 'CLASSIC' },
            playerChampionSelections: [
              { puuid: SELF, championId: 103, spell1Id: 4, spell2Id: 14 },
              { puuid: BOT_PUUID, championId: 86 }
            ],
            teamOne: [
              { puuid: SELF, cellId: 0, selectedPosition: 'middle' },
              ...Array.from({ length: 4 }, (_, i) => ({ puuid: BOT_PUUID, cellId: i + 1, championId: 10 + i, isBot: true }))
            ],
            teamTwo: Array.from({ length: 5 }, (_, i) => ({ puuid: BOT_PUUID, cellId: i, championId: 20 + i, isBot: true }))
          }
        }
      }
    }
    if (apiPath.startsWith('/lol-summoner/v2/summoners/puuid/')) {
      summonerCalls += 1
      return { status: 200, json: { gameName: '自己', tagLine: '0001', summonerLevel: 200, profileIconId: 1 } }
    }
    if (apiPath.startsWith('/lol-ranked/v1/ranked-stats/')) return { status: 404, json: null }
    if (apiPath.startsWith('/lol-match-history/v1/products/lol/')) return { status: 404, json: null }
    return { status: 404, json: null }
  }
  const deps = {
    getConnection: async () => conn,
    request,
    createMatchContext: async () => { throw new Error('sgp unavailable') },
    fetchLiveClientData: async () => null,
    now: () => 10000,
    caches
  }
  const result = await live.getLiveGame({}, deps)
  assert.equal(result.stage, 'in-game')
  assert.equal(result.players.length, 10, '自定义局十人（含电脑）都应保留')
  const bots = result.players.filter((player) => player.isBot === true)
  assert.equal(bots.length, 9)
  for (const bot of bots) {
    assert.equal(bot.puuid, null)
    assert.equal(bot.displayName, '电脑')
    assert.equal(bot.history, null)
    assert.ok(bot.botKey)
  }
  assert.equal(result.teams.length, 2)
  assert.equal(result.teams[0].players.length, 5)
  assert.equal(result.teams[1].players.length, 5)
  assert.equal(summonerCalls, 1, '电脑玩家不发起召唤师资料请求')
})

test('阶段跟踪：进入结算或回到大厅触发自动刷新，初始阶段和结算内部变化不触发', () => {
  const tracker = createPhaseTracker()
  assert.equal(tracker.push('Lobby').trigger, null)
  assert.equal(tracker.push('ChampSelect').trigger, null)
  assert.equal(tracker.push('InProgress').trigger, null)
  assert.equal(tracker.push('WaitingForStats').trigger, 'end-of-game')
  assert.equal(tracker.push('EndOfGame').trigger, null)
  assert.equal(tracker.push('Lobby').trigger, 'returned-after-end')
  assert.equal(tracker.push('Lobby').trigger, null)
  assert.equal(tracker.push('ChampSelect').trigger, null)
  assert.equal(tracker.push('InProgress').trigger, null)
  assert.equal(tracker.push('Lobby').trigger, 'returned-to-lobby')
})

test('自动刷新调度：去抖、冷却、同步忙跳过、失败后可在冷却外重试', async () => {
  const events = []
  const timers = []
  let nowValue = 1000
  let calls = 0
  let mode = 'ok'
  const controller = createAutoRefreshController({
    sync: async () => {
      calls += 1
      if (mode === 'busy') throw Object.assign(new Error('正在同步'), { code: 'SYNC_BUSY' })
      if (mode === 'error') throw Object.assign(new Error('网络失败'), { code: 'NET' })
      return { added: 1 }
    },
    emit: (payload) => events.push(payload),
    now: () => nowValue,
    debounceMs: 50,
    minIntervalMs: 1000,
    setTimeout: (fn) => { timers.push(fn); return timers.length },
    clearTimeout: () => {}
  })
  controller.handlePhase('InProgress')
  controller.handlePhase('EndOfGame')
  assert.equal(timers.length, 1, '结算阶段只安排一次去抖同步')
  controller.handlePhase('EndOfGame')
  assert.equal(timers.length, 1, '重复安排被去抖合并')
  await timers.shift()()
  assert.equal(calls, 1)
  assert.equal(events.at(-1).stage, 'auto-sync-done')
  assert.equal(controller.lastSyncAt, 1000)

  controller.handlePhase('Lobby')
  assert.equal(timers.length, 1)
  await timers.shift()()
  assert.equal(calls, 1, '冷却期内不重复同步')
  assert.equal(events.at(-1).stage, 'auto-sync-skip')
  assert.equal(events.at(-1).skipReason, 'cooldown')

  nowValue = 5000
  mode = 'busy'
  controller.handlePhase('InProgress')
  controller.handlePhase('Lobby')
  await timers.shift()()
  assert.equal(events.at(-1).stage, 'auto-sync-skip')
  assert.equal(events.at(-1).skipReason, 'busy')

  mode = 'error'
  controller.handlePhase('InProgress')
  controller.handlePhase('Lobby')
  await timers.shift()()
  assert.equal(events.at(-1).stage, 'auto-sync-error')
  assert.equal(controller.lastSyncAt, 1000, '失败不刷新冷却起点')
})

function makeFakeSocket() {
  const handlers = new Map()
  return {
    sent: [],
    closed: false,
    on(name, fn) {
      if (!handlers.has(name)) handlers.set(name, [])
      handlers.get(name).push(fn)
      return this
    },
    send(data) { this.sent.push(data) },
    close() { this.closed = true },
    emit(name, ...args) {
      for (const fn of handlers.get(name) || []) fn(...args)
    }
  }
}

test('LCU 事件桥：建立连接后订阅事件并转发阶段/选人/大厅通知', async () => {
  const ws = makeFakeSocket()
  const emitted = []
  const bridge = createLiveBridge({
    discover: async () => ({ port: 1, token: 't' }),
    sync: async () => ({ added: 0 }),
    emit: (channel, payload) => emitted.push({ channel, payload }),
    request: async () => ({ status: 200, json: 'Lobby' }),
    createSocket: () => ws,
    debounceMs: 0,
    timers: {
      setTimeout: () => 1,
      clearTimeout: () => {}
    },
    now: () => 100
  })
  bridge.start()
  await new Promise((resolve) => setTimeout(resolve, 10))
  ws.emit('open')
  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.equal(ws.sent.length, SUBSCRIPTIONS.length)
  assert.deepEqual(JSON.parse(ws.sent[0]), [5, 'OnJsonApiEvent_lol-gameflow_v1_gameflow-phase'])
  assert.equal(bridge.phase, 'Lobby')
  assert.ok(emitted.some((item) => item.channel === 'matches:live:event' && item.payload.type === 'connected'))

  ws.emit('message', Buffer.from(JSON.stringify([8, 'OnJsonApiEvent', { uri: '/lol-champ-select/v1/session', data: {} }])))
  ws.emit('message', Buffer.from(JSON.stringify([8, 'OnJsonApiEvent', { uri: '/lol-gameflow/v1/gameflow-phase', data: 'ChampSelect' }])))
  ws.emit('message', Buffer.from(JSON.stringify([8, 'OnJsonApiEvent', { uri: '/lol-gameflow/v1/gameflow-phase', data: 'InProgress' }])))
  ws.emit('message', Buffer.from(JSON.stringify([8, 'OnJsonApiEvent', { uri: '/lol-gameflow/v1/gameflow-phase', data: 'EndOfGame' }])))
  assert.equal(bridge.phase, 'EndOfGame')
  assert.ok(emitted.some((item) => item.payload && item.payload.type === 'champ-select'))
  bridge.stop()
  assert.equal(ws.closed, true)
})
