'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')

const hotkeys = require('../core/chat/hotkeys')
const template = require('../core/chat/template')
const taunt = require('../core/in-game/taunt')
const presets = require('../core/chat/presets')
const { sendPresetLines, createChatService, normalizeChatPhase } = require('../core/chat/service')
const { createInGameHotkeys } = require('../electron/in-game-hotkeys')
const { createChatContext } = require('../electron/chat-context')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

test('hotkey combos normalize and match modifier combinations without repeat', () => {
  assert.equal(hotkeys.normalizeHotkeyCombo('ctrl+f1'), 'Ctrl+F1')
  assert.equal(hotkeys.normalizeHotkeyCombo('alt + shift + 1'), 'Shift+Alt+1')
  assert.equal(hotkeys.normalizeHotkeyCombo('f8'), 'F8')
  assert.equal(hotkeys.parseHotkeyCombo('Ctrl+Shift'), null)
  assert.equal(hotkeys.parseHotkeyCombo('Ctrl+Nope'), null)
  assert.equal(hotkeys.parseHotkeyCombo(''), null)

  const bindings = [{ id: 'a', hotkey: 'Ctrl+F1' }, { id: 'b', hotkey: 'F8' }]
  const matcher = hotkeys.createHotkeyMatcher(() => bindings)
  assert.equal(matcher.handle(17, true), null)
  const hit = matcher.handle(112, true)
  assert.equal(hit.id, 'a')
  assert.equal(matcher.handle(112, true), null, 'held key repeat is ignored')
  assert.equal(matcher.handle(112, false), null)
  assert.equal(matcher.handle(16, true), null)
  assert.equal(matcher.handle(112, true), null, 'extra modifier prevents matching')
  assert.equal(matcher.handle(16, false), null)
  assert.equal(matcher.handle(17, false), null)
  assert.equal(matcher.handle(119, true).id, 'b')
  matcher.reset()
  assert.equal(matcher.heldCount(), 0)

  // 原生钩子透传的左右修饰键 VK（160/161 Shift、162/163 Ctrl、164/165 Alt、92 Win）统一归一
  assert.equal(hotkeys.normalizeVk(160), 16)
  assert.equal(hotkeys.normalizeVk(162), 17)
  assert.equal(hotkeys.normalizeVk(164), 18)
  assert.equal(hotkeys.normalizeVk(92), 91)
  const shiftBindings = [{ id: 's', hotkey: 'Shift+F6' }, { id: 'a', hotkey: 'Alt+F6' }]
  const leftMatcher = hotkeys.createHotkeyMatcher(() => shiftBindings)
  assert.equal(leftMatcher.handle(160, true), null)
  assert.equal(leftMatcher.handle(117, true).id, 's') // F6 = VK 117
  assert.equal(leftMatcher.handle(117, false), null)
  assert.equal(leftMatcher.handle(160, false), null)
  assert.equal(leftMatcher.handle(164, true), null)
  assert.equal(leftMatcher.handle(117, true).id, 'a')
})

test('template variables cover time, player, champion select and live game data', () => {
  const names = { names: { 103: '阿狸', 777: '永恩', 119: '德莱文' } }
  const taunts = { 103: { name: '阿狸', alias: 'Ahri' }, 777: { name: '永恩', alias: 'Yone' }, 119: { name: '德莱文', alias: 'Draven' } }
  const now = new Date(2026, 11, 21, 21, 35, 8)
  const champSelect = {
    active: true,
    queueId: 420,
    side: 'blue',
    myTeam: [
      { isSelf: true, championForStats: 103, assignedPositionLabel: '中路', team: 100 },
      { isSelf: false, championForStats: 777, team: 100 },
    ],
    theirTeam: [{ championForStats: 119, team: 200 }],
    timer: { adjustedTimeLeftInPhase: 32000, internalNowInEpochMs: now.getTime() },
  }
  const vars = template.buildTemplateVars({
    now,
    summoner: { gameName: '剑吼西风', tagLine: '76566', summonerLevel: 532 },
    phase: 'ChampSelect',
    champSelect,
    gameflow: { gameData: { queue: { id: 420, name: '单双排位' } } },
    names,
    taunts,
  })
  assert.equal(vars.time, '21:35')
  assert.equal(vars.date, '2026-12-21')
  assert.equal(vars.weekday, '星期一')
  assert.equal(vars.summoner, '剑吼西风')
  assert.equal(vars.summonerFull, '剑吼西风#76566')
  assert.equal(vars.summonerLevel, '532')
  assert.equal(vars.champion, '阿狸')
  assert.equal(vars.myChampion, '阿狸')
  assert.equal(vars.role, '中路')
  assert.equal(vars.side, '蓝色方')
  assert.equal(vars.queue, '单双排位')
  assert.equal(vars.phase, '英雄选择')
  assert.equal(vars.allies, '永恩')
  assert.equal(vars.enemies, '德莱文')
  assert.ok(Number(vars.timeLeft) >= 31 && Number(vars.timeLeft) <= 32)

  const live = {
    activePlayer: { summonerName: '剑吼西风', currentGold: 1350.4, level: 8 },
    allPlayers: [
      { summonerName: '剑吼西风', team: 'ORDER', position: 'MIDDLE', rawChampionName: 'game_character_displayname_Ahri', championName: 'Ahri', scores: { kills: 3, deaths: 2, assists: 5, creepScore: 120 } },
      { summonerName: '队友', team: 'ORDER', rawChampionName: 'game_character_displayname_Yone', championName: 'Yone', scores: { kills: 0, deaths: 0, assists: 0, creepScore: 0 } },
      { summonerName: '敌人', team: 'CHAOS', rawChampionName: 'game_character_displayname_Draven', championName: 'Draven', scores: { kills: 1, deaths: 1, assists: 0, creepScore: 90 } },
    ],
    gameData: { gameTime: 750, gameMode: 'CLASSIC', mapName: 'Map11', queue: { id: 420 } },
  }
  const inGame = template.buildTemplateVars({
    now,
    summoner: { gameName: '剑吼西风', tagLine: '76566' },
    phase: 'InProgress',
    gameflow: { gameData: { queue: { id: 420 } } },
    live,
    names,
    taunts,
  })
  assert.equal(inGame.champion, '阿狸')
  assert.equal(inGame.side, '蓝色方')
  assert.equal(inGame.role, '中路')
  assert.equal(inGame.gameTime, '12:30')
  assert.equal(inGame.level, '8')
  assert.equal(inGame.kills, '3')
  assert.equal(inGame.deaths, '2')
  assert.equal(inGame.assists, '5')
  assert.equal(inGame.kda, '4.00')
  assert.equal(inGame.cs, '120')
  assert.equal(inGame.csPerMin, '9.6')
  assert.equal(inGame.gold, '1350')
  assert.equal(inGame.gameMode, '经典模式')
  assert.equal(inGame.map, '召唤师峡谷')
  assert.equal(inGame.allies, '永恩')
  assert.equal(inGame.enemies, '德莱文')

  assert.equal(template.renderTemplate('{time} {summoner} 用了{champion}，{unknown}', vars), '21:35 剑吼西风 用了阿狸，{unknown}')
  const long = template.renderTemplateMessage('{summoner}' + 'x'.repeat(300), vars)
  assert.equal([...long].length, 200)
  assert.equal(template.cleanRenderedText('a\nb\t c'), 'a b c')
  assert.deepEqual(template.usedVariables('{time}{champion}{time}'), ['time', 'champion'])
})

test('taunt data covers champions and cycles lines by Ctrl key number', () => {
  const data = taunt.loadTauntData()
  assert.ok(Object.keys(data).length >= 170)
  const annie = data['1']
  assert.ok(Array.isArray(annie.taunt) && annie.taunt.length >= 1)
  assert.equal(taunt.pickTauntLine(1, 1, data), annie.taunt[0])
  assert.equal(taunt.pickTauntLine(1, 2, data), annie.taunt[1 % annie.taunt.length])
  assert.equal(taunt.pickTauntLine(1, 99, data), annie.taunt[98 % annie.taunt.length])
  assert.equal(taunt.pickTauntLine(0, 1, data), '')
  assert.equal(taunt.pickTauntLine(999999, 1, data), '')
  assert.equal(taunt.pickTauntLine(147, 1, data) !== undefined, true, 'champions without taunt fall back to joke/laugh or empty')
  assert.equal(taunt.tauntKeyOrdinal(49), 1)
  assert.equal(taunt.tauntKeyOrdinal(53), 5)
  assert.equal(taunt.tauntKeyOrdinal(54), 0)
})

test('presets validate and normalize per-preset hotkeys and reject duplicates', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lol-presets-'))
  try {
    const file = path.join(dir, 'presets.json')
    const saved = presets.savePresets(file, [
      { id: 'a', text: '{summoner} 来了', enabled: true, hotkey: 'ctrl+f1' },
      { id: 'b', text: '第二条', enabled: true },
    ])
    assert.equal(saved[0].hotkey, 'Ctrl+F1')
    assert.equal(saved[1].hotkey, '')
    assert.equal(presets.loadPresets(file)[0].hotkey, 'Ctrl+F1')
    assert.throws(() => presets.savePresets(file, [
      { id: 'a', text: 'x', hotkey: 'F8' },
      { id: 'b', text: 'y', hotkey: 'f8' },
    ]), /已被其他预设占用/)
    assert.throws(() => presets.savePresets(file, [{ id: 'a', text: 'x', hotkey: 'Ctrl+Nope' }]), /格式不支持/)
    assert.equal(presets.loadPresets(file)[0].text, '{summoner} 来了', 'invalid save keeps previous file')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('chat service normalizes LCU phases and forwards channel/purpose for in-game sends', async () => {
  assert.equal(normalizeChatPhase('ChampSelect'), 'champ-select')
  assert.equal(normalizeChatPhase('Lobby'), 'lobby')
  assert.equal(normalizeChatPhase('InProgress'), 'in-game')
  assert.equal(normalizeChatPhase('Reconnect'), 'in-game')
  assert.equal(normalizeChatPhase('EndOfGame'), 'endofgame')
  assert.equal(normalizeChatPhase('"ChampSelect"'), 'champ-select')

  const sent = []
  const service = createChatService({
    discoverContext: async () => ({
      phase: 'ChampSelect',
      summonerId: 42,
      conversations: [{ id: 'bp', type: 'championSelect', name: '英雄选择' }],
    }),
    chatApi: { chatSend: async (...args) => { sent.push(args); return {} } },
    getGamePid: async () => 1,
    sleep: async () => {},
  })
  const result = await service.sendLines(['{time} 准备好了'])
  assert.equal(result.ok, true)
  assert.equal(sent[0][0], 'bp')
  assert.equal(sent[0][1], '{time} 准备好了')
  await service.sendLcuMessage('阵营提示')
  assert.equal(sent[1][1], '阵营提示')

  const inGame = []
  const gameService = createChatService({
    discoverContext: async () => ({ phase: 'InProgress', summonerId: 42, conversations: [] }),
    chatApi: { chatSend: async () => ({}) },
    sendInGame: async (lines, options) => { inGame.push({ lines, options }); return { ok: true, sent: 1, results: [], transport: 'kotone' } },
    sleep: async () => {},
  })
  const tauntResult = await gameService.sendLines(['嘲讽！'], { channel: 'all', purpose: 'taunt' })
  assert.equal(tauntResult.ok, true)
  assert.equal(inGame[0].lines[0], '嘲讽！')
  assert.equal(inGame[0].options.channel, 'all')
  assert.equal(inGame[0].options.purpose, 'taunt')

  const unsupported = createChatService({
    discoverContext: async () => ({ phase: 'EndOfGame', summonerId: 1, conversations: [] }),
    chatApi: { chatSend: async () => ({}) },
  })
  const failed = await unsupported.sendLines(['x'])
  assert.equal(failed.ok, false)
  assert.match(failed.results[0].error, /当前阶段不能发送聊天/)
  await assert.rejects(() => unsupported.sendLcuMessage('x'), /当前不在大厅或选人阶段/)
})

test('chat context collects LCU and live client variables', async () => {
  const names = { names: { 103: '阿狸' } }
  const taunts = { 103: { name: '阿狸', alias: 'Ahri' } }
  const now = new Date(2026, 11, 21, 10, 5, 0)
  const makeContext = (phase, live) => createChatContext({
    discover: async () => ({ port: 1, token: 't', summoner: { puuid: 'Me', gameName: '剑吼西风', tagLine: '76566' } }),
    request: async (_conn, apiPath) => {
      if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: phase }
      if (apiPath === '/lol-gameflow/v1/session') return { status: 200, json: { gameData: { queue: { id: 420, name: '单双排位' } } } }
      if (apiPath === '/lol-summoner/v1/current-summoner') return { status: 200, json: { gameName: '剑吼西风', tagLine: '76566', summonerLevel: 532 } }
      if (apiPath === '/lol-champ-select/v1/session') {
        return {
          status: 200,
          json: {
            localPlayerCellId: 2,
            myTeam: [
              { cellId: 1, puuid: 'a', team: 1, championId: 777, assignedPosition: 'top' },
              { cellId: 2, puuid: 'Me', team: 1, championId: 103, assignedPosition: 'middle' },
            ],
            theirTeam: [{ cellId: 6, team: 2, championId: 119 }],
            timer: { adjustedTimeLeftInPhase: 25000, internalNowInEpochMs: now.getTime() },
          },
        }
      }
      return { status: 404, json: null }
    },
    fetchLive: async () => live,
    now: () => now,
    names,
    taunts,
  })

  const inSelect = await makeContext('ChampSelect', null).collect()
  assert.equal(inSelect.time, '10:05')
  assert.equal(inSelect.summoner, '剑吼西风')
  assert.equal(inSelect.summonerFull, '剑吼西风#76566')
  assert.equal(inSelect.champion, '阿狸')
  assert.equal(inSelect.queue, '单双排位')
  assert.equal(inSelect.side, '蓝色方')
  assert.equal(inSelect.role, '中路')
  assert.equal(inSelect.timeLeft, '25')

  const live = {
    activePlayer: { summonerName: '剑吼西风', currentGold: 500, level: 3 },
    allPlayers: [{ summonerName: '剑吼西风', team: 'ORDER', position: 'MIDDLE', rawChampionName: 'game_character_displayname_Ahri', scores: { kills: 1, deaths: 0, assists: 2, creepScore: 30 } }],
    gameData: { gameTime: 300, gameMode: 'CLASSIC', mapName: 'Map11' },
  }
  const inGame = await makeContext('InProgress', live).collect()
  assert.equal(inGame.champion, '阿狸')
  assert.equal(inGame.gameTime, '5:00')
  assert.equal(inGame.kills, '1')
  assert.equal(inGame.assists, '2')
  assert.equal(inGame.gold, '500')

  const offline = await createChatContext({
    discover: async () => null,
    request: async () => ({ status: 404 }),
    fetchLive: async () => null,
    now: () => now,
    names,
    taunts,
  }).collect()
  assert.equal(offline.time, '10:05')
  assert.equal(offline.summoner, '')
})

test('in-game hotkey service fires preset bindings and Ctrl+1..5 taunts', () => {
  const input = new EventEmitter()
  input.isInstalled = false
  input.install = () => { input.isInstalled = true }
  input.uninstall = () => { input.isInstalled = false }
  let released = 0
  const nativeInputService = {
    acquire: () => () => { released += 1 },
    get instance() { return input },
  }
  const presetCalls = []
  const tauntCalls = []
  const settings = { inGameSend: { tauntEnabled: true } }
  let foreground = true
  const service = createInGameHotkeys({
    nativeInputService,
    getBindings: () => [{ id: 'p1', hotkey: 'Ctrl+F1', text: '预设一' }],
    getSettings: () => settings,
    isGameForeground: () => foreground,
    onPreset: (binding) => presetCalls.push(binding.id),
    onTaunt: (ordinal) => tauntCalls.push(ordinal),
  })
  assert.equal(service.start(), true)
  const emit = (keyCode, isDown) => input.emit('keyEvent', { keyCode, isDown })
  emit(17, true)
  emit(112, true)
  emit(112, true)
  emit(112, false)
  assert.deepEqual(presetCalls, ['p1'])
  emit(16, true)
  emit(112, true)
  emit(112, false)
  emit(16, false)
  assert.deepEqual(presetCalls, ['p1'], 'extra modifier blocks binding')
  emit(17, false)
  emit(49, true)
  emit(49, false)
  assert.deepEqual(tauntCalls, [], 'Ctrl is no longer held')
  emit(17, true)
  emit(49, true)
  emit(49, true)
  emit(49, false)
  emit(53, true)
  emit(53, false)
  emit(17, false)
  assert.deepEqual(tauntCalls, [1, 5])
  foreground = false
  emit(17, true)
  emit(50, true)
  emit(50, false)
  emit(17, false)
  assert.deepEqual(tauntCalls, [1, 5], 'taunt requires game foreground')
  settings.inGameSend.tauntEnabled = false
  foreground = true
  emit(17, true)
  emit(50, true)
  emit(50, false)
  emit(17, false)
  assert.deepEqual(tauntCalls, [1, 5], 'taunt disabled in settings')
  service.stop()
  assert.equal(released, 1)
  emit(17, true)
  emit(112, true)
  assert.deepEqual(presetCalls, ['p1'], 'stopped service ignores events')
})

test('in-game hotkey service installs global hook only when bindings or taunt need it', () => {
  const input = new EventEmitter()
  input.isInstalled = false
  input.install = () => { input.isInstalled = true }
  input.uninstall = () => { input.isInstalled = false }
  let acquired = 0
  let released = 0
  const nativeInputService = {
    acquire: () => { acquired += 1; return () => { released += 1 } },
    get instance() { return input },
  }
  let bindings = []
  const settings = { inGameSend: { tauntEnabled: false } }
  const service = createInGameHotkeys({
    nativeInputService,
    getBindings: () => bindings,
    getSettings: () => settings,
    isGameForeground: () => true,
  })
  assert.equal(service.start(), false, '默认没有预设快捷键和嘲讽时不应安装全局钩子')
  assert.equal(acquired, 0)
  bindings = [{ id: 'p1', hotkey: 'Ctrl+F1', text: '预设一' }]
  assert.equal(service.sync(), true)
  assert.equal(acquired, 1)
  assert.equal(service.running, true)
  bindings = []
  assert.equal(service.sync(), false)
  assert.equal(released, 1)
  assert.equal(service.running, false)
  settings.inGameSend.tauntEnabled = true
  assert.equal(service.sync(), true)
  assert.equal(acquired, 2)
  service.stop()
  assert.equal(service.running, false)
})

test('sendPresetLines forwards channel and purpose options to send handler', async () => {
  const seen = []
  const result = await sendPresetLines(['x'], {
    channel: 'all',
    purpose: 'taunt',
    send: async (line, options) => { seen.push({ line, options }); return { ok: true } },
  })
  assert.equal(result.ok, true)
  assert.equal(seen[0].options.channel, 'all')
  assert.equal(seen[0].options.purpose, 'taunt')
})
