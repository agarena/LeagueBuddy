'use strict'

// AI 化触发规则引擎：按 userdata/ai/coach-rules.json 里的 rules 匹配事件并执行动作。
// 规则字段：{ id, on, when, level, enabled, cooldownSec, plan: [{ capability, params }] }
// - when 对 event.facts 取值，支持相等、{ includes }、{ gt }、{ lt }、{ in }，键可写 facts.xxx 或嵌套路径；
// - level 为 remind 只提醒不执行能力；confirm 先提醒再执行；pre-authorized 直接执行；
// - 写/特权能力执行前必须过 gate.isWriteAllowed(risk)，被拦住时提醒并跳过；
// - 每次真正执行后写 gate.logAction；remind 不写执行日志（只提醒，未动游戏）；
// - 同规则 cooldownSec 内不重复触发；配置读取、通知、执行、日志出错都不抛到主流程。

const { capabilityByName, RULE_LEVELS } = require('./contracts')

const BLOCKED_ERROR = 'blocked: 写操作总开关未开启或已一键停止'

function isPlainObject(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value)
}

function errorText(error) {
  return (error && error.message) || String(error || '未知错误')
}

function sameValue(a, b) {
  if (a === b) return true
  return typeof a === 'number' && typeof b === 'number' && Number.isNaN(a) && Number.isNaN(b)
}

function resolveFact(facts, key) {
  if (!isPlainObject(facts)) return undefined
  let pathText = String(key == null ? '' : key)
  if (pathText.startsWith('facts.')) pathText = pathText.slice(6)
  if (!pathText) return undefined
  if (Object.prototype.hasOwnProperty.call(facts, pathText)) return facts[pathText]
  let current = facts
  for (const part of pathText.split('.')) {
    if (current == null || typeof current !== 'object') return undefined
    if (!Object.prototype.hasOwnProperty.call(current, part)) return undefined
    current = current[part]
  }
  return current
}

function matchOperator(actual, op, expected) {
  if (op === 'includes') {
    if (typeof actual === 'string') return actual.includes(String(expected))
    if (Array.isArray(actual)) return actual.some((item) => sameValue(item, expected))
    return false
  }
  if (op === 'gt' || op === 'lt') {
    if (typeof actual !== 'number' || typeof expected !== 'number') return false
    if (!Number.isFinite(actual) || !Number.isFinite(expected)) return false
    return op === 'gt' ? actual > expected : actual < expected
  }
  if (op === 'in') return Array.isArray(expected) && expected.some((item) => sameValue(actual, item))
  return false
}

function matchValue(actual, expected) {
  if (Array.isArray(expected)) return expected.some((item) => sameValue(actual, item))
  if (isPlainObject(expected)) {
    const ops = Object.keys(expected)
    if (ops.length === 0) return false
    return ops.every((op) => matchOperator(actual, op, expected[op]))
  }
  return sameValue(actual, expected)
}

function matchWhen(when, facts) {
  if (when == null) return true
  if (!isPlainObject(when)) return false
  const keys = Object.keys(when)
  if (keys.length === 0) return true
  const source = isPlainObject(facts) ? facts : {}
  return keys.every((key) => matchValue(resolveFact(source, key), when[key]))
}

function planText(rule) {
  return (rule.plan || []).map((step) => step.capability).join('、')
}

function ruleText(rule) {
  if (typeof rule.text === 'string' && rule.text.trim()) return rule.text.trim()
  const first = Array.isArray(rule.plan) && rule.plan[0] ? rule.plan[0] : null
  const params = first && isPlainObject(first.params) ? first.params : {}
  const fromParams = [params.title, params.text, params.body]
    .filter((item) => typeof item === 'string' && item.trim())
    .join('：')
  if (fromParams) return fromParams
  return `规则 ${rule.id} 触发`
}

function confirmText(rule) {
  if (typeof rule.text === 'string' && rule.text.trim()) return rule.text.trim()
  const names = planText(rule)
  return names ? `规则 ${rule.id} 即将执行：${names}` : `规则 ${rule.id} 即将执行`
}

function blockedReason(gate, risk) {
  if (!gate || typeof gate.isWriteAllowed !== 'function') return '未接入护栏（写操作总开关）'
  try {
    const state = typeof gate.getState === 'function' ? gate.getState() : null
    if (state && state.stopped === true) {
      const reason = state.stopReason ? `（${state.stopReason}）` : ''
      return `已一键停止${reason}`
    }
    if (state && state.writeEnabled !== true) return '写操作总开关未开启'
  } catch { /* 读取护栏状态失败时用通用文案 */ }
  return `${risk === 'privileged' ? '特权' : '写'}能力未获允许`
}

function normalizeResult(result, thrown) {
  if (thrown) return { ok: false, error: errorText(thrown) }
  if (result === true) return { ok: true, error: '' }
  if (isPlainObject(result)) {
    if (result.ok === true) return { ok: true, error: '' }
    return { ok: false, error: String(result.error || result.message || '执行返回未成功') }
  }
  return { ok: false, error: '执行未返回结果（execute 应返回 { ok: true } 或 true）' }
}

function createRuleEngine(options = {}) {
  const store = options.store
  const gate = options.gate || null
  const execute = typeof options.execute === 'function' ? options.execute : null
  const notify = typeof options.notify === 'function' ? options.notify : null
  const now = typeof options.now === 'function' ? options.now : Date.now
  const log = typeof options.log === 'function' ? options.log : null
  const lastFired = new Map()

  function debug(message, detail) {
    if (!log) return
    try {
      log(message, detail)
    } catch { /* 日志失败不影响主流程 */ }
  }

  async function safeNotify(payload) {
    if (!notify) return false
    try {
      await notify(payload)
      return true
    } catch (error) {
      debug(`[rules] notify 失败：${errorText(error)}`, payload)
      return false
    }
  }

  function safeLogAction(payload) {
    if (!gate || typeof gate.logAction !== 'function') return null
    try {
      return gate.logAction(payload)
    } catch (error) {
      debug(`[rules] logAction 失败：${errorText(error)}`, payload)
      return null
    }
  }

  function currentTime() {
    const value = now()
    return typeof value === 'number' && Number.isFinite(value) ? value : Date.now()
  }

  async function runPlan(rule, event, at) {
    const actions = []
    for (const step of rule.plan || []) {
      const capability = step && typeof step.capability === 'string' ? step.capability : ''
      const params = step && isPlainObject(step.params) ? step.params : {}
      const info = capabilityByName(capability)
      if (!info) {
        const error = `未知能力：${capability || '(空)'}`
        safeLogAction({ capability, params, ok: false, error, ruleId: rule.id })
        actions.push({ capability, ok: false, error, skipped: '' })
        continue
      }
      const risk = info.risk
      if (risk !== 'read') {
        let allowed = false
        if (gate && typeof gate.isWriteAllowed === 'function') {
          try {
            allowed = gate.isWriteAllowed(risk) === true
          } catch (error) {
            debug(`[rules] isWriteAllowed 失败：${errorText(error)}`)
            allowed = false
          }
        }
        if (!allowed) {
          const reason = blockedReason(gate, risk)
          const error = `${BLOCKED_ERROR}：${reason}`
          await safeNotify({
            ruleId: rule.id,
            text: `规则「${rule.id}」需要执行 ${capability}，但${reason}，已跳过`,
            level: rule.level,
            event,
            blocked: true,
            capability,
            risk,
            reason,
          })
          safeLogAction({ capability, params, ok: false, error, ruleId: rule.id })
          actions.push({ capability, ok: false, error, skipped: 'gate' })
          continue
        }
      }
      if (!execute) {
        const error = '未接入能力执行器（execute）'
        safeLogAction({ capability, params, ok: false, error, ruleId: rule.id })
        actions.push({ capability, ok: false, error, skipped: 'no-execute' })
        continue
      }
      let result = null
      let thrown = null
      try {
        result = await execute(capability, params, { ruleId: rule.id, level: rule.level, event, risk, at })
      } catch (error) {
        thrown = error
      }
      const normalized = normalizeResult(result, thrown)
      safeLogAction({
        capability,
        params,
        ok: normalized.ok,
        error: normalized.error,
        ruleId: rule.id,
      })
      actions.push({ capability, ok: normalized.ok, error: normalized.error, skipped: '' })
    }
    return actions
  }

  async function runRule(rule, event, at) {
    const entry = { ruleId: rule.id, level: rule.level, notified: false, actions: [] }
    if (rule.level === 'remind') {
      entry.notified = await safeNotify({
        ruleId: rule.id,
        text: ruleText(rule),
        level: 'remind',
        event,
      })
      return entry
    }
    if (rule.level === 'confirm') {
      entry.notified = await safeNotify({
        ruleId: rule.id,
        text: confirmText(rule),
        level: 'confirm',
        event,
        willExecute: (rule.plan || []).map((step) => step.capability),
      })
    }
    entry.actions = await runPlan(rule, event, at)
    return entry
  }

  async function handleEvent(event) {
    const result = { ok: true, triggered: [], skipped: [] }
    if (!isPlainObject(event) || typeof event.type !== 'string' || !event.type) {
      result.ok = false
      result.error = '事件缺少 type'
      return result
    }
    if (!store || typeof store.get !== 'function') {
      result.ok = false
      result.error = '规则引擎缺少 store'
      return result
    }
    let config = null
    try {
      config = store.get()
    } catch (error) {
      result.ok = false
      result.error = `读取规则配置失败：${errorText(error)}`
      debug(`[rules] store.get 失败：${errorText(error)}`)
      return result
    }
    const rules = config && Array.isArray(config.rules) ? config.rules : []
    const facts = isPlainObject(event.facts) ? event.facts : {}
    const at = currentTime()

    for (const rule of rules) {
      if (!isPlainObject(rule) || typeof rule.id !== 'string' || !rule.id) continue
      if (rule.enabled === false) {
        result.skipped.push({ ruleId: rule.id, reason: 'disabled' })
        continue
      }
      if (rule.on !== event.type) continue
      if (!RULE_LEVELS.includes(rule.level)) {
        result.skipped.push({ ruleId: rule.id, reason: 'level' })
        continue
      }
      if (!matchWhen(rule.when, facts)) {
        result.skipped.push({ ruleId: rule.id, reason: 'when' })
        continue
      }
      const cooldownMs = Number(rule.cooldownSec) > 0 ? Number(rule.cooldownSec) * 1000 : 0
      const last = lastFired.get(rule.id)
      if (cooldownMs > 0 && last != null && at - last < cooldownMs) {
        result.skipped.push({ ruleId: rule.id, reason: 'cooldown' })
        continue
      }
      lastFired.set(rule.id, at)
      try {
        const entry = await runRule(rule, event, at)
        result.triggered.push(entry)
      } catch (error) {
        debug(`[rules] 规则 ${rule.id} 执行异常：${errorText(error)}`)
        result.triggered.push({
          ruleId: rule.id,
          level: rule.level,
          notified: false,
          actions: [],
          error: errorText(error),
        })
      }
    }
    return result
  }

  function resetCooldowns() {
    lastFired.clear()
  }

  function getCooldowns() {
    return new Map(lastFired)
  }

  return { handleEvent, resetCooldowns, getCooldowns }
}

module.exports = {
  createRuleEngine,
  matchWhen,
  resolveFact,
  matchValue,
  ruleText,
  BLOCKED_ERROR,
}
