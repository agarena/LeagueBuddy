'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const EventEmitter = require('node:events')

const { createSendPresetsService, registerSendPresetsIpc } = require('../electron/send-presets-service')
const { createInGameHotkeys } = require('../electron/in-game-hotkeys')

function makeFakeSummary(gameId, championId = 103) {
  return {
    gameId,
    source: 'sgp',
    data: {
      json: {
        gameId, mapId: 11, queueId: 420, gameType: 'MATCHED_GAME', gameMode: 'CLASSIC',
        gameCreation: 1700000000000 - gameId, gameDuration: 1800,
        teams: [],
        participants: [{
          puuid: 'me', gameName: '星河入梦', tagLine: '1001', championId, teamId: 100,
          spell1Id: 4, spell2Id: 7, position: 'MIDDLE', individualPosition: 'MIDDLE',
          kills: 8, deaths: 2, assists: 6, win: true,
          stats: {
            kills: 8, deaths: 2, assists: 6, win: true, champLevel: 18,
            totalDamageDealtToChampions: 24000, goldEarned: 15000, visionScore: 35,
            totalMinionsKilled: 180, timeCCingOthers: 20, totalDamageTaken: 12000, totalDamageToTowers: 4000, totalHeal: 1000,
          },
        }],
      },
    },
  }
}

function makeService(t, overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lqb-sp-svc-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const events = []
  const lcuSent = []
  const keyboardSent = []

  const myTeam = [
    { puuid: 'me', championId: 103, assignedPosition: 'MIDDLE', isSelf: true },
    { puuid: 'mate', championId: 64, assignedPosition: 'JUNGLE' },
  ]
  const theirTeam = [
    { puuid: 'enemy1', championId: 145, assignedPosition: 'BOTTOM' },
  ]

  const svc = createSendPresetsService({
    userDataDir: dir,
    clientService: {
      getState: () => ({
        phase: overrides.phase || 'ChampSelect',
        summoner: { puuid: 'me' },
        champSelect: {
          active: true, side: 'blue', myTeam, theirTeam,
        },
        lobby: null,
      }),
    },
    inGameService: {
      getState: () => ({ phase: overrides.phase || 'ChampSelect' }),
      getPanel: () => null,
      getPartyState: () => ({ ally: { me: { id: 1, size: 2 }, mate: { id: 1, size: 2 } }, enemy: {} }),
    },
    chatService: {
      sendLcuMessage: async (text) => { lcuSent.push(text); return { transport: 'lcu' } },
    },
    nativeInputService: { acquire: () => () => {} },
    getPlayerSummoners: async () => ({
      players: {
        me: { gameName: '星河入梦', tagLine: '1001' },
        mate: { gameName: '北巷听风', tagLine: '2345' },
        enemy1: { gameName: '峡谷猎手', tagLine: '3301' },
      },
    }),
    lcuRequest: async () => ({ status: 200, json: { myTeam: [{ puuid: 'mate', spell1Id: 11, spell2Id: 4 }], theirTeam: [] } }),
    getConnection: async () => ({ port: 1234, token: 'x' }),
    nativeStatus: { available: true, shortcutReason: '' },
    isElevated: () => true,
    analysisProvider: {
      getAnalysisForPlayers: async (players, { mode }) => {
        const out = {}
        for (const p of players) {
          out[p.puuid] = {
            count: 20,
            winLoss: { all: { count: 20, winRate: 0.6 } },
            summary: { avgKda: 4.2, avgSoloKills: 1.5 },
            positions: { MIDDLE: 18, TOP: 2 },
            champions: { [p.championId]: { championId: p.championId, winLoss: { all: { count: 6, winRate: 0.66 } }, summary: { avgKda: 4.2 }, positions: { MIDDLE: 6 }, jungle: { gamesAnalyzed: 6, avgTopZonePercentage: 0.5, avgMidZonePercentage: 0.3, avgBotZonePercentage: 0.2 } } },
            jungle: { gamesAnalyzed: 6, avgTopZonePercentage: 0.5, avgMidZonePercentage: 0.3, avgBotZonePercentage: 0.2 },
          }
        }
        return out
      },
    },
    sendExecutor: overrides.sendExecutor || {
      sendLines: async (lines) => {
        if (overrides.phase && overrides.phase !== 'ChampSelect' && overrides.phase !== 'Lobby' && overrides.phase !== 'InProgress') {
          return { ok: false, sent: 0, error: '仅可在英雄选择、房间或游戏内使用' }
        }
        keyboardSent.push(lines)
        return { ok: true, sent: lines.length }
      },
      cancelCurrent: () => ({ ok: true }),
    },
    broadcast: (channel, payload) => events.push({ channel, payload }),
    syncHotkeys: overrides.syncHotkeys || (() => {}),
    ...overrides.extra,
  })
  return { svc, events, lcuSent, keyboardSent }
}

test('服务组装上下文、运行三预设与自定义脚本 dryRun，快捷键绑定去重并排除保留键', async (t) => {
  const { svc } = makeService(t, { syncHotkeys: () => {} })
  svc.store.update({ cancelShortcut: 'Alt+F4' }) // 保留键不应进入绑定列表（UI 也会拦截）
  const snap = svc.getStateSnapshot()
  await svc.refreshContext({ emit: false })

  const ctx = svc.getContextSync()
  assert.equal(ctx.gamePhase, 'champ-select')
  assert.equal(ctx.canSend, true)
  assert.equal(ctx.teams.length, 2)
  assert.equal(ctx.teams[0].primaryLabel, '我方')
  assert.deepEqual(ctx.selection.premadeIndices, [1])
  // 队友 mate 被识别为打野（position JUNGLE），我方默认全部勾选
  assert.deepEqual(ctx.selection.junglePuuids, ['mate'])

  const ratingLines = await svc.dryRun({ kind: 'rating', target: 'friendly' })
  assert.equal(ratingLines.length, 2)
  assert.ok(ratingLines[0].startsWith('阿狸：20场对局') || ratingLines[0].startsWith('九尾妖狐：20场对局'), ratingLines[0])
  assert.ok(ratingLines[0].includes('胜率60%') && ratingLines[0].includes('KDA4.20') && ratingLines[0].includes('场均单杀1.5'))

  const premadeLines = await svc.dryRun({ kind: 'premade', target: 'all' })
  assert.ok(premadeLines[0].startsWith('蓝方开黑：['))

  // 自定义脚本错误红点与代码保存清除
  const items = svc.store.get().customTemplateItems
  svc.updateState({
    customTemplateItems: items.map((it, i) => (i === 0 ? { ...it, code: 'function getMessages(ctx){ throw new Error("bad"); }' } : it)),
  })
  const updatedCustom = svc.store.get().customTemplateItems
  await assert.rejects(() => svc.dryRun({ kind: 'custom', id: updatedCustom[0].id, target: 'all' }), (e) => e.message === 'Template execution failed')
  assert.equal(svc.getStateSnapshot().lastErrors[updatedCustom[0].id].stage, 'execute')
  assert.ok(svc.getStateSnapshot().lastErrors[updatedCustom[0].id].causeText.includes('bad'))

  // 只改标题不清错误；改代码清除错误（与 Akari updateItem 一致）
  svc.updateState({ customTemplateItems: svc.store.get().customTemplateItems.map((it) => (it.id === updatedCustom[0].id ? { ...it, title: '改名' } : it)) })
  assert.ok(svc.getStateSnapshot().lastErrors[updatedCustom[0].id])
  svc.updateState({ customTemplateItems: svc.store.get().customTemplateItems.map((it) => (it.id === updatedCustom[0].id ? { ...it, code: 'function getMessages(ctx){ return ["hello"]; }' } : it)) })
  assert.equal(svc.getStateSnapshot().lastErrors[updatedCustom[0].id], undefined)
  assert.deepEqual(await svc.dryRun({ kind: 'custom', id: updatedCustom[0].id, target: 'friendly' }), ['hello'])

  // 绑定列表：合并三目标快捷键 + 固定文案 + 取消快捷键
  svc.updateState({
    ratingPresetOptions: { targetShortcuts: { friendly: 'Ctrl+F1' } },
    cancelShortcut: 'Ctrl+F1', // 与表现评分冲突时只保留一条
    fixedTextPresetItems: [{ id: 'fx1', title: '稳住', content: '稳住发育', shortcut: 'Alt+F2' }],
  })
  const binds = svc.getHotkeyBindings()
  const hotkeys = binds.map((b) => b.hotkey)
  assert.equal(hotkeys.length, new Set(hotkeys).size, '快捷键不得重复绑定')
  assert.ok(!hotkeys.includes('Alt+F4'), '保留键不得进入全局钩子绑定')
  assert.ok(hotkeys.includes('Alt+F2'))
  assert.ok(binds.some((b) => b.isCancel))
})

test('跨阶段真实发送：选人阶段合并单条 LCU 消息，非可发送阶段抛错，取消快捷键立即中止', async (t) => {
  let sentLines = null
  const cancelCalls = []
  const fakeSender = {
    sendLines: async (lines) => { sentLines = lines; return { ok: true, sent: lines.length } },
    cancelCurrent: () => { cancelCalls.push(1); return { ok: true, cancelled: true } },
  }
  const { svc, events } = makeService(t, { sendExecutor: fakeSender })

  const res = await svc.sendPreset({ kind: 'fixed', id: svc.store.get().fixedTextPresetItems[0].id })
  assert.equal(res.ok, true)
  assert.equal(res.empty, false)
  assert.ok(sentLines.length > 0)

  // 取消快捷键立即调用 cancelCurrent
  await svc.handleHotkey({ isSendPreset: true, isCancel: true })
  assert.equal(cancelCalls.length, 1)

  // 快捷键触发普通预设时广播 ingame:notice 提示一次
  events.length = 0
  await svc.handleHotkey({ isSendPreset: true, isCancel: false, sendPayload: { kind: 'premade', target: 'friendly' } })
  const notices = events.filter((e) => e.channel === 'ingame:notice')
  assert.equal(notices.length, 1)
  assert.match(notices[0].payload.text, /^已提交发送 \(组队状况 → /)

  // 脚本失败快捷键通知一次失败提示
  events.length = 0
  const cid = svc.store.get().customTemplateItems[0].id
  svc.updateState({ customTemplateItems: svc.store.get().customTemplateItems.map((it) => (it.id === cid ? { ...it, code: 'const x = ;' } : it)) })
  await svc.handleHotkey({ isSendPreset: true, sendPayload: { kind: 'custom', id: cid, target: 'all' } })
  const failNotices = events.filter((e) => e.channel === 'ingame:notice')
  assert.equal(failNotices.length, 1)
  assert.equal(failNotices[0].payload.ok, false)

  // IPC 注册检查
  const handlers = {}
  registerSendPresetsIpc((ch, fn) => { handlers[ch] = fn }, svc)
  assert.equal(typeof handlers['send-presets:get'], 'function')
  assert.equal(typeof handlers['send-presets:update'], 'function')
  assert.equal(typeof handlers['send-presets:dryRun'], 'function')
  assert.equal(typeof handlers['send-presets:send'], 'function')
})

test('默认预绑快捷键进入绑定列表，手动清除后不复活', (t) => {
  const { svc } = makeService(t)
  const fresh = svc.getHotkeyBindings()
  const byHotkey = new Map(fresh.map((b) => [b.hotkey, b]))
  assert.deepEqual(byHotkey.get('F6')?.sendPayload, { kind: 'rating', target: 'friendly' })
  assert.deepEqual(byHotkey.get('F8')?.sendPayload, { kind: 'rating', target: 'all' })
  assert.deepEqual(byHotkey.get('Shift+F6')?.sendPayload, { kind: 'jungle', target: 'friendly' })
  assert.deepEqual(byHotkey.get('Alt+F8')?.sendPayload, { kind: 'premade', target: 'all' })

  svc.updateState({ ratingPresetOptions: { targetShortcuts: { friendly: null } } })
  assert.ok(!svc.getHotkeyBindings().some((b) => b.hotkey === 'F6'), '清除后全局绑定列表同步移除')
  assert.equal(svc.store.get().ratingPresetOptions.targetShortcuts.enemy, 'F7', '其他目标默认键不受影响')
})

test('in-game-hotkeys 对齐 last-active 全键松开触发、组合替换、左右修饰键归一、取消按下即触发', () => {
  const input = new EventEmitter()
  input.isInstalled = true
  input.install = () => { input.isInstalled = true }
  const nativeInputService = { acquire: () => () => {}, get instance() { return input } }
  const fired = []

  const hk = createInGameHotkeys({
    nativeInputService,
    presetTriggerOnKeyUp: true,
    getBindings: () => [
      { id: 'sp-1', hotkey: 'Ctrl+F8', isSendPreset: true },
      { id: 'sp-shift-f6', hotkey: 'Shift+F6', isSendPreset: true },
      { id: 'sp-alt-f6', hotkey: 'Alt+F6', isSendPreset: true },
      { id: 'sp-cancel', hotkey: 'F9', isSendPreset: true, isCancel: true },
    ],
    getSettings: () => ({ inGameSend: { tauntEnabled: false } }),
    onPreset: (b) => fired.push(b.id),
  })
  assert.equal(hk.start(), true)
  const down = (vk) => input.emit('keyEvent', { keyCode: vk, isDown: true })
  const up = (vk) => input.emit('keyEvent', { keyCode: vk, isDown: false })

  down(17); down(119) // Ctrl+F8 按下时不触发
  assert.deepEqual(fired, [])
  up(119) // 仅松开主键、Ctrl 未松开时不触发
  assert.deepEqual(fired, [])
  up(17) // 所有按键全部松开后触发一次
  assert.deepEqual(fired, ['sp-1'])

  // 取消快捷键按下立即触发（无需松开）
  down(120)
  assert.deepEqual(fired, ['sp-1', 'sp-cancel'])
  up(120)
  assert.deepEqual(fired, ['sp-1', 'sp-cancel'])

  // 左 Shift(160) + F6(117)、左 Alt(164) + F6(117) 走同一默认组合
  down(160); down(117); up(117); up(160)
  assert.deepEqual(fired, ['sp-1', 'sp-cancel', 'sp-shift-f6'])
  down(164); down(117); up(117); up(164)
  assert.deepEqual(fired, ['sp-1', 'sp-cancel', 'sp-shift-f6', 'sp-alt-f6'])

  // 主键松开后若中途按下新的未绑定非修饰键（替换候选组合），全部松开也不触发旧组合
  down(17); down(119); up(119); down(71); up(71); up(17)
  assert.deepEqual(fired, ['sp-1', 'sp-cancel', 'sp-shift-f6', 'sp-alt-f6'])
  hk.stop()
})
