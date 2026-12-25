// 选人页签「OP.GG」：功能对齐 League Akari 的 OP.GG 页面（榜单 + 英雄详情 + 强化符文 + 平衡性调整 + 出装/符文/技能应用）。
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { IconSearch } from '../../components/Icon.jsx'
import { ChampIcon, championNameOf } from '../ui.jsx'
import {
  AUG_RARITIES,
  AUG_SORTS,
  OPGG_MODES,
  OPGG_POSITIONS,
  OPGG_REGIONS,
  OPGG_TIERS,
  applyRuneParams,
  applySpellParams,
  arr,
  buildDetail,
  buildItemSetPayload,
  buildListRows,
  listOf,
  opggGet,
  pct,
  playText,
  sortAugments,
} from './opggData.js'

export { opggGet, listOf } from './opggData.js'

const MODE_LABELS = Object.fromEntries(OPGG_MODES)
const POSITION_LABELS = Object.fromEntries(OPGG_POSITIONS)

const listCache = new Map()
const detailCache = new Map()
let versionsCache = null
let balanceCache = null
let augmentMetaCache = null

async function fetchVersions(force = false) {
  if (!force && versionsCache) return versionsCache
  const json = await opggGet('/api/meta/versions', undefined, { force })
  versionsCache = arr(json && json.data).map((v) => String(v)).filter(Boolean)
  return versionsCache
}

async function fetchBalance(force = false) {
  if (!force && balanceCache) return balanceCache
  const json = await opggGet('/api/contents/aram-balance', undefined, { force })
  const list = listOf(json && json.data) || []
  balanceCache = new Map(list.map((row) => [Number(row && row.champion_id) || 0, row]))
  return balanceCache
}

async function fetchAugmentMeta(force = false) {
  if (!force && augmentMetaCache) return augmentMetaCache
  const json = await opggGet('/api/meta/aram-augments', { hl: 'zh_CN' }, { force })
  const list = listOf(json && json.data) || []
  augmentMetaCache = new Map(list.map((row) => [Number(row && row.id) || 0, row]))
  return augmentMetaCache
}

export function opggListKey(mode, { region = 'kr', tier = 'all', version = '' } = {}) {
  return [mode, region, tier, version || ''].join('|')
}

export function opggDetailKey({ mode, championId, region = 'kr', tier = 'all', version = '', position = 'all' } = {}) {
  const pos = mode === 'ranked' ? (position || 'all') : ''
  return [mode, region, tier || 'all', version || '', Number(championId) || 0, pos].join('|')
}

export function cachedOpggDetail(params) {
  return detailCache.get(opggDetailKey(params)) || null
}

// 榜单：同一模式/地区/段位/版本只请求一次，结果在本次运行内复用
export async function loadOpggList(mode, options = {}) {
  const region = options.region || 'kr'
  const tier = options.tier || 'all'
  const version = options.version || ''
  const position = options.position || 'all'
  const cacheKey = opggListKey(mode, { region, tier, version }) + '|' + position
  if (!options.force && listCache.has(cacheKey)) return listCache.get(cacheKey)
  let url
  let params
  if (mode === 'aram_mayhem') {
    url = '/api/contents/tiers'
    params = { type: 'aram_mayhem' }
  } else if (mode === 'aram') {
    url = `/api/${region}/champions/aram`
    params = { tier: tier || 'all' }
    if (version) params.version = version
  } else {
    url = `/api/${region}/champions/ranked`
    params = { tier: tier || 'all' }
    if (version) params.version = version
  }
  const json = await opggGet(url, params, { force: !!options.force })
  const rows = buildListRows(mode, json, { position })
  if (!rows) throw new Error('OP.GG 返回的榜单数据格式异常，请点重试')
  listCache.set(cacheKey, rows)
  return rows
}

// 详情：主详情与海克斯附加数据并行请求；同一英雄的详情缓存后切回来立即可见
export async function loadOpggDetail(options = {}) {
  const mode = options.mode || 'ranked'
  const championId = Number(options.championId) || 0
  const region = options.region || 'kr'
  const tier = options.tier || 'all'
  const version = options.version || ''
  const position = options.position || 'all'
  const listRow = options.listRow || null
  const assets = options.assets || null
  const force = !!options.force
  const cacheKey = opggDetailKey({ mode, championId, region, tier, version, position })
  if (!force && detailCache.has(cacheKey)) return detailCache.get(cacheKey)
  const pos = mode === 'ranked' ? (position || 'all') : ''
  const detailParams = { tier: tier || 'all' }
  if (version) detailParams.version = version
  if (mode === 'ranked') detailParams.is_more = true
  const detailUrl = mode === 'ranked'
    ? `/api/${region}/champions/ranked/${championId}/${pos === 'all' ? 'mid' : pos}`
    : `/api/${region}/champions/aram/${championId}/none`
  const extraTasks = []
  if (mode === 'aram_mayhem') {
    extraTasks.push(opggGet(`/api/contents/stats/champions/${championId}/aram-augments`, undefined, { force }).catch(() => null))
    extraTasks.push(fetchAugmentMeta(force).catch(() => null))
    extraTasks.push(fetchBalance(force).catch(() => null))
  } else if (mode === 'aram') {
    extraTasks.push(fetchBalance(force).catch(() => null))
  }
  const [json, ...extras] = await Promise.all([opggGet(detailUrl, detailParams, { force }), ...extraTasks])
  let augmentsJson = null
  let augmentMeta = null
  let balanceRow = null
  if (mode === 'aram_mayhem') {
    augmentsJson = extras[0] || null
    augmentMeta = extras[1] || null
    balanceRow = extras[2] && typeof extras[2].get === 'function' ? extras[2].get(championId) : null
  } else if (mode === 'aram') {
    balanceRow = extras[0] && typeof extras[0].get === 'function' ? extras[0].get(championId) : null
  }
  const detail = buildDetail({ mode, championId, json, augmentsJson, augmentMeta, balanceRow, listRow, position: pos, assets })
  detailCache.set(cacheKey, detail)
  return detail
}

// 预热：BP 进入选人/换英雄时提前拉榜单和当前英雄详情，打开 OP.GG 页签即可直接显示
export function prefetchOpgg(options = {}) {
  const mode = options.mode || 'ranked'
  const region = options.region || 'kr'
  const tier = options.tier || 'all'
  const version = options.version || ''
  const assets = options.assets || null
  const championId = Number(options.championId) || 0
  loadOpggList(mode, { region, tier, version })
    .then((rows) => {
      if (!championId) return null
      const row = arr(rows).find((item) => Number(item && item.id) === championId) || null
      const position = mode === 'ranked' && row && row.position ? row.position : 'all'
      return loadOpggDetail({ mode, championId, region, tier, version, position, listRow: row, assets })
    })
    .catch(() => {})
}

function Ico({ src, size = 24, title = '', className = '' }) {
  if (!src) return <span className={'og-ico-empty ' + className} style={{ width: size, height: size }} aria-hidden="true" />
  return <img className={'og-ico ' + className} src={src} width={size} height={size} alt="" title={title || undefined} loading="lazy" draggable={false} />
}

function itemIcon(assets, id, size = 24) {
  const entry = assets && assets.items ? assets.items[Number(id)] : null
  return <Ico key={id + '-' + size} src={entry ? entry.icon : null} size={size} title={(entry && entry.name) || `装备 ${id}`} />
}

function spellIcon(assets, id, size = 28) {
  const entry = assets && assets.spells ? assets.spells[Number(id)] : null
  return <Ico key={id + '-' + size} src={entry ? entry.icon : null} size={size} title={(entry && entry.name) || `技能 ${id}`} />
}

function perkIcon(assets, id, size = 18) {
  const entry = assets && assets.perks ? assets.perks[Number(id)] : null
  return <Ico key={id + '-' + size} src={entry ? entry.icon : null} size={size} title={(entry && entry.name) || `符文 ${id}`} />
}

function styleIcon(assets, id, size = 24) {
  const entry = assets && assets.perkStyles ? assets.perkStyles[Number(id)] : null
  return <Ico key={id + '-' + size} src={entry ? entry.icon : null} size={size} title={(entry && entry.name) || `系 ${id}`} />
}

function Check({ checked, onChange, children }) {
  return (
    <label className="og-check" onClick={(event) => event.stopPropagation()}>
      <input type="checkbox" checked={!!checked} onChange={(event) => onChange(event.target.checked)} />
      <span>{children}</span>
    </label>
  )
}

function TierBadge({ tier, size = '' }) {
  const t = Number(tier) || 0
  if (!t) return <span className={'og-tier' + size} aria-label="无梯队">—</span>
  return <span className={'og-tier t' + Math.max(1, Math.min(5, t)) + size}>T{t}</span>
}

const TIER_COLORS = ['#ff7300', '#0093ff', '#00bba3', '#ffb900', '#9aa4af', '#a88a67', '#552253']
const TIER_TEXT = ['OP', 'T1 级别', 'T2 级别', 'T3 级别', 'T4 级别', 'T5 级别', 'T6 级别']
const AUG_TIER_NAMES = ['S', 'A', 'B', 'C', 'D', 'E', 'F']
const AUG_TIER_CLASSES = ['s', 'a', 'b', 'c', 'd', 'e', 'f']
const AUG_RARITY_LABELS = Object.fromEntries(AUG_RARITIES)
const RARITY_TABS = ['all', 'kSilver', 'kGold', 'kPrismatic']

function tierColor(tier) {
  const t = Number(tier)
  return Number.isFinite(t) && t >= 0 && t < TIER_COLORS.length ? TIER_COLORS[t] : '#c9c9c9'
}

function tierTextOf(tier) {
  const t = Number(tier)
  if (!Number.isFinite(t) || t < 0 || t > 6) return '-'
  return TIER_TEXT[t]
}

function rateText(value) {
  if (value == null) return '—'
  const n = Number(value)
  if (!Number.isFinite(n)) return '—'
  return `${(n * 100).toFixed(2)}%`
}

function rowWinRate(row) {
  if (row && row.play != null && row.win != null) return row.win / (row.play || 1)
  return row ? row.winRate : null
}

function PickWin({ row }) {
  return (
    <>
      <div className="og-pick">
        <span className="og-pick-rate" title="登场率">{rateText(row.pickRate)}</span>
        <span className="og-pick-play" title="总场次">{playText(row.play)}</span>
      </div>
      <div className="og-winrate" title="胜率">{rateText(rowWinRate(row))}</div>
    </>
  )
}

function ApplyButton({ disabled, applying, onClick }) {
  return (
    <div className="og-btn-wrap">
      <button type="button" className="og-apply" disabled={!!disabled} onClick={onClick}>{applying ? '应用中' : '应用'}</button>
    </div>
  )
}

function ItemIcons({ assets, ids }) {
  return arr(ids).map((id, i) => (
    <Fragment key={id + '-' + i}>
      {i > 0 ? <span className="og-sep" aria-hidden="true">›</span> : null}
      {itemIcon(assets, id, 24)}
    </Fragment>
  ))
}

function SortIcon() {
  return (
    <svg className="og-sort-ico" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M5.5 2.5v11M5.5 2.5L3 5M5.5 2.5L8 5M10.5 13.5v-11M10.5 13.5L8 11M10.5 13.5L13 11" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function ChevronIcon() {
  return (
    <svg className="og-chev-ico" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M2.5 4.5L6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function KiwiAugments({ detail, assets, augRarity, setAugRarity, augSort, setAugSort, augAdvanced, setAugAdvanced, expanded, onToggleAll }) {
  const groups = useMemo(() => {
    if (!detail || !Array.isArray(detail.augments) || !detail.augments.length) return []
    const out = []
    for (const key of RARITY_TABS) {
      const rows = key === 'all' ? detail.augments : detail.augments.filter((a) => a.rarity === key)
      if (!rows.length) continue
      out.push({ key, label: AUG_RARITY_LABELS[key] || key, rows: sortAugments(rows, augSort) })
    }
    return out
  }, [detail, augSort])
  if (!groups.length) return null
  const active = groups.find((g) => g.key === augRarity) || groups[0]
  const visible = expanded ? active.rows : active.rows.slice(0, 16)
  return (
    <section className="og-card og-aug-widget">
      <div className="og-tabs-nav" role="tablist" aria-label="强化符文品质">
        {groups.map((g) => (
          <button key={g.key} type="button" role="tab" aria-selected={active.key === g.key} className={'og-tab' + (active.key === g.key ? ' is-on' : '')} onClick={() => setAugRarity(g.key)}>{g.label}</button>
        ))}
      </div>
      <div className="og-aug-tools">
        <Check checked={augAdvanced} onChange={setAugAdvanced}>显示进阶数据</Check>
        <Check checked={expanded} onChange={onToggleAll}>展示全部</Check>
        <label className="og-aug-sort">
          <SortIcon />
          <select value={augSort} onChange={(event) => setAugSort(event.target.value)} aria-label="强化符文排序">
            {AUG_SORTS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
          <ChevronIcon />
        </label>
      </div>
      <div className={'og-aug-grid' + (augAdvanced ? ' advanced' : '')}>
        {visible.map((a, index) => (
          <div key={a.id} className="og-aug-item">
            <span className="og-idx">#{index + 1}</span>
            <span className={'og-aug-tier ' + (AUG_TIER_CLASSES[a.tier] || 'd')}>{AUG_TIER_NAMES[a.tier] || ''}</span>
            <div className="og-aug-main">
              <Ico src={a.icon} size={24} title={a.name} className={'og-aug-icon ' + (a.rarity || '')} />
              <span className="og-aug-name">{a.name}</span>
            </div>
            {augAdvanced ? <span className="og-aug-chip">强度<b>{a.performance}</b></span> : null}
            {augAdvanced ? <span className="og-aug-chip">欢迎度<b>{a.popular}</b></span> : null}
          </div>
        ))}
      </div>
    </section>
  )
}

function ChampionDetail({ championId, mode, position, detailState, assets, act, applying, runApply, onPickChampion }) {
  const [augRarity, setAugRarity] = useState('all')
  const [augSort, setAugSort] = useState('default')
  const [augAdvanced, setAugAdvanced] = useState(false)
  const [showAll, setShowAll] = useState({})
  const [countersExpanded, setCountersExpanded] = useState(false)
  const [arenaAugTab, setArenaAugTab] = useState('')
  const toggleAll = (key) => setShowAll((prev) => ({ ...prev, [key]: !prev[key] }))
  const name = championNameOf(assets, championId) || `英雄 ${championId}`
  const detail = detailState.detail
  const summary = detail && detail.summary ? detail.summary : null
  const posLabel = mode === 'ranked' && position && position !== 'all' ? (POSITION_LABELS[position] || '') : ''

  const spells = detail ? detail.spells : []
  const runes = detail ? detail.runes : []
  const masteries = detail ? detail.skillMasteries : []
  const items = detail && detail.items ? detail.items : { starter: [], boots: [], prism: [], core: [], last: [] }
  const counters = detail ? detail.counters : []
  const allCounters = detail && Array.isArray(detail.allCounters) ? detail.allCounters : []
  const synergies = detail && Array.isArray(detail.synergies) ? detail.synergies : []
  const arenaGroups = detail && Array.isArray(detail.augmentGroups) ? detail.augmentGroups : []
  const arenaActive = arenaGroups.find((g) => g.rarity === arenaAugTab) || arenaGroups[0] || null

  const limit = (key, rows, n) => (showAll[key] ? rows : rows.slice(0, n))

  const applySpell = (spell, idx) => {
    const payload = applySpellParams(spell)
    if (!payload) return
    const names = arr(spell.ids).map((id) => (assets && assets.spells && assets.spells[Number(id)] ? assets.spells[Number(id)].name : id)).join(' + ')
    runApply('spell:' + idx, payload, `已应用召唤师技能：${names}`)
  }
  const applyRunes = (rune, idx) => {
    const payload = applyRuneParams(rune)
    if (!payload) return
    runApply('rune:' + idx, payload, '已应用符文配法')
  }
  const itemSetOptions = { mode, position }
  const applyItems = () => {
    const payload = buildItemSetPayload(detail, championId, name, itemSetOptions)
    if (!payload) return
    runApply('items', { type: 'champSelect:applyItemSet', championId, title: payload.title, blocks: payload.blocks }, '已导入当前装备方案')
  }

  const itemSetReady = !!(detail && buildItemSetPayload(detail, championId, name, itemSetOptions))

  const hasAny = !!(detail && (
    detail.augments.length || arenaGroups.length || synergies.length || runes.length || masteries.length
    || (mode === 'ranked' && counters.length) || items.starter.length || items.last.length
    || items.core.length || items.prism.length || items.boots.length
  ))

  const counterRows = countersExpanded ? allCounters : counters
  const pickChampion = (id) => { if (typeof onPickChampion === 'function') onPickChampion(Number(id) || 0) }

  return (
    <div className="og-detail">
      {summary ? (
        <div className="og-ch-sum">
          <span className="og-ch-icon" style={{ boxShadow: `0 0 0 2px ${tierColor(summary.tier)}` }}>
            <ChampIcon id={championId} size={null} />
          </span>
          <div className="og-ch-main">
            <div className="og-ch-name">{name}</div>
            <div className="og-ch-sub">
              <span className="og-ch-tier" style={{ color: tierColor(summary.tier) }}>{tierTextOf(summary.tier)}</span>
              {posLabel ? <span className="og-ch-pos">{posLabel}</span> : null}
            </div>
          </div>
          <div className="og-ch-stats">
            {summary.winRate ? <div className="og-ch-stat"><span>胜率</span><b>{rateText(summary.winRate)}</b></div> : null}
            {summary.pickRate ? <div className="og-ch-stat"><span>登场率</span><b>{rateText(summary.pickRate)}</b></div> : null}
            {summary.banRate ? <div className="og-ch-stat"><span>禁用率</span><b>{rateText(summary.banRate)}</b></div> : null}
          </div>
        </div>
      ) : null}

      {detailState.loading && !detail ? <div className="og-empty">正在读取 OP.GG 详情…</div> : null}
      {detailState.error ? <div className="og-empty is-error"><span>OP.GG 详情读取失败：{detailState.error}</span></div> : null}

      {detail ? (
        <>
          {mode === 'aram' && detail.balance.length ? (
            <section className="og-card">
              <div className="og-card-head"><span>平衡性调整</span></div>
              <div className="og-balance">
                {detail.balance.map((row) => (
                  <div key={row.key} className="og-bal-item">
                    <span className="og-bal-k">{row.label}</span>
                    <b className={'og-bal-v ' + (row.effect === 'buff' ? 'buff' : 'nerf')}>{row.text}</b>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {mode === 'ranked' && counters.length ? (
            <section className="og-card">
              <div className="og-card-head">
                <span>{countersExpanded ? '所有对位' : '劣势对位'}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={countersExpanded}
                  className={'og-switch' + (countersExpanded ? ' is-on' : '')}
                  onClick={() => setCountersExpanded((v) => !v)}
                >
                  <span className="og-switch-knob" aria-hidden="true" />
                  <span className="og-switch-text">{countersExpanded ? '所有' : '劣势'}</span>
                </button>
              </div>
              <div className="og-counters">
                {counterRows.map((c) => {
                  const wr = c.winRate != null ? c.winRate : (c.play ? c.win / c.play : null)
                  const good = wr != null && wr > 0.5
                  return (
                    <button key={c.championId} type="button" className="og-counter" title={`${championNameOf(assets, c.championId) || `英雄 ${c.championId}`} · 对位胜 ${c.win}/${c.play}`} onClick={() => pickChampion(c.championId)}>
                      <ChampIcon id={c.championId} size={32} />
                      <span className={'og-counter-wr ' + (countersExpanded ? (good ? 'good' : 'bad') : 'bad')} title="胜率">{rateText(wr)}</span>
                      <span className="og-counter-play" title="总场次">{playText(c.play)}</span>
                    </button>
                  )
                })}
                {!counterRows.length ? <div className="og-counters-empty">暂无数据</div> : null}
              </div>
            </section>
          ) : null}

          {mode === 'aram_mayhem' ? (
            <KiwiAugments
              detail={detail}
              assets={assets}
              augRarity={augRarity}
              setAugRarity={setAugRarity}
              augSort={augSort}
              setAugSort={setAugSort}
              augAdvanced={augAdvanced}
              setAugAdvanced={setAugAdvanced}
              expanded={!!showAll.augments}
              onToggleAll={() => toggleAll('augments')}
            />
          ) : null}

          {spells.length ? (
            <section className="og-card">
              <div className="og-card-head">
                <span>召唤师技能</span>
                <Check checked={!!showAll.spells} onChange={() => toggleAll('spells')}>展示全部</Check>
              </div>
              {limit('spells', spells, 2).map((row, index) => (
                <div key={index} className="og-line">
                  <span className="og-idx">#{index + 1}</span>
                  <span className="og-icons">{arr(row.ids).map((id) => spellIcon(assets, id, 28))}</span>
                  <div className="og-desc">
                    <PickWin row={row} />
                    <ApplyButton disabled={!act || applying === 'spell:' + index} applying={applying === 'spell:' + index} onClick={() => applySpell(row, index)} />
                  </div>
                </div>
              ))}
            </section>
          ) : null}

          {runes.length ? (
            <section className="og-card">
              <div className="og-card-head">
                <span>符文配法</span>
                <Check checked={!!showAll.runes} onChange={() => toggleAll('runes')}>展示全部</Check>
              </div>
              {limit('runes', runes, 2).map((row, index) => (
                <div key={index} className="og-line og-rune-row">
                  <span className="og-idx">#{index + 1}</span>
                  <div className="og-rune-main">
                    <div className="og-rune-line">
                      {styleIcon(assets, row.primaryStyleId, 24)}
                      {arr(row.primaryRuneIds).map((id) => perkIcon(assets, id, 18))}
                    </div>
                    <div className="og-rune-line">
                      {styleIcon(assets, row.subStyleId, 24)}
                      {arr(row.secondaryRuneIds).map((id) => perkIcon(assets, id, 18))}
                      <span className="og-rune-gap" aria-hidden="true" />
                      {arr(row.statShardIds).map((id) => perkIcon(assets, id, 18))}
                    </div>
                  </div>
                  <div className="og-desc">
                    <PickWin row={row} />
                    <ApplyButton disabled={!act || applying === 'rune:' + index} applying={applying === 'rune:' + index} onClick={() => applyRunes(row, index)} />
                  </div>
                </div>
              ))}
            </section>
          ) : null}

          {synergies.length ? (
            <section className="og-card">
              <div className="og-card-head">
                <span>搭配</span>
                <Check checked={!!showAll.synergies} onChange={() => toggleAll('synergies')}>展示全部</Check>
              </div>
              {limit('synergies', synergies, 4).map((s, index) => (
                <div key={s.championId} className="og-line">
                  <span className="og-idx og-syn-idx">#{index + 1}</span>
                  <button type="button" className="og-syn-main" onClick={() => pickChampion(s.championId)}>
                    <ChampIcon id={s.championId} size={24} />
                    <span>{championNameOf(assets, s.championId) || `英雄 ${s.championId}`}</span>
                  </button>
                  <div className="og-desc">
                    <div className="og-syn-val"><b>{s.avgPlace != null ? s.avgPlace.toFixed(2) : '—'}</b><span>平均排名</span></div>
                    <div className="og-syn-val"><b>{s.firstRate != null ? rateText(s.firstRate) : '—'}</b><span>第一</span></div>
                    <div className="og-syn-val"><b>{rateText(s.pickRate)}</b><span title="总场次">{playText(s.play)}</span></div>
                    <div className="og-syn-val"><b>{rateText(s.winRate)}</b><span>胜率</span></div>
                  </div>
                </div>
              ))}
            </section>
          ) : null}

          {arenaGroups.length && arenaActive ? (
            <section className="og-card">
              <div className="og-card-head og-tabs-head">
                <div className="og-tabs-nav" role="tablist" aria-label="强化符文品质">
                  {arenaGroups.map((g) => (
                    <button key={g.rarity} type="button" role="tab" aria-selected={arenaActive.rarity === g.rarity} className={'og-tab' + (arenaActive.rarity === g.rarity ? ' is-on' : '')} onClick={() => setArenaAugTab(g.rarity)}>{AUG_RARITY_LABELS[g.rarity] || g.rarity}</button>
                  ))}
                </div>
                <Check checked={!!showAll.arenaAug} onChange={() => toggleAll('arenaAug')}>展示全部</Check>
              </div>
              {limit('arenaAug', arenaActive.rows, 4).map((a, index) => (
                <div key={a.id} className="og-line">
                  <span className="og-idx og-arena-idx">#{index + 1}</span>
                  <div className="og-aug-main">
                    <Ico src={a.icon} size={24} title={a.name} className={'og-aug-icon ' + a.rarity} />
                    <span className="og-aug-name">{a.name}</span>
                  </div>
                  <div className="og-desc"><PickWin row={a} /></div>
                </div>
              ))}
            </section>
          ) : null}

          {masteries.length ? (
            <section className="og-card">
              <div className="og-card-head">
                <span>技能点法</span>
                {masteries.length > 2 ? <Check checked={!!showAll.skills} onChange={() => toggleAll('skills')}>展示全部</Check> : null}
              </div>
              {limit('skills', masteries, 2).map((row, index) => {
                const build = arr(row.builds)[0] || null
                const order = build ? build.order : []
                return (
                  <div key={index} className="og-skill-row">
                    <span className="og-idx og-skill-idx">#{index + 1}</span>
                    <div className="og-skill-main">
                      <div className="og-skill-prio">
                        {arr(row.ids).map((code, i) => (
                          <Fragment key={code + i}>
                            {i > 0 ? <span className="og-sep" aria-hidden="true">›</span> : null}
                            <span className={'og-skill-box ' + String(code).toLowerCase()}>{code}</span>
                          </Fragment>
                        ))}
                      </div>
                      {order.length ? (
                        <div className="og-skill-order">
                          {order.map((code, i) => (
                            <span key={i} className={'og-skill-box og-order-box ' + String(code).toLowerCase() + (/^[QWER]$/.test(String(code)) ? ' single' : '')}>{code}</span>
                          ))}
                        </div>
                      ) : null}
                    </div>
                    <div className="og-desc"><PickWin row={row} /></div>
                  </div>
                )
              })}
            </section>
          ) : null}

          {itemSetReady ? (
            <section className="og-card">
              <div className="og-card-head"><span>方案应用</span></div>
              <div className="og-set-apply">
                <span>导入当前装备方案</span>
                <ApplyButton disabled={!act || applying === 'items'} applying={applying === 'items'} onClick={applyItems} />
              </div>
            </section>
          ) : null}

          {items.starter.length ? (
            <section className="og-card">
              <div className="og-card-head">
                <span>初始装备</span>
                {items.starter.length > 4 ? <Check checked={!!showAll.starter} onChange={() => toggleAll('starter')}>展示全部</Check> : null}
              </div>
              {limit('starter', items.starter, 4).map((row, index) => (
                <div key={index} className="og-line">
                  <span className="og-idx">#{index + 1}</span>
                  <span className="og-icons"><ItemIcons assets={assets} ids={row.ids} /></span>
                  <div className="og-desc"><PickWin row={row} /></div>
                </div>
              ))}
            </section>
          ) : null}

          {items.boots.length ? (
            <section className="og-card">
              <div className="og-card-head">
                <span>鞋子</span>
                {items.boots.length > 4 ? <Check checked={!!showAll.boots} onChange={() => toggleAll('boots')}>展示全部</Check> : null}
              </div>
              <div className="og-item-grid">
                {limit('boots', items.boots, 4).map((row, index) => (
                  <div key={index} className="og-line">
                    <span className="og-idx">#{index + 1}</span>
                    <span className="og-icons"><ItemIcons assets={assets} ids={row.ids} /></span>
                    <div className="og-desc"><PickWin row={row} /></div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {items.prism.length ? (
            <section className="og-card">
              <div className="og-card-head">
                <span>棱彩阶装备</span>
                {items.prism.length > 4 ? <Check checked={!!showAll.prism} onChange={() => toggleAll('prism')}>展示全部</Check> : null}
              </div>
              <div className="og-item-grid">
                {limit('prism', items.prism, 4).map((row, index) => (
                  <div key={index} className="og-line">
                    <span className="og-idx">#{index + 1}</span>
                    <span className="og-icons"><ItemIcons assets={assets} ids={row.ids} /></span>
                    <div className="og-desc"><PickWin row={row} /></div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {items.core.length ? (
            <section className="og-card">
              <div className="og-card-head">
                <span>核心装备</span>
                {items.core.length > 4 ? <Check checked={!!showAll.core} onChange={() => toggleAll('core')}>展示全部</Check> : null}
              </div>
              {limit('core', items.core, 4).map((row, index) => (
                <div key={index} className="og-line">
                  <span className="og-idx">#{index + 1}</span>
                  <span className="og-icons"><ItemIcons assets={assets} ids={row.ids} /></span>
                  <div className="og-desc"><PickWin row={row} /></div>
                </div>
              ))}
            </section>
          ) : null}

          {items.last.length ? (
            <section className="og-card">
              <div className="og-card-head">
                <span>装备</span>
                {items.last.length > 8 ? <Check checked={!!showAll.last} onChange={() => toggleAll('last')}>展示全部</Check> : null}
              </div>
              <div className="og-item-grid">
                {limit('last', items.last, 8).map((row, index) => (
                  <div key={index} className="og-line">
                    <span className="og-idx">#{index + 1}</span>
                    <span className="og-icons"><ItemIcons assets={assets} ids={row.ids} /></span>
                    <div className="og-desc"><PickWin row={row} /></div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {!hasAny ? <div className="og-card og-card-empty">暂无数据</div> : null}
        </>
      ) : null}
    </div>
  )
}

export default function OpggTab({ assets, mode: modeProp = 'ranked', selectedChampionId = 0, focusChampionId = 0, focusNonce = 0, act = null }) {
  const [mode, setMode] = useState(modeProp)
  const [region, setRegion] = useState('kr')
  const [tier, setTier] = useState('all')
  const [position, setPosition] = useState('all')
  const [version, setVersion] = useState('')
  const [versions, setVersions] = useState([])
  const [query, setQuery] = useState('')
  const [listState, setListState] = useState({ loading: true, error: '', rows: [] })
  const [active, setActive] = useState(0)
  const [activePosition, setActivePosition] = useState('')
  const [detailState, setDetailState] = useState({ loading: false, error: '', detail: null })
  const [applying, setApplying] = useState('')
  const [reload, setReload] = useState(0)
  const [detailReload, setDetailReload] = useState(0)
  const requestRef = useRef(0)
  const detailSeqRef = useRef(0)

  useEffect(() => { setMode(modeProp) }, [modeProp])
  useEffect(() => { setActivePosition('') }, [mode])

  useEffect(() => {
    let alive = true
    fetchVersions().then((list) => { if (alive) setVersions(list) }).catch(() => {})
    return () => { alive = false }
  }, [])

  useEffect(() => {
    const seq = ++requestRef.current
    const force = reload > 0
    const cached = !force ? listCache.get(opggListKey(mode, { region, tier, version }) + '|' + position) : null
    if (cached) {
      setListState({ loading: false, error: '', rows: cached })
      return undefined
    }
    setListState({ loading: true, error: '', rows: [] })
    let alive = true
    loadOpggList(mode, { region, tier, position, version, force })
      .then((rows) => { if (alive && seq === requestRef.current) setListState({ loading: false, error: '', rows }) })
      .catch((err) => { if (alive && seq === requestRef.current) setListState({ loading: false, error: (err && err.message) || 'OP.GG 读取失败', rows: [] }) })
    return () => { alive = false }
  }, [mode, region, tier, position, version, reload])

  useEffect(() => {
    if (selectedChampionId > 0) setActive(Number(selectedChampionId))
  }, [selectedChampionId])

  // 点选人页玩家卡上的英雄头像：跳到该英雄的 OP.GG 详情（同一英雄重复点也重新定位）
  useEffect(() => {
    const id = Number(focusChampionId) || 0
    if (!focusNonce || !id) return
    setActive(id)
    setActivePosition('')
  }, [focusChampionId, focusNonce])

  const activeRow = useMemo(() => listState.rows.find((row) => row.id === active) || null, [listState.rows, active])

  useEffect(() => {
    if (!active) {
      setDetailState({ loading: false, error: '', detail: null })
      return undefined
    }
    // 等榜单就绪后再取详情：海克斯的梯队/排名来自榜单行，提前请求会缺字段
    if (listState.loading) return undefined
    const seq = ++detailSeqRef.current
    let alive = true
    const pos = mode === 'ranked' ? (activePosition || (activeRow && activeRow.position) || 'all') : ''
    const params = { mode, championId: active, region, tier, version, position: pos, listRow: activeRow }
    const cached = detailReload === 0 ? cachedOpggDetail(params) : null
    if (cached) {
      setDetailState({ loading: false, error: '', detail: cached })
      return undefined
    }
    setDetailState((prev) => ({
      loading: true,
      error: '',
      detail: prev.detail && prev.detail.championId === active && prev.detail.kind === mode ? prev.detail : null,
    }))
    loadOpggDetail({ ...params, assets, force: detailReload > 0 })
      .then((detail) => { if (alive && seq === detailSeqRef.current) setDetailState({ loading: false, error: '', detail }) })
      .catch((err) => { if (alive && seq === detailSeqRef.current) setDetailState({ loading: false, error: (err && err.message) || 'OP.GG 详情读取失败', detail: null }) })
    return () => { alive = false }
  }, [active, mode, region, tier, version, activePosition, activeRow, listState.loading, assets, detailReload])

  const warmRow = useCallback((row) => {
    if (!row || !row.id) return
    const position = mode === 'ranked' ? (row.position || 'all') : 'all'
    loadOpggDetail({ mode, championId: row.id, region, tier, version, position, listRow: row, assets }).catch(() => {})
  }, [mode, region, tier, version, assets])

  const openChampion = useCallback((row) => {
    setActive(row.id)
    setActivePosition(row.position || '')
  }, [])

  const pickChampionById = useCallback((id) => {
    const row = listState.rows.find((item) => Number(item.id) === Number(id))
    if (row) openChampion(row)
    else {
      setActive(Number(id) || 0)
      setActivePosition('')
    }
  }, [listState.rows, openChampion])

  const runApply = useCallback(async (key, payload, okText) => {
    if (typeof act !== 'function' || !payload) return
    setApplying(key)
    try {
      await act(payload, okText)
    } finally {
      setApplying('')
    }
  }, [act])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const rows = listState.rows
    if (!q) return rows.slice(0, 200)
    return rows.filter((row) => {
      const name = championNameOf(assets, row.id) || ''
      return name.toLowerCase().includes(q) || String(row.id).includes(q)
    }).slice(0, 200)
  }, [listState.rows, query, assets])

  const showPosition = mode === 'ranked'
  const showTier = mode !== 'aram_mayhem'
  const showVersion = mode !== 'aram_mayhem'

  return (
    <div className="og-wrap">
      <div className="og-left">
        <div className="og-bar">
          <div className="og-modes" role="tablist" aria-label="OP.GG 模式">
            {OPGG_MODES.map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={mode === key} className={'og-mode' + (mode === key ? ' is-on' : '')} onClick={() => setMode(key)}>{label}</button>
            ))}
          </div>
          <button type="button" className="og-refresh" title="刷新 OP.GG 数据" onClick={() => { listCache.clear(); detailCache.clear(); setReload((n) => n + 1); setDetailReload((n) => n + 1) }}>刷新</button>
        </div>
        <div className="og-filters">
          <select className="og-select" aria-label="地区" value={region} onChange={(event) => setRegion(event.target.value)}>
            {OPGG_REGIONS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
          {showTier ? (
            <select className="og-select" aria-label="段位" value={tier} onChange={(event) => setTier(event.target.value)}>
              {OPGG_TIERS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          ) : null}
          {showPosition ? (
            <select className="og-select" aria-label="位置" value={position} onChange={(event) => setPosition(event.target.value)}>
              {OPGG_POSITIONS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          ) : null}
          {showVersion ? (
            <select className="og-select" aria-label="版本" value={version} onChange={(event) => setVersion(event.target.value)}>
              <option value="">最新版本</option>
              {versions.map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          ) : null}
          <label className="og-search">
            <IconSearch size={13} />
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索英雄" aria-label="搜索英雄" />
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
              className={'og-row' + (mode === 'aram_mayhem' ? ' mayhem' : '') + (Number(active) === row.id ? ' is-on' : '')}
              onClick={() => openChampion(row)}
              onMouseEnter={() => warmRow(row)}
              onFocus={() => warmRow(row)}
            >
              <TierBadge tier={row.tier} />
              <ChampIcon id={row.id} size={28} />
              <span className="og-row-name">{championNameOf(assets, row.id) || `英雄 ${row.id}`}</span>
              {mode === 'aram_mayhem' ? (
                <span className="og-row-stat" title="排名">{row.rank ? `#${row.rank}` : '—'}</span>
              ) : (
                <>
                  <span className="og-row-stat" title="胜率">{pct(row.winRate)}</span>
                  <span className="og-row-stat dim" title="登场率">{pct(row.pickRate)}</span>
                </>
              )}
            </button>
          ))}
        </div>
      </div>
      <div className="og-right">
        {active ? (
          <ChampionDetail
            key={active + ':' + mode}
            championId={active}
            mode={mode}
            position={activePosition || (activeRow && activeRow.position) || 'all'}
            detailState={detailState}
            assets={assets}
            act={act}
            applying={applying}
            runApply={runApply}
            onPickChampion={pickChampionById}
          />
        ) : (
          <div className="og-empty">点左侧任意英雄查看 OP.GG 详情</div>
        )}
      </div>
    </div>
  )
}
