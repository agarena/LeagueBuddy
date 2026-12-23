'use strict'

const fs = require('node:fs')
const path = require('node:path')

const CONFIG_FILE = 'auto-claim-config.json'
const LAST_FILE = 'auto-claim-last.json'
const DAILY_FILE = 'auto-claim-daily.json'

function pad2(value) {
  return String(value).padStart(2, '0')
}

// 本地日期键 YYYY-MM-DD：用来判定「每天首次连接」是否已经自动领取过
function localDateKey(value = new Date()) {
  const d = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

const GAME_CATEGORIES = Object.freeze(['grants', 'missions', 'events'])

const DEFAULT_CONFIG = Object.freeze({
  version: 1,
  enabled: false,
  actions: Object.freeze({
    signin: true,
    chest: true,
    missions: true,
    grants: true,
    events: true,
    shop: false,
  }),
  // 游戏内奖励大类下只领取指定小项时记录 id；为空数组表示整个大类全领（以后新增的也自动领）
  categoryIds: Object.freeze({
    grants: Object.freeze([]),
    missions: Object.freeze([]),
    events: Object.freeze([]),
  }),
})

function normalizeConfig(input) {
  const src = input && typeof input === 'object' ? input : {}
  const actionsSrc = src.actions && typeof src.actions === 'object' ? src.actions : {}
  const actions = {}
  for (const key of Object.keys(DEFAULT_CONFIG.actions)) {
    actions[key] = actionsSrc[key] == null ? DEFAULT_CONFIG.actions[key] : !!actionsSrc[key]
  }
  const idsSrc = src.categoryIds && typeof src.categoryIds === 'object' ? src.categoryIds : {}
  const categoryIds = {}
  for (const key of GAME_CATEGORIES) {
    const list = Array.isArray(idsSrc[key]) ? idsSrc[key].map((id) => String(id)).filter(Boolean) : []
    categoryIds[key] = actions[key] ? [...new Set(list)] : []
  }
  return {
    version: 1,
    enabled: !!src.enabled,
    actions,
    categoryIds,
    updatedAt: src.updatedAt || null,
  }
}

// 只有勾选了具体小项的大类才带 selection；空数组表示整个大类都领（包含以后新增的）
function categorySelectionForConfig(config) {
  const cfg = normalizeConfig(config)
  const selection = {}
  for (const key of GAME_CATEGORIES) {
    if (cfg.actions[key] && cfg.categoryIds[key].length) selection[key] = cfg.categoryIds[key].slice()
  }
  return selection
}

function actionsForConfig(config) {
  const cfg = normalizeConfig(config)
  if (!cfg.enabled) return []
  const list = []
  if (cfg.actions.signin) list.push('signin', 'tiers')
  if (cfg.actions.chest) list.push('chest')
  if (cfg.actions.missions) list.push('missions')
  if (cfg.actions.grants) list.push('grants')
  if (cfg.actions.events) list.push('events')
  if (cfg.actions.shop) list.push('shop')
  return list
}

function createAutoClaimStore({ dataDir } = {}) {
  if (!dataDir) throw new Error('缺少自动领取配置目录')

  function configPath() {
    return path.join(dataDir, CONFIG_FILE)
  }

  function lastPath() {
    return path.join(dataDir, LAST_FILE)
  }

  function dailyPath() {
    return path.join(dataDir, DAILY_FILE)
  }

  function getConfig() {
    try {
      const raw = fs.readFileSync(configPath(), 'utf8').replace(/^\uFEFF/, '')
      return normalizeConfig(JSON.parse(raw))
    } catch {
      return normalizeConfig(DEFAULT_CONFIG)
    }
  }

  function saveConfig(input) {
    const next = normalizeConfig({ ...input, updatedAt: new Date().toISOString() })
    fs.mkdirSync(dataDir, { recursive: true })
    const tmp = `${configPath()}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8')
    fs.renameSync(tmp, configPath())
    return next
  }

  function getLast() {
    try {
      const raw = fs.readFileSync(lastPath(), 'utf8').replace(/^\uFEFF/, '')
      const parsed = JSON.parse(raw)
      return parsed && typeof parsed === 'object' ? parsed : null
    } catch {
      return null
    }
  }

  function readDailyFile() {
    try {
      const raw = fs.readFileSync(dailyPath(), 'utf8').replace(/^﻿/, '')
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && typeof parsed.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date)) {
        return { date: parsed.date, at: parsed.at || '' }
      }
    } catch {
      /* ignore */
    }
    return null
  }

  // 每日自动领取记录：没有新记录文件时用最近一次自动领取结果的时间兜底（升级前已领过当天也算已领）
  function getDaily() {
    const saved = readDailyFile()
    if (saved) return saved
    const last = getLast()
    if (last && last.at) {
      const date = localDateKey(last.at)
      if (date) return { date, at: last.at, inferred: true }
    }
    return null
  }

  function markDaily(dateKey, at) {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || '')) ? String(dateKey) : localDateKey(new Date())
    const record = { date, at: at || new Date().toISOString() }
    try {
      fs.mkdirSync(dataDir, { recursive: true })
      const tmp = `${dailyPath()}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(record, null, 2), 'utf8')
      fs.renameSync(tmp, dailyPath())
    } catch {
      /* 记录失败不影响本次执行 */
    }
    return record
  }

  function saveLast(result) {
    if (!result || typeof result !== 'object') return null
    const compact = {
      at: new Date().toISOString(),
      dry: !!result.dry,
      ok: !!result.ok,
      counts: result.counts || { total: 0, succeeded: 0, failed: 0 },
      tasks: (Array.isArray(result.tasks) ? result.tasks : []).map((task) => ({
        key: task.key,
        label: task.label,
        ok: !!task.ok,
        skipped: !!task.skipped,
        summary: task.summary || '',
      })),
    }
    try {
      fs.mkdirSync(dataDir, { recursive: true })
      const tmp = `${lastPath()}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(compact, null, 2), 'utf8')
      fs.renameSync(tmp, lastPath())
    } catch {
      /* 结果记录失败不影响本次执行 */
    }
    return compact
  }

  return { getConfig, saveConfig, getLast, saveLast, getDaily, markDaily }
}

module.exports = {
  DEFAULT_CONFIG,
  GAME_CATEGORIES,
  CONFIG_FILE,
  LAST_FILE,
  DAILY_FILE,
  localDateKey,
  normalizeConfig,
  actionsForConfig,
  categorySelectionForConfig,
  createAutoClaimStore,
}
