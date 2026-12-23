// 选人页签「OP.GG」：韩服英雄梯队表 + 单英雄详情（技能/符文/加点/出装/对位），数据与右侧速览共用同一份。
import { useEffect, useMemo, useState } from 'react'
import { IconRefresh, IconSearch } from '../../components/Icon.jsx'
import { ROLE_LABELS } from '../../lib/clientRoom.js'
import { AssetIcon, ChampIcon, championNameOf } from '../ui.jsx'
import { opggPositionOf, opggRoleKey, pctTextOf, tierNumOf } from './useDraftData.js'

const OPGG_ROLES = [
  { key: 'all', label: '全部' },
  { key: 'top', label: '上单' },
  { key: 'jungle', label: '打野' },
  { key: 'mid', label: '中单' },
  { key: 'bottom', label: '下路' },
  { key: 'utility', label: '辅助' },
]

const ITEM_GROUPS = [
  ['starter', '起始装'],
  ['boots', '鞋子'],
  ['core', '核心装'],
  ['last', '最后装'],
]

function ddragonVersionOf(version) {
  const raw = String(version || '').trim()
  if (!raw) return '16.24.1'
  return /^\d+\.\d+$/.test(raw) ? `${raw}.1` : raw
}

function ItemIcons({ ids, assets, version }) {
  const dd = ddragonVersionOf(version)
  return (
    <span className="lb-od-main">
      {(Array.isArray(ids) ? ids : []).map((id, index) => {
        const item = assets && assets.items ? assets.items[id] : null
        const srcs = [
          item && item.icon,
          `https://ddragon.leagueoflegends.com/cdn/${dd}/img/item/${id}.png`,
        ].filter(Boolean)
        return <AssetIcon key={id + ':' + index} srcs={srcs} size={24} title={(item && item.name) || `装备 ${id}`} />
      })}
    </span>
  )
}

function SpellIcons({ ids, assets }) {
  return (
    <span className="lb-od-main">
      {(Array.isArray(ids) ? ids : []).map((id) => {
        const spell = assets && assets.spells ? assets.spells[id] : null
        const srcs = [spell && spell.icon].filter(Boolean)
        return <AssetIcon key={id} srcs={srcs} size={22} title={(spell && spell.name) || `召唤师技能 ${id}`} />
      })}
    </span>
  )
}

function RuneIcons({ rune, assets }) {
  const perkOf = (id) => (assets && assets.perks ? assets.perks[id] : null)
  const styleOf = (id) => (assets && assets.perkStyles ? assets.perkStyles[id] : null)
  const runeSrcs = (id) => {
    const perk = perkOf(id)
    return [perk && perk.icon, `https://opgg-static.akamaized.net/images/lol/perk/${id}.png`].filter(Boolean)
  }
  const primary = styleOf(rune.primaryPageId)
  const secondary = styleOf(rune.secondaryPageId)
  return (
    <span className="lb-od-main">
      {primary ? <AssetIcon srcs={[primary.icon]} size={22} title={`主系：${primary.name || rune.primaryPageId}`} /> : null}
      {(rune.primaryRuneIds || []).map((id) => {
        const perk = perkOf(id)
        return <AssetIcon key={'p' + id} srcs={runeSrcs(id)} size={22} title={(perk && perk.name) || `符文 ${id}`} />
      })}
      {secondary ? <AssetIcon srcs={[secondary.icon]} size={20} title={`副系：${secondary.name || rune.secondaryPageId}`} /> : null}
      {(rune.secondaryRuneIds || []).map((id) => {
        const perk = perkOf(id)
        return <AssetIcon key={'s' + id} srcs={runeSrcs(id)} size={20} title={(perk && perk.name) || `符文 ${id}`} />
      })}
      {(rune.statModIds || []).map((id) => {
        const perk = perkOf(id)
        return <AssetIcon key={'m' + id} srcs={[perk && perk.icon].filter(Boolean)} size={18} title={(perk && perk.name) || `属性碎片 ${id}`} />
      })}
    </span>
  )
}

function SkillOrder({ order }) {
  return (
    <span className="lb-od-skills">
      {(Array.isArray(order) ? order : []).map((code, index) => (
        <i key={index} className={'sk-' + String(code || '').toUpperCase()}>{String(code || '').toUpperCase()}</i>
      ))}
    </span>
  )
}

function RateText({ row }) {
  if (!row) return null
  return <span className="lb-od-rate" title={`选择率 ${pctTextOf(row.pickRate)} · 胜率 ${pctTextOf(row.winRate)}`}>{pctTextOf(row.pickRate)}</span>
}

function ChampionDetail({ detail, detailId, detailRole, assets, mode, loading, error, onClose, onRetry }) {
  const name = championNameOf(assets, detailId)
  const head = (
    <div className="lb-od-head">
      <ChampIcon id={detailId} size={34} />
      <div className="nm">
        <b>{name}</b>
        <span>
          {detailRole ? ROLE_LABELS[detailRole] || detailRole : (mode === 'aram' ? '大乱斗' : '')} · OP.GG 韩服{mode === 'aram' ? '大乱斗' : '排位'}
          {detail && detail.version ? ` · ${detail.version}` : ''}
          {detail && detail.stale ? ' · 当前显示缓存数据' : ''}
        </span>
      </div>
      <button type="button" className="lb-btn" onClick={onRetry} disabled={loading}>{loading ? '读取中…' : '刷新'}</button>
      <button type="button" className="lb-btn" onClick={onClose}>关闭</button>
    </div>
  )
  if (loading && !detail) {
    return <div className="lb-opgg-detail" role="region" aria-label="OP.GG 英雄详情">{head}<div className="lb-pool-empty">正在读取 {name} 的 OP.GG 详情…</div></div>
  }
  if ((error || (detail && detail.error)) && (!detail || !detail.summary)) {
    return (
      <div className="lb-opgg-detail" role="region" aria-label="OP.GG 英雄详情">
        {head}
        <div className="lb-pool-empty is-error">OP.GG 详情读取失败：{error || detail.error}</div>
      </div>
    )
  }
  if (!detail || !detail.summary) {
    return <div className="lb-opgg-detail" role="region" aria-label="OP.GG 英雄详情">{head}<div className="lb-pool-empty">OP.GG 暂无这个英雄的详情数据</div></div>
  }
  const s = detail.summary
  const items = detail.items || {}
  const runes = Array.isArray(detail.runes) ? detail.runes : []
  const spells = Array.isArray(detail.spells) ? detail.spells : []
  const skills = Array.isArray(detail.skills) ? detail.skills : []
  const masteries = Array.isArray(detail.skillMasteries) ? detail.skillMasteries : []
  const counters = Array.isArray(detail.counters) ? detail.counters : []
  const tierNum = Number(s.tierNum) || 0
  return (
    <div className="lb-opgg-detail" role="region" aria-label="OP.GG 英雄详情">
      {head}
      <div className="lb-od-stats">
        <span className="lb-od-stat">梯队 <b><i className={'lb-tier t' + Math.min(tierNum || 4, 4)}>{s.tier || '—'}</i></b></span>
        <span className="lb-od-stat">胜率 <b>{pctTextOf(s.winRate)}</b></span>
        <span className="lb-od-stat">登场率 <b>{pctTextOf(s.pickRate)}</b></span>
        {s.banRate != null ? <span className="lb-od-stat">禁用率 <b>{pctTextOf(s.banRate)}</b></span> : null}
        {s.play ? <span className="lb-od-stat">场次 <b>{Number(s.play).toLocaleString('zh-CN')}</b></span> : null}
        {s.kda ? <span className="lb-od-stat">KDA <b>{Number(s.kda).toFixed(2)}</b></span> : null}
      </div>
      <div className="lb-od-grid">
        <section className="lb-od-card">
          <h4>召唤师技能</h4>
          {spells.length ? spells.slice(0, 3).map((row, index) => (
            <div key={'sp' + index} className="lb-od-row">
              <SpellIcons ids={row.ids} assets={assets} />
              <span className="lb-od-rate" title={`胜率 ${pctTextOf(row.winRate)}`}>{pctTextOf(row.pickRate)}</span>
            </div>
          )) : <span className="lb-od-note">暂无数据</span>}
        </section>
        <section className="lb-od-card">
          <h4>符文</h4>
          {runes.length ? runes.slice(0, 2).map((row, index) => (
            <div key={'rn' + index} className="lb-od-row">
              <RuneIcons rune={row} assets={assets} />
              <RateText row={row} />
            </div>
          )) : <span className="lb-od-note">暂无数据</span>}
        </section>
        <section className="lb-od-card wide">
          <h4>技能加点</h4>
          {masteries.length ? (
            <div className="lb-od-row">
              <span className="lb-od-main">
                <span className="lb-od-label">主升</span>
                <b className="lb-od-skills-text">{masteries[0].ids.join(' > ')}</b>
                {masteries[0].builds && masteries[0].builds[0] ? <SkillOrder order={masteries[0].builds[0].order} /> : null}
              </span>
              <RateText row={masteries[0]} />
            </div>
          ) : null}
          {skills.length ? skills.slice(0, masteries.length ? 2 : 3).map((row, index) => (
            <div key={'sk' + index} className="lb-od-row">
              <SkillOrder order={row.order} />
              <RateText row={row} />
            </div>
          )) : (!masteries.length ? <span className="lb-od-note">暂无数据</span> : null)}
        </section>
        <section className="lb-od-card wide">
          <h4>出装</h4>
          {ITEM_GROUPS.map(([key, label]) => {
            const rows = Array.isArray(items[key]) ? items[key] : []
            if (!rows.length) return null
            return (
              <div key={key} className="lb-od-itemrow">
                <span className="lb-od-label">{label}</span>
                <div className="lb-od-builds">
                  {rows.slice(0, 3).map((row, index) => (
                    <div key={key + index} className="lb-od-build">
                      <ItemIcons ids={row.ids} assets={assets} version={detail.version} />
                      <RateText row={row} />
                    </div>
                  ))}
                </div>
              </div>
            )
          })}
          {!ITEM_GROUPS.some(([key]) => Array.isArray(items[key]) && items[key].length) ? <span className="lb-od-note">暂无数据</span> : null}
        </section>
        <section className="lb-od-card wide">
          <h4>对位数据 <em>（该英雄对位这些英雄的胜率与场次）</em></h4>
          {counters.length ? (
            <div className="lb-od-counters">
              {counters.slice(0, 8).map((row) => (
                <span key={row.championId} className="lb-od-counter" title={`对位胜率 ${pctTextOf(row.winRate)} · ${row.win || 0}/${row.play || 0} 场`}>
                  <ChampIcon id={row.championId} size={20} />
                  <span>{championNameOf(assets, row.championId)}</span>
                  <b>{pctTextOf(row.winRate)}</b>
                </span>
              ))}
            </div>
          ) : <span className="lb-od-note">暂无对位数据</span>}
        </section>
      </div>
    </div>
  )
}

export default function OpggTab({ api, data, status, error, reload, assets, mode }) {
  const [query, setQuery] = useState('')
  const [role, setRole] = useState('all')
  const [sort, setSort] = useState('tier')
  const [detailId, setDetailId] = useState(0)
  const [detailRole, setDetailRole] = useState('')
  const [detail, setDetail] = useState({ status: 'idle', data: null, error: '' })
  const [detailNonce, setDetailNonce] = useState(0)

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

  const openDetail = (row) => {
    if (!row || !row.championId) return
    const nextRole = mode === 'aram' ? 'aram' : (role !== 'all' ? role : row.role)
    setDetailId(row.championId)
    setDetailRole(nextRole)
    setDetail({ status: 'loading', data: null, error: '' })
    setDetailNonce((n) => n + 1)
  }

  useEffect(() => {
    if (!detailId) return undefined
    if (!api || typeof api.clientOpggDetail !== 'function') {
      setDetail({ status: 'error', data: null, error: 'OP.GG 详情接口未接入' })
      return undefined
    }
    let alive = true
    setDetail((prev) => ({ status: 'loading', data: prev.data && prev.data.championId === detailId ? prev.data : null, error: '' }))
    api.clientOpggDetail({ championId: detailId, mode, role: detailRole, force: detailNonce > 1 })
      .then((res) => {
        if (!alive) return
        if (res && res.ok === false) throw new Error(res.error || 'OP.GG 详情读取失败')
        const payload = res && res.data !== undefined ? res.data : res
        if (!payload) throw new Error('OP.GG 详情读取失败')
        setDetail({ status: payload.error && !payload.summary ? 'error' : 'success', data: payload, error: payload.error || '' })
      })
      .catch((err) => {
        if (!alive) return
        setDetail((prev) => ({ status: 'error', data: prev.data && prev.data.championId === detailId ? prev.data : null, error: (err && err.message) || 'OP.GG 详情读取失败' }))
      })
    return () => { alive = false }
  }, [detailId, detailRole, mode, api, detailNonce])

  // 切换模式或列表刷新后关闭旧的详情（不同模式数据不可复用）
  useEffect(() => {
    setDetailId(0)
  }, [mode])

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
              <tr key={row.championId} className={row.championId === detailId ? 'sel' : ''} onClick={() => openDetail(row)} title="点击查看英雄详情">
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
      <div className="lb-opgg-foot"><span>点英雄行看详情 · {rows.length} 名英雄</span></div>
      {detailId ? (
        <ChampionDetail
          detail={detail.data}
          detailId={detailId}
          detailRole={detailRole}
          assets={assets}
          mode={mode}
          loading={detail.status === 'loading'}
          error={detail.status === 'error' ? detail.error : ''}
          onClose={() => setDetailId(0)}
          onRetry={() => setDetailNonce((n) => n + 1)}
        />
      ) : null}
    </div>
  )
}
