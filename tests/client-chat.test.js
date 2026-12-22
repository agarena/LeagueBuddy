'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { createClientService } = require('../electron/client-service')

// 选人阶段的队伍聊天：主进程在轮询里读取消息与房间成员，整理后随状态下发；chat:send 经客户端发到同一个会话。
function makeFixture(session) {
  let now = 100000
  const calls = []
  const messages = [
    { id: 'm1', body: '我打下', fromSummonerId: 101, type: 'chat', timestamp: 1 },
    { id: 'm2', body: '中单给我', fromSummonerId: 100, type: 'chat', timestamp: 2 },
  ]
  const request = async (_conn, apiPath, opts = {}) => {
    const method = opts.method || 'GET'
    calls.push(`${method} ${apiPath}${opts.body ? ' ' + JSON.stringify(opts.body) : ''}`)
    if (apiPath === '/lol-summoner/v1/current-summoner') return { status: 200, json: { summonerId: 100, puuid: 'p-self', gameName: '晚风不渡', tagLine: '0520', summonerLevel: 326, profileIconId: 7 } }
    if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: 'ChampSelect' }
    if (apiPath === '/lol-gameflow/v1/session') return { status: 200, json: { phase: 'ChampSelect', gameData: { queue: { id: 420 }, gameMode: 'CLASSIC' } } }
    if (apiPath === '/lol-lobby/v2/lobby') return { status: 200, json: { lobbyId: 'l1', gameConfig: { queueId: 420, maxLobbySize: 5 }, localMember: { summonerId: 100, puuid: 'p-self', gameName: '晚风不渡', tagLine: '0520' }, members: [] } }
    if (apiPath === '/lol-champ-select/v1/session') return { status: 200, json: session }
    if (apiPath === '/lol-chat/v1/conversations') return { status: 200, json: [{ id: 'champ-select|fallback', type: 'championSelect' }, { id: 'c-lobby', type: 'customGame' }] }
    const room = /^\/lol-chat\/v1\/conversations\/([^/]+)\/(messages|participants)$/.exec(apiPath)
    if (room) {
      if (room[2] === 'messages') {
        if (method === 'POST') { messages.push({ id: 'm' + (messages.length + 1), ...opts.body }); return { status: 201, json: {} } }
        return { status: 200, json: messages }
      }
      return { status: 200, json: [{ summonerId: 101, summonerName: '折月', icon: 5 }, { summonerId: 100, summonerName: '晚风不渡', icon: 7 }] }
    }
    return { status: 404, json: null }
  }
  const service = createClientService({ request, discover: async () => ({ port: 1, token: 't' }), broadcast: () => {}, now: () => now, watch: false })
  return { service, calls, messages, advance: (ms) => { now += ms } }
}

const SESSION = {
  localPlayerCellId: 2,
  queueId: 420,
  myTeam: [
    { cellId: 2, team: 1, championId: 0, puuid: 'p-self', summonerId: 100, assignedPosition: 'MIDDLE', championPickIntent: 84 },
    { cellId: 1, team: 1, championId: 0, puuid: 'p-top', summonerId: 101, assignedPosition: 'TOP' },
  ],
  theirTeam: [{ cellId: 6, team: 2, championId: 0, puuid: '', summonerId: 106, assignedPosition: 'TOP' }],
  actions: [[{ id: 13, actorCellId: 2, type: 'pick', championId: 0, completed: false, isInProgress: true }]],
  timer: { phase: 'BAN_PICK', adjustedTimeLeftInPhase: 20000, totalTimeInPhase: 30000, isInfinite: false },
  bans: { myTeamBans: [], theirTeamBans: [] },
}

test('client-service：选人阶段下发队伍聊天，chat:send 发到同一个会话', async () => {
  const { service, calls } = makeFixture({ ...SESSION, chatRoomName: 'champ-1' })
  service.start()
  await service.tick()
  let st = service.getState()
  assert.equal(st.stage, 'bp')
  assert.equal(st.champSelect.chatRoom, 'champ-1')
  assert.equal(Array.isArray(st.chat), true, '状态里带 chat')
  assert.equal(st.chat.length, 2)
  assert.equal(st.chat[0].fromName, '折月')
  assert.equal(st.chat[0].isSelf, false)
  assert.equal(st.chat[1].fromName, '晚风不渡')
  assert.equal(st.chat[1].isSelf, true)
  assert.ok(calls.includes('GET /lol-chat/v1/conversations/champ-1/messages'))
  assert.ok(calls.includes('GET /lol-chat/v1/conversations/champ-1/participants'))
  assert.equal(calls.includes('GET /lol-chat/v1/conversations'), false, '会话里带了房间名时不用再找会话')

  const res = await service.runAction({ type: 'chat:send', text: ' 稳住 ' })
  assert.equal(res.ok, true)
  const sent = calls.find((c) => c.startsWith('POST /lol-chat/v1/conversations/champ-1/messages'))
  assert.ok(sent, '消息发到选人聊天会话')
  assert.ok(sent.includes('"body":"稳住"'))
  assert.ok(sent.includes('"fromSummonerId":100'))
  assert.ok(sent.includes('"type":"chat"'))

  // 成员表 60 秒内不重复读取；消息每轮都读
  const before = calls.filter((c) => c.endsWith('/participants')).length
  await service.tick()
  assert.equal(calls.filter((c) => c.endsWith('/participants')).length, before)
  st = service.getState()
  assert.equal(st.chat.length, 3, '发出去的消息下一轮出现在聊天里')
  assert.equal(st.chat[2].body, '稳住')
  assert.equal(st.chat[2].isSelf, true)
  await service.stop()
})

test('client-service：选人会话里没带聊天房间时，从会话列表里找选人聊天', async () => {
  const { service, calls, advance } = makeFixture({ ...SESSION })
  service.start()
  await service.tick()
  const st = service.getState()
  assert.equal(st.champSelect.chatRoom, 'champ-select|fallback')
  assert.ok(calls.includes('GET /lol-chat/v1/conversations'))
  assert.ok(calls.includes('GET /lol-chat/v1/conversations/champ-select|fallback/messages'))
  assert.equal(st.chat.length, 2)
  assert.equal(st.chat[0].fromName, '折月')
  // 5 秒内不重复找会话
  const probes = calls.filter((c) => c === 'GET /lol-chat/v1/conversations').length
  await service.tick()
  assert.equal(calls.filter((c) => c === 'GET /lol-chat/v1/conversations').length, probes)
  advance(6 * 1000)
  await service.tick()
  assert.equal(calls.filter((c) => c === 'GET /lol-chat/v1/conversations').length, probes + 1)
  const res = await service.runAction({ type: 'chat:send', text: 'hi' })
  assert.equal(res.ok, true)
  assert.ok(calls.some((c) => c.startsWith('POST /lol-chat/v1/conversations/champ-select|fallback/messages')))
  await service.stop()
})

test('client-service：不在选人阶段时 chat:send 明确失败', async () => {
  const { service } = makeFixture({ ...SESSION, chatRoomName: 'champ-1' })
  service.start()
  // 未连接 / 没进入选人前，服务端不会补出聊天房间
  const empty = require('../core/client/room').planAction({ type: 'chat:send', text: 'hi' })
  assert.equal(empty.error, '当前没有可发言的聊天房间')
  await service.stop()
})
