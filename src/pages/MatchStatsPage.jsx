import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import MatchListCard from '../components/MatchListCard.jsx'
import ScopeBar from '../components/match/ScopeBar.jsx'
import MetricsPanel from '../components/match/MetricsPanel.jsx'
import TrendPanel from '../components/match/TrendPanel.jsx'
import TimePanel from '../components/match/TimePanel.jsx'
import ChampionPanel from '../components/match/ChampionPanel.jsx'
import TeammatesPanel from '../components/match/TeammatesPanel.jsx'
import MatchLogPanel from '../components/match/MatchLogPanel.jsx'
import MatchViewSwitcher from '../components/match/MatchViewSwitcher.jsx'
import LiveGamePage from '../components/match/LiveGamePage.jsx'
import { StateView } from '../components/deck/index.js'
import {
  MATCH_SAMPLE_COUNT,
  loadGameAssets,
  loadGameDetail,
  loadGameList,
  loadLocalStats,
  loadStatsWithRetry,
  loadTeammates,
  syncMatchStore,
  syncTeammates
} from '../lib/matchStats.js'
import { MODE_KEYS, MODE_META, buildDashboard } from '../lib/matchDeck.js'
import { useShowSummonerName } from '../lib/nameVisibility.js'

const VIEW_ORDER = { dashboard: 0, archive: 1, live: 2 }

export default function MatchStatsPage({ api, visible = true, connected = false, collection = null }) {
  const showName = useShowSummonerName()
  const [view, setView] = useState('dashboard')
  const [mode, setMode] = useState('normal')
  const [data, setData] = useState(null)
  const [gameList, setGameList] = useState(null)
  const [teammatesDoc, setTeammatesDoc] = useState(null)
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [switching, setSwitching] = useState(false)
  const [assets, setAssets] = useState(null)
  const [syncBusy, setSyncBusy] = useState(false)
  const [syncProgress, setSyncProgress] = useState(null)
  const [syncDone, setSyncDone] = useState(null)
  const [syncError, setSyncError] = useState('')
  const [notice, setNotice] = useState('')
  const [reportBusy, setReportBusy] = useState(false)
  const [expandedGameId, setExpandedGameId] = useState(null)
  const [detailStates, setDetailStates] = useState({})
  const [soloState, setSoloState] = useState({ busy: false, progress: null, error: '' })
  const [version, setVersion] = useState(0)
  const [autoSync, setAutoSync] = useState(null)
  const [friendsDoc, setFriendsDoc] = useState(null)

  const detailCache = useRef(new Map())
  const requestRef = useRef(0)
  const dataRef = useRef(null)
  const lastModeRef = useRef(null)
  const modeRef = useRef(mode)
  const modeAutoPicked = useRef(false)
  const syncBusyRef = useRef(false)
  const soloBusyRef = useRef(false)
  const soloAutoRef = useRef(new Set())
  const soloRequestRef = useRef(0)
  dataRef.current = data
  modeRef.current = mode

  const client = api || window.lol

  const viewClass = useCallback((key) => {
    if (key === view) return ' is-active'
    return VIEW_ORDER[key] < VIEW_ORDER[view] ? ' is-before' : ' is-after'
  }, [view])

  const selectView = useCallback((next) => {
    setView((prev) => (next === prev ? prev : next))
  }, [])

  useEffect(() => {
    if (assets) return undefined
    let cancelled = false
    loadGameAssets(client).then((result) => {
      if (!cancelled) setAssets(result)
    })
    return () => { cancelled = true }
  }, [client, connected, assets])

  // 好友列表：连接时实时读取并缓存，离线回退上次缓存，用于标记「好友 / 我」
  useEffect(() => {
    if (!visible) return undefined
    if (!client || typeof client.matchFriends !== 'function') return undefined
    let cancelled = false
    Promise.resolve()
      .then(() => client.matchFriends({ force: !!connected }))
      .then((response) => {
        if (!cancelled && response && response.ok && response.data) setFriendsDoc(response.data)
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [client, connected, visible])

  useEffect(() => {
    const requestId = ++requestRef.current
    const firstLoad = !dataRef.current
    const modeChanged = !!lastModeRef.current && lastModeRef.current !== mode
    if (firstLoad) setStatus('loading')
    else if (modeChanged) setSwitching(true)
    setError('')
    setNotice('')

    let cancelled = false
    const startedAt = Date.now()
    const loadOnce = () => Promise.all([
      loadLocalStats(client, { mode, count: MATCH_SAMPLE_COUNT }),
      loadGameList(client, { mode, count: MATCH_SAMPLE_COUNT }).catch(() => null),
      loadTeammates(client, { mode }).catch(() => null)
    ]).then(async (results) => {
      const elapsed = Date.now() - startedAt
      if (results[0] && dataRef.current && elapsed < 320) {
        await new Promise((resolve) => setTimeout(resolve, 320 - elapsed))
      }
      return results
    })

    loadStatsWithRetry(loadOnce, { retries: 1, delayMs: 600, isCancelled: () => cancelled || requestId !== requestRef.current })
      .then(([statsResult, listResult, teammatesResult]) => {
        if (cancelled || requestId !== requestRef.current) return
        setData(statsResult)
        setGameList(listResult || { games: [] })
        setTeammatesDoc(teammatesResult)
        setDetailStates({})
        detailCache.current.clear()
        setExpandedGameId(null)
        setStatus('success')
        setSwitching(false)
        lastModeRef.current = mode
        if (!modeAutoPicked.current && Array.isArray(statsResult?.modeOrder) && statsResult.modeOrder.length) {
          modeAutoPicked.current = true
          const top = statsResult.modeOrder[0]
          const current = modeRef.current
          if (top && top !== current && MODE_KEYS.includes(top)) {
            setSwitching(true)
            setMode(top)
          }
        }
      })
      .catch((err) => {
        if (cancelled || requestId !== requestRef.current) return
        setError(err.message || '未知错误')
        setStatus('error')
        setSwitching(false)
      })

    return () => { cancelled = true; requestRef.current += 1 }
  }, [client, mode, version, connected])

  useEffect(() => {
    if (connected) setSyncError('')
  }, [connected])

  // 主进程检测到对局结束会自动做一次增量同步；完成后重新读取本地窗口
  useEffect(() => {
    if (!client || typeof client.onMatchAuto !== 'function') return undefined
    const off = client.onMatchAuto((payload) => {
      setAutoSync(payload)
      if (payload && payload.stage === 'auto-sync-done') {
        setVersion((value) => value + 1)
      }
    })
    return typeof off === 'function' ? off : undefined
  }, [client])

  useEffect(() => {
    if (!visible || !client.onMatchSyncProgress) return undefined
    return client.onMatchSyncProgress((progress) => {
      setSyncProgress(progress)
      if (progress?.stage === 'done') setSyncDone(progress)
    })
  }, [client, visible])

  useEffect(() => {
    if (!visible || !client.onMatchTeammatesProgress) return undefined
    return client.onMatchTeammatesProgress((progress) => {
      setSoloState((prev) => ({ ...prev, progress }))
      if (syncBusyRef.current) setSyncProgress({ stage: 'teammates', teammate: progress })
    })
  }, [client, visible])

  const runTeammateSync = useCallback(async (force = false) => {
    if (soloBusyRef.current || !client || typeof client.matchTeammatesSync !== 'function') return
    const syncMode = modeRef.current
    soloBusyRef.current = true
    setSoloState({ busy: true, progress: null, error: '' })
    try {
      await syncTeammates(client, { mode: syncMode, force })
      const refreshed = await loadTeammates(client, { mode: syncMode }).catch(() => null)
      if (modeRef.current === syncMode && refreshed) setTeammatesDoc(refreshed)
    } catch (err) {
      if (modeRef.current === syncMode) {
        setSoloState((prev) => ({ ...prev, error: err.code ? `${err.message}（${err.code}）` : (err.message || '同步失败') }))
      }
    } finally {
      soloBusyRef.current = false
      setSoloState((prev) => ({ ...prev, busy: false, progress: null }))
    }
  }, [client])

  const runSync = useCallback(async (options = {}) => {
    const manual = !!(options && options.manual === true)
    if (syncBusyRef.current) return
    syncBusyRef.current = true
    setSyncBusy(true)
    setSyncError('')
    setSyncDone(null)
    setSyncProgress(null)
    try {
      const result = await syncMatchStore(client, { count: MATCH_SAMPLE_COUNT })
      setSyncDone(result)
      soloAutoRef.current.clear()
      if (client && typeof client.matchTeammatesSync === 'function') {
        for (let wait = 0; wait < 600 && soloBusyRef.current; wait += 1) {
          await new Promise((resolve) => setTimeout(resolve, 100))
        }
        setSyncProgress({ stage: 'teammates', teammate: { stage: 'teammates-start' } })
        await runTeammateSync(manual)
      }
      setVersion((value) => value + 1)
    } catch (err) {
      setSyncError(err.code ? `${err.message || '同步失败'}（${err.code}）` : (err.message || '同步失败'))
    } finally {
      syncBusyRef.current = false
      setSyncBusy(false)
    }
  }, [client, runTeammateSync])

  // 进入战绩页签时自动做一次增量同步：先展示本地缓存，同步完成后再刷新视图
  useEffect(() => {
    if (!visible || !connected || !client || typeof client.matchSync !== 'function') return undefined
    let cancelled = false
    const timer = setTimeout(() => {
      if (cancelled || syncBusyRef.current) return
      runSync({ auto: true })
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [visible, connected, client, runSync])

  const runExport = useCallback(async () => {
    setNotice('')
    try {
      const response = await client.matchExport({})
      if (response?.ok) {
        if (response.data?.canceled) return
        setNotice(`已导出 ${response.data?.gameCount ?? 0} 场对局到：${response.data?.outPath || ''}`)
      } else {
        setNotice(`导出失败：${response?.error || '未知错误'}`)
      }
    } catch (err) {
      setNotice(`导出失败：${err.message || '未知错误'}`)
    }
  }, [client])

  const runReportExport = useCallback(async () => {
    if (reportBusy) return
    setNotice('')
    setReportBusy(true)
    try {
      const response = await client.matchReportExport({ hideNames: !showName })
      if (response?.ok) {
        if (response.data?.canceled) return
        setNotice(`分享长图已生成：${response.data?.outPath || ''}（${response.data?.width ?? '?'}×${response.data?.height ?? '?'}）`)
      } else {
        setNotice(`分享图生成失败：${response?.error || '未知错误'}`)
      }
    } catch (err) {
      setNotice(`分享图生成失败：${err.message || '未知错误'}`)
    } finally {
      setReportBusy(false)
    }
  }, [client, reportBusy, showName])

  const loadDetail = useCallback(async (gameId) => {
    if (detailCache.current.has(gameId)) {
      setDetailStates((prev) => ({ ...prev, [gameId]: { loading: false, error: '' } }))
      return
    }
    const token = ++soloRequestRef.current
    setDetailStates((prev) => ({ ...prev, [gameId]: { loading: true, error: '' } }))
    try {
      const detail = await loadGameDetail(client, gameId)
      detailCache.current.set(gameId, detail)
      if (token > 0) setDetailStates((prev) => ({ ...prev, [gameId]: { loading: false, error: '' } }))
    } catch (err) {
      setDetailStates((prev) => ({ ...prev, [gameId]: { loading: false, error: err.message || '读取失败' } }))
    }
  }, [client])

  const toggleGame = useCallback((gameId) => {
    setExpandedGameId((prev) => {
      if (prev === gameId) return null
      if (!detailCache.current.has(gameId)) loadDetail(gameId)
      return gameId
    })
  }, [loadDetail])

  const retryDetail = useCallback((gameId) => {
    detailCache.current.delete(gameId)
    loadDetail(gameId)
  }, [loadDetail])

  useEffect(() => {
    if (!visible || switching || status !== 'success' || !teammatesDoc || !client || typeof client.matchTeammatesSync !== 'function') return
    if (teammatesDoc.mode && teammatesDoc.mode !== mode) return
    if (soloBusyRef.current) return
    const key = `${mode}:${version}`
    if (soloAutoRef.current.has(key)) return
    if (syncBusyRef.current) return
    const pending = (teammatesDoc.teammates || []).some((row) => row.sampleState === 'pending')
    if (!pending) return
    soloAutoRef.current.add(key)
    runTeammateSync(false)
  }, [visible, switching, status, mode, version, teammatesDoc, client, runTeammateSync, soloState.busy])

  const selectMode = useCallback((next) => {
    if (next === modeRef.current) return
    modeAutoPicked.current = true
    setSwitching(true)
    setExpandedGameId(null)
    setMode(next)
  }, [])

  const dash = useMemo(
    () => data ? buildDashboard({ stats: data, gamesDoc: gameList || { games: [] }, teammatesView: teammatesDoc, assets }) : null,
    [data, gameList, teammatesDoc, assets]
  )

  const friendIndex = useMemo(() => {
    const map = {}
    if (!friendsDoc || friendsDoc.source === 'none' || !Array.isArray(friendsDoc.friends)) return map
    if (friendsDoc.puuid && data?.puuid && friendsDoc.puuid !== data.puuid) return map
    for (const friend of friendsDoc.friends) {
      if (friend && friend.puuid && friend.puuid !== data?.puuid) map[friend.puuid] = friend
    }
    return map
  }, [friendsDoc, data?.puuid])

  const renderGameCard = useCallback((row) => {
    const expanded = expandedGameId === row.gameId
    return (
      <MatchListCard
        key={row.gameId}
        row={row}
        assets={assets}
        selfPuuid={data?.puuid}
        friends={friendIndex}
        expanded={expanded}
        onToggle={() => toggleGame(row.gameId)}
        detail={detailCache.current.get(row.gameId)}
        detailState={detailStates[row.gameId] || { loading: false, error: '' }}
        onRetryDetail={() => retryDetail(row.gameId)}
      />
    )
  }, [assets, data?.puuid, friendIndex, detailStates, expandedGameId, retryDetail, toggleGame])

  const loadingFirst = status === 'loading' && !data
  const errorFirst = status === 'error' && !data && error
  const needsSync = status === 'success' && data && data.window && data.window.count === 0
  const canAct = !!data && Number(data.summary?.games) > 0
  const modeLabel = MODE_META[mode]?.label || '当前模式'

  const loadStates = (
    <>
      {loadingFirst ? (
        <StateView title="正在读取当前模式的战绩窗口" hint="首次加载会同时准备 1000 场窗口、统计与常驻队友数据。" />
      ) : null}
      {errorFirst ? (
        <StateView
          tone="error"
          title="战绩加载失败"
          hint={error}
          action={<button type="button" className="btn" onClick={() => setVersion((value) => value + 1)}>重试</button>}
        />
      ) : null}
      {status === 'error' && data ? <div className="rd-notice is-error">战绩刷新失败：{error}</div> : null}
    </>
  )

  const renderScope = (targetView) => (
    <ScopeBar
      view={targetView}
      mode={mode}
      modeOrder={data.modeOrder || []}
      overview={dash.meta.modeOverview}
      dash={dash}
      onSelectMode={selectMode}
      onSync={() => runSync({ manual: true })}
      onExport={runExport}
      onReport={runReportExport}
      syncBusy={syncBusy}
      syncProgress={syncProgress}
      syncDone={syncDone}
      syncError={syncError}
      notice={notice}
      reportBusy={reportBusy}
      canAct={canAct}
      needsSync={needsSync}
      connected={connected}
      onImmediateSync={() => runSync({ manual: true })}
      switchBusy={switching}
    />
  )

  return (
    <section className="stats-page rd-page" aria-busy={status === 'loading'} hidden={!visible}>
      <div className="rd-dock">
        <MatchViewSwitcher
          value={view}
          onChange={selectView}
          autoSync={autoSync}
          liveActive={connected}
        />
      </div>

      <div className="rd-stage">
        <div className={'rd-view rd-view-dashboard' + viewClass('dashboard')} aria-hidden={view !== 'dashboard'}>
          {data && dash ? renderScope('dashboard') : null}
          {loadStates}
          {data && dash ? (
            <div className={'rd-dashboard' + (switching ? ' is-sampling' : '')}>
              {!canAct ? (
                <StateView
                  title={`${modeLabel}窗口暂无有效对局`}
                  hint={needsSync ? '同步四个模式窗口后即可查看该模式的指标、走势、时段、英雄、队友与对局日志。' : '当前模式已收录的对局中没有有效样本，可同步更多对局或切换模式。'}
                />
              ) : (
                <>
                  <div className="rd-row rd-row-overview">
                    <MetricsPanel dash={dash} />
                    <TrendPanel dash={dash} />
                  </div>
                  <div className="rd-row rd-row-middle">
                    <TimePanel dash={dash} mode={mode} />
                    <ChampionPanel dash={dash} />
                  </div>
                  <div className="rd-row rd-row-duo">
                    <TeammatesPanel dash={dash} teammateSync={soloState} onSyncTeammates={runTeammateSync} />
                  </div>
                </>
              )}
              {switching ? (
                <div className="cd-sample-mask rd-sample-full" role="status">
                  <span>SAMPLING · 正在重新采样 {MODE_META[mode]?.label} 窗口…</span>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className={'rd-view rd-view-archive' + viewClass('archive')} aria-hidden={view !== 'archive'}>
          {data && dash ? renderScope('archive') : null}
          {loadStates}
          {data && dash ? (
            canAct ? (
              <MatchLogPanel dash={dash} assets={assets} collection={collection} friendsSource={friendsDoc?.source || 'none'} renderGameCard={renderGameCard} loading={false} />
            ) : (
              <StateView
                title={`${modeLabel}窗口暂无有效对局`}
                hint={needsSync ? '同步四个模式窗口后即可在此翻阅完整对局档案。' : '当前模式已收录的对局中没有有效样本，可同步更多对局或切换模式。'}
              />
            )
          ) : null}
        </div>

        <div className={'rd-view rd-view-live' + viewClass('live')} aria-hidden={view !== 'live'}>
          <LiveGamePage
            client={client}
            connected={connected}
            active={visible && view === 'live'}
            assets={assets}
          />
        </div>
      </div>
    </section>
  )
}
