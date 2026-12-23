import { useState } from 'react'

function clientLabel(client) {
  const summoner = client && client.summoner ? client.summoner : null
  const name = summoner && (summoner.gameName || summoner.displayName)
  if (!name) return '未登录 / 未知账号'
  return `${name}${summoner.tagLine ? `#${summoner.tagLine}` : ''}`
}

export default function ClientPicker({ clients, api, onPicked }) {
  const list = Array.isArray(clients) ? clients.filter(Boolean) : []
  const [busyKey, setBusyKey] = useState('')
  const [error, setError] = useState('')
  if (list.length < 2) return null
  const client = api || (typeof window !== 'undefined' ? window.lol : null)

  const pick = async (item, key) => {
    if (busyKey) return
    if (!client || typeof client.lcuConnect !== 'function') {
      setError('当前环境无法连接客户端')
      return
    }
    const request = item.pid != null ? item.pid : { port: item.port }
    setBusyKey(key)
    setError('')
    try {
      const res = await client.lcuConnect(request)
      const payload = res && res.data !== undefined ? res.data : res
      if ((res && res.ok === false) || (payload && payload.ok === false)) {
        setError((res && res.error) || (payload && payload.error) || '连接该客户端失败，请选择另一个试试')
      }
      if (typeof onPicked === 'function') onPicked(item, payload)
    } catch (err) {
      setError((err && err.message) || '连接该客户端失败，请选择另一个试试')
    } finally {
      setBusyKey('')
    }
  }

  return (
    <div className="nc-clients">
      <div className="nc-clients-title">检测到 {list.length} 个客户端，点击要连接的一个：</div>
      <div className="nc-clients-list">
        {list.map((item, index) => {
          const key = `${item.pid != null ? item.pid : 'port'}-${item.port != null ? item.port : index}`
          const meta = [
            item.pid != null ? `PID ${item.pid}` : '',
            item.port != null ? `端口 ${item.port}` : '',
            item.region || '',
          ].filter(Boolean).join(' · ')
          const busy = busyKey === key
          return (
            <button
              key={key}
              type="button"
              className="nc-client"
              disabled={!!busyKey}
              onClick={() => pick(item, key)}
            >
              <span className="nc-client-index">{String(index + 1).padStart(2, '0')}</span>
              <span className="nc-client-name">{clientLabel(item)}</span>
              <span className="nc-client-meta">{meta || '本地客户端'}</span>
              <span className="nc-client-go">{busy ? '正在连接…' : '连接'}</span>
            </button>
          )
        })}
      </div>
      {error ? <div className="nc-client-err" role="alert">{error}</div> : null}
    </div>
  )
}
