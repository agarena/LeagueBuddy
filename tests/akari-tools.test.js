'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const {
  HONOR_TYPE,
  normalizeHonorBallot,
  honorKey,
  normalizeEogMembers,
  pickHonorCandidates,
  buildHonorPlan,
} = require('../core/in-game/honor')
const {
  RECONNECT_DELAY_MS,
  reconnectDecision,
  preEndMissionDecision,
} = require('../core/in-game/lobby-automation')
const { normalizeSettings } = require('../core/app-settings')
const { planAction, CHAMP_SELECT_QUIT_PATH } = require('../core/client/room')
const { createInGameService } = require('../electron/in-game-service')

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('自动点赞：归一化投票、过滤机器人、按房间内己方→其他己方→对手顺序选人', () => {
  const ballot = normalizeHonorBallot({
    gameId: 123456,
    eligibleAllies: [
      { puuid: 'a1', botPlayer: false },
      { puuid: 'bot', botPlayer: true },
      { puuid: 'a2' },
      { puuid: 'a3' },
    ],
    eligibleOpponents: [{ puuid: 'o1' }, { puuid: 'o2', botPlayer: true }],
    votePool: { votes: 2 },
  })
  assert.deepEqual(ballot, { gameId: '123456', allies: ['a1', 'a2', 'a3'], opponents: ['o1'], votes: 2 })
  assert.equal(normalizeHonorBallot(null), null)
  assert.equal(normalizeHonorBallot({ eligibleAllies: [] }), null)
  assert.ok(honorKey(ballot).includes('123456'))

  assert.deepEqual(normalizeEogMembers({ eogPlayers: ['a1'], leftPlayers: ['a2'], readyPlayers: ['a1', 'a3'] }), ['a1', 'a2', 'a3'])
  assert.deepEqual(normalizeEogMembers(null), [])

  // 房间内有 a2：先选房间内己方，再用剩余票从非房间己方里选
  const rng = () => 0
  const picked = pickHonorCandidates({ ballot, lobbyMembers: ['a2'], rng })
  assert.equal(picked[0], 'a2')
  assert.equal(picked.length, 2)
  assert.ok(['a1', 'a3'].includes(picked[1]))

  // 票多于房间内己方：房间内全部 + 其他己方
  const more = { ...ballot, votes: 3 }
  const pickedMore = pickHonorCandidates({ ballot: more, lobbyMembers: ['a2'], rng })
  assert.equal(pickedMore.length, 3)
  assert.ok(pickedMore.includes('a2'))
  assert.ok(pickedMore.includes('a1') && pickedMore.includes('a3'))

  // 己方票用不完才轮到对手
  const manyVotes = { ...ballot, votes: 5 }
  const pickedAll = pickHonorCandidates({ ballot: manyVotes, lobbyMembers: [], rng })
  assert.deepEqual([...pickedAll].sort(), ['a1', 'a2', 'a3', 'o1'])
  // 票为 0 不选人
  assert.deepEqual(pickHonorCandidates({ ballot: { ...ballot, votes: 0 } }), [])

  const plan = buildHonorPlan({ ballot, lobbyMembers: ['a2'], rng })
  assert.equal(plan.honorType, HONOR_TYPE)
  assert.equal(plan.requests.length, 2)
  assert.equal(plan.requests[0].path, '/lol-honor/v1/honor')
  assert.deepEqual(plan.requests[0].body, { honorType: 'HEART', recipientPuuid: picked[0] })
})

test('断线重连与任务庆祝跳过：开关、阶段与去重', () => {
  const on = { automation: { autoReconnect: true } }
  const off = { automation: { autoReconnect: false } }
  assert.equal(RECONNECT_DELAY_MS, 10000)
  assert.equal(reconnectDecision({ phase: 'Reconnect', settings: off }), null)
  assert.equal(reconnectDecision({ phase: 'InProgress', settings: on }), null)
  assert.deepEqual(reconnectDecision({ phase: 'Reconnect', settings: on }), { action: 'reconnect', delayMs: 10000, key: 'reconnect' })
  assert.equal(reconnectDecision({ phase: 'Reconnect', settings: on, handledKey: 'reconnect' }), null)

  assert.equal(preEndMissionDecision({ seq: null }), null)
  assert.equal(preEndMissionDecision({ seq: { name: 'other-event', id: 1 } }), null)
  const decision = preEndMissionDecision({ seq: { name: 'missions-celebration', id: 7 } })
  assert.equal(decision.action, 'complete-mission')
  assert.equal(decision.name, 'missions-celebration')
  assert.equal(preEndMissionDecision({ seq: { name: 'missions-celebration', id: 7 }, handledKey: decision.key }), null)
  assert.ok(preEndMissionDecision({ seq: { name: 'missions-celebration', id: 8 }, handledKey: decision.key }))
})

test('设置规范化：自动点赞与断线重连默认关闭且可开启', () => {
  const def = normalizeSettings({})
  assert.equal(def.automation.autoHonor, false)
  assert.equal(def.automation.autoReconnect, false)
  const on = normalizeSettings({ automation: { autoHonor: true, autoReconnect: true } })
  assert.equal(on.automation.autoHonor, true)
  assert.equal(on.automation.autoReconnect, true)
  assert.equal(on.automation.autoReturnToLobby, false)
})

test('进行时工具：选人退出优先走 session/quit，并保留 dodge / quitV2 兜底', () => {
  const quit = { method: 'POST', path: CHAMP_SELECT_QUIT_PATH, body: { data: ['', 'teambuilder-draft', 'quitV2', ''] } }
  const dodge = planAction({ type: 'champSelect:dodge' })
  const exit = planAction({ type: 'champSelect:exit' })
  assert.deepEqual(dodge, exit)
  assert.equal(dodge.requests[0].method, 'POST')
  assert.equal(dodge.requests[0].path, '/lol-lobby-team-builder/champ-select/v1/session/quit')
  assert.equal(dodge.requests[0].alternates[0].path, '/lol-gameflow/v1/session/dodge')
  assert.equal(dodge.requests[0].alternates[0].body.phase, 'ChampSelect')
  assert.equal(dodge.requests[0].alternates[1].method, quit.method)
  assert.equal(dodge.requests[0].alternates[1].path, quit.path)
  assert.deepEqual(dodge.requests[0].alternates[1].body, quit.body)
  assert.ok(exit.requests[0].alternates[1].path.includes('+'))
  assert.ok(CHAMP_SELECT_QUIT_PATH.startsWith('/lol-login/v1/session/invoke?'))
  assert.ok(CHAMP_SELECT_QUIT_PATH.includes('destination=lcdsServiceProxy'))
  assert.ok(CHAMP_SELECT_QUIT_PATH.includes('method=call'))
  assert.ok(decodeURIComponent(CHAMP_SELECT_QUIT_PATH).includes('"teambuilder-draft"'))
  assert.ok(decodeURIComponent(CHAMP_SELECT_QUIT_PATH).includes('"quitV2"'))
  assert.deepEqual(planAction({ type: 'playAgain' }).requests, [{ method: 'POST', path: '/lol-lobby/v2/play-again' }])
  assert.deepEqual(planAction({ type: 'lobby:leave' }).requests, [{ method: 'DELETE', path: '/lol-lobby/v2/lobby' }])
})

function buildService({ automation, request, extra = {} }) {
  const settings = {
    defaultLoadCount: 50,
    champSelect: { overlayEnabled: true, floatExpanded: false, showTeammates: true, showEnemies: true, showSide: true, showItems: true, showCommonChampions: true, inGameCapsule: true, suggestButton: true },
    automation,
    autoPickBan: { enabled: false, mode: 'just-show', picks: {}, bans: [] },
  }
  const settingsStore = { get: () => settings, save: () => settings }
  return createInGameService({
    dataDir: null,
    request,
    discover: async () => ({ port: 1, token: 't', summoner: { puuid: 'self' } }),
    settingsStore,
    broadcast: () => {},
    chatService: null,
    fetchLiveGameData: async () => null,
    loadTeammateStore: async () => ({ store: { games: {}, participants: {} } }),
    watch: { start() {}, stop() {}, setPhase() {} },
    now: () => 1000000,
    ...extra,
  })
}

test('主进程接入：结算页自动点赞只投一次，并在返回房间前处理', async () => {
  const calls = []
  const ballot = {
    gameId: 888,
    eligibleAllies: [{ puuid: 'ally-1' }, { puuid: 'ally-2' }, { puuid: 'bot', botPlayer: true }],
    eligibleOpponents: [{ puuid: 'opp-1' }],
    votePool: { votes: 2 },
  }
  const request = async (_conn, apiPath, options = {}) => {
    calls.push({ apiPath, method: options.method || 'GET', body: options.body })
    if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: 'EndOfGame' }
    if (apiPath === '/lol-honor-v2/v1/ballot/') return { status: 200, json: ballot }
    if (apiPath === '/lol-lobby/v2/party/eog-status') return { status: 200, json: { eogPlayers: ['ally-2'] } }
    if (apiPath === '/lol-honor/v1/honor') return { status: 200, json: {} }
    if (apiPath === '/lol-honor/v1/ballot') return { status: 200, json: {} }
    if (apiPath === '/lol-gameflow/v1/session') return { status: 200, json: { gameData: { gameId: 888 } } }
    return { status: 404, json: null }
  }
  const service = buildService({
    automation: { autoAccept: false, autoStartMatchmaking: false, autoReturnToLobby: false, autoHonor: true, autoReconnect: false },
    request,
  })
  service.start()
  await delay(50)
  const honors = calls.filter((c) => c.apiPath === '/lol-honor/v1/honor')
  assert.equal(honors.length, 2)
  assert.equal(honors[0].body.recipientPuuid, 'ally-2', '优先房间内的己方')
  assert.equal(honors[0].body.honorType, 'HEART')
  assert.ok(calls.some((c) => c.apiPath === '/lol-honor/v1/ballot' && c.method === 'POST'))
  await service.tick()
  assert.equal(calls.filter((c) => c.apiPath === '/lol-honor/v1/honor').length, 2, '同一张票不重复点赞')
  service.stop()
})

test('主进程接入：PreEndOfGame 跳过任务庆祝只发一次', async () => {
  const calls = []
  const request = async (_conn, apiPath, options = {}) => {
    calls.push({ apiPath, method: options.method || 'GET' })
    if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: 'PreEndOfGame' }
    if (apiPath === '/lol-pre-end-of-game/v1/currentSequenceEvent') return { status: 200, json: { name: 'missions-celebration', id: 42 } }
    if (apiPath === '/lol-pre-end-of-game/v1/complete/missions-celebration') return { status: 200, json: {} }
    if (apiPath === '/lol-gameflow/v1/session') return { status: 200, json: { gameData: { gameId: 901 } } }
    return { status: 404, json: null }
  }
  const service = buildService({
    automation: { autoAccept: false, autoStartMatchmaking: false, autoReturnToLobby: true, autoHonor: false, autoReconnect: false },
    request,
  })
  service.start()
  await delay(50)
  const complete = () => calls.filter((c) => c.apiPath === '/lol-pre-end-of-game/v1/complete/missions-celebration' && c.method === 'POST')
  assert.equal(complete().length, 1)
  await service.tick()
  assert.equal(complete().length, 1)
  service.stop()
})


test('主进程接入：Reconnect 阶段延迟后自动请求重连', async () => {
  const calls = []
  let phase = 'Reconnect'
  const request = async (_conn, apiPath, options = {}) => {
    calls.push({ apiPath, method: options.method || 'GET' })
    if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: phase }
    if (apiPath === '/lol-gameflow/v1/reconnect') return { status: 200, json: {} }
    return { status: 404, json: null }
  }
  const service = buildService({
    automation: { autoAccept: false, autoStartMatchmaking: false, autoReturnToLobby: false, autoHonor: false, autoReconnect: true },
    request,
    extra: { reconnectDelayMs: 20 },
  })
  service.start()
  await delay(250)
  assert.equal(calls.filter((c) => c.apiPath === '/lol-gameflow/v1/reconnect' && c.method === 'POST').length, 1)
  await service.tick()
  await delay(60)
  assert.equal(calls.filter((c) => c.apiPath === '/lol-gameflow/v1/reconnect').length, 1, '同一次 Reconnect 不重复请求')
  service.stop()
})
