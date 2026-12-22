import { useCallback, useEffect, useRef, useState } from 'react'

const FALLBACK_OPTIONS = [
  { key: 'chat', label: '在线' },
  { key: 'mobile', label: '在线分组' },
  { key: 'away', label: '离开' },
  { key: 'offline', label: '离线' },
  { key: 'dnd', label: '游戏中' },
  { key: 'spectating', label: '观战中' },
]

export default function ChatStatusPanel({ api, connected }) {
  const client = api || (typeof window !== 'undefined' ? window.lol : null)
  const [options, setOptions] = useState(FALLBACK_OPTIONS)
  const [availability, setAvailability] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState('')
  const [error, setError] = useState('')
  const mountedRef = useRef(true)

  const applyState = useCallback((state) => {
    if (!state) return
    if (Array.isArray(state.options) && state.options.length) setOptions(state.options)
    if (state.availability != null) setAvailability(String(state.availability))
  }, [])

  const load = useCallback(async () => {
    if (!client || typeof client.chatStatusGet !== 'function') return
    setLoading(true)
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
    } finally {
      if (mountedRef.current) setLoading(false)
    }
  }, [client, applyState])

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  useEffect(() => {
    load()
  }, [connected, load])

  useEffect(() => {
    if (!client || typeof client.onChatStatus !== 'function') return undefined
    const off = client.onChatStatus((state) => {
      if (!mountedRef.current || !state) return
      applyState(state)
    })
    return typeof off === 'function' ? off : undefined
  }, [client, applyState])

  const choose = useCallback(async (key) => {
    if (!client || typeof client.chatStatusSet !== 'function' || saving || !connected) return
    setSaving(key)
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
      if (mountedRef.current) setSaving('')
    }
  }, [client, saving, connected, applyState, load])

  return (
    <div className="card chat-status-card">
      <div className="chat-status-head">
        <h3>聊天状态</h3>
        {loading ? <span className="chat-status-loading">读取中…</span> : null}
      </div>
      <div className="chat-status-options" role="radiogroup" aria-label="聊天状态">
        {options.map((item) => (
          <label key={item.key} className={'chat-status-option' + (availability === item.key ? ' is-active' : '')}>
            <input
              type="radio"
              name="chat-status"
              value={item.key}
              checked={availability === item.key}
              disabled={!connected || !!saving}
              onChange={() => choose(item.key)}
            />
            <span>{item.label}</span>
          </label>
        ))}
      </div>
      {!connected ? <div className="hint chat-status-hint">连接客户端后可切换</div> : null}
      {error ? <div className="hint chat-status-error" role="alert">{error}</div> : null}
    </div>
  )
}
