import { useCallback, useEffect, useRef, useState } from 'react'

const FALLBACK_OPTIONS = [
  { key: 'chat', label: '在线' },
  { key: 'away', label: '离开' },
  { key: 'offline', label: '离线' },
  { key: 'dnd', label: '游戏中' },
  { key: 'spectating', label: '观战中' },
]

const STATUS_TONE = {
  chat: 'online',
  away: 'away',
  offline: 'offline',
  dnd: 'game',
  spectating: 'spectate',
}

// 顶栏聊天状态：点状态灯弹出切换菜单，旁边透明徽章显示当前状态。
export default function ChatStatusBadge({ api, connected }) {
  const client = api || (typeof window !== 'undefined' ? window.lol : null)
  const [options, setOptions] = useState(FALLBACK_OPTIONS)
  const [availability, setAvailability] = useState('')
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState('')
  const [error, setError] = useState('')
  const mountedRef = useRef(true)
  const rootRef = useRef(null)
  const savingRef = useRef(false)

  const applyState = useCallback((state) => {
    if (!state) return
    if (Array.isArray(state.options) && state.options.length) setOptions(state.options)
    if (state.availability != null) setAvailability(String(state.availability))
  }, [])

  const load = useCallback(async () => {
    if (!client || typeof client.chatStatusGet !== 'function') return
    setError('')
    try {
      const response = await client.chatStatusGet()
      if (!mountedRef.current) return
      if (!response || !response.ok) {
        setError((response && response.error) || '读取聊天状态失败')
        return
      }
      applyState(response.data || {})
    } catch (event) {
      if (mountedRef.current) setError((event && event.message) || '读取聊天状态失败')
    }
  }, [client, applyState])

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  useEffect(() => {
    load()
  }, [connected, load])

  // 客户端里手动改状态 / 自动离开时，定时同步一次
  useEffect(() => {
    if (!connected) return undefined
    const timer = setInterval(() => {
      if (document.hidden || savingRef.current) return
      load()
    }, 3000)
    const onVisible = () => {
      if (!document.hidden && !savingRef.current) load()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [connected, load])

  useEffect(() => {
    if (!client || typeof client.onChatStatus !== 'function') return undefined
    const off = client.onChatStatus((state) => {
      if (!mountedRef.current || !state) return
      applyState(state)
    })
    return typeof off === 'function' ? off : undefined
  }, [client, applyState])

  useEffect(() => {
    if (!connected) setOpen(false)
  }, [connected])

  useEffect(() => {
    if (!open) return undefined
    const onDown = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false)
    }
    const onKey = (event) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const choose = useCallback(async (key) => {
    setOpen(false)
    if (!client || typeof client.chatStatusSet !== 'function' || saving || !connected) return
    setSaving(key)
    savingRef.current = true
    setError('')
    try {
      const response = await client.chatStatusSet(key)
      if (!mountedRef.current) return
      if (!response || !response.ok) {
        setError((response && response.error) || '切换聊天状态失败')
        await load()
        return
      }
      applyState(response.data || { availability: key })
    } catch (event) {
      if (mountedRef.current) setError((event && event.message) || '切换聊天状态失败')
    } finally {
      savingRef.current = false
      if (mountedRef.current) setSaving('')
    }
  }, [client, saving, connected, applyState, load])

  const current = options.find((item) => item.key === availability) || FALLBACK_OPTIONS[0]
  const tone = STATUS_TONE[availability] || 'online'
  const label = current.label || '在线'

  return (
    <div className="cd-status" ref={rootRef}>
      <button
        type="button"
        className={`cd-status-btn is-${connected ? tone : 'off'}`}
        title={connected ? `聊天状态：${label}（点击切换）` : '客户端未连接'}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={connected ? `聊天状态：${label}，点击切换` : '客户端未连接'}
        disabled={!connected}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="cd-status-dot" />
        {connected ? <span className="cd-status-badge">{label}</span> : null}
      </button>
      {open ? (
        <div className="cd-status-menu" role="menu" aria-label="聊天状态">
          {options.map((item) => {
            const itemTone = STATUS_TONE[item.key] || 'online'
            const active = availability === item.key
            return (
              <button
                key={item.key}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                className={'cd-status-item' + (active ? ' is-on' : '')}
                disabled={!!saving}
                onClick={() => choose(item.key)}
              >
                <i className={`is-${itemTone}`} />
                <span>{item.label}</span>
                {active ? <em>当前</em> : null}
              </button>
            )
          })}
          {error ? <div className="cd-status-error" role="alert">{error}</div> : null}
        </div>
      ) : null}
    </div>
  )
}
