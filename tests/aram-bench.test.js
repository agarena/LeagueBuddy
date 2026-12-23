'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const { buildChampSelectView, planAction } = require('../core/client/room')

const session = {
  localPlayerCellId: 1,
  queueId: 2400,
  gameMode: 'KIWI',
  benchEnabled: true,
  allowSubsetChampionPicks: true,
  benchChampions: [
    { championId: 103, isPriority: false },
    { championId: 266, isPriority: true },
    { championId: 0 },
  ],
  subsetChampionList: [103, 14],
  trades: [{ id: 9, cellId: 2, state: 'AVAILABLE' }],
  myTeam: [
    { cellId: 1, puuid: 'p-self', championId: 103, assignedPosition: 'MIDDLE', team: 1 },
    { cellId: 2, puuid: 'p-2', championId: 266, assignedPosition: 'TOP', team: 1 },
  ],
  theirTeam: [],
  actions: [[{ id: 7, actorCellId: 1, type: 'pick', championId: 0, completed: false, isInProgress: true }]],
  timer: { phase: 'BAN_PICK', adjustedTimeLeftInPhase: 12000, totalTimeInPhase: 30000, isInfinite: false },
}

test('buildChampSelectView：透传备选席、可选用英雄、三选一列表与换英雄请求', () => {
  const view = buildChampSelectView({
    session,
    phase: 'ChampSelect',
    pickableChampionIds: [103, 266, 14],
    currentChampion: 103,
    subsetChampionList: [103, 14],
    ongoingChampionSwap: { id: 33, initiatedByLocalPlayer: false, requesterChampionId: 266, state: 'RECEIVED', type: 'CHAMPION' },
  })
  assert.equal(view.benchEnabled, true)
  assert.equal(view.allowSubsetChampionPicks, true)
  assert.deepEqual(view.benchChampions, [{ championId: 103, isPriority: false }, { championId: 266, isPriority: true }])
  assert.deepEqual(view.pickableChampionIds, [103, 266, 14])
  assert.deepEqual(view.subsetChampionList, [103, 14])
  assert.equal(view.currentChampion, 103)
  assert.deepEqual(view.trades, [{ id: 9, cellId: 2, state: 'AVAILABLE' }])
  assert.equal(view.ongoingChampionSwap.id, 33)
  assert.equal(view.ongoingChampionSwap.state, 'RECEIVED')
  assert.equal(view.timer.phase, 'BAN_PICK')
})

test('buildChampSelectView：没有当前英雄接口时回退到本地队员英雄', () => {
  const view = buildChampSelectView({ session: { ...session, benchEnabled: false }, phase: 'ChampSelect' })
  assert.equal(view.benchEnabled, false)
  assert.equal(view.currentChampion, 103)
  assert.deepEqual(view.pickableChampionIds, [])
})

test('planAction：备选席换英雄、三选一选人、队友换英雄请求接口', () => {
  const swap = planAction({ type: 'champSelect:benchSwap', championId: 266 })
  assert.deepEqual(swap.requests, [{ method: 'POST', path: '/lol-champ-select/v1/session/bench/swap/266' }])
  assert.match(planAction({ type: 'champSelect:benchSwap' }).error, /缺少英雄/)

  const pick = planAction({ type: 'champSelect:benchPick', actionId: 7, championId: 103, complete: true, actionType: 'pick' })
  assert.deepEqual(pick.requests, [{
    method: 'PATCH',
    path: '/lol-champ-select/v1/session/actions/7',
    body: { championId: 103, completed: true, type: 'pick' },
  }])
  const show = planAction({ type: 'champSelect:benchPick', actionId: 7, championId: 14, complete: false })
  assert.equal(show.requests[0].body.completed, false)

  for (const action of ['swapAccept', 'swapDecline', 'swapCancel', 'swapRequest']) {
    const plan = planAction({ type: `champSelect:${action}`, swapId: 33 })
    assert.equal(plan.requests[0].method, 'POST')
    assert.equal(plan.requests[0].path, `/lol-champ-select/v1/session/champion-swaps/33/${action.replace('swap', '').toLowerCase()}`)
  }
  assert.match(planAction({ type: 'champSelect:swapAccept' }).error, /缺少交换请求/)
})

test('客户端接入：主进程读取备选席状态，选人页渲染 ChampionBench', () => {
  const root = path.join(__dirname, '..')
  const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')
  const service = read('electron/client-service.js')
  for (const text of [
    '/lol-champ-select/v1/pickable-champion-ids',
    '/lol-champ-select/v1/current-champion',
    '/lol-lobby-team-builder/champ-select/v1/subset-champion-list',
    '/lol-champ-select/v1/ongoing-champion-swap',
  ]) assert.ok(service.includes(text), `client-service missing ${text}`)
  const screen = read('src/client/draft/DraftScreen.jsx')
  assert.ok(screen.includes('ChampionBench'))
  assert.ok(screen.includes('<ChampionBench'))
  const bench = read('src/client/draft/ChampionBench.jsx')
  for (const text of ['champSelect:benchSwap', 'champSelect:benchPick', 'champSelect:swapAccept', 'champSelect:swapDecline', 'FINALIZATION', 'BAN_PICK', 'allowSubsetChampionPicks']) {
    assert.ok(bench.includes(text), `ChampionBench missing ${text}`)
  }
  assert.ok(read('src/styles/deck/draft.css').includes('.lb-bench'))
})
