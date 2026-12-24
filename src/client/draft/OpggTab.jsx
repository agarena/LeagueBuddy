// 选人页签「OP.GG」：左列韩服英雄梯队表 + 右列单英雄详情（胜率/登场率/样本/劣势对位/同分路梯队 + 真实出装符文加点）。
import { useEffect, useMemo, useRef, useState } from 'react'
import { IconRefresh, IconSearch } from '../../components/Icon.jsx'
import { ROLE_LABELS } from '../../lib/clientRoom.js'
import { AssetIcon, ChampIcon, championNameOf } from '../ui.jsx'
import { opggRoleKey, pctTextOf, tierNumOf } from './useDraftData.js'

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

function tierClass(tier) {
  const num = Math.min(Number(tier) || 4, 4)
  return 't' + Math.max(1, num)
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
        return <AssetIcon key={id} srcs={[spell && spell.icon].filter(Boolean)} size={22} title={(spell && spell.name) || `召唤师技能 ${id}`} />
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

// 真实 OP.GG 详情：出装 / 符文 / 加点 / 召唤师技能（拿不到对应字段时写「暂无数据」）
function RealDetail({ detail, assets }) {
  const items = detail.items || {}
  const runes = Array.isArray(detail.runes) ? detail.runes : []
  const spells = Array.isArray(detail.spells) ? detail.spells : []
  const skills = Array.isArray(detail.skills) ? detail.skills : []
  const masteries = Array.isArray(detail.skillMasteries) ? detail.skillMasteries : []
  return (
    <div className="lb-od-grid d-od-real">
      <section className="lb-od-card">
        <h4>召唤师技能</h4>
        {spells.length ? spells.slice(0, 3).map((row, index) => (
          <div key={'sp' + index} className="lb-od-row">
            <SpellIcons ids={row.ids} assets={assets} />
            <RateText row={row} />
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
    </div>
  )
}

function ChampionDetail({ detail, loading, error, assets, onRetry }) {
  if (loading && !detail) return <div className="d-od-placeholder">正在读取 OP.GG 详情…</div>
  if (error && (!detail || !detail.summary)) {
    return (
      <div className="d-od-placeholder">
        OP.GG 详情读取失败：{error}
        <button type="button" className="d-od-retry" onClick={onRetry}>重试</button>
      </div>
    )
  }
  if (!detail || !detail.summary) return <div className="d-od-placeholder">OP.GG 详情接口暂时拿不到这个英雄的出装 / 符文 / 加点数据。</div>
  return <RealDetail detail={detail} assets={assets} />
}

function positionsOf(entry) {
  return Array.isArray(entry && entry.positions) ? entry.positions : []
}

function positionFor(entry, roleKey) {
  const positions = positionsOf(entry)
  if (!positions.length) return null
  const sorted = positions.slice().sort((a, b) => (Number(b.roleRate) || 0) - (Number(a.roleRate) || 0) || (Number(b.play) || 0) - (Number(a.play) || 0))
  if (roleKey && roleKey !== 'all' && roleKey !== 'aram') {
    const hit = positions.find((p) => opggRoleKey(p && p.role) === roleKey)
    if (hit) return hit
    return null
  }
  return sorted[0] || null
}

export default function OpggTab({ api, data, status, error, reload, assets, mode, selectedChampionId = 0 }) {
  const [query, setQuery] = useState('')
  const [role, setRole] = useState('all')
  const [sort, setSort] = useState('tier')
  const [detailId, setDetailId] = useState(0)
  const [detailRole, setDetailRole] = useState('')
  const [detail, setDetail] = useState({ status: 'idle', data: null, error: '' })
  const [detailNonce, setDetailNonce] = useState(0)
  const modeRef = useRef(mode)

  const allRows = useMemo(() => {
    const entries = data && Array.isArray(data.list) ? data.list : []
    return entries.map((entry) => {
      const championId = Number(entry && entry.championId) || 0
      if (!championId) return null
      const defaultPos = positionFor(entry, role === 'all' ? 'all' : role)
      if (!defaultPos) return null
      // 每个英雄附带它各分路的数据，切换筛选时不需要重新整理基础信息
      const positions = positionsOf(entry).map((pos) => ({
        pos,
        role: opggRoleKey(pos.role),
      }))
      return {
        championId,
        name: championNameOf(assets, championId),
        alias: String((assets && assets.champions && assets.champions[championId] && assets.champions[championId].alias) || ''),
        role: opggRoleKey(defaultPos.role),
        tier: String(defaultPos.tier || ''),
        tierNum: tierNumOf(defaultPos) || 9,
        winRate: Number(defaultPos.winRate) || 0,
        pickRate: Number(defaultPos.pickRate) || 0,
        play: Number(defaultPos.play) || 0,
        counters: Array.isArray(defaultPos.counters) ? defaultPos.counters : [],
        positions,
      }
    }).filter(Boolean)
  }, [data, role, assets])

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    const filtered = q
      ? allRows.filter((row) => row.name.toLowerCase().includes(q) || row.alias.toLowerCase().includes(q))
      : allRows
    return filtered.slice().sort((a, b) => {
      if (sort === 'win') return b.winRate - a.winRate
      if (sort === 'pick') return b.pickRate - a.pickRate
      if (sort === 'play') return b.play - a.play
      return a.tierNum - b.tierNum || b.winRate - a.winRate
    })
  }, [allRows, query, sort])

  const openDetail = (championId, nextRole = null) => {
    const id = Number(championId) || 0
    if (!id) return
    const row = allRows.find((item) => item.championId === id) || null
    const targetRole = mode === 'aram' ? 'aram' : (nextRole || (role !== 'all' ? role : (row ? row.role : '')))
    setDetailId(id)
    setDetailRole(targetRole)
    setDetail({ status: 'loading', data: null, error: '' })
    setDetailNonce((n) => n + 1)
  }

  // 数据加载后默认选中当前选人英雄（没有则选梯队第一行），右列直接有内容
  useEffect(() => {
    if (detailId || !rows.length) return
    const preferred = rows.find((row) => row.championId === Number(selectedChampionId)) || rows[0]
    if (!preferred) return
    setDetailId(preferred.championId)
    setDetailRole(mode === 'aram' ? 'aram' : (role !== 'all' ? role : preferred.role))
    setDetail({ status: 'loading', data: null, error: '' })
    setDetailNonce((n) => n + 1)
  }, [rows, detailId, selectedChampionId, role, mode])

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

  useEffect(() => {
    if (modeRef.current === mode) return
    modeRef.current = mode
    setDetailId(0)
    setDetail({ status: 'idle', data: null, error: '' })
  }, [mode])

  const selEntry = data && Array.isArray(data.list) ? data.list.find((entry) => Number(entry && entry.championId) === Number(detailId)) : null
  const selPos = selEntry ? positionFor(selEntry, detailRole) || positionFor(selEntry, 'all') : null
  const selName = detailId ? championNameOf(assets, detailId) : ''
  const selRoleKey = selPos ? opggRoleKey(selPos.role) : (detailRole !== 'aram' ? detailRole : '')
  const selRoleLabel = ROLE_LABELS[selRoleKey] || ''
  const counters = selPos && Array.isArray(selPos.counters) && selPos.counters.length
    ? selPos.counters
    : (detail.data && Array.isArray(detail.data.counters) ? detail.data.counters : [])
  const sameRole = useMemo(() => {
    if (!detailId || !selRoleKey) return []
    return allRows
      .filter((row) => row.championId !== detailId && row.positions.some((p) => p.role === selRoleKey))
      .map((row) => {
        const pos = positionFor(selEntryFor(row), selRoleKey)
        if (!pos) return null
        return {
          championId: row.championId,
          name: row.name,
          winRate: Number(pos.winRate) || 0,
          tier: String(pos.tier || ''),
          tierNum: tierNumOf(pos) || 9,
        }
      })
      .filter(Boolean)
      .sort((a, b) => a.tierNum - b.tierNum || b.winRate - a.winRate)
      .slice(0, 5)

    function selEntryFor(row) {
      const entry = data && Array.isArray(data.list) ? data.list.find((item) => Number(item && item.championId) === row.championId) : null
      return entry || { positions: row.positions.map((p) => p.pos) }
    }
  }, [allRows, data, detailId, selRoleKey])

  const rowRoleName = mode === 'aram' ? '极地大乱斗' : '排位'
  const loadingFirst = status === 'loading' && !data
  const scopeNote = mode === 'aram' ? '大乱斗暂无独立数据 · 沿用韩服排位梯队' : `韩服 · ${rowRoleName} · 来源 OP.GG`

  return (
    <>
      <div className="d-bar">
        <div className="d-roletabs" role="tablist" aria-label="按分路筛选 OP.GG 英雄">
          {OPGG_ROLES.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={role === item.key}
              className={'d-roletab' + (role === item.key ? ' on' : '')}
              onClick={() => setRole(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <label className="d-search">
          <IconSearch size={13} />
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索英雄" aria-label="搜索英雄" />
        </label>
        <select className="d-sort" value={sort} onChange={(event) => setSort(event.target.value)} aria-label="排序">
          <option value="tier">按梯队</option>
          <option value="win">按胜率</option>
          <option value="pick">按登场率</option>
          <option value="play">按场次</option>
        </select>
        <button type="button" className="d-refresh" onClick={() => reload(true)} disabled={status === 'loading'} title="重新读取 OP.GG"><IconRefresh size={13} />刷新</button>
        <span className="d-bar-hint">{scopeNote}</span>
      </div>
      {status === 'error' && !data ? <div className="d-pool-empty is-error">{error}</div> : null}
      {loadingFirst ? <div className="d-pool-empty">正在读取 OP.GG 韩服数据…</div> : null}
      {data ? (
        <div className="d-opgg">
          <div className="d-opgg-left">
            <div className="d-opgg-list" role="listbox" aria-label="OP.GG 英雄梯队">
              {rows.map((row) => (
                <button
                  key={row.championId}
                  type="button"
                  className={'d-orow' + (row.championId === detailId ? ' on' : '')}
                  title={`查看 ${row.name} 的 OP.GG 详情`}
                  onClick={() => openDetail(row.championId, row.role)}
                >
                  <ChampIcon id={row.championId} size={26} />
                  <b>{row.name}</b>
                  <span className={'wr ' + (row.winRate >= 55 ? 'wr-pos' : (row.winRate < 45 ? 'wr-neg' : ''))}>{pctTextOf(row.winRate)}</span>
                  <span className="pr">登场 {pctTextOf(row.pickRate)}</span>
                  <span className="tiercell"><span className={'d-tier ' + tierClass(row.tierNum)}>{row.tier || '—'}</span></span>
                </button>
              ))}
              {!rows.length ? <div className="d-pool-empty">没有符合筛选条件的英雄</div> : null}
            </div>
          </div>
          <div className="d-opgg-detail">
            {detailId ? (
              <>
                <div className="d-od-head">
                  <ChampIcon id={detailId} size={48} />
                  <div className="nm">
                    <b>{selName}</b>
                    <span>{selRoleLabel}{selPos && selPos.play ? ` · ${Number(selPos.play).toLocaleString('zh-CN')} 场` : ''}</span>
                  </div>
                  {selPos ? <span className={'d-tier ' + tierClass(tierNumOf(selPos))}>{selPos.tier || '—'}</span> : null}
                </div>
                <div className="d-od-metrics">
                  <div className="d-od-metric"><span className="k">胜率</span><b className={selPos && Number(selPos.winRate) >= 50 ? 'wr-pos' : ''}>{selPos ? pctTextOf(selPos.winRate) : '—'}</b></div>
                  <div className="d-od-metric"><span className="k">登场率</span><b>{selPos ? pctTextOf(selPos.pickRate) : '—'}</b></div>
                  <div className="d-od-metric"><span className="k">样本</span><b>{selPos && selPos.play ? (Number(selPos.play) >= 1000 ? `${(Number(selPos.play) / 1000).toFixed(1)}k` : Number(selPos.play).toLocaleString('zh-CN')) : '—'}</b></div>
                </div>
                <div className="d-od-sec">
                  <span className="k">劣势对位</span>
                  <div className="d-od-counters">
                    {counters.slice(0, 4).map((counter) => (
                      <span key={counter.championId} className="c" title={`${championNameOf(assets, counter.championId)} · 对位胜 ${counter.win || 0}/${counter.play || 0}`}>
                        <ChampIcon id={counter.championId} size={22} />
                        {championNameOf(assets, counter.championId)} {Number(counter.play) || 0} 场
                      </span>
                    ))}
                    {!counters.length ? <span className="k">暂无对位数据</span> : null}
                  </div>
                </div>
                <div className="d-od-sec">
                  <span className="k">同分路梯队（{selRoleLabel || '当前分路'}）</span>
                  <div className="d-od-same">
                    {sameRole.map((row) => (
                      <button key={row.championId} type="button" className="d-od-srow" onClick={() => openDetail(row.championId, selRoleKey)}>
                        <ChampIcon id={row.championId} size={26} />
                        <b>{row.name}</b>
                        <span className="wr">{pctTextOf(row.winRate)}</span>
                        <span className={'d-tier ' + tierClass(row.tierNum)}>{row.tier || '—'}</span>
                      </button>
                    ))}
                    {!sameRole.length ? <span className="k">暂无同分路数据</span> : null}
                  </div>
                </div>
                <div className="d-od-sec">
                  <span className="k">出装 / 符文 / 加点</span>
                  <ChampionDetail
                    detail={detail.data}
                    loading={detail.status === 'loading'}
                    error={detail.status === 'error' ? detail.error : ''}
                    assets={assets}
                    onRetry={() => setDetailNonce((n) => n + 1)}
                  />
                </div>
              </>
            ) : (
              <div className="d-od-placeholder">点左侧英雄查看胜率、登场率、对位与出装符文数据。</div>
            )}
          </div>
        </div>
      ) : null}
    </>
  )
}
