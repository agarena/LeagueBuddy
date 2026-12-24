import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import MatchListCard from '../components/MatchListCard.jsx'
import MetricsPanel from '../components/match/MetricsPanel.jsx'
import TrendPanel from '../components/match/TrendPanel.jsx'
import TimePanel from '../components/match/TimePanel.jsx'
import ChampionPanel from '../components/match/ChampionPanel.jsx'
import TeammatesPanel from '../components/match/TeammatesPanel.jsx'
import MatchLogPanel from '../components/match/MatchLogPanel.jsx'
import MatchViewSwitcher from '../components/match/MatchViewSwitcher.jsx'
import PlayerTabs from '../components/match/PlayerTabs.jsx'
import PlayerProfilePanel from '../components/match/PlayerProfilePanel.jsx'
import ProfileAvatar from '../components/match/ProfileAvatar.jsx'
import { StateView } from '../components/deck/index.js'
import { hiddenNameCode } from '../lib/nameVisibility.js'
import {
  MATCH_SAMPLE_COUNT,
  PLAYER_LOAD_OPTIONS,
  loadGameAssets,
  loadGameDetail,
  loadGameList,
  loadLocalStats,
  loadPlayerGameDetail,
  loadPlayerGames,
  loadPlayerHistory,
  loadPlayerProfile,
  loadPlayerSearch,
  loadPlayerStats,
  loadStatsWithRetry,
  loadTeammates,
  syncMatchStore,
  syncTeammates
} from '../lib/matchStats.js'
import { MODE_META, buildDashboard } from '../lib/matchDeck.js'
import { useShowSummonerName } from '../lib/nameVisibility.js'
import { useAppSettings, LOAD_COUNT_OPTIONS } from '../lib/settings.js'
import { reportRefresh } from '../lib/refreshStatus.js'

const VIEW_ORDER = { dashboard: 0, archive: 1 }
const EMPTY_DETAIL_STATE = { loading: false, error: '' }
const MetricsPanelMemo = memo(MetricsPanel)
const TrendPanelMemo = memo(TrendPanel)
const TimePanelMemo = memo(TimePanel)
const ChampionPanelMemo = memo(ChampionPanel)
const TeammatesPanelMemo = memo(TeammatesPanel)
const MatchLogPanelMemo = memo(MatchLogPanel)
const PlayerProfilePanelMemo = memo(PlayerProfilePanel)
const PlayerTabsMemo = memo(PlayerTabs)

export default function MatchStatsPage({ api, visible = true, connected = false, collection = null, focusRequest = null, refreshToken = 0 }) {
  const showName = useShowSummonerName()
  const { settings } = useAppSettings()
  const [view, setView] = useState('dashboard')
  const [mode, setMode] = useState('all')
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
  const [pendingGame, setPendingGame] = useState(null)
  const [detailStates, setDetailStates] = useState({})
  const [soloState, setSoloState] = useState({ busy: false, progress: null, error: '' })
  const [version, setVersion] = useState(0)
  const [autoSync, setAutoSync] = useState(null)
  const [friendsDoc, setFriendsDoc] = useState(null)
  const [playerQuery, setPlayerQuery] = useState('')
  const [playerSearchState, setPlayerSearchState] = useState({ open: false, busy: false, type: '', query: '', results: [], error: '', note: '', fallback: false, capped: false })
  const playerSearchSeq = useRef(0)

  const [activeKey, setActiveKey] = useState('self')
  const [tabs, setTabs] = useState([{ key: 'self' }])
  const [selfProfile, setSelfProfile] = useState(null)
  const [otherData, setOtherData] = useState(null)
  const [otherStatus, setOtherStatus] = useState('idle')
  const [otherError, setOtherError] = useState('')
  const [otherLoadingMore, setOtherLoadingMore] = useState(false)
  const [loadCount, setLoadCount] = useState(() => Number(settings.defaultLoadCount) || 50)
  // 战绩指挥台固定按最多 1000 场统计；详细战绩才按「默认加载局数」拉取并允许切换
  const statsCount = view === 'dashboard' ? MATCH_SAMPLE_COUNT : loadCount
  const [selfCompare, setSelfCompare] = useState(null)
  const loadOptions = useMemo(
    () => [...new Set([...LOAD_COUNT_OPTIONS, ...PLAYER_LOAD_OPTIONS, Number(settings.defaultLoadCount) || 50, loadCount])].sort((a, b) => a - b),
    [settings.defaultLoadCount, loadCount]
  )

  useEffect(() => {
    const next = Number(settings.defaultLoadCount) || 50
    setLoadCount((prev) => (prev === next ? prev : next))
  }, [settings.defaultLoadCount, activeKey])

  const detailCache = useRef(new Map())
  const selfCacheRef = useRef(new Map())
  const loadCountRef = useRef(loadCount)
  const requestRef = useRef(0)
  const dataRef = useRef(null)
  const lastModeRef = useRef(null)
  const modeRef = useRef(mode)
  const syncBusyRef = useRef(false)
  const soloBusyRef = useRef(false)
  const soloAutoRef = useRef(new Set())
  const lastAutoSyncRef = useRef(0)
  const friendsAtRef = useRef(0)
  const friendsDocRef = useRef(null)
  const soloRequestRef = useRef(0)
  const otherCacheRef = useRef(new Map())
  const otherRequestRef = useRef(0)
  const otherDataKeyRef = useRef('')
  const profileCacheRef = useRef(new Map())
  const activeKeyRef = useRef(activeKey)
  const tabsRef = useRef(tabs)
  loadCountRef.current = loadCount
  dataRef.current = data
  friendsDocRef.current = friendsDoc
  modeRef.current = mode
  activeKeyRef.current = activeKey
  tabsRef.current = tabs

  const client = api || window.lol
  const isOther = activeKey !== 'self'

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
    // 切回战绩页时 60 秒内复用好友标记，避免重复 IPC 与整页重绘
    if (friendsDocRef.current && Date.now() - friendsAtRef.current < 60000) return undefined
    let cancelled = false
    Promise.resolve()
      .then(() => client.matchFriends({ force: !!connected }))
      .then((response) => {
        if (!cancelled && response && response.ok && response.data) {
          friendsAtRef.current = Date.now()
          setFriendsDoc(response.data)
        }
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [client, connected, visible])

  useEffect(() => {
    if (activeKeyRef.current !== 'self') return undefined
    const requestId = ++requestRef.current
    const firstLoad = !dataRef.current
    const modeChanged = !!lastModeRef.current && lastModeRef.current !== mode
    if (firstLoad) setStatus('loading')
    else if (modeChanged) setSwitching(true)
    setError('')
    setNotice('')

    const cacheKey = `${version}|${mode}|${statsCount}`
    const cached = selfCacheRef.current.get(cacheKey)
    if (cached) {
      setData(cached.stats)
      setGameList(cached.games)
      setTeammatesDoc(cached.teammates)
      setStatus('success')
      setSwitching(false)
      lastModeRef.current = mode
      return undefined
    }

    let cancelled = false
    const startedAt = Date.now()
    const loadOnce = () => Promise.all([
      loadLocalStats(client, { mode, count: statsCount }),
      loadGameList(client, { mode, count: statsCount }).catch(() => null),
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
        const games = listResult || { games: [] }
        selfCacheRef.current.set(cacheKey, { stats: statsResult, games, teammates: teammatesResult })
        setData(statsResult)
        setGameList(games)
        setTeammatesDoc(teammatesResult)
        setStatus('success')
        setSwitching(false)
        lastModeRef.current = mode
        // 后台预取详细战绩默认场数，切到详细战绩时直接用缓存，避免等待
        const archiveCount = loadCountRef.current
        if (statsCount === MATCH_SAMPLE_COUNT && archiveCount && archiveCount !== MATCH_SAMPLE_COUNT) {
          const prefetchKey = `${version}|${mode}|${archiveCount}`
          if (!selfCacheRef.current.has(prefetchKey)) {
            Promise.all([
              loadLocalStats(client, { mode, count: archiveCount }),
              loadGameList(client, { mode, count: archiveCount }).catch(() => null),
              loadTeammates(client, { mode }).catch(() => null)
            ]).then(([pStats, pList, pTeammates]) => {
              if (pStats) selfCacheRef.current.set(prefetchKey, { stats: pStats, games: pList || { games: [] }, teammates: pTeammates })
            }).catch(() => {})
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
  }, [client, mode, version, connected, statsCount])

  useEffect(() => {
    if (connected) setSyncError('')
  }, [connected])

  // 本人资料（段位 / 英雄点数 / 头像）
  useEffect(() => {
    if (!visible || isOther || !data?.puuid) return undefined
    const target = data.puuid
    const cached = profileCacheRef.current.get(target)
    if (cached) {
      setSelfProfile(cached)
      return undefined
    }
    let cancelled = false
    loadPlayerProfile(client, { puuid: target })
      .then((profile) => {
        if (cancelled || !profile) return
        if (profile.available) profileCacheRef.current.set(target, profile)
        setSelfProfile(profile)
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [client, data?.puuid, isOther, connected, visible])

  // 查看他人时，准备同模式的本人数据用于对比（M1 总体胜率 / M2 状态走势）
  useEffect(() => {
    if (!visible || !client || !isOther) return undefined
    let cancelled = false
    setSelfCompare(null)
    Promise.all([
      loadLocalStats(client, { mode, count: statsCount }),
      loadGameList(client, { mode, count: statsCount }).catch(() => null)
    ])
      .then(([stats, games]) => {
        if (cancelled) return
        setSelfCompare(stats ? { stats, gamesDoc: games || { games: [] } } : null)
      })
      .catch(() => {
        if (!cancelled) setSelfCompare(null)
      })
    return () => { cancelled = true }
  }, [client, visible, isOther, mode, version, connected, statsCount])

  // 查看他人：按 puuid 拉公开战绩（默认读「默认加载局数」，可在详细战绩里临时切换 50/100/200/500/1000）
  useEffect(() => {
    otherRequestRef.current += 1
    const requestId = otherRequestRef.current
    if (!isOther) {
      setOtherData(null)
      setOtherStatus('idle')
      setOtherError('')
      setOtherLoadingMore(false)
      otherDataKeyRef.current = ''
      return undefined
    }
    if (!client) return undefined
    const target = activeKey
    const dataKey = `${target}|${mode}`
    const cacheKey = `${dataKey}|${statsCount}|${version}`
    const cached = otherCacheRef.current.get(cacheKey)
    if (cached) {
      otherDataKeyRef.current = dataKey
      setOtherData(cached)
      setOtherStatus('success')
      setOtherError('')
      setOtherLoadingMore(false)
      setSwitching(false)
      return undefined
    }
    const soft = otherDataKeyRef.current === dataKey
    let cancelled = false
    setOtherStatus('loading')
    setOtherError('')
    if (soft) {
      setOtherLoadingMore(true)
    } else {
      setOtherData(null)
      setOtherLoadingMore(false)
      setSwitching(true)
    }
    const cachedProfile = profileCacheRef.current.get(target)
    const previousHistory = soft && otherData ? otherData.history : null
    Promise.all([
      loadPlayerStats(client, { puuid: target, mode, count: statsCount }),
      loadPlayerGames(client, {
        puuid: target,
        mode,
        count: statsCount,
        viewerPuuid: dataRef.current?.puuid || null
      }),
      cachedProfile ? Promise.resolve(cachedProfile) : loadPlayerProfile(client, { puuid: target }).catch(() => null),
      previousHistory ? Promise.resolve(previousHistory) : loadPlayerHistory(client, { puuid: target }).catch(() => null)
    ])
      .then(([stats, games, profile, history]) => {
        if (cancelled || requestId !== otherRequestRef.current) return
        const bundle = { stats, games: games || { games: [] }, profile, history }
        otherCacheRef.current.set(cacheKey, bundle)
        otherDataKeyRef.current = dataKey
        if (profile && profile.available) profileCacheRef.current.set(target, profile)
        setOtherData(bundle)
        setOtherStatus('success')
        setOtherError('')
        setOtherLoadingMore(false)
        setSwitching(false)
        if (profile && profile.summoner) {
          const sm = profile.summoner
          setTabs((prev) => prev.map((tab) => (tab.key === target
            ? {
                ...tab,
                gameName: sm.gameName || tab.gameName,
                tagLine: sm.tagLine || tab.tagLine,
                profileIconId: sm.profileIconId || tab.profileIconId
              }
            : tab)))
        }
      })
      .catch((err) => {
        if (cancelled || requestId !== otherRequestRef.current) return
        setOtherError(err.message || '玩家战绩读取失败')
        setOtherStatus('error')
        setOtherLoadingMore(false)
        setSwitching(false)
      })
    return () => { cancelled = true }
  }, [client, activeKey, isOther, mode, statsCount, version])

  useEffect(() => {
    detailCache.current.clear()
    setDetailStates({})
    setExpandedGameId(null)
  }, [activeKey, mode])

  useEffect(() => {
    selfCacheRef.current.clear()
  }, [version, connected])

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
    lastAutoSyncRef.current = Date.now()
    syncBusyRef.current = true
    setSyncBusy(true)
    setSyncError('')
    setSyncDone(null)
    setSyncProgress(null)
    try {
      const result = await syncMatchStore(client, { count: MATCH_SAMPLE_COUNT })
      setSyncDone(result)
      reportRefresh('stats', { ok: true, note: `新增 ${Number(result.added) || 0} 场 · 更新 ${Number(result.updated) || 0} 场` })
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
      const message = err.code ? `${err.message || '同步失败'}（${err.code}）` : (err.message || '同步失败')
      setSyncError(message)
      reportRefresh('stats', { ok: false, note: message })
    } finally {
      syncBusyRef.current = false
      setSyncBusy(false)
    }
  }, [client, runTeammateSync])

  // 进入战绩页签时自动做一次增量同步：先展示本地缓存，同步完成后再刷新视图
  useEffect(() => {
    if (!visible || !connected || !client || typeof client.matchSync !== 'function') return undefined
    // 切回战绩页时 5 分钟内不重复自动同步，避免每次切页都跑一遍增量同步
    if (Date.now() - lastAutoSyncRef.current < 5 * 60 * 1000) return undefined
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
      const detail = isOther
        ? await loadPlayerGameDetail(client, { puuid: activeKey, gameId, count: loadCount })
        : await loadGameDetail(client, gameId)
      detailCache.current.set(gameId, detail)
      if (token > 0) setDetailStates((prev) => ({ ...prev, [gameId]: { loading: false, error: '' } }))
    } catch (err) {
      setDetailStates((prev) => ({ ...prev, [gameId]: { loading: false, error: err.message || '读取失败' } }))
    }
  }, [client, isOther, activeKey, loadCount])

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
    if (activeKeyRef.current !== 'self') return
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
    setSwitching(true)
    setExpandedGameId(null)
    setMode(next)
  }, [])

  const selectTab = useCallback((key) => {
    if (!key || key === activeKeyRef.current) return
    const wasOther = activeKeyRef.current !== 'self'
    setActiveKey(key)
    if (key === 'self' && wasOther) setVersion((value) => value + 1)
  }, [])

  const openPlayer = useCallback((player) => {
    if (!player || !player.puuid) return
    const selfPuuid = dataRef.current?.puuid
    if (selfPuuid && player.puuid === selfPuuid) {
      if (activeKeyRef.current !== 'self') selectTab('self')
      setPlayerSearchState((prev) => ({ ...prev, open: false, results: [] }))
      return
    }
    setTabs((prev) => {
      if (prev.some((tab) => tab.key === player.puuid)) return prev
      return [...prev, {
        key: player.puuid,
        puuid: player.puuid,
        gameName: player.gameName || '',
        tagLine: player.tagLine || '',
        profileIconId: Number(player.profileIconId) || 0
      }]
    })
    setActiveKey(player.puuid)
    setPlayerSearchState((prev) => ({ ...prev, open: false, results: [] }))
  }, [selectTab])

  const searchPlayer = useCallback(async () => {
    const query = playerQuery.trim()
    if (!query) return
    const seq = ++playerSearchSeq.current
    setPlayerSearchState({ open: true, busy: true, type: '', query, results: [], error: '', note: '', fallback: false, capped: false })
    try {
      const data = await loadPlayerSearch(client, { query })
      if (seq !== playerSearchSeq.current) return
      setPlayerSearchState({
        open: true,
        busy: false,
        type: data?.type || '',
        query,
        results: Array.isArray(data?.results) ? data.results : [],
        error: '',
        note: data?.note || '',
        fallback: !!data?.fallback,
        capped: !!data?.capped,
      })
    } catch (err) {
      if (seq !== playerSearchSeq.current) return
      setPlayerSearchState({ open: true, busy: false, type: '', query, results: [], error: (err && err.message) || '玩家搜索失败', note: '', fallback: false, capped: false })
    }
  }, [client, playerQuery])

  // 从房间角色卡或对局卡片跳转过来：切到该玩家的详细战绩（按来源模式），并展开指定对局
  useEffect(() => {
    const req = focusRequest
    if (!req || !req.puuid) return
    const target = String(req.puuid)
    const targetMode = ['all', 'normal', 'solo', 'flex', 'aram'].includes(req.mode) ? req.mode : 'all'
    if (req.isSelf) {
      setActiveKey('self')
    } else {
      setTabs((prev) => (prev.some((tab) => tab.key === target)
        ? prev
        : [...prev, {
            key: target,
            puuid: target,
            gameName: req.gameName || '',
            tagLine: req.tagLine || '',
            profileIconId: Number(req.profileIconId) || 0,
          }]))
      setActiveKey(target)
    }
    setMode(targetMode)
    setView('archive')
    setPendingGame(req.gameId
      ? { gameId: Number(req.gameId), targetKey: req.isSelf ? 'self' : target, mode: targetMode }
      : null)
  }, [focusRequest && focusRequest.nonce])

  const closeTab = useCallback((key) => {
    if (!key || key === 'self') return
    const prev = tabsRef.current
    const index = prev.findIndex((tab) => tab.key === key)
    if (index < 0) return
    const next = prev.filter((tab) => tab.key !== key)
    setTabs(next)
    tabsRef.current = next
    otherCacheRef.current.forEach((_, cacheKey) => {
      if (String(cacheKey).startsWith(`${key}|`)) otherCacheRef.current.delete(cacheKey)
    })
    if (activeKeyRef.current === key) {
      const fallback = next[Math.max(0, index - 1)]?.key || 'self'
      setActiveKey(fallback)
      if (fallback === 'self') setVersion((value) => value + 1)
    }
  }, [])

  const activeStats = isOther ? (otherData ? otherData.stats : null) : data
  const activeGamesDoc = isOther ? (otherData ? otherData.games : { games: [] }) : (gameList || { games: [] })
  const activeProfile = isOther ? (otherData ? otherData.profile : null) : selfProfile
  const activeHistory = isOther && otherData ? otherData.history : null
  const activeStatus = isOther ? otherStatus : status
  const activeError = isOther ? otherError : error
  const viewerPuuid = data?.puuid || null
  const subjectPuuid = isOther ? activeKey : (data?.puuid || null)

  const dash = useMemo(
    () => activeStats
      ? buildDashboard({
          stats: activeStats,
          gamesDoc: activeGamesDoc,
          teammatesView: isOther ? null : teammatesDoc,
          assets
        })
      : null,
    [activeStats, activeGamesDoc, teammatesDoc, assets, isOther]
  )

  const selfCompareDash = useMemo(() => {
    if (!isOther || !selfCompare) return null
    return buildDashboard({ stats: selfCompare.stats, gamesDoc: selfCompare.gamesDoc, teammatesView: null, assets })
  }, [isOther, selfCompare, assets])

  const subjectName = useMemo(() => {
    if (!isOther) return ''
    const tab = tabs.find((item) => item.key === activeKey)
    const sm = activeProfile && activeProfile.summoner
    const gn = (sm && sm.gameName) || (tab && tab.gameName) || ''
    const tl = (sm && sm.tagLine) || (tab && tab.tagLine) || ''
    return gn ? `${gn}${tl ? `#${tl}` : ''}` : '该玩家'
  }, [isOther, activeKey, tabs, activeProfile])

  const selfInfo = useMemo(() => {
    const sm = (selfProfile && selfProfile.summoner) || (collection && collection.summoner) || null
    if (!sm) return { gameName: '', tagLine: '', profileIconId: 0, level: null }
    return {
      gameName: sm.gameName || '',
      tagLine: sm.tagLine || '',
      profileIconId: Number(sm.profileIconId) || 0,
      level: sm.level || sm.summonerLevel || null
    }
  }, [selfProfile, collection])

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
        selfPuuid={viewerPuuid}
        subjectPuuid={subjectPuuid}
        friends={friendIndex}
        expanded={expanded}
        onToggle={toggleGame}
        onPlayerClick={openPlayer}
        detail={detailCache.current.get(row.gameId)}
        detailState={detailStates[row.gameId] || EMPTY_DETAIL_STATE}
        onRetryDetail={retryDetail}
      />
    )
  }, [assets, viewerPuuid, subjectPuuid, friendIndex, detailStates, expandedGameId, retryDetail, toggleGame, openPlayer])

  useEffect(() => {
    if (!pendingGame || view !== 'archive') return undefined
    if (activeStatus !== 'success' || !activeStats || !activeGamesDoc) return undefined
    if (pendingGame.targetKey === 'self' && isOther) return undefined
    if (pendingGame.targetKey !== 'self' && (!isOther || activeKey !== pendingGame.targetKey)) return undefined
    const statsMode = activeStats.mode || ''
    if (statsMode && statsMode !== pendingGame.mode) return undefined
    const gameId = pendingGame.gameId
    const found = (activeGamesDoc.games || []).some((row) => Number(row.gameId) === gameId)
    setPendingGame(null)
    if (!found) return undefined
    if (!detailCache.current.has(gameId)) loadDetail(gameId)
    setExpandedGameId(gameId)
    const timer = setTimeout(() => {
      try {
        const el = document.querySelector(`[data-game-id="${gameId}"]`)
        if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center', behavior: 'smooth' })
      } catch { /* ignore */ }
    }, 180)
    return () => clearTimeout(timer)
  }, [pendingGame, view, activeStatus, activeStats, activeGamesDoc, activeKey, isOther, mode, loadCount, loadDetail])

  const loadingFirst = activeStatus === 'loading' && !activeStats
  const errorFirst = activeStatus === 'error' && !activeStats && activeError
  const needsSync = !isOther && status === 'success' && data && data.window && data.window.count === 0
  const canAct = !!activeStats && Number(activeStats.summary?.games) > 0
  const modeLabel = MODE_META[mode]?.label || '当前模式'
  const showTabs = isOther || !!data

  const retryActive = useCallback(() => {
    if (isOther) {
      otherCacheRef.current.delete(`${activeKey}|${mode}|${statsCount}|${version}`)
    }
    setVersion((value) => value + 1)
    reportRefresh('stats', { ok: true, note: isOther ? '已重新读取该玩家战绩' : '已重新读取战绩' })
  }, [isOther, activeKey, mode, view, statsCount])

  const backToSelf = useCallback(() => {
    if (activeKeyRef.current !== 'self') selectTab('self')
  }, [selectTab])

  // 顶栏全局刷新：本人战绩触发一次增量同步；正在看他人战绩时重新读取该玩家数据
  useEffect(() => {
    if (!refreshToken) return
    if (isOther) {
      retryActive()
      return
    }
    if (connected && client && typeof client.matchSync === 'function') runSync({ manual: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshToken])

  const loadStates = (
    <>
      {loadingFirst ? (
        <StateView
          title={isOther ? '正在读取他的公开战绩' : '正在读取当前模式的战绩窗口'}
          hint={isOther
            ? (view === 'dashboard'
              ? '战绩指挥台固定读取最近最多 1000 场公开战绩汇总；详细战绩默认只拉取「默认加载局数」场，可在详细战绩里切换。'
              : `先读取最近 ${loadCount} 场公开战绩（默认加载局数）；可在上方把拉取场数切换到更多场次。`)
            : (view === 'dashboard'
              ? '首次加载会同时准备四个模式的历史窗口与常驻队友数据；战绩指挥台固定按最近最多 1000 场统计。'
              : `正在读取最近 ${loadCount} 场详细战绩；可在上方把拉取场数切换到更多场次。`)}
        />
      ) : null}
      {errorFirst ? (
        <StateView
          tone="error"
          title={isOther ? '玩家公开战绩加载失败' : '战绩加载失败'}
          hint={activeError}
          action={<button type="button" className="btn" onClick={retryActive}>重试</button>}
        />
      ) : null}
      {activeStatus === 'error' && activeStats ? <div className="rd-notice is-error">战绩刷新失败：{activeError}</div> : null}
    </>
  )

  const overviewForModes = (dash && dash.meta && dash.meta.modeOverview) || {}
  const modeOrderForTabs = (activeStats && activeStats.modeOrder) || (data && data.modeOrder) || []

  // 按 ID 查玩家：放在顶栏右上角（与视图切换、模式切换同一行）
  const playerSearchBox = (
    <div className="rd-player-search-wrap">
      <div className="rd-player-search">
        <input
          className="input"
          type="search"
          value={playerQuery}
          onChange={(event) => setPlayerQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') { event.preventDefault(); searchPlayer() }
            if (event.key === 'Escape') setPlayerSearchState((prev) => ({ ...prev, open: false, results: [] }))
          }}
          placeholder="按 ID 查玩家：名字#标签 / 名字（模糊） / PUUID"
          aria-label="按 ID 搜索玩家"
        />
        <button type="button" className="btn" onClick={searchPlayer} disabled={!playerQuery.trim() || playerSearchState.busy}>
          {playerSearchState.busy ? '搜索中…' : '搜索玩家'}
        </button>
      </div>
      {playerSearchState.open ? (
        <div className="rd-player-results" role="listbox" aria-label="玩家搜索结果">
          <div className="rd-player-results-head">
            <span>
              {playerSearchState.busy
                ? '正在搜索…'
                : playerSearchState.error
                  ? '搜索失败'
                  : `${playerSearchState.type === 'exact' ? '精确' : playerSearchState.type === 'puuid' ? 'PUUID' : '模糊'}搜索：${playerSearchState.results.length} 个结果${playerSearchState.capped ? '（已截断）' : ''}`}
            </span>
            <button type="button" className="rd-player-results-close" onClick={() => setPlayerSearchState((prev) => ({ ...prev, open: false, results: [] }))}>关闭</button>
          </div>
          {playerSearchState.error ? <div className="rd-player-results-empty">{playerSearchState.error}</div> : null}
          {!playerSearchState.busy && !playerSearchState.error && !playerSearchState.results.length ? (
            <div className="rd-player-results-empty">没有找到匹配的玩家{playerSearchState.note ? `（${playerSearchState.note}）` : ''}</div>
          ) : null}
          {playerSearchState.results.map((item) => (
            <button key={item.puuid} type="button" role="option" className="rd-player-result" onClick={() => openPlayer(item)}>
              <ProfileAvatar profileIconId={item.profileIconId} assets={assets} size={26} rounded={4} title={item.gameName} />
              <span className="rd-player-result-name">{showName ? `${item.gameName || '未知玩家'}${item.tagLine ? `#${item.tagLine}` : ''}` : hiddenNameCode(item.puuid || item.gameName)}</span>
              {item.level ? <small>Lv.{item.level}</small> : null}
              {item.privacy === 'PRIVATE' ? <em>隐藏</em> : null}
            </button>
          ))}
          {playerSearchState.note && playerSearchState.results.length ? <div className="rd-player-results-note">{playerSearchState.note}</div> : null}
        </div>
      ) : null}
    </div>
  )

  return (
    <section className="stats-page rd-page" aria-busy={activeStatus === 'loading'} hidden={!visible}>
      <div className="rd-dock">
        <MatchViewSwitcher
          value={view}
          onChange={selectView}
          autoSync={autoSync}
          mode={mode}
          modeOrder={modeOrderForTabs}
          overview={overviewForModes}
          onSelectMode={selectMode}
          switchBusy={switching}
          rightSlot={playerSearchBox}
        />
      </div>

      <div className="rd-stage">
        <div className={'rd-view rd-view-dashboard' + viewClass('dashboard')} aria-hidden={view !== 'dashboard'}>
          {showTabs ? (
            <PlayerTabsMemo
              tabs={tabs}
              activeKey={activeKey}
              view="dashboard"
              selfInfo={selfInfo}
              assets={assets}
              onSelect={selectTab}
              onClose={closeTab}
            />
          ) : null}
          {loadStates}
          {activeStats && dash ? (
            <div className={'rd-dashboard' + (switching ? ' is-sampling' : '')}>
              {!canAct ? (
                <StateView
                  title={isOther ? `${modeLabel}窗口暂无他的有效对局` : `${modeLabel}窗口暂无有效对局`}
                  hint={needsSync ? '同步四个模式窗口后即可查看该模式的指标、走势、时段、英雄、队友与对局日志。' : '当前模式已收录的对局中没有有效样本，可同步更多对局或切换模式。'}
                />
              ) : (
                <>
                  <div className="rd-row rd-row-overview">
                    <MetricsPanelMemo dash={dash} compare={selfCompareDash} />
                    <TrendPanelMemo dash={dash} compare={selfCompareDash} />
                  </div>
                  <div className="rd-row rd-row-middle">
                    <TimePanelMemo dash={dash} mode={mode} />
                    <ChampionPanelMemo dash={dash} />
                  </div>
                  {!isOther ? (
                    <div className="rd-row rd-row-duo">
                      <TeammatesPanelMemo dash={dash} teammateSync={soloState} onSyncTeammates={runTeammateSync} />
                    </div>
                  ) : null}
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
          {showTabs ? (
            <PlayerTabsMemo
              tabs={tabs}
              activeKey={activeKey}
              view="archive"
              selfInfo={selfInfo}
              assets={assets}
              onSelect={selectTab}
              onClose={closeTab}
            />
          ) : null}
          {loadStates}
          {activeStats && dash ? (
            canAct ? (
              <div className="rd-archive-shell">
                <PlayerProfilePanelMemo
                  client={client}
                  isSelf={!isOther}
                  profile={activeProfile}
                  profileLoading={isOther ? otherStatus === 'loading' && !activeProfile : (!!data?.puuid && !selfProfile)}
                  stats={activeStats}
                  overview={activeStats.overview || null}
                  modeLabel={modeLabel}
                  collection={isOther ? null : collection}
                  assets={assets}
                  games={dash.gamesAll}
                  history={activeHistory}
                  historyLoading={isOther && otherStatus === 'loading' && !activeHistory}
                  viewerPuuid={viewerPuuid}
                  subjectPuuid={subjectPuuid}
                  connected={connected}
                  onOpenPlayer={openPlayer}
                  onBackToSelf={backToSelf}
                />
                <MatchLogPanelMemo
                  dash={dash}
                  assets={assets}
                  friendsSource={friendsDoc?.source || 'none'}
                  renderGameCard={renderGameCard}
                  loading={false}
                  isOther={isOther}
                  subjectName={subjectName}
                  subjectPuuid={subjectPuuid || ''}
                  loadCount={loadCount}
                  loadOptions={loadOptions}
                  defaultLoadCount={Number(settings.defaultLoadCount) || 50}
                  onLoadCountChange={setLoadCount}
                  loadingMore={otherLoadingMore}
                  onBackToSelf={backToSelf}
                />
              </div>
            ) : (
              <StateView
                title={isOther ? `${modeLabel}窗口暂无他的有效对局` : `${modeLabel}窗口暂无有效对局`}
                hint={needsSync ? '同步四个模式窗口后即可在此翻阅完整对局档案。' : '当前模式已收录的对局中没有有效样本，可同步更多对局或切换模式。'}
              />
            )
          ) : null}
        </div>

      </div>
    </section>
  )
}
