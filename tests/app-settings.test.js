'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {
  DEFAULT_LOAD_COUNT,
  LOAD_COUNT_OPTIONS,
  DEFAULT_SETTINGS,
  normalizeLoadCount,
  normalizeSettings,
  mergeSettings,
  createSettingsStore,
} = require('../core/app-settings')
const { buildOverviewFromStore } = require('../core/matches/overview')

test('app settings default to 50 recent games and expose the unified options', () => {
  assert.equal(DEFAULT_LOAD_COUNT, 50)
  assert.deepEqual(LOAD_COUNT_OPTIONS, [10, 20, 50, 100])
  const cfg = normalizeSettings({})
  assert.equal(cfg.defaultLoadCount, 50)
  assert.equal(cfg.hideSummonerName, false)
  assert.equal(normalizeSettings({ hideSummonerName: 1 }).hideSummonerName, true)
  assert.equal(mergeSettings({}, { hideSummonerName: true }).hideSummonerName, true)
  assert.equal(mergeSettings({ hideSummonerName: true }, { hideSummonerName: false }).hideSummonerName, false)
  assert.equal(cfg.window.width, 1600)
  assert.equal(cfg.window.height, 900)
  assert.equal(cfg.window.x, null)
  assert.equal(cfg.window.maximized, true)
  assert.equal(cfg.compat.lowSpecMode, false)
  assert.equal(cfg.champSelect.overlayEnabled, true)
  assert.equal(cfg.champSelect.floatX, null)
  assert.equal(cfg.champSelect.floatY, null)
  assert.equal(cfg.champSelect.floatExpanded, false)
  assert.equal(cfg.champSelect.sendSideHint, false)
  assert.equal(cfg.autoPickBan.enabled, false)
  assert.equal(cfg.autoPickBan.mode, 'just-show')
  assert.equal(cfg.automation.autoAccept, false)
  assert.equal(cfg.automation.autoStartMatchmaking, false)
  assert.equal(cfg.automation.autoReturnToLobby, false)
  assert.equal(cfg.automation.autoCreateRoom, true)
  assert.equal(cfg.automation.autoAcceptDelaySec, 0)
  assert.equal(cfg.automation.autoStartDelaySec, 0)
  assert.equal(cfg.inGameSend.openChatKey, 'Enter')
  assert.equal(cfg.inGameSend.blockKeyProtection, true)
  assert.equal(cfg.inGameSend.tauntEnabled, false)
  assert.equal(cfg.voiceInput.autoSend, true)
  assert.equal(cfg.voiceInput.mode, 'hold')
  assert.equal(cfg.voiceInput.filter, true)
  assert.equal(cfg.voiceInput.polish, false)
  assert.equal(cfg.game.weGamePath, '')
  assert.equal(cfg.chatStatus.availability, 'chat')
})

test('app settings normalize invalid and out-of-range values', () => {
  assert.equal(normalizeLoadCount('abc'), 50)
  assert.equal(normalizeLoadCount(0), 1)
  assert.equal(normalizeLoadCount(99999), 1000)
  const cfg = normalizeSettings({
    defaultLoadCount: 40,
    champSelect: { scale: 9, xOffset: -999, showEnemies: false, floatX: 123.6, floatY: 'abc', floatExpanded: 1 },
    autoPickBan: { enabled: true, mode: 'bogus', picks: { top: [266, 266, -1, 'x', 103], jungle: 'no' }, bans: [1, 2, 3, 4] },
    automation: { autoAccept: true, autoStartMatchmaking: 1, autoAcceptDelaySec: 99, autoStartDelaySec: -3 },
    inGameSend: { channel: 'bogus', lineIntervalMs: -5, preferClipboardPaste: 1, tauntEnabled: 1 },
    voiceInput: { mode: 'bogus', channel: 'team', recordsMode: 'bogus', recordsMax: 0, polish: true, translate: true, autoSend: false },
    chatStatus: { availability: 'online' },
  })
  assert.equal(cfg.defaultLoadCount, 40)
  assert.equal(cfg.champSelect.scale, 1.6)
  assert.equal(cfg.champSelect.xOffset, -400)
  assert.equal(cfg.champSelect.showEnemies, false)
  assert.equal(cfg.champSelect.floatX, 124)
  assert.equal(cfg.champSelect.floatY, null)
  assert.equal(cfg.champSelect.floatExpanded, true)
  assert.equal(normalizeSettings({ champSelect: { floatX: 999999 } }).champSelect.floatX, 100000)
  assert.equal(cfg.autoPickBan.enabled, true)
  assert.equal(cfg.autoPickBan.mode, 'just-show')
  assert.deepEqual(cfg.autoPickBan.picks.top, [266, 103])
  assert.deepEqual(cfg.autoPickBan.picks.jungle, [])
  assert.deepEqual(cfg.autoPickBan.bans, [1, 2, 3, 4])
  assert.equal(cfg.automation.autoAccept, true)
  assert.equal(cfg.automation.autoStartMatchmaking, true)
  assert.equal(cfg.automation.autoReturnToLobby, false)
  assert.equal(cfg.automation.autoAcceptDelaySec, 30)
  assert.equal(cfg.automation.autoStartDelaySec, 0)
  assert.equal(normalizeSettings({ automation: { autoAcceptDelaySec: 5, autoStartDelaySec: 12 } }).automation.autoStartDelaySec, 12)
  assert.equal(normalizeSettings({ automation: { autoCreateRoom: false } }).automation.autoCreateRoom, false)
  assert.equal(normalizeSettings({ automation: { autoCreateRoom: 0 } }).automation.autoCreateRoom, false)
  assert.equal(cfg.inGameSend.channel, 'team')
  assert.equal(cfg.inGameSend.lineIntervalMs, 0)
  assert.equal(cfg.inGameSend.preferClipboardPaste, true)
  assert.equal(cfg.inGameSend.tauntEnabled, true)
  assert.equal(cfg.inGameSend.lineIntervalMs, 0)
  assert.equal(cfg.voiceInput.autoSend, false)
  assert.equal(cfg.voiceInput.mode, 'hold')
  assert.equal(cfg.voiceInput.channel, 'team')
  assert.equal(cfg.voiceInput.recordsMode, 'capped')
  assert.equal(cfg.voiceInput.recordsMax, 1)
  assert.equal(cfg.voiceInput.polish, false)
  assert.equal(cfg.voiceInput.translate, false)
  assert.equal(cfg.chatStatus.availability, 'chat')
  assert.equal(normalizeSettings({ chatStatus: { availability: 'offline' } }).chatStatus.availability, 'offline')
  assert.equal(normalizeSettings({ chatStatus: { availability: 'bogus' } }).chatStatus.availability, 'chat')
  const winCfg = normalizeSettings({ window: { x: 12.4, y: 'abc', width: 99999, height: 100, maximized: 0 } })
  assert.equal(winCfg.window.x, 12)
  assert.equal(winCfg.window.y, null)
  assert.equal(winCfg.window.width, 8000)
  assert.equal(winCfg.window.height, 680)
  assert.equal(winCfg.window.maximized, false)
  assert.equal(normalizeSettings({ compat: { lowSpecMode: 1 } }).compat.lowSpecMode, true)
  assert.equal(normalizeSettings({ compat: { lowSpecMode: 0 } }).compat.lowSpecMode, false)
})

test('app settings merge keeps untouched sections and persists atomically', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lol-settings-'))
  try {
    const store = createSettingsStore({ dataDir: dir })
    assert.equal(store.get().defaultLoadCount, 50)
    const saved = store.save({ defaultLoadCount: 40, automation: { autoAccept: true } })
    assert.equal(saved.defaultLoadCount, 40)
    assert.equal(saved.automation.autoAccept, true)
    assert.equal(saved.automation.autoStartMatchmaking, false)
    assert.equal(saved.champSelect.overlayEnabled, true)
    const reloaded = store.get()
    assert.equal(reloaded.defaultLoadCount, 40)
    assert.equal(reloaded.automation.autoAccept, true)
    const merged = mergeSettings(DEFAULT_SETTINGS, { inGameSend: { preferClipboardPaste: true }, window: { x: 30, y: 40, width: 1280, height: 760, maximized: false } })
    assert.equal(merged.inGameSend.preferClipboardPaste, true)
    assert.equal(merged.window.x, 30)
    assert.equal(merged.window.width, 1280)
    assert.equal(merged.window.maximized, false)
    assert.equal(merged.inGameSend.openChatKey, 'Enter')
    assert.equal(fs.existsSync(`${store.filePath}.tmp`), false)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

function buildStore({ solo = 30, flex = 6, puuid = 'self-puuid' } = {}) {
  const games = {}
  const participants = {}
  let id = 1000
  const push = (queueId, index) => {
    id += 1
    games[id] = { gameId: id, queueId, gameMode: 'CLASSIC', kind: 'matched', creation: 100000 + id, durationSec: 1800, win: index % 2 === 0 }
    participants[id] = [
      { puuid, teamId: 100, championId: 266, win: index % 2 === 0, kills: 5, deaths: 2, assists: 5, cs: 180, goldEarned: 12000, damageDealt: 20000, damageTaken: 15000, totalHeal: 1000, visionScore: 25, killParticipation: 0.6, position: index % 3 === 0 ? 'TOP' : 'JUNGLE' },
      { puuid: 'mate', teamId: 100, championId: 103, win: index % 2 === 0, kills: 2, deaths: 4, assists: 3, cs: 120, goldEarned: 9000, damageDealt: 12000, damageTaken: 12000, totalHeal: 500, visionScore: 10, killParticipation: 0.4, position: 'MIDDLE' },
    ]
  }
  for (let i = 0; i < solo; i += 1) push(420, i)
  for (let i = 0; i < flex; i += 1) push(440, i)
  return { store: { games, participants }, puuid }
}

test('overview follows the selected mode and sample count', () => {
  const { store, puuid } = buildStore({ solo: 30, flex: 6 })
  const solo10 = buildOverviewFromStore(store, puuid, { mode: 'solo', limit: 10 })
  assert.equal(solo10.games, 10)
  assert.equal(solo10.limit, 10)
  assert.equal(solo10.mode, 'solo')
  assert.equal(solo10.mainPosition, 'JUNGLE')
  const solo20 = buildOverviewFromStore(store, puuid, { mode: 'solo', limit: 20 })
  assert.equal(solo20.games, 20)
  assert.equal(solo20.limit, 20)
  const flex5 = buildOverviewFromStore(store, puuid, { mode: 'flex', limit: 20 })
  assert.equal(flex5.games, 6)
  assert.equal(flex5.limit, 20)
  const unknown = buildOverviewFromStore(store, puuid, { mode: 'aram', limit: 20 })
  assert.equal(unknown.games, 0)
  assert.equal(unknown.limit, 20)
})
