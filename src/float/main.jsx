import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './float.css'

const DEMO_CAPSULE = {
  visible: true,
  expanded: false,
  phase: 'ChampSelect',
  phaseLabel: '英雄选择',
  countdownSec: 61,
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

const DEMO_PANEL = {
  active: true,
  queueId: 420,
  side: 'blue',
  sideLabel: '蓝色方（左下侧）',
  settings: { showItems: true, showCommonChampions: true },
  myTeam: [
    {
      cellId: 1, puuid: 'self', isSelf: true, championForStats: 103, currentChampionName: '阿狸', commonChampions: [],
      sample: {
        limit: 50, games: 50, wins: 28, losses: 22, available: true,
        positions: [{ position: 'MIDDLE', label: '中路', games: 42, share: 0.84 }, { position: 'UTILITY', label: '辅助', games: 8, share: 0.16 }],
        currentChampion: { championId: 103, games: 10, wins: 6, losses: 4, akariScore: 5.4 },
        buildTendency: { ad: 0, ap: 82, tank: 18, samples: 10, empty: false, basis: 'champion' },
        commonChampions: [{ championId: 103, name: '阿狸', games: 10, wins: 6, winRate: 0.6 }, { championId: 157, name: '亚索', games: 7, wins: 4, winRate: 0.57 }, { championId: 11, name: '易', games: 5, wins: 3, winRate: 0.6 }],
      },
    },
    {
      cellId: 2, puuid: 'p2', isSelf: false, championForStats: 105, currentChampionName: '潮汐海灵', commonChampions: [],
      sample: {
        limit: 50, games: 50, wins: 26, losses: 24, available: true,
        positions: [{ position: 'MIDDLE', label: '中路', games: 45, share: 0.9 }, { position: 'JUNGLE', label: '打野', games: 5, share: 0.1 }],
        currentChampion: { championId: 105, games: 6, wins: 4, losses: 2, akariScore: 5.2 },
        buildTendency: { ad: 0, ap: 72, tank: 28, samples: 6, empty: false, basis: 'champion' },
        commonChampions: [{ championId: 103, name: '阿狸', games: 9, wins: 5, winRate: 0.56 }, { championId: 157, name: '亚索', games: 7, wins: 4, winRate: 0.57 }, { championId: 11, name: '易', games: 5, wins: 3, winRate: 0.6 }],
      },
    },
    {
      cellId: 3, puuid: 'p3', isSelf: false, championForStats: 120, currentChampionName: '战争之影', commonChampions: [],
      sample: {
        limit: 50, games: 50, wins: 22, losses: 28, available: true,
        positions: [{ position: 'JUNGLE', label: '打野', games: 50, share: 1 }],
        currentChampion: { championId: 120, games: 5, wins: 3, losses: 2, akariScore: 4.8 },
        buildTendency: { ad: 64, ap: 0, tank: 36, samples: 5, empty: false, basis: 'champion' },
        commonChampions: [{ championId: 64, name: '盲僧', games: 8, wins: 5, winRate: 0.62 }, { championId: 86, name: '盖伦', games: 6, wins: 2, winRate: 0.33 }, { championId: 238, name: '劫', games: 4, wins: 2, winRate: 0.5 }],
      },
    },
    {
      cellId: 4, puuid: 'p4', isSelf: false, championForStats: 69, currentChampionName: '魔蛇之拥', commonChampions: [],
      sample: {
        limit: 50, games: 0, wins: 0, losses: 0, available: false,
        positions: [], currentChampion: { championId: 69, games: 0, wins: 0, losses: 0, akariScore: 0 },
        buildTendency: { ad: 0, ap: 0, tank: 0, samples: 0, empty: true, basis: 'none' },
        commonChampions: [],
      },
    },
    {
      cellId: 5, puuid: 'p5', isSelf: false, championForStats: 875, currentChampionName: '腕豪', commonChampions: [],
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
    { cellId: 8, championId: 0, championName: '', suggestionReady: false, opgg: null },
    { cellId: 9, championId: 0, championName: '', suggestionReady: false, opgg: null },
    { cellId: 10, championId: 0, championName: '', suggestionReady: false, opgg: null },
  ],
}

const LOBBY_PHASES = ['Lobby', 'Matchmaking', 'ReadyCheck']

function pct(value) {
  return `${Math.round((Number(value) || 0) * 100)}%`
}

function champIcon(id) {
  return id ? `lcu://lol-game-data/assets/v1/champion-icons/${id}.png` : ''
}

function tierClass(tier) {
  const n = Number(String(tier || '').replace(/[^0-9]/g, ''))
  if (n === 1) return 'is-t1'
  if (n === 2) return 'is-t2'
  if (n === 3) return 'is-t3'
  if (n === 4) return 'is-t4'
  return 'is-t5'
}

function ChampImg({ id, size = 18 }) {
  const [failed, setFailed] = useState(false)
  if (!id || failed) return <span className="fl-champ-fallback" style={{ width: size, height: size }} />
  return <img className="fl-champ-img" src={champIcon(id)} width={size} height={size} alt="" draggable={false} onError={() => setFailed(true)} />
}

function TeammatePanelRow({ member, settings }) {
  const sample = member.sample
  const selfTag = member.isSelf ? <i className="fl-me">我</i> : null
  if (!sample) {
    return (
      <article className="fl-mate is-loading">
        <div className="fl-mate-head">{selfTag}<span className="fl-record is-dim">…</span><span className="fl-scope">{member.puuid ? '读取近期战绩…' : '无玩家信息'}</span></div>
      </article>
    )
  }
  const limit = Number(sample.limit) || 50
  const games = Number(sample.games) || 0
  const wins = Number(sample.wins) || 0
  const losses = Number(sample.losses) || 0
  const positions = Array.isArray(sample.positions) ? sample.positions : []
  const common = Array.isArray(member.commonChampions) && member.commonChampions.length
    ? member.commonChampions
    : (Array.isArray(sample.commonChampions) ? sample.commonChampions : [])
  const tendency = sample.buildTendency
  const current = sample.currentChampion
  if (games <= 0) {
    return (
      <article className="fl-mate is-empty">
        <div className="fl-mate-head">
          {selfTag}
          <span className="fl-record is-dim">—</span>
          <span className="fl-scope">近 <b>{limit}</b> 场<span className="fl-scope-note">暂无记录</span></span>
        </div>
        <div className="fl-pos"><span className="fl-note">位置未知</span></div>
        <div className="fl-champ">
          {member.currentChampionName
            ? <><b>{member.currentChampionName}</b><span className="fl-note">暂无近期战绩</span></>
            : <span className="fl-note">等待选择英雄</span>}
        </div>
      </article>
    )
  }
  let champContent
  if (!member.currentChampionName) {
    champContent = <span className="fl-note">等待选择英雄</span>
  } else if (!current || Number(current.games) <= 0) {
    champContent = <><b>{member.currentChampionName}</b><span className="fl-note">近 {limit} 场未玩</span></>
  } else {
    const cw = Number(current.wins) || 0
    const cl = Number(current.losses) || 0
    champContent = (
      <>
        <b>{member.currentChampionName}</b>
        <span>{Number(current.games)}场</span>
        <span className="fl-sep">·</span>
        <span className={cw >= cl ? 'up' : 'down'}>{cw}胜{cl}负</span>
        <span className="fl-sep">·</span>
        <span className="fl-score">{Number(current.akariScore || 0).toFixed(1)}分</span>
      </>
    )
  }
  const shownPositions = positions.slice(0, 2)
  const showBuild = settings.showItems !== false && tendency && !tendency.empty
  const showCommon = settings.showCommonChampions !== false && common.length > 0
  return (
    <article className={'fl-mate' + (losses > wins ? ' is-down' : '')}>
      <div className="fl-mate-head">
        {selfTag}
        <span className="fl-record"><b className={wins > 0 ? 'up' : 'is-dim'}>{wins}胜</b><b className={losses > 0 ? 'down' : 'is-dim'}>{losses}负</b></span>
        <span className="fl-scope">近 <b>{limit}</b> 场</span>
      </div>
      <div className="fl-pos">
        {shownPositions.length
          ? shownPositions.map((pos, index) => (
              <React.Fragment key={pos.position || index}>
                {index ? ' · ' : ''}{pos.label} {pct(pos.share)}
              </React.Fragment>
            ))
          : <span className="fl-note">位置未知</span>}
      </div>
      <div className="fl-champ">{champContent}</div>
      {showBuild ? (
        <div className="fl-build" title={`出装倾向：AD ${tendency.ad}% · AP ${tendency.ap}% · 肉 ${tendency.tank}%（仅当前英雄）`}>
          <span className="ad">AD {tendency.ad}</span>
          <span className="ap">AP {tendency.ap}</span>
          <span className="tank">肉 {tendency.tank}</span>
          <span className="fl-bbar"><i className="ad" style={{ width: `${tendency.ad}%` }} /><i className="ap" style={{ width: `${tendency.ap}%` }} /><i className="tank" style={{ width: `${tendency.tank}%` }} /></span>
        </div>
      ) : null}
      {showCommon ? (
        <div className="fl-common">
          {common.slice(0, 3).map((c) => (
            <span key={c.championId} className="fl-common-item" title={c.name}>
              <ChampImg id={c.championId} size={18} />
              <em>{c.games}场</em>
            </span>
          ))}
        </div>
      ) : null}
    </article>
  )
}

function EnemyPanelRow({ member, pending, onSend }) {
  if (!member.championId) {
    return (
      <article className="fl-enemy is-empty">
        <span className="fl-note">尚未选择英雄</span>
      </article>
    )
  }
  const roles = member.opgg && Array.isArray(member.opgg.roles) ? member.opgg.roles : []
  const primary = roles[0] || null
  const counters = primary ? primary.counters || [] : []
  const ready = !!(member.suggestionReady && primary)
  const roleText = roles.length
    ? (roles.length > 1
      ? roles.slice(0, 2).map((r) => `${r.roleLabel}${r.tier ? ` ${r.tier}` : ''} ${pct(r.roleRate)}`).join(' · ')
      : `常用 ${primary.roleLabel} ${pct(primary.roleRate)}`)
    : ''
  return (
    <article className="fl-enemy">
      <div className="fl-enemy-head">
        <ChampImg id={member.championId} size={20} />
        <b title={member.championName}>{member.championName}</b>
        {primary && primary.tier ? <span className={'fl-tier ' + tierClass(primary.tier)}>{primary.tier}</span> : null}
        <span className="fl-grow" />
        <button
          type="button"
          className="fl-send-btn"
          disabled={!ready || pending}
          title={ready ? `发送：${member.championName}，${primary.roleLabel}${primary.tier || ''}，建议选择：${counters.map((c) => c.name).join('、') || '暂无克制数据'}` : '暂无可用数据'}
          onClick={() => onSend(member)}
        >
          {pending ? '发送中…' : '发送建议'}
        </button>
      </div>
      {!member.opgg ? (
        <div className="fl-eline fl-loading">读取韩服数据…</div>
      ) : roles.length ? (
        <>
          <div className="fl-eline fl-pos">{roleText}</div>
          <div className="fl-eline fl-counters">克制 {counters.map((c) => c.name).join('、') || '暂无'}</div>
        </>
      ) : (
        <div className="fl-eline fl-note">暂无韩服数据</div>
      )}
    </article>
  )
}

function capsuleSummary(state) {
  const pb = state.pickBan || {}
  if (state.phase === 'ChampSelect') {
    const picks = (pb.picks || []).slice(0, 2).map((row) => `${row.roleLabel} ${row.champions.slice(0, 2).join('/')}`).join(' · ')
    const bans = (pb.bans || []).slice(0, 2).join('、')
    return `预选 ${picks || '未配置'}${bans ? ` · 预搬 ${bans}` : ''}`
  }
  if (LOBBY_PHASES.includes(state.phase)) return ''
  return ''
}

function FloatApp() {
  const [state, setState] = useState(null)
  const [panel, setPanel] = useState(null)
  const [expandedLocal, setExpandedLocal] = useState(null)
  const [toast, setToast] = useState(null)
  const [pendingId, setPendingId] = useState(null)
  const toastTimer = useRef(null)
  const demo = typeof window !== 'undefined' && !window.float

  const showToast = useCallback((text) => {
    setToast(text)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 3600)
  }, [])

  useEffect(() => {
    if (demo) {
      setState(DEMO_CAPSULE)
      setPanel(DEMO_PANEL)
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
  }, [demo, showToast])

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

  const toggleExpanded = useCallback(() => {
    const next = !effectiveExpanded
    setExpandedLocal(next)
    if (demo) {
      setState((prev) => (prev ? { ...prev, expanded: next } : prev))
      setExpandedLocal(null)
      return
    }
    window.float?.setExpanded?.(next)?.catch?.(() => {})
  }, [effectiveExpanded, demo])

  const toggleAutomation = useCallback(async (key, next) => {
    if (demo) {
      setState((prev) => (prev ? { ...prev, [key === 'autoAccept' ? 'autoAccept' : 'autoStart']: { ...prev[key === 'autoAccept' ? 'autoAccept' : 'autoStart'], enabled: next } } : prev))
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

  const inLobby = LOBBY_PHASES.includes(state.phase)
  const summary = capsuleSummary(state)
  const dotClass = state.phase === 'ReadyCheck' || state.readyCheckPending ? 'is-alert' : (state.phase === 'ChampSelect' ? 'is-select' : (inLobby ? 'is-lobby' : 'is-idle'))
  const settings = (panel && panel.settings) || {}

  return (
    <div className={'fl-root' + (effectiveExpanded ? ' is-expanded' : '')}>
      <header className="fl-pill">
        <span className={'fl-dot ' + dotClass} />
        <b className="fl-phase">{state.phaseLabel || '未连接'}</b>
        {state.countdownSec > 0 ? <span className="fl-count">{state.countdownSec}s</span> : null}
        {inLobby ? (
          <div className="fl-toggles">
            <button type="button" className={'fl-chip' + (state.autoAccept && state.autoAccept.enabled ? ' is-on' : '') + (state.readyCheckPending ? ' is-alert' : '')} title="自动接受对局" onClick={() => toggleAutomation('autoAccept', !(state.autoAccept && state.autoAccept.enabled))}>
              <i />自动接受
            </button>
            <button type="button" className={'fl-chip' + (state.autoStart && state.autoStart.enabled ? ' is-on' : '')} title={state.autoStart && state.autoStart.leader ? '自动开始匹配（房主时生效）' : '自动开始匹配（仅房主生效）'} onClick={() => toggleAutomation('autoStartMatchmaking', !(state.autoStart && state.autoStart.enabled))}>
              <i />自动匹配
            </button>
          </div>
        ) : null}
        {state.phase === 'ChampSelect' ? <span className="fl-summary" title={summary}>{summary}</span> : null}
        <span className="fl-grow" />
        <button type="button" className="fl-expand" title={effectiveExpanded ? '收起' : '展开双方 5 人信息'} onClick={toggleExpanded}>
          {effectiveExpanded ? '收起' : '展开'}
          <i>{effectiveExpanded ? '▴' : '▾'}</i>
        </button>
      </header>
      {effectiveExpanded ? (
        <div className="fl-panel">
          <div className="fl-meta">
            <span>我方：{state.sideLabel || '阵营未知'}</span>
            <span>预选预搬：{state.pickBan && state.pickBan.enabled ? state.pickBan.modeLabel : '未开启'}</span>
            <span>口径：最近 {Math.max(...((panel && panel.myTeam || []).map((m) => Number(m.sample && m.sample.limit) || 0)), 0) || 50} 场</span>
          </div>
          {!panel || !panel.active ? (
            <div className="fl-panel-empty">{state.phase === 'ChampSelect' ? '正在读取双方信息…' : '进入选人后显示双方 5 人信息'}</div>
          ) : (
            <div className="fl-columns">
              <section className="fl-col">
                <h4>我方 <small>{(panel.myTeam || []).length} 人</small></h4>
                <div className="fl-list">
                  {(panel.myTeam || []).map((member) => (
                    <TeammatePanelRow key={member.cellId || member.puuid} member={member} settings={settings} />
                  ))}
                </div>
              </section>
              <section className="fl-col">
                <h4>敌方 <small>{(panel.theirTeam || []).length} 人</small></h4>
                <div className="fl-list">
                  {(panel.theirTeam || []).map((member, index) => (
                    <EnemyPanelRow key={member.cellId || index} member={member} pending={pendingId === member.championId} onSend={onSend} />
                  ))}
                </div>
              </section>
            </div>
          )}
        </div>
      ) : null}
      {toast ? <div className="fl-toast">{toast}</div> : null}
    </div>
  )
}

createRoot(document.getElementById('float-root')).render(<FloatApp />)
