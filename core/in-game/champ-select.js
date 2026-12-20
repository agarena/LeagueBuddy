'use strict'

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

function parseTeamMember(raw, { isSelf = false } = {}) {
  if (!raw || typeof raw !== 'object') return null
  const championId = Number(raw.championId) || 0
  const pickIntentId = Number(raw.championPickIntent) || 0
  const assignedPosition = normalizeAssignedPosition(raw.assignedPosition)
  return {
    cellId: Number(raw.cellId),
    puuid: raw.puuid || '',
    isSelf: !!isSelf,
    team: Number(raw.team) || 0,
    championId,
    pickIntentId,
    championForStats: championId || pickIntentId,
    isLocked: championId > 0,
    assignedPosition,
    assignedPositionLabel: assignedPositionLabel(assignedPosition),
    roleKey: roleKeyForPosition(assignedPosition),
    summonerId: raw.summonerId || null,
    selectedSkinId: Number(raw.selectedSkinId) || 0,
  }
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
  const myTeam = myTeamRaw
    .map((raw) => {
      const isSelf = (Number.isFinite(localCellId) && Number(raw.cellId) === localCellId) ||
        (!!selfPuuid && raw.puuid === selfPuuid)
      return parseTeamMember(raw, { isSelf })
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
  }
}

function mergeOverlayPayload({ state, samplesByPuuid = {}, names = null, opggByChampion = {}, settings = null } = {}) {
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
    return {
      ...member,
      currentChampionName: currentName,
      sample: sample || null,
      commonChampions: common,
      loading: !sample && !!member.puuid,
    }
  })
  const theirTeam = (state && state.theirTeam ? state.theirTeam : []).map((member) => {
    const opgg = member.championId ? opggByChampion[member.championId] || null : null
    const roleRows = opgg && Array.isArray(opgg.roles) ? opgg.roles : []
    return {
      ...member,
      championName: member.championId ? nameOf(member.championId) : '',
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

module.exports = {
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
