import namesDoc from '../../data/champion-names.json'
import { AUTO_PICK_BAN_MODES } from './settings.js'

// 对局助手配置页的演示数据：与真实胶囊 / 实时数据保持同样的字段形状，
// 只用于左侧预览；实际内容与页面代码分离，方便以后单独调整示例。

const NAMES = (namesDoc && namesDoc.names) || {}

export function previewChampionName(id) {
  return NAMES[String(Number(id) || 0)] || (id ? `英雄 ${id}` : '')
}

const MY_TEAM_BASE = [
  {
    puuid: 'preview-self', isSelf: true, championId: 103, championName: '阿狸', playerName: '剑吼西风', rank: '翡翠 II',
    assignedPosition: 'MIDDLE', assignedPositionLabel: '中路', roleKey: 'mid',
    winRate: 0.56, kda: 5.1, positions: [{ position: 'MIDDLE', label: '中路', share: 0.84 }, { position: 'UTILITY', label: '辅助', share: 0.16 }],
    current: { rate: 0.2, winRate: 0.6, score: 5.4 }, build: { ad: 0, ap: 82, tank: 18 },
    common: [{ championId: 103, rate: 0.2, winRate: 0.6 }, { championId: 157, rate: 0.14, winRate: 0.57 }, { championId: 11, rate: 0.1, winRate: 0.6 }],
    live: { kills: 3, deaths: 1, assists: 6, cs: 142, level: 11, dead: false },
  },
  {
    puuid: 'preview-p2', championId: 51, championName: '凯特琳', playerName: '玫瑰与海', rank: '钻石 IV',
    assignedPosition: 'BOTTOM', assignedPositionLabel: '下路', roleKey: 'bottom',
    winRate: 0.52, kda: 4.3, positions: [{ position: 'BOTTOM', label: '下路', share: 0.9 }, { position: 'UTILITY', label: '辅助', share: 0.1 }],
    current: { rate: 0.12, winRate: 0.67, score: 5.2 }, build: { ad: 88, ap: 0, tank: 12 },
    common: [{ championId: 51, rate: 0.18, winRate: 0.56 }, { championId: 222, rate: 0.14, winRate: 0.57 }, { championId: 145, rate: 0.1, winRate: 0.6 }],
    live: { kills: 2, deaths: 3, assists: 8, cs: 36, level: 9, dead: false },
  },
  {
    puuid: 'preview-p3', championId: 120, championName: '战争之影', playerName: '夜航船', rank: '翡翠 I',
    assignedPosition: 'JUNGLE', assignedPositionLabel: '打野', roleKey: 'jungle',
    winRate: 0.44, kda: 4.8, positions: [{ position: 'JUNGLE', label: '打野', share: 1 }],
    current: { rate: 0.1, winRate: 0.6, score: 4.8 }, build: { ad: 64, ap: 0, tank: 36 },
    common: [{ championId: 64, rate: 0.16, winRate: 0.62 }, { championId: 86, rate: 0.12, winRate: 0.33 }, { championId: 238, rate: 0.08, winRate: 0.5 }],
    live: { kills: 5, deaths: 2, assists: 9, cs: 128, level: 11, dead: false },
  },
  {
    puuid: 'preview-p4', championId: 89, championName: '蕾欧娜', playerName: '十四行诗', rank: '铂金 II',
    assignedPosition: 'UTILITY', assignedPositionLabel: '辅助', roleKey: 'utility',
    winRate: null, kda: 0, positions: [], current: null, build: null, common: [],
    live: { kills: 0, deaths: 2, assists: 1, cs: 12, level: 5, dead: true },
  },
  {
    puuid: 'preview-p5', championId: 875, championName: '腕豪', playerName: '一拳开天门', rank: '铂金 I',
    assignedPosition: 'TOP', assignedPositionLabel: '上路', roleKey: 'top',
    winRate: 0.4, kda: 3.2, positions: [{ position: 'TOP', label: '上路', share: 0.96 }, { position: 'JUNGLE', label: '打野', share: 0.04 }],
    current: { rate: 0, winRate: 0, score: 0 }, build: null,
    common: [{ championId: 86, rate: 0.18, winRate: 0.44 }, { championId: 92, rate: 0.14, winRate: 0.43 }, { championId: 777, rate: 0.1, winRate: 0.4 }],
    live: { kills: 1, deaths: 4, assists: 2, cs: 48, level: 8, dead: false },
  },
]

const THEIR_TEAM_BASE = [
  {
    cellId: 6, championId: 119, championName: '德莱文', playerName: 'DistanceR1', rank: '大师 312', winRate: 0.6, kda: 6.1,
    live: { kills: 4, deaths: 1, assists: 2, cs: 151, level: 10, dead: false },
    roles: [{
      role: 'ADC', roleLabel: '下路', tier: 'T5', roleRate: 0.93,
      counters: [{ championId: 115, name: '吉格斯' }, { championId: 429, name: '卡莉丝塔' }, { championId: 15, name: '希维尔' }],
    }],
  },
  {
    cellId: 7, championId: 777, championName: '永恩', playerName: '这个德莱文不太奶', rank: '钻石 I', winRate: 0.48, kda: 4.2,
    live: { kills: 1, deaths: 2, assists: 3, cs: 88, level: 9, dead: false },
    roles: [
      { role: 'TOP', roleLabel: '上路', tier: 'T3', roleRate: 0.5, counters: [{ championId: 17, name: '提莫' }, { championId: 164, name: '卡蜜尔' }, { championId: 62, name: '孙悟空' }] },
      { role: 'MID', roleLabel: '中路', tier: 'T2', roleRate: 0.48, counters: [{ championId: 161, name: '维克兹' }, { championId: 234, name: '佛耶戈' }, { championId: 711, name: '薇古丝' }] },
    ],
  },
  {
    cellId: 8, championId: 412, championName: '魂锁典狱长', playerName: '我只玩辅助', rank: '翡翠 III', winRate: 0.54, kda: 5.5,
    live: { kills: 0, deaths: 1, assists: 5, cs: 18, level: 7, dead: false },
    roles: [{
      role: 'SUPPORT', roleLabel: '辅助', tier: 'T2', roleRate: 0.91,
      counters: [{ championId: 89, name: '蕾欧娜' }, { championId: 53, name: '布里茨' }, { championId: 497, name: '洛' }],
    }],
  },
  {
    cellId: 9, championId: 61, championName: '发条魔灵', playerName: 'midlane', rank: '钻石 II', winRate: 0.58, kda: 4.8,
    live: { kills: 3, deaths: 0, assists: 4, cs: 176, level: 11, dead: false },
    roles: [{
      role: 'MID', roleLabel: '中路', tier: 'T1', roleRate: 0.87,
      counters: [{ championId: 238, name: '劫' }, { championId: 157, name: '亚索' }, { championId: 38, name: '卡萨丁' }],
    }],
  },
  {
    cellId: 10, championId: 86, championName: '德玛西亚之力', playerName: '提莫队长', rank: '铂金 III', winRate: 0.5, kda: 3.9,
    live: { kills: 2, deaths: 2, assists: 1, cs: 112, level: 9, dead: false },
    roles: [{
      role: 'TOP', roleLabel: '上路', tier: 'T4', roleRate: 0.79,
      counters: [{ championId: 17, name: '提莫' }, { championId: 150, name: '纳尔' }, { championId: 85, name: '凯南' }],
    }],
  },
]

function scaleGames(rate, limit) {
  return Math.max(0, Math.min(limit, Math.round((Number(rate) || 0) * limit)))
}

function buildSample(base, limit) {
  if (base.winRate == null) {
    return {
      puuid: base.puuid, mode: 'solo', limit, games: 0, wins: 0, losses: 0, winRate: 0, avgKda: 0, akariScore: 0,
      positions: [], currentChampion: { championId: base.championId, games: 0, wins: 0, losses: 0, akariScore: 0 },
      buildTendency: { ad: 0, ap: 0, tank: 0, samples: 0, empty: true, basis: 'none' },
      commonChampions: [], available: false,
    }
  }
  const games = limit
  const wins = Math.round(base.winRate * games)
  const losses = games - wins
  const positions = (base.positions || []).slice(0, 2).map((pos) => ({ ...pos, games: Math.max(1, Math.round(pos.share * games)) }))
  const currentGames = base.current ? scaleGames(base.current.rate, limit) : 0
  const currentWins = Math.round(currentGames * (base.current ? base.current.winRate : 0))
  const currentChampion = {
    championId: base.championId,
    games: currentGames,
    wins: currentWins,
    losses: currentGames - currentWins,
    akariScore: currentGames > 0 && base.current ? base.current.score : 0,
  }
  const buildTendency = currentGames > 0 && base.build
    ? { ...base.build, samples: currentGames, empty: false, basis: 'champion' }
    : { ad: 0, ap: 0, tank: 0, samples: 0, empty: true, basis: 'none' }
  const commonChampions = (base.common || []).slice(0, 3).map((row) => {
    const rowGames = Math.max(1, scaleGames(row.rate, limit))
    const rowWins = Math.round(rowGames * row.winRate)
    return { championId: row.championId, name: previewChampionName(row.championId), games: rowGames, wins: rowWins, winRate: row.winRate }
  })
  return {
    puuid: base.puuid, mode: 'solo', limit, games, wins, losses,
    winRate: games ? wins / games : 0, avgKda: Number(base.kda) || 0, akariScore: 0,
    positions, currentChampion, buildTendency, commonChampions, available: true,
  }
}

export function buildPickBanPreview(autoPickBan, names = NAMES) {
  const config = autoPickBan || {}
  const picks = config.picks || {}
  const rows = []
  for (const role of ['top', 'jungle', 'mid', 'bottom', 'utility']) {
    const labels = { top: '上路', jungle: '打野', mid: '中路', bottom: '下路', utility: '辅助' }
    const list = (Array.isArray(picks[role]) ? picks[role] : []).map((id) => names[String(Number(id) || 0)] || (id ? `英雄 ${id}` : '')).filter(Boolean)
    if (list.length) rows.push({ role, roleLabel: labels[role], champions: list })
  }
  const bans = (Array.isArray(config.bans) ? config.bans : []).map((id) => names[String(Number(id) || 0)] || (id ? `英雄 ${id}` : '')).filter(Boolean)
  const mode = AUTO_PICK_BAN_MODES.find((item) => item.key === config.mode) || AUTO_PICK_BAN_MODES[0]
  return { enabled: !!config.enabled, mode: mode.key, modeLabel: mode.label, picks: rows, bans }
}

const PREVIEW_PARTY = {
  'preview-self': { id: 1, kind: 'party', size: 2 },
  'preview-p2': { id: 1, kind: 'party', size: 2 },
  'preview-p3': { id: 2, kind: 'inferred', size: 2 },
  'preview-p5': { id: 2, kind: 'inferred', size: 2 },
}

const PREVIEW_ENEMY_PARTY = {
  8: { id: 1, kind: 'inferred', size: 2 },
  9: { id: 1, kind: 'inferred', size: 2 },
}

function selectPanel(settings, limit) {
  const myTeam = MY_TEAM_BASE.map((base, index) => ({
    cellId: index + 1,
    puuid: base.puuid,
    isSelf: !!base.isSelf,
    championId: base.championId,
    championForStats: base.championId,
    revealedChampionId: base.championId,
    revealedChampionName: base.championName,
    revealedSource: index === 4 ? 'intent' : 'locked',
    currentChampionName: base.championName,
    playerName: base.playerName || '',
    partyGroup: PREVIEW_PARTY[base.puuid] || null,
    assignedPosition: base.assignedPosition || '',
    assignedPositionLabel: base.assignedPositionLabel || '',
    roleKey: base.roleKey || '',
    sample: buildSample(base, limit),
    commonChampions: [],
  }))
  const theirTeam = THEIR_TEAM_BASE.map((base) => ({
    cellId: base.cellId,
    puuid: `preview-enemy-${base.cellId}`,
    championId: base.championId,
    championName: base.championName,
    playerName: base.playerName || '',
    partyGroup: PREVIEW_ENEMY_PARTY[base.cellId] || null,
    assignedPosition: '',
    assignedPositionLabel: '',
    roleKey: '',
    suggestionReady: true,
    sample: buildSample({ championId: base.championId, winRate: base.winRate, kda: base.kda, positions: [], current: null, build: null, common: [] }, limit),
    loading: false,
    opgg: { roles: base.roles.map((role) => ({ ...role, counters: role.counters.map((c) => ({ ...c })) })) },
  }))
  return {
    active: true,
    stage: 'champ-select',
    queueId: 420,
    side: 'blue',
    sideLabel: '蓝色方（左下侧）',
    settings,
    myTeam,
    theirTeam,
  }
}

function gamePanel(settings, limit) {
  const myTeam = MY_TEAM_BASE.map((base, index) => ({
    cellId: index + 1,
    puuid: base.puuid,
    isSelf: !!base.isSelf,
    championId: base.championId,
    championName: base.championName,
    playerName: base.playerName,
    rankText: base.rank,
    assignedPosition: base.assignedPosition || '',
    assignedPositionLabel: base.assignedPositionLabel || '',
    roleKey: base.roleKey || '',
    sample: buildSample(base, limit),
    live: { ...base.live },
    loading: false,
  }))
  const theirTeam = THEIR_TEAM_BASE.map((base) => ({
    cellId: base.cellId,
    puuid: `preview-enemy-${base.cellId}`,
    isSelf: false,
    championId: base.championId,
    championName: base.championName,
    playerName: base.playerName,
    rankText: base.rank,
    assignedPosition: '',
    assignedPositionLabel: '',
    roleKey: '',
    sample: buildSample({ championId: base.championId, winRate: base.winRate, positions: [], current: null, build: null, common: [] }, limit),
    live: { ...base.live },
    loading: false,
    opgg: { roles: base.roles.map((role) => ({ ...role, counters: role.counters.map((c) => ({ ...c })) })) },
  }))
  return {
    active: true,
    stage: 'in-game',
    queueId: 420,
    side: 'blue',
    sideLabel: '蓝色方（左下侧）',
    game: {
      time: 755,
      allyKills: 3,
      enemyKills: 5,
      allyIsBlue: true,
      queueLabel: '单双排位',
      self: { championName: '阿狸', kills: 3, deaths: 1, assists: 6, cs: 142 },
    },
    myTeam,
    theirTeam,
    settings,
  }
}

function lobbyPanel(settings, limit) {
  const members = MY_TEAM_BASE.slice(0, 2).map((base, index) => {
    const sample = buildSample(base, limit)
    const commonChampions = (base.common || []).slice(0, 3).map((row) => {
      const games = Math.max(1, scaleGames(row.rate, limit))
      return { championId: row.championId, name: previewChampionName(row.championId), games, wins: Math.round(games * row.winRate), winRate: row.winRate }
    })
    return {
      cellId: index + 1,
      puuid: base.puuid,
      isSelf: index === 0,
      championId: 0,
      championName: '',
      playerName: base.playerName,
      rankText: base.rank,
      assignedPosition: base.assignedPosition || '',
      assignedPositionLabel: base.assignedPositionLabel || '',
      roleKey: base.roleKey || '',
      sample,
      commonChampions,
      loading: false,
    }
  })
  return {
    active: true,
    stage: 'lobby',
    phase: 'Matchmaking',
    queueId: 420,
    queueLabel: '单双排位',
    searching: true,
    side: 'ally',
    sideLabel: '',
    myTeam: members,
    theirTeam: [],
    settings,
  }
}

export function buildBattlePreview({ stage = 'select', limit = 50, draft }) {
  const safeLimit = Math.max(1, Number(limit) || 50)
  const cs = (draft && draft.champSelect) || {}
  const automation = (draft && draft.automation) || {}
  const settings = {
    showTeammates: cs.showTeammates !== false,
    showEnemies: cs.showEnemies !== false,
    showSide: cs.showSide !== false,
    showItems: cs.showItems !== false,
    showCommonChampions: cs.showCommonChampions !== false,
    suggestButton: cs.suggestButton !== false,
  }
  const pickBan = buildPickBanPreview(draft && draft.autoPickBan)
  const baseState = {
    visible: true,
    expanded: true,
    countdownSec: 0,
    queueSec: 0,
    sideLabel: '',
    readyCheckPending: false,
    autoAccept: { enabled: !!automation.autoAccept, pending: false },
    autoStart: { enabled: !!automation.autoStartMatchmaking, leader: true, canStart: true, searching: false },
    pickBan,
  }
  if (stage === 'match') {
    return {
      settings,
      state: { ...baseState, phase: 'Matchmaking', phaseLabel: '匹配中', queueSec: 88, autoStart: { ...baseState.autoStart, searching: true, canStart: false } },
      panel: lobbyPanel(settings, safeLimit),
    }
  }
  if (stage === 'ingame') {
    const panel = gamePanel(settings, safeLimit)
    return {
      settings,
      panel,
      state: {
        ...baseState,
        phase: 'InProgress',
        phaseLabel: '对局中',
        sideLabel: '蓝色方（左下侧）',
        inGame: {
          time: panel.game.time,
          allyKills: panel.game.allyKills,
          enemyKills: panel.game.enemyKills,
          allyIsBlue: true,
          queueLabel: panel.game.queueLabel,
          self: { championName: '阿狸', kills: 3, deaths: 1, assists: 6 },
        },
      },
    }
  }
  return {
    settings,
    panel: selectPanel(settings, safeLimit),
    state: {
      ...baseState,
      phase: 'ChampSelect',
      phaseLabel: '英雄选择',
      countdownSec: 46,
      sideLabel: '蓝色方（左下侧）',
    },
  }
}
