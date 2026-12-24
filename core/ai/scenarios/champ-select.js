'use strict'

// 选人自动配置与教练建议场景。
// 读 coach-rules.json 的 champSelect / habits：轮到自己选人时按熟练度、OP.GG 与偏好选英雄，
// 依次预选 → 技能 → 符文 → 出装 → 锁定；有对位敌方英雄时给出对线建议。
// 所有写能力先过 gate.isWriteAllowed('write')；execute 失败只通知不抛错；同一 actionId 只执行一次。

const {
  chooseChampion,
  buildSummonerSpellPlan,
  buildRunePlan,
  buildItemSetPlan,
  buildLaneAdvice,
  normalizeRole,
} = require('../champ-config')

const RULE_ID = 'champ-select.auto-config'
const COACH_RULE_ID = 'champ-select.coach'

function errorText(error) {
  return (error && error.message) || String(error || '未知错误')
}

function toPositiveInt(value) {
  const n = Number(value)
  return Number.isInteger(n) && n > 0 ? n : 0
}

function normalizeMasteryList(raw) {
  if (!raw) return []
  if (Array.isArray(raw)) return raw
  if (Array.isArray(raw.champions)) return raw.champions
  return []
}

function normalizeCollection(raw) {
  if (!raw || typeof raw !== 'object') return { ownedChampionIds: null, summonerId: 0 }
  const champions = Array.isArray(raw.champions) ? raw.champions : []
  const owned = []
  for (const row of champions) {
    if (!row || typeof row !== 'object') continue
    if (row.owned === false) continue
    const id = toPositiveInt(row.id != null ? row.id : row.championId)
    if (id > 0) owned.push(id)
  }
  const summoner = raw.summoner && typeof raw.summoner === 'object' ? raw.summoner : {}
  return {
    ownedChampionIds: owned.length ? owned : null,
    summonerId: toPositiveInt(summoner.summonerId != null ? summoner.summonerId : raw.summonerId),
  }
}

function enemyChampionFromFacts(facts) {
  const f = facts && typeof facts === 'object' ? facts : {}
  const direct = toPositiveInt(f.enemyChampionId) ||
    toPositiveInt(f.opponentChampionId) ||
    toPositiveInt(f.enemyChampion && typeof f.enemyChampion === 'object' ? f.enemyChampion.championId : f.enemyChampion)
  if (direct) return direct
  for (const key of ['enemyChampionIds', 'theirChampionIds', 'theirTeamChampionIds']) {
    if (Array.isArray(f[key])) {
      for (const id of f[key]) {
        const n = toPositiveInt(id)
        if (n) return n
      }
    }
  }
  return 0
}

function createChampSelectScenario({
  getConfig,
  execute,
  notify,
  gate,
  now,
  getMastery,
  getOpgg,
  getCollection,
} = {}) {
  const nowFn = typeof now === 'function' ? now : Date.now
  const processedActionIds = new Set()
  const coachKeys = new Set()
  const state = {
    enabled: false,
    processedActionIds: [],
    lastPick: null,
    lastAdvice: null,
    lastBlocked: null,
    lastEventAt: 0,
    stepLog: [],
  }

  function readConfig() {
    if (typeof getConfig !== 'function') return null
    try {
      const cfg = getConfig()
      return cfg && typeof cfg === 'object' ? cfg : null
    } catch {
      return null
    }
  }

  function safeNotify(payload) {
    if (typeof notify !== 'function') return
    try {
      notify(payload)
    } catch {
      /* 通知失败不影响场景 */
    }
  }

  async function safeCall(fn) {
    if (typeof fn !== 'function') return null
    try {
      return await fn()
    } catch {
      return null
    }
  }

  async function fetchDetail(championId, role) {
    if (!toPositiveInt(championId) || typeof getOpgg !== 'function') return null
    try {
      const detail = await getOpgg({ detail: true, championId: toPositiveInt(championId), role: normalizeRole(role) })
      return detail && typeof detail === 'object' ? detail : null
    } catch {
      return null
    }
  }

  function gateAllowsWrite() {
    if (!gate || typeof gate.isWriteAllowed !== 'function') return false
    try {
      return gate.isWriteAllowed('write') === true
    } catch {
      return false
    }
  }

  function recordStep(entry) {
    state.stepLog.push({ at: nowFn(), ...entry })
    if (state.stepLog.length > 50) state.stepLog.shift()
  }

  async function runStep(name, params, event) {
    let result
    try {
      result = await execute(name, params, { ruleId: RULE_ID, event })
    } catch (error) {
      const reason = errorText(error)
      recordStep({ capability: name, ok: false, error: reason })
      safeNotify({ ruleId: RULE_ID, text: `自动执行「${name}」失败：${reason}`, level: 'remind', event })
      return { ok: false, error: reason }
    }
    if (result && result.ok === false) {
      const reason = String(result.error || '客户端返回失败')
      recordStep({ capability: name, ok: false, error: reason })
      safeNotify({ ruleId: RULE_ID, text: `自动执行「${name}」失败：${reason}`, level: 'remind', event })
      return { ok: false, error: reason }
    }
    recordStep({ capability: name, ok: true })
    return { ok: true }
  }

  async function runAutoPick({ event, facts, actionId, cfg }) {
    const cs = cfg.champSelect || {}
    const habits = cfg.habits && typeof cfg.habits === 'object' ? cfg.habits : {}
    const role = normalizeRole(facts.role || facts.assignedPosition || '')

    const [masteryRaw, opggRaw, collectionRaw] = await Promise.all([
      safeCall(getMastery),
      safeCall(getOpgg),
      safeCall(getCollection),
    ])
    const masteryList = normalizeMasteryList(masteryRaw)
    const collection = normalizeCollection(collectionRaw)
    const teamChampionIds = Array.isArray(facts.teamChampionIds) ? facts.teamChampionIds : []
    const enemyChampionIds = Array.isArray(facts.enemyChampionIds) ? facts.enemyChampionIds : []
    const bannedIds = Array.isArray(facts.bannedIds) ? facts.bannedIds : []

    const choice = chooseChampion({
      role,
      teamChampionIds,
      enemyChampionIds,
      bannedIds,
      preferred: habits.preferredChampions,
      masteryList,
      opggRoles: opggRaw,
      ownedChampionIds: collection.ownedChampionIds,
    })
    if (!choice) {
      recordStep({ capability: 'chooseChampion', ok: false, error: '没有可用英雄候选' })
      safeNotify({ ruleId: RULE_ID, text: '选人自动配置：没有可用的英雄候选，已跳过', level: 'remind', event })
      return null
    }

    const championId = choice.championId
    const detail = await fetchDetail(championId, role)

    if (!gateAllowsWrite()) {
      state.lastBlocked = { actionId, championId, at: nowFn(), reason: '写能力总开关未开启或已一键停止' }
      recordStep({ capability: 'gate', ok: false, error: 'write blocked' })
      safeNotify({ ruleId: RULE_ID, text: '选人自动配置被护栏拦截：写能力总开关未开启或已一键停止', level: 'remind', event })
      return { championId, blocked: true, steps: [] }
    }

    const steps = []
    steps.push({ name: 'champSelect.hover', ...(await runStep('champSelect.hover', { actionId, championId }, event)) })

    if (cs.autoSummonerSpells !== false) {
      const plan = buildSummonerSpellPlan({ championId, role, opggDetail: detail, flashSlot: habits.flashSlot })
      if (plan) {
        steps.push({
          name: 'champSelect.setSummonerSpells',
          ...(await runStep('champSelect.setSummonerSpells', { spell1Id: plan.spell1Id, spell2Id: plan.spell2Id }, event)),
        })
      }
    }

    if (cs.autoRunes !== false) {
      const plan = buildRunePlan({ championId, role, habits, opggDetail: detail })
      if (plan) {
        const params = plan.pageId > 0 ? { pageId: plan.pageId } : { ...(plan.page || {}) }
        steps.push({ name: 'champSelect.setRunes', ...(await runStep('champSelect.setRunes', params, event)) })
      }
    }

    if (cs.autoItemSet !== false) {
      const plan = buildItemSetPlan({
        championId,
        role,
        opggDetail: detail,
        habits,
        summonerId: toPositiveInt(facts.summonerId) || collection.summonerId || toPositiveInt(cfg.summonerId),
      })
      if (plan) {
        const summonerId = toPositiveInt(facts.summonerId) || collection.summonerId || toPositiveInt(cfg.summonerId)
        if (!summonerId) {
          recordStep({ capability: 'champSelect.setItemSet', ok: false, error: '缺少召唤师编号' })
          safeNotify({ ruleId: RULE_ID, text: '选人自动配置：缺少召唤师编号，已跳过写入出装方案', level: 'remind', event })
        } else {
          steps.push({
            name: 'champSelect.setItemSet',
            ...(await runStep('champSelect.setItemSet', { summonerId, itemSet: plan.itemSet }, event)),
          })
        }
      }
    }

    steps.push({ name: 'champSelect.lockIn', ...(await runStep('champSelect.lockIn', { actionId, championId }, event)) })

    state.lastPick = {
      at: nowFn(),
      actionId,
      championId,
      role,
      reason: choice.reason,
      steps: steps.map((step) => ({ name: step.name, ok: step.ok, error: step.error || '' })),
    }
    return { championId, blocked: false, steps }
  }

  async function runCoachAdvice({ event, facts, cfg }) {
    const cs = cfg.champSelect || {}
    if (cs.coachAdvice === false) return null
    const enemyChampionId = enemyChampionFromFacts(facts)
    if (!enemyChampionId) return null
    const selfChampionId = toPositiveInt(facts.championId) ||
      toPositiveInt(facts.selfChampionId) ||
      (state.lastPick && state.lastPick.championId) ||
      0
    const key = `${selfChampionId}:${enemyChampionId}`
    if (coachKeys.has(key)) return null
    coachKeys.add(key)

    const role = normalizeRole(facts.role || facts.assignedPosition || '')
    const enemyRole = normalizeRole(facts.enemyRole || facts.enemyPosition || '') || role
    const [masteryRaw, enemyDetail] = await Promise.all([
      safeCall(getMastery),
      fetchDetail(enemyChampionId, enemyRole),
    ])
    const masteryList = normalizeMasteryList(masteryRaw)
    const mastery = selfChampionId
      ? masteryList.find((row) => row && toPositiveInt(row.championId) === selfChampionId) || null
      : null
    const advice = buildLaneAdvice({
      role,
      selfChampionId,
      enemyChampionId,
      opggDetail: enemyDetail,
      mastery,
      teamComp: facts.teamComp || null,
    })
    state.lastAdvice = {
      at: nowFn(),
      level: advice.level,
      text: advice.text,
      reason: advice.reason,
      selfChampionId,
      enemyChampionId,
    }
    safeNotify({
      ruleId: COACH_RULE_ID,
      text: advice.text,
      level: 'remind',
      event,
      adviceLevel: advice.level,
    })
    return advice
  }

  async function onEvent(event) {
    if (!event || typeof event !== 'object') return null
    const type = String(event.type || '')
    if (type !== 'champSelect.started' && type !== 'champSelect.my_turn') return null
    const cfg = readConfig()
    if (!cfg) return null
    const cs = cfg.champSelect && typeof cfg.champSelect === 'object' ? cfg.champSelect : {}
    if (cs.enabled !== true) {
      state.enabled = false
      return null
    }
    state.enabled = true
    state.lastEventAt = nowFn()
    const facts = event.facts && typeof event.facts === 'object' ? event.facts : {}
    const result = { type, picked: null, advice: null }

    if (type === 'champSelect.my_turn' && String(facts.actionType || 'pick') === 'pick' && cs.autoPick !== false) {
      const actionId = facts.actionId
      const validActionId = Number.isInteger(Number(actionId)) && Number(actionId) >= 0 && actionId !== null && actionId !== undefined && actionId !== ''
      if (!validActionId) {
        safeNotify({ ruleId: RULE_ID, text: '选人自动配置：缺少有效的行动编号，已跳过', level: 'remind', event })
      } else {
        const idKey = Number(actionId)
        if (processedActionIds.has(idKey)) {
          return result
        }
        processedActionIds.add(idKey)
        state.processedActionIds = [...processedActionIds]
        result.picked = await runAutoPick({ event, facts, actionId: idKey, cfg })
      }
    }

    result.advice = await runCoachAdvice({ event, facts, cfg })
    return result
  }

  function getState() {
    return {
      enabled: state.enabled,
      processedActionIds: [...state.processedActionIds],
      lastPick: state.lastPick ? { ...state.lastPick, steps: state.lastPick.steps.map((s) => ({ ...s })) } : null,
      lastAdvice: state.lastAdvice ? { ...state.lastAdvice } : null,
      lastBlocked: state.lastBlocked ? { ...state.lastBlocked } : null,
      lastEventAt: state.lastEventAt,
      stepLog: state.stepLog.map((s) => ({ ...s })),
    }
  }

  return { onEvent, getState }
}

module.exports = {
  createChampSelectScenario,
  RULE_ID,
  COACH_RULE_ID,
  enemyChampionFromFacts,
}
