'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const {
  QUEUES,
  queueByKey,
  queueById,
  stageForPhase,
  normalizeLobby,
  normalizeFriends,
  normalizeReadyCheck,
  normalizeSearch,
  buildChampSelectView,
  planAction,
  CHAMP_SELECT_SESSION_QUIT_PATH,
  CHAMP_SELECT_QUIT_PATH,
  autoCreatePlanForLastGame,
  botFillPlan,
  setCustomQueues,
} = require('../core/client/room')
const { createClientService } = require('../electron/client-service')

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('客户端页面：排队模式表与阶段映射', () => {
  assert.equal(QUEUES.map((q) => q.queueId).join(','), '430,480,420,440,4310,450,2400,1750,1090,1100,4320,0')
  assert.equal(queueByKey('flex').name, '排位赛 灵活排位')
  assert.equal(queueByKey('classic').name, '经典模式 5v5')
  assert.equal(queueById(450).name, '极地大乱斗')
  assert.equal(queueById(9999), null)
  assert.equal(stageForPhase('Lobby'), 'lobby')
  assert.equal(stageForPhase('Matchmaking'), 'searching')
  assert.equal(stageForPhase('ReadyCheck'), 'found')
  assert.equal(stageForPhase('ChampSelect'), 'bp')
  assert.equal(stageForPhase('InProgress'), 'ingame')
  assert.equal(stageForPhase('WaitingForStats'), 'result')
  assert.equal(stageForPhase('EndOfGame'), 'result')
  assert.equal(stageForPhase('None'), 'lobby')
  assert.equal(stageForPhase(''), 'lobby')
})

test('模式目录：抓取客户端全部可见队列并按玩家对战 / 人机 / 训练分组', () => {
  const { resetQueueCatalog, setQueueCatalog, getQueueCatalog, buildQueueCatalog, MODE_GROUPS, QUEUE_CATEGORIES, CUSTOM_PRESETS, normalizeCustomGames, planAction } = require('../core/client/room')
  assert.deepEqual(QUEUE_CATEGORIES.map((c) => c.key), ['pvp', 'ai', 'training', 'custom'])
  assert.deepEqual(MODE_GROUPS.filter((g) => g.category === 'pvp').map((g) => g.key), ['sr', 'classic', 'aram', 'arena', 'tft', 'other'])
  assert.ok(MODE_GROUPS.some((g) => g.key === 'ai-sr' && g.category === 'ai'))
  const raw = [
    { id: 430, gameMode: 'CLASSIC', mapId: 11, queueAvailability: 'Available', gameSelectCategory: 'kPvP', gameSelectModeGroup: 'kSummonersRift', isVisible: true, name: '自选模式', allowablePremadeSizes: [1, 2, 3, 4, 5] },
    { id: 480, gameMode: 'CLASSIC', mapId: 11, queueAvailability: 'Available', gameSelectCategory: 'kPvP', gameSelectModeGroup: 'kSummonersRift', isVisible: true, name: '快速模式', allowablePremadeSizes: [1, 2, 3, 4, 5] },
    { id: 420, gameMode: 'CLASSIC', mapId: 11, queueAvailability: 'Available', gameSelectCategory: 'kPvP', gameSelectModeGroup: 'kSummonersRift', isVisible: true, name: '排位赛 单排/双排', allowablePremadeSizes: [1, 2] },
    { id: 440, gameMode: 'CLASSIC', mapId: 11, queueAvailability: 'Available', gameSelectCategory: 'kPvP', gameSelectModeGroup: 'kSummonersRift', isVisible: true, name: '排位赛 灵活排位', allowablePremadeSizes: [1, 2, 3, 5] },
    { id: 4310, gameMode: 'CLASSIC', mapId: 11, queueAvailability: 'Available', gameSelectCategory: 'kPvP', gameSelectModeGroup: 'kJade', isVisible: true, name: '', description: '经典模式 5v5' },
    { id: 450, gameMode: 'ARAM', mapId: 12, queueAvailability: 'Available', gameSelectCategory: 'kPvP', gameSelectModeGroup: 'kARAM', isVisible: true, name: '极地大乱斗' },
    { id: 2400, gameMode: 'ARAM', mapId: 12, queueAvailability: 'Available', gameSelectCategory: 'kPvP', gameSelectModeGroup: 'kARAM', isVisible: true, name: '海克斯大乱斗' },
    { id: 1750, gameMode: 'CHERRY', mapId: 30, queueAvailability: 'Available', gameSelectCategory: 'kPvP', gameSelectModeGroup: 'kAlternativeLeagueGameModes', isVisible: true, name: '斗魂竞技场 3x6' },
    { id: 1090, gameMode: 'TFT', mapId: 22, queueAvailability: 'Available', gameSelectCategory: 'kPvP', gameSelectModeGroup: 'kTeamfightTactics', isVisible: true, name: '云顶之弈 匹配' },
    { id: 1160, gameMode: 'TFT', mapId: 22, queueAvailability: 'Available', gameSelectCategory: 'kPvP', gameSelectModeGroup: 'kTeamfightTactics', isVisible: true, name: '双人作战' },
    { id: 870, gameMode: 'CLASSIC', mapId: 11, queueAvailability: 'Available', gameSelectCategory: 'kVersusAI', gameSelectModeGroup: 'kSummonersRift', isVisible: true, name: '入门级' },
    { id: 4320, gameMode: 'CLASSIC', mapId: 11, queueAvailability: 'Available', gameSelectCategory: 'kVersusAI', gameSelectModeGroup: 'kJade', isVisible: true, name: 'Jade', description: '经典模式 人机对战' },
    { id: 2000, gameMode: 'TUTORIAL', mapId: 11, queueAvailability: 'Available', gameSelectCategory: 'kPvP', gameSelectModeGroup: 'kAlternativeLeagueGameModes', isVisible: true, name: '新手教程' },
    { id: 490, gameMode: 'CLASSIC', mapId: 11, queueAvailability: 'PlatformDisabled', gameSelectCategory: 'kPvP', gameSelectModeGroup: 'kSummonersRift', isVisible: true, name: '快速匹配' },
    { id: 999, gameMode: 'CLASSIC', mapId: 11, queueAvailability: 'Available', gameSelectCategory: 'kPvP', gameSelectModeGroup: 'kSummonersRift', isVisible: false, name: '隐藏队列' },
    { id: 998, gameMode: 'CLASSIC', mapId: 11, queueAvailability: 'Available', gameSelectCategory: 'kCustom', gameSelectModeGroup: 'kSummonersRift', isVisible: true, name: '自定义' },
  ]
  const catalog = buildQueueCatalog(raw)
  const ids = catalog.map((q) => q.queueId)
  for (const id of [430, 480, 420, 440, 4310, 450, 2400, 1750, 1090, 1160, 870, 4320, 2000, 490]) {
    assert.ok(ids.includes(id), `missing queue ${id}`)
  }
  assert.equal(ids.includes(999), false, '隐藏队列不展示')
  assert.equal(ids.includes(998), false, '自定义队列不混入匹配列表')
  const classic = catalog.find((q) => q.queueId === 4310)
  assert.equal(classic.category, 'pvp')
  assert.equal(classic.group, 'classic')
  assert.equal(classic.name, '经典模式 5v5')
  const arena = catalog.find((q) => q.queueId === 1750)
  assert.equal(arena.group, 'arena')
  assert.equal(arena.name, '斗魂竞技场 3x6')
  assert.equal(arena.buildable, false, '斗魂等特殊模式先标暂未支持，不提供建房')
  assert.equal(arena.unsupportedReason, '暂未支持')
  assert.equal(catalog.find((q) => q.queueId === 450).buildable, true, '大乱斗可以建房')
  assert.equal(catalog.find((q) => q.queueId === 420).buildable, true, '排位可以建房')
  assert.equal(catalog.find((q) => q.queueId === 1090).buildable, false, '云顶先标暂未支持')
  assert.equal(catalog.find((q) => q.queueId === 4310).buildable, false, '经典模式先标暂未支持')
  const duo = catalog.find((q) => q.queueId === 1160)
  assert.equal(duo.group, 'tft')
  assert.equal(duo.name, '双人作战')
  assert.equal(duo.curated, false)
  const bot = catalog.find((q) => q.queueId === 870)
  assert.equal(bot.category, 'ai')
  assert.equal(bot.group, 'ai-sr')
  assert.equal(bot.name, '入门级')
  const aiClassic = catalog.find((q) => q.queueId === 4320)
  assert.equal(aiClassic.category, 'ai')
  assert.equal(aiClassic.group, 'ai-classic')
  assert.equal(aiClassic.name, '经典模式 人机对战')
  const tutorial = catalog.find((q) => q.queueId === 2000)
  assert.equal(tutorial.category, 'training')
  assert.equal(catalog.find((q) => q.queueId === 490).available, false, '客户端标记不可用的队列置灰')
  assert.equal(catalog.find((q) => q.queueId === 420).maxParty, 2)
  const withoutTraining = buildQueueCatalog(raw.filter((q) => q.id !== 2000))
  const practice = withoutTraining.find((q) => q.key === 'practice')
  assert.equal(practice.category, 'training')
  assert.equal(practice.action, 'custom')
  assert.equal(practice.preset, 'practice')
  // 拿不到客户端队列时退回内置目录：常用模式 + 训练模式（训练不依赖客户端列表）
  const fallback = buildQueueCatalog([])
  assert.equal(fallback.filter((q) => q.category !== 'training').length, 11, '拿不到客户端队列时退回默认目录')
  assert.equal(fallback.find((q) => q.key === 'practice').category, 'training', '内置目录里也有训练模式')

  // queueCatalogFromClient 把来源一并返回：页面据此明示当前显示的是不是内置列表
  const { queueCatalogFromClient } = require('../core/client/room')
  const fromClient = queueCatalogFromClient(raw)
  assert.equal(fromClient.source, 'client')
  assert.equal(fromClient.rawCount, raw.length)
  assert.equal(fromClient.catalog.length, catalog.length)
  const emptyList = queueCatalogFromClient([])
  assert.equal(emptyList.source, 'fallback')
  assert.equal(emptyList.reason, '客户端返回的模式列表为空')
  assert.equal(emptyList.catalog.length, fallback.length)
  const filteredOut = queueCatalogFromClient([raw[raw.length - 2], raw[raw.length - 1]])
  assert.equal(filteredOut.source, 'fallback', '客户端列表里的条目全被过滤时同样算读不到')
  assert.equal(filteredOut.reason, '客户端列表里没有可用的模式')
  const onlyBot = queueCatalogFromClient([raw.find((q) => q.id === 870)])
  assert.equal(onlyBot.source, 'client')
  assert.deepEqual(onlyBot.catalog.map((q) => q.queueId), [870, 0], '客户端列表里没有训练项时补上训练模式')
  setQueueCatalog(catalog)
  assert.equal(getQueueCatalog().length, catalog.length)
  assert.equal(getQueueCatalog().find((q) => q.queueId === 430).name, '自选模式')
  resetQueueCatalog()
  assert.equal(getQueueCatalog().find((q) => q.queueId === 430).available, true)

  const replacePlan = planAction({ type: 'lobby:create', queueId: 430, replace: true })
  assert.equal(replacePlan.requests[0].method, 'DELETE')
  assert.equal(replacePlan.requests[0].optional, true)
  assert.deepEqual(replacePlan.requests[1], { method: 'POST', path: '/lol-lobby/v2/lobby', body: { queueId: 430 } })
  const { setCustomQueues, customQueuesFromClient } = require('../core/client/room')
  assert.match(planAction({ type: 'lobby:createCustom', preset: 'practice' }).error, /没有可用的自定义队列/, '没读到自定义队列时给出明确错误')
  const customQueues = customQueuesFromClient([
    { id: 3140, gameMode: 'PRACTICETOOL', mapId: 11, isCustom: true, queueAvailability: 'Available', name: '多人 训练模式 自定义' },
    { id: 3270, gameMode: 'KIWI', mapId: 12, isCustom: true, queueAvailability: 'Available', name: '海克斯大乱斗' },
    { id: 3130, gameMode: 'ARAM', mapId: 12, isCustom: true, queueAvailability: 'Available', name: '极地大乱斗' },
    { id: 3100, gameMode: 'CLASSIC', mapId: 11, isCustom: true, queueAvailability: 'PlatformDisabled', name: '已停用' },
    { id: 420, gameMode: 'CLASSIC', mapId: 11, isCustom: false, queueAvailability: 'Available', name: '排位' },
  ])
  assert.deepEqual(customQueues.map((q) => q.queueId), [3140, 3270, 3130], '只保留客户端启用的自定义队列')
  setCustomQueues(customQueues)
  const customPlan = planAction({ type: 'lobby:createCustom', preset: 'aram', name: '测试房间', password: '123' })
  const body = customPlan.requests[0].body
  assert.equal(body.isCustom, true)
  assert.equal(body.queueId, 3130, '建房请求体必须带客户端启用的自定义队列 id')
  assert.equal(body.customGameLobby.configuration.gameMode, 'ARAM')
  assert.equal(body.customGameLobby.configuration.mapId, 12)
  assert.equal(body.customGameLobby.configuration.spectatorPolicy, 'LobbyAllowed')
  assert.equal(body.customGameLobby.lobbyName, '测试房间')
  assert.equal(body.customGameLobby.lobbyPassword, '123')
  assert.equal(customPlan.requests[0].alternates.length, 3, '带备用请求体：观战策略/密码写法不同、或房间名被过滤时重试')
  assert.equal(customPlan.requests[0].alternates[0].method, 'POST')
  assert.equal(customPlan.requests[0].alternates[0].path, '/lol-lobby/v2/lobby')
  assert.equal(customPlan.requests[0].alternates[0].body.queueId, 3130, '备用请求体保持同一个自定义队列 id')
  assert.equal(customPlan.requests[0].alternates[0].body.customGameLobby.configuration.spectatorPolicy, 'AllAllowed')
  assert.notEqual(customPlan.requests[0].alternates[1].body.customGameLobby.lobbyName, '测试房间', '房间名被过滤时用安全名 + 随机短码兜底')
  assert.match(customPlan.requests[0].alternates[1].body.customGameLobby.lobbyName, /^嚎哭深渊[A-Z2-9]{4}$/)
  assert.equal(customPlan.requests[0].alternates[2].body.customGameLobby.configuration.spectatorPolicy, 'AllAllowed')
  const practicePlan = planAction({ type: 'lobby:createCustom', preset: 'practice', name: '训练模式' })
  assert.equal(practicePlan.requests[0].body.queueId, 3140, '训练模式用客户端的训练模式自定义队列 3140')
  assert.equal(practicePlan.requests[0].body.customGameLobby.configuration.gameMode, 'PRACTICETOOL')
  assert.equal(practicePlan.requests[0].body.customGameLobby.lobbyPassword, null, '没设密码时发 null')
  // 不跨模式回退：只有 KIWI 自定义队列时，极地大乱斗自定义给出明确错误，不会把模式换成 KIWI
  setCustomQueues([{ queueId: 3270, gameMode: 'KIWI', mapId: 12, name: '海克斯大乱斗' }])
  assert.match(planAction({ type: 'lobby:createCustom', preset: 'aram' }).error, /没有可用的自定义队列/)
  setCustomQueues(customQueues)
  const replaceCustom = planAction({ type: 'lobby:createCustom', preset: 'practice', replace: true })
  assert.equal(replaceCustom.requests[0].method, 'DELETE')
  assert.equal(replaceCustom.requests[0].waitGone, true, '离开旧房间后等房间清掉再建房')
  assert.equal(replaceCustom.requests[1].path, '/lol-lobby/v2/lobby')
  assert.equal(replaceCustom.requests[1].body.queueId, 3140)
  const startCustom = planAction({ type: 'queue:start', custom: true })
  assert.equal(startCustom.requests[0].path, '/lol-lobby/v1/lobby/custom/start-champ-select')
  assert.equal(startCustom.requests[0].alternates[0].path, '/lol-lobby/v2/lobby/custom/start-champ-select')
  assert.equal(startCustom.requests[0].alternates[1].path, '/lol-lobby/v2/lobby/matchmaking/search')
  const fallbackCatalog = buildQueueCatalog([])
  setQueueCatalog(fallbackCatalog)
  assert.match(planAction({ type: 'lobby:create', queueId: 1750 }).error, /暂未支持/, '特殊模式不提供建房')
  resetQueueCatalog()
  assert.ok(CUSTOM_PRESETS.some((p) => p.key === 'practice' && p.gameMode === 'PRACTICETOOL'))
  const listPlan = planAction({ type: 'customGames:list' })
  assert.equal(listPlan.requests[1].path, '/lol-lobby/v1/custom-games')
  const joinPlan = planAction({ type: 'customGames:join', partyId: 'party-1', password: 'pw' })
  assert.equal(joinPlan.requests[0].path, '/lol-lobby/v2/party/party-1/join')
  assert.equal(joinPlan.requests[0].body.lobbyPassword, 'pw')
  const games = normalizeCustomGames([{ id: 7, partyId: 'p1', lobbyName: '五排', ownerDisplayName: '甲', filledPlayerSlots: 2, maxPlayerSlots: 10, hasPassword: true, gameType: 'CLASSIC', mapId: 11 }])
  assert.equal(games.length, 1)
  assert.equal(games[0].modeLabel, '召唤师峡谷')
  assert.equal(games[0].hasPassword, true)
  assert.equal(games[0].full, false)
  assert.equal(require('../core/client/room').describeLcuError('INVALID_LOBBY'), '客户端当前不支持这个模式或房间设置，请先选一个显示为可用的模式')
})

test('房间整理：成员、房主、自己、准备状态与队列', () => {
  const raw = {
    lobbyId: 'lobby-1',
    partyId: 'party-1',
    canStartActivity: true,
    gameConfig: { queueId: 440, maxLobbySize: 5, gameMode: 'CLASSIC', isCustom: false },
    localMember: { summonerId: 100, puuid: 'p-self', summonerName: '晚风不渡', summonerLevel: 326, summonerIconId: 7, ready: true, isLeader: true, firstPositionPreference: 'MIDDLE' },
    members: [
      { summonerId: 200, puuid: 'p-2', gameName: '折月', tagLine: '7712', summonerLevel: 288, summonerIconId: 3, ready: false, isLeader: false, firstPositionPreference: 'UTILITY' },
      { summonerId: 100, puuid: 'p-self', summonerName: '晚风不渡', summonerLevel: 326, summonerIconId: 7, ready: true, isLeader: true, firstPositionPreference: 'MIDDLE' },
    ],
  }
  const lobby = normalizeLobby(raw, { selfSummonerId: 100, selfPuuid: 'p-self' })
  assert.equal(lobby.exists, true)
  assert.equal(lobby.queueId, 440)
  assert.equal(lobby.queueKey, 'flex')
  assert.equal(lobby.queueName, '排位赛 灵活排位')
  assert.equal(lobby.isLeader, true)
  assert.equal(lobby.canStartActivity, true)
  assert.equal(lobby.localReady, true)
  assert.equal(lobby.members.length, 2)
  assert.equal(lobby.members[0].isSelf, true)
  assert.equal(lobby.members[0].isLeader, true)
  assert.equal(lobby.members[0].position, 'middle')
  assert.equal(lobby.members[1].name, '折月#7712')
  assert.equal(lobby.members[1].ready, false)
  assert.equal(lobby.members[1].isSelf, false)
  assert.equal(normalizeLobby({ errorCode: 'RESOURCE_NOT_FOUND' }).exists, false)
  assert.equal(normalizeLobby(null).exists, false)

  const onlyLocal = normalizeLobby({ gameConfig: { queueId: 420 }, localMember: { summonerId: 5, summonerName: 'solo', ready: true, isLeader: true } }, { selfSummonerId: 5 })
  assert.equal(onlyLocal.members.length, 1)
  assert.equal(onlyLocal.members[0].isSelf, true)
  assert.equal(onlyLocal.queueName, '排位赛 单排/双排')
  assert.equal(onlyLocal.isLeader, true)

  // 非房主：canStartActivity 需要自己也被允许开始
  const follower = normalizeLobby({
    canStartActivity: true,
    gameConfig: { queueId: 440 },
    localMember: { summonerId: 9, summonerName: 'me', ready: true, isLeader: false, allowedStartActivity: false },
    members: [{ summonerId: 9, summonerName: 'me', ready: true, isLeader: false, allowedStartActivity: false }, { summonerId: 1, summonerName: 'lead', ready: true, isLeader: true }],
  }, { selfSummonerId: 9 })
  assert.equal(follower.isLeader, false)
  assert.equal(follower.canStartActivity, false)
  assert.equal(follower.members[0].isLeader, true)
})

test('好友整理：在线优先、解析#标签与离线状态', () => {
  const list = normalizeFriends([
    { summonerId: 1, puuid: 'a', gameName: '离线的人', tagLine: '', availability: 'offline', icon: 2 },
    { summonerId: 2, puuid: 'b', displayName: '在线甲#1234', availability: 'chat', icon: 5, lol: { gameStatus: 'outOfGame' } },
    { summonerId: 3, puuid: 'c', gameName: '游戏中', tagLine: '0520', availability: 'dnd', icon: 6, lol: { gameStatus: 'inGame' } },
    { summonerId: 4, puuid: 'd', gameName: '离开的人', tagLine: '', availability: 'away', icon: 7, lol: { gameStatus: 'outOfGame' } },
    { summonerId: 2, puuid: 'b', gameName: '重复', tagLine: '1', availability: 'chat' },
    null,
  ])
  assert.equal(list.length, 4)
  assert.equal(list[0].online, true)
  assert.equal(list[1].online, true)
  assert.equal(list[2].online, true, '离开仍算在线')
  assert.equal(list[3].online, false)
  assert.equal(list[0].name, '在线甲#1234')
  assert.equal(list[0].gameName, '在线甲')
  assert.equal(list[0].tagLine, '1234')
  assert.equal(list[1].inGame, true)
  assert.equal(list[1].presence, 'game')
  assert.equal(list[1].name, '游戏中#0520')
  const away = list.find((item) => item.summonerId === 4)
  assert.equal(away.presence, 'away', '离开状态不能当成游戏中')
  assert.equal(away.inGame, false)
  assert.equal(list[0].presence, 'online')
  assert.equal(list[3].presence, 'offline')
})

test('准备确认与匹配状态整理', () => {
  assert.equal(normalizeReadyCheck({ state: 'InProgress', playerResponse: 'None', timer: 8 }, 'Lobby', 1000).active, false)
  const rc = normalizeReadyCheck({ state: 'InProgress', playerResponse: 'None', timer: 8, declinerIds: [5] }, 'ReadyCheck', 1000)
  assert.equal(rc.active, true)
  assert.equal(rc.accepted, false)
  assert.equal(rc.deadlineAt, 9000)
  assert.deepEqual(rc.declinerIds, [5])
  const ms = normalizeReadyCheck({ state: 'InProgress', playerResponse: 'Accepted', timer: 6500 }, 'ReadyCheck', 1000)
  assert.equal(ms.deadlineAt, 7500)
  assert.equal(ms.accepted, true)
  const declined = normalizeReadyCheck({ state: 'InProgress', playerResponse: 'Declined', timer: 0 }, 'ReadyCheck', 1000)
  assert.equal(declined.declined, true)
  assert.equal(declined.deadlineAt, 11000, '没有剩余时间时退回 10 秒默认截止')
  assert.equal(normalizeSearch('Searching', 'Matchmaking').searching, true)
  assert.equal(normalizeSearch('Invalid', 'Matchmaking').state, 'Invalid')
  assert.equal(normalizeSearch('Searching', 'Lobby').searching, false)
})

test('BP 状态整理：我方按分路排序、禁用位、当前行动与本人回合', () => {
  const session = {
    localPlayerCellId: 2,
    chatRoomName: 'champ-1',
    queueId: 420,
    myTeam: [
      { cellId: 4, team: 1, championId: 0, puuid: 'p-jug', summonerId: 4, assignedPosition: 'JUNGLE', championPickIntent: 64 },
      { cellId: 2, team: 1, championId: 0, puuid: 'p-self', summonerId: 2, assignedPosition: 'MIDDLE', championPickIntent: 84 },
      { cellId: 1, team: 1, championId: 0, puuid: 'p-top', summonerId: 1, assignedPosition: 'TOP' },
      { cellId: 5, team: 1, championId: 0, puuid: 'p-sup', summonerId: 5, assignedPosition: 'UTILITY' },
      { cellId: 3, team: 1, championId: 0, puuid: 'p-bot', summonerId: 3, assignedPosition: 'BOTTOM' },
    ],
    theirTeam: [
      { cellId: 9, team: 2, championId: 103, puuid: '', summonerId: 9, assignedPosition: 'MIDDLE' },
      { cellId: 6, team: 2, championId: 0, puuid: '', summonerId: 6, assignedPosition: 'TOP' },
    ],
    actions: [
      [
        { id: 11, actorCellId: 1, type: 'ban', championId: 350, completed: true, isInProgress: false },
        { id: 12, actorCellId: 6, type: 'ban', championId: 17, completed: true, isInProgress: false },
      ],
      [
        { id: 13, actorCellId: 2, type: 'ban', championId: 0, completed: false, isInProgress: true },
      ],
    ],
    bans: { myTeamBans: [350, 0, 0], theirTeamBans: [17, 0] },
    timer: { phase: 'BAN_PICK', adjustedTimeLeftInPhase: 24000, totalTimeInPhase: 30000, isInfinite: false },
  }
  const view = buildChampSelectView({ session, gameflow: { gameData: { queue: { id: 420 }, gameMode: 'CLASSIC' } }, selfPuuid: 'p-self' })
  assert.ok(view)
  assert.equal(view.active, true)
  assert.equal(view.queueId, 420)
  assert.equal(view.gameMode, 'CLASSIC')
  assert.deepEqual(view.myTeam.map((m) => m.roleKey), ['top', 'jungle', 'mid', 'bottom', 'utility'])
  assert.equal(view.myTeam[2].isSelf, true)
  assert.equal(view.localMember.cellId, 2)
  assert.equal(view.localAction.id, 13)
  assert.equal(view.localAction.type, 'ban')
  assert.equal(view.turn.active, true)
  assert.equal(view.turn.type, 'ban')
  assert.equal(view.turn.side, 'ally')
  assert.equal(view.turn.isLocal, true)
  assert.deepEqual(view.bans.myTeam, [350])
  assert.deepEqual(view.bans.theirTeam, [17])
  assert.equal(view.timer.phase, 'BAN_PICK')
  assert.equal(view.timer.leftMs, 24000)
  assert.equal(view.chatRoom, 'champ-1')
  assert.equal(view.myTeam.find((m) => m.cellId === 2).pickIntentId, 84)
  assert.equal(view.theirTeam[0].revealedChampionId, 103)
  assert.equal(view.theirTeam[0].isActing, false)

  // 敌方禁人中：不是本人回合
  session.actions = [[{ id: 21, actorCellId: 7, type: 'ban', championId: 0, completed: false, isInProgress: true }]]
  const enemyTurn = buildChampSelectView({ session, selfPuuid: 'p-self' })
  assert.equal(enemyTurn.turn.side, 'enemy')
  assert.equal(enemyTurn.turn.isLocal, false)
  assert.equal(enemyTurn.localAction, null)

  // 准备阶段（PLANNING）：ban 动作即使被客户端标成 isInProgress 也不能当成本地可提交动作
  session.actions = [
    [{ id: 30, actorCellId: 2, type: 'ban', championId: 0, completed: false, isInProgress: true }],
    [{ id: 31, actorCellId: -1, type: 'ten_bans_reveal', championId: 0, completed: false, isInProgress: false }],
    [{ id: 32, actorCellId: 2, type: 'pick', championId: 115, completed: false, isInProgress: false }],
  ]
  session.timer = { phase: 'PLANNING', adjustedTimeLeftInPhase: 14725, totalTimeInPhase: 15000, isInfinite: false }
  const planning = buildChampSelectView({ session, selfPuuid: 'p-self' })
  assert.equal(planning.isPlanningPhase, true)
  assert.equal(planning.timer.phase, 'PLANNING')
  assert.equal(planning.localAction, null, '准备阶段不能提交禁用或锁定')
  assert.equal(planning.currentAction, null)
  assert.equal(planning.turn.active, false)
  assert.equal(planning.pickIntentAction.id, 32, '准备阶段只保留预选用的 pick 动作')
  assert.equal(planning.actions.find((a) => a.id === 31).type, 'ten_bans_reveal', '仪式动作保留原类型，不能误当成 pick')
  assert.equal(planning.actions.find((a) => a.id === 31).playable, false)

  // 空会话
  assert.equal(buildChampSelectView({ session: null }), null)
})

test('LCU 请求规划：各操作的方法、路径与请求体', () => {
  assert.deepEqual(planAction({ type: 'lobby:create', queueKey: 'flex' }).requests, [{ method: 'POST', path: '/lol-lobby/v2/lobby', body: { queueId: 440 } }])
  assert.deepEqual(planAction({ type: 'lobby:create', queueId: 450 }).requests[0].body, { queueId: 450 })
  assert.equal(planAction({ type: 'lobby:create', queueKey: 'nope' }).error, '未知的排队模式')
  assert.deepEqual(planAction({ type: 'lobby:leave' }).requests, [{ method: 'DELETE', path: '/lol-lobby/v2/lobby' }])
  assert.deepEqual(planAction({ type: 'lobby:invite', summonerId: 123 }).requests, [{ method: 'POST', path: '/lol-lobby/v2/lobby/invitations', body: [{ toSummonerId: 123 }] }])
  assert.equal(planAction({ type: 'lobby:invite' }).error, '缺少好友编号')
  assert.equal(planAction({ type: 'lobby:ready', ready: true }).requests[0].body.ready, true)
  assert.equal(planAction({ type: 'queue:start' }).requests[0].path, '/lol-lobby/v2/lobby/matchmaking/search')
  assert.equal(planAction({ type: 'queue:cancel' }).requests[0].method, 'DELETE')
  assert.equal(planAction({ type: 'ready:accept' }).requests[0].path, '/lol-matchmaking/v1/ready-check/accept')
  assert.equal(planAction({ type: 'ready:decline' }).requests[0].path, '/lol-matchmaking/v1/ready-check/decline')
  assert.equal(planAction({ type: 'playAgain' }).requests[0].path, '/lol-lobby/v2/play-again')
  const hover = planAction({ type: 'champSelect:hover', actionId: 9, championId: 84 })
  assert.deepEqual(hover.requests, [{ method: 'PATCH', path: '/lol-champ-select/v1/session/actions/9', body: { championId: 84 } }])
  const commit = planAction({ type: 'champSelect:commit', actionId: 9, championId: 84, actionType: 'ban' })
  assert.equal(commit.requests.length, 1)
  assert.equal(commit.requests[0].method, 'PATCH')
  assert.equal(commit.requests[0].path, '/lol-champ-select/v1/session/actions/9')
  assert.deepEqual(commit.requests[0].body, { type: 'ban', championId: 84, completed: true }, '禁用与锁定都走一次 PATCH 带 completed:true')
  assert.equal(commit.requests[0].alternates[0].path, '/lol-champ-select/v1/session/actions/9/complete')
  assert.equal(commit.requests[0].alternates[1].path, '/lol-champ-select/v1/session/actions/9')
  assert.equal(planAction({ type: 'champSelect:commit', actionId: 9 }).error, '缺少选人或英雄信息')
  // 客户端动作 id 从 0 开始：训练模式/自定义房第一个选人动作就是 id 0
  const zeroCommit = planAction({ type: 'champSelect:commit', actionId: 0, championId: 84 })
  assert.equal(zeroCommit.requests[0].path, '/lol-champ-select/v1/session/actions/0')
  assert.equal(zeroCommit.requests[0].body.type, 'pick')
  assert.equal(zeroCommit.requests[0].alternates[0].path, '/lol-champ-select/v1/session/actions/0/complete')
  assert.equal(planAction({ type: 'champSelect:hover', actionId: 0, championId: 84 }).requests[0].path, '/lol-champ-select/v1/session/actions/0')
  assert.equal(planAction({ type: 'champSelect:benchPick', actionId: 0, championId: 84 }).requests[0].path, '/lol-champ-select/v1/session/actions/0')
  assert.equal(planAction({ type: 'champSelect:commit', championId: 84 }).error, '缺少选人或英雄信息')
  for (const [type, action] of [['champSelect:swapRequest', 'request'], ['champSelect:swapAccept', 'accept'], ['champSelect:swapDecline', 'decline'], ['champSelect:swapCancel', 'cancel']]) {
    const swap = planAction({ type, swapId: 7 })
    assert.equal(swap.requests[0].method, 'POST')
    assert.equal(swap.requests[0].path, `/lol-champ-select/v1/session/champion-swaps/7/${action}`)
    assert.equal(planAction({ type }).error, '缺少交换请求信息')
  }
  const exit = planAction({ type: 'champSelect:exit' })
  assert.equal(exit.requests[0].method, 'POST')
  assert.equal(exit.requests[0].path, CHAMP_SELECT_SESSION_QUIT_PATH)
  assert.equal(exit.requests[0].alternates[0].path, '/lol-gameflow/v1/session/dodge')
  assert.equal(exit.requests[0].alternates[1].path, CHAMP_SELECT_QUIT_PATH)
  assert.equal(planAction({ type: 'wat' }).error, '不支持的操作')
})

test('client-service：未连接、房间、匹配、准备确认、选人与退出回房间全流程', async () => {
  let now = 100000
  let connected = false
  let phase = 'None'
  let lobby = null
  let readyCheck = null
  let searchState = 'Invalid'
  let session = null
  const calls = []
  const broadcasts = []
  const request = async (_conn, apiPath, opts = {}) => {
    const method = opts.method || 'GET'
    calls.push(`${method} ${apiPath}${opts.body ? ' ' + JSON.stringify(opts.body) : ''}`)
    if (apiPath === '/lol-summoner/v1/current-summoner') return { status: 200, json: { summonerId: 100, puuid: 'p-self', gameName: '晚风不渡', tagLine: '0520', summonerLevel: 326, profileIconId: 7 } }
    if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: phase }
    if (apiPath === '/lol-chat/v1/friends') return { status: 200, json: [{ summonerId: 200, puuid: 'p-2', gameName: '折月', tagLine: '7712', availability: 'chat' }] }
    if (apiPath === '/lol-lobby/v2/lobby' && method === 'GET') return lobby ? { status: 200, json: lobby } : { status: 404, json: { errorCode: 'RESOURCE_NOT_FOUND' } }
    if (apiPath === '/lol-lobby/v2/lobby' && method === 'POST') { phase = 'Lobby'; lobby = { ...(lobby || {}), gameConfig: { queueId: opts.body.queueId, maxLobbySize: 5 }, localMember: { summonerId: 100, summonerName: '晚风不渡', isLeader: true, ready: true }, members: [{ summonerId: 100, summonerName: '晚风不渡', isLeader: true, ready: true }], canStartActivity: true }; return { status: 200, json: lobby } }
    if (apiPath === '/lol-lobby/v2/lobby' && method === 'DELETE') { lobby = null; return { status: 204, json: {} } }
    if (apiPath === CHAMP_SELECT_SESSION_QUIT_PATH) { phase = 'Lobby'; session = null; return { status: 204, json: {} } }
    if (apiPath === CHAMP_SELECT_QUIT_PATH) { phase = 'Lobby'; session = null; return { status: 204, json: {} } }
    if (apiPath === '/lol-lobby/v2/lobby/invitations') return { status: 204, json: {} }
    if (apiPath === '/lol-lobby/v2/lobby/matchmaking/search/state') return { status: 200, json: searchState }
    if (apiPath === '/lol-matchmaking/v1/ready-check') return { status: 200, json: readyCheck }
    if (apiPath === '/lol-matchmaking/v1/ready-check/accept') return { status: 204, json: {} }
    if (apiPath === '/lol-champ-select/v1/session') return { status: 200, json: session }
    if (apiPath === '/lol-gameflow/v1/session') return { status: 200, json: { phase, gameData: { queue: { id: 420 }, gameMode: 'CLASSIC' } } }
    if (apiPath.startsWith('/lol-champ-select/v1/session/actions/')) return { status: 204, json: {} }
    if (apiPath === '/lol-lobby/v2/lobby/matchmaking/search') return { status: 201, json: {} }
    return { status: 404, json: null }
  }
  const service = createClientService({
    request,
    discover: async () => (connected ? { port: 1, token: 't' } : null),
    broadcast: (channel, payload) => broadcasts.push({ channel, payload }),
    now: () => now,
    watch: false,
  })
  assert.equal(service.getState().connected, false)
  service.start()
  await service.tick()
  assert.equal(service.getState().connected, false)
  assert.equal(broadcasts.filter((b) => b.channel === 'client:state').length, 1)
  const failed = await service.runAction({ type: 'queue:start' })
  assert.equal(failed.ok, false)
  assert.equal(failed.error, '客户端未连接')

  connected = true
  phase = 'None'
  await service.tick()
  let st = service.getState()
  assert.equal(st.connected, true)
  assert.equal(st.stage, 'lobby')
  assert.equal(st.lobby.exists, false)

  // 应急工具阶段保护：不在选人阶段时不发请求，直接返回原因
  const skippedDodge = await service.runAction({ type: 'champSelect:dodge' })
  assert.equal(skippedDodge.ok, false)
  assert.match(skippedDodge.error, /不在选人阶段/)
  assert.equal(calls.some((c) => c.includes(CHAMP_SELECT_SESSION_QUIT_PATH)), false)
  const skippedAgain = await service.runAction({ type: 'playAgain' })
  assert.equal(skippedAgain.ok, false)
  assert.match(skippedAgain.error, /不在结算阶段/)

  // 建房
  let res = await service.runAction({ type: 'lobby:create', queueKey: 'flex' })
  assert.equal(res.ok, true)
  assert.ok(calls.includes('POST /lol-lobby/v2/lobby {"queueId":440}'))
  st = service.getState()
  assert.equal(st.lobby.exists, true)
  assert.equal(st.lobby.queueName, '排位赛 灵活排位')
  assert.equal(st.lobby.isLeader, true)

  // 邀请好友
  res = await service.runAction({ type: 'lobby:invite', summonerId: 200 })
  assert.equal(res.ok, true)
  assert.ok(calls.includes('POST /lol-lobby/v2/lobby/invitations [{"toSummonerId":200}]'))

  // 开始排队
  phase = 'Matchmaking'
  lobby.canStartActivity = false
  searchState = 'Searching'
  await service.tick()
  st = service.getState()
  assert.equal(st.stage, 'searching')
  assert.equal(st.search.searching, true)
  assert.equal(st.search.state, 'Searching')
  assert.equal(st.search.startedAt, now)
  assert.equal(st.friends.length, 1, '排队阶段刷新好友列表')
  const startedAt = st.search.startedAt
  now += 5000
  await service.tick()
  assert.equal(service.getState().search.startedAt, startedAt, '排队开始时间保持稳定')

  // 找到对局
  phase = 'ReadyCheck'
  readyCheck = { state: 'InProgress', playerResponse: 'None', timer: 9, declinerIds: [] }
  await service.tick()
  st = service.getState()
  assert.equal(st.stage, 'found')
  assert.equal(st.readyCheck.active, true)
  assert.equal(st.readyCheck.deadlineAt, now + 9000)
  const beforeTick = broadcasts.filter((b) => b.channel === 'client:state').length
  await service.tick()
  assert.equal(broadcasts.filter((b) => b.channel === 'client:state').length, beforeTick, '状态未变化时不重复推送')

  res = await service.runAction({ type: 'ready:accept' })
  assert.equal(res.ok, true)
  assert.ok(calls.includes('POST /lol-matchmaking/v1/ready-check/accept'))

  // 进入选人
  phase = 'ChampSelect'
  lobby = {
    gameConfig: { queueId: 420, maxLobbySize: 5 },
    localMember: { summonerId: 100, puuid: 'p-self', summonerName: '晚风不渡', isLeader: true, ready: true },
    members: [{ summonerId: 100, puuid: 'p-self', summonerName: '晚风不渡', isLeader: true, ready: true }],
  }
  session = {
    localPlayerCellId: 2,
    queueId: 420,
    myTeam: [
      { cellId: 2, team: 1, championId: 0, puuid: 'p-self', summonerId: 100, assignedPosition: 'MIDDLE' },
      { cellId: 1, team: 1, championId: 0, puuid: 'p-top', summonerId: 101, assignedPosition: 'TOP' },
    ],
    theirTeam: [{ cellId: 6, team: 2, championId: 103, puuid: '', summonerId: 201, assignedPosition: 'MIDDLE' }],
    actions: [[{ id: 31, actorCellId: 2, type: 'pick', championId: 0, completed: false, isInProgress: true }]],
    bans: { myTeamBans: [], theirTeamBans: [] },
    timer: { phase: 'BAN_PICK', adjustedTimeLeftInPhase: 20000, totalTimeInPhase: 30000 },
  }
  await service.tick()
  st = service.getState()
  assert.equal(st.stage, 'bp')
  assert.ok(st.champSelect)
  assert.equal(st.champSelect.localAction.id, 31)
  assert.equal(st.champSelect.turn.isLocal, true)

  res = await service.runAction({ type: 'champSelect:hover', actionId: 31, championId: 84 })
  assert.equal(res.ok, true)
  assert.ok(calls.includes('PATCH /lol-champ-select/v1/session/actions/31 {"championId":84}'))
  res = await service.runAction({ type: 'champSelect:commit', actionId: 31, championId: 84, actionType: 'pick' })
  assert.equal(res.ok, true)
  assert.ok(calls.includes('PATCH /lol-champ-select/v1/session/actions/31 {"type":"pick","championId":84,"completed":true}'))

  // 退出选人并回到房间：优先走 session/quit，客户端自己回到原房间，不再删除重建房间
  res = await service.runAction({ type: 'champSelect:exit', returnToRoom: true })
  assert.equal(res.ok, true)
  assert.ok(calls.some((c) => c === `POST ${CHAMP_SELECT_SESSION_QUIT_PATH}`))
  assert.equal(calls.includes('DELETE /lol-lobby/v2/lobby'), false)
  await service.tick()
  st = service.getState()
  assert.equal(st.stage, 'lobby')
  assert.equal(st.lobby.exists, true)
  assert.equal(st.lobby.queueId, 420)
  assert.equal(calls.some((c) => c === 'POST /lol-lobby/v2/lobby {"queueId":420}'), false, '退出选人不再重建房间')
  const skippedExit = await service.runAction({ type: 'champSelect:exit' })
  assert.equal(skippedExit.ok, false)
  assert.match(skippedExit.error, /不在选人阶段/)

  // 操作失败时透传错误
  const bad = await service.runAction({ type: 'lobby:leave', refresh: false })
  assert.equal(bad.ok, true)
  service.stop()
})

test('client-service：自定义/训练房建房失败自动换请求体重试并写日志，开始游戏走开始选人接口', async () => {
  let phase = 'None'
  let lobby = null
  let rejectCustom = 1
  const calls = []
  const logs = []
  const request = async (_conn, apiPath, opts = {}) => {
    const method = opts.method || 'GET'
    calls.push(`${method} ${apiPath}${opts.body ? ' ' + JSON.stringify(opts.body) : ''}`)
    if (apiPath === '/lol-summoner/v1/current-summoner') return { status: 200, json: { summonerId: 1, puuid: 'p-self', gameName: '甲', tagLine: '1', summonerLevel: 10 } }
    if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: phase }
    if (apiPath === '/lol-game-queues/v1/queues') return { status: 200, json: [{ id: 3140, gameMode: 'PRACTICETOOL', mapId: 11, isCustom: true, queueAvailability: 'Available', name: '多人 训练模式 自定义' }] }
    if (apiPath === '/lol-lobby/v2/lobby' && method === 'GET') return lobby ? { status: 200, json: lobby } : { status: 404, json: { errorCode: 'RESOURCE_NOT_FOUND' } }
    if (apiPath === '/lol-lobby/v2/lobby' && method === 'POST') {
      if (opts.body && opts.body.customGameLobby) {
        if (rejectCustom > 0) {
          rejectCustom -= 1
          return { status: 400, json: { errorCode: 'INVALID_LOBBY', message: 'INVALID_LOBBY' } }
        }
        phase = 'Lobby'
        lobby = {
          gameConfig: { isCustom: true, gameMode: opts.body.customGameLobby.configuration.gameMode, customLobbyName: opts.body.customGameLobby.lobbyName, maxLobbySize: 10 },
          localMember: { summonerId: 1, summonerName: '甲', isLeader: true, ready: true },
          members: [{ summonerId: 1, summonerName: '甲', isLeader: true, ready: true }],
          canStartActivity: true,
        }
        return { status: 200, json: lobby }
      }
      return { status: 400, json: { errorCode: 'INVALID_LOBBY' } }
    }
    if (apiPath === '/lol-lobby/v1/lobby/custom/start-champ-select') { phase = 'ChampSelect'; return { status: 204, json: {} } }
    if (apiPath === '/lol-lobby/v2/lobby/matchmaking/search/state') return { status: 200, json: 'Invalid' }
    return { status: 404, json: null }
  }
  const service = createClientService({
    request,
    discover: async () => ({ port: 1, token: 't' }),
    broadcast: () => {},
    now: () => 1000,
    watch: false,
    log: (line) => logs.push(line),
  })
  service.start()
  await service.tick()
  const res = await service.runAction({ type: 'lobby:createCustom', preset: 'practice', name: '训练模式' })
  assert.equal(res.ok, true)
  const posts = calls.filter((c) => c.startsWith('POST /lol-lobby/v2/lobby'))
  assert.equal(posts.length, 2, '第一种请求体失败后自动换备用请求体重试')
  assert.ok(posts[0].includes('"queueId":3140'), '带客户端启用的自定义队列 id（训练模式 3140）')
  assert.ok(posts[0].includes('"lobbyPassword":null'))
  assert.ok(posts[0].includes('"spectatorPolicy":"LobbyAllowed"'))
  assert.ok(posts[1].includes('"queueId":3140'))
  assert.ok(posts[1].includes('"spectatorPolicy":"AllAllowed"'))
  assert.equal(calls.some((c) => c.includes('GET /lol-game-queues/v1/queues')), true, '自定义队列列表还没读到时先补读一次')
  assert.ok(logs.some((line) => line.includes('客户端操作失败：lobby:createCustom') && line.includes('INVALID_LOBBY')), '失败详情写日志')
  assert.ok(logs.some((line) => line.includes('客户端操作重试：lobby:createCustom')), '重试写日志')
  assert.ok(logs.some((line) => line.includes('客户端操作成功：lobby:createCustom')), '重试成功写日志')
  assert.equal(service.getState().lobby.exists, true)
  assert.equal(service.getState().lobby.isCustom, true)
  assert.equal(service.getState().lobby.gameMode, 'PRACTICETOOL')

  const started = await service.runAction({ type: 'queue:start' })
  assert.equal(started.ok, true)
  assert.ok(calls.includes('POST /lol-lobby/v1/lobby/custom/start-champ-select'))
  assert.equal(calls.some((c) => c.startsWith('POST /lol-lobby/v2/lobby/matchmaking/search')), false, '自定义房开始不走匹配队列')
  service.stop()
})

test('client-service：操作全部失败时日志带请求体（隐藏密码）与错误码', async () => {
  const logs = []
  const request = async (_conn, apiPath, opts = {}) => {
    const method = opts.method || 'GET'
    if (apiPath === '/lol-summoner/v1/current-summoner') return { status: 200, json: { summonerId: 1, puuid: 'p-self', gameName: '甲', tagLine: '1', summonerLevel: 10 } }
    if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: 'None' }
    if (apiPath === '/lol-game-queues/v1/queues') return { status: 200, json: [{ id: 3130, gameMode: 'ARAM', mapId: 12, isCustom: true, queueAvailability: 'Available', name: '极地大乱斗' }] }
    if (apiPath === '/lol-lobby/v2/lobby' && method === 'GET') return { status: 404, json: null }
    if (apiPath === '/lol-lobby/v2/lobby' && method === 'POST') return { status: 400, json: { errorCode: 'INVALID_LOBBY', message: 'INVALID_LOBBY' } }
    return { status: 404, json: null }
  }
  const service = createClientService({ request, discover: async () => ({ port: 1, token: 't' }), broadcast: () => {}, now: () => 1000, watch: false, log: (line) => logs.push(line) })
  service.start()
  await service.tick()
  const res = await service.runAction({ type: 'lobby:createCustom', preset: 'aram', name: '测试', password: 'secret-pw', refresh: false })
  assert.equal(res.ok, false)
  assert.equal(res.code, 'INVALID_LOBBY')
  assert.equal(logs.filter((line) => line.includes('客户端操作失败：lobby:createCustom')).length, 4, '四种请求体都失败时逐条记录')
  assert.ok(logs.some((line) => line.includes('请求体=')), '日志带请求体摘要')
  assert.ok(logs.every((line) => !line.includes('secret-pw')), '日志隐藏房间密码')
  service.stop()
})

test('client-service：客户端关闭后立即切到未连接（旧缓存连接读不到阶段就直接断开）', async () => {
  let connected = true
  let forceCalls = 0
  const request = async (_conn, apiPath) => {
    if (!connected) return { status: 0, json: null }
    if (apiPath === '/lol-summoner/v1/current-summoner') return { status: 200, json: { summonerId: 1, puuid: 'p-1', gameName: '晚风不渡', tagLine: '0520', summonerLevel: 100, profileIconId: 1 } }
    if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: 'Lobby' }
    if (apiPath === '/lol-lobby/v2/lobby') return { status: 404, json: null }
    if (apiPath === '/lol-lobby/v2/lobby/matchmaking/search/state') return { status: 200, json: 'Invalid' }
    return { status: 404, json: null }
  }
  const broadcasts = []
  const service = createClientService({
    request,
    discover: async (opts = {}) => {
      if (opts.force) {
        forceCalls += 1
        return connected ? { port: 1, token: 't' } : null
      }
      // 模拟连接缓存：客户端已关闭时非强制探测仍返回旧连接
      return { port: 1, token: 't' }
    },
    broadcast: (channel, payload) => broadcasts.push({ channel, payload }),
    now: () => 1000,
    watch: false,
  })
  service.start()
  await service.tick()
  assert.equal(service.getState().connected, true)
  assert.equal(forceCalls, 0)
  connected = false
  await service.tick()
  assert.equal(forceCalls, 1, '阶段请求失败后强制重新探测')
  assert.equal(service.getState().connected, false, '立即切到未连接')
  assert.equal(broadcasts[broadcasts.length - 1].channel, 'client:state')
  assert.equal(broadcasts[broadcasts.length - 1].payload.connected, false)
  service.stop()
})

test('client-service：自动匹配临时暂停出现在状态里，自己开始匹配后清除', async () => {
  const { pauseAutoStart, resetAutoStartPause } = require('../core/in-game/auto-start-pause')
  resetAutoStartPause()
  let phase = 'Lobby'
  const lobby = {
    partyId: 'party-1',
    canStartActivity: true,
    gameConfig: { queueId: 440, maxLobbySize: 5 },
    localMember: { summonerId: 1, summonerName: '甲', isLeader: true, ready: true },
    members: [{ summonerId: 1, summonerName: '甲', isLeader: true, ready: true }],
  }
  const request = async (_conn, apiPath, opts = {}) => {
    const method = opts.method || 'GET'
    if (apiPath === '/lol-summoner/v1/current-summoner') return { status: 200, json: { summonerId: 1, puuid: 'p-self', gameName: '甲', tagLine: '1', summonerLevel: 10 } }
    if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: phase }
    if (apiPath === '/lol-lobby/v2/lobby' && method === 'GET') return { status: 200, json: lobby }
    if (apiPath === '/lol-lobby/v2/lobby/matchmaking/search/state') return { status: 200, json: 'Invalid' }
    if (apiPath === '/lol-lobby/v2/lobby/matchmaking/search' && method === 'POST') { phase = 'Matchmaking'; return { status: 201, json: {} } }
    if (apiPath === '/lol-matchmaking/v1/ready-check') return { status: 200, json: { state: 'InProgress', playerResponse: 'Declined', declinerIds: [1] } }
    return { status: 404, json: null }
  }
  const service = createClientService({ request, discover: async () => ({ port: 1, token: 't' }), broadcast: () => {}, now: () => 1000, watch: false })
  pauseAutoStart({ reason: 'declined', partyId: 'party-1', at: 500 })
  service.start()
  await service.tick()
  assert.deepEqual(service.getState().autoStartPause, { reason: 'declined', partyId: 'party-1', at: 500 })
  const res = await service.runAction({ type: 'queue:start', refresh: false })
  assert.equal(res.ok, true)
  await service.tick()
  assert.equal(service.getState().autoStartPause, null, '自己重新开始匹配后清掉临时暂停')
  service.stop()
  resetAutoStartPause()
})

test('client-service：大乱斗自定义房名被过滤时改用安全名重试成功', async () => {
  const calls = []
  const logs = []
  const request = async (_conn, apiPath, opts = {}) => {
    const method = opts.method || 'GET'
    if (apiPath === '/lol-summoner/v1/current-summoner') return { status: 200, json: { summonerId: 1, puuid: 'p-self', gameName: '甲', tagLine: '1', summonerLevel: 10 } }
    if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: 'Lobby' }
    if (apiPath === '/lol-game-queues/v1/queues') return { status: 200, json: [{ id: 3130, gameMode: 'ARAM', mapId: 12, isCustom: true, queueAvailability: 'Available', name: '极地大乱斗' }] }
    if (apiPath === '/lol-lobby/v2/lobby' && method === 'GET') return { status: 404, json: null }
    if (apiPath === '/lol-lobby/v2/lobby' && method === 'POST') {
      const name = opts.body && opts.body.customGameLobby && opts.body.customGameLobby.lobbyName
      calls.push(name)
      if (!/^嚎哭深渊[A-Z2-9]{4}$/.test(String(name || ''))) return { status: 400, json: { errorCode: 'INVALID_LOBBY_NAME', message: 'INVALID_LOBBY_NAME' } }
      return { status: 200, json: { gameConfig: { isCustom: true, queueId: 3130 }, localMember: { summonerId: 1, summonerName: '甲', isLeader: true }, members: [] } }
    }
    if (apiPath === '/lol-lobby/v2/lobby/matchmaking/search/state') return { status: 200, json: 'Invalid' }
    return { status: 404, json: null }
  }
  const service = createClientService({ request, discover: async () => ({ port: 1, token: 't' }), broadcast: () => {}, now: () => 1000, watch: false, log: (line) => logs.push(line) })
  service.start()
  await service.tick()
  const res = await service.runAction({ type: 'lobby:createCustom', preset: 'aram', name: '嚎哭深渊 5v5 大乱斗', refresh: false })
  assert.equal(res.ok, true)
  assert.equal(calls.length, 3, '原房间名与 AllAllowed 同名校验失败后，第三次用安全名成功')
  assert.match(calls[2], /^嚎哭深渊[A-Z2-9]{4}$/)
  assert.ok(logs.some((line) => line.includes('客户端操作成功：lobby:createCustom') && line.includes('第 3 种请求方式')))
  service.stop()
})

test('client-service：准备阶段（PLANNING）拒绝禁用/锁定提交，不发出 PATCH', async () => {
  const calls = []
  const logs = []
  const request = async (_conn, apiPath, opts = {}) => {
    const method = opts.method || 'GET'
    calls.push(`${method} ${apiPath}`)
    if (apiPath === '/lol-summoner/v1/current-summoner') return { status: 200, json: { summonerId: 1, puuid: 'p-self', gameName: '甲', tagLine: '1', summonerLevel: 10 } }
    if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: 'ChampSelect' }
    if (apiPath === '/lol-champ-select/v1/session') {
      return {
        status: 200,
        json: {
          localPlayerCellId: 1,
          timer: { phase: 'PLANNING', adjustedTimeLeftInPhase: 14000, totalTimeInPhase: 15000 },
          actions: [[{ id: 0, actorCellId: 1, type: 'ban', championId: 0, completed: false, isInProgress: true }]],
        },
      }
    }
    if (apiPath.startsWith('/lol-champ-select/v1/session/actions/')) return { status: 204, json: {} }
    if (apiPath === '/lol-lobby/v2/lobby' && method === 'GET') return { status: 404, json: null }
    return { status: 404, json: null }
  }
  const service = createClientService({ request, discover: async () => ({ port: 1, token: 't' }), broadcast: () => {}, now: () => 1000, watch: false, log: (line) => logs.push(line) })
  service.start()
  await service.tick()
  const res = await service.runAction({ type: 'champSelect:commit', actionId: 0, championId: 67, actionType: 'ban' })
  assert.equal(res.ok, false)
  assert.equal(res.code, 'PLANNING_PHASE')
  assert.match(res.error, /准备阶段/)
  assert.equal(calls.some((line) => line.startsWith('PATCH /lol-champ-select/v1/session/actions/')), false)
  assert.ok(logs.some((line) => line.includes('准备阶段只能预选')))
  service.stop()
})

test('client-service：退出选人 session/quit 失败时自动回退 dodge，避免退出按钮失效', async () => {
  const calls = []
  const logs = []
  const request = async (_conn, apiPath, opts = {}) => {
    const method = opts.method || 'GET'
    calls.push(`${method} ${apiPath}`)
    if (apiPath === '/lol-summoner/v1/current-summoner') return { status: 200, json: { summonerId: 1, puuid: 'p-self', gameName: '甲', tagLine: '1', summonerLevel: 10 } }
    if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: calls.some((line) => line.startsWith('POST /lol-gameflow/v1/session/dodge')) ? 'Lobby' : 'ChampSelect' }
    if (apiPath === CHAMP_SELECT_SESSION_QUIT_PATH && method === 'POST') return { status: 405, json: { message: 'Wrong HTTP method for this URI' } }
    if (apiPath === '/lol-gameflow/v1/session/dodge' && method === 'POST') return { status: 204, json: {} }
    if (apiPath === '/lol-lobby/v2/lobby' && method === 'GET') return { status: 404, json: null }
    return { status: 404, json: null }
  }
  const service = createClientService({ request, discover: async () => ({ port: 1, token: 't' }), broadcast: () => {}, now: () => 1000, watch: false, log: (line) => logs.push(line) })
  service.start()
  await service.tick()
  const res = await service.runAction({ type: 'champSelect:exit', refresh: false })
  assert.equal(res.ok, true)
  assert.ok(calls.some((line) => line.startsWith('POST /lol-gameflow/v1/session/dodge')))
  assert.ok(logs.some((line) => line.includes('客户端操作失败：champSelect:exit') && line.includes('Wrong HTTP method')))
  assert.ok(logs.some((line) => line.includes('客户端操作重试：champSelect:exit')))
  assert.ok(logs.some((line) => line.includes('客户端操作成功：champSelect:exit') && line.includes('第 2 种请求方式')))
  service.stop()
})

test('自定义预设按 queueId 精确匹配，自动建房能还原上一局模式', () => {
  const { setCustomQueues, planAction, autoCreatePlanForLastGame } = require('../core/client/room')
  setCustomQueues([
    { queueId: 3100, gameMode: 'CLASSIC', mapId: 11, name: '召唤师峡谷 自选 自定义' },
    { queueId: 3110, gameMode: 'CLASSIC', mapId: 11, name: '召唤师峡谷 征召 自定义' },
    { queueId: 3140, gameMode: 'PRACTICETOOL', mapId: 11, name: '多人 训练模式 自定义' },
    { queueId: 3200, gameMode: 'ARAM', mapId: 12, name: '嚎哭深渊 自选 自定义' },
    { queueId: 3270, gameMode: 'KIWI', mapId: 12, name: '海克斯大乱斗' },
  ])
  assert.equal(planAction({ type: 'lobby:createCustom', preset: 'sr-blind' }).requests[0].body.queueId, 3100)
  assert.equal(planAction({ type: 'lobby:createCustom', preset: 'sr-draft' }).requests[0].body.queueId, 3110)
  assert.equal(planAction({ type: 'lobby:createCustom', preset: 'aram' }).requests[0].body.queueId, 3200)
  assert.equal(planAction({ type: 'lobby:createCustom', preset: 'hex-aram' }).requests[0].body.queueId, 3270)
  assert.deepEqual(autoCreatePlanForLastGame({ queueId: 3110, gameMode: 'CLASSIC', gameType: 'CUSTOM_GAME', mapId: 11 }), { kind: 'custom', preset: 'sr-draft', queueId: 3110, label: '召唤师峡谷 5v5 征召' })
  assert.deepEqual(autoCreatePlanForLastGame({ queueId: 3270, gameMode: 'KIWI', gameType: 'CUSTOM_GAME', mapId: 12 }), { kind: 'custom', preset: 'hex-aram', queueId: 3270, label: '海克斯大乱斗 5v5' })
  assert.deepEqual(autoCreatePlanForLastGame({ queueId: 3140, gameMode: 'PRACTICETOOL', gameType: 'CUSTOM_GAME', mapId: 11 }), { kind: 'custom', preset: 'practice', queueId: 3140, label: '训练模式' })
  assert.equal(autoCreatePlanForLastGame({ queueId: 420, gameMode: 'CLASSIC', gameType: 'MATCHED_GAME', mapId: 11 }).kind, 'queue')
  assert.equal(autoCreatePlanForLastGame({ queueId: 420 }).queueId, 420)
  assert.match(autoCreatePlanForLastGame(null).error, /没有读取到上一局/)
  assert.equal(planAction({ type: 'lobby:create', queueId: 1750, auto: true }).error, undefined, '自动建房可尝试客户端队列，不受页面暂未支持限制')
  assert.match(planAction({ type: 'lobby:create', queueId: 1750 }).error, /暂未支持/)
  setCustomQueues([])
})

test('房间整理：自定义房容量按队伍人数计算，不采用客户端的 14 人上限', () => {
  const lobby = normalizeLobby({
    isCustom: true,
    isLeader: true,
    localMember: { summonerId: 1, summonerName: '甲', isLeader: true },
    members: [{ summonerId: 1, summonerName: '甲', isLeader: true }],
    gameConfig: { isCustom: true, queueId: 3110, gameMode: 'CLASSIC', maxLobbySize: 14, maxTeamSize: 5, numberOfTeamsInLobby: 2 },
  })
  assert.equal(lobby.isCustom, true)
  assert.equal(lobby.maxLobbySize, 10)
  const withBots = normalizeLobby({
    isCustom: true,
    isLeader: true,
    localMember: { summonerId: 1, summonerName: '甲', isLeader: true },
    members: [{ summonerId: 1, summonerName: '甲', isLeader: true }],
    gameConfig: {
      isCustom: true,
      queueId: 3110,
      maxTeamSize: 5,
      numberOfTeamsInLobby: 2,
      customTeam100: [{ summonerId: 1, summonerName: '甲', isLeader: true }],
      customTeam200: [{ isBot: true, botId: 'b1', botChampionId: 1, botDifficulty: 'RSINTERMEDIATE' }, { isBot: true, botId: 'b2', botChampionId: 3, botDifficulty: 'RSINTERMEDIATE' }],
    },
  })
  assert.equal(withBots.members.length, 3)
  assert.equal(withBots.members.filter((m) => m.isBot).length, 2)
  assert.equal(withBots.members.find((m) => m.botId === 'b1').teamId, 200)
})

test('一键加满：按房间空位分配双方人机，不重复选英雄，满房不再添加', () => {
  const lobby = {
    isCustom: true,
    gameConfig: { isCustom: true, maxTeamSize: 5, numberOfTeamsInLobby: 2, customTeam100: [{ summonerId: 1 }], customTeam200: [] },
  }
  const bots = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, name: 'Bot' + (i + 1), active: true, botDifficulties: ['RSINTRO', 'RSBEGINNER', 'RSINTERMEDIATE'] }))
  const plan = botFillPlan({ lobby, availableBots: bots })
  assert.equal(plan.full, false)
  assert.equal(plan.bots.length, 9)
  assert.equal(plan.bots.filter((b) => b.teamId === '100').length, 4)
  assert.equal(plan.bots.filter((b) => b.teamId === '200').length, 5)
  assert.equal(new Set(plan.bots.map((b) => b.championId)).size, 9)
  assert.ok(plan.bots.every((b) => b.botDifficulty === 'RSINTERMEDIATE'))
  assert.deepEqual(plan.bots.filter((b) => b.teamId === '100').map((b) => b.position), ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM'])
  assert.deepEqual(plan.bots.filter((b) => b.teamId === '200').map((b) => b.position), ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'])
  const full = botFillPlan({ lobby: { ...lobby, gameConfig: { ...lobby.gameConfig, customTeam100: Array(5).fill({}), customTeam200: Array(5).fill({}) } }, availableBots: bots })
  assert.equal(full.full, true)
  assert.equal(full.bots.length, 0)
  const notCustom = botFillPlan({ lobby: { gameConfig: { isCustom: false, maxTeamSize: 5 } }, availableBots: bots })
  assert.match(notCustom.error, /自定义房间或训练模式/)
  const few = botFillPlan({ lobby, availableBots: bots.slice(0, 2) })
  assert.equal(few.bots.length, 2)
  assert.equal(few.remaining, 7)
})

test('client-service：启动自动建房按上一局模式创建房间，且同一会话只执行一次', async () => {
  let phase = 'None'
  let lobby = null
  const calls = []
  const notices = []
  const logs = []
  const request = async (_conn, apiPath, opts = {}) => {
    const method = opts.method || 'GET'
    calls.push(`${method} ${apiPath}${opts.body ? ' ' + JSON.stringify(opts.body) : ''}`)
    if (apiPath === '/lol-summoner/v1/current-summoner') return { status: 200, json: { summonerId: 1, puuid: 'p-self', gameName: '甲', tagLine: '1', summonerLevel: 10 } }
    if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: phase }
    if (apiPath === '/lol-game-queues/v1/queues') return { status: 200, json: [
      { id: 3100, gameMode: 'CLASSIC', mapId: 11, isCustom: true, queueAvailability: 'Available', name: '召唤师峡谷 自选 自定义' },
      { id: 3110, gameMode: 'CLASSIC', mapId: 11, isCustom: true, queueAvailability: 'Available', name: '召唤师峡谷 征召 自定义' },
    ] }
    if (apiPath.startsWith('/lol-match-history/v1/products/lol/current-summoner/matches')) return { status: 200, json: { games: { games: [{ gameId: 1, queueId: 3110, gameMode: 'CLASSIC', gameType: 'CUSTOM_GAME', mapId: 11 }] } } }
    if (apiPath === '/lol-lobby/v2/lobby' && method === 'GET') return lobby ? { status: 200, json: lobby } : { status: 404, json: { errorCode: 'RESOURCE_NOT_FOUND' } }
    if (apiPath === '/lol-lobby/v2/lobby' && method === 'POST') {
      phase = 'Lobby'
      lobby = {
        gameConfig: { queueId: opts.body.queueId, isCustom: true, gameMode: 'CLASSIC', customLobbyName: opts.body.customGameLobby.lobbyName, maxLobbySize: 10 },
        isLeader: true,
        localMember: { summonerId: 1, summonerName: '甲', isLeader: true },
        members: [{ summonerId: 1, summonerName: '甲', isLeader: true }],
      }
      return { status: 200, json: lobby }
    }
    if (apiPath === '/lol-lobby/v2/lobby/matchmaking/search/state') return { status: 200, json: 'Invalid' }
    return { status: 404, json: null }
  }
  const service = createClientService({
    request,
    discover: async () => ({ port: 1, token: 't' }),
    broadcast: (channel, payload) => { if (channel === 'ingame:notice') notices.push(payload) },
    now: () => 1000,
    watch: false,
    log: (line) => logs.push(line),
    getSettings: () => ({ automation: { autoCreateRoom: true } }),
  })
  service.start()
  await service.tick()
  const posts = calls.filter((c) => c.startsWith('POST /lol-lobby/v2/lobby'))
  assert.equal(posts.length, 1, '启动后只自动建一次房')
  assert.ok(posts[0].includes('"queueId":3110'), '上一局是峡谷征召自定义，使用队列 3110')
  assert.ok(posts[0].includes('"mutators":{"id":2}'))
  assert.ok(logs.some((line) => line.includes('自动建房成功')))
  assert.ok(notices.some((n) => n.type === 'auto-create' && n.ok === true && n.text.includes('召唤师峡谷 5v5 征召')))
  await service.tick()
  assert.equal(calls.filter((c) => c.startsWith('POST /lol-lobby/v2/lobby')).length, 1, '不会重复建房')
  service.stop()
})

test('client-service：自定义房一键加满按空位逐个添加人机', async () => {
  const phase = 'Lobby'
  const rawLobby = {
    isCustom: true,
    isLeader: true,
    localMember: { summonerId: 1, summonerName: '甲', isLeader: true },
    members: [{ summonerId: 1, summonerName: '甲', isLeader: true }],
    gameConfig: { isCustom: true, queueId: 3140, gameMode: 'PRACTICETOOL', maxTeamSize: 5, numberOfTeamsInLobby: 2, customTeam100: [{ summonerId: 1 }], customTeam200: [] },
  }
  const bots = Array.from({ length: 9 }, (_, i) => ({ active: true, id: i + 1, name: 'Bot' + (i + 1), botDifficulties: ['RSINTRO', 'RSBEGINNER', 'RSINTERMEDIATE'] }))
  const calls = []
  const logs = []
  const request = async (_conn, apiPath, opts = {}) => {
    const method = opts.method || 'GET'
    calls.push({ method, apiPath, body: opts.body })
    if (apiPath === '/lol-summoner/v1/current-summoner') return { status: 200, json: { summonerId: 1, puuid: 'p-self', gameName: '甲', tagLine: '1', summonerLevel: 10 } }
    if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: phase }
    if (apiPath === '/lol-game-queues/v1/queues') return { status: 200, json: [] }
    if (apiPath === '/lol-lobby/v2/lobby' && method === 'GET') return { status: 200, json: rawLobby }
    if (apiPath === '/lol-lobby/v2/lobby/matchmaking/search/state') return { status: 200, json: 'Invalid' }
    if (apiPath === '/lol-lobby/v2/lobby/custom/bots-enabled') return { status: 200, json: true }
    if (apiPath === '/lol-lobby/v2/lobby/custom/available-bots') return { status: 200, json: bots }
    if (apiPath === '/lol-lobby/v1/lobby/custom/bots' && method === 'POST') return { status: 204, json: {} }
    return { status: 404, json: null }
  }
  const service = createClientService({ request, discover: async () => ({ port: 1, token: 't' }), broadcast: () => {}, now: () => 1000, watch: false, log: (line) => logs.push(line) })
  service.start()
  await service.tick()
  const res = await service.runAction({ type: 'lobby:fillBots' })
  assert.equal(res.ok, true)
  assert.equal(res.added, 9)
  assert.equal(res.failed, 0)
  const posts = calls.filter((c) => c.apiPath === '/lol-lobby/v1/lobby/custom/bots' && c.method === 'POST')
  assert.equal(posts.length, 9)
  assert.equal(posts.filter((c) => c.body.teamId === '100').length, 4)
  assert.equal(posts.filter((c) => c.body.teamId === '200').length, 5)
  assert.ok(posts.every((c) => c.body.botDifficulty === 'RSINTERMEDIATE'))
  assert.ok(posts.every((c) => ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'].includes(c.body.position)))
  assert.equal(new Set(posts.map((c) => c.body.championId)).size, 9)
  assert.ok(logs.some((line) => line.includes('lobby:fillBots') && line.includes('添加 9/9')))
  service.stop()
})
