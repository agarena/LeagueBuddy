'use strict'

const fs = require('node:fs')
const path = require('node:path')

const CONFIG_FILE = 'auto-claim-config.json'
const LAST_FILE = 'auto-claim-last.json'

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
})

function normalizeConfig(input) {
  const src = input && typeof input === 'object' ? input : {}
  const actionsSrc = src.actions && typeof src.actions === 'object' ? src.actions : {}
  const actions = {}
  for (const key of Object.keys(DEFAULT_CONFIG.actions)) {
    actions[key] = actionsSrc[key] == null ? DEFAULT_CONFIG.actions[key] : !!actionsSrc[key]
  }
  return {
    version: 1,
    enabled: !!src.enabled,
    actions,
    updatedAt: src.updatedAt || null,
  }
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

  return { getConfig, saveConfig, getLast, saveLast }
}

module.exports = {
  DEFAULT_CONFIG,
  CONFIG_FILE,
  LAST_FILE,
  normalizeConfig,
  actionsForConfig,
  createAutoClaimStore,
}
