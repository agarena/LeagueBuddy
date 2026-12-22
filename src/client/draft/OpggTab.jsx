// 选人页签「OP.GG」：韩服英雄梯队表（客户端内直连 OP.GG），数据与右侧速览共用同一份。
import { useMemo, useState } from 'react'
import { IconRefresh, IconSearch } from '../../components/Icon.jsx'
import { ROLE_LABELS } from '../../lib/clientRoom.js'
import { ChampIcon } from '../ui.jsx'
import { opggPositionOf, opggRoleKey, pctTextOf, tierNumOf } from './useDraftData.js'

const OPGG_ROLES = [
  { key: 'all', label: '全部' },
  { key: 'top', label: '上单' },
  { key: 'jungle', label: '打野' },
  { key: 'mid', label: '中单' },
  { key: 'bottom', label: '下路' },
  { key: 'utility', label: '辅助' },
]

export default function OpggTab({ data, status, error, reload, assets, mode }) {
  const [query, setQuery] = useState('')
  const [role, setRole] = useState('all')
  const [sort, setSort] = useState('tier')

  const rows = useMemo(() => {
    const list = (data && Array.isArray(data.list) ? data.list : []).map((entry) => {
      const championId = Number(entry && entry.championId) || 0
      const pos = opggPositionOf(data, championId, role)
      if (!pos || !championId) return null
      return {
        championId,
        name: (assets && assets.champions && assets.champions[championId] && assets.champions[championId].name) || `英雄 ${championId}`,
        role: opggRoleKey(pos.role),
        tier: String(pos.tier || ''),
        tierNum: tierNumOf(pos) || 9,
        winRate: Number(pos.winRate) || 0,
        pickRate: Number(pos.pickRate) || 0,
        play: Number(pos.play) || 0,
        counters: Array.isArray(pos.counters) ? pos.counters : [],
      }
    }).filter(Boolean)
    const q = query.trim().toLowerCase()
    const filtered = q ? list.filter((row) => row.name.toLowerCase().includes(q)) : list
    return filtered.slice().sort((a, b) => {
      if (sort === 'win') return b.winRate - a.winRate
      if (sort === 'pick') return b.pickRate - a.pickRate
      if (sort === 'play') return b.play - a.play
      return a.tierNum - b.tierNum || b.winRate - a.winRate
    })
  }, [data, role, query, sort, assets])

  const updatedText = data && data.fetchedAt
    ? new Date(Number(data.fetchedAt)).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    : ''
  const scope = mode === 'aram' ? '极地大乱斗' : '排位'

  return (
    <div className="lb-opgg">
      <div className="lb-opgg-bar">
        <label className="lb-search">
          <IconSearch size={14} />
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="查找英雄" aria-label="查找英雄" />
        </label>
        <select value={role} onChange={(event) => setRole(event.target.value)} aria-label="分路">
          {OPGG_ROLES.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
        </select>
        <select value={sort} onChange={(event) => setSort(event.target.value)} aria-label="排序">
          <option value="tier">按梯队</option>
          <option value="win">按胜率</option>
          <option value="pick">按登场率</option>
          <option value="play">按场次</option>
        </select>
        <button type="button" className="lb-btn" onClick={() => reload(true)} disabled={status === 'loading'} title="重新读取 OP.GG"><IconRefresh size={13} />刷新</button>
        <span className="lb-opgg-note">{data && data.stale ? '当前显示上次缓存的数据（刷新失败或受限）：' : '最近读取：'}{updatedText || '—'} · 来源 OP.GG 韩服{scope}</span>
      </div>
      {status === 'loading' && !data ? <div className="lb-pool-empty">正在读取 OP.GG 韩服数据…</div> : null}
      {status === 'error' ? <div className="lb-pool-empty is-error">{error}</div> : null}
      {data ? (
        <table>
          <thead>
            <tr><th className="rk">#</th><th>英雄</th><th>分路</th><th>梯队</th><th>胜率</th><th>登场率</th><th>场次</th><th>劣势对位</th></tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={row.championId}>
                <td className="rk">{String(index + 1).padStart(2, '0')}</td>
                <td><span className="ch"><ChampIcon id={row.championId} size={24} /><b>{row.name}</b></span></td>
                <td>{ROLE_LABELS[row.role] || '—'}</td>
                <td><span className={'lb-tier t' + Math.min(row.tierNum, 4)}>{row.tier || '—'}</span></td>
                <td className="num">{pctTextOf(row.winRate)}</td>
                <td className="num">{pctTextOf(row.pickRate)}</td>
                <td className="num">{row.play ? row.play.toLocaleString('zh-CN') : '—'}</td>
                <td>
                  <span className="ct">
                    {row.counters.slice(0, 3).map((counter) => (
                      <ChampIcon key={counter.championId} id={counter.championId} size={18} title={`${counter.win || 0}/${counter.play || 0}`} />
                    ))}
                    {!row.counters.length ? '—' : null}
                  </span>
                </td>
              </tr>
            ))}
            {!rows.length ? <tr><td colSpan={8} className="lb-pool-empty">没有符合筛选条件的英雄</td></tr> : null}
          </tbody>
        </table>
      ) : null}
      <div className="lb-opgg-foot"><span>{rows.length} 名英雄</span></div>
    </div>
  )
}
