// 选人页签「战绩查询」：十名玩家近 N 场的五张卡；点卡片打开与「战绩」页同一套详细战绩。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { IconSearch, IconX } from '../../components/Icon.jsx'
import MatchListCard from '../../components/MatchListCard.jsx'
import PlayerProfilePanel from '../../components/match/PlayerProfilePanel.jsx'
import MatchLogPanel from '../../components/match/MatchLogPanel.jsx'
import { loadPlayerGameDetail, loadPlayerGames, loadPlayerHistory, loadPlayerProfile, loadPlayerStats } from '../../lib/matchStats.js'
import { buildDashboard } from '../../lib/matchDeck.js'
import { CLIENT_LOAD_OPTIONS, ROLE_LABELS, normalizeRoleKey } from '../../lib/clientRoom.js'
import { useShowSummonerName } from '../../lib/nameVisibility.js'
import { Avatar, ChampIcon, PositionIcon } from '../ui.jsx'
import { summaryText } from './useDraftData.js'

function StatCards({ title, enemy, members, players, selfPuuid, onOpen }) {
  const showName = useShowSummonerName()
  return (
    <div className={'lb-stat5' + (enemy ? ' enemy' : '')} aria-label={title}>
      {members.map((member, index) => {
        const isSelf = !!member.puuid && member.puuid === selfPuuid
        const roleKey = normalizeRoleKey(member.roleKey || member.assignedPosition)
        const clickable = !!member.puuid && typeof onOpen === 'function'
        const info = member.puuid ? players.summaries[member.puuid] : null
        const stats = info && info.stats ? info.stats : null
        const summary = stats && stats.summary ? summaryText(stats) : null
        const loading = players.loading(member)
        const wins = Number(stats && stats.summary && stats.summary.wins) || 0
        const losses = Number(stats && stats.summary && stats.summary.losses) || 0
        const champs = (Array.isArray(stats && stats.champions) ? stats.champions : []).slice(0, 4)
        const form = (Array.isArray(stats && stats.recentGames) ? stats.recentGames : []).slice(0, 10).map((game) => game.win === true)
        const name = players.nameOf(member, index)
        return (
          <button
            key={(member.cellId != null ? member.cellId : index) + ''}
            type="button"
            className={'lb-sc' + (isSelf ? ' me' : '')}
            disabled={!clickable}
            title={clickable ? '查看这名玩家的详细战绩' : '选人阶段暂时拿不到这名玩家的资料'}
            onClick={() => onOpen(member)}
          >
            <span className="lb-sc-top">
              <Avatar iconId={players.iconOf(member)} name={showName ? name : '?'} size={28} />
              <span style={{ minWidth: 0 }}>
                <b>{showName ? name : '●●●●●●'}{isSelf ? ' · 你' : ''}</b>
                <span><PositionIcon role={roleKey} className="lb-role" /> {ROLE_LABELS[roleKey] || member.assignedPositionLabel || '分路未知'}</span>
              </span>
            </span>
            <span className="lb-sc-wr">
              <b>{summary ? (summary.winRate == null ? '—' : `${summary.winRate}%`) : '—'}</b>
              <span>{summary ? <><i className="w">{wins}</i> 胜 <i className="l">{losses}</i> 负</> : loading ? '读取中…' : (member.puuid ? '暂无战绩' : '暂不可查')}</span>
            </span>
            <span className="lb-sc-kda"><b>KDA {summary ? summary.kda || '—' : '—'}</b><span>近 {summary ? summary.games : 0} 场</span></span>
            <span className="lb-sc-form" aria-label="最近 10 场胜负">{form.map((win, i) => <i key={i} className={win ? 'w' : 'l'} />)}</span>
            <span className="lb-sc-champs">
              {champs.map((c) => <ChampIcon key={c.championId} id={c.championId} size={26} />)}
              <span>{clickable ? '详细战绩 ›' : ''}</span>
            </span>
          </button>
        )
      })}
      {!members.length ? <div className="lb-pool-empty">等待玩家加入</div> : null}
    </div>
  )
}

export default function StatsTab({ api, champSelect, visible, assets, loadCount, onLoadCount, friendIndex, players, focus, onClearFocus }) {
  const [side, setSide] = useState('ally')
  const [selected, setSelected] = useState(null)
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

  useEffect(() => { setSide('ally'); setSelected(null) }, [champSelect && champSelect.queueId, champSelect && champSelect.localCellId])
  // 从队员卡点进来：切到对应一方并直接打开这名玩家
  useEffect(() => {
    if (!focus) return
    const enemy = theirTeam.some((m) => m.puuid && m.puuid === focus.puuid)
    setSide(enemy ? 'enemy' : 'ally')
    setSelected({ puuid: focus.puuid, cellId: focus.cellId })
    if (typeof onClearFocus === 'function') onClearFocus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus])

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

  if (!champSelect) return <div className="lb-pool-empty">正在进入选人…</div>

  const selectedName = selected ? players.nameOf({ puuid: selected.puuid, cellId: selected.cellId }, 0) : ''
  const subjectName = showName ? (selectedName || '这名玩家') : '●●●●●●'
  const members = side === 'ally' ? myTeam : theirTeam

  return (
    <div className="lb-st-tab">
      <div className="lb-st-head">
        <div className="lb-seg" role="tablist" aria-label="查看哪一方的战绩">
          <button type="button" role="tab" aria-selected={side === 'ally'} className={side === 'ally' ? 'on' : ''} onClick={() => setSide('ally')}>我方 {myTeam.length}</button>
          <button type="button" role="tab" aria-selected={side === 'enemy'} className={side === 'enemy' ? 'on' : ''} onClick={() => setSide('enemy')}>敌方 {theirTeam.length}</button>
        </div>
        <label className="lb-st-load">
          <span>统计口径</span>
          <select value={loadCount} onChange={(event) => onLoadCount && onLoadCount(Number(event.target.value))} aria-label="默认加载局数">
            {loadOptions.map((n) => <option key={n} value={n}>近 {n} 场</option>)}
          </select>
        </label>
        <span className="lb-st-hint"><IconSearch size={12} /> 点任意玩家卡片查看他的详细战绩</span>
      </div>
      <div className="lb-stat5-wrap">
        <StatCards title={side === 'ally' ? '我方 · 蓝色方' : '敌方 · 红色方'} enemy={side === 'enemy'} members={members} players={players} selfPuuid={selfPuuid} onOpen={(member) => setSelected({ puuid: member.puuid, cellId: member.cellId })} />
      </div>
      <div className="lb-st-foot">
        <span><IconSearch size={12} /> 点任意玩家卡片查看他的详细战绩（与「战绩」页同一套页面）· 统计口径：近 {loadCount} 场</span>
        <span><IconX size={11} /> 选人阶段敌方信息由客户端隐藏时，暂时看不到对方玩家资料。</span>
      </div>

      {selected ? (
        <div className="cl-record-mask" role="dialog" aria-modal="true" aria-label={`${subjectName} 的详细战绩`}>
          <div className="cl-record-modal">
            <div className="cl-record-head">
              <button type="button" className="lb-btn" onClick={backToList}>返回十人列表</button>
              <b>{subjectName} · 详细战绩</b>
              <label className="lb-st-load">
                <span>拉取场数</span>
                <select value={loadCount} onChange={(event) => onLoadCount && onLoadCount(Number(event.target.value))} aria-label="拉取场数">
                  {loadOptions.map((n) => <option key={n} value={n}>{n} 场</option>)}
                </select>
              </label>
              <button type="button" className="cl-record-close" aria-label="关闭" onClick={backToList}><IconX size={14} /></button>
            </div>
            <div className="cl-record-body">
              {detailStatus === 'loading' ? <div className="lb-pool-empty">正在读取{subjectName}的战绩…</div> : null}
              {detailStatus === 'error' ? <div className="lb-pool-empty is-error">{detailError || '玩家战绩读取失败'}</div> : null}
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
