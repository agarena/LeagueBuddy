import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import MatchListCard from '../MatchListCard.jsx'
import PlayerProfilePanel from '../match/PlayerProfilePanel.jsx'
import MatchLogPanel from '../match/MatchLogPanel.jsx'
import { IconCheck, IconSearch, IconX } from '../Icon.jsx'
import {
  loadPlayerGameDetail,
  loadPlayerGames,
  loadPlayerHistory,
  loadPlayerProfile,
  loadPlayerStats,
  loadPlayerSummoners,
} from '../../lib/matchStats.js'
import { buildDashboard } from '../../lib/matchDeck.js'
import { useShowSummonerName } from '../../lib/nameVisibility.js'
import { CLIENT_LOAD_OPTIONS, ROLE_LABELS, profileIconUrl, normalizeRoleKey } from '../../lib/clientRoom.js'

function pctText(value) {
  const num = Number(value)
  if (!Number.isFinite(num)) return '—'
  const pct = num > 0 && num <= 1 ? num * 100 : num
  return `${pct.toFixed(0)}%`
}

function kdaText(summary) {
  const kda = Number(summary && summary.kda)
  if (Number.isFinite(kda)) return kda.toFixed(2)
  const games = Number(summary && summary.games) || 0
  if (!games) return '—'
  const kills = Number(summary.kills) || 0
  const deaths = Number(summary.deaths) || 0
  const assists = Number(summary.assists) || 0
  return ((kills + assists) / Math.max(1, deaths)).toFixed(2)
}

function displayNameOf(info) {
  if (!info) return ''
  return info.displayName || (info.gameName ? `${info.gameName}${info.tagLine ? `#${info.tagLine}` : ''}` : '') || info.name || ''
}

function TeamCards({ title, tone, members, summaries, nameOf, nameHints, names, selfPuuid, onOpen }) {
  const showName = useShowSummonerName()
  return (
    <div className={'cl-st-col cl-st-col-' + tone}>
      <div className="cl-st-col-head">
        <b>{title}</b>
        <span>{members.length} 人</span>
      </div>
      <div className="cl-st-cards">
        {members.map((member, index) => {
          const info = member.puuid ? summaries[member.puuid] : null
          const name = nameOf(member, index)
          const isSelf = !!member.puuid && member.puuid === selfPuuid
          const roleKey = normalizeRoleKey(member.roleKey || member.assignedPosition)
          const clickable = !!member.puuid && typeof onOpen === 'function'
          const summary = info && info.stats ? info.stats.summary : null
          const hintInfo = member.puuid ? ((names && names[member.puuid]) || (nameHints && nameHints[member.puuid])) : null
          const iconId = hintInfo && hintInfo.profileIconId ? Number(hintInfo.profileIconId) || 0 : 0
          return (
            <button
              key={(member.cellId != null ? member.cellId : index) + ''}
              type="button"
              className={'cl-st-card' + (isSelf ? ' is-self' : '') + (clickable ? ' is-clickable' : '')}
              onClick={clickable ? () => onOpen(member) : undefined}
              disabled={!clickable}
              title={clickable ? '查看这名玩家的详细战绩' : '选人阶段暂时拿不到这名玩家的资料'}
            >
              <CardAvatar member={member} name={showName ? name : '?'} iconId={iconId} size={36} />
              <span className="cl-st-card-main">
                <span className="cl-st-card-name">
                  <b>{showName ? (name || `玩家 ${index + 1}`) : '●●●●●●'}</b>
                  {isSelf ? <em>我</em> : null}
                  {member.isLocked ? <span className="cl-st-lock"><IconCheck size={10} />已锁定</span> : null}
                </span>
                <span className="cl-st-card-sub">
                  {ROLE_LABELS[roleKey] || member.assignedPositionLabel || '分路未知'}
                  {summary
                    ? ` · 近 ${summary.games || 0} 场 ${pctText(summary.winRate)} 胜率 · KDA ${kdaText(summary)}`
                    : member.puuid ? ' · 读取战绩中…' : ' · 选人阶段暂不可查'}
                </span>
              </span>
              {clickable ? <span className="cl-st-card-go">查看详细战绩 →</span> : null}
            </button>
          )
        })}
        {!members.length ? <div className="cl-st-empty">等待玩家加入</div> : null}
      </div>
    </div>
  )
}

function CardAvatar({ member, name, iconId, size }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => { setFailed(false) }, [iconId])
  if (!member.puuid) {
    return <span className="cl-avatar cl-avatar-fallback" style={{ width: size, height: size }} aria-hidden="true">敌</span>
  }
  const url = profileIconUrl(iconId)
  if (!url || failed) {
    return (
      <span className="cl-avatar cl-avatar-fallback" style={{ width: size, height: size }} aria-hidden="true">
        {String(name || '?').slice(0, 1)}
      </span>
    )
  }
  return <img className="cl-avatar" style={{ width: size, height: size }} src={url} alt="" draggable={false} onError={() => setFailed(true)} />
}

export default function ClientStatsTab({ api, champSelect, visible, assets, loadCount, onLoadCount, friendIndex, namesHint }) {
  const [side, setSide] = useState('ally')
  const [selected, setSelected] = useState(null)
  const [names, setNames] = useState({})
  const [summaries, setSummaries] = useState({})
  const [detail, setDetail] = useState(null)
  const [detailStatus, setDetailStatus] = useState('idle')
  const [detailError, setDetailError] = useState('')
  const [expandedGameId, setExpandedGameId] = useState(null)
  const [detailStates, setDetailStates] = useState({})
  const detailCache = useRef(new Map())
  const requestRef = useRef(0)
  const showName = useShowSummonerName()

  const myTeam = champSelect ? champSelect.myTeam || [] : []
  const theirTeam = champSelect ? champSelect.theirTeam || [] : []
  const selfPuuid = (champSelect && champSelect.localMember && champSelect.localMember.puuid) || ''
  const viewerPuuid = selfPuuid || null
  const allPuuids = useMemo(() => [...new Set([...myTeam, ...theirTeam].map((m) => m && m.puuid).filter(Boolean))], [myTeam, theirTeam])
  const puuidKey = allPuuids.join(',')

  // 召唤师名字与头像（LCU /lol-summoner 批量读取）
  useEffect(() => {
    if (!visible || !api || typeof api.matchPlayerSummoners !== 'function' || !allPuuids.length) return undefined
    let alive = true
    loadPlayerSummoners(api, { puuids: allPuuids })
      .then((data) => { if (alive && data && data.players) setNames((prev) => ({ ...prev, ...data.players })) })
      .catch(() => {})
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, api, puuidKey])

  // 每位玩家的近 N 场概况（统一用「默认加载局数」）
  useEffect(() => {
    if (!visible || !api || typeof api.matchPlayerStats !== 'function') return undefined
    let alive = true
    setSummaries({})
    for (const puuid of allPuuids) {
      loadPlayerStats(api, { puuid, mode: 'all', count: loadCount })
        .then((stats) => { if (alive) setSummaries((prev) => ({ ...prev, [puuid]: { stats } })) })
        .catch(() => { if (alive) setSummaries((prev) => ({ ...prev, [puuid]: { stats: null, error: true } })) })
    }
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, api, puuidKey, loadCount])

  useEffect(() => { setSide('ally'); setSelected(null) }, [champSelect && champSelect.queueId, champSelect && champSelect.localCellId])

  const nameOf = useCallback((member, index) => {
    if (!member) return ''
    const puuid = member.puuid
    if (puuid && puuid === selfPuuid) {
      const hint = namesHint && namesHint[puuid]
      return displayNameOf(hint) || displayNameOf(names[puuid]) || '我'
    }
    if (puuid) {
      const hit = names[puuid] || (namesHint && namesHint[puuid])
      if (hit) return displayNameOf(hit)
    }
    return `玩家 ${index + 1}`
  }, [names, namesHint, selfPuuid])

  // 打开某名玩家的详细战绩（弹窗里复用「详细战绩」页的同一套组件）
  useEffect(() => {
    if (!visible || !api || !selected || !selected.puuid) return undefined
    requestRef.current += 1
    const requestId = requestRef.current
    const puuid = selected.puuid
    setDetailStatus('loading')
    setDetailError('')
    setDetail(null)
    setExpandedGameId(null)
    setDetailStates({})
    detailCache.current = new Map()
    Promise.all([
      loadPlayerStats(api, { puuid, mode: 'all', count: loadCount }),
      loadPlayerGames(api, { puuid, mode: 'all', count: loadCount, viewerPuuid }),
      loadPlayerProfile(api, { puuid }).catch(() => null),
      loadPlayerHistory(api, { puuid }).catch(() => null),
    ])
      .then(([stats, games, profile, history]) => {
        if (requestId !== requestRef.current) return
        setDetail({ stats, games: games || { games: [] }, profile, history })
        setDetailStatus('success')
      })
      .catch((error) => {
        if (requestId !== requestRef.current) return
        setDetailError((error && error.message) || '玩家战绩读取失败')
        setDetailStatus('error')
      })
    return () => {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, api, selected && selected.puuid, loadCount, viewerPuuid])

  const dash = useMemo(
    () => (detail ? buildDashboard({ stats: detail.stats, gamesDoc: detail.games, teammatesView: null, assets }) : null),
    [detail, assets]
  )

  const toggleGame = useCallback((gameId) => {
    setExpandedGameId((prev) => (prev === gameId ? null : gameId))
    if (!selected || !selected.puuid) return
    setDetailStates((prev) => ({ ...prev, [gameId]: { loading: true, error: '' } }))
    loadPlayerGameDetail(api, { puuid: selected.puuid, gameId, count: loadCount })
      .then((data) => {
        detailCache.current.set(gameId, data)
        setDetailStates((prev) => ({ ...prev, [gameId]: { loading: false, error: '' } }))
      })
      .catch((error) => {
        setDetailStates((prev) => ({ ...prev, [gameId]: { loading: false, error: (error && error.message) || '对局详情读取失败' } }))
      })
  }, [api, selected, loadCount])

  const renderGameCard = useCallback((row) => (
    <MatchListCard
      key={row.gameId}
      row={row}
      assets={assets}
      selfPuuid={viewerPuuid}
      subjectPuuid={selected && selected.puuid ? selected.puuid : null}
      friends={friendIndex || null}
      expanded={expandedGameId === row.gameId}
      onToggle={() => toggleGame(row.gameId)}
      onPlayerClick={null}
      detail={detailCache.current.get(row.gameId)}
      detailState={detailStates[row.gameId] || { loading: false, error: '' }}
      onRetryDetail={null}
    />
  ), [assets, viewerPuuid, selected, friendIndex, expandedGameId, toggleGame, detailStates])

  const loadOptions = useMemo(() => {
    const list = [...CLIENT_LOAD_OPTIONS]
    if (CLIENT_LOAD_OPTIONS.includes(loadCount)) return list
    return [...list, loadCount].sort((a, b) => a - b)
  }, [loadCount])

  const openPlayer = (member) => {
    if (!member || !member.puuid) return
    setSelected({ puuid: member.puuid, cellId: member.cellId })
  }

  const backToList = useCallback(() => {
    setSelected(null)
    setDetail(null)
    setDetailStatus('idle')
    setDetailError('')
  }, [])

  useEffect(() => {
    if (!selected) return undefined
    const onKey = (event) => {
      if (event.key === 'Escape') { event.stopPropagation(); backToList() }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [selected, backToList])

  if (!champSelect) return <div className="cl-tab-empty">正在进入选人…</div>

  const selectedName = selected ? nameOf({ puuid: selected.puuid, cellId: selected.cellId }, 0) : ''
  const subjectName = showName ? (selectedName || '这名玩家') : '●●●●●●'
  const members = side === 'ally' ? myTeam : theirTeam

  return (
    <div className="cl-st-tab">
      <div className="cl-st-head">
        <div className="cl-seg" role="tablist" aria-label="查看哪一方的战绩">
          <button type="button" role="tab" aria-selected={side === 'ally'} className={'cl-seg-btn' + (side === 'ally' ? ' is-active' : '')} onClick={() => setSide('ally')}>
            我方 <b>{myTeam.length}</b>
          </button>
          <button type="button" role="tab" aria-selected={side === 'enemy'} className={'cl-seg-btn' + (side === 'enemy' ? ' is-active' : '')} onClick={() => setSide('enemy')}>
            敌方 <b>{theirTeam.length}</b>
          </button>
        </div>
        <span className="cl-st-hint"><IconSearch size={12} /> 点任意玩家卡片查看他的详细战绩（与「战绩」页同一套页面）· 统计口径：近 {loadCount} 场</span>
        <label className="cl-st-load">
          <span>默认加载局数</span>
          <select className="select" value={loadCount} onChange={(event) => onLoadCount && onLoadCount(Number(event.target.value))} aria-label="默认加载局数">
            {loadOptions.map((n) => <option key={n} value={n}>{n} 场</option>)}
          </select>
        </label>
      </div>
      <div className="cl-st-teams">
        <TeamCards
          title={side === 'ally' ? '我方 · 蓝色方' : '敌方 · 红色方'}
          tone={side === 'ally' ? 'ally' : 'enemy'}
          members={members}
          summaries={summaries}
          nameOf={nameOf}
          nameHints={namesHint}
          names={names}
          selfPuuid={selfPuuid}
          onOpen={openPlayer}
        />
      </div>
      <div className="cl-st-foot">
        <span><IconX size={11} /> 选人阶段敌方信息由客户端隐藏时，暂时看不到对方玩家资料。</span>
        <span>数据来源：本机战绩库 / 客户端公开战绩 · 最多按默认加载局数统计</span>
      </div>

      {selected ? (
        <div className="cl-record-mask" role="dialog" aria-modal="true" aria-label={`${subjectName} 的详细战绩`}>
          <div className="cl-record-modal">
            <div className="cl-record-head">
              <button type="button" className="btn ghost" onClick={backToList}>← 返回十人列表</button>
              <b>{subjectName} · 详细战绩</b>
              <label className="cl-st-load">
                <span>拉取场数</span>
                <select className="select" value={loadCount} onChange={(event) => onLoadCount && onLoadCount(Number(event.target.value))} aria-label="拉取场数">
                  {loadOptions.map((n) => <option key={n} value={n}>{n} 场</option>)}
                </select>
              </label>
              <button type="button" className="cl-record-close" aria-label="关闭" onClick={backToList}><IconX size={14} /></button>
            </div>
            <div className="cl-record-body">
              {detailStatus === 'loading' ? <div className="cl-tab-empty">正在读取{subjectName}的战绩…</div> : null}
              {detailStatus === 'error' ? <div className="cl-tab-empty is-error">{detailError || '玩家战绩读取失败'}</div> : null}
              {detailStatus === 'success' && detail && dash ? (
                <div className="cl-record-page rd-page">
                  <div className="rd-view rd-view-archive is-active">
                    <div className="rd-archive-shell">
                      <PlayerProfilePanel
                        client={api}
                        isSelf={false}
                        profile={detail.profile}
                        profileLoading={!detail.profile}
                        stats={detail.stats}
                        overview={detail.stats && detail.stats.overview ? detail.stats.overview : null}
                        modeLabel="全部"
                        collection={null}
                        assets={assets}
                        games={dash.gamesAll}
                        history={detail.history}
                        historyLoading={false}
                        viewerPuuid={viewerPuuid}
                        subjectPuuid={selected.puuid}
                        connected={true}
                        onOpenPlayer={() => {}}
                        onBackToSelf={backToList}
                      />
                      <MatchLogPanel
                        dash={dash}
                        assets={assets}
                        friendsSource={friendIndex ? 'cache' : 'none'}
                        renderGameCard={renderGameCard}
                        loading={false}
                        isOther
                        subjectName={subjectName}
                        subjectPuuid={selected.puuid}
                        loadCount={loadCount}
                        loadOptions={loadOptions}
                        defaultLoadCount={loadCount}
                        onLoadCountChange={(next) => onLoadCount && onLoadCount(Number(next) || loadCount)}
                        loadingMore={false}
                        onBackToSelf={backToList}
                      />
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
