'use strict'

// 组装预设脚本与界面共用的阵容 / 队伍 / 开黑分组结构（对齐 Akari helpers.ts 与 state）。
// 纯函数模块：不直接访问 LCU / 文件系统，方便单元测试与缓存。

const POSITION_NAMES = {
  TOP: '上路',
  JUNGLE: '打野',
  MIDDLE: '中路',
  BOTTOM: '下路',
  UTILITY: '辅助',
}

const POSITION_ALIASES = {
  TOP: 'TOP',
  JUNGLE: 'JUNGLE',
  MIDDLE: 'MIDDLE',
  MID: 'MIDDLE',
  BOTTOM: 'BOTTOM',
  BOT: 'BOTTOM',
  ADC: 'BOTTOM',
  UTILITY: 'UTILITY',
  SUPPORT: 'UTILITY',
}

function normalizePosition(value) {
  const raw = String(value || '').trim().toUpperCase()
  return POSITION_ALIASES[raw] || null
}

function positionName(pos) {
  const key = String(pos || '').toUpperCase()
  return POSITION_NAMES[key] || (pos ? String(pos) : '位置未知')
}

function normalizeGameflowPhase(raw) {
  const phase = String(raw == null ? '' : raw).replace(/"/g, '').trim().toLowerCase()
  if (!phase) return 'other'
  if (['champ-select', 'champselect', 'champion-select', 'championselect'].includes(phase)) return 'champ-select'
  if (['lobby', 'customgame', 'custom-game'].includes(phase)) return 'lobby'
  if (['in-game', 'ingame', 'inprogress', 'in-progress', 'reconnect'].includes(phase)) return 'in-game'
  return 'other'
}

function canSendForPhase(gamePhase, nativeAvailable) {
  if (gamePhase === 'lobby' || gamePhase === 'champ-select') return true
  if (gamePhase === 'in-game') return !!nativeAvailable
  return false
}

function teamVisuals(teamIdentifier) {
  if (teamIdentifier === 'TEAM-100') return { secondaryLabel: '蓝方', indicatorColor: '#56a0f6' }
  if (teamIdentifier === 'TEAM-200') return { secondaryLabel: '红方', indicatorColor: '#ec5a60' }
  return { secondaryLabel: teamIdentifier, indicatorColor: '#8c8c96' }
}

function defaultNameFor(puuid, raw = {}) {
  const cached = raw && raw.nameInfo
  const gameName = (cached && cached.gameName) || raw.gameName || (raw.playerName ? String(raw.playerName).split('#')[0] : '') || puuid.slice(0, 6)
  const tagFromName = raw.playerName && String(raw.playerName).includes('#') ? String(raw.playerName).split('#').slice(1).join('#') : ''
  const tagLine = (cached && cached.tagLine) || raw.tagLine || tagFromName || ''
  return { gameName: String(gameName), tagLine: String(tagLine || '') }
}

function toPlayer(raw, namesByPuuid, spellsByPuuid, extra = {}) {
  const puuid = String(raw.puuid || '')
  const info = namesByPuuid[puuid] || null
  const { gameName, tagLine } = defaultNameFor(puuid, { ...raw, nameInfo: info })
  const championId = Number(extra.championId != null ? extra.championId : (raw.championId || raw.revealedChampionId || raw.pickIntentId)) || 0
  const position = normalizePosition(extra.position != null ? extra.position : (raw.assignedPosition || raw.position))
  const spells = Array.isArray(raw.spells)
    ? raw.spells.map(Number).filter((n) => n > 0)
    : (Array.isArray(spellsByPuuid[puuid]) ? spellsByPuuid[puuid] : [])
  return {
    puuid,
    isSelf: !!raw.isSelf,
    gameName,
    tagLine,
    profileIconId: Number((info && info.profileIconId) || raw.profileIconId) || 0,
    championId,
    position,
    spells,
    premadeGroup: undefined,
    analysis: null,
  }
}

/**
 * 从客户端选人 / 局内面板 / 房间状态构建标准 teams。
 */
function buildTeamsFromSources({
  phase,
  champSelect = null,
  inGamePanel = null,
  lobby = null,
  selfPuuid = '',
  namesByPuuid = {},
  spellsByPuuid = {},
  partyState = null,
  extraPartyByPuuid = null,
} = {}) {
  let allyRaw = []
  let enemyRaw = []
  let allyTeamId = 'TEAM-100'
  let enemyTeamIdLocal = 'TEAM-200'
  let isLobbyRoster = false

  if (champSelect && champSelect.active && (champSelect.myTeam?.length || champSelect.theirTeam?.length)) {
    const isRed = champSelect.side === 'red'
    allyTeamId = isRed ? 'TEAM-200' : 'TEAM-100'
    enemyTeamIdLocal = isRed ? 'TEAM-100' : 'TEAM-200'
    allyRaw = (champSelect.myTeam || []).map((m) => toPlayer(m, namesByPuuid, spellsByPuuid, {
      championId: Number(m.revealedChampionId || m.championId || m.pickIntentId) || 0,
      position: m.assignedPosition,
    }))
    enemyRaw = (champSelect.theirTeam || []).map((m) => toPlayer(m, namesByPuuid, spellsByPuuid, {
      championId: Number(m.championId || m.revealedChampionId || m.pickIntentId) || 0,
      position: m.assignedPosition,
    }))
  } else if (inGamePanel && inGamePanel.stage === 'in-game' && (inGamePanel.myTeam?.length || inGamePanel.theirTeam?.length)) {
    const isRed = inGamePanel.side === 'red'
    allyTeamId = isRed ? 'TEAM-200' : 'TEAM-100'
    enemyTeamIdLocal = isRed ? 'TEAM-100' : 'TEAM-200'
    allyRaw = (inGamePanel.myTeam || []).map((m) => toPlayer(m, namesByPuuid, spellsByPuuid, {
      championId: Number(m.championId) || 0,
      position: m.assignedPosition,
    }))
    enemyRaw = (inGamePanel.theirTeam || []).map((m) => toPlayer(m, namesByPuuid, spellsByPuuid, {
      championId: Number(m.championId) || 0,
      position: m.assignedPosition,
    }))
  } else if (lobby && Array.isArray(lobby.members) && lobby.members.length) {
    isLobbyRoster = true
    allyRaw = lobby.members.map((m) => toPlayer(m, namesByPuuid, spellsByPuuid, { championId: 0 }))
  }

  const selfTeamId = (() => {
    if (selfPuuid && allyRaw.some((p) => p.puuid === selfPuuid)) return allyTeamId
    if (selfPuuid && enemyRaw.some((p) => p.puuid === selfPuuid)) return enemyTeamIdLocal
    return allyTeamId
  })()
  const enemyTeamId = enemyTeamIdLocal || (allyTeamId === 'TEAM-100' ? 'TEAM-200' : 'TEAM-100')

  const rawTeams = []
  if (allyRaw.length) {
    const primaryLabel = selfTeamId === allyTeamId ? '我方' : '敌方'
    rawTeams.push({
      teamIdentifier: allyTeamId,
      primaryLabel,
      ...teamVisuals(allyTeamId),
      players: allyRaw,
    })
  }
  if (enemyRaw.length) {
    const primaryLabel = selfTeamId === enemyTeamId ? '我方' : '敌方'
    rawTeams.push({
      teamIdentifier: enemyTeamId,
      primaryLabel,
      ...teamVisuals(enemyTeamId),
      players: enemyRaw,
    })
  }
  // 自己所在队排在前面（Akari compareTeamIdentifiers）
  rawTeams.sort((a, b) => {
    if (a.teamIdentifier === selfTeamId) return -1
    if (b.teamIdentifier === selfTeamId) return 1
    return a.teamIdentifier.localeCompare(b.teamIdentifier)
  })

  // 组队分组：大小 >= 2 的组分配全局唯一的数字 premadeGroup（1, 2, ...），单人不设置。
  const partyAlly = (partyState && partyState.ally) || {}
  const partyEnemy = (partyState && partyState.enemy) || {}
  const extraParty = extraPartyByPuuid || {}
  const groupNumByKey = new Map()
  let nextGroupNum = 1
  for (const team of rawTeams) {
    for (const p of team.players) {
      const info = extraParty[p.puuid] || partyAlly[p.puuid] || partyEnemy[p.puuid]
      const id = info && (typeof info === 'object' ? info.id : info)
      const size = info && typeof info === 'object' ? Number(info.size) : 0
      const isGrouped = isLobbyRoster
        ? false
        : id != null && id !== '' && (size === 0 || size >= 2)
      if (!isGrouped) {
        p.premadeGroup = undefined
        continue
      }
      const key = `${team.teamIdentifier}:${id}`
      if (!groupNumByKey.has(key)) groupNumByKey.set(key, nextGroupNum++)
      p.premadeGroup = groupNumByKey.get(key)
    }
  }
  if (isLobbyRoster && rawTeams[0]) {
    // 房间阶段：普通组队房间（非自定义多队伍混战）里同房间成员视为一个小队（>=2 人时）
    const members = rawTeams[0].players
    const queueId = Number(lobby.queueId || (lobby.gameConfig && lobby.gameConfig.queueId)) || 0
    const isCustom = !!(lobby.isCustom || lobby.gameConfig?.isCustom || queueId === 0 && lobby.members.length > 5)
    if (!isCustom && members.length >= 2) {
      for (const p of members) p.premadeGroup = 1
    }
  }

  for (const team of rawTeams) {
    team.label = `${team.primaryLabel} · ${team.teamIdentifier}`
  }

  const teams = rawTeams.filter((t) => t.players.length > 0)
  const rosterKey = `${phase}|${teams.map((t) => `${t.teamIdentifier}:${t.players.map((p) => p.puuid).join(',')}`).join('|')}`
  const resolvedSelfPuuid = selfPuuid || (teams.flatMap((t) => t.players).find((p) => p.isSelf)?.puuid || '')
  return { teams, selfPuuid: resolvedSelfPuuid, rosterKey }
}

function listAllPlayers(teams) {
  return (teams || []).flatMap((t) => t.players || [])
}

function listPremadeGroupIndices(teams) {
  const out = []
  for (const team of teams || []) {
    const counts = new Map()
    for (const p of team.players || []) {
      if (p.premadeGroup == null) continue
      counts.set(p.premadeGroup, (counts.get(p.premadeGroup) || 0) + 1)
    }
    for (const [idx, count] of [...counts.entries()].sort((a, b) => a[0] - b[0])) {
      if (count >= 2 && !out.includes(idx)) out.push(idx)
    }
  }
  return out.sort((a, b) => a - b)
}

function defaultJunglePuuids(teams) {
  return listAllPlayers(teams)
    .filter((p) => p.position === 'JUNGLE' || (Array.isArray(p.spells) && p.spells.includes(11)))
    .map((p) => p.puuid)
}

function effectiveSelection(selection, teams, rosterKey) {
  const sel = selection || {}
  const sameRoster = !!rosterKey && sel.rosterKey === rosterKey
  const allPuuids = listAllPlayers(teams).map((p) => p.puuid)
  const availablePuuids = new Set(allPuuids)
  const allGroupIndices = listPremadeGroupIndices(teams)
  const availableGroups = new Set(allGroupIndices)

  const ratingPuuids = sameRoster && Array.isArray(sel.ratingPuuids)
    ? sel.ratingPuuids.filter((id) => availablePuuids.has(id))
    : allPuuids
  const junglePuuids = sameRoster && Array.isArray(sel.junglePuuids)
    ? sel.junglePuuids.filter((id) => availablePuuids.has(id))
    : defaultJunglePuuids(teams)
  const premadeIndices = sameRoster && Array.isArray(sel.premadeIndices)
    ? sel.premadeIndices.filter((idx) => availableGroups.has(Number(idx)))
    : allGroupIndices

  return { ratingPuuids, junglePuuids, premadeIndices }
}

module.exports = {
  POSITION_NAMES,
  normalizePosition,
  positionName,
  normalizeGameflowPhase,
  canSendForPhase,
  buildTeamsFromSources,
  effectiveSelection,
  defaultJunglePuuids,
  listAllPlayers,
  listPremadeGroupIndices,
}
