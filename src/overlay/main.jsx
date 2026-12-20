import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './overlay.css'

const DESIGN_W = 1600
const DESIGN_H = 900

const DEMO_STATE = {
  active: true,
  queueId: 420,
  side: 'blue',
  sideLabel: '蓝色方（左下侧）',
  settings: { showTeammates: true, showEnemies: true, showSide: true, showItems: true, showCommonChampions: true, xOffset: 0, yOffset: 0, scale: 1 },
  myTeam: [
    {
      cellId: 2, puuid: 'p2', isSelf: false, championForStats: 105, currentChampionName: '潮汐海灵', commonChampions: [],
      sample: {
        limit: 50, games: 50, wins: 28, losses: 22, winRate: 0.56, available: true,
        positions: [{ position: 'MIDDLE', label: '中路', games: 45, share: 0.9 }, { position: 'JUNGLE', label: '打野', games: 5, share: 0.1 }],
        currentChampion: { championId: 105, games: 6, wins: 4, losses: 2, winRate: 0.67, akariScore: 5.2 },
        buildTendency: { ad: 0, ap: 72, tank: 28, samples: 6, empty: false, basis: 'champion' },
        commonChampions: [{ championId: 103, name: '阿狸', games: 9, wins: 5, winRate: 0.56 }, { championId: 157, name: '亚索', games: 7, wins: 4, winRate: 0.57 }, { championId: 11, name: '易', games: 5, wins: 3, winRate: 0.6 }],
      },
    },
    {
      cellId: 3, puuid: 'p3', isSelf: false, championForStats: 120, currentChampionName: '战争之影', commonChampions: [],
      sample: {
        limit: 50, games: 50, wins: 22, losses: 28, winRate: 0.44, available: true,
        positions: [{ position: 'JUNGLE', label: '打野', games: 50, share: 1 }],
        currentChampion: { championId: 120, games: 5, wins: 3, losses: 2, winRate: 0.6, akariScore: 4.8 },
        buildTendency: { ad: 64, ap: 0, tank: 36, samples: 5, empty: false, basis: 'champion' },
        commonChampions: [{ championId: 64, name: '盲僧', games: 8, wins: 5, winRate: 0.62 }, { championId: 86, name: '盖伦', games: 6, wins: 2, winRate: 0.33 }, { championId: 238, name: '劫', games: 4, wins: 2, winRate: 0.5 }],
      },
    },
    {
      cellId: 4, puuid: 'p4', isSelf: false, championForStats: 69, currentChampionName: '魔蛇之拥', commonChampions: [],
      sample: {
        limit: 50, games: 0, wins: 0, losses: 0, winRate: 0, available: false,
        positions: [], currentChampion: { championId: 69, games: 0, wins: 0, losses: 0, winRate: 0, akariScore: 0 },
        buildTendency: { ad: 0, ap: 0, tank: 0, samples: 0, empty: true, basis: 'none' },
        commonChampions: [],
      },
    },
    {
      cellId: 5, puuid: 'p5', isSelf: false, championForStats: 875, currentChampionName: '腕豪', commonChampions: [],
      sample: {
        limit: 50, games: 50, wins: 20, losses: 30, winRate: 0.4, available: true,
        positions: [{ position: 'TOP', label: '上路', games: 48, share: 0.96 }, { position: 'JUNGLE', label: '打野', games: 2, share: 0.04 }],
        currentChampion: { championId: 875, games: 0, wins: 0, losses: 0, winRate: 0, akariScore: 0 },
        buildTendency: { ad: 0, ap: 0, tank: 0, samples: 0, empty: true, basis: 'none' },
        commonChampions: [{ championId: 86, name: '盖伦', games: 9, wins: 4, winRate: 0.44 }, { championId: 92, name: '锐雯', games: 7, wins: 3, winRate: 0.43 }, { championId: 777, name: '永恩', games: 5, wins: 2, winRate: 0.4 }],
      },
    },
  ],
  theirTeam: [
    { cellId: 6, championId: 119, championName: '德莱文', assignedPositionLabel: '', suggestionReady: true, opgg: { roles: [{ role: 'ADC', roleLabel: '下路', tier: 'T5', roleRate: 0.93, play: 3305, winRate: 0.49, counters: [{ championId: 115, name: '吉格斯' }, { championId: 429, name: '卡莉丝塔' }, { championId: 15, name: '希维尔' }] }] } },
    { cellId: 7, championId: 777, championName: '永恩', assignedPositionLabel: '', suggestionReady: true, opgg: { roles: [{ role: 'TOP', roleLabel: '上路', tier: 'T3', roleRate: 0.5, play: 17565, winRate: 0.5, counters: [{ championId: 17, name: '提莫' }, { championId: 164, name: '卡蜜尔' }, { championId: 62, name: '孙悟空' }] }, { role: 'MID', roleLabel: '中路', tier: 'T2', roleRate: 0.48, play: 16555, winRate: 0.48, counters: [{ championId: 161, name: '维克兹' }, { championId: 234, name: '佛耶戈' }, { championId: 711, name: '薇古丝' }] }] } },
    { cellId: 8, championId: 0, championName: '', suggestionReady: false, opgg: null },
    { cellId: 9, championId: 0, championName: '', suggestionReady: false, opgg: null },
    { cellId: 10, championId: 0, championName: '', suggestionReady: false, opgg: null },
  ],
}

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

function ChampImg({ id, size = 17 }) {
  const [failed, setFailed] = useState(false)
  if (!id || failed) return <span className="ov-champ-fallback" style={{ width: size, height: size }} />
  return <img className="ov-champ-img" src={champIcon(id)} width={size} height={size} alt="" draggable={false} onError={() => setFailed(true)} />
}

function TeammateRow({ member, settings }) {
  const sample = member.sample
  if (!sample) {
    return (
      <article className="ov-mate">
        <div className="ov-loading">{member.puuid ? '读取近期战绩…' : '无玩家信息'}</div>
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
      <article className="ov-mate is-empty">
        <div className="ov-head">
          <span className="ov-record is-dim">—</span>
          <span className="ov-scope">近 <b>{limit}</b> 场<span className="ov-scope-note">暂无记录</span></span>
        </div>
        <div className="ov-pos"><span className="ov-note">位置未知</span></div>
        <div className="ov-champ">
          {member.currentChampionName
            ? <><b>{member.currentChampionName}</b><span className="ov-note">暂无近期战绩</span></>
            : <span className="ov-note">等待选择英雄</span>}
        </div>
      </article>
    )
  }

  let champContent
  if (!member.currentChampionName) {
    champContent = <span className="ov-note">等待选择英雄</span>
  } else if (!current || Number(current.games) <= 0) {
    champContent = <><b>{member.currentChampionName}</b><span className="ov-note">近 {limit} 场未玩</span></>
  } else {
    const cw = Number(current.wins) || 0
    const cl = Number(current.losses) || 0
    champContent = (
      <>
        <b>{member.currentChampionName}</b>
        <span>{Number(current.games)}场</span>
        <span className="ov-sep">·</span>
        <span className={cw >= cl ? 'up' : 'down'}>{cw}胜{cl}负</span>
        <span className="ov-sep">·</span>
        <span className="ov-score">{Number(current.akariScore || 0).toFixed(1)}分</span>
      </>
    )
  }

  const shownPositions = positions.slice(0, 2)

  const showBuild = settings.showItems !== false && tendency && !tendency.empty
  const showCommon = settings.showCommonChampions !== false && common.length > 0

  return (
    <article className={'ov-mate' + (losses > wins ? ' is-down' : '')}>
      <div className="ov-head">
        <span className="ov-record"><b className={wins > 0 ? 'up' : 'is-dim'}> {wins}胜</b><b className={losses > 0 ? 'down' : 'is-dim'}>{losses}负</b></span>
        <span className="ov-scope">近 <b>{limit}</b> 场</span>
      </div>
      <div className="ov-pos">
        {shownPositions.length
          ? shownPositions.map((pos, index) => (
              <React.Fragment key={pos.position || index}>
                {index ? ' · ' : ''}{pos.label} {pct(pos.share)}
              </React.Fragment>
            ))
          : <span className="ov-note">位置未知</span>}
      </div>
      <div className="ov-champ">{champContent}</div>
      {showBuild ? (
        <div className="ov-build" title={`出装倾向：AD ${tendency.ad}% · AP ${tendency.ap}% · 肉 ${tendency.tank}%（仅统计当前英雄近 ${limit} 场里的 ${tendency.samples || 0} 场）`}>
          <span className="ad">AD {tendency.ad}</span>
          <span className="ap">AP {tendency.ap}</span>
          <span className="tank">肉 {tendency.tank}</span>
          <span className="ov-bbar"><i className="ad" style={{ width: `${tendency.ad}%` }} /><i className="ap" style={{ width: `${tendency.ap}%` }} /><i className="tank" style={{ width: `${tendency.tank}%` }} /></span>
        </div>
      ) : null}
      {showCommon ? (
        <div className="ov-common" title={common.map((c) => `${c.name} ${c.games}场 ${Number(c.wins) || Math.round((Number(c.games) || 0) * (Number(c.winRate) || 0))}胜${Math.max(0, (Number(c.games) || 0) - (Number(c.wins) || Math.round((Number(c.games) || 0) * (Number(c.winRate) || 0))))}负`).join(' / ')}>
          {common.slice(0, 3).map((c) => (
            <span key={c.championId} className="ov-common-item">
              <ChampImg id={c.championId} size={17} />
              <em>{c.games}场</em>
            </span>
          ))}
        </div>
      ) : null}
    </article>
  )
}

function EnemyRow({ member, pending, onSend }) {
  if (!member.championId) return <div className="ov-enemy is-empty" aria-hidden="true" />
  const roles = member.opgg && Array.isArray(member.opgg.roles) ? member.opgg.roles : []
  const primary = roles[0] || null
  const counters = primary ? primary.counters || [] : []
  const ready = !!(member.suggestionReady && primary)
  const roleText = roles.length
    ? (roles.length > 1
      ? roles.slice(0, 2).map((r) => `${r.roleLabel}${r.tier ? ` ${r.tier}` : ''} ${pct(r.roleRate)}`).join(' · ')
      : `${primary.roleLabel} ${pct(primary.roleRate)}`)
    : ''
  const suggestionText = ready
    ? `${member.championName}，${primary.roleLabel}${primary.tier || ''}，建议选择：${counters.map((c) => c.name).join('、') || '暂无克制数据'}`
    : '暂无可用数据'
  return (
    <article className="ov-enemy">
      <div className="ov-ehead">
        <ChampImg id={member.championId} size={18} />
        <b title={member.championName}>{member.championName}</b>
        {primary && primary.tier ? <span className={'ov-tier ' + tierClass(primary.tier)}>{primary.tier}</span> : null}
        <span className="ov-egrow" />
        <button
          type="button"
          className="ov-send-btn"
          data-interactive="true"
          disabled={!ready || pending}
          title={ready ? `发送：${suggestionText}` : suggestionText}
          onClick={() => onSend(member)}
        >
          {pending ? '发送中…' : '发送建议'}
        </button>
      </div>
      {!member.opgg ? (
        <div className="ov-eline ov-loading">读取韩服数据…</div>
      ) : roles.length ? (
        <>
          <div className="ov-eline ov-pos" title={roles.map((r) => `${r.roleLabel} ${pct(r.roleRate)} · 出场 ${r.play || 0}`).join(' / ')}>{roleText}</div>
          <div className="ov-eline ov-counters" title={`克制：${counters.map((c) => c.name).join('、') || '暂无'}`}>克制 {counters.map((c) => c.name).join('、') || '暂无'}</div>
        </>
      ) : (
        <div className="ov-eline ov-note">暂无韩服数据</div>
      )}
      {member.assignedPositionLabel ? <div className="ov-eline ov-assigned">客户端分路：{member.assignedPositionLabel}</div> : null}
    </article>
  )
}

function OverlayApp() {
  const [state, setState] = useState(null)
  const [prefs, setPrefs] = useState({ xOffset: 0, yOffset: 0, scale: 1 })
  const [pendingId, setPendingId] = useState(null)
  const [toast, setToast] = useState(null)
  const [dims, setDims] = useState({ w: window.innerWidth, h: window.innerHeight })
  const interactiveRef = useRef(false)
  const toastTimer = useRef(null)

  useEffect(() => {
    const demo = typeof location !== 'undefined' && /[?&]demo=1/.test(location.search)
    if (!window.overlay || demo) {
      setState(DEMO_STATE)
      return undefined
    }
    let mounted = true
    window.overlay.getState().then((result) => {
      if (mounted && result && result.ok && result.data) setState(result.data)
    }).catch(() => {})
    const offState = window.overlay.onState((next) => setState(next))
    const offPrefs = window.overlay.onPrefs ? window.overlay.onPrefs((next) => setPrefs(next || {})) : null
    const offResult = window.overlay.onSuggestResult ? window.overlay.onSuggestResult((result) => {
      setPendingId(null)
      if (result && result.ok) showToast('已发送：' + (result.lines || []).join(' / '))
      else showToast('发送失败：' + ((result && result.error) || '未知错误'))
    }) : null
    return () => {
      mounted = false
      if (typeof offState === 'function') offState()
      if (typeof offPrefs === 'function') offPrefs()
      if (typeof offResult === 'function') offResult()
    }
  }, [])

  useEffect(() => {
    const onResize = () => setDims({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const showToast = useCallback((text) => {
    setToast(text)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 3600)
  }, [])

  const setInteractive = useCallback((flag) => {
    if (interactiveRef.current === flag) return
    interactiveRef.current = flag
    if (window.overlay && typeof window.overlay.setInteractive === 'function') {
      window.overlay.setInteractive(flag).catch(() => {})
    }
  }, [])

  const onMouseMove = useCallback((event) => {
    const interactive = !!(event.target && event.target.closest && event.target.closest('[data-interactive]'))
    setInteractive(interactive)
  }, [setInteractive])

  const onMouseLeave = useCallback(() => setInteractive(false), [setInteractive])

  const onSend = useCallback(async (member) => {
    if (!window.overlay || typeof window.overlay.suggest !== 'function') {
      showToast('演示模式：将发送 ' + member.championName + ' 的分路建议')
      return
    }
    setPendingId(member.championId)
    try {
      const result = await window.overlay.suggest(member.championId)
      const payload = result && result.ok ? result.data : result
      setPendingId(null)
      if (payload && payload.ok) showToast('已发送：' + (payload.lines || []).join(' / '))
      else showToast('发送失败：' + ((payload && payload.error) || '未知错误'))
    } catch (error) {
      setPendingId(null)
      showToast('发送失败：' + (error.message || String(error)))
    }
  }, [showToast])

  const scale = useMemo(() => Math.min(dims.w / DESIGN_W, dims.h / DESIGN_H) || 1, [dims])
  const settings = (state && state.settings) || {}
  const xOffset = Number(settings.xOffset ?? prefs.xOffset) || 0
  const yOffset = Number(settings.yOffset ?? prefs.yOffset) || 0
  const userScale = Number(settings.scale ?? prefs.scale) || 1

  if (!state || !state.active) return null

  const mates = (state.myTeam || []).filter((member) => !member.isSelf)
  const enemies = state.theirTeam || []

  return (
    <div className="ov-root" onMouseMove={onMouseMove} onMouseLeave={onMouseLeave}>
      <div
        className="ov-canvas"
        style={{
          width: DESIGN_W,
          height: DESIGN_H,
          transform: `scale(${scale * userScale}) translate(${xOffset}px, ${yOffset}px)`,
        }}
      >
        {settings.showSide !== false && state.sideLabel ? (
          <div className={'ov-side is-' + state.side}><i />我方：{state.sideLabel}</div>
        ) : null}
        {settings.showTeammates !== false ? (
          <section className="ov-team ov-mates" aria-label="队友近期状态">
            {mates.map((member) => (
              <TeammateRow key={member.cellId || member.puuid} member={member} settings={settings} />
            ))}
          </section>
        ) : null}
        {settings.showEnemies !== false ? (
          <section className="ov-enemies" aria-label="敌方建议">
            {enemies.map((member, index) => (
              <EnemyRow key={member.cellId || index} member={member} pending={pendingId === member.championId} onSend={onSend} />
            ))}
          </section>
        ) : null}
        {toast ? <div className="ov-toast" data-interactive="true">{toast}</div> : null}
      </div>
    </div>
  )
}

createRoot(document.getElementById('overlay-root')).render(<OverlayApp />)
