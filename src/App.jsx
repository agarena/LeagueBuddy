import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import StorePage from './pages/StorePage.jsx'
import SettingsPage from './pages/SettingsPage.jsx'
import PlanPage from './pages/PlanPage.jsx'
import MatchStatsPage from './pages/MatchStatsPage.jsx'
import ClientPage from './pages/ClientPage.jsx'
import BlueEssencePage from './pages/BlueEssencePage.jsx'
import LootPage from './pages/LootPage.jsx'
import SendPresetsPage from './pages/SendPresetsPage.jsx'
import { mockApi, mockAnalysis, mockUsage } from './mock.js'
import { formatWalletEssence } from './lib.js'
import { loadVideoMap } from './lib/videos.js'
import { setupClipRecorder } from './lib/clipRecorder.js'
import { applyTheme, normalizeTheme, readQueryTheme } from './lib/theme.js'
import { REFRESH_SOURCES, formatRefreshTime, getRefreshSnapshot, reportRefresh, subscribeRefresh } from './lib/refreshStatus.js'
import { ShowSummonerNameContext, hiddenNameCode } from './lib/nameVisibility.js'
import { AppSettingsContext, DEFAULT_APP_SETTINGS, mergeAppSettings } from './lib/settings.js'
import { VoiceProvider } from './lib/voiceContext.jsx'
import { ClientLinkContext } from './lib/clientLink.js'
import UpdateModal from './components/UpdateModal.jsx'
import DailyCheckin from './components/claim/DailyCheckin.jsx'
import AiGateControl from './components/AiGateControl.jsx'
import BrandLogo from './components/BrandLogo.jsx'
import ChatStatusBadge from './components/chat/ChatStatusBadge.jsx'
import {
  IconEye,
  IconEyeOff,
  IconSun,
  IconMoon,
  IconRefresh,
  IconSettings,
  IconMinimize,
  IconMaximize,
  IconX,
  IconGithub,
  IconDownload,
  IconChevronLeft,
  IconChevronRight,
  IconPin,
} from './components/Icon.jsx'

const MOCK = typeof location !== 'undefined' && /[?&]mock=1/.test(location.search)
const INIT_TAB = (typeof location !== 'undefined' && new URLSearchParams(location.search).get('tab')) || 'client'

if (MOCK) {
  try {
    window.lol = mockApi
  } catch {
    // Electron preload 暴露的 window.lol 为只读；开发期用 LEAGUEBUDDY_NO_PRELOAD=1 启动 mock 检查
  }
}
const api = MOCK ? mockApi : (typeof window !== 'undefined' ? window.lol : undefined)

const RELEASES_URL = 'https://github.com/agarena/LeagueBuddy/releases/latest'

export const TABS = [
  { key: 'client', label: '客户端' },
  { key: 'send', label: '发送' },
  { key: 'skins', label: '皮肤' },
  { key: 'loot', label: '战利品' },
  { key: 'stats', label: '战绩' },
  { key: 'blueEssence', label: '蓝色精粹购买' },
]

const SkinsPage = memo(function SkinsPage(props) {
  return (
    <div className="skins-page">
      <StorePage
        connected={props.connected}
        status={props.status}
        onRefresh={props.onRefresh}
        onElevate={props.onElevate}
        collection={props.collection}
        usage={props.usage}
        stats={props.stats}
        planFilter={props.planFilter}
        onPlanFilter={props.onPlanFilter}
        analysis={props.analysis}
        analysisPlanId={props.analysisPlanId}
        picked={props.picked}
        onAnalyze={props.onAnalyze}
        onTogglePick={props.onTogglePick}
        onPickAll={props.onPickAll}
        analyzeBusy={props.analyzeBusy}
        onOpenSkins={props.onOpenSkins}
        refreshToken={props.refreshToken}
        onOpenPlans={props.onOpenPlans}
      />
    </div>
  )
})
const ClientPageMemo = memo(ClientPage)
const SkinsPageMemo = SkinsPage
const LootPageMemo = memo(LootPage)
const MatchStatsPageMemo = memo(MatchStatsPage)
const BlueEssencePageMemo = memo(BlueEssencePage)
const SendPresetsPageMemo = memo(SendPresetsPage)
const DailyCheckinMemo = memo(DailyCheckin)
export default function App() {
  useEffect(() => {
    document.getElementById('boot-splash')?.remove()
  }, [])

  // 各数据源在读取完成后上报最近一次刷新时间与结果（悬停顶栏刷新按钮查看）
  useEffect(() => {
    setRefreshInfo(getRefreshSnapshot())
    return subscribeRefresh((_entry, snapshot) => setRefreshInfo(snapshot))
  }, [])

  const [tab, setTab] = useState(TABS.some((x) => x.key === INIT_TAB) ? INIT_TAB : 'client')
  const [refreshToken, setRefreshToken] = useState(0)
  const [refreshInfo, setRefreshInfo] = useState(() => getRefreshSnapshot())
  // 客户端流程进行到哪一步（匹配中 / 选人中…），不在客户端页时显示在顶栏，点击回到客户端页
  const [clientSession, setClientSession] = useState(null)
  const [status, setStatus] = useState(null)
  const [collection, setCollection] = useState(null)
  const [catalogInfo, setCatalogInfo] = useState(null)
  const [analysis, setAnalysis] = useState(MOCK ? mockAnalysis : null)
  const [picked, setPicked] = useState(() => new Set(MOCK ? mockAnalysis.groups.S.map((i) => i.skinId) : []))
  const [probe, setProbe] = useState(null)
  const [priceMode, setPriceMode] = useState(true)
  const [info, setInfo] = useState(null)
  const [usageData, setUsageData] = useState(MOCK ? mockUsage : null)
  const [statsData, setStatsData] = useState(null)
  const [busy, setBusy] = useState('')
  const [toast, setToast] = useState(null)
  const [drawer, setDrawer] = useState(null)
  const [showName, setShowName] = useState(true)
  const [appSettings, setAppSettings] = useState(DEFAULT_APP_SETTINGS)
  const [planFilter, setPlanFilter] = useState(null)
  const [plansOpen, setPlansOpen] = useState(false)
  const [dailyOpenSignal, setDailyOpenSignal] = useState(0)
  const [analysisPlanId, setAnalysisPlanId] = useState(null)
  const [statsFocus, setStatsFocus] = useState(null)
  const [updateInfo, setUpdateInfo] = useState(null)
  const openStats = useCallback((payload) => {
    if (payload && payload.puuid) setStatsFocus({ ...payload, nonce: Date.now() + Math.random() })
    setTab('stats')
  }, [])
  const onAutoSwitch = useCallback(() => setTab('client'), [])
  const openSkinsFromPlan = useCallback((pid) => {
    setPlanFilter(pid)
    setTab('skins')
  }, [])
  const handleOpenPlans = useCallback(() => setPlansOpen(true), [])
  const [updateOpen, setUpdateOpen] = useState(false)
  const [checkBusy, setCheckBusy] = useState(false)
  const [updateState, setUpdateState] = useState({ status: 'idle' })
  const [updateActionError, setUpdateActionError] = useState(null)
  const [updateResult, setUpdateResult] = useState(null)
  const [gameInfo, setGameInfo] = useState(null)
  const [gameBusy, setGameBusy] = useState(false)
  const [pinned, setPinned] = useState(false)
  const statusRef = useRef(null)

  const pricesRef = useRef({})
  const toastTimer = useRef(null)
  const navRef = useRef(null)
  const [navOverflow, setNavOverflow] = useState(false)
  const [navAtEnd, setNavAtEnd] = useState(false)

  const notify = useCallback((msg) => {
    setToast(msg)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 2600)
  }, [])
  const handleElevate = useCallback(async () => {
    const r = await api.relaunchElevated()
    if (!r.ok) notify(r.error || '提权重启失败')
  }, [notify])

  const togglePin = useCallback(async () => {
    if (!api || typeof api.winTogglePin !== 'function') return
    try {
      const res = await api.winTogglePin()
      const result = res && res.data !== undefined ? res.data : res
      if (result && typeof result.pinned === 'boolean') {
        setPinned(result.pinned)
        notify(result.pinned ? '主窗口已置顶' : '已取消置顶')
      }
    } catch (error) {
      notify((error && error.message) || '置顶切换失败')
    }
  }, [api, notify])
  useEffect(() => {
    if (!api || typeof api.winGetPin !== 'function') return
    Promise.resolve(api.winGetPin()).then((res) => {
      const value = res && res.data !== undefined ? res.data : res
      setPinned(!!value)
    }).catch(() => {})
  }, [api])

  const refreshCatalog = useCallback(async (force) => {
    const r = await api.catalogLoad(!!force)
    if (r.ok) setCatalogInfo(r.data)
    return r
  }, [])

  const applyStatus = useCallback((next) => {
    statusRef.current = next
    setStatus(next)
    if (!next || !next.connected) {
      setCollection(null)
      setUsageData(null)
      setStatsData(null)
      setProbe(null)
      setAnalysis(null)
      setPicked(new Set())
      setAnalysisPlanId(null)
      pricesRef.current = {}
    }
  }, [])

  const refreshAll = useCallback(
    async (force = false, options = {}) => {
      const silent = !!options.silent
      setBusy('refresh')
      try {
        const st = await api.status(force)
        if (!st.ok) {
          reportRefresh('collection', { ok: false, note: st.error || '连接失败' })
          if (!silent) notify(st.error || '连接失败')
          if (!statusRef.current) {
            applyStatus({ connected: false, clientRunning: false, reason: st.error || '连接检查失败，程序会自动重试', code: st.code || '' })
          }
          return
        }
        applyStatus(st.data)
        if (!st.data.connected) {
          reportRefresh('collection', { ok: false, note: '客户端未连接' })
          return
        }
        const [col, cat] = await Promise.all([api.collection(force), refreshCatalog(false)])
        if (!statusRef.current || !statusRef.current.connected) return
        if (col.ok) {
          setCollection(col.data)
          pricesRef.current = {}
          reportRefresh('collection', { ok: true, note: `${col.data.stats.championOwned} 个英雄 / ${col.data.stats.skinOwned} 款皮肤` })
          if (!silent) notify(`已同步 ${col.data.stats.championOwned} 个英雄 / ${col.data.stats.skinOwned} 款皮肤`)
        } else {
          reportRefresh('collection', { ok: false, note: col.error || '读取藏品失败' })
          if (!silent) notify(col.error || '读取藏品失败')
        }
        if (cat && !cat.ok) console.warn('catalog', cat.error)
        api.usage(force).then((r) => {
          if (r.ok) setUsageData(r.data)
        })
        api.championStats({ modes: ['ranked', 'aram'] }).then((r) => {
          if (r.ok) setStatsData(r.data)
        })
      } catch (event) {
        reportRefresh('collection', { ok: false, note: (event && event.message) || '连接失败' })
        if (!silent) notify((event && event.message) || '连接失败')
        if (!statusRef.current) {
          applyStatus({ connected: false, clientRunning: false, reason: (event && event.message) || '连接检查失败，程序会自动重试' })
        }
      } finally {
        setBusy('')
      }
    },
    [notify, refreshCatalog, applyStatus]
  )

  const handlePurchased = useCallback(() => {
    refreshAll(true)
  }, [refreshAll])

  const handleRefreshAll = useCallback(() => refreshAll(true), [refreshAll])

  const handleLootChanged = useCallback((wallet) => {
    if (!wallet || wallet.ip == null) return
    setCollection((prev) => (prev ? { ...prev, summoner: { ...prev.summoner, ip: wallet.ip } } : prev))
    setStatus((prev) => (prev && prev.connected ? { ...prev, summoner: { ...(prev.summoner || {}), ip: wallet.ip } } : prev))
  }, [])

  const checkAppUpdate = useCallback(
    async (force = true) => {
      setCheckBusy(true)
      try {
        const r = await api.checkUpdate(!!force)
        if (!r.ok) {
          if (force) notify(r.error || '检查更新失败')
          return null
        }
        const d = r.data
        setUpdateInfo(d)
        if (d.updateState && typeof d.updateState === 'object') setUpdateState(d.updateState)
        if (d.error) {
          if (force) notify('检查更新失败：' + d.error)
          return d
        }
        if (d.hasUpdate) {
          const ignored = localStorage.getItem('lol-ignore-update')
          if (force || ignored !== d.latest.version) setUpdateOpen(true)
        } else if (force) {
          notify('已是最新版本')
        }
        return d
      } finally {
        setCheckBusy(false)
      }
    },
    [notify]
  )

  const startUpdateDownload = useCallback(
    async () => {
      const latest = updateInfo && updateInfo.latest
      if (!latest || !api || typeof api.updateDownload !== 'function') return null
      setUpdateActionError(null)
      try {
        const r = await api.updateDownload(latest.version)
        if (!r || !r.ok) {
          if (r && r.code === 'UPDATE_CANCELED') {
            setUpdateActionError(null)
            setUpdateState((prev) => ({
              ...(prev || {}),
              status: 'canceled',
              error: '已取消下载',
              errorCode: 'UPDATE_CANCELED',
              known: null,
            }))
            return r
          }
          const err = {
            error: (r && r.error) || '下载更新包失败',
            code: (r && r.code) || 'UPDATE_DOWNLOAD_FAILED',
            known: (r && r.known) || null,
            diagnostic: (r && r.diagnostic) || '',
          }
          setUpdateActionError(err)
          return r
        }
        if (r.data && typeof r.data === 'object') setUpdateState(r.data)
        return r
      } catch (e) {
        setUpdateActionError({ error: (e && e.message) || String(e), code: 'UPDATE_DOWNLOAD_FAILED', known: null, diagnostic: '' })
        return { ok: false, error: (e && e.message) || String(e), code: 'UPDATE_DOWNLOAD_FAILED', known: null }
      }
    },
    [updateInfo]
  )

  const cancelUpdateDownload = useCallback(async () => {
    try {
      if (api && typeof api.updateCancel === 'function') await api.updateCancel()
    } catch {
      /* 取消失败由状态事件体现 */
    }
  }, [])

  const applyUpdate = useCallback(
    async () => {
      const version = (updateInfo && updateInfo.latest && updateInfo.latest.version) || updateState.version
      if (!version || !api || typeof api.updateApply !== 'function') return null
      setUpdateActionError(null)
      try {
        const r = await api.updateApply(version)
        if (!r || !r.ok) {
          const err = {
            error: (r && r.error) || '安装更新失败',
            code: (r && r.code) || 'UPDATE_APPLY_FAILED',
            known: (r && r.known) || null,
            diagnostic: (r && r.diagnostic) || '',
          }
          setUpdateActionError(err)
          return r
        }
        notify('正在重启并安装更新…')
        return r
      } catch (e) {
        setUpdateActionError({ error: (e && e.message) || String(e), code: 'UPDATE_APPLY_FAILED', known: null, diagnostic: '' })
        return { ok: false, error: (e && e.message) || String(e), code: 'UPDATE_APPLY_FAILED', known: null }
      }
    },
    [updateInfo, updateState.version, notify]
  )

  const openUpdateLog = useCallback(async () => {
    try {
      if (!api || typeof api.updateOpenLog !== 'function') return
      const r = await api.updateOpenLog()
      if (r && !r.ok) notify('打开更新日志失败：' + (r.error || ''))
    } catch (e) {
      notify('打开更新日志失败：' + ((e && e.message) || e))
    }
  }, [notify])

  const manualDownloadUpdate = useCallback(() => {
    const url = updateInfo && updateInfo.latest && updateInfo.latest.downloadUrl
    if (url && api && typeof api.openExternal === 'function') api.openExternal(url)
  }, [updateInfo])

  useEffect(() => {
    let canceled = false
    const consume = (data) => {
      if (!data || canceled) return
      setUpdateState(data)
      if (data.lastResult) {
        setUpdateResult(data.lastResult)
        if (data.lastResult.status === 'failed') {
          const tail = data.lastResult.message || data.lastResult.code || '请查看更新日志'
          notify('上次自动更新未完成：' + tail)
        } else if (data.lastResult.status === 'installed') {
          notify('已更新到 v' + (data.lastResult.version || ''))
        }
        if (api && typeof api.updateAckResult === 'function') api.updateAckResult().catch(() => {})
      }
    }
    if (api && typeof api.updateState === 'function') {
      api.updateState().then((r) => {
        if (r && r.ok && r.data) consume(r.data)
      }).catch(() => {})
    }
    const off = api && typeof api.onUpdateState === 'function'
      ? api.onUpdateState((next) => {
          if (!next || canceled) return
          setUpdateState(next)
        })
      : null
    return () => {
      canceled = true
      if (typeof off === 'function') off()
    }
  }, [notify])

  useEffect(() => {
    api.info().then((r) => r.ok && setInfo(r.data))
    refreshAll(true)

    let offLcuStatus = null
    if (api && typeof api.onLcuStatus === 'function') {
      offLcuStatus = api.onLcuStatus((next) => {
        if (!next) return
        const previous = statusRef.current
        applyStatus(next)
        if (next.connected) {
          if (!previous || !previous.connected) refreshAll(true, { silent: true })
        } else if (previous && previous.connected) {
          notify(next.reason || '客户端已断开，等待重新连接')
        }
      })
    }

    if (api && typeof api.gameInfo === 'function') {
      api.gameInfo().then((r) => {
        if (r && r.ok && r.data) setGameInfo(r.data)
      }).catch(() => {})
    }

    if (api && typeof api.settingsGet === 'function') {
      api.settingsGet().then((r) => {
        if (r && r.ok && r.data) setAppSettings(mergeAppSettings(DEFAULT_APP_SETTINGS, r.data))
      }).catch(() => {})
    }
    const offSettings = api && typeof api.onSettingsChanged === 'function'
      ? api.onSettingsChanged((next) => setAppSettings(mergeAppSettings(DEFAULT_APP_SETTINGS, next)))
      : null
    const offNotice = api && typeof api.onIngameNotice === 'function'
      ? api.onIngameNotice((notice) => { if (notice && notice.text) notify(notice.text) })
      : null
    const offClipRecorder = api ? setupClipRecorder(api) : null

    loadVideoMap()

    checkAppUpdate(false)
    return () => {
      if (typeof offLcuStatus === 'function') offLcuStatus()
      if (typeof offSettings === 'function') offSettings()
      if (typeof offNotice === 'function') offNotice()
      if (typeof offClipRecorder === 'function') offClipRecorder()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const el = navRef.current
    if (!el) return
    const update = () => {
      const max = el.scrollWidth - el.clientWidth
      setNavOverflow(max > 2)
      setNavAtEnd(max > 0 && el.scrollLeft >= max - 2)
    }
    update()
    el.addEventListener('scroll', update, { passive: true })
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null
    ro?.observe(el)
    window.addEventListener('resize', update)
    return () => {
      el.removeEventListener('scroll', update)
      ro?.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [])

  useEffect(() => {
    if (drawer !== 'settings') return undefined
    const onKey = (event) => {
      if (event.key === 'Escape') setDrawer(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [drawer])

  useEffect(() => {
    if (!plansOpen) return undefined
    const onKey = (event) => {
      if (event.key === 'Escape') setPlansOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [plansOpen])

  useEffect(() => {
    if (!api || !api.onNavigate) return undefined
    const off = api.onNavigate((target) => {
      if (target === 'daily-checkin') {
        setDailyOpenSignal((value) => value + 1)
        return
      }
      if (TABS.some((t) => t.key === target)) setTab(target)
    })
    return typeof off === 'function' ? off : undefined
  }, [])

  const scrollNav = useCallback(() => {
    const el = navRef.current
    if (!el) return
    const max = el.scrollWidth - el.clientWidth
    if (max <= 0) return
    if (el.scrollLeft >= max - 2) el.scrollTo({ left: 0, behavior: 'smooth' })
    else el.scrollBy({ left: Math.max(180, Math.round(el.clientWidth * 0.8)), behavior: 'smooth' })
  }, [])

  const onProbe = useCallback(async () => {
    setBusy('probe')
    try {
      const r = await api.storeProbe()
      if (r.ok) {
        setProbe(r.data)
        notify(r.data.available ? '商城接口可用' : '商城接口无数据，已可关闭价格模块')
      } else {
        notify(r.error || '探测失败')
      }
    } finally {
      setBusy('')
    }
  }, [notify])

  // 顶栏全局刷新：递增 refreshToken 让各页面重新拉取自己的数据，同时刷新藏品 / 目录 / 常用统计
  const refreshEverything = useCallback(async () => {
    if (busy === 'refresh') return
    setRefreshToken((value) => value + 1)
    await refreshAll(true)
    notify('已刷新全部数据')
  }, [busy, refreshAll, notify])

  const onAnalyze = useCallback(
    async (text, planName, expiresAt) => {
      setBusy('analyze')
      try {
        let prices = {}
        if (priceMode) {
          if (!Object.keys(pricesRef.current).length) {
            const pr = await api.storePrices(null)
            if (pr.ok) pricesRef.current = pr.data.prices || {}
          }
          prices = pricesRef.current
        }
        const r = await api.analyze({ text, prices })
        if (!r.ok) {
          notify(r.error || '分析失败')
          return null
        }
        setAnalysis(r.data)
        setPicked(new Set(r.data.groups.S.map((i) => i.skinId)))

        try {
          const ids = []
          for (const k of ['S', 'A', 'B', 'C', 'D', 'skip']) {
            for (const it of r.data.groups[k] || []) ids.push(it.skinId)
          }
          if (ids.length) {
            const saved = await api.savePlan({ skinIds: ids, name: planName || undefined, expiresAt: expiresAt || null })
            if (saved && saved.ok && saved.data) setAnalysisPlanId(saved.data.id)
          }
        } catch {
          /* 存方案失败不影响分析结果 */
        }
        return r.data
        if (!r.data.summary.matched) notify('一条都没匹配上，检查下皮肤名写法')
      } finally {
        setBusy('')
      }
    },
    [notify, priceMode]
  )

  const onTogglePick = useCallback((skinId) => {
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(skinId)) next.delete(skinId)
      else next.add(skinId)
      return next
    })
  }, [])

  const onPickAll = useCallback(
    (tiers) => {
      if (!analysis) return
      const ids = tiers.flatMap((t) => (analysis.groups[t] || []).map((i) => i.skinId))
      setPicked(new Set(ids))
    },
    [analysis]
  )

  const connected = !!(status && status.connected)
  const summoner = (collection && collection.summoner) || (status && status.summoner) || {}
  const stats = (collection && collection.stats) || {}

  const updateSettings = useCallback(async (patch) => {
    if (!api || typeof api.settingsSave !== 'function') return { ok: false, error: '设置接口不可用' }
    const r = await api.settingsSave(patch)
    if (r && r.ok && r.data) {
      setAppSettings(mergeAppSettings(DEFAULT_APP_SETTINGS, r.data))
      return { ok: true, data: r.data }
    }
    return { ok: false, error: (r && r.error) || '保存设置失败' }
  }, [])

  // 隐藏昵称保存在统一设置里：下次打开或重启后保持上次选择
  useEffect(() => {
    setShowName(appSettings.hideSummonerName !== true)
  }, [appSettings.hideSummonerName])

  // 外观主题：设置里的 theme 生效；开发/预览地址带 ?theme=light|dark 时以地址为准
  useEffect(() => {
    const queryTheme = readQueryTheme()
    const next = queryTheme || normalizeTheme(appSettings.theme)
    applyTheme(next, { persist: !queryTheme })
  }, [appSettings.theme])

  // 低配兼容模式：给根节点加类名，关闭大面积毛玻璃与装饰动画
  useEffect(() => {
    if (typeof document === 'undefined') return
    const low = !!(appSettings.compat && appSettings.compat.lowSpecMode)
    document.documentElement.classList.toggle('low-spec', low)
  }, [appSettings.compat])

  const theme = normalizeTheme(appSettings.theme)
  const toggleTheme = useCallback(() => {
    updateSettings({ theme: theme === 'light' ? 'dark' : 'light' })
  }, [theme, updateSettings])

  const settingsContextValue = useMemo(
    () => ({ settings: appSettings, loadCount: appSettings.defaultLoadCount || 50, updateSettings }),
    [appSettings, updateSettings]
  )

  const launchWeGame = useCallback(async () => {
    if (!api || typeof api.launchWeGame !== 'function' || gameBusy) return
    setGameBusy(true)
    try {
      const r = await api.launchWeGame()
      if (r && r.ok) {
        notify('已请求启动 WeGame，登录英雄联盟后会自动连接')
      } else {
        const known = r && r.known
        notify((known && known.title ? known.title + '：' : '') + ((r && r.error) || '启动 WeGame 失败'))
      }
    } catch (error) {
      notify((error && error.message) || '启动 WeGame 失败')
    } finally {
      setGameBusy(false)
    }
  }, [api, gameBusy, notify])

  const chooseWeGamePath = useCallback(async () => {
    if (!api || typeof api.chooseWeGamePath !== 'function' || gameBusy) return
    setGameBusy(true)
    try {
      const r = await api.chooseWeGamePath()
      if (r && r.ok) {
        if (r.data && r.data.canceled) return
        const info = (r.data && r.data.info) || r.data
        if (info) setGameInfo(info)
        notify('已保存 WeGame 路径')
      } else {
        const known = r && r.known
        notify((known && known.title ? known.title + '：' : '') + ((r && r.error) || '选择 WeGame 路径失败'))
      }
    } catch (error) {
      notify((error && error.message) || '选择 WeGame 路径失败')
    } finally {
      setGameBusy(false)
    }
  }, [api, gameBusy, notify])

  const refreshGameInfo = useCallback(async () => {
    if (!api || typeof api.gameInfo !== 'function') return
    try {
      const r = await api.gameInfo(true)
      if (r && r.ok && r.data) setGameInfo(r.data)
    } catch {
      /* 探测 WeGame 失败时保留旧信息 */
    }
  }, [api])

  const clientLinkValue = useMemo(
    () => ({ gameInfo, gameBusy, onLaunchWeGame: launchWeGame, onChooseWeGamePath: chooseWeGamePath, onRefreshGameInfo: refreshGameInfo }),
    [gameInfo, gameBusy, launchWeGame, chooseWeGamePath, refreshGameInfo]
  )

  return (
    <ClientLinkContext.Provider value={clientLinkValue}>
    <ShowSummonerNameContext.Provider value={showName}>
    <AppSettingsContext.Provider value={settingsContextValue}>
    <VoiceProvider>
    <div className="app cd-app">
      <header className="cd-topbar">
        <div className="cd-brand">
          <BrandLogo size={28} />
          <div className="cd-brand-text">
            <b>LEAGUE</b>
            <b>BUDDY</b>
          </div>
        </div>

        <div className="cd-nav-wrap">
          <nav className="cd-nav" ref={navRef} aria-label="主导航">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                className={'cd-nav-item' + (tab === t.key ? ' is-active' : '')}
                onClick={() => setTab(t.key)}
                aria-current={tab === t.key ? 'page' : undefined}
              >
                {t.label}
              </button>
            ))}
          </nav>
          {navOverflow ? (
            <button
              type="button"
              className="nav-scroll-btn"
              title={navAtEnd ? '向左滚动页签' : '向右滚动页签'}
              aria-label={navAtEnd ? '向左滚动页签' : '向右滚动页签'}
              onClick={scrollNav}
            >
              {navAtEnd ? <IconChevronLeft size={14} /> : <IconChevronRight size={14} />}
            </button>
          ) : null}
        </div>

        <div className="cd-top-right">
          <AiGateControl api={api} />
          <DailyCheckinMemo api={api} connected={connected} notify={notify} refreshToken={refreshToken} openSignal={dailyOpenSignal} />
          {clientSession && tab !== 'client' ? (
            <button type="button" className={'cd-session-chip ' + (clientSession.tone || '')} title="回到客户端页面" onClick={() => setTab('client')}>
              <i />{clientSession.label}
            </button>
          ) : null}
          <div
            className="cd-account"
            title={connected ? `${summoner.gameName || '已登录'}${summoner.tagLine ? `#${summoner.tagLine}` : ''}${summoner.level ? ` · Lv.${summoner.level}` : ''} · 已连接` : '客户端未连接'}
          >
            <div className="cd-account-tools">
              <div className="cd-refresh-wrap">
                <button type="button" className="cd-icon-btn cd-refresh-all" title="刷新全部数据（悬停查看各数据源刷新频率与上次结果）" aria-label="刷新全部数据" onClick={refreshEverything} disabled={busy === 'refresh'}>
                  {busy === 'refresh' ? <span className="spin" /> : <IconRefresh size={15} />}
                </button>
                <div className="cd-refresh-pop" role="tooltip" aria-label="各数据源刷新状态">
                  <div className="cd-refresh-pop-head">
                    <b>刷新状态</b>
                    <span>点「刷新」一次更新全部数据</span>
                  </div>
                  <div className="cd-refresh-pop-list">
                    {REFRESH_SOURCES.map((source) => {
                      const entry = refreshInfo && refreshInfo[source.key]
                      return (
                        <div key={source.key} className="cd-refresh-row">
                          <div className="cd-refresh-row-main">
                            <b>{source.label}</b>
                            <span>{source.frequency}</span>
                          </div>
                          <div className="cd-refresh-row-state">
                            <time>{entry ? formatRefreshTime(entry.at) : '尚未刷新'}</time>
                            <em className={entry ? (entry.ok ? 'ok' : 'bad') : ''}>{entry ? (entry.note || (entry.ok ? '成功' : '失败')) : '—'}</em>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>
              {connected ? (
                <button
                  type="button"
                  className="cd-account-eye"
                  title={showName ? '隐藏召唤师名' : '显示召唤师名'}
                  aria-label={showName ? '隐藏召唤师名' : '显示召唤师名'}
                  onClick={() => {
                    const next = !showName
                    setShowName(next)
                    updateSettings({ hideSummonerName: !next })
                  }}
                >
                  {showName ? <IconEye size={13} /> : <IconEyeOff size={13} />}
                </button>
              ) : null}
            </div>
            <div className="cd-account-info">
              {connected ? (
                <b>
                  {showName ? (
                    <>
                      {summoner.gameName || '已登录'}
                      {summoner.tagLine ? <em>#{summoner.tagLine}</em> : null}
                    </>
                  ) : (
                    <span className="name-hidden">{hiddenNameCode(summoner.puuid || summoner.gameName || 'self')}</span>
                  )}
                </b>
              ) : (
                <b className="muted">客户端未连接</b>
              )}
              <ChatStatusBadge api={api} connected={connected} />
            </div>
          </div>

          <div className="cd-assets cd-wallet cd-no-drag" tabIndex={0} aria-label="账户资产" title="精粹 / 英雄 / 皮肤 / 点券（悬停查看明细）">
            {[summoner.ip, summoner.orange, summoner.mythic].some((v) => v != null) ? (
              <div className="cd-assets-row cd-assets-essence">
                <span className="essence-group" title="蓝色精粹 / 橙色精粹 / 神话精萃">
                  <span className="essence blue" title="蓝色精粹">{formatWalletEssence(summoner.ip ?? 0)}</span>
                  <span className="essence orange" title="橙色精粹">{formatWalletEssence(summoner.orange ?? 0)}</span>
                  <span className="essence purple" title="神话精萃">{formatWalletEssence(summoner.mythic ?? 0)}</span>
                </span>
              </div>
            ) : null}
            <div className="cd-assets-row cd-assets-main">
              {connected ? (
                <>
                  <span className="stat" title="已拥有英雄">英雄 <b>{stats.championOwned ?? '—'}</b></span>
                  <span className="stat" title="已拥有皮肤">皮肤 <b>{stats.skinOwned ?? '—'}</b></span>
                </>
              ) : null}
              <span className="rp" title="点券">
                <small>点券</small>
                <b>{summoner.rp != null ? Number(summoner.rp).toLocaleString('zh-CN') : '—'}</b>
              </span>
            </div>
            {connected ? (
              <span className="cd-wallet-pop" role="tooltip">
                <span className="cd-wallet-pop-row"><span>点券</span><b>{Number(summoner.rp || 0).toLocaleString('zh-CN')}</b></span>
                <span className="cd-wallet-pop-row"><i className="cd-ess-dot is-blue" aria-hidden="true" /><span>蓝色精粹</span><b>{Number(summoner.ip || 0).toLocaleString('zh-CN')}</b></span>
                <span className="cd-wallet-pop-row"><i className="cd-ess-dot is-orange" aria-hidden="true" /><span>橙色精粹</span><b>{Number(summoner.orange || 0).toLocaleString('zh-CN')}</b></span>
                <span className="cd-wallet-pop-row"><i className="cd-ess-dot is-mythic" aria-hidden="true" /><span>神话精萃</span><b>{Number(summoner.mythic || 0).toLocaleString('zh-CN')}</b></span>
              </span>
            ) : null}
          </div>

          <div className="cd-top-actions">
            <button type="button" className={'cd-icon-btn cl-pin-btn' + (pinned ? ' is-on' : '')} title={pinned ? '取消主窗口置顶' : '主窗口置顶'} aria-label="主窗口置顶" aria-pressed={pinned} onClick={togglePin}>
              <IconPin size={15} />
            </button>
            <button type="button" className="cd-icon-btn" title={theme === 'light' ? '切换到夜间模式' : '切换到日间模式'} aria-label="切换日间/夜间模式" onClick={toggleTheme}>
              {theme === 'light' ? <IconMoon size={15} /> : <IconSun size={15} />}
            </button>
            <button type="button" className="cd-icon-btn" title="设置" aria-label="设置" onClick={() => setDrawer('settings')}>
              <IconSettings size={15} />
            </button>
          </div>

          <div className="cd-win-controls" aria-label="窗口控制">
            <button type="button" title="最小化" aria-label="最小化" onClick={() => api.winMinimize()}>
              <IconMinimize size={13} />
            </button>
            <button type="button" title="最大化" aria-label="最大化" onClick={() => api.winToggleMaximize()}>
              <IconMaximize size={13} />
            </button>
            <button type="button" className="is-close" title="关闭" aria-label="关闭" onClick={() => api.winClose()}>
              <IconX size={13} />
            </button>
          </div>
        </div>
      </header>

      <main className="main cd-main">
        {/* 页面常驻挂载，切 tab 只切 display —— 避免来回切换重新拉数据 */}
        <div className="tab-pane" style={{ display: tab === 'client' ? 'flex' : 'none' }}>
          <ClientPageMemo
            api={api}
            refreshToken={refreshToken}
            visible={tab === 'client'}
            connected={connected}
            status={status}
            collection={collection}
            notify={notify}
            onOpenStats={openStats}
            onSession={setClientSession}
            onAutoSwitch={onAutoSwitch}
          />
        </div>
        <div className="tab-pane" style={{ display: tab === 'skins' ? 'flex' : 'none' }}>
          <SkinsPageMemo
            collection={collection}
            usage={usageData}
            stats={statsData}
            connected={connected}
            status={status}
            planFilter={planFilter}
            onPlanFilter={setPlanFilter}
            onRefresh={handleRefreshAll}
            onElevate={handleElevate}
            analysis={analysis}
            analysisPlanId={analysisPlanId}
            picked={picked}
            onAnalyze={onAnalyze}
            onTogglePick={onTogglePick}
            onPickAll={onPickAll}
            analyzeBusy={busy === 'analyze'}
            onOpenSkins={openSkinsFromPlan}
            refreshToken={refreshToken}
            onOpenPlans={handleOpenPlans}
          />
        </div>
        <div className="tab-pane" style={{ display: tab === 'loot' ? 'flex' : 'none' }}>
          <LootPageMemo
            api={api}
            refreshToken={refreshToken}
            visible={tab === 'loot'}
            connected={connected}
            status={status}
            onRefresh={handleRefreshAll}
            onElevate={handleElevate}
            onLootChanged={handleLootChanged}
          />
        </div>
        <div className="tab-pane" style={{ display: tab === 'stats' ? 'flex' : 'none' }}>
          <MatchStatsPageMemo api={api} connected={connected} collection={collection} visible={tab === 'stats'} focusRequest={statsFocus} refreshToken={refreshToken} />
        </div>
        <div className="tab-pane" style={{ display: tab === 'send' ? 'flex' : 'none' }}>
          <SendPresetsPageMemo api={api} />
        </div>
        <div className="tab-pane" style={{ display: tab === 'blueEssence' ? 'flex' : 'none' }}>
          <BlueEssencePageMemo api={api} visible={tab === 'blueEssence'} refreshToken={refreshToken} collection={collection} usage={usageData} stats={statsData} onPurchased={handlePurchased} connected={connected} status={status} onRefresh={handleRefreshAll} />
        </div>
      </main>

      {drawer === 'settings' ? (
        <div className="drawer-mask cd-overlay is-right" onClick={() => setDrawer(null)}>
          <div className="drawer-panel cd-drawer" role="dialog" aria-modal="true" aria-label="设置" onClick={(e) => e.stopPropagation()}>
            <div className="drawer-head cd-overlay-head">
              <span className="cd-overlay-code">CFG</span>
              <b>设置</b>
              <div className="spacer" />
              <button className="icon-btn" onClick={() => setDrawer(null)} title="关闭（Esc）" aria-label="关闭">
                <IconX size={14} />
              </button>
            </div>
            <div className="drawer-body cd-overlay-body">
              <SettingsPage
                api={api}
                info={info}
                catalogInfo={catalogInfo}
                probe={probe}
                priceMode={priceMode}
                setPriceMode={setPriceMode}
                onProbe={onProbe}
                onRefreshCatalog={refreshCatalog}
                onClearCatalog={async () => {
                  await api.catalogClear()
                  pricesRef.current = {}
                  await refreshCatalog(true)
                  notify('缓存已清空')
                }}
                onReconnect={() => refreshAll(true)}
                connected={connected}
                busy={busy}
                updateInfo={updateInfo}
                checkBusy={checkBusy}
                updateState={updateState}
                updateActionError={updateActionError}
                updateResult={updateResult}
                onCheckUpdate={() => checkAppUpdate(true)}
                onShowUpdate={() => setUpdateOpen(true)}
                onDownloadUpdate={startUpdateDownload}
                onCancelUpdate={cancelUpdateDownload}
                onApplyUpdate={applyUpdate}
                onManualDownloadUpdate={manualDownloadUpdate}
                onOpenUpdateLog={openUpdateLog}
              />
            </div>
          </div>
        </div>
      ) : null}

      {/* 底部：关于与分享链接（占位，等链接提供后替换 href）；客户端页全屏占满，不显示底栏 */}
      {tab === 'client' ? null : (
      <footer className="cd-footer">
        <span className="ft-brand">LeagueBuddy</span>
        <span className="ft-sep" />
        <span className="ft-note">本地处理 · 数据来自英雄联盟客户端</span>
        <div className="spacer" />
        <button className="ft-link" onClick={() => api.openExternal(RELEASES_URL)} title="GitHub Releases">
          <IconGithub size={14} />
          <span>GitHub</span>
        </button>
        <button className="ft-link primary" onClick={() => api.openExternal(RELEASES_URL)} title="下载最新版">
          <IconDownload size={14} />
          <span>下载</span>
        </button>
        <span className="ft-sep" />
        <span className="ft-ver">v{info && info.version ? info.version : '…'}</span>
      </footer>
      )}

      {plansOpen ? (
        <div className="plans-modal-mask" onClick={() => setPlansOpen(false)}>
          <div className="plans-modal" role="dialog" aria-modal="true" aria-label="方案" onClick={(event) => event.stopPropagation()}>
            <div className="plans-modal-head">
              <span className="cd-eyebrow">PLANS <em>//</em> SAVED LOADOUTS</span>
              <b>方案</b>
              <div className="spacer" />
              <button type="button" className="plans-modal-close" onClick={() => setPlansOpen(false)} title="关闭（Esc）" aria-label="关闭">
                <IconX size={14} />
              </button>
            </div>
            <div className="plans-modal-body">
              <PlanPage
                collection={collection}
                usage={usageData}
                stats={statsData}
                connected={connected}
                visible={plansOpen}
                refreshToken={refreshToken}
                onOpenSkins={(planId) => { openSkinsFromPlan(planId); setPlansOpen(false) }}
              />
            </div>
          </div>
        </div>
      ) : null}

      {updateOpen && updateInfo && updateInfo.latest ? (
        <UpdateModal
          info={updateInfo}
          state={updateState}
          actionError={updateActionError}
          appInfo={info}
          onClose={() => setUpdateOpen(false)}
          onIgnore={() => {
            localStorage.setItem('lol-ignore-update', updateInfo.latest.version)
            setUpdateOpen(false)
          }}
          onDownload={startUpdateDownload}
          onCancel={cancelUpdateDownload}
          onApply={applyUpdate}
          onManualDownload={manualDownloadUpdate}
          onOpenUpdateLog={openUpdateLog}
        />
      ) : null}

      {toast ? <div className="toast">{toast}</div> : null}
    </div>
    </VoiceProvider>
    </AppSettingsContext.Provider>
    </ShowSummonerNameContext.Provider>
    </ClientLinkContext.Provider>
  )
}
