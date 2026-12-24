'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const {
  chooseChampion,
  buildSummonerSpellPlan,
  buildRunePlan,
  buildItemSetPlan,
  buildLaneAdvice,
  normalizeRole,
  FLASH_SPELL_ID,
  SMITE_SPELL_ID,
} = require('../core/ai/champ-config')
const { createChampSelectScenario, RULE_ID, COACH_RULE_ID } = require('../core/ai/scenarios/champ-select')
const { planAction } = require('../core/client/room')

function opggDetailFor({ championId = 84, spells = [], runes = [], items = {}, counters = [], winRate = 0.5 } = {}) {
  return {
    championId,
    summary: { winRate, pickRate: 0.08, tier: 'T2' },
    spells,
    runes,
    items: { starter: [], boots: [], core: [], last: [], ...items },
    counters,
  }
}

test('选英雄：已拥有且未被选/禁，按熟练度 + OP.GG + 偏好综合评分', () => {
  const result = chooseChampion({
    role: 'middle',
    teamChampionIds: [103],
    enemyChampionIds: [238],
    bannedIds: [157],
    ownedChampionIds: [103, 238, 157, 84, 1, 99],
    preferred: { all: [99], mid: [84], top: [], jungle: [], bottom: [], utility: [] },
    masteryList: [
      { championId: 84, masteryLevel: 7, masteryPoints: 120000, games: 40, winRate: 0.55, recent30: 6 },
      { championId: 1, masteryLevel: 2, masteryPoints: 3000, games: 3, winRate: 0.33, recent30: 0 },
    ],
    opggRoles: {
      list: [
        { championId: 84, positions: [{ role: 'MID', play: 5000, winRate: 0.53, pickRate: 0.09, roleRate: 0.8, tier: 'T1' }] },
        { championId: 1, positions: [{ role: 'MID', play: 5000, winRate: 0.47, pickRate: 0.03, roleRate: 0.4, tier: 'T4' }] },
        { championId: 99, positions: [{ role: 'MID', play: 5000, winRate: 0.5, pickRate: 0.05, roleRate: 0.5, tier: 'T3' }] },
      ],
    },
  })
  assert.equal(result.championId, 84)
  assert.match(result.reason, /中路偏好列表/)
  assert.match(result.reason, /熟练度 7 级/)
  const ids = result.scores.map((s) => s.championId)
  assert.deepEqual(ids.slice().sort((a, b) => a - b), [1, 84, 99], '已选/禁用/未拥有的英雄不进候选')
  const top = result.scores[0]
  assert.equal(top.championId, 84)
  assert.ok(top.score > result.scores[1].score)
  assert.equal(top.breakdown.preferred > 0, true)
})

test('选英雄：没有候选返回 null；偏好列表优先于无偏好英雄', () => {
  assert.equal(chooseChampion({ role: 'top', ownedChampionIds: [1, 2], teamChampionIds: [1, 2], bannedIds: [], preferred: null, masteryList: [], opggRoles: null }), null)
  assert.equal(chooseChampion({ role: 'top', ownedChampionIds: [1], bannedIds: [1] }), null)
  const pick = chooseChampion({
    role: 'top',
    ownedChampionIds: [10, 20],
    preferred: { all: [], top: [20], jungle: [], mid: [], bottom: [], utility: [] },
    masteryList: [],
    opggRoles: [],
  })
  assert.equal(pick.championId, 20)
  assert.match(pick.reason, /上路偏好列表/)
})

test('选英雄：阵容启发式（缺前排 / AP / AD）只在提供标签时生效', () => {
  const base = {
    role: 'top',
    ownedChampionIds: [100, 200],
    preferred: null,
    masteryList: [],
    opggRoles: [],
  }
  const withoutTraits = chooseChampion(base)
  assert.ok(withoutTraits)
  const withTraits = chooseChampion({
    ...base,
    teamChampionIds: [100],
    championTraits: { 100: ['tank'], 200: ['tank', 'ap'] },
  })
  assert.equal(withTraits.championId, 200, '队伍已有前排时补 AP 更优')
  assert.match(withTraits.reason, /补 AP/)
})

test('召唤师技能：闪现按习惯放 D / F，另一技能来自 OP.GG 或位置默认', () => {
  const detail = opggDetailFor({ spells: [{ ids: [4, 14], play: 9000, winRate: 0.52, pickRate: 0.8 }] })
  const flashF = buildSummonerSpellPlan({ championId: 84, role: 'mid', opggDetail: detail, flashSlot: 'F' })
  assert.equal(flashF.spell1Id, 14)
  assert.equal(flashF.spell2Id, FLASH_SPELL_ID)
  assert.match(flashF.reason, /闪现放 F/)

  const flashD = buildSummonerSpellPlan({ championId: 84, role: 'mid', opggDetail: detail, flashSlot: 'D' })
  assert.equal(flashD.spell1Id, FLASH_SPELL_ID)
  assert.equal(flashD.spell2Id, 14)
  assert.match(flashD.reason, /闪现放 D/)

  const jungle = buildSummonerSpellPlan({ championId: 64, role: 'jungle', opggDetail: null, flashSlot: 'F' })
  assert.equal(jungle.spell2Id, FLASH_SPELL_ID)
  assert.equal(jungle.spell1Id, SMITE_SPELL_ID)
  assert.match(jungle.reason, /打野/)

  const invalidSlot = buildSummonerSpellPlan({ championId: 84, role: 'mid', opggDetail: null, flashSlot: 'x' })
  assert.equal(invalidSlot.spell2Id, FLASH_SPELL_ID, '非法习惯回退到闪现放 F')
  assert.equal(invalidSlot.spell1Id, 14)
})

test('符文：habits.runePageId 优先，否则按 OP.GG 主副系组装参数', () => {
  const existing = buildRunePlan({
    championId: 84,
    role: 'mid',
    habits: { runePageId: 42 },
    opggDetail: opggDetailFor({ runes: [{ primaryPageId: 8200, secondaryPageId: 8000, primaryRuneIds: [8214], secondaryRuneIds: [8009], statModIds: [5008], play: 100, winRate: 0.53 }] }),
  })
  assert.equal(existing.pageId, 42)
  assert.equal(existing.page, null)
  assert.match(existing.reason, /42/)

  const built = buildRunePlan({
    championId: 84,
    role: 'mid',
    habits: { runePageId: 0 },
    opggDetail: opggDetailFor({
      runes: [
        { primaryPageId: 8100, secondaryPageId: 8200, primaryRuneIds: [8112], secondaryRuneIds: [8226], statModIds: [5008], play: 100, winRate: 0.5 },
        { primaryPageId: 8200, secondaryPageId: 8000, primaryRuneIds: [8214, 8226], secondaryRuneIds: [8009], statModIds: [5008, 5002], play: 5000, winRate: 0.54 },
      ],
    }),
  })
  assert.equal(built.pageId, 0)
  assert.equal(built.page.primaryStyleId, 8200)
  assert.equal(built.page.subStyleId, 8000)
  assert.deepEqual(built.page.selectedPerkIds, [8214, 8226, 8009, 5008, 5002])
  assert.equal(built.page.current, true)
  assert.match(built.page.pageName, /LeagueBuddy/)
  assert.match(built.reason, /胜率 54\.0%/)

  assert.equal(buildRunePlan({ championId: 84, role: 'mid', habits: {}, opggDetail: opggDetailFor({ runes: [] }) }), null)
})

test('出装：habits.itemSetId 沿用已有方案，否则按 OP.GG starter/boots/core/last 组装', () => {
  const existing = buildItemSetPlan({ championId: 84, role: 'mid', habits: { itemSetId: 7 }, opggDetail: null, summonerId: 1001 })
  assert.deepEqual(existing.itemSet, { id: 7 })
  assert.match(existing.reason, /7/)

  const detail = opggDetailFor({
    items: {
      starter: [{ ids: [1056, 2003], play: 9000, win: 4700, winRate: 0.52 }],
      boots: [{ ids: [3020], play: 9000, win: 4600, winRate: 0.51 }],
      core: [{ ids: [6655, 4645, 3089], play: 5000, win: 2700, winRate: 0.54 }],
      last: [{ ids: [3135, 3157], play: 2000, win: 1100, winRate: 0.55 }],
    },
  })
  const plan = buildItemSetPlan({ championId: 84, role: 'mid', habits: {}, opggDetail: detail, summonerId: 1001 })
  assert.ok(plan && plan.itemSet)
  assert.equal(plan.itemSet.type, 'custom')
  assert.equal(plan.itemSet.map, 'SR')
  assert.equal(plan.itemSet.mode, 'CLASSIC')
  assert.deepEqual(plan.itemSet.associatedChampions, [84])
  assert.deepEqual(plan.itemSet.blocks.map((b) => b.type), ['出门装', '鞋子', '核心装', '后期装'])
  assert.deepEqual(plan.itemSet.blocks[0].items, [{ id: '1056', count: 1 }, { id: '2003', count: 1 }])
  assert.equal(plan.itemSet.summonerId, 1001)
  assert.match(plan.reason, /OP\.GG/)

  assert.equal(buildItemSetPlan({ championId: 84, role: 'mid', habits: {}, opggDetail: opggDetailFor({ items: {} }), summonerId: 1001 }), null)
})

test('对线建议：三档 level 与可解释 reason', () => {
  const advantage = buildLaneAdvice({
    role: 'mid',
    selfChampionId: 84,
    enemyChampionId: 1,
    opggDetail: opggDetailFor({ championId: 1, winRate: 0.47, counters: [{ championId: 84, play: 100, win: 56, winRate: 0.56 }] }),
    mastery: { championId: 84, masteryLevel: 12, masteryPoints: 200000, games: 100, winRate: 0.55, recent30: 10 },
  })
  assert.equal(advantage.level, 'advantage')
  assert.match(advantage.text, /占优/)
  assert.match(advantage.reason, /克制位/)
  assert.match(advantage.reason, /熟练度高/)

  const disadvantage = buildLaneAdvice({
    role: 'top',
    selfChampionId: 86,
    enemyChampionId: 122,
    opggDetail: opggDetailFor({ championId: 122, winRate: 0.55, counters: [] }),
    mastery: { championId: 86, masteryLevel: 1, masteryPoints: 500, games: 1, winRate: 0, recent30: 0 },
  })
  assert.equal(disadvantage.level, 'disadvantage')
  assert.match(disadvantage.text, /偏劣/)
  assert.match(disadvantage.reason, /胜率偏高/)
  assert.match(disadvantage.reason, /熟练度偏低/)

  const even = buildLaneAdvice({
    role: 'mid',
    selfChampionId: 84,
    enemyChampionId: 1,
    opggDetail: opggDetailFor({ championId: 1, winRate: 0.5, counters: [] }),
    mastery: null,
  })
  assert.equal(even.level, 'even')
  assert.match(even.text, /均势/)

  const noData = buildLaneAdvice({ role: 'mid', selfChampionId: 84, enemyChampionId: 1, opggDetail: null, mastery: null })
  assert.equal(noData.level, 'even')
  assert.match(noData.reason, /缺少对位数据/)
  assert.equal(normalizeRole('middle'), 'mid')
  assert.equal(normalizeRole('support'), 'utility')
})

test('planAction 新分支：技能 / 符文 / 出装参数与校验', () => {
  const spells = planAction({ type: 'champSelect:setSummonerSpells', spell1Id: 4, spell2Id: 14 })
  assert.deepEqual(spells.requests, [{ method: 'PATCH', path: '/lol-champ-select/v1/session/my-selection', body: { spell1Id: 4, spell2Id: 14 } }])
  assert.equal(planAction({ type: 'champSelect:setSummonerSpells', spell1Id: 4 }).error, '缺少召唤师技能信息')
  assert.equal(planAction({ type: 'champSelect:setSummonerSpells', spell1Id: 4, spell2Id: 4 }).error, '两个召唤师技能不能相同')

  const runes = planAction({ type: 'champSelect:setRunes', pageId: 42 })
  assert.deepEqual(runes.requests, [{ method: 'PUT', path: '/lol-perks/v1/currentpage', body: { id: 42 } }])
  const runesNew = planAction({ type: 'champSelect:setRunes', pageName: '测试', primaryStyleId: 8200, subStyleId: 8000, selectedPerkIds: [8214, 8009] })
  assert.equal(runesNew.requests[0].method, 'PUT')
  assert.equal(runesNew.requests[0].path, '/lol-perks/v1/currentpage')
  assert.equal(runesNew.requests[0].body.primaryStyleId, 8200)
  assert.deepEqual(runesNew.requests[0].body.selectedPerkIds, [8214, 8009])
  assert.equal(planAction({ type: 'champSelect:setRunes' }).error, '缺少符文页信息')
  assert.equal(planAction({ type: 'champSelect:setRunes', pageId: 0 }).error, '缺少符文页信息')

  const itemSet = { title: '推荐', blocks: [{ type: '核心装', items: [{ id: '6655', count: 1 }] }] }
  const items = planAction({ type: 'champSelect:setItemSet', summonerId: 1001, itemSet })
  assert.deepEqual(items.requests, [{ method: 'POST', path: '/lol-item-sets/v1/item-sets/1001/sets', body: itemSet }])
  assert.equal(planAction({ type: 'champSelect:setItemSet', itemSet }).error, '缺少出装方案信息')
  assert.equal(planAction({ type: 'champSelect:setItemSet', summonerId: 1001 }).error, '缺少出装方案信息')
  assert.equal(planAction({ type: 'champSelect:setItemSet', summonerId: 1001, itemSet: { title: 'x', blocks: 'bad' } }).error, '出装方案分组格式不正确')

  // 原有分支保持：actionId 0 合法
  assert.equal(planAction({ type: 'champSelect:hover', actionId: 0, championId: 84 }).requests[0].path, '/lol-champ-select/v1/session/actions/0')
  assert.equal(planAction({ type: 'champSelect:commit', actionId: 0, championId: 84 }).requests[0].path, '/lol-champ-select/v1/session/actions/0')
  assert.equal(planAction({ type: 'champSelect:benchPick', actionId: 0, championId: 84 }).requests[0].path, '/lol-champ-select/v1/session/actions/0')
})

function makeScenario(overrides = {}) {
  const calls = []
  const notes = []
  const config = {
    champSelect: { enabled: true, autoPick: true, autoSummonerSpells: true, autoRunes: true, autoItemSet: true, coachAdvice: true },
    habits: { flashSlot: 'F', runePageId: 0, itemSetId: 0, preferredChampions: { all: [], top: [], jungle: [], mid: [84], bottom: [], utility: [] } },
  }
  const gate = { isWriteAllowed: (risk) => risk === 'read' || overrides.writeAllowed !== false }
  const execute = async (name, params, meta) => {
    calls.push({ name, params, meta })
    if (overrides.execute) return overrides.execute(name, params, meta, calls)
    return { ok: true }
  }
  const notify = (payload) => notes.push(payload)
  const detail = opggDetailFor({
    championId: 84,
    spells: [{ ids: [4, 14], play: 9000, winRate: 0.53 }],
    runes: [{ primaryPageId: 8200, secondaryPageId: 8000, primaryRuneIds: [8214, 8226], secondaryRuneIds: [8009], statModIds: [5008], play: 9000, winRate: 0.53 }],
    items: {
      starter: [{ ids: [1056], play: 9000, winRate: 0.52 }],
      boots: [{ ids: [3020], play: 9000, winRate: 0.51 }],
      core: [{ ids: [6655, 4645], play: 5000, winRate: 0.54 }],
      last: [],
    },
    winRate: 0.47,
    counters: [{ championId: 84, play: 100, win: 56, winRate: 0.56 }],
  })
  const scenario = createChampSelectScenario({
    getConfig: () => (overrides.config ? overrides.config(config) : config),
    execute,
    notify,
    gate: overrides.gate || gate,
    now: () => 1766500000000,
    getMastery: async () => ({ champions: [{ championId: 84, masteryLevel: 10, masteryPoints: 150000, games: 60, winRate: 0.56, recent30: 8 }] }),
    getOpgg: async (query) => {
      if (query && query.detail) return query.championId === 1 ? { ...opggDetailFor({ championId: 1, winRate: 0.47, counters: [{ championId: 84, play: 100, win: 56, winRate: 0.56 }] }), counters: [{ championId: 84, play: 100, win: 56, winRate: 0.56 }] } : detail
      return { list: [{ championId: 84, positions: [{ role: 'MID', play: 9000, winRate: 0.53, pickRate: 0.1, roleRate: 0.8, tier: 'T1' }] }] }
    },
    getCollection: async () => ({ summoner: { summonerId: 1001 }, champions: [{ id: 84, owned: true }, { id: 1, owned: true }] }),
    ...(overrides.scenario || {}),
  })
  return { scenario, calls, notes, config }
}

const myTurn = (facts = {}) => ({
  type: 'champSelect.my_turn',
  facts: { actionId: 0, actionType: 'pick', championId: 0, remainingMs: 20000, role: 'mid', ...facts },
})

test('场景：轮到我选人时按顺序预选 → 技能 → 符文 → 出装 → 锁定，actionId 0 合法', async () => {
  const { scenario, calls, notes } = makeScenario()
  const result = await scenario.onEvent(myTurn({ actionId: 0, enemyChampionId: 1 }))
  assert.deepEqual(calls.map((c) => c.name), [
    'champSelect.hover',
    'champSelect.setSummonerSpells',
    'champSelect.setRunes',
    'champSelect.setItemSet',
    'champSelect.lockIn',
  ])
  assert.deepEqual(calls[0].params, { actionId: 0, championId: 84 })
  assert.deepEqual(calls[1].params, { spell1Id: 14, spell2Id: 4 })
  assert.equal(calls[2].params.primaryStyleId, 8200)
  assert.equal(calls[2].params.subStyleId, 8000)
  assert.equal(calls[3].params.summonerId, 1001)
  assert.equal(calls[3].params.itemSet.blocks.length, 3)
  assert.deepEqual(calls[4].params, { actionId: 0, championId: 84 })
  assert.equal(calls[0].meta.ruleId, RULE_ID)
  assert.ok(result.picked)

  // 同一 actionId 只执行一次
  const second = await scenario.onEvent(myTurn({ actionId: 0, enemyChampionId: 1 }))
  assert.equal(calls.length, 5)
  assert.equal(second.picked, null)

  // 教练建议：拿到敌方英雄才发，且不重复
  const coachNotes = notes.filter((n) => n.ruleId === COACH_RULE_ID)
  assert.equal(coachNotes.length, 1)
  assert.equal(coachNotes[0].level, 'remind')
  assert.match(coachNotes[0].text, /占优/)
  assert.equal(coachNotes[0].event.type, 'champSelect.my_turn')

  const state = scenario.getState()
  assert.deepEqual(state.processedActionIds, [0])
  assert.equal(state.lastPick.actionId, 0)
  assert.equal(state.lastPick.championId, 84)
  assert.equal(state.lastAdvice.level, 'advantage')
})

test('场景：未启用忽略事件；禁选 / ban 不触发自动选人', async () => {
  const disabled = makeScenario({ config: (cfg) => ({ ...cfg, champSelect: { ...cfg.champSelect, enabled: false } }) })
  assert.equal(await disabled.scenario.onEvent(myTurn()), null)
  assert.equal(disabled.calls.length, 0)
  assert.equal(disabled.notes.length, 0)

  const enabled = makeScenario()
  await enabled.scenario.onEvent(myTurn({ actionType: 'ban', actionId: 3 }))
  assert.equal(enabled.calls.length, 0, 'ban 行动不自动锁定英雄')
})

test('场景：总开关未开启时被拦截并通知，不调用任何写能力', async () => {
  const { scenario, calls, notes } = makeScenario({ writeAllowed: false })
  const result = await scenario.onEvent(myTurn({ actionId: 5 }))
  assert.equal(calls.length, 0)
  assert.equal(result.picked.blocked, true)
  assert.ok(notes.some((n) => n.ruleId === RULE_ID && /拦截/.test(n.text)))
  assert.equal(scenario.getState().lastBlocked.actionId, 5)
  assert.equal(scenario.getState().lastPick, null)
})

test('场景：execute 失败时通知原因但不抛错，后续步骤继续', async () => {
  const { scenario, notes } = makeScenario({
    writeAllowed: true,
    execute: (name) => (name === 'champSelect.setSummonerSpells' ? { ok: false, error: '客户端返回 404' } : { ok: true }),
  })
  const result = await scenario.onEvent(myTurn({ actionId: 7 }))
  assert.equal(result.picked.championId, 84)
  const failure = notes.find((n) => n.ruleId === RULE_ID && /失败/.test(n.text))
  assert.ok(failure)
  assert.match(failure.text, /客户端返回 404/)
  assert.equal(result.picked.steps.find((s) => s.name === 'champSelect.setSummonerSpells').ok, false)
  assert.equal(result.picked.steps.find((s) => s.name === 'champSelect.lockIn').ok, true)

  const throwing = makeScenario({
    writeAllowed: true,
    execute: (name) => {
      if (name === 'champSelect.hover') throw new Error('连接已断开')
      return { ok: true }
    },
  })
  const res2 = await throwing.scenario.onEvent(myTurn({ actionId: 8 }))
  assert.ok(res2.picked)
  assert.ok(throwing.notes.some((n) => n.ruleId === RULE_ID && /连接已断开/.test(n.text)))
  assert.equal(res2.picked.steps.find((s) => s.name === 'champSelect.hover').ok, false)
})

test('场景：开关分别关闭技能/符文/出装；教练建议拿不到敌方英雄时不发', async () => {
  const { scenario, calls, notes } = makeScenario({
    config: (cfg) => ({
      ...cfg,
      champSelect: { ...cfg.champSelect, autoSummonerSpells: false, autoRunes: false, autoItemSet: false },
    }),
  })
  await scenario.onEvent(myTurn({ actionId: 1 }))
  assert.deepEqual(calls.map((c) => c.name), ['champSelect.hover', 'champSelect.lockIn'])
  assert.equal(notes.length, 0, '没有敌方英雄不发教练建议')

  const started = makeScenario()
  const res = await started.scenario.onEvent({ type: 'champSelect.started', facts: { queueId: 420, gameMode: 'CLASSIC', enemyChampionId: 1, selfChampionId: 84, role: 'mid' } })
  assert.equal(res.advice.level, 'advantage')
  assert.equal(started.calls.length, 0, 'champSelect.started 不触发自动选人')
  assert.equal(started.notes.filter((n) => n.ruleId === COACH_RULE_ID).length, 1)
  assert.match(started.notes[0].text, /占优/)
})
