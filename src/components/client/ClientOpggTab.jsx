import { useCallback, useEffect, useMemo, useState } from 'react'
import { IconRefresh, IconSearch } from '../Icon.jsx'
import { championIconUrl, ROLE_LABELS, normalizeRoleKey } from '../../lib/clientRoom.js'

const OPGG_ROLES = [
  { key: 'all', label: '全部' },
  { key: 'top', label: '上单' },
  { key: 'jungle', label: '打野' },
  { key: 'mid', label: '中单' },
  { key: 'bottom', label: '下路' },
  { key: 'utility', label: '辅助' },
]

const OPGG_ROLE_MAP = {
  TOP: 'top',
  JUNGLE: 'jungle',
  MID: 'mid',
  MIDDLE: 'mid',
  ADC: 'bottom',
  BOTTOM: 'bottom',
  SUPPORT: 'utility',
  UTILITY: 'utility',
}

function roleKey(role) {
  const raw = String(role || '').toUpperCase()
  if (OPGG_ROLE_MAP[raw]) return OPGG_ROLE_MAP[raw]
  return normalizeRoleKey(role) || 'bottom'
}

function pct(value) {
  const num = Number(value)
  if (!Number.isFinite(num)) return '—'
  const p = num > 0 && num <= 1 ? num * 100 : num
  return `${p.toFixed(1)}%`
}

function primaryPosition(entry, filterRole) {
  const positions = Array.isArray(entry && entry.positions) ? entry.positions : []
  if (!positions.length) return null
  const sorted = positions.slice().sort((a, b) => (Number(b.roleRate) || 0) - (Number(a.roleRate) || 0) || (Number(b.play) || 0) - (Number(a.play) || 0))
  if (filterRole && filterRole !== 'all') {
    const hit = positions.find((p) => roleKey(p.role) === filterRole)
    return hit || null
  }
  return sorted[0] || null
}

export default function ClientOpggTab({ api, assets, champSelect, visible }) {
  const mode = champSelect && champSelect.isAram ? 'aram' : 'ranked'
  const [data, setData] = useState(null)
  const [status, setStatus] = useState('idle')
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [role, setRole] = useState('all')
  const [sort, setSort] = useState('tier')

  const load = useCallback((force = false) => {
    if (!api || typeof api.clientOpgg !== 'function') {
      setStatus('error')
      setError('OP.GG 接口未接入')
      return
    }
    setStatus('loading')
    setError('')
    api.clientOpgg({ mode, force })
      .then((res) => {
        if (res && res.ok === false) throw new Error(res.error || 'OP.GG 读取失败')
        const payload = res && res.data ? res.data : res
        setData(payload)
        setStatus('success')
      })
      .catch((err) => {
        setError((err && err.message) || 'OP.GG 读取失败')
        setStatus('error')
      })
  }, [api, mode])

  useEffect(() => {
    if (!visible) return
    load(false)
  }, [visible, load])

  const championName = useCallback((id) => {
    const entry = assets && assets.champions && assets.champions[id]
    return (entry && entry.name) || `英雄 ${id}`
  }, [assets])

  const rows = useMemo(() => {
    const list = (data && Array.isArray(data.list) ? data.list : []).map((entry) => {
      const pos = primaryPosition(entry, role)
      if (!pos) return null
      const championId = Number(entry.championId) || 0
      const tier = String(pos.tier || '')
      return {
        championId,
        name: championName(championId),
        role: roleKey(pos.role),
        tier,
        tierNum: Number(String(tier).replace(/[^0-9]/g, '')) || 9,
        winRate: Number(pos.winRate) || 0,
        pickRate: Number(pos.pickRate) || 0,
        play: Number(pos.play) || 0,
        counters: Array.isArray(pos.counters) ? pos.counters : [],
      }
    }).filter(Boolean)
    const q = query.trim().toLowerCase()
    const filtered = q ? list.filter((row) => row.name.toLowerCase().includes(q)) : list
    const sorted = filtered.slice().sort((a, b) => {
      if (sort === 'win') return b.winRate - a.winRate
      if (sort === 'pick') return b.pickRate - a.pickRate
      if (sort === 'play') return b.play - a.play
      return a.tierNum - b.tierNum || b.winRate - a.winRate
    })
    return sorted
  }, [data, role, query, sort, championName])

  const updatedText = data && data.fetchedAt
    ? new Date(Number(data.fetchedAt)).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    : ''

  return (
    <div className="cl-opgg">
      <div className="cl-opgg-head">
        <div className="cl-opgg-brand">
          <b>OP.GG</b>
          <span>韩服 · {mode === 'aram' ? '极地大乱斗' : '排位'} · 客户端内直连 OP.GG</span>
        </div>
        <div className="cl-opgg-filters">
          <label className="cl-opgg-search">
            <IconSearch size={12} />
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="查找英雄" aria-label="查找英雄" />
          </label>
          <select className="select" value={role} onChange={(event) => setRole(event.target.value)} aria-label="分路">
            {OPGG_ROLES.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
          </select>
          <select className="select" value={sort} onChange={(event) => setSort(event.target.value)} aria-label="排序">
            <option value="tier">按梯队</option>
            <option value="win">按胜率</option>
            <option value="pick">按登场率</option>
            <option value="play">按场次</option>
          </select>
          <button type="button" className="btn ghost cl-opgg-refresh" onClick={() => load(true)} disabled={status === 'loading'} title="重新读取 OP.GG">
            <IconRefresh size={13} />刷新
          </button>
        </div>
      </div>
      {status === 'loading' && !data ? <div className="cl-tab-empty">正在读取 OP.GG 韩服数据…</div> : null}
      {status === 'error' ? <div className="cl-tab-empty is-error">{error}</div> : null}
      {data ? (
        <>
          <div className="cl-opgg-table-wrap">
            <table className="cl-opgg-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>英雄</th>
                  <th>分路</th>
                  <th>梯队</th>
                  <th>胜率</th>
                  <th>登场率</th>
                  <th>场次</th>
                  <th>劣势对位</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={row.championId}>
                    <td className="mono">{String(index + 1).padStart(2, '0')}</td>
                    <td>
                      <span className="cl-opgg-champ">
                        <img src={championIconUrl(row.championId)} alt="" width={24} height={24} loading="lazy" draggable={false} onError={(event) => { event.currentTarget.style.visibility = 'hidden' }} />
                        <b>{row.name}</b>
                      </span>
                    </td>
                    <td>{ROLE_LABELS[row.role] || '—'}</td>
                    <td><span className={'cl-opgg-tier tier-' + row.tierNum}>{row.tier || '—'}</span></td>
                    <td className="mono">{pct(row.winRate)}</td>
                    <td className="mono">{pct(row.pickRate)}</td>
                    <td className="mono">{row.play ? row.play.toLocaleString('zh-CN') : '—'}</td>
                    <td>
                      <span className="cl-opgg-counters">
                        {row.counters.slice(0, 3).map((counter) => (
                          <img key={counter.championId} src={championIconUrl(counter.championId)} alt="" width={18} height={18} title={`${championName(counter.championId)} · ${counter.win || 0}/${counter.play || 0}`} loading="lazy" draggable={false} onError={(event) => { event.currentTarget.style.visibility = 'hidden' }} />
                        ))}
                        {!row.counters.length ? '—' : null}
                      </span>
                    </td>
                  </tr>
                ))}
                {!rows.length ? <tr><td colSpan={8} className="cl-opgg-empty">没有符合筛选条件的英雄</td></tr> : null}
              </tbody>
            </table>
          </div>
          <div className="cl-opgg-foot">
            <span>{data.stale ? '当前显示上次缓存的数据（刷新失败或受限）：' : '最近读取：'}{updatedText || '—'} · 来源 OP.GG 韩服 {mode === 'aram' ? '极地大乱斗' : '排位'} · 英雄详情（双招 / 符文 / 技能加点）待接入 OP.GG 详情接口</span>
            <span>{rows.length} 名英雄</span>
          </div>
        </>
      ) : null}
    </div>
  )
}
