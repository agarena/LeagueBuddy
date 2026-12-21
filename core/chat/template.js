'use strict'

const MAX_RENDERED_LENGTH = 200

const TEMPLATE_VARIABLES = Object.freeze([
  { key: 'time', label: '当前时间', group: '时间', example: '21:35' },
  { key: 'date', label: '今天日期', group: '时间', example: '2026-12-21' },
  { key: 'weekday', label: '星期几', group: '时间', example: '星期一' },
  { key: 'datetime', label: '日期+时间', group: '时间', example: '2026-12-21 21:35' },
  { key: 'summoner', label: '召唤师名称', group: '玩家', example: '剑吼西风' },
  { key: 'tag', label: '名字后缀', group: '玩家', example: '76566' },
  { key: 'summonerFull', label: '完整 ID', group: '玩家', example: '剑吼西风#76566' },
  { key: 'summonerLevel', label: '账号等级', group: '玩家', example: '532' },
  { key: 'champion', label: '当前英雄', group: '对局', example: '阿狸' },
  { key: 'myChampion', label: '当前英雄（同 champion）', group: '对局', example: '阿狸' },
  { key: 'role', label: '当前分路', group: '对局', example: '中路' },
  { key: 'side', label: '蓝/红方', group: '对局', example: '蓝色方' },
  { key: 'queue', label: '游戏模式', group: '对局', example: '单双排位' },
  { key: 'phase', label: '当前阶段', group: '对局', example: '对局中' },
  { key: 'timeLeft', label: '选人剩余秒数', group: '对局', example: '32' },
  { key: 'allies', label: '我方英雄（除自己）', group: '对局', example: '永恩、赫卡里姆' },
  { key: 'enemies', label: '敌方英雄', group: '对局', example: '德莱文、锤石' },
  { key: 'gameTime', label: '本局游戏时间', group: '局内', example: '12:35' },
  { key: 'level', label: '英雄等级', group: '局内', example: '8' },
  { key: 'kills', label: '击杀', group: '局内', example: '3' },
  { key: 'deaths', label: '死亡', group: '局内', example: '2' },
  { key: 'assists', label: '助攻', group: '局内', example: '5' },
  { key: 'kda', label: 'KDA 比值', group: '局内', example: '4.00' },
  { key: 'cs', label: '补刀数', group: '局内', example: '120' },
  { key: 'csPerMin', label: '每分钟补刀', group: '局内', example: '8.1' },
  { key: 'gold', label: '当前金币', group: '局内', example: '1350' },
  { key: 'gameMode', label: '模式', group: '局内', example: '经典模式' },
  { key: 'map', label: '地图', group: '局内', example: '召唤师峡谷' },
])

const PHASE_LABELS = Object.freeze({
  None: '未连接',
  Lobby: '大厅',
  Matchmaking: '匹配中',
  ReadyCheck: '等待接受',
  ChampSelect: '英雄选择',
  GameStart: '进入对局',
  InProgress: '对局中',
  Reconnect: '重新连接',
  WaitingForStats: '结算中',
  PreEndOfGame: '结算中',
  EndOfGame: '结算',
})

const QUEUE_NAMES = Object.freeze({
  420: '单双排位',
  440: '灵活组排',
  400: '匹配模式',
  430: '自选模式',
  450: '极地大乱斗',
  490: '快速模式',
  900: '无限乱斗',
  1020: '斗魂竞技场',
  1700: '斗魂竞技场',
  1900: '无限火力',
})

const POSITION_LABELS = Object.freeze({
  TOP: '上路',
  JUNGLE: '打野',
  MIDDLE: '中路',
  MID: '中路',
  BOTTOM: '下路',
  BOT: '下路',
  ADC: '下路',
  UTILITY: '辅助',
  SUPPORT: '辅助',
})

const GAME_MODE_LABELS = Object.freeze({
  CLASSIC: '经典模式',
  ARAM: '极地大乱斗',
  URF: '无限火力',
  CHERRY: '斗魂竞技场',
})

const MAP_LABELS = Object.freeze({
  Map11: '召唤师峡谷',
  Map12: '嚎哭深渊',
  Map30: '斗魂竞技场',
  Map35: '斗魂竞技场',
})

const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']

function pad2(value) {
  return String(Number(value) || 0).padStart(2, '0')
}

function formatTime(date) {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

function formatDate(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0))
  return `${Math.floor(total / 60)}:${pad2(total % 60)}`
}

function labelOf(map, key) {
  return (map && map[key]) || ''
}

function resolveChampion(live, champSelect, names, taunts) {
  const nameMap = (names && names.names) || names || {}
  const reverseNames = new Map()
  const aliasMap = new Map()
  for (const [id, name] of Object.entries(nameMap)) {
    if (name) reverseNames.set(String(name), String(id))
    const entry = taunts && taunts[id]
    if (entry && entry.alias) aliasMap.set(String(entry.alias).toLowerCase(), String(id))
  }
  let championId = 0
  let team = ''
  let position = ''
  if (live && live.activePlayer) {
    const activeName = String(live.activePlayer.summonerName || '')
    const players = Array.isArray(live.allPlayers) ? live.allPlayers : []
    const me = players.find((p) => String(p.summonerName || '') === activeName) || null
    if (me) {
      team = String(me.team || '')
      position = String(me.position || '')
      const raw = String(me.rawChampionName || '')
      const rawTail = raw.split('_').pop()
      if (rawTail && aliasMap.has(rawTail.toLowerCase())) championId = Number(aliasMap.get(rawTail.toLowerCase()))
      if (!championId && me.championName) {
        const byName = reverseNames.get(String(me.championName))
        if (byName) championId = Number(byName)
        else if (aliasMap.has(String(me.championName).toLowerCase())) championId = Number(aliasMap.get(String(me.championName).toLowerCase()))
      }
    }
  }
  if (!championId && champSelect && champSelect.active) {
    const self = (champSelect.myTeam || []).find((m) => m.isSelf)
    if (self) {
      championId = Number(self.championForStats || self.championId || self.pickIntentId) || 0
      team = team || (self.team === 100 ? 'ORDER' : self.team === 200 ? 'CHAOS' : '')
      position = position || String(self.assignedPosition || '')
    }
  }
  return { championId, championName: championId ? (nameMap[String(championId)] || '') : '', team, position }
}

function rosterFromChampSelect(champSelect, nameMap) {
  const allies = []
  const enemies = []
  if (!champSelect || !champSelect.active) return { allies, enemies }
  for (const member of champSelect.myTeam || []) {
    if (member.isSelf) continue
    const id = member.championForStats || member.championId || member.pickIntentId || 0
    if (id && nameMap[String(id)]) allies.push(nameMap[String(id)])
  }
  for (const member of champSelect.theirTeam || []) {
    const id = member.championForStats || member.championId || 0
    if (id && nameMap[String(id)]) enemies.push(nameMap[String(id)])
  }
  return { allies, enemies }
}

function rosterFromLive(live, selfSummonerName, team, taunts, nameMap, names, aliases) {
  const allies = []
  const enemies = []
  const players = live && Array.isArray(live.allPlayers) ? live.allPlayers : []
  const tauntEntries = taunts || {}
  const reverse = new Map()
  for (const [id, name] of Object.entries(nameMap)) if (name) reverse.set(String(name), id)
  for (const player of players) {
    if (String(player.summonerName || '') === String(selfSummonerName || '')) continue
    const rawTail = String(player.rawChampionName || '').split('_').pop().toLowerCase()
    let cid = 0
    if (aliases && aliases[rawTail]) cid = Number(aliases[rawTail])
    if (!cid && tauntEntries) {
      for (const [id, entry] of Object.entries(tauntEntries)) {
        if (entry && entry.alias && String(entry.alias).toLowerCase() === rawTail) { cid = Number(id); break }
      }
    }
    let name = cid ? nameMap[String(cid)] : ''
    if (!name && player.championName) {
      const id = reverse.get(String(player.championName))
      if (id) name = nameMap[id]
      else name = String(player.championName)
    }
    if (!name) continue
    if (String(player.team || '') === String(team || '')) allies.push(name)
    else enemies.push(name)
  }
  return { allies, enemies }
}

function buildTemplateVars({ now = new Date(), summoner = null, phase = '', champSelect = null, gameflow = null, live = null, names = null, taunts = null } = {}) {
  const date = now instanceof Date ? now : new Date(now)
  const nameMap = (names && names.names) || names || {}
  const queueRaw = gameflow && gameflow.gameData && gameflow.gameData.queue
  const queueId = Number((champSelect && champSelect.queueId) || (queueRaw && (queueRaw.id != null ? queueRaw.id : queueRaw.queueId)) || 0) || 0
  const queueName = (queueRaw && queueRaw.name) || labelOf(QUEUE_NAMES, queueId) || ''
  const champ = resolveChampion(live, champSelect, names, taunts)
  const sideBlue = champ.team === 'ORDER' || (champSelect && champSelect.side === 'blue')
  const sideRed = champ.team === 'CHAOS' || (champSelect && champSelect.side === 'red')
  const side = sideBlue ? '蓝色方' : sideRed ? '红色方' : ''
  const role = POSITION_LABELS[String(champ.position || '').toUpperCase()] || (champSelect && champSelect.active
    ? ((champSelect.myTeam || []).find((m) => m.isSelf)?.assignedPositionLabel || '')
    : '')
  const csRoster = rosterFromChampSelect(champSelect, nameMap)
  const liveRoster = live ? rosterFromLive(live, summoner && (summoner.gameName || summoner.displayName), champ.team, taunts, nameMap) : { allies: [], enemies: [] }
  const allies = csRoster.allies.length ? csRoster.allies : liveRoster.allies
  const enemies = csRoster.enemies.length ? csRoster.enemies : liveRoster.enemies

  const displayName = String((summoner && (summoner.gameName || summoner.displayName)) || '')
  const tagLine = String((summoner && summoner.tagLine) || '').replace(/^#/, '')
  const fullId = displayName ? (tagLine ? `${displayName}#${tagLine}` : displayName) : ''

  const timer = champSelect && champSelect.timer
  let timeLeft = ''
  if (timer) {
    const nowMs = date.getTime()
    const drift = timer.internalNowInEpochMs > 0 ? Math.max(0, nowMs - timer.internalNowInEpochMs) : 0
    timeLeft = String(Math.max(0, Math.ceil(((Number(timer.adjustedTimeLeftInPhase) || 0) - drift) / 1000)))
  }

  const activeName = live && live.activePlayer ? String(live.activePlayer.summonerName || '') : ''
  const me = live && Array.isArray(live.allPlayers)
    ? (live.allPlayers.find((p) => String(p.summonerName || '') === activeName) || null)
    : null
  const scores = (me && me.scores) || {}
  const kills = live ? String(Number(scores.kills) || 0) : ''
  const deaths = live ? String(Number(scores.deaths) || 0) : ''
  const assists = live ? String(Number(scores.assists) || 0) : ''
  const gameSeconds = live && live.gameData ? Number(live.gameData.gameTime) || 0 : 0
  const cs = live ? String(Number(scores.creepScore) || 0) : ''
  const kda = live ? ((Number(kills) + Number(assists)) / Math.max(1, Number(deaths))).toFixed(2) : ''
  const csPerMin = live && gameSeconds > 0 ? (Number(cs) / (gameSeconds / 60)).toFixed(1) : ''
  const gold = live && live.activePlayer ? String(Math.round(Number(live.activePlayer.currentGold) || 0)) : ''
  const level = live && live.activePlayer ? String(Number(live.activePlayer.level) || 0) : ''
  const gameModeKey = String((live && live.gameData && live.gameData.gameMode) || '')
  const mapKey = String((live && live.gameData && live.gameData.mapName) || '')

  return {
    time: formatTime(date),
    date: formatDate(date),
    weekday: WEEKDAYS[date.getDay()] || '',
    datetime: `${formatDate(date)} ${formatTime(date)}`,
    summoner: displayName,
    tag: tagLine,
    summonerFull: fullId,
    summonerLevel: String(Number(summoner && summoner.summonerLevel) || ''),
    champion: champ.championName,
    myChampion: champ.championName,
    role,
    side,
    queue: queueName,
    phase: PHASE_LABELS[phase] || String(phase || ''),
    timeLeft,
    allies: allies.join('、'),
    enemies: enemies.join('、'),
    gameTime: live ? formatDuration(gameSeconds) : '',
    level,
    kills,
    deaths,
    assists,
    kda,
    cs,
    csPerMin,
    gold,
    gameMode: labelOf(GAME_MODE_LABELS, gameModeKey) || gameModeKey,
    map: labelOf(MAP_LABELS, mapKey) || mapKey,
  }
}

function renderTemplate(text, vars = {}) {
  return String(text == null ? '' : text).replace(/\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}/g, (whole, key) => {
    if (!Object.prototype.hasOwnProperty.call(vars, key)) return whole
    const value = vars[key]
    return value == null ? '' : String(value)
  })
}

function cleanRenderedText(text) {
  const clean = String(text == null ? '' : text)
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return [...clean].slice(0, MAX_RENDERED_LENGTH).join('')
}

function renderTemplateMessage(text, vars = {}) {
  return cleanRenderedText(renderTemplate(text, vars))
}

function usedVariables(text) {
  const out = []
  String(text == null ? '' : text).replace(/\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}/g, (whole, key) => {
    if (!out.includes(key)) out.push(key)
    return whole
  })
  return out
}

module.exports = {
  MAX_RENDERED_LENGTH,
  TEMPLATE_VARIABLES,
  PHASE_LABELS,
  QUEUE_NAMES,
  buildTemplateVars,
  renderTemplate,
  cleanRenderedText,
  renderTemplateMessage,
  usedVariables,
}
