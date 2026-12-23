'use strict'

// 局内事件规则引擎：把 Live Client Data 的 events / 玩家存活状态归一化成事件流，
// 按用户配置的规则（敌方听牌龙提醒、被单杀安抚、关注玩家阵亡提醒等）产出动作。
// 纯数据模块：不直接发 IPC / 聊天，由主进程 in-game-service 执行动作。

const { loadLiveCatalog, resolveChampion } = require('./live-client')
const DEFAULT_RULES_DOC = require('../../data/event-rules-default.json')

const TEAM_KEYS = {
  ORDER: 'TEAM-100',
  CHAOS: 'TEAM-200',
  100: 'TEAM-100',
  200: 'TEAM-200',
}

const RULE_TYPES = ['dragon_soul', 'solo_kill', 'death']
const RULE_TYPE_LABELS = {
  dragon_soul: '听牌龙提醒',
  solo_kill: '被单杀安抚',
  death: '关注玩家阵亡',
}
const ACTION_TYPES = ['notice', 'chat', 'question', 'mark']
const POSITIONS = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY']
const POSITION_ALIASES = { TOP: 'TOP', JUNGLE: 'JUNGLE', MID: 'MIDDLE', MIDDLE: 'MIDDLE', BOT: 'BOTTOM', BOTTOM: 'BOTTOM', ADC: 'BOTTOM', SUP: 'UTILITY', UTILITY: 'UTILITY', SUPPORT: 'UTILITY' }
const POSITION_LABELS = { TOP: '上路', JUNGLE: '打野', MIDDLE: '中路', BOTTOM: '下路', UTILITY: '辅助' }
const TEAM_SCOPES = ['enemy', 'ally', 'both']
const VICTIM_TEAM_SCOPES = ['ally', 'enemy', 'any']
const MAX_RULES = 30
const MAX_ACTIONS = 6
const MAX_IDS = 40
const MAX_CHAMPIONS = 60

const DEFAULT_TEXTS = {
  dragon_soul: '注意：下一条是{teamLabel}听牌龙，{seconds} 秒后刷新',
  solo_kill: '稳住，别急',
  death: '{name}（{champion}）阵亡了',
}

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function normText(value) {
  return String(value == null ? '' : value).normalize('NFKC').trim().toLowerCase()
}

function clampInt(value, fallback, min, max) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

function normalizePosition(value) {
  const raw = String(value == null ? '' : value).trim().toUpperCase()
  if (!raw) return ''
  return POSITION_ALIASES[raw] || (POSITIONS.includes(raw) ? raw : '')
}

function cleanText(value, max = 200) {
  const text = String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()
  return text.length > max ? text.slice(0, max) : text
}

function normalizeTarget(raw) {
  const src = isPlainObject(raw) ? raw : {}
  const ids = []
  for (const value of Array.isArray(src.ids) ? src.ids : []) {
    const item = cleanText(value, 80)
    if (item && !ids.includes(item)) ids.push(item)
    if (ids.length >= MAX_IDS) break
  }
  const championIds = []
  for (const value of Array.isArray(src.championIds) ? src.championIds : []) {
    const id = clampInt(value, 0, 0, 99999)
    if (id > 0 && !championIds.includes(id)) championIds.push(id)
    if (championIds.length >= MAX_CHAMPIONS) break
  }
  return {
    self: !!src.self,
    party: !!src.party,
    friends: !!src.friends,
    ids,
    championIds,
  }
}

function normalizeParams(type, raw) {
  const src = isPlainObject(raw) ? raw : {}
  if (type === 'dragon_soul') {
    return {
      team: TEAM_SCOPES.includes(src.team) ? src.team : 'enemy',
      threshold: clampInt(src.threshold, 2, 1, 4),
      soulCount: clampInt(src.soulCount, 4, 2, 5),
      leadSeconds: clampInt(src.leadSeconds, 10, 0, 120),
      respawnSeconds: clampInt(src.respawnSeconds, 300, 60, 900),
      firstSpawnSeconds: clampInt(src.firstSpawnSeconds, 300, 0, 900),
      text: cleanText(src.text == null ? DEFAULT_TEXTS.dragon_soul : src.text) || DEFAULT_TEXTS.dragon_soul,
    }
  }
  if (type === 'solo_kill') {
    const position = normalizePosition(src.position)
    return {
      team: VICTIM_TEAM_SCOPES.includes(src.team) ? src.team : 'ally',
      position: POSITIONS.includes(position) ? position : '',
      soloOnly: src.soloOnly == null ? true : !!src.soloOnly,
      text: cleanText(src.text == null ? DEFAULT_TEXTS.solo_kill : src.text) || DEFAULT_TEXTS.solo_kill,
    }
  }
  if (type === 'death') {
    return {
      target: normalizeTarget(src.target),
      text: cleanText(src.text == null ? DEFAULT_TEXTS.death : src.text) || DEFAULT_TEXTS.death,
    }
  }
  return {}
}

function normalizeActions(raw) {
  const list = Array.isArray(raw) ? raw : []
  const out = []
  const seen = new Set()
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue
    const type = String(entry.type || '').trim()
    if (!ACTION_TYPES.includes(type)) continue
    const action = { type }
    if (type === 'notice' || type === 'chat') {
      const text = cleanText(entry.text)
      if (text) action.text = text
    }
    if (type === 'chat' || type === 'question') {
      action.channel = entry.channel === 'all' ? 'all' : 'team'
    }
    const key = `${action.type}|${action.channel || ''}|${action.text || ''}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(action)
    if (out.length >= MAX_ACTIONS) break
  }
  if (!out.length) out.push({ type: 'notice' })
  return out
}

function normalizeRule(raw, index = 0) {
  if (!isPlainObject(raw)) return null
  const type = String(raw.type || '').trim()
  if (!RULE_TYPES.includes(type)) return null
  const id = cleanText(raw.id, 40).replace(/[^\w.-]/g, '-') || `rule-${index + 1}`
  return {
    id,
    name: cleanText(raw.name, 60) || RULE_TYPE_LABELS[type] || type,
    type,
    enabled: raw.enabled !== false,
    params: normalizeParams(type, raw.params),
    actions: normalizeActions(raw.actions),
  }
}

function defaultRules() {
  return (Array.isArray(DEFAULT_RULES_DOC.rules) ? DEFAULT_RULES_DOC.rules : [])
    .map((rule, index) => normalizeRule(rule, index))
    .filter(Boolean)
}

function normalizeEventRules(input) {
  if (!isPlainObject(input)) {
    return { enabled: !!DEFAULT_RULES_DOC.enabled, rules: defaultRules() }
  }
  const rules = []
  const usedIds = new Set()
  const rawList = Array.isArray(input.rules) ? input.rules : defaultRules()
  for (let index = 0; index < rawList.length && rules.length < MAX_RULES; index += 1) {
    const rule = normalizeRule(rawList[index], index)
    if (!rule) continue
    let id = rule.id
    let suffix = 2
    while (usedIds.has(id)) {
      id = `${rule.id}-${suffix}`
      suffix += 1
    }
    usedIds.add(id)
    rules.push({ ...rule, id })
  }
  return { enabled: !!input.enabled, rules }
}

function createDefaultRule(type, index = 0) {
  const templates = defaultRules()
  const base = templates.find((rule) => rule.type === type) || null
  if (base) {
    const copy = JSON.parse(JSON.stringify(base))
    copy.id = `${copy.id || type}-${index + 1}`
    return normalizeRule(copy, index)
  }
  const fallback = { id: `${type}-${index + 1}`, type, name: RULE_TYPE_LABELS[type] || type, enabled: true }
  return normalizeRule(fallback, index)
}

function renderTemplate(template, vars) {
  return String(template == null ? '' : template)
    .replace(/\{(\w+)\}/g, (_match, key) => {
      const value = vars && vars[key]
      return value == null ? '' : String(value)
    })
    .trim()
}

function teamOpposite(teamKey) {
  if (teamKey === 'TEAM-100') return 'TEAM-200'
  if (teamKey === 'TEAM-200') return 'TEAM-100'
  return ''
}

function playerKeyOf(player) {
  if (player.puuid) return `puuid:${player.puuid}`
  const first = player.names && player.names[0]
  return first ? `name:${first}` : ''
}

function extractSnapshot(raw, options = {}) {
  const data = raw && typeof raw === 'object' ? raw : null
  if (!data) return null
  const catalog = options.catalog || loadLiveCatalog()
  const gameData = data.gameData || {}
  const players = []
  const rawPlayers = Array.isArray(data.allPlayers) ? data.allPlayers : []
  for (let index = 0; index < rawPlayers.length; index += 1) {
    const rawPlayer = rawPlayers[index]
    if (!rawPlayer) continue
    let champion = null
    try {
      champion = resolveChampion(catalog, [rawPlayer.rawChampionName, rawPlayer.championName])
    } catch {
      champion = null
    }
    const teamKey = TEAM_KEYS[String(rawPlayer.team == null ? '' : rawPlayer.team).toUpperCase()] || ''
    const names = [rawPlayer.riotId, rawPlayer.riotIdGameName, rawPlayer.summonerName, rawPlayer.championName]
      .map(normText)
      .filter(Boolean)
    const displayName = String(
      rawPlayer.riotId || rawPlayer.riotIdGameName || rawPlayer.summonerName || (champion && champion.name) || `玩家 ${index + 1}`
    )
    const player = {
      key: '',
      puuid: String(rawPlayer.puuid || ''),
      names,
      displayName,
      championId: champion ? champion.id : 0,
      championName: (champion && champion.name) || String(rawPlayer.championName || ''),
      teamKey,
      position: normalizePosition(rawPlayer.position),
      alive: rawPlayer.isDead !== true,
      respawnTimer: Math.max(0, Number(rawPlayer.respawnTimer) || 0),
      level: Number(rawPlayer.level) || 0,
      isSelf: false,
    }
    player.key = playerKeyOf(player) || `index:${index}`
    players.push(player)
  }
  const events = []
  const rawEvents = Array.isArray(data.events && data.events.events) ? data.events.events : []
  for (let index = 0; index < rawEvents.length; index += 1) {
    const ev = rawEvents[index]
    if (!ev || !ev.EventName) continue
    events.push({
      index,
      id: ev.EventID != null ? String(ev.EventID) : `idx:${index}`,
      name: String(ev.EventName),
      time: Number(ev.EventTime) || 0,
      killerName: String(ev.KillerName || ''),
      victimName: String(ev.VictimName || ''),
      assists: Array.isArray(ev.Assisters) ? ev.Assisters.map((name) => String(name || '')) : [],
      dragonType: String(ev.DragonType || ''),
      killStreak: Number(ev.KillStreak) || 0,
      stolen: ev.Stolen === true || String(ev.Stolen).toLowerCase() === 'true',
      acingTeam: String(ev.AcingTeam || ''),
    })
  }
  events.sort((a, b) => a.time - b.time || (a.index - b.index))
  return {
    time: Number(gameData.gameTime) || 0,
    mapName: String(gameData.mapName || ''),
    mode: String(gameData.gameMode || ''),
    players,
    events,
  }
}

function createEventRuleEngine(options = {}) {
  const catalog = options.catalog || null

  function freshState() {
    return {
      initialized: false,
      mapName: '',
      gameTime: -1,
      processed: new Set(),
      warned: new Set(),
      prevAlive: new Map(),
      marked: new Set(),
      watched: [],
      dragons: { counts: {}, lastKillTime: null, lastKillType: '' },
    }
  }

  let state = freshState()

  function reset() {
    state = freshState()
  }

  function getWatched() {
    return state.watched.map((row) => ({ ...row }))
  }

  function getState() {
    return {
      gameTime: state.gameTime > 0 ? state.gameTime : 0,
      mapName: state.mapName || '',
      dragons: {
        counts: { ...state.dragons.counts },
        lastKillTime: state.dragons.lastKillTime,
        lastKillType: state.dragons.lastKillType,
      },
      watched: getWatched(),
    }
  }

  function update(raw, context = {}) {
    const snapshot = extractSnapshot(raw, { catalog: catalog || undefined })
    if (!snapshot) return { snapshot: null, gameTime: 0, hits: [], watched: getWatched(), dragons: state.dragons }

    // 新的一局：时间倒退或地图切换时清空状态
    if (state.initialized && (snapshot.time + 5 < state.gameTime || (snapshot.mapName && state.mapName && snapshot.mapName !== state.mapName))) {
      state = freshState()
    }
    if (!state.initialized) {
      state.mapName = snapshot.mapName
    }
    state.gameTime = snapshot.time

    const selfPuuid = context.selfPuuid ? String(context.selfPuuid) : ''
    const activeNames = Array.isArray(context.selfNames) ? context.selfNames.map(normText).filter(Boolean) : []
    for (const player of snapshot.players) {
      if (selfPuuid && player.puuid && player.puuid === selfPuuid) player.isSelf = true
      else if (!selfPuuid && activeNames.length && player.names.some((name) => activeNames.includes(name))) player.isSelf = true
    }
    const selfPlayer = snapshot.players.find((player) => player.isSelf) || null
    const allyTeamKey = (context.allyTeamKey && TEAM_KEYS[String(context.allyTeamKey).toUpperCase()]) || (selfPlayer && selfPlayer.teamKey) || ''
    const enemyTeamKey = teamOpposite(allyTeamKey)

    const partySet = new Set((Array.isArray(context.partyPuuids) ? context.partyPuuids : []).map(String).filter(Boolean))
    const friendSet = new Set((Array.isArray(context.friendPuuids) ? context.friendPuuids : []).map(String).filter(Boolean))

    const nameIndex = new Map()
    for (const player of snapshot.players) {
      for (const name of player.names) {
        if (!nameIndex.has(name)) nameIndex.set(name, player)
      }
    }
    const lookupPlayer = (rawName) => {
      const key = normText(rawName)
      if (!key) return null
      if (nameIndex.has(key)) return nameIndex.get(key)
      if (key.includes('#')) {
        const base = key.slice(0, key.lastIndexOf('#'))
        if (nameIndex.has(base)) return nameIndex.get(base)
      }
      return null
    }

    const cfgInput = context.rules
    const rulesEnabled = context.enabled !== false
    const rawRules = Array.isArray(cfgInput) ? cfgInput : (isPlainObject(cfgInput) ? cfgInput.rules : [])
    const rules = (Array.isArray(rawRules) ? rawRules : [])
      .map((rule, index) => normalizeRule(rule, index))
      .filter((rule) => rule && rule.enabled)

    const ctx = { selfPuuid, allyTeamKey, enemyTeamKey, partySet, friendSet }

    // 真实事件只会出现一次；首帧只做种子，避免把开局前/刚进对局时已经发生的事件当成新事件触发。
    const isFirst = !state.initialized
    const newEvents = []
    for (const ev of snapshot.events) {
      if (state.processed.has(ev.id)) continue
      state.processed.add(ev.id)
      if (!isFirst) newEvents.push(ev)
    }
    const newEventsById = new Map(newEvents.map((ev) => [ev.id, ev]))

    // 龙击杀统计：每次全量扫描（事件数量小），保证断线重连后也不会漏计
    const counts = {}
    let lastKillTime = null
    let lastKillType = ''
    for (const ev of snapshot.events) {
      if (ev.name !== 'DragonKill') continue
      const killer = lookupPlayer(ev.killerName)
      const teamKey = killer && killer.teamKey
      if (teamKey) {
        const isElder = ev.dragonType.toLowerCase() === 'elder'
        if (!isElder) counts[teamKey] = (counts[teamKey] || 0) + 1
      }
      if (lastKillTime == null || ev.time >= lastKillTime) {
        lastKillTime = ev.time
        lastKillType = ev.dragonType
      }
    }
    state.dragons = { counts, lastKillTime, lastKillType }

    // 存活状态变化（首帧只记录基准，不触发）
    const deathTransitions = []
    const aliveNow = new Map()
    for (const player of snapshot.players) {
      aliveNow.set(player.key, player.alive)
      const prev = state.prevAlive.get(player.key)
      if (!isFirst && prev === true && player.alive === false) {
        deathTransitions.push(player)
      }
    }
    state.prevAlive = aliveNow

    const hits = []
    if (rules.length && rulesEnabled) {
      for (const rule of rules) {
        if (rule.type === 'dragon_soul') {
          evaluateDragon(rule, snapshot, ctx, hits)
        } else if (rule.type === 'solo_kill') {
          evaluateSoloKill(rule, snapshot, ctx, newEventsById, lookupPlayer, hits)
        } else if (rule.type === 'death') {
          evaluateDeath(rule, snapshot, ctx, deathTransitions, hits)
        }
      }
    }
    state.initialized = true

    // 更新「关注玩家」存活状态：命中的死亡规则目标 + 被 mark 动作标记过的玩家
    const watched = []
    const enabledDeathRules = rules.filter((rule) => rule.type === 'death')
    for (const player of snapshot.players) {
      const matchedRules = enabledDeathRules
        .filter((rule) => matchesTarget(player, rule.params.target, ctx))
        .map((rule) => rule.id)
      const marked = state.marked.has(player.key)
      if (!matchedRules.length && !marked) continue
      watched.push({
        puuid: player.puuid,
        name: player.displayName,
        championId: player.championId,
        championName: player.championName,
        teamKey: player.teamKey,
        position: player.position,
        isSelf: player.isSelf,
        alive: player.alive,
        respawnTimer: player.alive ? 0 : Math.max(0, Math.ceil(player.respawnTimer)),
        ruleIds: matchedRules,
      })
    }
    state.watched = watched

    return {
      snapshot: { time: snapshot.time, mapName: snapshot.mapName, mode: snapshot.mode },
      gameTime: snapshot.time,
      hits,
      watched: getWatched(),
      dragons: { counts: { ...counts }, lastKillTime, lastKillType },
    }
  }

  function matchesTarget(player, target, ctx) {
    if (!target) return false
    if (target.self && player.isSelf) return true
    if (target.party && player.puuid && ctx.partySet.has(player.puuid)) return true
    if (target.friends && player.puuid && ctx.friendSet.has(player.puuid)) return true
    if (target.ids.length) {
      for (const id of target.ids) {
        const key = normText(id)
        if (!key) continue
        if (player.puuid && key === normText(player.puuid)) return true
        if (player.names.includes(key)) return true
      }
    }
    if (target.championIds.length && player.championId && target.championIds.includes(player.championId)) return true
    return false
  }

  function pushHit(rule, { key, snapshot, vars, fallbackText, player }, hits) {
    if (state.warned.has(key)) return
    state.warned.add(key)
    const baseText = renderTemplate(rule.params.text, vars) || fallbackText || ''
    const actions = []
    for (const action of rule.actions) {
      if (action.type === 'mark') {
        if (player && player.key) state.marked.add(player.key)
        actions.push({ type: 'mark' })
        continue
      }
      if (action.type === 'notice') {
        const text = renderTemplate(action.text || rule.params.text, vars) || baseText
        if (text) actions.push({ type: 'notice', text })
        continue
      }
      if (action.type === 'chat') {
        const text = renderTemplate(action.text || rule.params.text || baseText, vars)
        if (text) actions.push({ type: 'chat', text, channel: action.channel === 'all' ? 'all' : 'team' })
        continue
      }
      if (action.type === 'question') {
        actions.push({ type: 'question', text: '?', channel: action.channel === 'all' ? 'all' : 'team' })
      }
    }
    hits.push({
      ruleId: rule.id,
      ruleName: rule.name,
      type: rule.type,
      key,
      gameTime: snapshot.time,
      text: baseText,
      actions,
      player: player
        ? {
            puuid: player.puuid,
            name: player.displayName,
            championId: player.championId,
            championName: player.championName,
            alive: player.alive,
            respawnTimer: Math.max(0, Math.ceil(player.respawnTimer || 0)),
          }
        : null,
    })
  }

  function evaluateDragon(rule, snapshot, ctx, hits) {
    const params = rule.params
    const targets = []
    if ((params.team === 'enemy' || params.team === 'both') && ctx.enemyTeamKey) targets.push({ teamKey: ctx.enemyTeamKey, label: '敌方' })
    if ((params.team === 'ally' || params.team === 'both') && ctx.allyTeamKey) targets.push({ teamKey: ctx.allyTeamKey, label: '我方' })
    if (!targets.length) return
    const lastKillTime = state.dragons.lastKillTime
    const nextSpawnAt = lastKillTime != null ? lastKillTime + params.respawnSeconds : params.firstSpawnSeconds
    if (!(nextSpawnAt > 0)) return
    const remaining = nextSpawnAt - snapshot.time
    if (remaining > params.leadSeconds || remaining < -2) return
    for (const target of targets) {
      const count = state.dragons.counts[target.teamKey] || 0
      if (count < params.threshold || count >= params.soulCount) continue
      const key = `${rule.id}|dragon|${target.teamKey}|${nextSpawnAt}`
      if (state.warned.has(key)) continue
      const vars = {
        teamLabel: target.label,
        seconds: Math.max(0, Math.ceil(remaining)),
        threshold: params.threshold,
        enemyDragons: state.dragons.counts[ctx.enemyTeamKey] || 0,
        allyDragons: state.dragons.counts[ctx.allyTeamKey] || 0,
      }
      pushHit(rule, {
        key,
        snapshot,
        vars,
        fallbackText: `下一条是${target.label}听牌龙`,
      }, hits)
    }
  }

  function evaluateSoloKill(rule, snapshot, ctx, newEventsById, lookupPlayer, hits) {
    const params = rule.params
    for (const ev of newEventsById.values()) {
      if (ev.name !== 'ChampionKill') continue
      const victim = lookupPlayer(ev.victimName)
      const killer = lookupPlayer(ev.killerName)
      if (!victim || !killer) continue
      if (!killer.teamKey || killer.teamKey === victim.teamKey) continue
      if (params.soloOnly && ev.assists.length > 0) continue
      if (params.team === 'ally' && victim.teamKey !== ctx.allyTeamKey) continue
      if (params.team === 'enemy' && victim.teamKey !== ctx.enemyTeamKey) continue
      if (params.position && victim.position !== params.position) continue
      const key = `${rule.id}|solo|${ev.id}`
      if (state.warned.has(key)) continue
      const vars = {
        name: victim.displayName,
        victim: victim.championName || victim.displayName,
        killer: killer.championName || killer.displayName,
        position: POSITION_LABELS[victim.position] || victim.position || '',
      }
      pushHit(rule, { key, snapshot, vars, fallbackText: params.text, player: victim }, hits)
    }
  }

  function evaluateDeath(rule, snapshot, ctx, deathTransitions, hits) {
    const params = rule.params
    for (const victim of deathTransitions) {
      if (!matchesTarget(victim, params.target, ctx)) continue
      const key = `${rule.id}|death|${victim.key}|${Math.round(snapshot.time)}`
      if (state.warned.has(key)) continue
      const vars = {
        name: victim.displayName,
        champion: victim.championName || victim.displayName,
        respawn: Math.max(0, Math.ceil(victim.respawnTimer || 0)),
        position: POSITION_LABELS[victim.position] || victim.position || '',
      }
      pushHit(rule, { key, snapshot, vars, fallbackText: params.text, player: victim }, hits)
    }
  }

  return { update, reset, getWatched, getState }
}

module.exports = {
  RULE_TYPES,
  RULE_TYPE_LABELS,
  ACTION_TYPES,
  POSITIONS,
  POSITION_LABELS,
  DEFAULT_TEXTS,
  normalizeEventRules,
  normalizeRule,
  normalizeActions,
  normalizeParams,
  normalizeTarget,
  createDefaultRule,
  defaultRules,
  renderTemplate,
  extractSnapshot,
  createEventRuleEngine,
}
