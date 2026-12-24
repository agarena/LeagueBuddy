'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')

const {
  createAutoStartScenario,
  RULE_FRIEND_JOINED,
  RULE_READY_ACCEPT,
  RULE_RESTART_AFTER_DECLINE,
} = require('../core/ai/scenarios/auto-start')

function makeHarness(options = {}) {
  let clock = options.startAt || 1766500000000
  const config = {
    autoStart: {
      enabled: true,
      friendIds: ['friend-puuid-1', '12345'],
      restartOnDecline: true,
      ...(options.autoStart || {}),
    },
  }
  const calls = []
  const notices = []
  const events = []
  const executeResult = options.executeResult
  const scenario = createAutoStartScenario({
    getConfig: options.getConfig || (() => config),
    execute: (capability, params, meta) => {
      calls.push({ capability, params, meta })
      if (options.execute) return options.execute(capability, params, meta, calls.length)
      if (typeof executeResult === 'function') return executeResult(capability, params, meta)
      if (executeResult !== undefined) return executeResult
      return { ok: true }
    },
    notify: (text) => {
      notices.push(text)
      if (options.notify) options.notify(text, notices.length)
    },
    gate: options.gate,
    now: () => clock,
  })
  return {
    scenario,
    config,
    calls,
    notices,
    events,
    advance(ms) {
      clock += ms
    },
    get clock() {
      return clock
    },
  }
}

function friendJoined(overrides = {}) {
  return {
    id: 'evt-1',
    type: 'room.member_joined',
    occurredAt: 1766500000000,
    facts: {
      at: 1766500000000,
      summonerId: 999,
      puuid: 'other-puuid',
      name: '小A#1234',
      gameName: '小A',
      ...overrides,
    },
  }
}

function readyCheckShown() {
  return {
    id: 'evt-rc',
    type: 'lobby.ready_check_shown',
    facts: { readyCheckId: 'rc-1', queueId: 420 },
  }
}

function returnedToLobby(reason) {
  return {
    id: `evt-return-${reason}`,
    type: 'lobby.returned_to_lobby',
    facts: { queueId: 420, reason },
  }
}

test('未启用时所有事件都不动作', () => {
  const h = makeHarness({ autoStart: { enabled: false } })
  const before = h.scenario.getState()
  assert.equal(before.enabled, false)
  assert.deepEqual(before, { enabled: false, lastActionAt: null, lastRuleId: '', lastError: '', count: 0 })

  h.scenario.onEvent(friendJoined({ puuid: 'friend-puuid-1' }))
  h.scenario.onEvent(readyCheckShown())
  h.scenario.onEvent(returnedToLobby('ready-check-declined'))

  assert.equal(h.calls.length, 0)
  assert.equal(h.notices.length, 0)
  assert.equal(h.scenario.getState().count, 0)
})

test('好友命中 puuid：开始匹配并提示名字', () => {
  const h = makeHarness()
  const event = friendJoined({ puuid: 'friend-puuid-1' })
  const result = h.scenario.onEvent(event)

  assert.equal(result.action, 'executed')
  assert.equal(result.ok, true)
  assert.equal(h.calls.length, 1)
  assert.equal(h.calls[0].capability, 'lobby.startMatchmaking')
  assert.deepEqual(h.calls[0].params, {})
  assert.equal(h.calls[0].meta.ruleId, RULE_FRIEND_JOINED)
  assert.equal(h.calls[0].meta.level, 'pre-authorized')
  assert.equal(h.calls[0].meta.event, event)
  assert.equal(h.notices.length, 1)
  assert.match(h.notices[0], /小A#1234/)
  assert.match(h.notices[0], /已开始匹配/)

  const state = h.scenario.getState()
  assert.equal(state.enabled, true)
  assert.equal(state.lastRuleId, RULE_FRIEND_JOINED)
  assert.equal(state.count, 1)
  assert.equal(state.lastActionAt, h.clock)
  assert.equal(state.lastError, '')
})

test('好友命中 summonerId（数字与字符串比较）与 friendId', () => {
  const bySummoner = makeHarness()
  bySummoner.scenario.onEvent(friendJoined({ summonerId: 12345, puuid: 'x' }))
  assert.equal(bySummoner.calls.length, 1)
  assert.equal(bySummoner.calls[0].capability, 'lobby.startMatchmaking')

  const byFriend = makeHarness()
  byFriend.scenario.onEvent(friendJoined({ friendId: 'friend-puuid-1', puuid: 'x', summonerId: 1 }))
  assert.equal(byFriend.calls.length, 1)
})

test('好友不命中：忽略且不提示', () => {
  const h = makeHarness()
  const result = h.scenario.onEvent(friendJoined({ puuid: 'stranger', summonerId: 777, friendId: 'nope' }))
  assert.equal(result.action, 'ignored')
  assert.equal(h.calls.length, 0)
  assert.equal(h.notices.length, 0)
  assert.equal(h.scenario.getState().count, 0)
})

test('friendIds 为空时任何进房都不触发', () => {
  const h = makeHarness({ autoStart: { friendIds: [] } })
  h.scenario.onEvent(friendJoined({ puuid: 'friend-puuid-1', summonerId: 12345 }))
  assert.equal(h.calls.length, 0)
})

test('gate 关闭时被拦截：不执行、提示总开关或一键停止', () => {
  let allowed = false
  const gate = { isWriteAllowed: (risk) => (risk === 'read' ? true : allowed) }
  const h = makeHarness({ gate })
  const result = h.scenario.onEvent(friendJoined({ puuid: 'friend-puuid-1' }))

  assert.equal(result.action, 'blocked')
  assert.equal(h.calls.length, 0)
  assert.equal(h.notices.length, 1)
  assert.match(h.notices[0], /总开关|一键停止/)
  assert.equal(h.scenario.getState().count, 0)
  assert.equal(h.scenario.getState().lastActionAt, null)

  const blockedReady = h.scenario.onEvent(readyCheckShown())
  assert.equal(blockedReady.action, 'blocked')
  const blockedRestart = h.scenario.onEvent(returnedToLobby('ready-check-declined'))
  assert.equal(blockedRestart.action, 'blocked')
  assert.equal(h.calls.length, 0)

  allowed = true
  const allowedResult = h.scenario.onEvent(readyCheckShown())
  assert.equal(allowedResult.action, 'executed')
  assert.equal(h.calls.length, 1)
})

test('gate.isWriteAllowed 抛错按被拦截处理', () => {
  const gate = {
    isWriteAllowed: () => {
      throw new Error('gate broken')
    },
  }
  const h = makeHarness({ gate })
  const result = h.scenario.onEvent(friendJoined({ puuid: 'friend-puuid-1' }))
  assert.equal(result.action, 'blocked')
  assert.equal(h.calls.length, 0)
})

test('ready_check_shown 启用时自动接受', () => {
  const h = makeHarness()
  const event = readyCheckShown()
  const result = h.scenario.onEvent(event)

  assert.equal(result.action, 'executed')
  assert.equal(result.ok, true)
  assert.equal(h.calls.length, 1)
  assert.equal(h.calls[0].capability, 'ready.accept')
  assert.deepEqual(h.calls[0].params, {})
  assert.equal(h.calls[0].meta.ruleId, RULE_READY_ACCEPT)
  assert.equal(h.calls[0].meta.level, 'pre-authorized')
  assert.equal(h.calls[0].meta.event, event)
  assert.equal(h.scenario.getState().lastRuleId, RULE_READY_ACCEPT)
  assert.equal(h.scenario.getState().count, 1)
})

test('returned_to_lobby：三种允许的 reason 都重开匹配', () => {
  for (const reason of ['ready-check-declined', 'matchmaking-cancelled', 'other']) {
    const h = makeHarness()
    const event = returnedToLobby(reason)
    const result = h.scenario.onEvent(event)
    assert.equal(result.action, 'executed', reason)
    assert.equal(result.ok, true, reason)
    assert.equal(h.calls.length, 1, reason)
    assert.equal(h.calls[0].capability, 'lobby.startMatchmaking', reason)
    assert.equal(h.calls[0].meta.ruleId, RULE_RESTART_AFTER_DECLINE, reason)
    assert.equal(h.calls[0].meta.level, 'pre-authorized', reason)
    assert.equal(h.calls[0].meta.event, event, reason)
    assert.equal(h.scenario.getState().lastRuleId, RULE_RESTART_AFTER_DECLINE, reason)
  }
})

test('returned_to_lobby：dodge / post-game / 缺失 reason 不重开', () => {
  for (const reason of ['dodge', 'post-game', '', undefined]) {
    const h = makeHarness()
    const result = h.scenario.onEvent(returnedToLobby(reason))
    assert.equal(result.action, 'ignored', String(reason))
    assert.equal(h.calls.length, 0, String(reason))
    assert.equal(h.notices.length, 0, String(reason))
  }
})

test('restartOnDecline=false 时回到大厅不重开，但自动接受仍生效', () => {
  const h = makeHarness({ autoStart: { restartOnDecline: false } })
  const restart = h.scenario.onEvent(returnedToLobby('ready-check-declined'))
  assert.equal(restart.action, 'ignored')
  assert.equal(h.calls.length, 0)

  h.scenario.onEvent(readyCheckShown())
  assert.equal(h.calls.length, 1)
  assert.equal(h.calls[0].capability, 'ready.accept')
})

test('去重：同一规则 2 秒内只执行一次，超过 2 秒恢复', () => {
  const h = makeHarness()
  const first = h.scenario.onEvent(readyCheckShown())
  assert.equal(first.action, 'executed')
  h.advance(1999)
  const second = h.scenario.onEvent(readyCheckShown())
  assert.equal(second.action, 'skipped')
  assert.equal(second.reason, 'duplicate')
  assert.equal(h.calls.length, 1)

  h.advance(1)
  const third = h.scenario.onEvent(readyCheckShown())
  assert.equal(third.action, 'executed')
  assert.equal(h.calls.length, 2)
  assert.equal(h.scenario.getState().count, 2)
})

test('去重按规则分开：2 秒内不同规则互不拦', () => {
  const h = makeHarness()
  h.scenario.onEvent(readyCheckShown())
  h.advance(500)
  const restart = h.scenario.onEvent(returnedToLobby('other'))
  assert.equal(restart.action, 'executed')
  assert.equal(h.calls.length, 2)
})

test('去重：重复的 returned_to_lobby 事件 2 秒内只重开一次', () => {
  const h = makeHarness()
  h.scenario.onEvent(returnedToLobby('matchmaking-cancelled'))
  h.advance(1000)
  h.scenario.onEvent(returnedToLobby('matchmaking-cancelled'))
  assert.equal(h.calls.length, 1)
  assert.equal(h.scenario.getState().count, 1)
})

test('execute 返回失败：通知失败原因、记录 lastError、不抛错', () => {
  const h = makeHarness({ executeResult: { ok: false, error: '不在房间内' } })
  const result = h.scenario.onEvent(friendJoined({ puuid: 'friend-puuid-1' }))
  assert.equal(result.action, 'executed')
  assert.equal(result.ok, false)
  assert.equal(result.error, '不在房间内')
  assert.equal(h.calls.length, 1)
  assert.equal(h.notices.length, 1)
  assert.match(h.notices[0], /不在房间内/)
  const state = h.scenario.getState()
  assert.equal(state.lastError, '不在房间内')
  assert.equal(state.count, 1)
  assert.equal(state.lastRuleId, RULE_FRIEND_JOINED)
})

test('execute 抛错：按失败处理并记录错误', () => {
  const h = makeHarness({
    execute: () => {
      throw new Error('LCU 未连接')
    },
  })
  const result = h.scenario.onEvent(readyCheckShown())
  assert.equal(result.ok, false)
  assert.equal(h.scenario.getState().lastError, 'LCU 未连接')
  assert.match(h.notices[0], /LCU 未连接/)
})

test('失败后下次成功会清空 lastError', () => {
  let fail = true
  const h = makeHarness({
    execute: () => (fail ? { ok: false, error: '临时失败' } : { ok: true }),
  })
  h.scenario.onEvent(readyCheckShown())
  assert.equal(h.scenario.getState().lastError, '临时失败')
  fail = false
  h.advance(2000)
  h.scenario.onEvent(readyCheckShown())
  assert.equal(h.scenario.getState().lastError, '')
  assert.equal(h.scenario.getState().count, 2)
})

test('execute 返回 Promise 时能处理成功与失败', async () => {
  let resolveIt
  const h = makeHarness({
    execute: () => new Promise((resolve) => { resolveIt = resolve }),
  })
  const pending = h.scenario.onEvent(readyCheckShown())
  assert.equal(pending.action, 'executed')
  assert.equal(pending.pending, true)
  resolveIt({ ok: false, error: '异步失败' })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(h.scenario.getState().lastError, '异步失败')
  assert.match(h.notices[0], /异步失败/)

  h.advance(2000)
  h.scenario.onEvent(readyCheckShown())
  resolveIt({ ok: true })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(h.scenario.getState().lastError, '')
})

test('异常容错：getConfig 抛错、非法事件、notify 抛错都不抛出', () => {
  const brokenConfig = createAutoStartScenario({
    getConfig: () => {
      throw new Error('配置读取失败')
    },
    execute: () => {
      throw new Error('不应被调用')
    },
  })
  assert.doesNotThrow(() => brokenConfig.onEvent(friendJoined({ puuid: 'friend-puuid-1' })))
  assert.equal(brokenConfig.getState().enabled, false)

  const h = makeHarness({
    notify: () => {
      throw new Error('通知失败')
    },
  })
  assert.doesNotThrow(() => h.scenario.onEvent(null))
  assert.doesNotThrow(() => h.scenario.onEvent(undefined))
  assert.doesNotThrow(() => h.scenario.onEvent('not-an-event'))
  assert.doesNotThrow(() => h.scenario.onEvent({}))
  assert.doesNotThrow(() => h.scenario.onEvent({ type: 'room.member_joined', facts: null }))
  assert.equal(h.calls.length, 0)

  assert.doesNotThrow(() => h.scenario.onEvent(friendJoined({ puuid: 'friend-puuid-1' })))
  assert.equal(h.calls.length, 1)
  assert.equal(h.scenario.getState().count, 1)
})

test('getConfig 返回结构异常时按未启用处理', () => {
  for (const bad of [null, undefined, {}, { autoStart: null }, { autoStart: [] }, { autoStart: { enabled: 'true' } }]) {
    const h = makeHarness({ getConfig: () => bad })
    const result = h.scenario.onEvent(readyCheckShown())
    assert.equal(result.action, 'ignored')
    assert.equal(h.calls.length, 0)
    assert.equal(h.scenario.getState().enabled, false)
  }
})

test('未注入 execute 时安全跳过', () => {
  const scenario = createAutoStartScenario({
    getConfig: () => ({ autoStart: { enabled: true, friendIds: [], restartOnDecline: true } }),
    notify: () => {},
    now: () => 1766500000000,
  })
  const result = scenario.onEvent(readyCheckShown())
  assert.equal(result.action, 'skipped')
  assert.equal(result.reason, 'no-executor')
  assert.equal(scenario.getState().count, 0)
})

test('未处理的事件类型忽略', () => {
  const h = makeHarness()
  const result = h.scenario.onEvent({ type: 'room.member_left', facts: { puuid: 'friend-puuid-1' } })
  assert.equal(result.action, 'ignored')
  assert.equal(h.calls.length, 0)
})
