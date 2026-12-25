'use strict'

// 「发送」页主进程服务：
// - 持久化配置（store）、选人/房间/游戏内阶段与阵容上下文、玩家 SGP 战绩分析缓存；
// - Node vm 沙盒脚本执行（标准三预设脚本 + 高级模式自定义脚本）；
// - 跨阶段发送（选人/房间合并一条 LCU 消息，游戏内安全键盘模拟）与全局快捷键绑定列表。

const fs = require('node:fs')
const path = require('node:path')
const { createSendPresetsStore } = require('../core/send-presets/store')
const { executeTemplateScript, toLastError } = require('../core/send-presets/script-executor')
const {
  positionName,
  normalizeGameflowPhase,
  canSendForPhase,
  buildTeamsFromSources,
  effectiveSelection,
  listAllPlayers,
} = require('../core/send-presets/runtime-builder')
const { createPlayerAnalysisProvider } = require('../core/send-presets/player-analysis')
const { createPresetSendExecutor } = require('../core/send-presets/send-executor')
const scriptsModule = require('../core/send-presets/scripts')

const NATIVE_TEXT = {
  windowsOnly: '原生全局快捷键需要原生插件。本构建目前仅在 Windows 提供。',
  notAdmin: '当前未以管理员权限运行，无法使用快捷键功能',
  initFailed: '原生输入组件初始化失败，快捷键功能已停用。请检查安全软件是否拦截或占用相关文件，然后重启应用。',
}

const PRESET_META = {
  rating: { label: '表现评分', optionsKey: 'ratingPresetOptions' },
  jungle: { label: '打野偏好', optionsKey: 'junglePresetOptions' },
  premade: { label: '组队状况', optionsKey: 'premadePresetOptions' },
}
const TARGET_META = {
  friendly: { label: '发送我方', shortLabel: '我方' },
  enemy: { label: '发送敌方', shortLabel: '敌方' },
  all: { label: '发送全体', shortLabel: '全体' },
}
const RESERVED_SHORTCUTS = new Set(['Alt+F4', 'Ctrl+Shift+R', 'Ctrl+Shift+I'])

function targetTeams(teams, target) {
  if (target === 'all') return teams
  const label = target === 'friendly' ? '我方' : '敌方'
  const matched = teams.filter((t) => t.primaryLabel === label)
  if (matched.length) return matched
  return target === 'friendly' ? teams.slice(0, 1) : teams.slice(1)
}

function clone(v) {
  return JSON.parse(JSON.stringify(v))
}

function createSendPresetsService(options = {}) {
  const broadcast = typeof options.broadcast === 'function' ? options.broadcast : () => {}
  const log = typeof options.log === 'function' ? options.log : () => {}
  const userDataDir = options.userDataDir || path.join(process.cwd(), 'userdata-test')
  const storeFile = options.storeFile || path.join(userDataDir, 'send-presets.json')
  const store = options.store || createSendPresetsStore({ filePath: storeFile })
  const analysisProvider = options.analysisProvider || createPlayerAnalysisProvider()

  const getConnection = options.getConnection || ((opts) => require('../core/lcu/connection').discover(opts))
  const lcuRequest = options.lcuRequest || require('../core/lcu/api').lcuRequest
  const getPlayerSummoners = options.getPlayerSummoners || ((opts) => require('../core/matches/player').getPlayerSummoners(opts))
  const isElevated = options.isElevated || (() => {
    try { return !!require('../core/lcu/connection').isElevated() } catch { return false }
  })
  const platform = options.platform || process.platform
  const isLowSpec = options.isLowSpec || (() => false)

  const sendExecutor = options.sendExecutor || createPresetSendExecutor({
    chatService: options.chatService || null,
    nativeInputService: options.nativeInputService || null,
    getPhase: () => lastContext ? lastContext.gamePhase : 'other',
    isGameForeground: options.isGameForeground || (() => {
      try { return require('./native-send-ops').isGameProcessForeground() } catch { return false }
    }),
    getSendInterval: () => store.get().sendInterval,
    createKeyboardSession: options.createKeyboardSession,
  })

  let lastContext = null
  let lastRoster = { teams: [], selfPuuid: '', rosterKey: '', gamePhase: 'other' }
  let lastErrors = {}
  let spellsCache = { at: 0, map: {} }
  let nativeLoadedOk = false
  let pollTimer = null
  let lastContextJson = ''
  let lastStateJson = ''
  let lastErrorsJson = ''

  let championFallbackNames = {}
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'champion-names.json'), 'utf8'))
    championFallbackNames = raw.names || {}
  } catch { /* ignore */ }

  function championName(id) {
    const key = Number(id) || 0
    if (!key) return ''
    try {
      const cached = require('../core/lcu/catalog').getCached()
      const hit = cached && cached.champions && cached.champions[key]
      if (hit && hit.name) return hit.name
    } catch { /* ignore */ }
    return championFallbackNames[String(key)] || `英雄 ${key}`
  }

  function getNativeStatus() {
    if (options.nativeStatus) {
      const val = typeof options.nativeStatus === 'function' ? options.nativeStatus() : options.nativeStatus
      return { available: !!val.available, shortcutReason: val.shortcutReason || '' }
    }
    if (platform !== 'win32') return { available: false, shortcutReason: NATIVE_TEXT.windowsOnly }
    if (!isElevated()) return { available: false, shortcutReason: NATIVE_TEXT.notAdmin }
    if (!nativeLoadedOk) {
      try {
        const mod = require('../core/vendor/akari/native-types.js')
        if (!mod.isLoaded()) mod.load()
        nativeLoadedOk = !!mod.isLoaded()
      } catch {
        nativeLoadedOk = false
      }
    }
    if (!nativeLoadedOk) return { available: false, shortcutReason: NATIVE_TEXT.initFailed }
    return { available: true, shortcutReason: '' }
  }

  async function getSpellsMap(gamePhase, selfPuuid) {
    const now = Date.now()
    if (now - spellsCache.at < 8000) return spellsCache.map
    if (gamePhase !== 'champ-select') return spellsCache.map
    try {
      const conn = await getConnection({ force: false })
      if (!conn) return spellsCache.map
      const res = await lcuRequest(conn, '/lol-champ-select/v1/session', { timeout: 3000 })
      const session = res && res.status === 200 ? res.json : null
      if (!session) return spellsCache.map
      const map = { ...spellsCache.map }
      for (const m of [...(session.myTeam || []), ...(session.theirTeam || [])]) {
        if (!m || !m.puuid) continue
        const spells = [Number(m.spell1Id), Number(m.spell2Id)].filter((n) => Number.isFinite(n) && n > 0)
        if (spells.length) map[m.puuid] = spells
      }
      spellsCache = { at: now, map }
      return map
    } catch {
      spellsCache = { at: now, map: spellsCache.map }
      return spellsCache.map
    }
  }

  function currentRawPhase() {
    const clientState = safeCall(() => options.clientService && options.clientService.getState(), null)
    if (clientState && clientState.phase) return clientState.phase
    const inGameState = safeCall(() => options.inGameService && options.inGameService.getState(), null)
    return (inGameState && inGameState.phase) || ''
  }

  function safeCall(fn, fallback) {
    try {
      const v = fn()
      return v == null ? fallback : v
    } catch {
      return fallback
    }
  }

  function lightTeams(teams) {
    return teams.map((t) => ({
      teamIdentifier: t.teamIdentifier,
      primaryLabel: t.primaryLabel,
      label: t.label,
      secondaryLabel: t.secondaryLabel,
      indicatorColor: t.indicatorColor,
      players: t.players.map((p) => ({
        puuid: p.puuid,
        gameName: p.gameName,
        tagLine: p.tagLine,
        profileIconId: p.profileIconId,
        championId: p.championId,
        position: p.position,
        spells: p.spells || [],
        premadeGroup: p.premadeGroup,
      })),
    }))
  }

  async function refreshContext({ emit = true, forceNames = false } = {}) {
    const clientState = safeCall(() => options.clientService && options.clientService.getState(), {}) || {}
    const rawPhase = clientState.phase || currentRawPhase()
    const gamePhase = normalizeGameflowPhase(rawPhase)
    const champSelect = clientState.champSelect || null
    const inGamePanel = safeCall(() => options.inGameService && options.inGameService.getPanel(), null)
    const lobby = clientState.lobby || null

    const puuids = new Set()
    for (const list of [champSelect && champSelect.myTeam, champSelect && champSelect.theirTeam, inGamePanel && inGamePanel.myTeam, inGamePanel && inGamePanel.theirTeam]) {
      for (const m of list || []) if (m && m.puuid) puuids.add(m.puuid)
    }
    for (const m of (lobby && lobby.members) || []) if (m && m.puuid) puuids.add(m.puuid)

    let namesByPuuid = {}
    if (puuids.size) {
      const res = await Promise.resolve(safeCall(() => getPlayerSummoners({ puuids: [...puuids], force: forceNames }), null)).catch(() => null)
      if (res && res.players) namesByPuuid = res.players
    }
    // 房间成员自带 gameName/tagLine 时兜底补齐
    for (const m of (lobby && lobby.members) || []) {
      if (m && m.puuid && !namesByPuuid[m.puuid] && m.gameName) {
        namesByPuuid[m.puuid] = { gameName: m.gameName, tagLine: m.tagLine || '', profileIconId: m.iconId || 0 }
      }
    }

    const selfPuuid = clientState.summoner?.puuid
      || (champSelect?.myTeam || []).find((m) => m && m.isSelf)?.puuid
      || (inGamePanel?.myTeam || []).find((m) => m && m.isSelf)?.puuid
      || (lobby?.members || []).find((m) => m && m.isSelf)?.puuid
      || ''

    const spellsByPuuid = await getSpellsMap(gamePhase, selfPuuid)
    const partyState = safeCall(() => options.inGameService && options.inGameService.getPartyState(), null)

    const roster = buildTeamsFromSources({
      phase: gamePhase,
      champSelect,
      inGamePanel,
      lobby,
      selfPuuid,
      namesByPuuid,
      spellsByPuuid,
      partyState,
    })
    lastRoster = roster

    const state = store.get()
    const selection = effectiveSelection(state.selection, roster.teams, roster.rosterKey)
    const native = getNativeStatus()
    const context = {
      gamePhase,
      rawPhase: String(rawPhase || '').replace(/"/g, ''),
      canSend: canSendForPhase(gamePhase, native.available),
      nativeInput: native,
      teams: lightTeams(roster.teams),
      selfPuuid: roster.selfPuuid,
      selection: { ...selection, rosterKey: roster.rosterKey },
    }

    lastContext = context
    const json = JSON.stringify(context)
    if (emit && json !== lastContextJson) {
      lastContextJson = json
      broadcast('send-presets:context', context)
    } else {
      lastContextJson = json
    }
    return context
  }

  function getContextSync() {
    return lastContext || {
      gamePhase: normalizeGameflowPhase(currentRawPhase()),
      rawPhase: currentRawPhase(),
      canSend: false,
      nativeInput: getNativeStatus(),
      teams: [],
      selfPuuid: '',
      selection: { ratingPuuids: [], junglePuuids: [], premadeIndices: [], rosterKey: '' },
    }
  }

  function getStateSnapshot() {
    return {
      state: store.get(),
      context: getContextSync(),
      lastErrors: clone(lastErrors),
    }
  }

  function emitStateIfChanged(force = false) {
    const state = store.get()
    const json = JSON.stringify(state)
    if (force || json !== lastStateJson) {
      lastStateJson = json
      broadcast('send-presets:state', { state, selectionContext: buildSelectionPatch(state) })
    }
    const errJson = JSON.stringify(lastErrors)
    if (force || errJson !== lastErrorsJson) {
      lastErrorsJson = errJson
      broadcast('send-presets:errors', clone(lastErrors))
    }
  }

  function buildSelectionPatch(state) {
    const sel = effectiveSelection(state.selection, lastRoster.teams, lastRoster.rosterKey)
    return { ...sel, rosterKey: lastRoster.rosterKey }
  }

  function syncHotkeys() {
    if (typeof options.syncHotkeys === 'function') {
      try { options.syncHotkeys() } catch (error) { log('同步快捷键失败：' + ((error && error.message) || error)) }
    }
  }

  function updateState(patch) {
    const src = patch && typeof patch === 'object' ? { ...patch } : {}
    if (src.selection && typeof src.selection === 'object' && !('rosterKey' in src.selection)) {
      src.selection = { ...src.selection, rosterKey: lastRoster.rosterKey }
    }
    const prevCustom = store.get().customTemplateItems
    const next = store.update(src)
    if (Array.isArray(src.customTemplateItems)) {
      const prevById = new Map(prevCustom.map((it) => [it.id, it]))
      const nextIds = new Set(next.customTemplateItems.map((it) => it.id))
      let errorsChanged = false
      for (const id of Object.keys(lastErrors)) {
        const prevItem = prevById.get(id)
        const nextItem = next.customTemplateItems.find((it) => it.id === id)
        if (!nextIds.has(id) || (prevItem && nextItem && prevItem.code !== nextItem.code)) {
          delete lastErrors[id]
          errorsChanged = true
        }
      }
      if (errorsChanged) emitStateIfChanged(true)
    }
    syncHotkeys()
    refreshContext({ emit: true }).catch(() => {})
    emitStateIfChanged(true)
    return next
  }

  function attachAnalysisToTeams(teams, analysisMap) {
    const clonedTeams = clone(teams)
    for (const team of clonedTeams) {
      for (const p of team.players) {
        p.analysis = (analysisMap && analysisMap[p.puuid]) || null
      }
    }
    return clonedTeams
  }

  async function generateLines({ kind, target = 'friendly', id = null } = {}) {
    if (!TARGET_META[target]) target = 'friendly'
    const context = await refreshContext({ emit: true })
    const state = store.get()
    const runtimeBase = {
      championName,
      positionName,
      selfPuuid: lastRoster.selfPuuid,
      gamePhase: context.gamePhase,
    }

    if (kind === 'fixed') {
      const item = state.fixedTextPresetItems.find((it) => it.id === id)
      if (!item) throw new Error('固定文案不存在')
      const lines = item.content.split(/\r\n|\n|\r/).filter((line) => line.trim().length > 0)
      return { lines, label: item.title.trim() || '未命名', targetLabel: TARGET_META[target].label }
    }

    if (kind === 'custom') {
      const item = state.customTemplateItems.find((it) => it.id === id)
      if (!item) throw new Error('模板不存在')
      const neededPlayers = targetTeams(lastRoster.teams, target).flatMap((t) => t.players)
      const analysisMap = await analysisProvider.getAnalysisForPlayers(neededPlayers, { mode: 'rating' })
      const vmTeams = attachAnalysisToTeams(lastRoster.teams, analysisMap)
      try {
        const lines = executeTemplateScript(item, target, {
          buildContext: () => ({
            runtime: { ...runtimeBase, teams: vmTeams },
            extraOptions: {},
          }),
        })
        if (lastErrors[item.id]) {
          delete lastErrors[item.id]
          emitStateIfChanged(true)
        }
        return { lines, label: item.title.trim() || '未命名模板', targetLabel: TARGET_META[target].label }
      } catch (error) {
        lastErrors[item.id] = toLastError(error, target)
        emitStateIfChanged(true)
        const err = new Error((error && error.message) || 'Template execution failed')
        err.code = 'TEMPLATE_EXEC_ERROR'
        err.stage = (error && error.stage) || 'execute'
        throw err
      }
    }

    const meta = PRESET_META[kind]
    if (!meta) throw new Error('未知的预设类型')
    const optionsObj = state[meta.optionsKey]
    let selectedPuuids = []
    let selectedPremadeIndices = null
    const sel = effectiveSelection(state.selection, lastRoster.teams, lastRoster.rosterKey)
    if (kind === 'rating') selectedPuuids = sel.ratingPuuids
    else if (kind === 'jungle') selectedPuuids = sel.junglePuuids
    else selectedPremadeIndices = sel.premadeIndices

    // 只为目标队伍里被勾选且参与输出的玩家拉取战绩，减少网络请求
    const pickedTeams = targetTeams(lastRoster.teams, target)
    let neededPlayers = pickedTeams.flatMap((t) => t.players)
    if (kind === 'rating' || kind === 'jungle') {
      const set = new Set(selectedPuuids)
      neededPlayers = neededPlayers.filter((p) => set.has(p.puuid))
    } else if (kind === 'premade') {
      // premade 不需要 analysis
      neededPlayers = []
    }
    const analysisMap = neededPlayers.length
      ? await analysisProvider.getAnalysisForPlayers(neededPlayers, { mode: kind === 'jungle' ? 'jungle' : 'rating' })
      : {}
    const vmTeams = attachAnalysisToTeams(lastRoster.teams, analysisMap)

    const extraOptions = kind === 'premade'
      ? { settings: { ...optionsObj, selectedPremadeIndices }, selectedPremadeIndices }
      : { settings: { ...optionsObj, selectedPuuids }, selectedPuuids }

    const code = scriptsModule.getPresetScriptCode(kind)
    const lines = executeTemplateScript({ id: `preset-${kind}`, code }, target, {
      buildContext: () => ({ runtime: { ...runtimeBase, teams: vmTeams }, extraOptions }),
    })
    return { lines, label: meta.label, targetLabel: TARGET_META[target].label }
  }

  async function dryRun(payload = {}) {
    const { lines } = await generateLines(payload)
    return lines
  }

  async function sendPreset(payload = {}) {
    const generated = await generateLines(payload)
    const { lines, label, targetLabel } = generated
    if (!lines.length) return { ok: true, empty: true, sent: 0, cancelled: false }
    const result = await sendExecutor.sendLines(lines)
    const ok = !!(result && result.ok)
    if (!ok && !(result && result.cancelled)) {
      const err = new Error((result && result.error) || '发送未完成')
      err.code = (result && result.code) || 'SEND_FAILED'
      throw err
    }
    return {
      ok,
      empty: false,
      sent: result && result.sent,
      cancelled: !!(result && result.cancelled),
      text: ok ? `已提交发送 (${label} → ${targetLabel})` : '',
    }
  }

  async function handleHotkey(binding) {
    if (!binding || !binding.isSendPreset) return
    if (binding.isCancel) {
      sendExecutor.cancelCurrent()
      return
    }
    try {
      const res = await sendPreset(binding.sendPayload || {})
      if (res && res.ok && !res.empty && !res.cancelled && res.text) {
        broadcast('ingame:notice', { type: 'send-preset', ok: true, text: res.text })
      }
    } catch (error) {
      const msg = (error && error.message) || String(error)
      broadcast('ingame:notice', { type: 'send-preset', ok: false, text: `发送失败：${msg}` })
      log('快捷键发送失败：' + msg)
    }
  }

  function getHotkeyBindings() {
    if (isLowSpec()) return []
    const state = store.get()
    const out = []
    const seen = new Set()
    const push = (hotkey, binding) => {
      if (!hotkey || RESERVED_SHORTCUTS.has(hotkey) || seen.has(hotkey)) return
      seen.add(hotkey)
      out.push({ id: binding.id || `sp-${out.length}`, hotkey, isSendPreset: true, ...binding })
    }

    if (state.cancelShortcut) push(state.cancelShortcut, { id: 'sp-cancel', isCancel: true })

    for (const [kind, meta] of Object.entries(PRESET_META)) {
      const shortcuts = state[meta.optionsKey]?.targetShortcuts || {}
      for (const target of Object.keys(TARGET_META)) {
        push(shortcuts[target], { sendPayload: { kind, target } })
      }
    }
    for (const item of state.fixedTextPresetItems) {
      push(item.shortcut, { sendPayload: { kind: 'fixed', id: item.id, target: 'friendly' } })
    }
    for (const item of state.customTemplateItems) {
      for (const target of Object.keys(TARGET_META)) {
        push(item.targetShortcuts?.[target], { sendPayload: { kind: 'custom', id: item.id, target } })
      }
    }
    return out
  }

  function start() {
    lastStateJson = JSON.stringify(store.get())
    lastErrorsJson = JSON.stringify(lastErrors)
    refreshContext({ emit: false }).catch(() => {})
    if (!pollTimer) {
      pollTimer = setInterval(() => {
        refreshContext({ emit: true }).catch(() => {})
      }, 2000)
      if (typeof pollTimer.unref === 'function') pollTimer.unref()
    }
  }

  function stop() {
    if (pollTimer) {
      clearInterval(pollTimer)
      pollTimer = null
    }
    sendExecutor.cancelCurrent()
  }

  return {
    store,
    refreshContext,
    getContextSync,
    getStateSnapshot,
    updateState,
    dryRun,
    sendPreset,
    cancelCurrent: () => sendExecutor.cancelCurrent(),
    handleHotkey,
    getHotkeyBindings,
    start,
    stop,
  }
}

function registerSendPresetsIpc(handle, service) {
  handle('send-presets:get', async () => {
    await service.refreshContext({ emit: false })
    return service.getStateSnapshot()
  })
  handle('send-presets:refresh', async () => service.refreshContext({ emit: true }))
  handle('send-presets:update', async (patch) => service.updateState(patch))
  handle('send-presets:dryRun', async (payload) => service.dryRun(payload || {}))
  handle('send-presets:send', async (payload) => service.sendPreset(payload || {}))
  handle('send-presets:cancel', async () => service.cancelCurrent())
}

module.exports = { createSendPresetsService, registerSendPresetsIpc, NATIVE_TEXT }
