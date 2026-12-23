'use strict'

const { collectValidGames } = require('../matches/overview')

const POSITION_LABELS = {
  top: '上路',
  jungle: '打野',
  middle: '中路',
  bottom: '下路',
  utility: '辅助',
}

const ROLE_KEY_BY_POSITION = {
  top: 'top',
  jungle: 'jungle',
  middle: 'mid',
  bottom: 'bottom',
  utility: 'utility',
}

function normalizeAssignedPosition(value) {
  const raw = String(value || '').trim().toLowerCase()
  if (raw === 'mid') return 'middle'
  if (raw === 'adc' || raw === 'bot') return 'bottom'
  if (raw === 'support' || raw === 'sup') return 'utility'
  return POSITION_LABELS[raw] ? raw : ''
}

function assignedPositionLabel(value) {
  const pos = normalizeAssignedPosition(value)
  return pos ? POSITION_LABELS[pos] : ''
}

function roleKeyForPosition(value) {
  const pos = normalizeAssignedPosition(value)
  return pos ? (ROLE_KEY_BY_POSITION[pos] || '') : ''
}

function sideForTeam(team) {
  if (Number(team) === 1) return 'blue'
  if (Number(team) === 2) return 'red'
  return 'unknown'
}

function sideLabel(side) {
  if (side === 'blue') return '蓝色方（左下侧）'
  if (side === 'red') return '红色方（右上侧）'
  return '阵营未知'
}

function sideHintText(side) {
  if (side === 'blue') return '本局游戏你的队伍位于 🟦蓝色方 (↙️ 左下侧)'
  if (side === 'red') return '本局游戏你的队伍位于 🟥红色方 (↗️ 右上侧)'
  return ''
}

function parseTeamMember(raw, { isSelf = false, pickAction = null } = {}) {
  if (!raw || typeof raw !== 'object') return null
  const championId = Number(raw.championId) || 0
  const pickIntentId = Number(raw.championPickIntent) || 0
  const actionChampionId = Number(pickAction && pickAction.championId) || 0
  const revealedChampionId = championId || actionChampionId || pickIntentId
  const revealedSource = championId > 0 ? 'locked' : (actionChampionId > 0 ? 'hover' : (pickIntentId > 0 ? 'intent' : ''))
  const assignedPosition = normalizeAssignedPosition(raw.assignedPosition)
  return {
    cellId: Number(raw.cellId),
    puuid: raw.puuid || '',
    isSelf: !!isSelf,
    team: Number(raw.team) || 0,
    championId,
    pickIntentId,
    pickActionChampionId: actionChampionId,
    revealedChampionId,
    revealedSource,
    championForStats: revealedChampionId,
    isLocked: championId > 0,
    assignedPosition,
    assignedPositionLabel: assignedPositionLabel(assignedPosition),
    roleKey: roleKeyForPosition(assignedPosition),
    summonerId: raw.summonerId || null,
    selectedSkinId: Number(raw.selectedSkinId) || 0,
  }
}

function extractPickActions(session) {
  const byCell = new Map()
  const groups = session && Array.isArray(session.actions) ? session.actions : []
  for (const group of groups) {
    const list = Array.isArray(group) ? group : [group]
    for (const action of list) {
      if (!action || typeof action !== 'object') continue
      if (String(action.type || action.kind || '') !== 'pick') continue
      const cellId = Number(action.actorCellId)
      const championId = Number(action.championId) || 0
      if (!Number.isFinite(cellId) || !championId) continue
      const prev = byCell.get(cellId)
      if (!prev || action.isInProgress || (!prev.isInProgress && action.completed)) {
        byCell.set(cellId, { championId, isInProgress: !!action.isInProgress, completed: !!action.completed })
      }
    }
  }
  return byCell
}

function extractQueueId(session, gameflow) {
  const fromSession = Number(session && (session.queueId || (session.gameConfig && session.gameConfig.queueId))) || 0
  if (fromSession > 0) return fromSession
  const data = gameflow && gameflow.gameData
  const queue = data && data.queue
  const id = Number(queue && (queue.id != null ? queue.id : queue.queueId))
  return Number.isFinite(id) ? id : 0
}

function extractGameMode(session, gameflow) {
  const data = gameflow && gameflow.gameData
  return String((data && data.gameMode) || (session && session.gameMode) || '').toUpperCase()
}

function parseChampSelectState({ session, gameflow = null, phase = '', selfPuuid = '' } = {}) {
  const active = !!session && typeof session === 'object' && Array.isArray(session.myTeam)
  if (!active) {
    return {
      active: false,
      phase: phase || '',
      queueId: 0,
      gameMode: '',
      localCellId: null,
      side: 'unknown',
      sideLabel: sideLabel('unknown'),
      sideHint: '',
      myTeam: [],
      theirTeam: [],
      timer: null,
    }
  }
  const localCellId = Number(session.localPlayerCellId)
  const myTeamRaw = Array.isArray(session.myTeam) ? session.myTeam : []
  const theirTeamRaw = Array.isArray(session.theirTeam) ? session.theirTeam : []
  const pickActions = extractPickActions(session)
  const myTeam = myTeamRaw
    .map((raw) => {
      const isSelf = (Number.isFinite(localCellId) && Number(raw.cellId) === localCellId) ||
        (!!selfPuuid && raw.puuid === selfPuuid)
      return parseTeamMember(raw, { isSelf, pickAction: pickActions.get(Number(raw.cellId)) || null })
    })
    .filter(Boolean)
  const theirTeam = theirTeamRaw
    .map((raw) => parseTeamMember(raw))
    .filter(Boolean)
  const self = myTeam.find((member) => member.isSelf) || null
  const side = self ? sideForTeam(self.team) : 'unknown'
  const timerRaw = session.timer || {}
  const timer = session.timer
    ? {
        phase: timerRaw.phase || '',
        adjustedTimeLeftInPhase: Number(timerRaw.adjustedTimeLeftInPhase) || 0,
        internalNowInEpochMs: Number(timerRaw.internalNowInEpochMs) || 0,
        totalTimeInPhase: Number(timerRaw.totalTimeInPhase) || 0,
        isInfinite: !!timerRaw.isInfinite,
      }
    : null
  return {
    active: true,
    phase: phase || (gameflow && gameflow.phase) || 'ChampSelect',
    queueId: extractQueueId(session, gameflow),
    gameMode: extractGameMode(session, gameflow),
    localCellId: Number.isFinite(localCellId) ? localCellId : null,
    side,
    sideLabel: sideLabel(side),
    sideHint: sideHintText(side),
    myTeam,
    theirTeam,
    timer,
    isPlanningPhase: !!session.isPlanningPhase,
    allowSubsetChampionPicks: session.allowSubsetChampionPicks === true,
    benchEnabled: session.benchEnabled === true,
  }
}

function mergeOverlayPayload({ state, samplesByPuuid = {}, names = null, opggByChampion = {}, settings = null, playerNames = {}, partyGroups = {}, enemyPartyGroups = {}, loadErrors = {} } = {}) {
  const cs = settings && settings.champSelect ? settings.champSelect : {}
  const nameOf = (id) => {
    const key = String(Number(id) || 0)
    if (names && names.names && names.names[key]) return names.names[key]
    if (names && names[key]) return names[key]
    return id ? `英雄 ${id}` : ''
  }
  const myTeam = (state && state.myTeam ? state.myTeam : []).map((member) => {
    const sample = member.puuid ? samplesByPuuid[member.puuid] : null
    const currentName = member.championForStats ? nameOf(member.championForStats) : ''
    const common = sample && Array.isArray(sample.commonChampions)
      ? sample.commonChampions.map((row) => ({ ...row, name: nameOf(row.championId) }))
      : []
    const revealedId = member.revealedChampionId || member.championForStats || member.championId || member.pickIntentId || 0
    return {
      ...member,
      revealedChampionId: revealedId,
      revealedChampionName: revealedId ? nameOf(revealedId) : '',
      currentChampionName: currentName,
      playerName: playerNames[member.puuid] || member.playerName || '',
      partyGroup: partyGroups[member.puuid] || member.partyGroup || null,
      sample: sample || null,
      commonChampions: common,
      loading: !sample && !!member.puuid && !loadErrors[member.puuid],
      sampleError: loadErrors[member.puuid] || '',
    }
  })
  const theirTeam = (state && state.theirTeam ? state.theirTeam : []).map((member) => {
    const opgg = member.championId ? opggByChampion[member.championId] || null : null
    const roleRows = opgg && Array.isArray(opgg.roles) ? opgg.roles : []
    const sample = member.puuid ? samplesByPuuid[member.puuid] : null
    return {
      ...member,
      championName: member.championId ? nameOf(member.championId) : '',
      playerName: playerNames[member.puuid] || member.playerName || '',
      partyGroup: enemyPartyGroups[member.puuid] || member.partyGroup || null,
      sample: sample || null,
      loading: !sample && !!member.puuid && !loadErrors[member.puuid],
      sampleError: loadErrors[member.puuid] || '',
      opgg: opgg
        ? {
            roles: roleRows,
            stale: !!opgg.stale,
          }
        : null,
      suggestionReady: !!member.championId && roleRows.length > 0,
      assignedPositionLabel: assignedPositionLabel(member.assignedPosition),
    }
  })
  return {
    active: !!(state && state.active),
    phase: state && state.phase,
    queueId: state && state.queueId,
    gameMode: state && state.gameMode,
    side: state && state.side,
    sideLabel: state && state.sideLabel,
    sideHint: state && state.sideHint,
    localCellId: state && state.localCellId,
    timer: state && state.timer,
    myTeam,
    theirTeam,
    settings: {
      showTeammates: cs.showTeammates !== false,
      showEnemies: cs.showEnemies !== false,
      showSide: cs.showSide !== false,
      showItems: cs.showItems !== false,
      showCommonChampions: cs.showCommonChampions !== false,
      xOffset: Number(cs.xOffset) || 0,
      yOffset: Number(cs.yOffset) || 0,
      scale: Number(cs.scale) || 1,
    },
  }
}

function sameTeam(a, b) {
  if (!a || !b) return false
  if (a.teamId != null && b.teamId != null) return Number(a.teamId) === Number(b.teamId)
  return !!a.side && a.side === b.side
}

function sharedSameTeamGames(rows, otherPuuid) {
  if (!Array.isArray(rows) || !otherPuuid) return 0
  let count = 0
  for (const row of rows) {
    const other = (row.participants || []).find((p) => p && p.puuid === otherPuuid)
    if (other && sameTeam(row.self, other)) count += 1
  }
  return count
}

function computePartyGroups({
  myTeam = [],
  partyPuids = [],
  storesByPuuid = {},
  mode = 'all',
  limit = 50,
  queueId = 0,
  minShared = 3,
} = {}) {
  const puuids = [...new Set((Array.isArray(myTeam) ? myTeam : []).map((m) => m && m.puuid).filter(Boolean))]
  if (puuids.length < 2) return {}
  const parent = new Map(puuids.map((p) => [p, p]))
  const find = (x) => {
    let cur = x
    while (parent.get(cur) !== cur) cur = parent.get(cur)
    let node = x
    while (parent.get(node) !== cur) {
      const next = parent.get(node)
      parent.set(node, cur)
      node = next
    }
    return cur
  }
  const compSize = () => {
    const sizes = new Map()
    for (const p of puuids) sizes.set(find(p), (sizes.get(find(p)) || 0) + 1)
    return sizes
  }
  const union = (a, b) => {
    if (!parent.has(a) || !parent.has(b)) return
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent.set(rb, ra)
  }

  const confirmed = new Set((Array.isArray(partyPuids) ? partyPuids : []).filter((p) => parent.has(p)))
  if (confirmed.size >= 2) {
    const list = [...confirmed]
    for (let i = 1; i < list.length; i += 1) union(list[0], list[i])
  }

  const maxPartySize = Number(queueId) === 420 ? 2 : 5
  const validRows = {}
  for (const puuid of puuids) {
    if (confirmed.has(puuid)) continue
    const store = storesByPuuid && storesByPuuid[puuid]
    if (!store) continue
    try {
      validRows[puuid] = collectValidGames(store, puuid, { mode }).slice(0, Math.max(1, Number(limit) || 50))
    } catch {
      validRows[puuid] = []
    }
  }
  const candidates = []
  for (let i = 0; i < puuids.length; i += 1) {
    for (let j = i + 1; j < puuids.length; j += 1) {
      const a = puuids[i]
      const b = puuids[j]
      if (confirmed.has(a) || confirmed.has(b)) continue
      if (!validRows[a] || !validRows[b]) continue
      const shared = Math.max(sharedSameTeamGames(validRows[a], b), sharedSameTeamGames(validRows[b], a))
      if (shared >= Math.max(1, Number(minShared) || 3)) candidates.push({ a, b, shared })
    }
  }
  candidates.sort((x, y) => y.shared - x.shared)
  for (const { a, b } of candidates) {
    const ra = find(a)
    const rb = find(b)
    if (ra === rb) continue
    const sizes = compSize()
    if ((sizes.get(ra) || 0) + (sizes.get(rb) || 0) > maxPartySize) continue
    union(a, b)
  }

  const sizes = compSize()
  const idByRoot = new Map()
  const groups = {}
  for (const puuid of puuids) {
    const root = find(puuid)
    const size = sizes.get(root) || 1
    if (size < 2) continue
    if (!idByRoot.has(root)) idByRoot.set(root, idByRoot.size + 1)
    const list = puuids.filter((p) => find(p) === root)
    const kind = list.some((p) => confirmed.has(p)) ? 'party' : 'inferred'
    groups[puuid] = { id: idByRoot.get(root), kind, size }
  }
  return groups
}

module.exports = {
  computePartyGroups,
  POSITION_LABELS,
  normalizeAssignedPosition,
  assignedPositionLabel,
  roleKeyForPosition,
  sideForTeam,
  sideLabel,
  sideHintText,
  parseTeamMember,
  parseChampSelectState,
  mergeOverlayPayload,
  extractQueueId,
}
