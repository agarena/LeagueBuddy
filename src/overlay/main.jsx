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
      cellId: 1, puuid: 'p1', isSelf: false, championForStats: 24, currentChampionName: '贾克斯', commonChampions: [],
      sample: {
        limit: 20, games: 20, wins: 11, losses: 9, winRate: 0.55, positions: [{ position: 'TOP', label: '上路', games: 15, share: 0.75 }, { position: 'JUNGLE', label: '打野', games: 5, share: 0.25 }],
        currentChampion: { championId: 24, games: 4, wins: 3, winRate: 0.75, akariScore: 5.2 },
        buildTendency: { ad: 64, ap: 8, tank: 28, samples: 4, empty: false },
        commonChampions: [{ championId: 24, name: '贾克斯', games: 4, winRate: 0.75 }, { championId: 266, name: '亚托克斯', games: 3, winRate: 0.67 }, { championId: 86, name: '盖伦', games: 2, winRate: 0.5 }],
      },
    },
    {
      cellId: 2, puuid: 'self', isSelf: true, championForStats: 266, currentChampionName: '亚托克斯', commonChampions: [],
      sample: {
        limit: 20, games: 20, wins: 10, losses: 10, winRate: 0.5, positions: [{ position: 'TOP', label: '上路', games: 12, share: 0.6 }, { position: 'JUNGLE', label: '打野', games: 8, share: 0.4 }],
        currentChampion: { championId: 266, games: 5, wins: 2, winRate: 0.4, akariScore: 3.6 },
        buildTendency: { ad: 58, ap: 0, tank: 42, samples: 5, empty: false },
        commonChampions: [{ championId: 266, name: '亚托克斯', games: 5, winRate: 0.4 }, { championId: 122, name: '德莱厄斯', games: 3, winRate: 0.67 }],
      },
    },
    {
      cellId: 3, puuid: 'p3', isSelf: false, championForStats: 60, currentChampionName: '伊莉丝', commonChampions: [],
      sample: {
        limit: 20, games: 20, wins: 12, losses: 8, winRate: 0.6, positions: [{ position: 'JUNGLE', label: '打野', games: 18, share: 0.9 }, { position: 'MIDDLE', label: '中路', games: 2, share: 0.1 }],
        currentChampion: { championId: 60, games: 3, wins: 2, winRate: 0.67, akariScore: 4.8 },
        buildTendency: { ad: 0, ap: 72, tank: 28, samples: 3, empty: false },
        commonChampions: [{ championId: 60, name: '伊莉丝', games: 3, winRate: 0.67 }, { championId: 121, name: '雷克塞', games: 2, winRate: 0.5 }],
      },
    },
    {
      cellId: 4, puuid: 'p4', isSelf: false, championForStats: 81, currentChampionName: '伊泽瑞尔', commonChampions: [],
      sample: {
        limit: 20, games: 20, wins: 9, losses: 11, winRate: 0.45, positions: [{ position: 'BOTTOM', label: '下路', games: 20, share: 1 }],
        currentChampion: { championId: 81, games: 6, wins: 3, winRate: 0.5, akariScore: 3.3 },
        buildTendency: { ad: 78, ap: 12, tank: 10, samples: 6, empty: false },
        commonChampions: [{ championId: 81, name: '伊泽瑞尔', games: 6, winRate: 0.5 }, { championId: 51, name: '凯特琳', games: 3, winRate: 0.33 }],
      },
    },
    {
      cellId: 5, puuid: 'p5', isSelf: false, championForStats: 117, currentChampionName: '洛', commonChampions: [],
      sample: {
        limit: 20, games: 20, wins: 13, losses: 7, winRate: 0.65, positions: [{ position: 'UTILITY', label: '辅助', games: 20, share: 1 }],
        currentChampion: { championId: 117, games: 4, wins: 3, winRate: 0.75, akariScore: 5.9 },
        buildTendency: { ad: 0, ap: 20, tank: 80, samples: 4, empty: false },
        commonChampions: [{ championId: 117, name: '洛', games: 4, winRate: 0.75 }, { championId: 111, name: '诺提勒斯', games: 3, winRate: 0.67 }],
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

function ChampImg({ id, size = 18 }) {
  const [failed, setFailed] = useState(false)
  if (!id || failed) return <span className="ov-champ-fallback" style={{ width: size, height: size }} />
  return <img className="ov-champ-img" src={champIcon(id)} width={size} height={size} alt="" draggable={false} onError={() => setFailed(true)} />
}

function TeammateCard({ member, settings }) {
  const sample = member.sample
  const positions = sample && Array.isArray(sample.positions) ? sample.positions : []
  const tendency = sample && sample.buildTendency
  const current = sample && sample.currentChampion
  const common = Array.isArray(member.commonChampions) && member.commonChampions.length
    ? member.commonChampions
    : (sample && Array.isArray(sample.commonChampions) ? sample.commonChampions : [])
  return (
    <article className={'ov-card ov-mate' + (member.isSelf ? ' is-self' : '')}>
      <header className="ov-card-head">
        <ChampImg id={member.championForStats} size={16} />
        <b title={member.currentChampionName || '未选英雄'}>{member.currentChampionName || '未选英雄'}</b>
        {member.isSelf ? <em>我</em> : null}
        {sample ? <span className={'ov-wr ' + (sample.winRate >= 0.5 ? 'up' : 'down')} title={`近 ${sample.limit} 场 ${sample.wins} 胜 ${sample.losses} 负`}>{pct(sample.winRate)}</span> : null}
      </header>
      {!sample ? (
        <div className="ov-loading">{member.puuid ? '读取近期战绩…' : '无玩家信息'}</div>
      ) : (
        <>
          <div className="ov-line ov-scope">近 {sample.limit} 场 · {sample.wins}胜{sample.losses}负</div>
          <div className="ov-line ov-pos" title="常用位置前二及占比">
            {positions.length ? positions.map((pos) => `${pos.label} ${pct(pos.share)}`).join(' · ') : '位置未知'}
          </div>
          <div className="ov-line ov-champ" title="当前英雄近期数据（场次 · 胜率 · 平均评分 / 17）">
            {member.currentChampionName
              ? (current && current.games > 0
                  ? `${member.currentChampionName} ${current.games}场 · ${pct(current.winRate)} · ${Number(current.akariScore || 0).toFixed(1)}分`
                  : `${member.currentChampionName} · 近${sample.limit}场未玩`)
              : '等待选择英雄'}
          </div>
          {settings.showItems !== false && tendency && !tendency.empty ? (
            <div className="ov-build" title={`出装倾向：AD ${tendency.ad}% · AP ${tendency.ap}% · 肉 ${tendency.tank}%（${tendency.basis === 'champion' ? '当前英雄' : '全部英雄'} ${tendency.samples} 场）`}>
              <div className="ov-build-text"><span className="ad">AD {tendency.ad}</span><span className="ap">AP {tendency.ap}</span><span className="tank">肉 {tendency.tank}</span></div>
              <div className="ov-build-bar"><i className="ad" style={{ width: `${tendency.ad}%` }} /><i className="ap" style={{ width: `${tendency.ap}%` }} /><i className="tank" style={{ width: `${tendency.tank}%` }} /></div>
            </div>
          ) : null}
          {settings.showCommonChampions !== false && common.length ? (
            <div className="ov-common" title={common.map((c) => `${c.name} ${c.games}场 ${pct(c.winRate)}`).join(' / ')}>
              {common.slice(0, 3).map((c) => (
                <span key={c.championId} className="ov-common-item">
                  <ChampImg id={c.championId} size={13} />
                  <em>{c.games}场</em>
                </span>
              ))}
            </div>
          ) : null}
        </>
      )}
    </article>
  )
}

function EnemyCard({ member, index, pending, onSend }) {
  const roles = member.opgg && Array.isArray(member.opgg.roles) ? member.opgg.roles : []
  if (!member.championId) {
    return (
      <article className="ov-card ov-enemy is-empty">
        <div className="ov-enemy-empty">对手 {index + 1} · 未选择</div>
      </article>
    )
  }
  const primary = roles[0] || null
  const counters = primary ? primary.counters || [] : []
  const ready = !!(member.suggestionReady && primary)
  return (
    <article className="ov-card ov-enemy">
      <header className="ov-card-head">
        <ChampImg id={member.championId} size={18} />
        <b title={member.championName}>{member.championName}</b>
        {primary && primary.tier ? <span className={'ov-tier ' + tierClass(primary.tier)}>{primary.tier}</span> : null}
        {roles.length ? <span className="ov-role-tags">{roles.map((r) => `${r.roleLabel}${r.tier || ''}`).join(' · ')}</span> : null}
      </header>
      {member.assignedPositionLabel ? <div className="ov-line ov-assigned">客户端分路：{member.assignedPositionLabel}</div> : null}
      {!member.opgg ? (
        <div className="ov-loading">读取韩服数据…</div>
      ) : roles.length ? (
        <div className="ov-line ov-counters" title={roles.map((r) => `${r.roleLabel} ${pct(r.roleRate)} · 克制 ${(r.counters || []).map((c) => c.name).join('、')}`).join('\n')}>
          克制：{counters.map((c) => c.name).join('、') || '暂无'}
        </div>
      ) : (
        <div className="ov-line ov-muted">暂无韩服分路数据</div>
      )}
      <div className="ov-enemy-foot">
        <span className="ov-enemy-meta">{roles.length ? `常用 ${roles.map((r) => `${r.roleLabel}${pct(r.roleRate)}`).join(' / ')}` : ''}</span>
        <button
          type="button"
          className="ov-send-btn"
          data-interactive="true"
          disabled={!ready || pending}
          title={ready ? `发送：${member.championName}，${primary.roleLabel}${primary.tier || ''}，建议选择：${counters.map((c) => c.name).join('、') || '暂无克制数据'}` : '暂无可用数据'}
          onClick={() => onSend(member)}
        >
          {pending ? '发送中…' : '发送建议'}
        </button>
      </div>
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
      showToast('演示模式：将发送：' + member.championName + ' 分路建议')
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
            {(state.myTeam || []).map((member) => (
              <TeammateCard key={member.cellId || member.puuid} member={member} settings={settings} />
            ))}
          </section>
        ) : null}
        {settings.showEnemies !== false ? (
          <section className="ov-team ov-enemies" aria-label="敌方建议">
            {(state.theirTeam || []).map((member, index) => (
              <EnemyCard key={member.cellId || index} member={member} index={index} pending={pendingId === member.championId} onSend={onSend} />
            ))}
          </section>
        ) : null}
        {toast ? <div className="ov-toast" data-interactive="true">{toast}</div> : null}
      </div>
    </div>
  )
}

createRoot(document.getElementById('overlay-root')).render(<OverlayApp />)
