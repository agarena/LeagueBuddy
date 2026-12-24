'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { DEFAULT_FINAL_LOCK_MS, createBenchHoldTracker } = require('../core/client/bench-hold')

const JAYCE = 126
const ASHE = 22
const LUX = 99

function seed(tracker, ids, startAt = 0, gap = 300) {
  let at = startAt
  for (const id of ids) {
    tracker.observe({ currentId: id, at })
    at += gap
  }
  return at
}

test('卡英雄：用户在两英雄间 3 秒内来回切换 4 次后自动进入，最终锁定为开始前手上的英雄', () => {
  const tracker = createBenchHoldTracker({ now: () => 0 })
  seed(tracker, [JAYCE])
  assert.equal(tracker.getState().active, false)

  seed(tracker, [ASHE], 1000)
  seed(tracker, [JAYCE], 2000)
  assert.equal(tracker.getState().active, false, '只来回切 2 次还不触发')
  seed(tracker, [ASHE], 3000)
  assert.equal(tracker.getState().active, false, '只来回切 3 次还不触发')
  seed(tracker, [JAYCE], 3200)
  const state = tracker.getState()
  assert.equal(state.active, true)
  assert.deepEqual(state.pair, [JAYCE, ASHE])
  assert.equal(state.finalId, JAYCE)
  assert.equal(state.denyId, ASHE)

  // 4 次切换跨度超过 3 秒不触发
  const slow = createBenchHoldTracker({ now: () => 0 })
  seed(slow, [JAYCE, ASHE, JAYCE, ASHE, JAYCE], 0, 1100)
  assert.equal(slow.getState().active, false, '切换超过 3 秒窗口不触发')

  // 三个英雄轮流换不触发
  const tri = createBenchHoldTracker({ now: () => 0 })
  seed(tri, [JAYCE, ASHE, LUX, JAYCE, ASHE], 0, 300)
  assert.equal(tri.getState().active, false)
})

test('卡英雄：在最终锁定与卡住英雄之间不停来回换，自动换不算手动切换', () => {
  const tracker = createBenchHoldTracker({ now: () => 0 })
  seed(tracker, [JAYCE, ASHE, JAYCE, ASHE, JAYCE], 0, 200)
  assert.equal(tracker.getState().active, true)
  assert.equal(tracker.getState().finalId, JAYCE)
  tracker.observe({ currentId: ASHE, at: 4900 })

  // 当前是 ASHE（被卡住的英雄），下一步换回 JAYCE
  let plan = tracker.plan({ currentId: ASHE, timerPhase: 'FINALIZATION', remainingMs: 15000, pickable: [JAYCE, ASHE], at: 5000 })
  assert.equal(plan.swapTo, JAYCE)
  // 同一目标 350ms 内不重复发
  let again = tracker.plan({ currentId: ASHE, timerPhase: 'FINALIZATION', remainingMs: 14950, pickable: [JAYCE, ASHE], at: 5100 })
  assert.equal(again.swapTo, 0)

  // 换到了 JAYCE：自动交换被识别，下一步换回 ASHE
  tracker.noteAutoSwap(JAYCE, 5500)
  tracker.observe({ currentId: JAYCE, at: 5600 })
  assert.equal(tracker.getState().autoSwaps, 1)
  assert.equal(tracker.getState().active, true)
  plan = tracker.plan({ currentId: JAYCE, timerPhase: 'FINALIZATION', remainingMs: 14500, pickable: [JAYCE, ASHE], at: 5650 })
  assert.equal(plan.swapTo, ASHE)

  // 目标不可换（pickable 不含）时等待，不请求
  tracker.noteAutoSwap(ASHE, 6100)
  tracker.observe({ currentId: ASHE, at: 6200 })
  plan = tracker.plan({ currentId: ASHE, timerPhase: 'FINALIZATION', remainingMs: 11900, pickable: [ASHE], at: 6300 })
  assert.equal(plan.swapTo, 0)
  // 可换后立刻继续
  plan = tracker.plan({ currentId: ASHE, timerPhase: 'FINALIZATION', remainingMs: 11000, pickable: [JAYCE, ASHE], at: 6500 })
  assert.equal(plan.swapTo, JAYCE)

  // 手动切到第三个英雄：退出卡英雄
  tracker.observe({ currentId: LUX, at: 7000 })
  assert.equal(tracker.getState().active, false)
})

test('卡英雄：最后 2 秒落回最终锁定，且可以切换最终锁定的英雄', () => {
  const tracker = createBenchHoldTracker({ now: () => 0 })
  seed(tracker, [JAYCE, ASHE, JAYCE, ASHE, JAYCE], 0, 200)
  assert.equal(DEFAULT_FINAL_LOCK_MS, 2000)

  // 剩余 1900ms，当前 ASHE，应立刻换回 JAYCE
  let plan = tracker.plan({ currentId: ASHE, timerPhase: 'FINALIZATION', remainingMs: 1900, pickable: [JAYCE, ASHE], at: 8000 })
  assert.equal(plan.swapTo, JAYCE)
  assert.equal(plan.finishing, true)
  tracker.noteAutoSwap(JAYCE, 8200)
  tracker.observe({ currentId: JAYCE, at: 8300 })
  // 已经是最终英雄：锁定，不再来回换
  plan = tracker.plan({ currentId: JAYCE, timerPhase: 'FINALIZATION', remainingMs: 1800, pickable: [JAYCE, ASHE], at: 8400 })
  assert.equal(plan.swapTo, 0)
  assert.equal(plan.locked, true)
  assert.equal(tracker.getState().locked, true)

  // 切换最终锁定为 ASHE：最后窗口应换回 ASHE
  assert.equal(tracker.setFinal(ASHE), true)
  assert.equal(tracker.getState().finalId, ASHE)
  assert.equal(tracker.getState().denyId, JAYCE)
  plan = tracker.plan({ currentId: JAYCE, timerPhase: 'FINALIZATION', remainingMs: 1700, pickable: [JAYCE, ASHE], at: 8600 })
  assert.equal(plan.swapTo, ASHE)
  assert.equal(tracker.setFinal(12345), false, '不在这一对里的英雄不能设为最终锁定')

  // 非最终阶段仍会继续来回换（切回最终锁定后当前 ASHE 会去换 JAYCE）
  const nonFinal = tracker.plan({ currentId: ASHE, timerPhase: 'FINALIZATION', remainingMs: 4000, pickable: [JAYCE, ASHE], at: 9000 })
  assert.equal(nonFinal.swapTo, JAYCE)
})

test('卡英雄：取消/重置与失败后重试', () => {
  const tracker = createBenchHoldTracker({ now: () => 0 })
  seed(tracker, [JAYCE, ASHE, JAYCE, ASHE, JAYCE], 0, 200)
  let plan = tracker.plan({ currentId: ASHE, timerPhase: 'FINALIZATION', remainingMs: 15000, pickable: [JAYCE, ASHE], at: 3000 })
  assert.equal(plan.swapTo, JAYCE)
  tracker.noteAutoSwap(JAYCE, 3000)
  tracker.noteAutoSwapFailed(JAYCE)
  // 失败后 350ms 内不重试，之后允许重试同一目标
  plan = tracker.plan({ currentId: ASHE, timerPhase: 'FINALIZATION', remainingMs: 14900, pickable: [JAYCE, ASHE], at: 3100 })
  assert.equal(plan.swapTo, 0)
  plan = tracker.plan({ currentId: ASHE, timerPhase: 'FINALIZATION', remainingMs: 14700, pickable: [JAYCE, ASHE], at: 3400 })
  assert.equal(plan.swapTo, JAYCE)

  tracker.cancel()
  assert.equal(tracker.getState().active, false)
  assert.deepEqual(tracker.getState().pair, [])

  seed(tracker, [JAYCE, ASHE, JAYCE, ASHE, JAYCE], 4000, 200)
  assert.equal(tracker.getState().active, true)
  tracker.reset()
  assert.equal(tracker.getState().active, false)
  // 重置后需要重新积累 4 次切换才再次触发
  seed(tracker, [JAYCE, ASHE, JAYCE, ASHE], 6000, 200)
  assert.equal(tracker.getState().active, false)
})

const { createClientService } = require('../electron/client-service')

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('client-service：快速来回切换自动进入卡英雄，自动来回换并在最后 2 秒落回最终锁定', async () => {
  const stateRef = { current: JAYCE, timerMs: 15000, phase: 'FINALIZATION' }
  const swaps = []
  const baseSession = {
    localPlayerCellId: 1,
    queueId: 2400,
    gameMode: 'KIWI',
    benchEnabled: true,
    allowSubsetChampionPicks: false,
    subsetChampionList: [],
    myTeam: [{ cellId: 1, puuid: 'p-self', championId: JAYCE, assignedPosition: 'MIDDLE', team: 1 }],
    theirTeam: [],
    actions: [],
    trades: [],
    chatRoomName: 'cs-1',
  }
  const request = async (_conn, apiPath, options = {}) => {
    if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: 'ChampSelect' }
    if (apiPath === '/lol-summoner/v1/current-summoner') return { status: 200, json: { summonerId: 1, puuid: 'p-self', gameName: 'Self', tagLine: '1' } }
    if (apiPath === '/lol-gameflow/v1/session') return { status: 200, json: { phase: 'ChampSelect', gameData: { queueId: 2400, gameMode: 'KIWI' } } }
    if (apiPath === '/lol-champ-select/v1/session') {
      return {
        status: 200,
        json: {
          ...baseSession,
          benchChampions: stateRef.current === JAYCE ? [{ championId: ASHE }] : [{ championId: JAYCE }],
          timer: { phase: stateRef.phase, adjustedTimeLeftInPhase: stateRef.timerMs, totalTimeInPhase: 30000, isInfinite: false },
        },
      }
    }
    if (apiPath === '/lol-champ-select/v1/pickable-champion-ids') return { status: 200, json: stateRef.current === JAYCE ? [ASHE] : [JAYCE] }
    if (apiPath === '/lol-champ-select/v1/current-champion') return { status: 200, json: stateRef.current }
    if (apiPath === '/lol-lobby-team-builder/champ-select/v1/subset-champion-list') return { status: 200, json: [] }
    if (apiPath === '/lol-champ-select/v1/ongoing-champion-swap') return { status: 404, json: null }
    if (apiPath === '/lol-game-queues/v1/queues') return { status: 200, json: [] }
    if (apiPath.startsWith('/lol-chat/v1/conversations/cs-1/')) return { status: 200, json: [] }
    if (apiPath.startsWith('/lol-champ-select/v1/session/bench/swap/')) {
      const id = Number(apiPath.split('/').pop())
      swaps.push({ id, method: options.method })
      stateRef.current = id
      return { status: 204, json: null }
    }
    return { status: 404, json: null }
  }
  const service = createClientService({
    request,
    discover: async () => ({ port: 1, token: 't', summoner: { puuid: 'p-self', summonerId: 1 } }),
    broadcast: () => {},
    watch: false,
    now: () => Date.now(),
  })
  service.start()
  await delay(120)
  // 手动来回切：JAYCE → ASHE → JAYCE → ASHE → JAYCE（3 秒内 4 次）
  stateRef.current = ASHE
  await service.tick()
  await delay(40)
  stateRef.current = JAYCE
  await service.tick()
  await delay(40)
  stateRef.current = ASHE
  await service.tick()
  await delay(40)
  stateRef.current = JAYCE
  await service.tick()
  await delay(40)
  const state = service.getState()
  assert.ok(state.champSelect && state.champSelect.benchHold, '状态里带上卡英雄信息')
  assert.equal(state.champSelect.benchHold.active, true)
  assert.equal(state.champSelect.benchHold.finalId, JAYCE)
  assert.equal(state.champSelect.benchHold.denyId, ASHE)

  // 自动循环开始在这两个英雄之间来回换
  await delay(1100)
  const autoSwaps = swaps.filter((row) => row.method === 'POST')
  assert.ok(autoSwaps.length >= 2, `应自动来回换：${autoSwaps.map((row) => row.id).join(',')}`)
  assert.ok(autoSwaps.some((row) => row.id === JAYCE) && autoSwaps.some((row) => row.id === ASHE))

  // 进入最后 2 秒：落回最终锁定的 JAYCE 并停住
  stateRef.timerMs = 1500
  stateRef.current = ASHE
  await delay(900)
  assert.equal(stateRef.current, JAYCE, '最后 2 秒应落回最终锁定的英雄')
  await service.tick()
  await delay(40)
  const lockedState = service.getState().champSelect.benchHold
  assert.equal(lockedState.locked, true)
  assert.equal(lockedState.finalId, JAYCE)

  // 切换最终锁定为 ASHE：最后窗口内自动换成 ASHE
  const toggled = await service.runAction({ type: 'champSelect:benchHoldFinal', championId: ASHE })
  assert.equal(toggled.ok, true)
  assert.equal(toggled.benchHold.finalId, ASHE)
  await delay(700)
  assert.equal(stateRef.current, ASHE, '切换最终锁定后应换到新的最终英雄')

  // 停止卡英雄
  const cancelled = await service.runAction({ type: 'champSelect:benchHoldCancel' })
  assert.equal(cancelled.ok, true)
  assert.equal(cancelled.benchHold.active, false)
  const countAfterCancel = swaps.length
  await delay(500)
  assert.equal(swaps.length, countAfterCancel, '停止后不再自动换人')
  service.stop()
})
