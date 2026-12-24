'use strict'

// AI 化规则配置存储：userdata/ai/coach-rules.json
// 统一配置结构（第三波共用）：
//   version / habits / autoStart / champSelect / live / rules
// 校验非法值回退默认并给出 errors，不抛错；写前自动备份（最多保留 10 份），tmp+rename 原子写；
// 文件损坏时备份坏文件、回退默认并自动修复；备份放在 userdata/ai/backups/。

const nodeFs = require('node:fs')
const path = require('node:path')
const { RULE_LEVELS, capabilityByName, eventByType } = require('./contracts')

const CONFIG_VERSION = 1
const MAX_BACKUPS = 10
const BACKUP_PREFIX = 'coach-rules-'
const BACKUP_SUFFIX = '.json'
const WHEN_OPERATORS = Object.freeze(['includes', 'gt', 'lt', 'in'])
const FLASH_SLOTS = Object.freeze(['D', 'F'])

function isPlainObject(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value)
}

function clone(value) {
  if (value === undefined) return undefined
  return JSON.parse(JSON.stringify(value))
}

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const key of Object.keys(value)) deepFreeze(value[key])
  }
  return value
}

function errorText(error) {
  return (error && error.message) || String(error || '未知错误')
}

function describe(value) {
  if (value === undefined) return 'undefined'
  try {
    const text = JSON.stringify(value)
    if (text === undefined) return String(value)
    return text.length > 60 ? `${text.slice(0, 60)}…` : text
  } catch {
    return String(value)
  }
}

const DEFAULT_CONFIG = deepFreeze({
  version: CONFIG_VERSION,
  habits: {
    flashSlot: 'F',
    runePageId: 0,
    itemSetId: 0,
    preferredChampions: { all: [] },
  },
  autoStart: {
    enabled: false,
    friendIds: [],
    restartOnDecline: true,
  },
  champSelect: {
    enabled: false,
    autoPick: true,
    autoSummonerSpells: true,
    autoRunes: true,
    autoItemSet: true,
    coachAdvice: true,
  },
  live: {
    jungleGankReminder: true,
    equipmentLeadThreshold: 1500,
    equipmentLeadRepeatStep: 1500,
    cooldownSec: 60,
  },
  rules: [],
})

function pickBool(source, key, fallback, pathText, errors) {
  const value = source ? source[key] : undefined
  if (value === undefined) return fallback
  if (typeof value !== 'boolean') {
    errors.push(`${pathText}: 应为布尔值，收到 ${describe(value)}，已回退默认 ${fallback}`)
    return fallback
  }
  return value
}

function pickNumber(source, key, fallback, pathText, errors, rule) {
  const value = source ? source[key] : undefined
  if (value === undefined) return fallback
  const kind = rule && rule.kind === 'integer' ? 'integer' : rule && rule.kind === 'positive' ? 'positive' : 'nonNegative'
  const valid =
    typeof value === 'number' &&
    Number.isFinite(value) &&
    (kind === 'positive' ? value > 0 : value >= 0) &&
    (kind === 'integer' ? Number.isInteger(value) : true)
  if (!valid) {
    const expect = kind === 'integer' ? '非负整数' : kind === 'positive' ? '正数' : '非负数字'
    errors.push(`${pathText}: 应为${expect}，收到 ${describe(value)}，已回退默认 ${fallback}`)
    return fallback
  }
  return value
}

function validatePreferredChampions(raw, errors) {
  if (raw === undefined) return { all: [] }
  if (!isPlainObject(raw)) {
    errors.push(`habits.preferredChampions: 应为对象 { all: [] }，收到 ${describe(raw)}，已回退默认`)
    return { all: [] }
  }
  const out = {}
  const keys = Object.keys(raw)
  if (!keys.includes('all')) out.all = []
  for (const key of keys) {
    const value = raw[key]
    const fieldPath = `habits.preferredChampions.${key}`
    if (!Array.isArray(value)) {
      errors.push(`${fieldPath}: 应为英雄 ID 数组，收到 ${describe(value)}，已忽略该键`)
      continue
    }
    const ids = []
    let dropped = false
    for (const item of value) {
      if (typeof item === 'number' && Number.isInteger(item) && item >= 0) {
        ids.push(item)
      } else {
        dropped = true
      }
    }
    if (dropped) errors.push(`${fieldPath}: 含非法的英雄 ID（应为非负整数），已忽略这些项`)
    out[key] = ids
  }
  return out
}

function validateWhen(when, pathText, errors) {
  if (!isPlainObject(when)) {
    errors.push(`${pathText}: 应为对象，收到 ${describe(when)}`)
    return false
  }
  for (const key of Object.keys(when)) {
    const fieldPath = `${pathText}.${key}`
    if (typeof key !== 'string' || !key.trim()) {
      errors.push(`${pathText}: 条件键不能为空`)
      return false
    }
    const expected = when[key]
    if (expected === null || typeof expected === 'string' || typeof expected === 'number' || typeof expected === 'boolean') {
      continue
    }
    if (Array.isArray(expected)) continue
    if (!isPlainObject(expected)) {
      errors.push(`${fieldPath}: 条件值不合法（${describe(expected)}）`)
      return false
    }
    const ops = Object.keys(expected)
    if (ops.length === 0) {
      errors.push(`${fieldPath}: 条件对象不能为空`)
      return false
    }
    for (const op of ops) {
      if (!WHEN_OPERATORS.includes(op)) {
        errors.push(`${fieldPath}: 不支持的条件操作符 ${describe(op)}（仅支持 ${WHEN_OPERATORS.join(' / ')}）`)
        return false
      }
      const arg = expected[op]
      if (op === 'gt' || op === 'lt') {
        if (typeof arg !== 'number' || !Number.isFinite(arg)) {
          errors.push(`${fieldPath}.${op}: 应为数字，收到 ${describe(arg)}`)
          return false
        }
      } else if (op === 'in') {
        if (!Array.isArray(arg)) {
          errors.push(`${fieldPath}.in: 应为数组，收到 ${describe(arg)}`)
          return false
        }
      } else if (op === 'includes') {
        if (arg === undefined || arg === null || typeof arg === 'object') {
          errors.push(`${fieldPath}.includes: 应为字符串或基础值，收到 ${describe(arg)}`)
          return false
        }
      }
    }
  }
  return true
}

function validateRule(item, index, seenIds, errors) {
  const base = `rules[${index}]`
  if (!isPlainObject(item)) {
    errors.push(`${base}: 不是对象，已丢弃该规则`)
    return null
  }
  const id = typeof item.id === 'string' ? item.id.trim() : ''
  const label = id ? `${base}(${id})` : base
  const localErrors = []

  if (!id) {
    localErrors.push(`${label}.id: 应为非空字符串`)
  } else if (seenIds.has(id)) {
    localErrors.push(`${label}.id: 与前面的规则重复，已丢弃该规则`)
  }

  if (typeof item.on !== 'string' || !eventByType(item.on)) {
    localErrors.push(`${label}.on: 应为契约事件类型（见 core/ai/contracts.js 的 EVENTS），收到 ${describe(item.on)}`)
  }

  if (item.when === undefined) {
    localErrors.push(`${label}.when: 缺少条件对象（无条件请写 {}）`)
  } else if (!validateWhen(item.when, `${label}.when`, localErrors)) {
    /* validateWhen 已写入具体错误 */
  }

  if (typeof item.level !== 'string' || !RULE_LEVELS.includes(item.level)) {
    localErrors.push(`${label}.level: 只能是 ${RULE_LEVELS.join(' / ')}，收到 ${describe(item.level)}`)
  }

  let enabled = true
  if (item.enabled !== undefined) {
    if (typeof item.enabled !== 'boolean') {
      localErrors.push(`${label}.enabled: 应为布尔值，收到 ${describe(item.enabled)}（为安全起见丢弃该规则）`)
    } else {
      enabled = item.enabled
    }
  }

  let cooldownSec = 0
  if (item.cooldownSec !== undefined) {
    if (typeof item.cooldownSec !== 'number' || !Number.isFinite(item.cooldownSec) || item.cooldownSec < 0) {
      localErrors.push(`${label}.cooldownSec: 应为非负数字，收到 ${describe(item.cooldownSec)}`)
    } else {
      cooldownSec = item.cooldownSec
    }
  }

  let text = ''
  if (item.text !== undefined) {
    if (typeof item.text !== 'string' || !item.text.trim()) {
      localErrors.push(`${label}.text: 应为非空字符串，收到 ${describe(item.text)}`)
    } else {
      text = item.text.trim()
    }
  }

  const plan = []
  if (!Array.isArray(item.plan)) {
    localErrors.push(`${label}.plan: 应为数组 [{ capability, params }]，收到 ${describe(item.plan)}`)
  } else {
    const planErrors = []
    for (let i = 0; i < item.plan.length; i += 1) {
      const step = item.plan[i]
      const stepPath = `${label}.plan[${i}]`
      if (!isPlainObject(step)) {
        planErrors.push(`${stepPath}: 不是对象`)
        continue
      }
      const capability = typeof step.capability === 'string' ? step.capability : ''
      const info = capability ? capabilityByName(capability) : null
      if (!info) {
        planErrors.push(`${stepPath}.capability: 不在能力清单里，收到 ${describe(step.capability)}`)
        continue
      }
      let params = {}
      if (step.params !== undefined) {
        if (!isPlainObject(step.params)) {
          planErrors.push(`${stepPath}.params: 应为对象，收到 ${describe(step.params)}`)
          continue
        }
        try {
          params = clone(step.params)
        } catch {
          planErrors.push(`${stepPath}.params: 无法序列化为 JSON`)
          continue
        }
      }
      plan.push({ capability, params, risk: info.risk })
    }
    if (planErrors.length) localErrors.push(...planErrors)
    if (!localErrors.length && item.level === 'remind') {
      // remind 只提醒、不执行能力：写/特权能力不能挂在 remind 规则里，避免误以为会被自动执行
      const risky = plan.filter((step) => step.risk !== 'read')
      if (risky.length) {
        localErrors.push(
          `${label}.level: level 为 remind 时 plan 只能包含只读能力（${risky
            .map((step) => `${step.capability} 为 ${step.risk}`)
            .join('、')}）；写/特权能力请改用 confirm 或 pre-authorized`
        )
      }
    }
    if (!localErrors.length && item.level !== 'remind' && plan.length === 0) {
      localErrors.push(`${label}.plan: level 为 ${item.level} 时 plan 不能为空`)
    }
  }

  if (localErrors.length) {
    errors.push(...localErrors)
    return null
  }
  seenIds.add(id)
  const rule = {
    id,
    on: item.on,
    when: clone(item.when),
    level: item.level,
    enabled,
    cooldownSec,
    plan: plan.map((step) => ({ capability: step.capability, params: step.params })),
  }
  if (text) rule.text = text
  return rule
}

function validateConfig(raw) {
  const errors = []
  const source = isPlainObject(raw) ? raw : null
  if (!source) {
    errors.push(`配置不是对象（收到 ${describe(raw)}），已回退默认配置`)
  }
  const input = source || {}

  let version = CONFIG_VERSION
  if (input.version !== undefined) {
    if (typeof input.version === 'number' && Number.isInteger(input.version) && input.version >= 1) {
      version = input.version
    } else {
      errors.push(`version: 应为正整数，收到 ${describe(input.version)}，已回退默认 ${CONFIG_VERSION}`)
    }
  }

  const habitsIn = input.habits === undefined ? {} : input.habits
  if (!isPlainObject(habitsIn)) {
    errors.push(`habits: 应为对象，收到 ${describe(input.habits)}，已回退默认`)
  }
  const habitsSrc = isPlainObject(habitsIn) ? habitsIn : {}

  let flashSlot = 'F'
  if (habitsSrc.flashSlot !== undefined) {
    if (FLASH_SLOTS.includes(habitsSrc.flashSlot)) {
      flashSlot = habitsSrc.flashSlot
    } else {
      errors.push(`habits.flashSlot: 只能是 D 或 F，收到 ${describe(habitsSrc.flashSlot)}，已回退默认 F`)
    }
  }
  const habits = {
    flashSlot,
    runePageId: pickNumber(habitsSrc, 'runePageId', 0, 'habits.runePageId', errors, { kind: 'integer' }),
    itemSetId: pickNumber(habitsSrc, 'itemSetId', 0, 'habits.itemSetId', errors, { kind: 'integer' }),
    preferredChampions: validatePreferredChampions(habitsSrc.preferredChampions, errors),
  }

  const autoStartIn = input.autoStart === undefined ? {} : input.autoStart
  if (!isPlainObject(autoStartIn)) {
    errors.push(`autoStart: 应为对象，收到 ${describe(input.autoStart)}，已回退默认`)
  }
  const autoStartSrc = isPlainObject(autoStartIn) ? autoStartIn : {}
  let friendIds = []
  if (autoStartSrc.friendIds !== undefined) {
    if (!Array.isArray(autoStartSrc.friendIds)) {
      errors.push(`autoStart.friendIds: 应为字符串数组，收到 ${describe(autoStartSrc.friendIds)}，已回退默认 []`)
    } else {
      const kept = []
      let dropped = false
      for (const item of autoStartSrc.friendIds) {
        if (typeof item === 'string') {
          const trimmed = item.trim()
          if (trimmed) kept.push(trimmed)
        } else {
          dropped = true
        }
      }
      if (dropped) errors.push('autoStart.friendIds: 含非字符串项，已忽略这些项')
      friendIds = kept
    }
  }
  const autoStart = {
    enabled: pickBool(autoStartSrc, 'enabled', false, 'autoStart.enabled', errors),
    friendIds,
    restartOnDecline: pickBool(autoStartSrc, 'restartOnDecline', true, 'autoStart.restartOnDecline', errors),
  }

  const champSelectIn = input.champSelect === undefined ? {} : input.champSelect
  if (!isPlainObject(champSelectIn)) {
    errors.push(`champSelect: 应为对象，收到 ${describe(input.champSelect)}，已回退默认`)
  }
  const champSelectSrc = isPlainObject(champSelectIn) ? champSelectIn : {}
  const champSelect = {
    enabled: pickBool(champSelectSrc, 'enabled', false, 'champSelect.enabled', errors),
    autoPick: pickBool(champSelectSrc, 'autoPick', true, 'champSelect.autoPick', errors),
    autoSummonerSpells: pickBool(champSelectSrc, 'autoSummonerSpells', true, 'champSelect.autoSummonerSpells', errors),
    autoRunes: pickBool(champSelectSrc, 'autoRunes', true, 'champSelect.autoRunes', errors),
    autoItemSet: pickBool(champSelectSrc, 'autoItemSet', true, 'champSelect.autoItemSet', errors),
    coachAdvice: pickBool(champSelectSrc, 'coachAdvice', true, 'champSelect.coachAdvice', errors),
  }

  const liveIn = input.live === undefined ? {} : input.live
  if (!isPlainObject(liveIn)) {
    errors.push(`live: 应为对象，收到 ${describe(input.live)}，已回退默认`)
  }
  const liveSrc = isPlainObject(liveIn) ? liveIn : {}
  const live = {
    jungleGankReminder: pickBool(liveSrc, 'jungleGankReminder', true, 'live.jungleGankReminder', errors),
    equipmentLeadThreshold: pickNumber(
      liveSrc,
      'equipmentLeadThreshold',
      1500,
      'live.equipmentLeadThreshold',
      errors
    ),
    equipmentLeadRepeatStep: pickNumber(
      liveSrc,
      'equipmentLeadRepeatStep',
      1500,
      'live.equipmentLeadRepeatStep',
      errors,
      { kind: 'positive' }
    ),
    cooldownSec: pickNumber(liveSrc, 'cooldownSec', 60, 'live.cooldownSec', errors),
  }

  const rules = []
  if (input.rules !== undefined) {
    if (!Array.isArray(input.rules)) {
      errors.push(`rules: 应为数组，收到 ${describe(input.rules)}，已回退默认 []`)
    } else {
      const seenIds = new Set()
      for (let i = 0; i < input.rules.length; i += 1) {
        const rule = validateRule(input.rules[i], i, seenIds, errors)
        if (rule) rules.push(rule)
      }
    }
  }

  const config = { version, habits, autoStart, champSelect, live, rules }
  return { ok: errors.length === 0, errors, config }
}

function mergeDeep(base, patch) {
  if (!isPlainObject(patch)) return isPlainObject(base) ? clone(base) : {}
  const out = isPlainObject(base) ? clone(base) : {}
  for (const key of Object.keys(patch)) {
    const value = patch[key]
    if (value === undefined) continue
    if (isPlainObject(value) && isPlainObject(out[key])) {
      out[key] = mergeDeep(out[key], value)
    } else {
      out[key] = clone(value)
    }
  }
  return out
}

function serialize(config) {
  return `${JSON.stringify(config, null, 2)}\n`
}

function stampOf(ms) {
  const date = new Date(Number.isFinite(ms) ? ms : Date.now())
  const pad = (value, width = 2) => String(value).padStart(width, '0')
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}` +
    `-${pad(date.getMilliseconds(), 3)}`
  )
}

function sanitizeLabel(label) {
  const text = String(label == null ? '' : label)
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
  return text
}

function labelOfBackupName(name) {
  const stem = String(name || '').replace(BACKUP_SUFFIX, '')
  if (!stem.startsWith(BACKUP_PREFIX)) return ''
  const rest = stem.slice(BACKUP_PREFIX.length)
  const matched = /^\d{8}-\d{6}-\d{3}(?:-(.+))?$/.exec(rest)
  if (!matched) return ''
  return matched[1] || ''
}

function createConfigStore(options = {}) {
  const dir = options.dir
  if (!dir) throw new Error('createConfigStore 需要 dir（userdata 目录）')
  const fs = options.fs || nodeFs
  const now = typeof options.now === 'function' ? options.now : Date.now

  const aiDir = path.join(dir, 'ai')
  const configFile = path.join(aiDir, 'coach-rules.json')
  const backupsDir = path.join(aiDir, 'backups')

  let lastError = null
  let lastRecovery = null

  function ensureDir(target) {
    if (typeof fs.mkdirSync === 'function') fs.mkdirSync(target, { recursive: true })
  }

  function readText(file) {
    try {
      return fs.readFileSync(file, 'utf8')
    } catch (error) {
      if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return null
      throw error
    }
  }

  function unlinkQuiet(file) {
    try {
      if (typeof fs.rmSync === 'function') fs.rmSync(file, { force: true })
      else fs.unlinkSync(file)
    } catch { /* 文件不存在或已清理 */ }
  }

  function atomicWrite(file, text) {
    ensureDir(path.dirname(file))
    const tmp = `${file}.${process.pid}.${now()}.${Math.random().toString(36).slice(2, 8)}.tmp`
    try {
      fs.writeFileSync(tmp, text, 'utf8')
      fs.renameSync(tmp, file)
    } catch (error) {
      unlinkQuiet(tmp)
      throw error
    }
  }

  function listBackups() {
    let names = []
    try {
      names = fs.readdirSync(backupsDir)
    } catch (error) {
      if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return []
      lastError = `备份目录读取失败：${errorText(error)}`
      return []
    }
    const entries = []
    for (const name of names) {
      if (!name.startsWith(BACKUP_PREFIX) || !name.endsWith(BACKUP_SUFFIX)) continue
      const filePath = path.join(backupsDir, name)
      let stat = null
      try {
        stat = fs.statSync(filePath)
      } catch {
        continue
      }
      if (!stat || !stat.isFile()) continue
      entries.push({
        name,
        path: filePath,
        size: Number(stat.size) || 0,
        at: Number(stat.mtimeMs) || 0,
        label: labelOfBackupName(name),
      })
    }
    entries.sort((a, b) => b.at - a.at || (a.name < b.name ? 1 : a.name > b.name ? -1 : 0))
    return entries
  }

  function pruneBackups() {
    const entries = listBackups()
    for (const entry of entries.slice(MAX_BACKUPS)) {
      unlinkQuiet(entry.path)
    }
  }

  function nextBackupName(label) {
    const safeLabel = sanitizeLabel(label)
    const base = `${BACKUP_PREFIX}${stampOf(now())}${safeLabel ? `-${safeLabel}` : ''}`
    let name = `${base}${BACKUP_SUFFIX}`
    let suffix = 1
    while (fs.existsSync(path.join(backupsDir, name))) {
      name = `${base}-${suffix}${BACKUP_SUFFIX}`
      suffix += 1
    }
    return name
  }

  function writeBackup(content, label) {
    try {
      ensureDir(backupsDir)
      const name = nextBackupName(label)
      const filePath = path.join(backupsDir, name)
      fs.writeFileSync(filePath, content, 'utf8')
      pruneBackups()
      return { ok: true, name, path: filePath }
    } catch (error) {
      lastError = `备份写入失败：${errorText(error)}`
      return { ok: false, error: errorText(error), name: '', path: '' }
    }
  }

  function backupExisting(label) {
    let text = null
    try {
      text = readText(configFile)
    } catch (error) {
      lastError = `现有配置读取失败：${errorText(error)}`
      return null
    }
    if (text == null) return null
    let backupLabel = label
    if (!backupLabel) {
      try {
        const parsed = JSON.parse(text)
        if (!isPlainObject(parsed)) backupLabel = 'corrupt'
      } catch {
        backupLabel = 'corrupt'
      }
    }
    const result = writeBackup(text, backupLabel)
    return result.ok ? result : null
  }

  function readConfig() {
    let text = null
    try {
      text = readText(configFile)
    } catch (error) {
      return { status: 'corrupt', raw: null, error: `读取失败：${errorText(error)}` }
    }
    if (text == null) return { status: 'missing', raw: null }
    if (!text.trim()) return { status: 'missing', raw: text }
    let parsed = null
    try {
      parsed = JSON.parse(text)
    } catch (error) {
      return { status: 'corrupt', raw: text, error: `JSON 解析失败：${errorText(error)}` }
    }
    if (!isPlainObject(parsed)) {
      return { status: 'corrupt', raw: text, error: '内容不是对象' }
    }
    return { status: 'ok', raw: text, parsed }
  }

  function recoverFromCorrupt(result) {
    const rawText = result.raw == null ? '' : String(result.raw)
    const backup = rawText ? writeBackup(rawText, 'corrupt') : { ok: false, name: '' }
    const defaultText = serialize(DEFAULT_CONFIG)
    let repaired = true
    try {
      atomicWrite(configFile, defaultText)
    } catch (error) {
      repaired = false
      lastError = `配置修复写入失败：${errorText(error)}`
    }
    const message = `coach-rules.json 损坏（${result.error}），已回退默认配置${backup.ok ? `，坏文件已备份为 ${backup.name}` : ''}`
    lastRecovery = {
      at: Number.isFinite(now()) ? now() : Date.now(),
      error: String(result.error || ''),
      backup: backup.ok ? backup.name : '',
      repaired,
    }
    if (!repaired) lastError = message
    return {
      config: clone(DEFAULT_CONFIG),
      errors: [message],
      status: 'corrupt',
      backup: backup.ok ? backup.name : '',
    }
  }

  function load() {
    try {
      const result = readConfig()
      if (result.status === 'missing') {
        lastError = null
        return { config: clone(DEFAULT_CONFIG), errors: [], status: 'missing' }
      }
      if (result.status === 'corrupt') {
        return recoverFromCorrupt(result)
      }
      const { errors, config } = validateConfig(result.parsed)
      lastError = null
      return { config, errors, status: 'ok' }
    } catch (error) {
      lastError = `coach-rules.json 读取失败，已回退默认配置：${errorText(error)}`
      return { config: clone(DEFAULT_CONFIG), errors: [lastError], status: 'corrupt' }
    }
  }

  function get() {
    return clone(load().config)
  }

  function validate(raw) {
    return validateConfig(raw)
  }

  function save(patch) {
    const current = load()
    if (patch !== undefined && !isPlainObject(patch)) {
      const errors = ['save: patch 必须是对象']
      return { ok: false, errors, config: clone(current.config), backup: '' }
    }
    const merged = mergeDeep(current.config, patch || {})
    const { errors, config } = validateConfig(merged)
    const backup = backupExisting('')
    try {
      atomicWrite(configFile, serialize(config))
      lastError = null
      return {
        ok: true,
        errors,
        config: clone(config),
        backup: backup ? backup.name : '',
      }
    } catch (error) {
      lastError = `coach-rules.json 写入失败：${errorText(error)}`
      return {
        ok: false,
        errors: [...errors, lastError],
        config: clone(current.config),
        backup: backup ? backup.name : '',
      }
    }
  }

  function reset() {
    const backup = backupExisting('')
    try {
      atomicWrite(configFile, serialize(DEFAULT_CONFIG))
      lastError = null
      return { ok: true, errors: [], config: clone(DEFAULT_CONFIG), backup: backup ? backup.name : '' }
    } catch (error) {
      lastError = `coach-rules.json 重置失败：${errorText(error)}`
      return { ok: false, errors: [lastError], config: clone(DEFAULT_CONFIG), backup: backup ? backup.name : '' }
    }
  }

  function backup(label) {
    let text = null
    try {
      text = readText(configFile)
    } catch (error) {
      return { ok: false, error: `现有配置读取失败：${errorText(error)}`, name: '', path: '' }
    }
    if (text == null) {
      const current = load().config
      return writeBackup(serialize(current), label || 'default')
    }
    let backupLabel = label || ''
    if (!backupLabel) {
      try {
        const parsed = JSON.parse(text)
        if (!isPlainObject(parsed)) backupLabel = 'corrupt'
      } catch {
        backupLabel = 'corrupt'
      }
    }
    return writeBackup(text, backupLabel)
  }

  function restore(nameOrLatest) {
    const entries = listBackups()
    if (entries.length === 0) {
      return { ok: false, errors: ['没有可还原的备份'], config: clone(get()), name: '' }
    }
    let target = null
    const wanted = nameOrLatest == null ? '' : String(nameOrLatest)
    if (!wanted || wanted === 'latest') {
      target = entries[0]
    } else {
      if (/[\\/]/.test(wanted) || wanted.includes('..')) {
        return { ok: false, errors: [`备份名不合法：${wanted}`], config: clone(get()), name: '' }
      }
      target = entries.find((entry) => entry.name === wanted) || null
      if (!target) {
        return { ok: false, errors: [`找不到备份：${wanted}`], config: clone(get()), name: '' }
      }
    }
    let parsed = null
    try {
      parsed = JSON.parse(fs.readFileSync(target.path, 'utf8'))
    } catch (error) {
      return {
        ok: false,
        errors: [`备份 ${target.name} 无法解析：${errorText(error)}`],
        config: clone(get()),
        name: target.name,
      }
    }
    if (!isPlainObject(parsed)) {
      return {
        ok: false,
        errors: [`备份 ${target.name} 内容不是对象，未还原`],
        config: clone(get()),
        name: target.name,
      }
    }
    const { errors, config } = validateConfig(parsed)
    backupExisting('pre-restore')
    try {
      atomicWrite(configFile, serialize(config))
      lastError = null
      return { ok: true, errors, config: clone(config), name: target.name }
    } catch (error) {
      lastError = `coach-rules.json 还原失败：${errorText(error)}`
      return { ok: false, errors: [...errors, lastError], config: clone(get()), name: target.name }
    }
  }

  function getLastError() {
    return lastError
  }

  function getLastRecovery() {
    return lastRecovery ? { ...lastRecovery } : null
  }

  return {
    dir,
    aiDir,
    configFile,
    backupsDir,
    get,
    save,
    reset,
    backup,
    listBackups,
    restore,
    validate,
    getLastError,
    getLastRecovery,
  }
}

module.exports = {
  DEFAULT_CONFIG,
  CONFIG_VERSION,
  MAX_BACKUPS,
  FLASH_SLOTS,
  WHEN_OPERATORS,
  validateConfig,
  mergeDeep,
  createConfigStore,
}
