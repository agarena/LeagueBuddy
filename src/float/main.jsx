import React, { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './float.css'
import CapsuleView from './CapsuleView.jsx'

const DEMO_SELECT_STATE = {
  visible: true,
  expanded: false,
  phase: 'ChampSelect',
  phaseLabel: '英雄选择',
  countdownSec: 46,
  sideLabel: '蓝色方（左下侧）',
  readyCheckPending: false,
  autoAccept: { enabled: true, pending: false },
  autoStart: { enabled: true, leader: true, canStart: true, searching: false },
  pickBan: {
    enabled: true,
    mode: 'show-and-lock-in',
    modeLabel: '展示并锁定',
    picks: [
      { role: 'mid', roleLabel: '中路', champions: ['阿狸', '永恩'] },
      { role: 'jungle', roleLabel: '打野', champions: ['赫卡里姆'] },
    ],
    bans: ['诺克萨斯之手', '恶魔小丑'],
  },
}

const DEMO_MATCH_STATE = {
  visible: true,
  expanded: false,
  phase: 'Matchmaking',
  phaseLabel: '匹配中',
  countdownSec: 0,
  queueSec: 88,
  sideLabel: '',
  readyCheckPending: false,
  autoAccept: { enabled: true, pending: false },
  autoStart: { enabled: true, leader: true, canStart: false, searching: true },
  pickBan: { enabled: true, modeLabel: '展示并锁定', picks: [], bans: [] },
}

const DEMO_GAME_STATE = {
  visible: true,
  expanded: false,
  phase: 'InProgress',
  phaseLabel: '对局中',
  countdownSec: 0,
  queueSec: 0,
  sideLabel: '蓝色方（左下侧）',
  autoAccept: { enabled: true, pending: false },
  autoStart: { enabled: true },
  pickBan: { enabled: true, modeLabel: '展示并锁定', picks: [], bans: [] },
  inGame: {
    time: 755,
    allyKills: 3,
    enemyKills: 5,
    allyIsBlue: true,
    queueLabel: '单双排位',
    self: { championName: '阿狸', kills: 3, deaths: 1, assists: 6 },
  },
}

const DEMO_SELECT_PANEL = {
  active: true,
  stage: 'champ-select',
  queueId: 420,
  side: 'blue',
  sideLabel: '蓝色方（左下侧）',
  settings: { showItems: true, showCommonChampions: true, showEnemies: true, showTeammates: true, showSide: true, suggestButton: true },
  myTeam: [
    {
      cellId: 1, puuid: 'self', isSelf: true, championForStats: 103, revealedChampionId: 103, revealedChampionName: '阿狸', revealedSource: 'locked', currentChampionName: '阿狸', playerName: '剑吼西风', partyGroup: { id: 1, kind: 'party', size: 2 }, commonChampions: [],
      sample: {
        limit: 50, games: 50, wins: 28, losses: 22, avgKda: 5.1, available: true,
        positions: [{ position: 'MIDDLE', label: '中路', games: 42, share: 0.84 }, { position: 'UTILITY', label: '辅助', games: 8, share: 0.16 }],
        currentChampion: { championId: 103, games: 10, wins: 6, losses: 4, akariScore: 5.4 },
        buildTendency: { ad: 0, ap: 82, tank: 18, samples: 10, empty: false, basis: 'champion' },
        commonChampions: [{ championId: 103, name: '阿狸', games: 10, wins: 6, winRate: 0.6 }, { championId: 157, name: '亚索', games: 7, wins: 4, winRate: 0.57 }, { championId: 11, name: '易', games: 5, wins: 3, winRate: 0.6 }],
      },
    },
    {
      cellId: 2, puuid: 'p2', isSelf: false, championForStats: 105, revealedChampionId: 105, revealedChampionName: '潮汐海灵', revealedSource: 'locked', currentChampionName: '潮汐海灵', playerName: '玫瑰与海', partyGroup: { id: 1, kind: 'party', size: 2 }, commonChampions: [],
      sample: {
        limit: 50, games: 50, wins: 26, losses: 24, avgKda: 4.3, available: true,
        positions: [{ position: 'MIDDLE', label: '中路', games: 45, share: 0.9 }, { position: 'JUNGLE', label: '打野', games: 5, share: 0.1 }],
        currentChampion: { championId: 105, games: 6, wins: 4, losses: 2, akariScore: 5.2 },
        buildTendency: { ad: 0, ap: 72, tank: 28, samples: 6, empty: false, basis: 'champion' },
        commonChampions: [{ championId: 103, name: '阿狸', games: 9, wins: 5, winRate: 0.56 }, { championId: 157, name: '亚索', games: 7, wins: 4, winRate: 0.57 }, { championId: 11, name: '易', games: 5, wins: 3, winRate: 0.6 }],
      },
    },
    {
      cellId: 3, puuid: 'p3', isSelf: false, championForStats: 120, revealedChampionId: 120, revealedChampionName: '战争之影', revealedSource: 'locked', currentChampionName: '战争之影', playerName: '夜航船', partyGroup: { id: 2, kind: 'inferred', size: 2 }, commonChampions: [],
      sample: {
        limit: 50, games: 50, wins: 22, losses: 28, available: true,
        positions: [{ position: 'JUNGLE', label: '打野', games: 50, share: 1 }],
        currentChampion: { championId: 120, games: 5, wins: 3, losses: 2, akariScore: 4.8 },
        buildTendency: { ad: 64, ap: 0, tank: 36, samples: 5, empty: false, basis: 'champion' },
        commonChampions: [{ championId: 64, name: '盲僧', games: 8, wins: 5, winRate: 0.62 }, { championId: 86, name: '盖伦', games: 6, wins: 2, winRate: 0.33 }, { championId: 238, name: '劫', games: 4, wins: 2, winRate: 0.5 }],
      },
    },
    {
      cellId: 4, puuid: 'p4', isSelf: false, championForStats: 69, revealedChampionId: 69, revealedChampionName: '魔蛇之拥', revealedSource: 'intent', currentChampionName: '魔蛇之拥', playerName: '十四行诗', partyGroup: null, commonChampions: [],
      sample: {
        limit: 50, games: 0, wins: 0, losses: 0, available: false,
        positions: [], currentChampion: { championId: 69, games: 0, wins: 0, losses: 0, akariScore: 0 },
        buildTendency: { ad: 0, ap: 0, tank: 0, samples: 0, empty: true, basis: 'none' },
        commonChampions: [],
      },
    },
    {
      cellId: 5, puuid: 'p5', isSelf: false, championForStats: 875, revealedChampionId: 875, revealedChampionName: '腕豪', revealedSource: 'locked', currentChampionName: '腕豪', playerName: '一拳开天门', partyGroup: { id: 2, kind: 'inferred', size: 2 }, commonChampions: [],
      sample: {
        limit: 50, games: 50, wins: 20, losses: 30, available: true,
        positions: [{ position: 'TOP', label: '上路', games: 48, share: 0.96 }, { position: 'JUNGLE', label: '打野', games: 2, share: 0.04 }],
        currentChampion: { championId: 875, games: 0, wins: 0, losses: 0, akariScore: 0 },
        buildTendency: { ad: 0, ap: 0, tank: 0, samples: 0, empty: true, basis: 'none' },
        commonChampions: [{ championId: 86, name: '盖伦', games: 9, wins: 4, winRate: 0.44 }, { championId: 92, name: '锐雯', games: 7, wins: 3, winRate: 0.43 }, { championId: 777, name: '永恩', games: 5, wins: 2, winRate: 0.4 }],
      },
    },
  ],
  theirTeam: [
    { cellId: 6, championId: 119, championName: '德莱文', assignedPositionLabel: '', suggestionReady: true, opgg: { roles: [{ role: 'ADC', roleLabel: '下路', tier: 'T5', roleRate: 0.93, play: 3305, counters: [{ championId: 115, name: '吉格斯' }, { championId: 429, name: '卡莉丝塔' }, { championId: 15, name: '希维尔' }] }] } },
    { cellId: 7, championId: 777, championName: '永恩', assignedPositionLabel: '', suggestionReady: true, opgg: { roles: [{ role: 'TOP', roleLabel: '上路', tier: 'T3', roleRate: 0.5, play: 17565, counters: [{ championId: 17, name: '提莫' }, { championId: 164, name: '卡蜜尔' }, { championId: 62, name: '孙悟空' }] }, { role: 'MID', roleLabel: '中路', tier: 'T2', roleRate: 0.48, play: 16555, counters: [{ championId: 161, name: '维克兹' }, { championId: 234, name: '佛耶戈' }, { championId: 711, name: '薇古丝' }] }] } },
    { cellId: 8, championId: 412, championName: '魂锁典狱长', assignedPositionLabel: '', suggestionReady: true, opgg: { roles: [{ role: 'SUPPORT', roleLabel: '辅助', tier: 'T2', roleRate: 0.91, play: 8000, counters: [{ championId: 89, name: '蕾欧娜' }, { championId: 53, name: '布里茨' }, { championId: 497, name: '洛' }] }] } },
    { cellId: 9, championId: 61, championName: '发条魔灵', assignedPositionLabel: '', suggestionReady: true, opgg: { roles: [{ role: 'MID', roleLabel: '中路', tier: 'T1', roleRate: 0.87, play: 15000, counters: [{ championId: 238, name: '劫' }, { championId: 157, name: '亚索' }, { championId: 38, name: '卡萨丁' }] }] } },
    { cellId: 10, championId: 86, championName: '德玛西亚之力', assignedPositionLabel: '', suggestionReady: true, opgg: { roles: [{ role: 'TOP', roleLabel: '上路', tier: 'T4', roleRate: 0.79, play: 9000, counters: [{ championId: 17, name: '提莫' }, { championId: 150, name: '纳尔' }, { championId: 85, name: '凯南' }] }] } },
  ],
}

function demoGameRow(member, teamKey, live) {
  return {
    cellId: member.cellId,
    puuid: member.puuid,
    isSelf: !!member.isSelf,
    teamKey,
    championId: member.championId || member.championForStats,
    championName: member.championName || member.currentChampionName,
    playerName: member.playerName || '',
    rankText: member.rankText || '',
    sample: member.sample,
    live,
    loading: false,
  }
}

const DEMO_GAME_PANEL = {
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
  myTeam: [
    demoGameRow({ ...DEMO_SELECT_PANEL.myTeam[0], championName: '阿狸', playerName: '剑吼西风', rankText: '翡翠 II' }, 'TEAM-100', { kills: 3, deaths: 1, assists: 6, cs: 142, level: 11, dead: false }),
    demoGameRow({ ...DEMO_SELECT_PANEL.myTeam[1], championName: '潮汐海灵', playerName: '玫瑰与海', rankText: '钻石 IV' }, 'TEAM-100', { kills: 2, deaths: 3, assists: 8, cs: 36, level: 9, dead: false }),
    demoGameRow({ ...DEMO_SELECT_PANEL.myTeam[2], championName: '战争之影', playerName: '夜航船', rankText: '翡翠 I' }, 'TEAM-100', { kills: 5, deaths: 2, assists: 9, cs: 128, level: 11, dead: false }),
    demoGameRow({ ...DEMO_SELECT_PANEL.myTeam[3], championName: '魔蛇之拥', playerName: '十四行诗', rankText: '铂金 II' }, 'TEAM-100', { kills: 0, deaths: 2, assists: 1, cs: 12, level: 5, dead: true }),
    demoGameRow({ ...DEMO_SELECT_PANEL.myTeam[4], championName: '腕豪', playerName: '一拳开天门', rankText: '铂金 I' }, 'TEAM-100', { kills: 1, deaths: 4, assists: 2, cs: 48, level: 8, dead: false }),
  ],
  theirTeam: DEMO_SELECT_PANEL.theirTeam.map((member, index) => demoGameRow({
    ...member,
    puuid: `enemy-${member.cellId}`,
    championName: member.championName,
    playerName: ['DistanceR1', '这个德莱文不太奶', '我只玩辅助', 'midlane', '提莫队长'][index] || `敌方玩家 ${index + 1}`,
    rankText: ['大师 312', '钻石 I', '翡翠 III', '钻石 II', '铂金 III'][index] || '',
    sample: {
      limit: 50, games: 50, wins: [30, 24, 27, 29, 25][index], losses: [20, 26, 23, 21, 25][index], available: true,
      positions: [], currentChampion: null,
      buildTendency: { ad: 0, ap: 0, tank: 0, samples: 0, empty: true, basis: 'none' }, commonChampions: [],
    },
  }, 'TEAM-200', { kills: [4, 1, 0, 3, 2][index], deaths: [1, 2, 1, 0, 2][index], assists: [2, 3, 5, 4, 1][index], cs: [151, 88, 18, 176, 112][index], level: 10, dead: false })),
}

const DEMO_LOBBY_PANEL = {
  active: true,
  stage: 'lobby',
  phase: 'Matchmaking',
  queueId: 420,
  queueLabel: '单双排位',
  searching: true,
  side: 'ally',
  sideLabel: '',
  settings: DEMO_SELECT_PANEL.settings,
  myTeam: DEMO_SELECT_PANEL.myTeam.slice(0, 2).map((member, index) => ({
    cellId: member.cellId,
    puuid: member.puuid,
    isSelf: !!member.isSelf,
    championId: 0,
    championName: '',
    playerName: index === 0 ? '剑吼西风' : '玫瑰与海',
    rankText: index === 0 ? '翡翠 II' : '钻石 IV',
    assignedPosition: member.sample && member.sample.positions && member.sample.positions[0] ? member.sample.positions[0].position : '',
    assignedPositionLabel: member.sample && member.sample.positions && member.sample.positions[0] ? member.sample.positions[0].label : '',
    sample: member.sample,
    commonChampions: (member.sample && member.sample.commonChampions) || [],
    loading: false,
  })),
  theirTeam: [],
}

const DEMO_PANELS = {
  select: DEMO_SELECT_PANEL,
  ingame: DEMO_GAME_PANEL,
  match: DEMO_LOBBY_PANEL,
}

const DEMO_STATES = {
  select: DEMO_SELECT_STATE,
  ingame: DEMO_GAME_STATE,
  match: DEMO_MATCH_STATE,
}

const LOBBY_PHASES = ['Lobby', 'Matchmaking', 'ReadyCheck']

function FloatApp() {
  const [state, setState] = useState(null)
  const [panel, setPanel] = useState(null)
  const [expandedLocal, setExpandedLocal] = useState(null)
  const [toast, setToast] = useState(null)
  const [pendingId, setPendingId] = useState(null)
  const [layoutTick, setLayoutTick] = useState(0)
  const toastTimer = useRef(null)
  const rootRef = useRef(null)
  const demo = typeof window !== 'undefined' && !window.float
  const demoStage = typeof window !== 'undefined'
    ? (new URLSearchParams(window.location.search).get('stage') || 'select')
    : 'select'
  const demoExpanded = typeof window !== 'undefined' && /[?&]expanded=1(?:&|$)/.test(window.location.search)

  const showToast = useCallback((text) => {
    setToast(text)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 3600)
  }, [])

  useEffect(() => {
    if (demo) {
      const key = DEMO_STATES[demoStage] ? demoStage : 'select'
      setState({ ...DEMO_STATES[key], expanded: demoExpanded })
      setPanel(DEMO_PANELS[key] ? { ...DEMO_PANELS[key], settings: (DEMO_PANELS[key] && DEMO_PANELS[key].settings) || {} } : null)
      return undefined
    }
    if (!window.float) return undefined
    let mounted = true
    window.float.getState().then((result) => {
      if (mounted && result) setState(result.ok && result.data ? result.data : result)
    }).catch(() => {})
    const offState = window.float.onState((next) => setState(next))
    const offPanel = window.float.onPanel((next) => setPanel(next))
    const offResult = window.float.onSuggestResult((result) => {
      setPendingId(null)
      if (result && result.ok) showToast('已发送：' + (result.lines || []).join(' / '))
      else showToast('发送失败：' + ((result && result.error) || '未知错误'))
    })
    return () => {
      mounted = false
      if (typeof offState === 'function') offState()
      if (typeof offPanel === 'function') offPanel()
      if (typeof offResult === 'function') offResult()
    }
  }, [demo, demoExpanded, demoStage, showToast])

  useEffect(() => {
    if (state && state.expanded != null && expandedLocal != null && state.expanded === expandedLocal) setExpandedLocal(null)
  }, [state, expandedLocal])

  const effectiveExpanded = expandedLocal != null ? expandedLocal : !!(state && state.expanded)

  useEffect(() => {
    if (!effectiveExpanded || demo) return
    if (panel) return
    if (window.float && typeof window.float.getPanel === 'function') {
      window.float.getPanel().then((result) => {
        if (result && result.ok && result.data) setPanel(result.data)
      }).catch(() => {})
    }
  }, [effectiveExpanded, panel, demo])

  // 悬浮窗按真实内容调整尺寸：收起时贴合小胶囊，展开时下方面板单独占一块并贴合高度
  const lastSizeRef = useRef({ width: 0, height: 0 })
  useEffect(() => {
    if (demo || !window.float || typeof window.float.resize !== 'function') return undefined
    const root = rootRef.current
    if (!root) return undefined
    let timer = null
    const measure = () => {
      const pill = root.querySelector('.fl-pill')
      if (!pill) return
      const pillRect = pill.getBoundingClientRect()
      let width
      let height
      if (!effectiveExpanded) {
        width = Math.ceil(pillRect.width) + 2
        height = Math.ceil(pillRect.height) + 2
      } else {
        const panelEl = root.querySelector('.fl-panel')
        if (!panelEl) return
        const panelRect = panelEl.getBoundingClientRect()
        width = 640
        height = Math.ceil(panelRect.bottom - pillRect.top) + 2
      }
      if (lastSizeRef.current.width === width && lastSizeRef.current.height === height) return
      lastSizeRef.current = { width, height }
      window.float.resize({ width, height })
    }
    const schedule = () => {
      clearTimeout(timer)
      timer = setTimeout(measure, 40)
    }
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null
    if (observer) observer.observe(root)
    schedule()
    return () => {
      clearTimeout(timer)
      if (observer) observer.disconnect()
    }
  }, [demo, effectiveExpanded, panel, state, layoutTick])

  const toggleExpanded = useCallback(() => {
    const next = !effectiveExpanded
    setExpandedLocal(next)
    if (demo) {
      setState((prev) => (prev ? { ...prev, expanded: next } : prev))
      setExpandedLocal(null)
      return
    }
    Promise.resolve(window.float?.setExpanded?.(next)).then(() => setLayoutTick((tick) => tick + 1)).catch(() => {})
  }, [effectiveExpanded, demo])

  const toggleAutomation = useCallback(async (key, next) => {
    if (demo) {
      setState((prev) => {
        if (!prev) return prev
        if (key === 'autoAccept') return { ...prev, autoAccept: { ...prev.autoAccept, enabled: next } }
        return { ...prev, autoStart: { ...prev.autoStart, enabled: next } }
      })
      return
    }
    try {
      const result = await window.float?.toggleAutomation?.(key, next)
      if (result && result.ok === false) showToast(result.error || '保存失败')
    } catch (e) {
      showToast(e.message || '保存失败')
    }
  }, [demo, showToast])

  const onSend = useCallback(async (member) => {
    if (demo) {
      showToast('演示模式：将发送 ' + member.championName + ' 的分路建议')
      return
    }
    setPendingId(member.championId)
    try {
      const result = await window.float.suggest(member.championId)
      const payload = result && result.ok ? result.data : result
      setPendingId(null)
      if (payload && payload.ok) showToast('已发送：' + (payload.lines || []).join(' / '))
      else showToast('发送失败：' + ((payload && payload.error) || '未知错误'))
    } catch (error) {
      setPendingId(null)
      showToast('发送失败：' + (error.message || String(error)))
    }
  }, [demo, showToast])

  if (!state) return null

  const settings = (panel && panel.settings) || {}
  return (
    <div ref={rootRef} style={{ width: '100%', height: '100%' }}>
      <CapsuleView
        state={state}
        panel={panel}
        expanded={effectiveExpanded}
        settings={settings}
        onToggleExpanded={toggleExpanded}
        onToggleAutomation={toggleAutomation}
        onSend={onSend}
        pendingChampionId={pendingId}
      />
      {toast ? <div className="fl-toast">{toast}</div> : null}
    </div>
  )
}

createRoot(document.getElementById('float-root')).render(<FloatApp />)
