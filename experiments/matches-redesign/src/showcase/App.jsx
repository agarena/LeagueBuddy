import { useCallback, useEffect, useRef, useState } from 'react'
import DeckShell from './components/DeckShell.jsx'
import OverviewView from './components/OverviewView.jsx'
import SkinsView from './components/SkinsView.jsx'

const NAV_LABELS = {
  activities: '活动',
  elo: 'Elo实验室',
  poro: '魄罗',
  plans: '方案',
  chat: '聊天',
  blueEssence: '蓝色精粹购买',
}

function readInitialTab() {
  const value = new URLSearchParams(window.location.search).get('tab')
  return value === 'skins' ? 'skins' : 'overview'
}

export default function App() {
  const [tab, setTab] = useState(readInitialTab)
  const [refreshKey, setRefreshKey] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const [toast, setToast] = useState(null)
  const toastTimerRef = useRef(0)
  const refreshTimerRef = useRef(0)
  const toastIdRef = useRef(0)

  const notify = useCallback((text) => {
    window.clearTimeout(toastTimerRef.current)
    toastIdRef.current += 1
    setToast({ id: toastIdRef.current, text })
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2800)
  }, [])

  useEffect(
    () => () => {
      window.clearTimeout(toastTimerRef.current)
      window.clearTimeout(refreshTimerRef.current)
    },
    []
  )

  const handleAction = useCallback(
    (label) => {
      notify(`原型演示：${label} · 正式接入时沿用现有逻辑`)
    },
    [notify]
  )

  const handleRefresh = useCallback(() => {
    if (refreshing) return
    setRefreshing(true)
    window.clearTimeout(refreshTimerRef.current)
    refreshTimerRef.current = window.setTimeout(() => {
      setRefreshing(false)
      setRefreshKey((value) => value + 1)
      notify('示例数据已刷新')
    }, 760)
  }, [refreshing, notify])

  const switchTab = useCallback((next) => {
    if (next !== 'overview' && next !== 'skins') return
    setTab(next)
    try {
      const url = new URL(window.location.href)
      url.searchParams.set('tab', next)
      window.history.replaceState(null, '', url)
    } catch {
      /* 忽略 */
    }
  }, [])

  const handleNavigate = useCallback(
    (key) => {
      if (key === 'overview' || key === 'skins') {
        switchTab(key)
        return
      }
      if (key === 'stats') {
        window.location.href = './redesign.html'
        return
      }
      if (key === 'elo') {
        notify('Elo实验室由并行任务维护，待稳定后接入统一风格')
        return
      }
      notify(`「${NAV_LABELS[key] || key}」将在后续批次按同一套风格改造`)
    },
    [switchTab, notify]
  )

  return (
    <div className="rd-app cd-app">
      <DeckShell
        tab={tab}
        onNavigate={handleNavigate}
        onRefresh={handleRefresh}
        refreshing={refreshing}
        onAction={handleAction}
      >
        <main className="rd-main cd-main">
          <div className="cd-page-wrap" key={`${tab}-${refreshKey}`}>
            {tab === 'overview' ? (
              <OverviewView onAction={handleAction} notify={notify} />
            ) : (
              <SkinsView onAction={handleAction} />
            )}
          </div>
        </main>
      </DeckShell>

      {toast ? (
        <div key={toast.id} className="rd-toast cd-toast" role="status">
          <i className="rd-sample-dot" aria-hidden="true" />
          {toast.text}
        </div>
      ) : null}
    </div>
  )
}
