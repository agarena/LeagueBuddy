import { createContext, useContext } from 'react'
import defaultEventRules from '../../data/event-rules-default.json'

export const LOAD_COUNT_OPTIONS = [10, 20, 50, 100]
export const DEFAULT_LOAD_COUNT = 50
export const AUTO_PICK_BAN_MODES = [
  { key: 'just-show', label: '只展示', hint: '只在客户端显示预选/预搬英雄，不替你锁定' },
  { key: 'show-and-lock-in', label: '展示并锁定', hint: '先展示，到你的回合按延迟自动锁定' },
  { key: 'lock-in-immediately', label: '立即锁定', hint: '轮到你的回合立即锁定' },
]

export const DEFAULT_APP_SETTINGS = {
  version: 1,
  theme: 'dark',
  hideSummonerName: false,
  defaultLoadCount: DEFAULT_LOAD_COUNT,
  champSelect: {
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
  },
  autoPickBan: {
    enabled: false,
    mode: 'just-show',
    pickDelayMs: 0,
    banDelayMs: 0,
    picks: { top: [], jungle: [], mid: [], bottom: [], utility: [] },
    bans: [],
  },
  automation: { autoAccept: false, autoStartMatchmaking: false, autoReturnToLobby: false, autoHonor: false, autoReconnect: false, autoCreateRoom: true, autoAcceptDelaySec: 0, autoStartDelaySec: 0 },
  inGameSend: {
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
  },
  voiceInput: {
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
  },
  chatStatus: {
    availability: 'chat',
  },
  banQuery: {
    provider: '4png',
    token: '',
  },
  eventRules: defaultEventRules,
  clipRecorder: {
    enabled: false,
    onPentakill: true,
    onDeath: true,
    durationSec: 20,
  },
}

function mergeSection(base, patch) {
  if (!patch || typeof patch !== 'object') return base
  return { ...base, ...patch }
}

export function mergeAppSettings(current, patch) {
  const base = { ...DEFAULT_APP_SETTINGS, ...(current || {}) }
  const next = { ...base }
  if (patch && typeof patch === 'object') {
    for (const key of ['champSelect', 'autoPickBan', 'automation', 'inGameSend', 'voiceInput', 'chatStatus', 'banQuery', 'eventRules', 'clipRecorder']) {
      if (patch[key] && typeof patch[key] === 'object') next[key] = mergeSection(base[key], patch[key])
    }
    if (patch.defaultLoadCount != null) next.defaultLoadCount = Number(patch.defaultLoadCount) || DEFAULT_LOAD_COUNT
    if (patch.theme != null) next.theme = patch.theme === 'light' ? 'light' : 'dark'
    if (patch.hideSummonerName != null) next.hideSummonerName = !!patch.hideSummonerName
  }
  return next
}

export const AppSettingsContext = createContext({
  settings: DEFAULT_APP_SETTINGS,
  loadCount: DEFAULT_LOAD_COUNT,
  updateSettings: async () => ({ ok: false, error: '设置不可用' }),
})

export function useAppSettings() {
  return useContext(AppSettingsContext)
}

export function loadCountOptionsWith(value) {
  const n = Number(value) || DEFAULT_LOAD_COUNT
  return LOAD_COUNT_OPTIONS.includes(n) ? LOAD_COUNT_OPTIONS : [...LOAD_COUNT_OPTIONS, n].sort((a, b) => a - b)
}
