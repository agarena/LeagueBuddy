import { useCallback, useEffect, useRef, useState } from 'react'
import { staticApi, loadSnapshotJson } from '../staticApi.js'
import { MODE_META, MODE_ORDER, computeDashboard, sampleLevelOf } from './data.js'
import TopBar from './components/TopBar.jsx'
import ScopeBar from './components/ScopeBar.jsx'
import MetricsPanel from './components/MetricsPanel.jsx'
import FormPanel from './components/FormPanel.jsx'
import TimePanel from './components/TimePanel.jsx'
import ChampionPanel from './components/ChampionPanel.jsx'
import TeammatesPanel from './components/TeammatesPanel.jsx'
import MatchLogPanel from './components/MatchLogPanel.jsx'
import ArchiveDrawer from './components/ArchiveDrawer.jsx'
import { BrandMark } from './components/Icons.jsx'

const MIN_SWITCH_MS = 360
const DEFAULT_MODE = 'aram'

function Dashboard({ dash, assets, loadDetail, onOpenArchive }) {
  return (
    <div className="rd-dashboard">
      <div className="rd-row rd-row-overview">
        <MetricsPanel dash={dash} />
        <FormPanel dash={dash} />
      </div>
      <div className="rd-row rd-row-middle">
        <TimePanel dash={dash} />
        <ChampionPanel dash={dash} />
      </div>
      <div className="rd-row rd-row-duo">
        <TeammatesPanel dash={dash} />
      </div>
      <div className="rd-row rd-row-log">
        <MatchLogPanel dash={dash} assets={assets} loadDetail={loadDetail} onOpenArchive={onOpenArchive} />
      </div>
    </div>
  )
}

function BootScreen({ error, onRetry }) {
  return (
    <div className="rd-boot">
      <div className="rd-boot-panel">
        <div className="rd-boot-mark">
          <BrandMark size={54} />
        </div>
        <div className="rd-eyebrow">
          <i className="rd-eyebrow-tick" aria-hidden="true" />
          MATCH INTELLIGENCE <em>//</em> BOOT SEQUENCE
        </div>
        {error ? (
          <>
            <h1>快照载入失败</h1>
            <p className="rd-boot-error">{error}</p>
            <button type="button" className="rd-action-btn is-primary" onClick={onRetry}>
              重新载入
            </button>
          </>
        ) : (
          <>
            <h1>战绩指挥台</h1>
            <p className="rd-boot-copy">载入本地静态快照 · 初始化分析模块</p>
            <div className="rd-boot-bar" aria-hidden="true">
              <i />
            </div>
            <span className="rd-boot-meta">LOCAL STORE SNAPSHOT · NO NETWORK REQUEST</span>
          </>
        )}
      </div>
    </div>
  )
}

export default function App() {
  const [mode, setMode] = useState(DEFAULT_MODE)
  const [assets, setAssets] = useState(null)
  const [meta, setMeta] = useState(null)
  const [summaries, setSummaries] = useState(null)
  const [dash, setDash] = useState(null)
  const [status, setStatus] = useState('booting')
  const [bootError, setBootError] = useState('')
  const [bootNonce, setBootNonce] = useState(0)
  const [epoch, setEpoch] = useState(0)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [toast, setToast] = useState(null)

  const statsCacheRef = useRef({})
  const gamesCacheRef = useRef({})
  const detailCacheRef = useRef(new Map())
  const switchTokenRef = useRef(0)
  const toastTimerRef = useRef(0)
  const assetsRef = useRef(null)
  const metaRef = useRef(null)
  assetsRef.current = assets
  metaRef.current = meta

  const notify = useCallback((text) => {
    window.clearTimeout(toastTimerRef.current)
    setToast({ id: Date.now(), text })
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3000)
  }, [])

  useEffect(() => () => window.clearTimeout(toastTimerRef.current), [])

  useEffect(() => {
    let cancelled = false
    setStatus('booting')
    setBootError('')
    ;(async () => {
      try {
        const [assetsRes, metaData, statsEntries] = await Promise.all([
          staticApi.matchAssets(),
          loadSnapshotJson('meta.json').catch(() => null),
          Promise.all(
            MODE_ORDER.map(async (modeKey) => {
              const response = await staticApi.matchLocal({ mode: modeKey, count: 1000 })
              return [modeKey, response]
            })
          ),
        ])
        if (!assetsRes.ok) throw new Error(assetsRes.error || '素材快照读取失败')
        const statsMap = {}
        const summariesMap = {}
        for (const [modeKey, response] of statsEntries) {
          if (!response.ok) throw new Error(response.error || `读取 ${MODE_META[modeKey].label} 统计失败`)
          statsMap[modeKey] = response.data
          const gamesCount = response.data.summary?.games || 0
          summariesMap[modeKey] = {
            games: gamesCount,
            winRate: response.data.summary?.winRate || 0,
            level: sampleLevelOf(gamesCount),
          }
        }
        const initialMode = MODE_ORDER.includes(DEFAULT_MODE) ? DEFAULT_MODE : MODE_ORDER[0]
        const gamesRes = await staticApi.matchGames({ mode: initialMode, count: 1000 })
        if (!gamesRes.ok) throw new Error(gamesRes.error || '读取对局列表失败')
        if (cancelled) return
        statsCacheRef.current = statsMap
        gamesCacheRef.current[initialMode] = gamesRes.data
        const nextMeta = metaData || {}
        const nextDash = computeDashboard({
          stats: statsMap[initialMode],
          gamesDoc: gamesRes.data,
          assets: assetsRes.data,
          meta: nextMeta,
        })
        setAssets(assetsRes.data)
        setMeta(nextMeta)
        setSummaries(summariesMap)
        setMode(initialMode)
        setDash(nextDash)
        setEpoch((value) => value + 1)
        setStatus('ready')
      } catch (error) {
        if (cancelled) return
        setBootError(error?.message || '未知错误')
        setStatus('bootError')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [bootNonce])

  const handleSelectMode = useCallback(
    (nextMode) => {
      if (nextMode === mode || status !== 'ready') return
      const previousMode = mode
      const token = ++switchTokenRef.current
      setMode(nextMode)
      setStatus('switching')
      const startedAt = performance.now()
      ;(async () => {
        try {
          const jobs = []
          if (!statsCacheRef.current[nextMode]) {
            jobs.push(
              staticApi.matchLocal({ mode: nextMode, count: 1000 }).then((response) => {
                if (!response.ok) throw new Error(response.error || '战绩读取失败')
                statsCacheRef.current[nextMode] = response.data
              })
            )
          }
          if (!gamesCacheRef.current[nextMode]) {
            jobs.push(
              staticApi.matchGames({ mode: nextMode, count: 1000 }).then((response) => {
                if (!response.ok) throw new Error(response.error || '对局列表读取失败')
                gamesCacheRef.current[nextMode] = response.data
              })
            )
          }
          await Promise.all(jobs)
          const elapsed = performance.now() - startedAt
          if (elapsed < MIN_SWITCH_MS) {
            await new Promise((resolve) => window.setTimeout(resolve, MIN_SWITCH_MS - elapsed))
          }
          if (token !== switchTokenRef.current) return
          const nextDash = computeDashboard({
            stats: statsCacheRef.current[nextMode],
            gamesDoc: gamesCacheRef.current[nextMode],
            assets: assetsRef.current,
            meta: metaRef.current || {},
          })
          setDash(nextDash)
          setEpoch((value) => value + 1)
          setStatus('ready')
        } catch (error) {
          if (token !== switchTokenRef.current) return
          setMode(previousMode)
          setStatus('ready')
          notify(`切换模式失败：${error?.message || '未知错误'}`)
        }
      })()
    },
    [mode, status, notify]
  )

  const loadDetail = useCallback((gameId) => {
    const cache = detailCacheRef.current
    if (cache.has(gameId)) return cache.get(gameId)
    const job = staticApi.matchGameDetail({ gameId }).then((response) => {
      if (!response?.ok) throw new Error(response?.error || '对局详情读取失败')
      return response.data
    })
    cache.set(gameId, job)
    job.catch(() => cache.delete(gameId))
    return job
  }, [])

  const openArchive = useCallback(() => setArchiveOpen(true), [])
  const closeArchive = useCallback(() => setArchiveOpen(false), [])
  const handleAction = useCallback((label) => notify(`静态快照原型：不执行真实「${label}」操作`), [notify])
  const retryBoot = useCallback(() => setBootNonce((value) => value + 1), [])

  if (status === 'booting' || status === 'bootError') {
    return <BootScreen error={status === 'bootError' ? bootError : ''} onRetry={retryBoot} />
  }

  return (
    <div className="rd-app">
      <TopBar storedGames={meta?.storedGames} />
      <main className="rd-main">
        <ScopeBar
          mode={mode}
          onSelectMode={handleSelectMode}
          summaries={summaries}
          meta={meta}
          dash={dash}
          busy={status === 'switching'}
          onAction={handleAction}
        />
        <div className={'rd-stage' + (status === 'switching' ? ' is-switching' : '')}>
          {status === 'switching' ? (
            <div className="rd-stage-veil" role="status" aria-live="polite">
              <div className="rd-veil-box">
                <i className="rd-scan-line" aria-hidden="true" />
                <i className="rd-sample-dot" aria-hidden="true" />
                <span>RE-SAMPLING · 正在切换至 {MODE_META[mode]?.label} 样本，重算分析模块…</span>
              </div>
            </div>
          ) : null}
          <Dashboard key={epoch} dash={dash} assets={assets} loadDetail={loadDetail} onOpenArchive={openArchive} />
        </div>
      </main>
      <ArchiveDrawer open={archiveOpen} onClose={closeArchive} dash={dash} assets={assets} loadDetail={loadDetail} />
      {toast ? (
        <div key={toast.id} className="rd-toast" role="status">
          <i className="rd-sample-dot" aria-hidden="true" />
          {toast.text}
        </div>
      ) : null}
    </div>
  )
}
