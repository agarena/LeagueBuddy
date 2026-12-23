'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { createClaimCenter } = require('../core/claim-center')

function basePoro(overrides = {}) {
  return {
    AREA_NAME: { 12: '无畏先锋' },
    buildOwnershipIndex: () => ({ champions: new Map(), skins: new Map() }),
    getCredential: async () => ({ kind: 'wx', area: 12, walletLevel: 600 }),
    fetchSignin: async () => ({ month: 202612, signedToday: true, days: 3, tiers: [], initialReward: '', initialFinished: false }),
    fetchChestFresh: async () => ({ userLeft: 1, claimable: true }),
    fetchWallet: async () => ({ silver: 100, gold: 5, summonerLevel: 600 }),
    fetchTasks: async () => [{ id: 't1', title: '完成一局', progress: 1, target: 1, completed: true, rewards: ['赏银×10'] }],
    fetchFragments: async () => [{ code: '306', name: '天启者卡尔玛碎片', need: 100, count: 10, targetOwned: true, targetOwnedKnown: true }],
    fetchShop: async () => ({ items: [{ goodsId: 402, name: '蓝色精粹x100', exchangeable: true, price: 100, limitLeft: 3 }] }),
    signInDaily: async () => ({ ok: true, summary: '签到成功' }),
    claimSigninTiers: async () => ({ ok: true, skipped: true, steps: [{ stage: null, ok: true, skipped: true, summary: '没有可领取的档位' }] }),
    claimFreeChest: async () => ({ ok: true, summary: '宝箱成功' }),
    exchangeGoods: async () => ({ ok: true, steps: [{ goodsId: 402, name: '蓝色精粹x100', ok: true, summary: '已兑换 1 件' }] }),
    getConfig: () => ({ items: [{ goodsId: 402, name: '蓝色精粹x100', quantity: 1 }] }),
    ...overrides,
  }
}

function baseClaims(overrides = {}) {
  return {
    getGameClaims: async () => ({
      missions: { available: true, items: [] },
      grants: { available: true, items: [] },
      events: { available: true, items: [] },
    }),
    listMissions: async () => ({ available: true, items: [] }),
    claimMission: async () => ({ ok: true, summary: '任务已领取' }),
    listGrants: async () => ({ available: true, items: [] }),
    claimGrant: async () => ({ ok: true, summary: '奖励已选择' }),
    listEventRewards: async () => ({ available: true, items: [] }),
    claimEventReward: async () => ({ ok: true, summary: '活动奖励已领取' }),
    ...overrides,
  }
}

test('overview keeps each section independent when a source fails', async () => {
  const center = createClaimCenter({
    poro: basePoro({
      fetchSignin: async () => { throw new Error('签到接口超时') },
      fetchTasks: async () => { throw new Error('任务接口不可用') },
      fetchFragments: async () => [],
    }),
    lolClaims: baseClaims({
      getGameClaims: async () => ({
        missions: { available: false, items: [], reason: '任务奖励接口 HTTP 404' },
        grants: { available: true, items: [{ id: 'g1' }] },
        events: { available: true, items: [] },
      }),
    }),
  })
  const data = await center.overview({ port: 1 })
  assert.equal(data.signin.ok, false)
  assert.match(data.signin.error, /签到接口超时/)
  assert.equal(data.chest.ok, true)
  assert.equal(data.chest.claimable, true)
  assert.equal(data.wallet.ok, true)
  assert.equal(data.wallet.silver, 100)
  assert.equal(data.tasks.ok, false)
  assert.match(data.tasks.error, /任务接口不可用/)
  assert.equal(data.fragments.ok, true)
  assert.equal(data.shop.ok, true)
  assert.equal(data.shop.items.length, 1)
  assert.equal(data.areaName, '无畏先锋')
  assert.equal(data.gameClaims.missions.available, false)
  assert.equal(data.gameClaims.grants.available, true)
})

test('overview passes fragment counts into shop items', async () => {
  let captured = null
  const center = createClaimCenter({
    poro: basePoro({
      fetchFragments: async () => [{ code: '306', count: 40, need: 300, targetOwned: false, targetOwnedKnown: true }],
      fetchShop: async (cred, wallet, ownership, fragmentInfo) => {
        captured = fragmentInfo
        return { items: [{ goodsId: 402, name: '蓝色精粹x100', exchangeable: true, price: 100, limitLeft: 3 }] }
      },
    }),
    lolClaims: baseClaims(),
  })
  const data = await center.overview({ port: 1 })
  assert.equal(data.shop.ok, true)
  assert.ok(captured instanceof Map)
  assert.deepEqual(captured.get('306'), { count: 40, need: 300 })
})

test('overview reports unavailable login on poro sections while keeping game claims', async () => {
  const center = createClaimCenter({
    poro: basePoro({ getCredential: async () => { throw new Error('未取得腾讯登录态') } }),
    lolClaims: baseClaims({
      getGameClaims: async () => ({ missions: { available: true, items: [{ id: 'm1' }] }, grants: { available: true, items: [] }, events: { available: true, items: [] } }),
    }),
  })
  const data = await center.overview({ port: 1 })
  assert.equal(data.credential, null)
  assert.equal(data.signin.ok, false)
  assert.match(data.signin.error, /未取得腾讯登录态/)
  assert.equal(data.shop.ok, false)
  assert.equal(data.gameClaims.missions.items.length, 1)
})

test('batch run continues after individual failures across every category', async () => {
  const missionCalls = []
  const center = createClaimCenter({
    poro: basePoro({
      signInDaily: async () => { throw new Error('签到超时') },
      claimSigninTiers: async () => ({
        ok: false,
        steps: [
          { stage: 1, ok: true, summary: '第 1 天档已领取' },
          { stage: 3, ok: false, summary: '第 3 天档领取失败' },
          { stage: 7, ok: true, summary: '第 7 天档已领取' },
        ],
      }),
      claimFreeChest: async () => ({ ok: true, summary: '宝箱成功' }),
      exchangeGoods: async () => ({
        ok: false,
        steps: [
          { goodsId: 1, name: '商品A', ok: false, summary: '商品A 余额不足' },
          { goodsId: 2, name: '商品B', ok: true, summary: '商品B 已兑换' },
        ],
      }),
    }),
    lolClaims: baseClaims({
      listMissions: async () => ({ available: true, items: [{ id: 'm1', title: '任务一' }, { id: 'm2', title: '任务二' }] }),
      claimMission: async ({ mission }) => {
        missionCalls.push(mission.id)
        if (mission.id === 'm1') throw new Error('任务一超时')
        return { ok: true, summary: '任务二已领取' }
      },
      listGrants: async () => ({ available: true, items: [] }),
      listEventRewards: async () => ({ available: false, items: [], reason: '活动接口 HTTP 404' }),
    }),
  })
  const result = await center.run({ port: 1 }, { actions: ['signin', 'tiers', 'chest', 'missions', 'grants', 'events', 'shop'] })
  const labels = result.tasks.map((t) => `${t.label}|${t.ok}`)
  assert.deepEqual(labels, [
    '喜庆魄罗签到|false',
    '喜庆魄罗礼物第 1 天档|true',
    '喜庆魄罗礼物第 3 天档|false',
    '喜庆魄罗礼物第 7 天档|true',
    '商城每日宝箱|true',
    '奖励|true',
    '任务·任务一|false',
    '任务·任务二|true',
    '事件中心|false',
    '赏金魄罗商店·商品A|true',
    '赏金魄罗商店·商品B|true',
  ])
  assert.deepEqual(missionCalls, ['m1', 'm2'])
  // 余额不足/已达上限按完成处理，不算失败
  const shopA = result.tasks.find((t) => t.label === '赏金魄罗商店·商品A')
  assert.equal(shopA.benign, true)
  assert.equal(shopA.skipped, true)
  assert.equal(result.counts.failed, 4)
  assert.equal(result.counts.succeeded, 7)
  assert.equal(result.ok, false)
  assert.equal(result.tasks.find((t) => t.label === '奖励').skipped, true)
  assert.match(result.tasks.find((t) => t.label === '事件中心').summary, /未执行/)
})

test('credential failure blocks only poro actions and still runs game reward claims', async () => {
  let missionsClaimed = 0
  const center = createClaimCenter({
    poro: basePoro({ getCredential: async () => { throw new Error('未取得登录态') } }),
    lolClaims: baseClaims({
      listMissions: async () => ({ available: true, items: [{ id: 'm1', title: '任务一' }] }),
      claimMission: async () => { missionsClaimed += 1; return { ok: true, summary: '已领取' } },
    }),
  })
  const result = await center.run({ port: 1 }, { actions: ['signin', 'chest', 'missions'] })
  const signin = result.tasks.find((t) => t.label === '喜庆魄罗签到')
  const chest = result.tasks.find((t) => t.label === '商城每日宝箱')
  assert.equal(signin.ok, false)
  assert.match(signin.summary, /未执行：未取得登录态/)
  assert.match(chest.summary, /未执行/)
  assert.equal(result.tasks.find((t) => t.label === '任务·任务一').ok, true)
  assert.equal(missionsClaimed, 1)
})

test('selected game rewards only claim checked items and keep the rest pending', async () => {
  const claimed = { missions: [], grants: [], events: [] }
  const center = createClaimCenter({
    poro: basePoro(),
    lolClaims: baseClaims({
      listMissions: async () => ({ available: true, items: [{ id: 'm1', title: '任务一' }, { id: 'm2', title: '任务二' }] }),
      claimMission: async ({ mission }) => { claimed.missions.push(mission.id); return { ok: true, summary: '已领取' } },
      listGrants: async () => ({ available: true, items: [{ id: 'g1', title: '奖励一' }, { id: 'g2', title: '奖励二' }] }),
      claimGrant: async ({ grant }) => { claimed.grants.push(grant.id); return { ok: true, summary: '已选择' } },
      listEventRewards: async () => ({ available: true, items: [{ id: 'e1', title: '活动一' }] }),
      claimEventReward: async ({ event }) => { claimed.events.push(event.id); return { ok: true, summary: '已领取' } },
    }),
  })
  const result = await center.run({ port: 1 }, {
    actions: ['grants', 'missions', 'events'],
    selection: { missions: ['m2'], grants: ['g2'], events: [] },
  })
  assert.deepEqual(claimed, { missions: ['m2'], grants: ['g2'], events: [] })
  assert.deepEqual(result.tasks.map((t) => `${t.label}|${t.ok}|${!!t.skipped}`), [
    '奖励·奖励二|true|false',
    '任务·任务二|true|false',
    '事件中心|true|true',
  ])
  assert.equal(result.ok, true)
})

test('game claims can be refreshed independently of poro credentials', async () => {
  const claims = { missions: { available: true, items: [] }, grants: { available: true, items: [] }, events: { available: true, items: [] } }
  const center = createClaimCenter({
    poro: basePoro({ getCredential: async () => { throw new Error('不应读取魄罗凭证') } }),
    lolClaims: baseClaims({ getGameClaims: async () => claims }),
  })
  assert.deepEqual(await center.gameClaims({ port: 1 }), claims)
})

test('qq credential works for overview and batch run like wechat', async () => {
  const claimed = []
  const center = createClaimCenter({
    poro: basePoro({
      getCredential: async () => ({ kind: 'qq', area: 12, walletLevel: 320 }),
      signInDaily: async () => { claimed.push('signin'); return { ok: true, summary: '签到成功' } },
      claimFreeChest: async () => { claimed.push('chest'); return { ok: true, summary: '宝箱成功' } },
    }),
    lolClaims: baseClaims(),
  })
  const data = await center.overview({ port: 1 })
  assert.deepEqual(data.credential, { kind: 'qq', verified: true })
  assert.equal(data.signin.ok, true)
  assert.equal(data.chest.ok, true)
  const result = await center.run({ port: 1 }, { actions: ['signin', 'chest'] })
  assert.deepEqual(claimed, ['signin', 'chest'])
  assert.equal(result.ok, true)
  assert.equal(result.counts.succeeded, 2)
  assert.equal(result.counts.failed, 0)
})

test('dry run does not send reward claim requests and shop without items is a successful skip', async () => {
  let claimed = 0
  const center = createClaimCenter({
    poro: basePoro({
      getConfig: () => ({ items: [] }),
      claimSigninTiers: async () => ({ ok: true, steps: [{ stage: 1, ok: true, dry: true, summary: '[dry]' }] }),
    }),
    lolClaims: baseClaims({
      listMissions: async () => ({ available: true, items: [{ id: 'm1', title: '任务一' }] }),
      claimMission: async () => { claimed += 1; return { ok: true } },
    }),
  })
  const result = await center.run({ port: 1 }, { actions: ['tiers', 'missions', 'shop'], dry: true })
  assert.equal(claimed, 0)
  assert.equal(result.ok, true)
  assert.equal(result.tasks.find((t) => t.label === '赏金魄罗商店兑换').skipped, true)
})
