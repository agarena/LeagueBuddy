'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const {
  mapMission,
  mapGrant,
  listMissions,
  claimMission,
  listGrants,
  claimGrant,
  listEventRewards,
  claimEventReward,
  getGameClaims,
} = require('../core/lol-claims')

function mission(overrides = {}) {
  return {
    id: 'm1',
    internalName: '每日首胜',
    status: 'SELECT_REWARDS',
    rewardStrategy: { selectMaxGroupCount: 1 },
    rewards: [{ rewardGroup: 'g1', description: '蓝色精粹×100', iconUrl: '/icon.png' }],
    ...overrides,
  }
}

function grant(overrides = {}) {
  return {
    info: { id: 'r1' },
    rewardGroup: {
      id: 'rg1',
      localizations: { title: '欢迎奖励' },
      selectionStrategyConfig: { maxSelectionsAllowed: 1 },
      rewards: [{ id: 'a', localizations: { title: '皮肤碎片' }, media: { iconUrl: '/a.png' } }],
    },
    ...overrides,
  }
}

test('mission mapping keeps only SELECT_REWARDS and selects up to the allowed group count', async () => {
  const request = async () => ({ status: 200, json: [mission(), mission({ id: 'm2', status: 'COMPLETED' })] })
  const listed = await listMissions({ conn: {}, request })
  assert.equal(listed.available, true)
  assert.equal(listed.items.length, 1)
  assert.deepEqual(listed.items[0].rewardGroups, ['g1'])
  assert.equal(listed.items[0].maxSelect, 1)

  const mapped = mapMission(mission({
    rewardStrategy: { selectMaxGroupCount: 2 },
    rewards: [
      { rewardGroup: 'g1', description: 'A' },
      { rewardGroup: 'g1', description: 'A duplicate' },
      { rewardGroup: 'g2', description: 'B' },
    ],
  }))
  assert.deepEqual(mapped.rewardGroups, ['g1', 'g2'])
})

test('claimMission sends chosen reward groups and confirms the mission leaves SELECT_REWARDS', async () => {
  let list = [mission()]
  const calls = []
  const request = async (conn, path, opts = {}) => {
    calls.push({ path, method: opts.method, body: opts.body })
    if (path === '/lol-missions/v1/missions') return { status: 200, json: list }
    if (path === '/lol-missions/v1/player/m1') {
      list = []
      return { status: 204, json: null }
    }
    return { status: 404 }
  }
  const listed = await listMissions({ request })
  const result = await claimMission({ conn: {}, mission: listed.items[0], request })
  assert.equal(result.ok, true)
  assert.equal(result.confirmed, true)
  assert.deepEqual(calls.find((c) => c.method === 'PUT').body, { rewardGroups: ['g1'] })
  assert.match(result.summary, /蓝色精粹/)

  const stuck = await claimMission({ conn: {}, mission: listed.items[0], request: async (c, path) => {
    if (path === '/lol-missions/v1/missions') return { status: 200, json: [mission()] }
    return { status: 204 }
  } })
  assert.equal(stuck.ok, false)
  assert.equal(stuck.confirmed, false)
  assert.match(stuck.reason, /仍显示待领取/)
})

test('reward grants map pending selections, post carefully and detect unconfirmed grants', async () => {
  let list = [grant()]
  const calls = []
  const request = async (conn, path, opts = {}) => {
    calls.push({ path, method: opts.method, body: opts.body })
    if (path.startsWith('/lol-rewards/v1/grants?')) return { status: 200, json: list }
    if (path === '/lol-rewards/v1/grants/r1/select') {
      list = []
      return { status: 204 }
    }
    return { status: 404 }
  }
  const listed = await listGrants({ request })
  assert.equal(listed.available, true)
  assert.equal(listed.items[0].id, 'r1')
  assert.deepEqual(listed.items[0].selections, ['a'])
  const result = await claimGrant({ conn: {}, grant: listed.items[0], request })
  assert.equal(result.ok, true)
  assert.deepEqual(calls.find((c) => c.method === 'POST').body, { grantId: 'r1', rewardGroupId: 'rg1', selections: ['a'] })

  const unconfirmed = await claimGrant({ conn: {}, grant: mapGrant(grant()), request: async (c, path) => {
    if (path.startsWith('/lol-rewards/v1/grants?')) return { status: 200, json: [grant()] }
    return { status: 204 }
  } })
  assert.equal(unconfirmed.ok, false)
  assert.match(unconfirmed.reason, /仍显示待选择/)
})

test('event rewards list unclaimed events with reward names and confirm via claim-all', async () => {
  let events = [{ eventId: 'e1', eventInfo: { eventName: '魔女之约', unclaimedRewardCount: 2 } }]
  const calls = []
  const request = async (conn, path, opts = {}) => {
    calls.push({ path, method: opts.method })
    if (path === '/lol-event-hub/v1/events') return { status: 200, json: events }
    if (path === '/lol-event-hub/v1/events/e1/reward-track/items') {
      return { status: 200, json: [{ rewardOptions: [{ state: 'Unselected', rewardGroupId: 'x', rewardName: '图标', thumbIconPath: '/i.png' }] }] }
    }
    if (path === '/lol-event-hub/v1/events/e1/reward-track/bonus-items') return { status: 200, json: [] }
    if (path === '/lol-event-hub/v1/events/e1/reward-track/claim-all') {
      events = [{ eventId: 'e1', eventInfo: { eventName: '魔女之约', unclaimedRewardCount: 0 } }]
      return { status: 204 }
    }
    return { status: 404 }
  }
  const listed = await listEventRewards({ request })
  assert.equal(listed.items.length, 1)
  assert.equal(listed.items[0].rewards[0].name, '图标')
  const result = await claimEventReward({ conn: {}, event: listed.items[0], request, delay: async () => {} })
  assert.equal(result.ok, true)
  assert.equal(calls.filter((c) => c.path.endsWith('claim-all')).length, 1)

  const stuck = await claimEventReward({
    conn: {},
    event: listed.items[0],
    request: async (c, path) => {
      if (path === '/lol-event-hub/v1/events') return { status: 200, json: [{ eventId: 'e1', eventInfo: { unclaimedRewardCount: 2 } }] }
      return { status: 204 }
    },
    delay: async () => {},
  })
  assert.equal(stuck.ok, false)
  assert.equal(stuck.confirmed, false)
})

test('game claims degrade per source when an endpoint is unavailable', async () => {
  const request = async (conn, path) => {
    if (path === '/lol-missions/v1/missions') return { status: 404, json: null }
    if (path.startsWith('/lol-rewards/v1/grants?')) return { status: 200, json: [] }
    if (path === '/lol-event-hub/v1/events') return { status: 200, json: [] }
    return { status: 404 }
  }
  const result = await getGameClaims({ conn: {}, request })
  assert.equal(result.missions.available, false)
  assert.match(result.missions.reason, /HTTP 404/)
  assert.equal(result.grants.available, true)
  assert.equal(result.events.available, true)
})
