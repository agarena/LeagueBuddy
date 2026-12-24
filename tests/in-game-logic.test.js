'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const {
  createInputLock,
  normalizeInGameSendLines,
  waitModifiersReleased,
  withChannelKey,
  createInGameSender,
} = require('../core/chat/in-game-send')
const {
  computeCalibratedDelayMs,
  timerSnapshot,
  analyzeActions,
  planAutoPickBan,
} = require('../core/in-game/auto-pick-ban')
const {
  PLAY_AGAIN_DELAYS,
  playAgainDelayFor,
  readyCheckDecision,
  readyCheckDeclinedBySelf,
  autoStartDecision,
  playAgainDecision,
} = require('../core/in-game/lobby-automation')
const autoStartPause = require('../core/in-game/auto-start-pause')
const {
  parseChampSelectState,
  sideHintText,
  sideLabel,
  roleKeyForPosition,
  mergeOverlayPayload,
} = require('../core/in-game/champ-select')

test('in-game send lines normalize newlines, drop empties and cap 10 lines / 200 chars', () => {
  const lines = normalizeInGameSendLines('  第一条 \n\n第二条\r\n' + 'x'.repeat(260) + '\n' + Array.from({ length: 12 }, (_, i) => `L${i}`).join('\n'))
  assert.equal(lines.length, 10)
  assert.equal(lines[0], '第一条')
  assert.equal(lines[1], '第二条')
  assert.equal(lines[2].length, 200)
  assert.deepEqual(normalizeInGameSendLines(' \n '), [])
  assert.equal(withChannelKey('Enter', 'team'), 'Enter')
  assert.equal(withChannelKey('Enter', 'all'), 'Shift+Enter')
  assert.equal(withChannelKey('Ctrl+Enter', 'all'), 'Ctrl+Enter')
})

test('in-game sender follows Kotone sequence with block window, modifiers, delays and clipboard restore', async () => {
  const events = []
  let clipboardValue = '旧剪贴板'
  let modifierDown = true
  const ops = {
    keyDownUp: (key) => events.push(`key:${key}`),
    sendUnicode: (text) => events.push(`unicode:${text}`),
    modifierKeysDown: () => modifierDown,
    beginSendWindow: (ms) => events.push(`window:begin:${ms}`),
    endSendWindow: () => events.push('window:end'),
    clipboardSave: (text) => {
      events.push(`clip:save:${text}`)
      const old = clipboardValue
      clipboardValue = text
      return () => {
        events.push(`clip:restore:${old}`)
        clipboardValue = old
      }
    },
  }
  let sleeps = 0
  const sleep = async (ms) => {
    sleeps += 1
    events.push(`sleep:${ms}`)
    if (sleeps >= 1) modifierDown = false
  }
  const lock = createInputLock()
  const sender = createInGameSender({
    ops,
    sleep,
    lock,
    settings: {
      openChatKey: 'Enter',
      sendKey: 'Enter',
      preOpenDelayMs: 20,
      prePasteDelayMs: 20,
      preSendDelayMs: 100,
      preferClipboardPaste: false,
      blockKeyProtection: true,
      lineIntervalMs: 65,
    },
  })
  const result = await sender.sendLines(['第一句', '第二句'])
  assert.equal(result.ok, true)
  assert.equal(result.sent, 2)
  assert.deepEqual(result.results.map((r) => r.status), ['sent', 'sent'])
  assert.equal(events[0], 'window:begin:600')
  assert.ok(events.includes('key:Enter'))
  assert.ok(events.includes('unicode:第一句'))
  assert.ok(events.includes('sleep:65'))
  assert.equal(events[events.length - 1], 'window:end')
  assert.equal(lock.isLocked(), false)

  events.length = 0
  clipboardValue = '旧剪贴板'
  const pasteSender = createInGameSender({
    ops,
    sleep,
    lock,
    settings: {
      openChatKey: 'Enter',
      sendKey: 'Enter',
      preOpenDelayMs: 20,
      prePasteDelayMs: 20,
      preSendDelayMs: 100,
      preferClipboardPaste: true,
      blockKeyProtection: true,
      lineIntervalMs: 0,
    },
  })
  const pasteResult = await pasteSender.sendLines(['粘贴内容'])
  assert.equal(pasteResult.ok, true)
  assert.ok(events.includes('key:Ctrl+V'))
  assert.ok(events.includes('clip:save:粘贴内容'))
  assert.ok(events.includes('clip:restore:旧剪贴板'))
  assert.equal(clipboardValue, '旧剪贴板')
})

test('in-game sender stops on foreground loss and cancellation without resending', async () => {
  const events = []
  let foreground = true
  const ops = {
    keyDownUp: (key) => {
      events.push(`key:${key}`)
      if (key === 'Enter') foreground = false
    },
    sendUnicode: (text) => events.push(`unicode:${text}`),
    modifierKeysDown: () => false,
    beginSendWindow: () => events.push('window:begin'),
    endSendWindow: () => events.push('window:end'),
  }
  const sleep = async (ms) => events.push(`sleep:${ms}`)
  const sender = createInGameSender({
    ops,
    sleep,
    settings: { preOpenDelayMs: 0, preSendDelayMs: 0, lineIntervalMs: 0 },
    lock: createInputLock(),
  })
  const result = await sender.sendLines(['a', 'b', 'c'], { isForeground: () => foreground })
  assert.equal(result.ok, false)
  assert.equal(result.sent, 1)
  assert.equal(result.results[0].status, 'sent')
  assert.equal(result.results[1].status, 'failed')
  assert.equal(result.results[1].code, 'FOREGROUND_LOST')
  assert.equal(result.results[2].status, 'skipped')
  assert.equal(events.filter((e) => e.startsWith('unicode:')).length, 1)
})

test('input lock queues FIFO, times out and supports abort', async () => {
  const lock = createInputLock()
  const release1 = await lock.acquire({ purpose: 'chat', waitMs: 100 })
  assert.equal(lock.isLocked(), true)
  const order = []
  const p2 = lock.acquire({ purpose: 'chat', waitMs: 1000 }).then((release) => {
    order.push('second')
    return release
  })
  const p3 = lock.acquire({ purpose: 'chat', waitMs: 1000 }).then((release) => {
    order.push('third')
    return release
  })
  release1()
  const release2 = await p2
  release2()
  const release3 = await p3
  release3()
  assert.deepEqual(order, ['second', 'third'])
  assert.equal(lock.isLocked(), false)

  const holder = await lock.acquire({ purpose: 'chat', waitMs: 100 })
  await assert.rejects(() => lock.acquire({ purpose: 'chat', waitMs: 10 }), /超时/)
  const controller = new AbortController()
  const waiting = lock.acquire({ purpose: 'chat', waitMs: 1000, signal: controller.signal })
  controller.abort()
  await assert.rejects(() => waiting, (error) => error.code === 'ABORTED')
  holder()
  assert.equal(lock.getWaiting(), 0)
  assert.equal(lock.isLocked(), false)
})

test('modifier wait returns once keys release or after timeout', async () => {
  let down = true
  let sleeps = 0
  const ok = await waitModifiersReleased({
    isModifierDown: () => down,
    timeoutMs: 100,
    pollMs: 10,
    sleep: async () => { sleeps += 1; down = false },
  })
  assert.equal(ok, true)
  assert.equal(sleeps, 1)
  const timedOut = await waitModifiersReleased({
    isModifierDown: () => true,
    timeoutMs: 0,
    sleep: async () => {},
  })
  assert.equal(timedOut, false)
})

function sessionWith({ actions, localCellId = 1, timer = { adjustedTimeLeftInPhase: 30000, internalNowInEpochMs: 1000, totalTimeInPhase: 30000 }, assignedPosition = 'top' } = {}) {
  return {
    localPlayerCellId: localCellId,
    myTeam: [{ cellId: localCellId, assignedPosition }],
    actions,
    timer,
  }
}

test('auto pick/ban follows Akari states and strategies', () => {
  const config = { enabled: true, mode: 'show-and-lock-in', pickDelayMs: 0, banDelayMs: 0, picks: { top: [266], jungle: [], mid: [], bottom: [], utility: [] }, bans: [103] }
  const planning = sessionWith({
    actions: [[{ id: 1, actorCellId: 1, type: 'pick', championId: 0, completed: false, isInProgress: false }]],
  })
  const intent = planAutoPickBan({ session: planning, config, now: 1000 })
  assert.equal(intent.kind, 'pick-intent')
  assert.deepEqual(intent.body, { championId: 266 })

  // 客户端 PLANNING 阶段会把第一个 ban 标成 isInProgress，自动选人也不能把它当成本地禁用
  const planningWithBan = sessionWith({
    actions: [
      [{ id: 10, actorCellId: 1, type: 'ban', championId: 0, completed: false, isInProgress: true }],
      [{ id: 11, actorCellId: -1, type: 'ten_bans_reveal', championId: 0, completed: false, isInProgress: false }],
      [{ id: 12, actorCellId: 1, type: 'pick', championId: 0, completed: false, isInProgress: false }],
    ],
    timer: { phase: 'PLANNING', adjustedTimeLeftInPhase: 14000, internalNowInEpochMs: 1000, totalTimeInPhase: 15000 },
  })
  const planningInfo = analyzeActions(planningWithBan)
  assert.equal(planningInfo.isPlanningPhase, true)
  assert.equal(planningInfo.localAction, null)
  const planningPlan = planAutoPickBan({ session: planningWithBan, config, now: 1000 })
  assert.equal(planningPlan.kind, 'pick-intent', '准备阶段只能预选，不能自动禁用')

  const myPick = sessionWith({
    actions: [[{ id: 2, actorCellId: 1, type: 'pick', championId: 0, completed: false, isInProgress: true }]],
  })
  const complete = planAutoPickBan({ session: myPick, config: { ...config, mode: 'lock-in-immediately' }, now: 1000 })
  assert.equal(complete.kind, 'complete-pick')
  assert.deepEqual(complete.body, { championId: 266, completed: true })

  const showOnly = planAutoPickBan({ session: myPick, config: { ...config, mode: 'just-show' }, now: 1000 })
  assert.equal(showOnly.kind, 'show-pick')
  assert.deepEqual(showOnly.body, { championId: 266, completed: false })
  assert.equal(planAutoPickBan({ session: myPick, config: { ...config, enabled: false }, now: 1000 }), null)

  const myBan = sessionWith({
    actions: [[{ id: 3, actorCellId: 1, type: 'ban', championId: 0, completed: false, isInProgress: true }]],
  })
  const ban = planAutoPickBan({ session: myBan, config, now: 1000 })
  assert.equal(ban.kind, 'show-ban')
  assert.deepEqual(ban.body, { championId: 103, completed: false })
  const shownBan = sessionWith({
    actions: [[{ id: 3, actorCellId: 1, type: 'ban', championId: 103, completed: false, isInProgress: true }]],
  })
  const banLock = planAutoPickBan({ session: shownBan, config, now: 1000 })
  assert.equal(banLock.kind, 'complete-ban')
  assert.deepEqual(banLock.body, { championId: 103, completed: true })
})

test('auto pick/ban delay calibration never exceeds remaining time', () => {
  assert.equal(computeCalibratedDelayMs({ configuredDelayMs: 5000, targetOffsetMs: 10000, elapsedMs: 2000, remainingMs: 20000 }), 5000)
  assert.equal(computeCalibratedDelayMs({ configuredDelayMs: 5000, targetOffsetMs: 500, elapsedMs: 2000, remainingMs: 20000 }), 0)
  assert.equal(computeCalibratedDelayMs({ configuredDelayMs: 5000, targetOffsetMs: 10000, elapsedMs: 2000, remainingMs: 1000 }), 1000)
  const snap = timerSnapshot({ adjustedTimeLeftInPhase: 10000, internalNowInEpochMs: 1000, totalTimeInPhase: 30000 }, 4000)
  assert.equal(snap.remainingMs, 7000)
  assert.equal(snap.elapsedMs, 23000)
  const pick = sessionWith({
    actions: [[{ id: 4, actorCellId: 1, type: 'pick', championId: 0, completed: false, isInProgress: true }]],
    timer: { adjustedTimeLeftInPhase: 10000, internalNowInEpochMs: 1000, totalTimeInPhase: 30000 },
  })
  const plan = planAutoPickBan({ session: pick, config: { enabled: true, mode: 'show-and-lock-in', pickDelayMs: 2500, picks: { top: [266], jungle: [], mid: [], bottom: [], utility: [] } }, now: 2000 })
  assert.equal(plan.kind, 'show-pick')
  assert.equal(plan.delayMs, 0, 'first request shows the champion immediately')
  const shownSession = { ...pick, actions: [[{ id: 4, actorCellId: 1, type: 'pick', championId: 266, completed: false, isInProgress: true }]] }
  const waiting = planAutoPickBan({ session: shownSession, config: { enabled: true, mode: 'show-and-lock-in', pickDelayMs: 2500, picks: { top: [266], jungle: [], mid: [], bottom: [], utility: [] } }, now: 2000 })
  assert.equal(waiting.kind, 'wait-then-complete-pick')
  assert.equal(waiting.delayMs, 2500)
  const info = analyzeActions(pick)
  assert.equal(info.isPickingNow, true)
  assert.equal(info.localActionInProgress, true)
})

test('lobby automation decisions: ready check, auto start and play again timings', () => {
  const settings = { automation: { autoAccept: true, autoStartMatchmaking: true, autoReturnToLobby: true } }
  assert.deepEqual(readyCheckDecision({ readyCheck: { state: 'InProgress', playerResponse: 'None' }, settings, acceptedKey: null }), { action: 'accept', key: 'InProgress:None' })
  assert.equal(readyCheckDecision({ readyCheck: { state: 'InProgress', playerResponse: 'Accepted' }, settings }), null)
  assert.equal(readyCheckDecision({ readyCheck: { state: 'InProgress', playerResponse: 'None' }, settings, acceptedKey: 'InProgress:None' }), null)
  assert.equal(readyCheckDecision({ readyCheck: { state: 'InProgress', playerResponse: 'None' }, settings: { automation: {} } }), null)
  assert.deepEqual(
    readyCheckDecision({ readyCheck: { state: 'InProgress', playerResponse: 'None' }, settings: { automation: { autoAccept: true, autoAcceptDelaySec: 3 } }, acceptedKey: null }),
    { action: 'accept', key: 'InProgress:None', delayMs: 3000 },
    '自动接受支持延迟秒数'
  )
  assert.equal(
    readyCheckDecision({ readyCheck: { state: 'InProgress', playerResponse: 'None' }, settings: { automation: { autoAccept: true, autoAcceptDelaySec: 99 } }, acceptedKey: null }).delayMs,
    30000,
    '自动接受延迟上限 30 秒'
  )

  const lobby = { partyId: 'p1', isLeader: true, canStartActivity: true }
  assert.deepEqual(autoStartDecision({ phase: 'Lobby', lobby, settings }), { action: 'search', key: 'p1' })
  assert.equal(autoStartDecision({ phase: 'Lobby', lobby: { ...lobby, isLeader: false }, settings }), null)
  assert.equal(autoStartDecision({ phase: 'Lobby', lobby: { ...lobby, canStartActivity: false }, settings }), null)
  assert.equal(autoStartDecision({ phase: 'Lobby', lobby, settings, searching: true }), null)
  assert.equal(autoStartDecision({ phase: 'Lobby', lobby, settings, startedLobbyKey: 'p1' }), null)
  assert.equal(autoStartDecision({ phase: 'ChampSelect', lobby, settings }), null)
  assert.equal(autoStartDecision({ phase: 'Lobby', lobby, settings, paused: true }), null, '手动拒绝后的临时暂停期间不自动开始匹配')

  // 手动拒绝识别：playerResponse 为 Declined，或 declinerIds 包含自己
  assert.equal(readyCheckDeclinedBySelf({ readyCheck: { state: 'InProgress', playerResponse: 'Declined' } }), true)
  assert.equal(readyCheckDeclinedBySelf({ readyCheck: { state: 'InProgress', playerResponse: 'None', declinerIds: [7, 9] }, selfSummonerId: 9 }), true)
  assert.equal(readyCheckDeclinedBySelf({ readyCheck: { state: 'InProgress', playerResponse: 'None', declinerIds: [7] }, selfSummonerId: 9 }), false)
  assert.equal(readyCheckDeclinedBySelf({ readyCheck: { state: 'InProgress', playerResponse: 'Accepted' } }), false)
  assert.equal(readyCheckDeclinedBySelf({ readyCheck: null }), false)

  // 临时暂停状态：重复暂停不刷新时间，清除后恢复
  autoStartPause.resetAutoStartPause()
  assert.equal(autoStartPause.isAutoStartPaused(), false)
  assert.equal(autoStartPause.getAutoStartPause(), null)
  assert.equal(autoStartPause.pauseAutoStart({ reason: 'declined', partyId: 'p1', at: 100 }), true)
  assert.equal(autoStartPause.pauseAutoStart({ reason: 'declined', partyId: 'p1', at: 200 }), false)
  assert.deepEqual(autoStartPause.getAutoStartPause(), { reason: 'declined', partyId: 'p1', at: 100 })
  assert.equal(autoStartPause.isAutoStartPaused(), true)
  assert.equal(autoStartPause.clearAutoStartPause(), true)
  assert.equal(autoStartPause.clearAutoStartPause(), false)
  assert.equal(autoStartPause.isAutoStartPaused(), false)

  assert.equal(PLAY_AGAIN_DELAYS.WaitingForStats, 10000)
  assert.equal(playAgainDelayFor('PreEndOfGame'), 3250)
  assert.equal(playAgainDelayFor('EndOfGame'), 1575)
  assert.equal(playAgainDelayFor('Lobby'), 0)
  assert.deepEqual(playAgainDecision({ phase: 'EndOfGame', settings, gameKey: 'g1' }), { action: 'play-again', delayMs: 1575, key: 'g1' })
  assert.equal(playAgainDecision({ phase: 'EndOfGame', settings, gameKey: 'g1', handledGameKey: 'g1' }), null)
})

test('champ select state parser handles both teams, side hints and overlay merge', () => {
  const session = {
    localPlayerCellId: 2,
    myTeam: [
      { cellId: 1, puuid: 'a', team: 1, championId: 0, championPickIntent: 24, assignedPosition: 'top' },
      { cellId: 2, puuid: 'self', team: 1, championId: 0, championPickIntent: 266, assignedPosition: 'jungle' },
    ],
    theirTeam: [
      { cellId: 6, puuid: '', team: 2, championId: 119, assignedPosition: '' },
    ],
    timer: { adjustedTimeLeftInPhase: 20000, internalNowInEpochMs: 5000, totalTimeInPhase: 30000 },
  }
  const gameflow = { phase: 'ChampSelect', gameData: { queue: { id: 420 }, gameMode: 'CLASSIC' } }
  const state = parseChampSelectState({ session, gameflow, selfPuuid: 'self' })
  assert.equal(state.active, true)
  assert.equal(state.side, 'blue')
  assert.equal(state.sideLabel, '蓝色方（左下侧）')
  assert.equal(state.sideHint, '本局游戏你的队伍位于 🟦蓝色方 (↙️ 左下侧)')
  assert.equal(sideHintText('red'), '本局游戏你的队伍位于 🟥红色方 (↗️ 右上侧)')
  assert.equal(sideLabel('red'), '红色方（右上侧）')
  assert.equal(state.queueId, 420)
  assert.equal(state.myTeam.find((m) => m.isSelf).roleKey, 'jungle')
  assert.equal(state.myTeam[0].championForStats, 24)
  assert.equal(state.theirTeam[0].championId, 119)
  assert.equal(roleKeyForPosition('utility'), 'utility')

  const payload = mergeOverlayPayload({
    state,
    samplesByPuuid: { a: { games: 20, winRate: 0.5, positions: [], currentChampion: null, buildTendency: { ad: 1, ap: 2, tank: 3 }, commonChampions: [{ championId: 24, games: 3, winRate: 0.66 }] } },
    names: { names: { 24: '贾克斯', 266: '亚托克斯', 119: '德莱文' } },
    opggByChampion: { 119: { roles: [{ role: 'ADC', tier: 'T5', counters: [] }], stale: false } },
  })
  assert.equal(payload.myTeam[0].currentChampionName, '贾克斯')
  assert.equal(payload.myTeam[0].commonChampions[0].name, '贾克斯')
  assert.equal(payload.myTeam[1].loading, true)
  assert.equal(payload.theirTeam[0].championName, '德莱文')
  assert.equal(payload.theirTeam[0].opgg.roles[0].tier, 'T5')
  assert.equal(payload.theirTeam[0].suggestionReady, true)
  const empty = parseChampSelectState({ session: null })
  assert.equal(empty.active, false)
  assert.deepEqual(empty.myTeam, [])
})
