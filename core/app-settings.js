'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { normalizeAvailability } = require('./chat/status')
const { normalizeEventRules } = require('./in-game/event-rules')

const SETTINGS_FILE = 'lol-settings.json'
const DEFAULT_LOAD_COUNT = 50
const LOAD_COUNT_OPTIONS = Object.freeze([10, 20, 50, 100])
const AUTO_PICK_BAN_MODES = Object.freeze(['just-show', 'show-and-lock-in', 'lock-in-immediately'])
const IN_GAME_CHANNELS = Object.freeze(['team', 'all'])
const VOICE_MODES = Object.freeze(['hold', 'auto', 'sentence', 'recorder', 'always'])
const VOICE_CHANNELS = Object.freeze(['current', 'team', 'all'])
const VOICE_RECORD_MODES = Object.freeze(['capped', 'all', 'off'])

const THEMES = Object.freeze(['dark', 'light'])

const DEFAULT_SETTINGS = Object.freeze({
  version: 1,
  theme: 'dark',
  hideSummonerName: false,
  defaultLoadCount: DEFAULT_LOAD_COUNT,
  window: Object.freeze({ x: null, y: null, width: 1600, height: 900, maximized: true }),
  compat: Object.freeze({ lowSpecMode: false }),
  champSelect: Object.freeze({
    overlayEnabled: true,
    floatX: null,
    floatY: null,
    floatExpanded: false,
    showTeammates: true,
    showEnemies: true,
    showSide: true,
    showItems: true,
    showCommonChampions: true,
    inGameCapsule: true,
    suggestButton: true,
    sendSideHint: false,
    xOffset: 0,
    yOffset: 0,
    scale: 1,
    benchHoldEnabled: true,
    benchDisguise: false,
  }),
  autoPickBan: Object.freeze({
    enabled: false,
    mode: 'just-show',
    pickDelayMs: 0,
    banDelayMs: 0,
    picks: Object.freeze({ top: [], jungle: [], mid: [], bottom: [], utility: [] }),
    bans: [],
  }),
  automation: Object.freeze({
    autoAccept: false,
    autoStartMatchmaking: false,
    autoReturnToLobby: false,
    autoHonor: false,
    autoReconnect: false,
    autoCreateRoom: true,
    autoAcceptDelaySec: 0,
    autoStartDelaySec: 0,
  }),
  inGameSend: Object.freeze({
    openChatKey: 'Enter',
    sendKey: 'Enter',
    preOpenDelayMs: 20,
    prePasteDelayMs: 20,
    preSendDelayMs: 100,
    preferClipboardPaste: false,
    blockKeyProtection: true,
    channel: 'team',
    lineIntervalMs: 65,
    tauntEnabled: false,
    // 选人自动发评分默认关闭：统一由「发送」页的预设与快捷键触发，避免重复发送
    autoRatingOnChampSelect: false,
  }),
  voiceInput: Object.freeze({
    mode: 'hold',
    channel: 'current',
    hotkey: 'CapsLock',
    autoSend: true,
    hotkeyEnabled: true,
    hotwords: '',
    processEnabled: true,
    filter: true,
    polish: false,
    translate: false,
    recordsMode: 'capped',
    recordsMax: 1000,
    recordsAudio: false,
  }),
  game: Object.freeze({
    weGamePath: '',
  }),
  chatStatus: Object.freeze({
    availability: 'chat',
  }),
  banQuery: Object.freeze({
    provider: '4png',
    token: '',
  }),
  eventRules: normalizeEventRules(null),
  clipRecorder: Object.freeze({
    enabled: false,
    onPentakill: true,
    onDeath: true,
    durationSec: 20,
  }),
})

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function clampInt(value, fallback, min, max) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

function clampNumber(value, fallback, min, max) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

function normalizeLoadCount(value) {
  const n = clampInt(value, DEFAULT_LOAD_COUNT, 1, 1000)
  return n
}

function normalizeFloatPos(value) {
  if (value == null || value === '') return null
  const n = Number(value)
  if (!Number.isFinite(n)) return null
  return Math.min(100000, Math.max(-100000, Math.round(n)))
}

function normalizeChampionList(value, max = 0) {
  if (!Array.isArray(value)) return []
  const out = []
  for (const item of value) {
    const id = clampInt(item, 0, 0, 99999)
    if (id > 0 && !out.includes(id)) out.push(id)
    if (max > 0 && out.length >= max) break
  }
  return out
}

function normalizeSettings(input) {
  const src = isPlainObject(input) ? input : {}
  const champ = isPlainObject(src.champSelect) ? src.champSelect : {}
  const auto = isPlainObject(src.autoPickBan) ? src.autoPickBan : {}
  const picksSrc = isPlainObject(auto.picks) ? auto.picks : {}
  const automation = isPlainObject(src.automation) ? src.automation : {}
  const send = isPlainObject(src.inGameSend) ? src.inGameSend : {}
  const voice = isPlainObject(src.voiceInput) ? src.voiceInput : {}
  const game = isPlainObject(src.game) ? src.game : {}
  const winState = isPlainObject(src.window) ? src.window : {}
  const compat = isPlainObject(src.compat) ? src.compat : {}
  const chatStatus = isPlainObject(src.chatStatus) ? src.chatStatus : {}
  const banQuery = isPlainObject(src.banQuery) ? src.banQuery : {}
  const clipRecorder = isPlainObject(src.clipRecorder) ? src.clipRecorder : {}

  const picks = {}
  for (const role of ['top', 'jungle', 'mid', 'bottom', 'utility']) {
    picks[role] = normalizeChampionList(picksSrc[role])
  }

  return {
    version: 1,
    theme: THEMES.includes(src.theme) ? src.theme : 'dark',
    hideSummonerName: !!src.hideSummonerName,
    defaultLoadCount: normalizeLoadCount(src.defaultLoadCount),
    window: {
      x: normalizeFloatPos(winState.x),
      y: normalizeFloatPos(winState.y),
      width: clampInt(winState.width, DEFAULT_SETTINGS.window.width, 1100, 8000),
      height: clampInt(winState.height, DEFAULT_SETTINGS.window.height, 680, 6000),
      maximized: winState.maximized == null ? DEFAULT_SETTINGS.window.maximized : !!winState.maximized,
    },
    compat: {
      lowSpecMode: !!compat.lowSpecMode,
    },
    champSelect: {
      overlayEnabled: champ.overlayEnabled == null ? DEFAULT_SETTINGS.champSelect.overlayEnabled : !!champ.overlayEnabled,
      showTeammates: champ.showTeammates == null ? DEFAULT_SETTINGS.champSelect.showTeammates : !!champ.showTeammates,
      showEnemies: champ.showEnemies == null ? DEFAULT_SETTINGS.champSelect.showEnemies : !!champ.showEnemies,
      showSide: champ.showSide == null ? DEFAULT_SETTINGS.champSelect.showSide : !!champ.showSide,
      showItems: champ.showItems == null ? DEFAULT_SETTINGS.champSelect.showItems : !!champ.showItems,
      showCommonChampions: champ.showCommonChampions == null ? DEFAULT_SETTINGS.champSelect.showCommonChampions : !!champ.showCommonChampions,
      inGameCapsule: champ.inGameCapsule == null ? DEFAULT_SETTINGS.champSelect.inGameCapsule : !!champ.inGameCapsule,
      suggestButton: champ.suggestButton == null ? DEFAULT_SETTINGS.champSelect.suggestButton : !!champ.suggestButton,
      sendSideHint: !!champ.sendSideHint,
      xOffset: clampInt(champ.xOffset, 0, -400, 400),
      yOffset: clampInt(champ.yOffset, 0, -400, 400),
      scale: clampNumber(champ.scale, 1, 0.6, 1.6),
      floatX: normalizeFloatPos(champ.floatX),
      floatY: normalizeFloatPos(champ.floatY),
      floatExpanded: !!champ.floatExpanded,
      benchHoldEnabled: champ.benchHoldEnabled == null ? DEFAULT_SETTINGS.champSelect.benchHoldEnabled : !!champ.benchHoldEnabled,
      benchDisguise: !!champ.benchDisguise,
    },
    autoPickBan: {
      enabled: !!auto.enabled,
      mode: AUTO_PICK_BAN_MODES.includes(auto.mode) ? auto.mode : 'just-show',
      pickDelayMs: clampInt(auto.pickDelayMs, 0, 0, 60000),
      banDelayMs: clampInt(auto.banDelayMs, 0, 0, 60000),
      picks,
      bans: normalizeChampionList(auto.bans),
    },
    automation: {
      autoAccept: !!automation.autoAccept,
      autoStartMatchmaking: !!automation.autoStartMatchmaking,
      autoReturnToLobby: !!automation.autoReturnToLobby,
      autoHonor: !!automation.autoHonor,
      autoReconnect: !!automation.autoReconnect,
      autoCreateRoom: automation.autoCreateRoom == null ? true : !!automation.autoCreateRoom,
      autoAcceptDelaySec: clampInt(automation.autoAcceptDelaySec, 0, 0, 30),
      autoStartDelaySec: clampInt(automation.autoStartDelaySec, 0, 0, 60),
    },
    inGameSend: {
      openChatKey: typeof send.openChatKey === 'string' && send.openChatKey.trim() ? send.openChatKey.trim().slice(0, 40) : 'Enter',
      sendKey: typeof send.sendKey === 'string' && send.sendKey.trim() ? send.sendKey.trim().slice(0, 40) : 'Enter',
      preOpenDelayMs: clampInt(send.preOpenDelayMs, 20, 0, 5000),
      prePasteDelayMs: clampInt(send.prePasteDelayMs, 20, 0, 5000),
      preSendDelayMs: clampInt(send.preSendDelayMs, 100, 0, 5000),
      preferClipboardPaste: !!send.preferClipboardPaste,
      blockKeyProtection: send.blockKeyProtection == null ? true : !!send.blockKeyProtection,
      channel: IN_GAME_CHANNELS.includes(send.channel) ? send.channel : 'team',
      tauntEnabled: !!send.tauntEnabled,
      autoRatingOnChampSelect: send.autoRatingOnChampSelect === true,
      lineIntervalMs: clampInt(send.lineIntervalMs, 65, 0, 2000),
    },
    voiceInput: {
      mode: VOICE_MODES.includes(voice.mode) ? voice.mode : 'hold',
      channel: VOICE_CHANNELS.includes(voice.channel) ? voice.channel : 'current',
      autoSend: voice.autoSend !== false,
      hotkeyEnabled: voice.hotkeyEnabled == null ? DEFAULT_SETTINGS.voiceInput.hotkeyEnabled : !!voice.hotkeyEnabled,
      hotkey: typeof voice.hotkey === 'string' && voice.hotkey.trim() ? voice.hotkey.trim().slice(0, 40) : 'CapsLock',
      hotwords: typeof voice.hotwords === 'string' ? voice.hotwords.slice(0, 4000) : '',
      processEnabled: voice.processEnabled == null ? true : !!voice.processEnabled,
      filter: voice.filter == null ? true : !!voice.filter,
      polish: false,
      translate: false,
      recordsMode: VOICE_RECORD_MODES.includes(voice.recordsMode) ? voice.recordsMode : 'capped',
      recordsMax: clampInt(voice.recordsMax, 1000, 1, 100000),
      recordsAudio: !!voice.recordsAudio,
    },
    game: {
      weGamePath: typeof game.weGamePath === 'string' ? game.weGamePath.trim().slice(0, 600) : '',
    },
    chatStatus: {
      availability: normalizeAvailability(chatStatus.availability) || 'chat',
    },
    banQuery: {
      provider: banQuery.provider === 'cseu' ? 'cseu' : '4png',
      token: typeof banQuery.token === 'string' ? banQuery.token.trim().slice(0, 400) : '',
    },
    eventRules: normalizeEventRules(src.eventRules),
    clipRecorder: {
      enabled: !!clipRecorder.enabled,
      onPentakill: clipRecorder.onPentakill == null ? true : !!clipRecorder.onPentakill,
      onDeath: clipRecorder.onDeath == null ? true : !!clipRecorder.onDeath,
      durationSec: clampInt(clipRecorder.durationSec, 20, 5, 120),
    },
  }
}

function mergeSettings(base, patch) {
  const current = normalizeSettings(base)
  if (!isPlainObject(patch)) return current
  const next = { ...current }
  for (const key of ['window', 'compat', 'champSelect', 'autoPickBan', 'automation', 'inGameSend', 'voiceInput', 'game', 'chatStatus', 'banQuery', 'eventRules', 'clipRecorder']) {
    if (isPlainObject(patch[key])) next[key] = { ...current[key], ...patch[key] }
  }
  if (patch.defaultLoadCount != null) next.defaultLoadCount = patch.defaultLoadCount
  if (patch.theme != null) next.theme = patch.theme
  if (patch.hideSummonerName != null) next.hideSummonerName = patch.hideSummonerName
  return normalizeSettings(next)
}

function createSettingsStore({ dataDir } = {}) {
  if (!dataDir) throw new Error('缺少设置目录')
  fs.mkdirSync(dataDir, { recursive: true })
  const filePath = path.join(dataDir, SETTINGS_FILE)

  function get() {
    try {
      const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '')
      return normalizeSettings(JSON.parse(raw))
    } catch {
      return normalizeSettings(DEFAULT_SETTINGS)
    }
  }

  function save(input) {
    const next = mergeSettings(get(), input)
    const tmp = `${filePath}.tmp`
    fs.mkdirSync(dataDir, { recursive: true })
    fs.writeFileSync(tmp, JSON.stringify({ ...next, updatedAt: new Date().toISOString() }, null, 2), 'utf8')
    fs.renameSync(tmp, filePath)
    return next
  }

  function reset() {
    return save(DEFAULT_SETTINGS)
  }

  return { filePath, get, save, reset }
}

module.exports = {
  SETTINGS_FILE,
  DEFAULT_LOAD_COUNT,
  LOAD_COUNT_OPTIONS,
  AUTO_PICK_BAN_MODES,
  THEMES,
  VOICE_MODES,
  DEFAULT_SETTINGS,
  normalizeLoadCount,
  normalizeSettings,
  mergeSettings,
  createSettingsStore,
}
