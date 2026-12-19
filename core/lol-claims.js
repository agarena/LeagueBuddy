'use strict'

const { lcuRequest } = require('./lcu/api')

const SELECT_MISSION_STATUS = 'SELECT_REWARDS'
const PENDING_GRANT_STATUS = 'PENDING_SELECTION'
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function describe(res) {
  if (!res) return '没有收到客户端响应'
  if (res.error) return res.error === 'timeout' ? '客户端响应超时' : res.error
  const j = res.json
  if (j && typeof j === 'object') {
    const msg = j.message || j.errorCode || j.error
    if (msg) return `${msg}（HTTP ${res.status}）`
  }
  return `客户端返回 HTTP ${res.status || 0}`
}

function ok(res) {
  return !!(res && res.status >= 200 && res.status < 300)
}

function unavailable(reason) {
  return { available: false, items: [], reason }
}

function text(v) {
  return v == null ? '' : String(v)
}

function titleOf(obj, fallback) {
  return (
    text(obj && obj.localizations && (obj.localizations.title || obj.localizations.name)) ||
    text(obj && (obj.internalName || obj.name || obj.description)) ||
    fallback
  )
}

function mapMission(mission) {
  const rewards = (Array.isArray(mission.rewards) ? mission.rewards : [])
    .map((reward, index) => ({
      rewardGroup: text(reward.rewardGroup) || `group-${index + 1}`,
      title: text(reward.description) || text(reward.localizations && reward.localizations.title) || text(reward.rewardGroup) || '奖励',
      icon: text(reward.iconUrl),
    }))
    .filter((reward) => reward.rewardGroup || reward.title)
  const uniqueGroups = []
  for (const reward of rewards) {
    if (reward.rewardGroup && !uniqueGroups.includes(reward.rewardGroup)) uniqueGroups.push(reward.rewardGroup)
  }
  const maxSelect = Math.max(1, Number(mission.rewardStrategy && mission.rewardStrategy.selectMaxGroupCount) || 1)
  return {
    id: text(mission.id),
    title: text(mission.internalName) || titleOf(mission, '任务奖励'),
    status: text(mission.status),
    rewards,
    maxSelect,
    rewardGroups: uniqueGroups.slice(0, maxSelect),
  }
}

function mapGrant(grant) {
  const rg = (grant && grant.rewardGroup) || {}
  const rewards = (Array.isArray(rg.rewards) ? rg.rewards : []).map((reward, index) => ({
    id: text(reward.id) || `reward-${index + 1}`,
    title: titleOf(reward, '奖励'),
    icon: text(reward.media && reward.media.iconUrl),
  }))
  const maxSelect = Math.max(1, Number(rg.selectionStrategyConfig && rg.selectionStrategyConfig.maxSelectionsAllowed) || 1)
  const selections = []
  for (const reward of rewards) {
    if (reward.id && !selections.includes(reward.id)) selections.push(reward.id)
    if (selections.length >= maxSelect) break
  }
  return {
    id: text(grant.info && grant.info.id) || text(grant.id),
    title: titleOf(rg, '待选奖励'),
    rewardGroupId: text(rg.id),
    rewards,
    maxSelect,
    selections,
  }
}

function mapEventRewardOptions(item) {
  const options = Array.isArray(item && item.rewardOptions) ? item.rewardOptions : []
  return options
    .filter((reward) => text(reward && reward.state) === 'Unselected')
    .map((reward) => ({
      rewardGroupId: text(reward.rewardGroupId),
      name: text(reward.rewardName) || '奖励',
      icon: text(reward.thumbIconPath),
    }))
}

async function listMissions({ conn, request = lcuRequest } = {}) {
  const res = await request(conn, '/lol-missions/v1/missions', { timeout: 15000 })
  if (!ok(res) || !Array.isArray(res.json)) {
    return unavailable(`读取任务奖励失败：${describe(res)}`)
  }
  const items = res.json.filter((mission) => mission && mission.status === SELECT_MISSION_STATUS).map(mapMission)
  return { available: true, items }
}

async function claimMission({ conn, mission, rewardGroups, request = lcuRequest } = {}) {
  const chosen = Array.isArray(rewardGroups) ? rewardGroups.slice(0, mission.maxSelect || 1) : mission.rewardGroups || []
  if (!mission || !mission.id) return { ok: false, reason: '缺少任务编号' }
  if (!chosen.length) return { ok: false, reason: '这个任务没有可选的奖励组' }
  const res = await request(conn, `/lol-missions/v1/player/${encodeURIComponent(mission.id)}`, {
    method: 'PUT',
    body: { rewardGroups: chosen },
    timeout: 15000,
  })
  if (!ok(res)) return { ok: false, reason: describe(res) }
  const after = await request(conn, '/lol-missions/v1/missions', { timeout: 15000 })
  if (ok(after) && Array.isArray(after.json)) {
    const still = after.json.find((row) => row && text(row.id) === mission.id && row.status === SELECT_MISSION_STATUS)
    if (still) return { ok: false, confirmed: false, reason: '客户端已接受请求，但任务仍显示待领取' }
  }
  const titles = mission.rewards
    .filter((reward) => chosen.includes(reward.rewardGroup))
    .map((reward) => reward.title)
  return { ok: true, confirmed: true, summary: `已领取任务奖励${titles.length ? `：${titles.join('、')}` : ''}` }
}

async function listGrants({ conn, request = lcuRequest } = {}) {
  const res = await request(conn, `/lol-rewards/v1/grants?status=${PENDING_GRANT_STATUS}`, { timeout: 15000 })
  if (!ok(res) || !Array.isArray(res.json)) {
    return unavailable(`读取待选奖励失败：${describe(res)}`)
  }
  const items = res.json.map(mapGrant).filter((grant) => grant.id && grant.rewardGroupId)
  return { available: true, items }
}

async function claimGrant({ conn, grant, selections, request = lcuRequest } = {}) {
  if (!grant || !grant.id || !grant.rewardGroupId) return { ok: false, reason: '缺少奖励编号' }
  const chosen = Array.isArray(selections) ? selections.slice(0, grant.maxSelect || 1) : grant.selections || []
  if (!chosen.length) return { ok: false, reason: '没有可选的奖励' }
  const res = await request(conn, `/lol-rewards/v1/grants/${encodeURIComponent(grant.id)}/select`, {
    method: 'POST',
    body: { grantId: grant.id, rewardGroupId: grant.rewardGroupId, selections: chosen },
    timeout: 15000,
  })
  if (!ok(res)) return { ok: false, reason: describe(res) }
  const after = await request(conn, `/lol-rewards/v1/grants?status=${PENDING_GRANT_STATUS}`, { timeout: 15000 })
  if (ok(after) && Array.isArray(after.json)) {
    const still = after.json.find((row) => text(row && row.info && row.info.id) === grant.id)
    if (still) return { ok: false, confirmed: false, reason: '客户端已接受请求，但奖励仍显示待选择' }
  }
  const titles = grant.rewards.filter((reward) => chosen.includes(reward.id)).map((reward) => reward.title)
  return { ok: true, confirmed: true, summary: `已选择奖励${titles.length ? `：${titles.join('、')}` : ''}` }
}

async function eventRewardDetails(eventId, request, conn) {
  try {
    const [a, b] = await Promise.all([
      request(conn, `/lol-event-hub/v1/events/${encodeURIComponent(eventId)}/reward-track/items`, { timeout: 12000 }),
      request(conn, `/lol-event-hub/v1/events/${encodeURIComponent(eventId)}/reward-track/bonus-items`, { timeout: 12000 }),
    ])
    const rows = [...(ok(a) && Array.isArray(a.json) ? a.json : []), ...(ok(b) && Array.isArray(b.json) ? b.json : [])]
    return rows.flatMap(mapEventRewardOptions)
  } catch {
    return []
  }
}

async function listEventRewards({ conn, request = lcuRequest } = {}) {
  const res = await request(conn, '/lol-event-hub/v1/events', { timeout: 15000 })
  if (!ok(res) || !Array.isArray(res.json)) {
    return unavailable(`读取活动奖励失败：${describe(res)}`)
  }
  const raw = res.json.filter((event) => event && event.eventInfo && Number(event.eventInfo.unclaimedRewardCount) > 0)
  const items = await Promise.all(
    raw.map(async (event) => {
      const eventId = text(event.eventId)
      return {
        id: eventId,
        title: text(event.eventInfo.eventName) || '活动奖励',
        unclaimedCount: Number(event.eventInfo.unclaimedRewardCount) || 0,
        rewards: await eventRewardDetails(eventId, request, conn),
      }
    })
  )
  return { available: true, items }
}

async function claimEventReward({ conn, event, request = lcuRequest, delay = sleep } = {}) {
  if (!event || !event.id) return { ok: false, reason: '缺少活动编号' }
  const res = await request(conn, `/lol-event-hub/v1/events/${encodeURIComponent(event.id)}/reward-track/claim-all`, {
    method: 'POST',
    timeout: 15000,
  })
  if (!ok(res)) return { ok: false, reason: describe(res) }
  await delay(1200)
  const after = await request(conn, '/lol-event-hub/v1/events', { timeout: 15000 })
  if (ok(after) && Array.isArray(after.json)) {
    const row = after.json.find((item) => text(item && item.eventId) === event.id)
    const left = row && row.eventInfo ? Number(row.eventInfo.unclaimedRewardCount) || 0 : 0
    if (left > 0 && left >= (event.unclaimedCount || 0)) {
      return { ok: false, confirmed: false, reason: '客户端已接受请求，但活动仍显示有未领奖励' }
    }
  }
  return { ok: true, confirmed: true, summary: `已领取活动奖励：${event.title}` }
}

async function getGameClaims({ conn, request = lcuRequest } = {}) {
  const [missions, grants, events] = await Promise.all([
    listMissions({ conn, request }).catch((e) => unavailable(e.message || String(e))),
    listGrants({ conn, request }).catch((e) => unavailable(e.message || String(e))),
    listEventRewards({ conn, request }).catch((e) => unavailable(e.message || String(e))),
  ])
  return { missions, grants, events }
}

module.exports = {
  SELECT_MISSION_STATUS,
  PENDING_GRANT_STATUS,
  mapMission,
  mapGrant,
  mapEventRewardOptions,
  listMissions,
  claimMission,
  listGrants,
  claimGrant,
  listEventRewards,
  claimEventReward,
  getGameClaims,
}
