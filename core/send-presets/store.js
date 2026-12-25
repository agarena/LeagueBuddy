'use strict'

const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { parseHotkeyCombo } = require('../chat/hotkeys')
const {
  DEFAULT_TARGET_SHORTCUTS,
  defaultTargetShortcuts,
  DEFAULT_RATING_OPTIONS,
  DEFAULT_JUNGLE_OPTIONS,
  DEFAULT_PREMADE_OPTIONS,
  createInitialCustomItems,
  createInitialFixedItems,
} = require('./scripts')

const FIXED_MAX_ITEMS = 50
const CUSTOM_MAX_ITEMS = 20
const TITLE_MAX = 64
const TEXT_MAX = 262144
const SEND_INTERVAL_MIN = 10
const SEND_INTERVAL_MAX = 3500
const SEND_INTERVAL_DEFAULT = 65
const NAME_STRATEGIES = new Set(['preferChampionName', 'preferName', 'championNameWithName'])

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

function clone(v) {
  return JSON.parse(JSON.stringify(v))
}

function normalizeShortcut(value) {
  if (typeof value !== 'string' || !value.trim()) return null
  const parsed = parseHotkeyCombo(value.trim())
  return parsed ? parsed.normalized : null
}

function normalizeTargetShortcuts(value) {
  const src = isPlainObject(value) ? value : {}
  const out = defaultTargetShortcuts()
  for (const key of ['friendly', 'enemy', 'all']) out[key] = normalizeShortcut(src[key])
  return out
}

function normalizeNameStrategy(value, fallback = 'preferChampionName') {
  return NAME_STRATEGIES.has(value) ? value : fallback
}

function normalizeRatingOptions(value) {
  const src = isPlainObject(value) ? value : {}
  const def = DEFAULT_RATING_OPTIONS
  const out = { targetShortcuts: normalizeTargetShortcuts(src.targetShortcuts) }
  for (const key of Object.keys(def)) {
    if (key === 'targetShortcuts') continue
    if (key === 'nameDisplayStrategy') out[key] = normalizeNameStrategy(src[key], def[key])
    else out[key] = key in src ? !!src[key] : def[key]
  }
  return out
}

function normalizeJungleOptions(value) {
  const src = isPlainObject(value) ? value : {}
  const def = DEFAULT_JUNGLE_OPTIONS
  const out = { targetShortcuts: normalizeTargetShortcuts(src.targetShortcuts) }
  for (const key of Object.keys(def)) {
    if (key === 'targetShortcuts') continue
    if (key === 'nameDisplayStrategy') out[key] = normalizeNameStrategy(src[key], def[key])
    else out[key] = key in src ? !!src[key] : def[key]
  }
  return out
}

function normalizePremadeOptions(value) {
  const src = isPlainObject(value) ? value : {}
  return {
    targetShortcuts: normalizeTargetShortcuts(src.targetShortcuts),
    nameDisplayStrategy: normalizeNameStrategy(src.nameDisplayStrategy, DEFAULT_PREMADE_OPTIONS.nameDisplayStrategy),
  }
}

function normalizePuuidArray(value) {
  if (value === null || value === undefined) return null
  if (!Array.isArray(value)) return null
  const out = []
  const seen = new Set()
  for (const item of value) {
    const s = String(item || '').trim()
    if (s && !seen.has(s)) {
      seen.add(s)
      out.push(s)
    }
  }
  return out
}

function normalizeIndicesArray(value) {
  if (value === null || value === undefined) return null
  if (!Array.isArray(value)) return null
  const out = []
  for (const item of value) {
    const n = Number(item)
    if (Number.isInteger(n) && n > 0 && !out.includes(n)) out.push(n)
  }
  return out
}

function normalizeFixedItems(value, uuid = crypto.randomUUID) {
  if (!Array.isArray(value)) return []
  const out = []
  const seenIds = new Set()
  for (const raw of value) {
    if (out.length >= FIXED_MAX_ITEMS) break
    const src = isPlainObject(raw) ? raw : {}
    let id = typeof src.id === 'string' && src.id.trim() ? src.id.trim().slice(0, 80) : uuid()
    if (seenIds.has(id)) id = uuid()
    seenIds.add(id)
    out.push({
      id,
      title: String(src.title == null ? '' : src.title).slice(0, TITLE_MAX),
      content: String(src.content == null ? '' : src.content).slice(0, TEXT_MAX),
      shortcut: normalizeShortcut(src.shortcut),
    })
  }
  return out
}

function normalizeCustomItems(value, uuid = crypto.randomUUID) {
  if (!Array.isArray(value)) return []
  const out = []
  const seenIds = new Set()
  for (const raw of value) {
    if (out.length >= CUSTOM_MAX_ITEMS) break
    const src = isPlainObject(raw) ? raw : {}
    let id = typeof src.id === 'string' && src.id.trim() ? src.id.trim().slice(0, 80) : uuid()
    if (seenIds.has(id)) id = uuid()
    seenIds.add(id)
    out.push({
      id,
      title: String(src.title == null ? '' : src.title).slice(0, TITLE_MAX),
      code: String(src.code == null ? '' : src.code).slice(0, TEXT_MAX),
      targetShortcuts: normalizeTargetShortcuts(src.targetShortcuts),
    })
  }
  return out
}

function normalizeSendInterval(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return SEND_INTERVAL_DEFAULT
  return Math.min(SEND_INTERVAL_MAX, Math.max(SEND_INTERVAL_MIN, Math.round(n)))
}

function normalizeSelection(value) {
  const src = isPlainObject(value) ? value : {}
  return {
    ratingPuuids: normalizePuuidArray(src.ratingPuuids),
    junglePuuids: normalizePuuidArray(src.junglePuuids),
    premadeIndices: normalizeIndicesArray(src.premadeIndices),
    rosterKey: typeof src.rosterKey === 'string' ? src.rosterKey : '',
  }
}

function createDefaultState(uuid = crypto.randomUUID) {
  return {
    version: 1,
    hotkeyDefaultsSeeded: true,
    ratingPresetOptions: normalizeRatingOptions(DEFAULT_RATING_OPTIONS),
    junglePresetOptions: normalizeJungleOptions(DEFAULT_JUNGLE_OPTIONS),
    premadePresetOptions: normalizePremadeOptions(DEFAULT_PREMADE_OPTIONS),
    fixedTextPresetItems: normalizeFixedItems(createInitialFixedItems(), uuid),
    customTemplateRiskNoticeShown: false,
    customTemplateItems: normalizeCustomItems(createInitialCustomItems(), uuid),
    cancelShortcut: null,
    sendInterval: SEND_INTERVAL_DEFAULT,
    selection: normalizeSelection(null),
  }
}

const RESERVED_SEED_SHORTCUTS = new Set(['Alt+F4', 'Ctrl+Shift+R', 'Ctrl+Shift+I'])

// 给旧版已存在的配置文件补齐默认快捷键：只填仍为 null 的空位，不覆盖用户自设，也不抢用户已占用的组合
function seedDefaultShortcuts(state) {
  const occupied = new Set()
  if (state.cancelShortcut) occupied.add(state.cancelShortcut)
  for (const item of state.fixedTextPresetItems) if (item.shortcut) occupied.add(item.shortcut)
  for (const item of state.customTemplateItems) {
    for (const v of Object.values(item.targetShortcuts || {})) if (v) occupied.add(v)
  }
  for (const opts of [state.ratingPresetOptions, state.junglePresetOptions, state.premadePresetOptions]) {
    for (const v of Object.values(opts.targetShortcuts || {})) if (v) occupied.add(v)
  }

  const groups = [
    ['rating', state.ratingPresetOptions],
    ['jungle', state.junglePresetOptions],
    ['premade', state.premadePresetOptions],
  ]
  for (const [kind, opts] of groups) {
    const defaults = DEFAULT_TARGET_SHORTCUTS[kind] || {}
    for (const target of ['friendly', 'enemy', 'all']) {
      if (opts.targetShortcuts[target]) continue
      const candidate = defaults[target]
      if (!candidate || occupied.has(candidate) || RESERVED_SEED_SHORTCUTS.has(candidate)) continue
      opts.targetShortcuts[target] = candidate
      occupied.add(candidate)
    }
  }
  state.hotkeyDefaultsSeeded = true
  return state
}

function normalizeState(raw, uuid = crypto.randomUUID) {
  const src = isPlainObject(raw) ? raw : {}
  const def = createDefaultState(uuid)
  const state = {
    version: 1,
    hotkeyDefaultsSeeded: src.hotkeyDefaultsSeeded === true,
    ratingPresetOptions: 'ratingPresetOptions' in src ? normalizeRatingOptions(src.ratingPresetOptions) : def.ratingPresetOptions,
    junglePresetOptions: 'junglePresetOptions' in src ? normalizeJungleOptions(src.junglePresetOptions) : def.junglePresetOptions,
    premadePresetOptions: 'premadePresetOptions' in src ? normalizePremadeOptions(src.premadePresetOptions) : def.premadePresetOptions,
    fixedTextPresetItems: 'fixedTextPresetItems' in src ? normalizeFixedItems(src.fixedTextPresetItems, uuid) : def.fixedTextPresetItems,
    customTemplateRiskNoticeShown: !!src.customTemplateRiskNoticeShown,
    customTemplateItems: 'customTemplateItems' in src ? normalizeCustomItems(src.customTemplateItems, uuid) : def.customTemplateItems,
    cancelShortcut: normalizeShortcut(src.cancelShortcut),
    sendInterval: normalizeSendInterval(src.sendInterval),
    selection: normalizeSelection(src.selection),
  }
  if (!state.hotkeyDefaultsSeeded) return seedDefaultShortcuts(state)
  return state
}

function createSendPresetsStore({ filePath, uuid = crypto.randomUUID } = {}) {
  if (!filePath) throw new Error('send-presets store filePath is required')
  let state = null

  function writeAtomic(next) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    const tmp = `${filePath}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8')
    fs.renameSync(tmp, filePath)
  }

  function ensureLoaded() {
    if (state) return state
    try {
      const text = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '')
      const parsed = JSON.parse(text)
      const migrated = !isPlainObject(parsed) || parsed.hotkeyDefaultsSeeded !== true
      state = normalizeState(parsed, uuid)
      if (migrated) writeAtomic(state)
      return state
    } catch (error) {
      if (error && error.code === 'ENOENT') {
        state = createDefaultState(uuid)
        writeAtomic(state)
        return state
      }
      // 文件损坏时备份后重建默认配置，避免启动卡死
      try { fs.copyFileSync(filePath, `${filePath}.corrupt-${Date.now()}.bak`) } catch { /* ignore */ }
      state = createDefaultState(uuid)
      writeAtomic(state)
      return state
    }
  }

  function get() {
    return clone(ensureLoaded())
  }

  function update(patch) {
    const current = ensureLoaded()
    const src = isPlainObject(patch) ? patch : {}
    const merged = { ...current, hotkeyDefaultsSeeded: true }
    for (const key of [
      'ratingPresetOptions',
      'junglePresetOptions',
      'premadePresetOptions',
      'fixedTextPresetItems',
      'customTemplateItems',
      'cancelShortcut',
      'sendInterval',
      'customTemplateRiskNoticeShown',
      'selection',
    ]) {
      if (key in src) merged[key] = src[key]
    }
    // 允许局部修改 targetShortcuts（与 Akari updatePresetOptions 一致）
    for (const key of ['ratingPresetOptions', 'junglePresetOptions', 'premadePresetOptions']) {
      if (isPlainObject(src[key]) && isPlainObject(src[key].targetShortcuts)) {
        merged[key] = {
          ...src[key],
          targetShortcuts: { ...current[key].targetShortcuts, ...src[key].targetShortcuts },
        }
      }
    }
    const next = normalizeState(merged, uuid)
    writeAtomic(next)
    state = next
    return clone(state)
  }

  return { get, update, filePath }
}

module.exports = {
  FIXED_MAX_ITEMS,
  CUSTOM_MAX_ITEMS,
  TITLE_MAX,
  TEXT_MAX,
  SEND_INTERVAL_MIN,
  SEND_INTERVAL_MAX,
  normalizeShortcut,
  normalizeTargetShortcuts,
  normalizeState,
  createDefaultState,
  createSendPresetsStore,
}
