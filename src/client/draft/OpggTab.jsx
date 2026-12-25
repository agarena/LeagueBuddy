// 选人页签「OP.GG」：按阿卡丽 OP.GG 窗口的功能（梯队榜 + 英雄详情 + 海克斯大乱斗强化符文），用 React + 现有风格重画。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { IconSearch } from '../../components/Icon.jsx'
import { ChampIcon, championNameOf } from '../ui.jsx'

const BASE = 'https://lol-api-champion.op.gg'
const MODES = [
  ['ranked', '单双排'],
  ['aram', '大乱斗'],
  ['aram_mayhem', '海克斯大乱斗']
]
const POSITIONS = ['top', 'jungle', 'mid', 'bottom', 'support']

function pct(value) {
  const num = Number(value)
  if (!Number.isFinite(num)) return '—'
  return `${(num * 100).toFixed(1)}%`
}

function compact(value) {
  const num = Number(value) || 0
  if (num >= 10000) return `${(num / 1000).toFixed(1)}k`
  return num.toLocaleString('zh-CN')
}

async function opggGet(url, params) {
  const api = typeof window !== 'undefined' && window.lol && window.lol.opggRequest
  if (!api) throw new Error('OP.GG 接口未接入')
  const raw = await api({ baseURL: BASE, url, params })
  // 主进程 handle() 会把返回值包成 { ok, data }；解开后才是代理层返回的 { status, data: 响应体 }
  if (raw && raw.ok === false) throw new Error(raw.error || 'OP.GG 请求失败')
  const res = raw && raw.ok === true && raw.data !== undefined ? raw.data : raw
  if (!res || res.error) throw new Error((res && res.error) || 'OP.GG 请求失败')
  return res.data
}

function arr(value) {
  return Array.isArray(value) ? value : []
}

// OP.GG 偶尔会把列表包成对象或返回异常结构：先尽量取到数组，取不到返回 null 由调用方给出可读错误
function listOf(value) {
  if (Array.isArray(value)) return value
  if (value && typeof value === 'object') {
    for (const key of ['data', 'list', 'items', 'champions', 'tiers']) {
      if (Array.isArray(value[key])) return value[key]
    }
    const values = Object.values(value)
    if (values.length && values.every((item) => item && typeof item === 'object' && (item.champion_id != null || item.id != null))) return values
  }
  return null
}

function iconOfItem(assets, id) {
  const entry = assets && assets.items ? assets.items[Number(id)] : null
  return entry ? entry.icon : null
}

function iconOfPerk(assets, id) {
  const entry = assets && assets.perks ? assets.perks[Number(id)] : null
  return entry ? entry.icon : null
}

function iconOfStyle(assets, id) {
  const entry = assets && assets.perkStyles ? assets.perkStyles[Number(id)] : null
  return entry ? entry.icon : null
}

function iconOfSpell(assets, id) {
  const entry = assets && assets.spells ? assets.spells[Number(id)] : null
  return entry ? entry.icon : null
}

function iconOfAugment(assets, id) {
  const entry = assets && assets.augments ? assets.augments[Number(id)] : null
  return entry ? entry.icon : null
}

function Ico({ src, size = 22, title = '' }) {
  if (!src) return <span className="og-ico-empty" style={{ width: size, height: size }} aria-hidden="true" />
  return <img className="og-ico" src={src} width={size} height={size} alt="" title={title || undefined} loading="lazy" draggable={false} />
}

function BuildBlock({ title, rows, assets }) {
  const list = Array.isArray(rows) ? rows.slice(0, 3) : []
  if (!list.length) return null
  return (
    <div className="og-block">
      <div className="og-block-title">{title}</div>
      <div className="og-block-rows">
        {list.map((row, idx) => (
          <div className="og-block-row" key={idx}>
            <div className="og-block-icons">
              {arr(row.ids || row.spell_ids || row.item_ids).map((id, i) => (
                <Ico key={i} src={iconOfItem(assets, id)} size={24} />
              ))}
            </div>
            <span className="og-block-meta">{pct(row.pick_rate ?? row.pickRate)} · {compact(row.play)} 场</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function ChampionDetail({ championId, mode, position, assets, onClose }) {
  const [state, setState] = useState({ loading: true, error: '', data: null, augments: null })

  useEffect(() => {
    let alive = true
    setState({ loading: true, error: '', data: null, augments: null })
    if (mode === 'aram_mayhem') {
      opggGet(`/api/contents/stats/champions/${championId}/aram-augments`)
        .then((res) => { if (alive) setState({ loading: false, error: '', data: null, augments: Array.isArray(res?.data) ? res.data : [] }) })
        .catch((err) => { if (alive) setState({ loading: false, error: err.message || '读取失败', data: null, augments: null }) })
      return () => { alive = false }
    }
    const url = mode === 'aram'
      ? `/api/global/champions/aram/${championId}/none`
      : `/api/global/champions/ranked/${championId}/${position || 'mid'}`
    opggGet(url)
      .then((res) => { if (alive) setState({ loading: false, error: '', data: res?.data || null, augments: null }) })
      .catch((err) => { if (alive) setState({ loading: false, error: err.message || '读取失败', data: null, augments: null }) })
    return () => { alive = false }
  }, [championId, mode, position])

  const name = championNameOf(assets, championId)
  const data = state.data
  const summary = data?.summary
  const stats = (() => {
    if (!summary) return null
    if (position && Array.isArray(summary.positions)) {
      const hit = summary.positions.find((p) => String(p.name || '').toLowerCase() === position)
      if (hit && hit.stats) return hit.stats
    }
    return summary.average_stats || null
  })()

  return (
    <div className="og-detail">
      <div className="og-detail-head">
        <ChampIcon id={championId} size={36} />
        <div className="og-detail-name">
          <b>{name}</b>
          <span>{MODES.find(([k]) => k === mode)?.[1] || mode}{position ? ` · ${position}` : ''}</span>
        </div>
        <button type="button" className="og-close" onClick={onClose} aria-label="关闭英雄详情">×</button>
      </div>
      {state.loading ? <div className="og-empty">正在读取 OP.GG 详情…</div> : null}
      {state.error ? <div className="og-empty is-error">OP.GG 详情读取失败：{state.error}</div> : null}
      {!state.loading && !state.error && mode === 'aram_mayhem' ? (
        <div className="og-augments">
          <div className="og-block-title">强化符文推荐</div>
          {(state.augments || []).slice(0, 24).map((a) => {
            const entry = assets?.augments?.[a.id]
            return (
              <div className="og-aug-row" key={a.id}>
                <Ico src={iconOfAugment(assets, a.id)} size={26} />
                <span className="og-aug-name">{entry?.name || `强化符文 ${a.id}`}</span>
                <span className="og-aug-meta">强度 {a.performance ?? '—'} · 热门 {a.popular ?? '—'}%</span>
              </div>
            )
          })}
          {!(state.augments || []).length ? <div className="og-empty">OP.GG 暂无这个英雄的强化符文数据</div> : null}
        </div>
      ) : null}
      {!state.loading && !state.error && data ? (
        <>
          {stats ? (
            <div className="og-stat-grid">
              <div><b>{pct(stats.win_rate ?? stats.winRate)}</b><span>胜率</span></div>
              <div><b>{pct(stats.pick_rate ?? stats.pickRate)}</b><span>选取率</span></div>
              <div><b>{pct(stats.ban_rate ?? stats.banRate)}</b><span>禁用率</span></div>
              <div><b>{compact(stats.play)}</b><span>场次</span></div>
            </div>
          ) : null}
          <BuildBlock title="召唤师技能" rows={arr(data.summoner_spells).map((s) => ({ ...s, ids: s.ids || s.spell_ids }))} assets={assets} />
          <BuildBlock title="起始装备" rows={data.starter_items} assets={assets} />
          <BuildBlock title="鞋子" rows={data.boots} assets={assets} />
          <BuildBlock title="核心装备" rows={data.core_items} assets={assets} />
          <BuildBlock title="后续装备" rows={data.last_items} assets={assets} />
          {Array.isArray(data.runes) && data.runes.length ? (
            <div className="og-block">
              <div className="og-block-title">符文</div>
              {data.runes.slice(0, 3).map((r, idx) => (
                <div className="og-rune-row" key={idx}>
                  <Ico src={iconOfStyle(assets, r.primary_page_id)} size={24} />
                  {arr(r.primary_rune_ids).map((id) => <Ico key={`p${id}`} src={iconOfPerk(assets, id)} size={20} />)}
                  <span className="og-rune-sep" />
                  <Ico src={iconOfStyle(assets, r.secondary_page_id)} size={22} />
                  {arr(r.secondary_rune_ids).map((id) => <Ico key={`s${id}`} src={iconOfPerk(assets, id)} size={18} />)}
                  <span className="og-block-meta">{pct(r.pick_rate)}</span>
                </div>
              ))}
            </div>
          ) : null}
          {Array.isArray(data.skills) && data.skills.length ? (
            <div className="og-block">
              <div className="og-block-title">技能加点</div>
              {data.skills.slice(0, 2).map((s, idx) => (
                <div className="og-skill-row" key={idx}>
                  {arr(s.order).map((k, i) => <span key={i} className={`og-skill og-skill-${String(k).toLowerCase()}`}>{k}</span>)}
                  <span className="og-block-meta">{pct(s.pick_rate)}</span>
                </div>
              ))}
            </div>
          ) : null}
          {!stats && !data.summoner_spells && !data.core_items ? <div className="og-empty">OP.GG 暂无这个英雄的详细数据</div> : null}
        </>
      ) : null}
      {!state.loading && !state.error && !data && mode !== 'aram_mayhem' ? <div className="og-empty">OP.GG 暂无这个英雄的数据</div> : null}
    </div>
  )
}

export { opggGet, listOf }

export default function OpggTab({ assets, mode: modeProp = 'ranked', selectedChampionId = 0 }) {
  const [mode, setMode] = useState(modeProp)
  const [query, setQuery] = useState('')
  const [listState, setListState] = useState({ loading: true, error: '', rows: [] })
  const [active, setActive] = useState(0)
  const [activePosition, setActivePosition] = useState('')
  const [reload, setReload] = useState(0)
  const requestRef = useRef(0)

  useEffect(() => { setMode(modeProp) }, [modeProp])

  useEffect(() => {
    const seq = ++requestRef.current
    setListState({ loading: true, error: '', rows: [] })
    let alive = true
    const run = async () => {
      if (mode === 'aram_mayhem') {
        const res = await opggGet('/api/contents/tiers', { type: 'aram_mayhem' })
        const list = listOf(res?.data)
        if (!list) throw new Error('OP.GG 返回的榜单数据格式异常，请点重试')
        const rows = list.map((e) => ({ id: Number(e.champion_id ?? e.id), tier: e.tier ?? null, rank: e.rank ?? null }))
        return rows
      }
      const res = await opggGet(mode === 'aram' ? '/api/global/champions/aram' : '/api/global/champions/ranked', { tier: 'all' })
      const list = listOf(res?.data)
      if (!list) throw new Error('OP.GG 返回的榜单数据格式异常，请点重试')
      return list.map((e) => {
        const avg = e.average_stats || {}
        const pos = Array.isArray(e.positions) && e.positions.length
          ? [...e.positions].sort((a, b) => (Number(b?.stats?.play) || 0) - (Number(a?.stats?.play) || 0))[0]
          : null
        return {
          id: Number(e.id),
          tier: avg.tier_data?.tier ?? avg.tier ?? null,
          rank: avg.tier_data?.rank ?? avg.rank ?? null,
          winRate: avg.win_rate,
          pickRate: avg.pick_rate,
          banRate: avg.ban_rate,
          play: avg.play,
          position: pos ? String(pos.name || '').toLowerCase() : ''
        }
      })
    }
    run()
      .then((rows) => { if (alive && seq === requestRef.current) setListState({ loading: false, error: '', rows }) })
      .catch((err) => { if (alive && seq === requestRef.current) setListState({ loading: false, error: err.message || 'OP.GG 读取失败', rows: [] }) })
    return () => { alive = false }
  }, [mode, reload])

  useEffect(() => {
    if (selectedChampionId > 0) setActive(Number(selectedChampionId))
  }, [selectedChampionId])

  const openChampion = useCallback((row) => {
    setActive(row.id)
    const pos = row.position && POSITIONS.includes(row.position) ? row.position : ''
    setActivePosition(pos)
  }, [])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const rows = listState.rows
    if (!q) return rows.slice(0, 200)
    return rows.filter((row) => {
      const name = championNameOf(assets, row.id) || ''
      return name.toLowerCase().includes(q) || String(row.id).includes(q)
    }).slice(0, 200)
  }, [listState.rows, query, assets])

  return (
    <div className="og-wrap">
      <div className="og-left">
        <div className="og-bar">
          <div className="og-modes" role="tablist" aria-label="OP.GG 模式">
            {MODES.map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={mode === key} className={'og-mode' + (mode === key ? ' is-on' : '')} onClick={() => setMode(key)}>{label}</button>
            ))}
          </div>
          <label className="og-search">
            <IconSearch size={13} />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索英雄" aria-label="搜索英雄" />
          </label>
        </div>
        <div className="og-list">
          {listState.loading ? <div className="og-empty">正在读取 OP.GG 数据…</div> : null}
          {listState.error ? (
            <div className="og-empty is-error">
              <span>{listState.error}</span>
              <button type="button" className="og-retry" onClick={() => setReload((n) => n + 1)}>重试</button>
            </div>
          ) : null}
          {!listState.loading && !listState.error && !filtered.length ? <div className="og-empty">没有符合条件的英雄</div> : null}
          {filtered.map((row) => (
            <button
              key={row.id}
              type="button"
              className={'og-row' + (Number(active) === row.id ? ' is-on' : '')}
              onClick={() => openChampion(row)}
            >
              <span className={'og-tier' + (row.tier != null ? ' t' + Math.max(1, Math.min(5, Number(row.tier) || 4)) : '')}>{row.tier != null ? `T${row.tier}` : '—'}</span>
              <ChampIcon id={row.id} size={28} />
              <span className="og-row-name">{championNameOf(assets, row.id) || `英雄 ${row.id}`}</span>
              {row.winRate != null ? <span className="og-row-stat">{pct(row.winRate)}</span> : null}
              {row.pickRate != null ? <span className="og-row-stat dim">{pct(row.pickRate)}</span> : null}
            </button>
          ))}
        </div>
      </div>
      <div className="og-right">
        {active ? (
          <ChampionDetail
            championId={active}
            mode={mode}
            position={activePosition}
            assets={assets}
            onClose={() => setActive(0)}
          />
        ) : (
          <div className="og-empty">点左侧任意英雄查看 OP.GG 详情</div>
        )}
      </div>
    </div>
  )
}
