// 选人页签「OP.GG」：功能对齐 League Akari 的 OP.GG 页面（榜单 + 英雄详情 + 强化符文 + 平衡性调整 + 出装/符文/技能应用）。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
  pctText,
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

function Ico({ src, size = 22, title = '' }) {
  if (!src) return <span className="og-ico-empty" style={{ width: size, height: size }} aria-hidden="true" />
  return <img className="og-ico" src={src} width={size} height={size} alt="" title={title || undefined} loading="lazy" draggable={false} />
}

function itemIcon(assets, id, size = 24) {
  const entry = assets && assets.items ? assets.items[Number(id)] : null
  return <Ico key={id + '-' + size} src={entry ? entry.icon : null} size={size} title={(entry && entry.name) || `装备 ${id}`} />
}

function spellIcon(assets, id, size = 24) {
  const entry = assets && assets.spells ? assets.spells[Number(id)] : null
  return <Ico key={id + '-' + size} src={entry ? entry.icon : null} size={size} title={(entry && entry.name) || `技能 ${id}`} />
}

function perkIcon(assets, id, size = 18) {
  const entry = assets && assets.perks ? assets.perks[Number(id)] : null
  return <Ico key={id + '-' + size} src={entry ? entry.icon : null} size={size} title={(entry && entry.name) || `符文 ${id}`} />
}

function styleIcon(assets, id, size = 22) {
  const entry = assets && assets.perkStyles ? assets.perkStyles[Number(id)] : null
  return <Ico key={id + '-' + size} src={entry ? entry.icon : null} size={size} title={(entry && entry.name) || `系 ${id}`} />
}

function ShowAll({ checked, onChange }) {
  return (
    <label className="og-check" onClick={(event) => event.stopPropagation()}>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      展示全部
    </label>
  )
}

function TierBadge({ tier, size = '' }) {
  const t = Number(tier) || 0
  if (!t) return <span className={'og-tier' + size} aria-label="无梯队">—</span>
  return <span className={'og-tier t' + Math.max(1, Math.min(5, t)) + size}>T{t}</span>
}

function GradeBadge({ grade }) {
  if (!grade) return <span className="og-grade none" aria-hidden="true">·</span>
  return <span className={'og-grade g-' + grade.toLowerCase()}>{grade}</span>
}

function BuildStats({ row, apply, onApply, applyKey, applying, applyLabel }) {
  return (
    <>
      <b className="og-stat" title="出场率">{pct(row.pickRate)}</b>
      <span className="og-sub" title="场次">{playText(row.play)}</span>
      <b className={'og-stat ' + (row.winRate != null && row.winRate >= 0.5 ? 'wr-pos' : '')} title="胜率">{pct(row.winRate)}</b>
      {onApply ? (
        <button
          type="button"
          className="og-apply"
          disabled={!apply || applying === applyKey}
          title={applyLabel || '应用到客户端'}
          onClick={() => onApply()}
        >{applying === applyKey ? '应用中' : '应用'}</button>
      ) : null}
    </>
  )
}

function ChampionDetail({ championId, mode, position, detailState, assets, act, applying, runApply }) {
  const [augRarity, setAugRarity] = useState('all')
  const [augSort, setAugSort] = useState('default')
  const [augAdvanced, setAugAdvanced] = useState(false)
  const [showAll, setShowAll] = useState({})
  const toggleAll = (key) => setShowAll((prev) => ({ ...prev, [key]: !prev[key] }))
  const name = championNameOf(assets, championId) || `英雄 ${championId}`
  const detail = detailState.detail
  const summary = detail && detail.summary ? detail.summary : null
  const modeLabel = MODE_LABELS[mode] || mode
  const posLabel = mode === 'ranked' && position && position !== 'all' ? ` · ${POSITION_LABELS[position] || position}` : ''

  const augRows = useMemo(() => {
    if (!detail || !Array.isArray(detail.augments)) return []
    const filtered = augRarity === 'all' ? detail.augments : detail.augments.filter((a) => a.rarity === augRarity)
    return sortAugments(filtered, augSort)
  }, [detail, augRarity, augSort])

  const augVisible = showAll.augments ? augRows : augRows.slice(0, 16)

  const spells = detail ? detail.spells : []
  const runes = detail ? detail.runes : []
  const masteries = detail ? detail.skillMasteries : []
  const items = detail && detail.items ? detail.items : { starter: [], boots: [], core: [], last: [] }
  const counters = detail ? detail.counters : []
  const itemBuilds = detail && detail.itemBuilds ? detail.itemBuilds : { single: [], combined: [] }

  const limit = (key, rows, n = 4) => (showAll[key] ? rows : rows.slice(0, n))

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
  const applyItems = () => {
    const payload = buildItemSetPayload(detail, championId, name)
    if (!payload) return
    runApply('items', { type: 'champSelect:applyItemSet', championId, title: payload.title, blocks: payload.blocks }, '已导入当前装备方案')
  }

  const itemSetReady = !!(detail && buildItemSetPayload(detail, championId, name))

  return (
    <div className="og-detail">
      <div className="og-detail-head">
        <ChampIcon id={championId} size={40} />
        <div className="og-detail-name">
          <b>{name}</b>
          <span>{modeLabel}{posLabel}</span>
        </div>
        {summary ? <TierBadge tier={summary.tier} size=" big" /> : null}
        <button type="button" className="og-close" onClick={() => {}} aria-label="关闭英雄详情" style={{ display: 'none' }}>×</button>
      </div>

      {detailState.loading && !detail ? <div className="og-empty">正在读取 OP.GG 详情…</div> : null}
      {detailState.error ? <div className="og-empty is-error"><span>OP.GG 详情读取失败：{detailState.error}</span></div> : null}

      {detail ? (
        <>
          {summary ? (
            <div className="og-head-stats">
              <div><b>{pct(summary.winRate)}</b><span>胜率</span></div>
              <div><b>{pct(summary.pickRate)}</b><span>登场率</span></div>
              {summary.banRate != null ? <div><b>{pct(summary.banRate)}</b><span>禁用率</span></div> : null}
              <div><b>{summary.play ? Number(summary.play).toLocaleString('zh-CN') : '—'}</b><span>场次</span></div>
              {summary.rank ? <div><b>#{summary.rank}</b><span>排名</span></div> : null}
            </div>
          ) : null}

          {detail.balance.length ? (
            <div className="og-sec">
              <div className="og-sec-head"><b>平衡性调整</b></div>
              <div className="og-balance">
                {detail.balance.map((row) => (
                  <div key={row.key} className={'og-bal-row ' + row.effect}>
                    <span>{row.label}</span>
                    <b>{row.text}</b>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {mode === 'aram_mayhem' ? (
            <div className="og-sec">
              <div className="og-sec-head">
                <b>强化符文</b>
                <div className="og-aug-tabs" role="tablist" aria-label="强化符文品质">
                  {AUG_RARITIES.map(([key, label]) => (
                    <button key={key} type="button" role="tab" aria-selected={augRarity === key} className={'og-aug-tab' + (augRarity === key ? ' is-on' : '')} onClick={() => setAugRarity(key)}>{label}</button>
                  ))}
                </div>
              </div>
              <div className="og-aug-tools">
                <label className="og-check">
                  <input type="checkbox" checked={augAdvanced} onChange={(event) => setAugAdvanced(event.target.checked)} />
                  显示进阶数据
                </label>
                <ShowAll checked={!!showAll.augments} onChange={() => toggleAll('augments')} />
                <select className="og-mini-select" aria-label="强化符文排序" value={augSort} onChange={(event) => setAugSort(event.target.value)}>
                  {AUG_SORTS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
              </div>
              {augVisible.length ? (
                <div className="og-aug-grid">
                  {augVisible.map((a, index) => (
                    <div key={a.id} className="og-aug-row" title={a.name}>
                      <span className="og-aug-idx">#{index + 1}</span>
                      <GradeBadge grade={a.grade} />
                      <Ico src={a.icon} size={26} title={a.name} />
                      <span className="og-aug-name">{a.name}</span>
                      {augAdvanced ? <span className="og-aug-meta">强度 {a.performance.toFixed(2)} · 热门 {a.popular.toFixed(2)}%</span> : null}
                    </div>
                  ))}
                </div>
              ) : <div className="og-empty">OP.GG 暂无这个英雄的强化符文数据</div>}
            </div>
          ) : null}

          {spells.length ? (
            <div className="og-sec">
              <div className="og-sec-head"><b>召唤师技能</b><ShowAll checked={!!showAll.spells} onChange={() => toggleAll('spells')} /></div>
              <div className="og-rows">
                {limit('spells', spells).map((row, index) => (
                  <div key={index} className="og-build-row">
                    <span className="og-idx">#{index + 1}</span>
                    <span className="og-build-icons">{arr(row.ids).map((id) => spellIcon(assets, id, 24))}</span>
                    <BuildStats row={row} apply={act} applying={applying} applyKey={'spell:' + index} onApply={act ? () => applySpell(row, index) : null} applyLabel="设置召唤师技能" />
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {runes.length ? (
            <div className="og-sec">
              <div className="og-sec-head"><b>符文配法</b><ShowAll checked={!!showAll.runes} onChange={() => toggleAll('runes')} /></div>
              <div className="og-rows">
                {limit('runes', runes).map((row, index) => (
                  <div key={index} className="og-build-row rune">
                    <span className="og-idx">#{index + 1}</span>
                    <span className="og-rune-lines">
                      <span className="og-rune-line">{styleIcon(assets, row.primaryStyleId, 22)}{arr(row.primaryRuneIds).map((id) => perkIcon(assets, id, 18))}</span>
                      <span className="og-rune-line">{styleIcon(assets, row.subStyleId, 18)}{arr(row.secondaryRuneIds).map((id) => perkIcon(assets, id, 16))}{arr(row.statShardIds).map((id) => perkIcon(assets, id, 14))}</span>
                    </span>
                    <BuildStats row={row} apply={act} applying={applying} applyKey={'rune:' + index} onApply={act ? () => applyRunes(row, index) : null} applyLabel="写入并套用符文页" />
                  </div>
                ))}
              </div>
              <div className="og-sec-note">应用时会创建或替换客户端符文页。</div>
            </div>
          ) : null}

          {masteries.length ? (
            <div className="og-sec">
              <div className="og-sec-head"><b>技能点法</b><ShowAll checked={!!showAll.skills} onChange={() => toggleAll('skills')} /></div>
              <div className="og-rows">
                {limit('skills', masteries, 3).map((row, index) => {
                  const build = arr(row.builds)[0] || null
                  const order = build ? build.order : []
                  const statsRow = build ? { ...row, pickRate: build.pickRate != null ? build.pickRate : row.pickRate, play: build.play || row.play, winRate: build.winRate != null ? build.winRate : row.winRate } : row
                  return (
                    <div key={index} className="og-skill-row2">
                      <div className="og-build-row">
                        <span className="og-idx">#{index + 1}</span>
                        <span className="og-skill-prio">{arr(row.ids).map((code, i) => <span key={code + i}>{i ? ' > ' : ''}<b className={'og-skill-code q' + code.toLowerCase()}>{code}</b></span>)}</span>
                        <BuildStats row={statsRow} apply={null} applying={applying} />
                      </div>
                      {order.length ? (
                        <div className="og-skill-order">
                          {order.map((code, i) => <span key={i} className={'og-skill og-skill-' + String(code).toLowerCase()}>{code}</span>)}
                        </div>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            </div>
          ) : null}

          {itemSetReady ? (
            <div className="og-sec">
              <div className="og-sec-head"><b>方案应用</b></div>
              <div className="og-set-apply">
                <span>导入当前装备方案</span>
                <button type="button" className="og-apply" disabled={!act || applying === 'items'} onClick={applyItems}>{applying === 'items' ? '应用中' : '应用'}</button>
              </div>
            </div>
          ) : null}

          {items.starter.length ? (
            <div className="og-sec">
              <div className="og-sec-head"><b>初始装备</b><ShowAll checked={!!showAll.starter} onChange={() => toggleAll('starter')} /></div>
              <div className="og-rows">
                {limit('starter', items.starter).map((row, index) => (
                  <div key={index} className="og-item-row">
                    <span className="og-idx">#{index + 1}</span>
                    <span className="og-build-icons">{arr(row.ids).map((id) => itemIcon(assets, id, 24))}</span>
                    <b className="og-stat" title="出场率">{pct(row.pickRate)}</b>
                    <span className="og-sub" title="场次">{playText(row.play)}</span>
                    <b className={'og-stat ' + (row.winRate != null && row.winRate >= 0.5 ? 'wr-pos' : '')} title="胜率">{pct(row.winRate)}</b>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {items.boots.length ? (
            <div className="og-sec">
              <div className="og-sec-head"><b>鞋子</b><ShowAll checked={!!showAll.boots} onChange={() => toggleAll('boots')} /></div>
              <div className="og-item-grid two">
                {limit('boots', items.boots).map((row, index) => (
                  <div key={index} className="og-item-row two">
                    <span className="og-idx">#{index + 1}</span>
                    <span className="og-build-icons">{arr(row.ids).map((id) => itemIcon(assets, id, 22))}</span>
                    <span className="og-item-meta"><b title="出场率">{pct(row.pickRate)}</b><em title="场次">{playText(row.play)}</em></span>
                    <b className={'og-stat ' + (row.winRate != null && row.winRate >= 0.5 ? 'wr-pos' : '')} title="胜率">{pct(row.winRate)}</b>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {items.core.length ? (
            <div className="og-sec">
              <div className="og-sec-head"><b>核心装备</b><ShowAll checked={!!showAll.core} onChange={() => toggleAll('core')} /></div>
              <div className="og-rows">
                {limit('core', items.core).map((row, index) => (
                  <div key={index} className="og-item-row">
                    <span className="og-idx">#{index + 1}</span>
                    <span className="og-build-icons">{arr(row.ids).map((id) => itemIcon(assets, id, 24))}</span>
                    <b className="og-stat" title="出场率">{pct(row.pickRate)}</b>
                    <span className="og-sub" title="场次">{playText(row.play)}</span>
                    <b className={'og-stat ' + (row.winRate != null && row.winRate >= 0.5 ? 'wr-pos' : '')} title="胜率">{pct(row.winRate)}</b>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {items.last.length ? (
            <div className="og-sec">
              <div className="og-sec-head"><b>装备</b><ShowAll checked={!!showAll.last} onChange={() => toggleAll('last')} /></div>
              <div className="og-item-grid two">
                {limit('last', items.last).map((row, index) => (
                  <div key={index} className="og-item-row two">
                    <span className="og-idx">#{index + 1}</span>
                    <span className="og-build-icons">{arr(row.ids).map((id) => itemIcon(assets, id, 22))}</span>
                    <span className="og-item-meta"><b title="出场率">{pct(row.pickRate)}</b><em title="场次">{playText(row.play)}</em></span>
                    <b className={'og-stat ' + (row.winRate != null && row.winRate >= 0.5 ? 'wr-pos' : '')} title="胜率">{pct(row.winRate)}</b>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {counters.length ? (
            <div className="og-sec">
              <div className="og-sec-head"><b>对位数据</b><ShowAll checked={!!showAll.counters} onChange={() => toggleAll('counters')} /></div>
              <div className="og-counter-grid">
                {limit('counters', counters, 8).map((row) => (
                  <div key={row.championId} className="og-counter-row" title={`${championNameOf(assets, row.championId)} · 对位胜 ${row.win}/${row.play}`}>
                    <ChampIcon id={row.championId} size={22} />
                    <span className="og-counter-name">{championNameOf(assets, row.championId) || `英雄 ${row.championId}`}</span>
                    <b className={'og-stat ' + (row.winRate != null && row.winRate >= 0.5 ? 'wr-pos' : '')}>{pct(row.winRate)}</b>
                    <span className="og-sub">{playText(row.play)}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {itemBuilds.single.length || itemBuilds.combined.length ? (
            <div className="og-sec">
              <div className="og-sec-head"><b>按顺序出装</b></div>
              <div className="og-prog">
                {itemBuilds.single.slice(0, 4).map((stage) => (
                  <div key={'s' + stage.order} className="og-prog-row">
                    <span className="og-idx">单件 {stage.order}</span>
                    <span className="og-prog-builds">
                      {stage.builds.slice(0, 3).map((build, i) => (
                        <span key={i} className="og-prog-build" title={`出场率 ${pct(build.pickRate)} · 胜率 ${pct(build.winRate)}`}>
                          {arr(build.ids).map((id) => itemIcon(assets, id, 20))}
                        </span>
                      ))}
                    </span>
                  </div>
                ))}
                {itemBuilds.combined.slice(0, 4).map((stage) => (
                  <div key={'c' + stage.order} className="og-prog-row">
                    <span className="og-idx">组合 {stage.order}</span>
                    <span className="og-prog-builds">
                      {stage.builds.slice(0, 3).map((build, i) => (
                        <span key={i} className="og-prog-build" title={`出场率 ${pct(build.pickRate)} · 胜率 ${pct(build.winRate)}`}>
                          {arr(build.ids).map((id) => itemIcon(assets, id, 20))}
                        </span>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {!detail.balance.length && !detail.augments.length && !spells.length && !runes.length && !masteries.length && !items.starter.length && !items.boots.length && !items.core.length && !items.last.length && !counters.length ? (
            <div className="og-empty">OP.GG 暂无这个英雄的详细数据</div>
          ) : null}
        </>
      ) : null}
    </div>
  )
}

export default function OpggTab({ assets, mode: modeProp = 'ranked', selectedChampionId = 0, act = null }) {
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
          />
        ) : (
          <div className="og-empty">点左侧任意英雄查看 OP.GG 详情</div>
        )}
      </div>
    </div>
  )
}
