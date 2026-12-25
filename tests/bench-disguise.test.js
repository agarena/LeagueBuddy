'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createBenchDisguiseTracker, DISGUISE_LEAD_MS, BENCH_COOLDOWN_MS } = require('../core/client/bench-disguise')

const JAYCE = 126
const ASHE = 22
const LUX = 99

test('伪装模式：冷却结束前 0.2 秒才到点，普通模式常量正确', () => {
  assert.equal(BENCH_COOLDOWN_MS, 3000)
  assert.equal(DISGUISE_LEAD_MS, 200)
  const tracker = createBenchDisguiseTracker({ now: () => 0 })
  // 开局：先看到空备选席，随后所有英雄放进池子（冷却从放池子那一刻开始）
  tracker.observe({ currentId: 0, benchIds: [], at: 100 })
  tracker.observe({ currentId: 412, benchIds: [ASHE, LUX], at: 1000 })
  // 点击时按真实冷却算：1000 + 3000 - 200 = 3800，不是点击时间 + 2800
  const first = tracker.requestSwap(ASHE, 1500)
  assert.equal(first.immediate, false)
  assert.equal(first.pending.deadline, 3800)
  // 改点别的英雄也按真实时间算
  const second = tracker.requestSwap(LUX, 2000)
  assert.equal(second.immediate, false)
  assert.equal(second.pending.championId, LUX)
  assert.equal(second.pending.deadline, 3800)
  // 没到点不触发
  assert.equal(tracker.due(3799), null)
  assert.equal(tracker.due(3800).championId, LUX)
  // 冷却已过（真实时间已过目标时刻）：立刻换
  tracker.cancel()
  assert.equal(tracker.requestSwap(ASHE, 3800).immediate, true)
  assert.equal(tracker.requestSwap(ASHE, 5000).immediate, true)
})

test('伪装模式：自己换人后 3 秒内换任何英雄都要等；新上备选席的英雄按上架时间单独算', () => {
  const tracker = createBenchDisguiseTracker({ now: () => 0 })
  tracker.observe({ currentId: 0, benchIds: [], at: 0 })
  tracker.observe({ currentId: 412, benchIds: [ASHE, LUX], at: 1000 })
  // 自己换人成功（5000）：之后 3 秒内换任何英雄都要等，目标时刻 5000 + 2800 = 7800
  tracker.noteOwnSwap(5000, ASHE)
  assert.equal(tracker.deadlineFor(ASHE), 7800)
  assert.equal(tracker.deadlineFor(LUX), 7800)
  // 5200 时别人放上新英雄（JAYCE）：JAYCE 按上架时间算 5200 + 2800 = 8000，老英雄仍是 7800
  tracker.observe({ currentId: ASHE, benchIds: [LUX, JAYCE], at: 5200 })
  assert.equal(tracker.deadlineFor(JAYCE), 8000)
  assert.equal(tracker.deadlineFor(LUX), 7800)
  const pending = tracker.requestSwap(JAYCE, 5500)
  assert.equal(pending.pending.deadline, 8000)
  // 目标离开备选席：等待自动作废
  tracker.observe({ currentId: ASHE, benchIds: [LUX], at: 6000 })
  assert.equal(tracker.getState().pending, null)
})

test('伪装模式：中途接入时备选席已有英雄按已可换处理；别人之间互换不影响冷却', () => {
  const tracker = createBenchDisguiseTracker({ now: () => 0 })
  tracker.observe({ currentId: 412, benchIds: [ASHE, LUX], at: 9000 })
  assert.equal(tracker.requestSwap(ASHE, 9000).immediate, true)
  // 自己换人后重复看到同一次换人（事件 + 轮询）不覆盖更早的时刻
  tracker.noteOwnSwap(10000, ASHE)
  tracker.observe({ currentId: ASHE, benchIds: [LUX, 412], at: 10120 })
  assert.equal(tracker.getState().ownSwapAt, 10000)
  // 只是自己当前英雄没变、备选席没变：冷却基准不变
  tracker.observe({ currentId: ASHE, benchIds: [LUX, 412], at: 10500 })
  assert.equal(tracker.deadlineFor(LUX), 12800)
})

const { createClientService } = require('../electron/client-service')

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function makeAramService({ getSettings, tracker, ref }) {
  const baseSession = () => ({
    localPlayerCellId: 1,
    queueId: 2400,
    gameMode: 'KIWI',
    benchEnabled: true,
    allowSubsetChampionPicks: false,
    subsetChampionList: [],
    myTeam: [{ cellId: 1, puuid: 'p-self', championId: ref.current, assignedPosition: 'MIDDLE', team: 1 }],
    theirTeam: [],
    actions: [],
    trades: [],
    chatRoomName: 'cs-1',
    benchChampions: ref.bench.map((championId) => ({ championId })),
    timer: { phase: 'FINALIZATION', adjustedTimeLeftInPhase: 15000, totalTimeInPhase: 30000, isInfinite: false },
  })
  const request = async (_conn, apiPath, options = {}) => {
    if (apiPath === '/lol-gameflow/v1/gameflow-phase') return { status: 200, json: 'ChampSelect' }
    if (apiPath === '/lol-summoner/v1/current-summoner') return { status: 200, json: { summonerId: 1, puuid: 'p-self', gameName: 'Self', tagLine: '1' } }
    if (apiPath === '/lol-gameflow/v1/session') return { status: 200, json: { phase: 'ChampSelect', gameData: { queueId: 2400, gameMode: 'KIWI' } } }
    if (apiPath === '/lol-champ-select/v1/session') return { status: 200, json: baseSession() }
    if (apiPath === '/lol-champ-select/v1/pickable-champion-ids') return { status: 200, json: [ref.current, ...ref.bench] }
    if (apiPath === '/lol-champ-select/v1/current-champion') return { status: 200, json: ref.current }
    if (apiPath === '/lol-lobby-team-builder/champ-select/v1/subset-champion-list') return { status: 200, json: [] }
    if (apiPath === '/lol-champ-select/v1/ongoing-champion-swap') return { status: 404, json: null }
    if (apiPath === '/lol-game-queues/v1/queues') return { status: 200, json: [] }
    if (apiPath.startsWith('/lol-chat/v1/conversations/cs-1/')) return { status: 200, json: [] }
    if (apiPath.startsWith('/lol-champ-select/v1/session/bench/swap/')) {
      const id = Number(apiPath.split('/').pop())
      ref.swaps.push({ id, at: Date.now(), method: options.method })
      const old = ref.current
      ref.current = id
      ref.bench = ref.bench.filter((n) => n !== id)
      if (old && !ref.bench.includes(old)) ref.bench.push(old)
      return { status: 204, json: null }
    }
    return { status: 404, json: null }
  }
  return createClientService({
    request,
    discover: async () => ({ port: 1, token: 't', summoner: { puuid: 'p-self', summonerId: 1 } }),
    broadcast: () => {},
    watch: false,
    now: () => Date.now(),
    getSettings,
    benchDisguiseTracker: tracker,
  })
}

test('client-service：伪装模式开启后点英雄先挂起，到冷却结束前 0.2 秒才真正换', async () => {
  const ref = { current: 412, bench: [], swaps: [] }
  const tracker = createBenchDisguiseTracker({ cooldownMs: 800, leadMs: 200 })
  const service = makeAramService({ ref, tracker, getSettings: () => ({ champSelect: { benchDisguise: true, benchHoldEnabled: false } }) })
  service.start()
  await delay(100)
  // 开局放池子
  ref.bench = [ASHE, LUX]
  await service.tick()
  const poolAt = Date.now()
  // 立刻点：还没到 800 - 200 = 600ms，先挂起
  const res = await service.runAction({ type: 'champSelect:benchSwap', championId: ASHE })
  assert.equal(res.ok, true)
  assert.equal(res.pending, true)
  assert.equal(ref.swaps.length, 0, '挂起期间不换人')
  const pending = service.getState().champSelect.benchDisguise.pending
  assert.equal(pending.championId, ASHE)
  assert.ok(pending.deadline >= poolAt + 550 && pending.deadline <= poolAt + 700, `deadline 应按真实冷却计算：${pending.deadline - poolAt}`)
  // 等它到点触发
  await delay(900)
  assert.equal(ref.swaps.length, 1, '到点后应真正换人')
  assert.equal(ref.current, ASHE)
  assert.equal(service.getState().champSelect.benchDisguise.pending, null)
  service.stop()
})

test('client-service：伪装模式下真实冷却已过则立刻换；再点一次同一目标取消等待', async () => {
  const ref = { current: 412, bench: [], swaps: [] }
  const tracker = createBenchDisguiseTracker({ cooldownMs: 500, leadMs: 200 })
  const service = makeAramService({ ref, tracker, getSettings: () => ({ champSelect: { benchDisguise: true, benchHoldEnabled: false } }) })
  service.start()
  await delay(100)
  ref.bench = [ASHE, LUX]
  await service.tick()
  // 挂起后立刻再点同一个目标：取消等待，不换人
  const first = await service.runAction({ type: 'champSelect:benchSwap', championId: ASHE })
  assert.equal(first.pending, true)
  const cancel = await service.runAction({ type: 'champSelect:benchSwap', championId: ASHE })
  assert.equal(cancel.cancelled, true)
  assert.equal(ref.swaps.length, 0)
  // 等真实冷却过去（500 - 200 = 300ms）再点：立刻换
  await delay(400)
  const immediate = await service.runAction({ type: 'champSelect:benchSwap', championId: ASHE })
  assert.equal(immediate.pending, undefined)
  assert.equal(ref.swaps.length, 1)
  assert.equal(ref.current, ASHE)
  service.stop()
})

test('client-service：开启伪装模式时卡英雄自动停用，关闭后恢复手动来回切换触发', async () => {
  const ref = { current: JAYCE, bench: [], swaps: [] }
  let settings = { champSelect: { benchDisguise: true, benchHoldEnabled: true } }
  const service = makeAramService({ ref, tracker: createBenchDisguiseTracker({ cooldownMs: 5000, leadMs: 200 }), getSettings: () => settings })
  service.start()
  await delay(100)
  ref.bench = [ASHE]
  await service.tick()
  // 伪装模式开启：来回切换 4 次也不进入卡英雄
  for (const id of [ASHE, JAYCE, ASHE, JAYCE]) {
    ref.current = id
    await service.tick()
    await delay(30)
  }
  assert.equal(service.getState().champSelect.benchHold.active, false, '伪装模式开启时卡英雄应停用')
  // 关闭伪装模式、开启卡英雄：恢复原有触发
  settings = { champSelect: { benchDisguise: false, benchHoldEnabled: true } }
  await service.tick()
  for (const id of [ASHE, JAYCE, ASHE, JAYCE]) {
    ref.current = id
    await service.tick()
    await delay(30)
  }
  assert.equal(service.getState().champSelect.benchHold.active, true, '关闭伪装模式后卡英雄应恢复')
  service.stop()
})

test('界面接入：卡英雄与伪装模式同一行固定宽度，含倒计时与目标英雄名，开关互斥', () => {
  const root = path.join(__dirname, '..')
  const bench = fs.readFileSync(path.join(root, 'src/client/draft/ChampionBench.jsx'), 'utf8')
  for (const text of ['lb-bench-hold lb-bench-ctrl', 'lb-bench-disguise lb-bench-ctrl', 'lb-bench-status', 'lb-bench-toggle', 'benchDisguise', 'benchHoldEnabled', '伪装模式', '卡英雄', '后换', 'pending.deadline', 'toggleHold', 'toggleDisguise']) {
    assert.ok(bench.includes(text), `ChampionBench missing ${text}`)
  }
  // 互斥：开伪装模式关掉卡英雄；开/关卡英雄都关掉伪装模式
  assert.match(bench, /benchDisguise: true, benchHoldEnabled: false/)
  assert.match(bench, /benchHoldEnabled: true, benchDisguise: false/)
  assert.match(bench, /benchHoldEnabled: false, benchDisguise: false/)
  const css = fs.readFileSync(path.join(root, 'src/styles/deck/draft.css'), 'utf8')
  for (const text of ['.lb-bench-side { position: relative; align-self: center; flex: none; display: flex; flex-direction: row;', 'width: 360px', '.lb-bench-status', '.lb-bench-toggle', '.lb-bench-hold.lb-bench-ctrl { width: 79px', '.lb-bench-disguise.lb-bench-ctrl { width: 91px']) {
    assert.ok(css.includes(text), `draft.css missing ${text}`)
  }
  const settings = fs.readFileSync(path.join(root, 'core/app-settings.js'), 'utf8')
  for (const text of ['benchHoldEnabled: true', 'benchDisguise: false', 'champ.benchDisguise']) {
    assert.ok(settings.includes(text), `app-settings missing ${text}`)
  }
  const service = fs.readFileSync(path.join(root, 'electron/client-service.js'), 'utf8')
  for (const text of ['createBenchDisguiseTracker', 'benchDisguiseFire', 'handleClientWatchEvent', 'champSelect:benchSwap', 'benchDisguise: benchDisguiseView()']) {
    assert.ok(service.includes(text), `client-service missing ${text}`)
  }
})

test('全局记忆：伪装模式与卡英雄开关保存在统一设置文件，重启后保持上次选择', () => {
  const os = require('node:os')
  const { createSettingsStore } = require('../core/app-settings')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lb-settings-'))
  try {
    const store = createSettingsStore({ dataDir: dir })
    const defaults = store.get()
    assert.equal(defaults.champSelect.benchHoldEnabled, true, '卡英雄默认开启（保持原行为）')
    assert.equal(defaults.champSelect.benchDisguise, false, '伪装模式默认关闭')
    store.save({ champSelect: { benchDisguise: true, benchHoldEnabled: false } })
    // 重新创建 store 模拟重启后读取
    const reloaded = createSettingsStore({ dataDir: dir }).get()
    assert.equal(reloaded.champSelect.benchDisguise, true)
    assert.equal(reloaded.champSelect.benchHoldEnabled, false)
    // 下一把 / 新会话不会重置开关（开关只存在设置里，选人会话重置不碰设置）
    const service = fs.readFileSync(path.join(__dirname, '..', 'electron/client-service.js'), 'utf8')
    assert.ok(service.includes('settingsChampSelect()'), 'client-service 每轮从统一设置读取开关')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
