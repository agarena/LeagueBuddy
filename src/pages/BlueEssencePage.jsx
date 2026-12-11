import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import BlueEssenceCard from '../components/BlueEssenceCard.jsx'
import BlueEssenceSkinCard from '../components/BlueEssenceSkinCard.jsx'
import BlueEssenceFilterPanel from '../components/BlueEssenceFilterPanel.jsx'
import LoadingState from '../components/LoadingState.jsx'
import { IconSearch } from '../components/Icon.jsx'
import { ROLE_ORDER } from '../lib.js'
import { buildChampInfoMap, buildChromaMap } from '../lib/skinCardData.js'
import { buildCtxMap, scoreOf } from '../lib/score.js'
import {
  buildBlueEssenceCategories,
  buildBlueEssenceChromaCards,
  buildBlueEssencePriceOptions,
  buildBlueEssenceSkinItems,
  calculateSelection,
  filterBlueEssenceView,
  formatBlueEssence,
} from '../lib/blueEssence.js'

const EMPTY_FILTERS = { category: 'all', search: '', championId: '', owned: 'no', baseSkin: 'all', price: 'all' }
const PROGRESS_LABELS = { checking: '校验中', buying: '购买中', sent: '成功', skipped: '已拥有', failed: '失败', done: '完成' }
const PAGE_SIZE = 120
const SORT_OPTIONS = [
  ['score', '推荐值'],
  ['year', '时间'],
  ['rarity', '品质'],
  ['champion', '英雄（定位）'],
  ['champion_mastery', '英雄（成就）'],
  ['series', '系列'],
]

function makeSortMeta(skinId, championId, ctx) {
  const meta = ctx.skinMetaById[skinId] || null
  const cid = meta?.championId ?? championId ?? null
  const ci = cid != null ? ctx.champInfoMap[cid] : null
  const cm = ctx.chromaMap[skinId] || null
  const role = String(meta?.roles?.[0] || '').toLowerCase()
  const roleIndex = ROLE_ORDER.indexOf(role)
  let sortScore = 0
  try {
    sortScore = scoreOf(
      {
        ...(meta || {}),
        id: skinId,
        price: { originalRp: meta?.originalRp || 0 },
        rarity: meta?.rarity || '',
        legacy: !!meta?.legacy,
        releaseLabel: meta?.releaseLabel || null,
        releaseAt: meta?.releaseAt || 0,
      },
      {
        ownedByRarity: (cid != null && ctx.ctxMap.byRarity[cid]) || {},
        chromaOwned: cm?.chromaOwned || 0,
        prestigeOwned: cm?.prestigeOwned || 0,
        champSkinOwned: ci?.skinOwned || 0,
        masteryLevel: ci?.masteryLevel || 0,
      }
    ).total
  } catch {
    sortScore = 0
  }
  return {
    sortScore,
    sortRelease: meta?.releaseAt || 0,
    sortRarity: meta?.rarityRank || 0,
    sortRole: roleIndex >= 0 ? roleIndex : 99,
    sortMastery: ci?.masteryLevel || 0,
    sortSeries: (meta?.lines && meta.lines[0]) || '',
    sortChampion: meta?.championName || '',
  }
}

function SectionHead({ title, count }) {
  return (
    <div className="group-h1">
      <span className="h1-title">{title}</span>
      <span className="h1-count">{count}</span>
    </div>
  )
}

function ShowMore({ remaining, onMore }) {
  if (remaining <= 0) return null
  return (
    <div className="be-more">
      <button className="btn" onClick={onMore}>再显示 {Math.min(PAGE_SIZE, remaining)} 件（还有 {remaining}）</button>
    </div>
  )
}

function CartList({ items, total, onRemove }) {
  return (
    <>
      {items.map((entry) => (
        <div key={entry.key} className="be-cart-row">
          <span className="dim">{entry.categoryLabel}</span>
          <span className="be-cart-name" title={entry.name}>{entry.name}</span>
          <span className="be-cart-price">{formatBlueEssence(entry.price)}</span>
          <button className="btn" onClick={() => onRemove(entry.key)}>移除</button>
        </div>
      ))}
      <div className="be-cart-total">
        <b>合计</b>
        <span className="spacer" />
        <b>{formatBlueEssence(total)}</b>
      </div>
    </>
  )
}

export default function BlueEssencePage({ visible = true, api, collection, usage, stats }) {
  const client = api || window.lol
  const [items, setItems] = useState([])
  const [balance, setBalance] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [sort, setSort] = useState('year')
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [selected, setSelected] = useState(() => new Set())
  const [openChromaKey, setOpenChromaKey] = useState(null)
  const [cartOpen, setCartOpen] = useState(false)
  const [bottomCartOpen, setBottomCartOpen] = useState(false)
  const [confirm, setConfirm] = useState(null)
  const [purchasing, setPurchasing] = useState(false)
  const [progress, setProgress] = useState(null)
  const [results, setResults] = useState([])
  const mounted = useRef(true)

  const refresh = useCallback(async () => {
    if (!client?.beCatalog) return
    setLoading(true)
    setError('')
    try {
      const response = await client.beCatalog({ force: true })
      if (!response?.ok) throw new Error(response?.error || '读取蓝色精粹商品失败')
      if (!mounted.current) return
      const nextItems = response.data.items || []
      setItems(nextItems)
      setBalance(response.data.balance || 0)
      setSelected((current) => new Set([...current].filter((key) => nextItems.some((item) => item.key === key))))
    } catch (event) {
      if (mounted.current) setError(event.message || String(event))
    } finally {
      if (mounted.current) setLoading(false)
    }
  }, [client])

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    if (visible) refresh()
  }, [visible, refresh])

  useEffect(() => {
    setLimit(PAGE_SIZE)
    setOpenChromaKey(null)
  }, [filters, sort])

  useEffect(() => {
    const off = client?.onBePurchaseProgress?.((event) => {
      setProgress(event)
      if (event?.status === 'sent' || event?.status === 'skipped' || event?.status === 'failed') {
        setResults((current) => [...current.filter((row) => row.index !== event.index), event])
      }
      if (event?.status === 'done' || event?.status === 'failed') {
        setPurchasing(false)
        refresh()
      }
    })
    return () => off?.()
  }, [client, refresh])

  const champions = useMemo(() => {
    const map = new Map()
    for (const item of items) {
      if (item.championId != null && !map.has(item.championId)) map.set(item.championId, { id: item.championId, name: item.championName || `英雄 ${item.championId}` })
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
  }, [items])

  const champInfoMap = useMemo(() => buildChampInfoMap(collection, usage, stats), [collection, usage, stats])
  const chromaMap = useMemo(() => buildChromaMap(collection), [collection])
  const ctxMap = useMemo(() => buildCtxMap(collection, usage, stats), [collection, usage, stats])
  const skinMetaById = useMemo(() => {
    const map = {}
    for (const champion of (collection && collection.champions) || []) {
      for (const skin of champion.skins || []) {
        map[skin.id] = { ...skin, championId: champion.id, championName: champion.name, roles: champion.roles || [] }
      }
    }
    return map
  }, [collection])
  const sortCtx = useMemo(
    () => ({ skinMetaById, champInfoMap, chromaMap, ctxMap }),
    [skinMetaById, champInfoMap, chromaMap, ctxMap]
  )

  const skinItems = useMemo(
    () => buildBlueEssenceSkinItems(items).map((item) => ({ ...item, ...makeSortMeta(item.skinId, item.championId, sortCtx) })),
    [items, sortCtx]
  )
  const chromaCards = useMemo(
    () => buildBlueEssenceChromaCards(items).map((card) => ({ ...card, ...makeSortMeta(card.skinId, card.championId, sortCtx) })),
    [items, sortCtx]
  )
  const prices = useMemo(
    () => buildBlueEssencePriceOptions(items, skinItems, chromaCards, filters),
    [items, skinItems, chromaCards, filters]
  )

  useEffect(() => {
    if (filters.price && filters.price !== 'all' && !prices.some((option) => option.value === filters.price)) {
      setFilters((current) => ({ ...current, price: 'all' }))
    }
  }, [prices, filters.price])

  const categories = useMemo(() => buildBlueEssenceCategories(items, skinItems, chromaCards), [items, skinItems, chromaCards])
  const view = useMemo(() => filterBlueEssenceView(items, skinItems, chromaCards, { ...filters, sort }), [items, skinItems, chromaCards, filters, sort])
  const totalCount = view.skins.length + view.chromas.length + view.others.length
  const selection = useMemo(() => calculateSelection(items, selected, balance), [items, selected, balance])

  const shownSkins = view.skins.slice(0, limit)
  const shownChromas = view.chromas.slice(0, limit)
  const shownOthers = view.others.slice(0, limit)

  if (loading && !items.length) {
    return <LoadingState title="正在读取蓝色精粹商品" hint="首次加载需要 1~2 秒，之后会缓存，切页不再等待" />
  }

  function toggle(key) {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function toggleAll() {
    const keys = []
    for (const entry of view.skins) if (!entry.owned) keys.push(entry.key)
    for (const card of view.chromas) for (const chroma of card.chromas) if (!chroma.owned) keys.push(chroma.key)
    for (const entry of view.others) if (!entry.owned) keys.push(entry.key)
    const allSelected = keys.length > 0 && keys.every((key) => selected.has(key))
    setSelected((current) => {
      const next = new Set(current)
      for (const key of keys) {
        if (allSelected) next.delete(key)
        else next.add(key)
      }
      return next
    })
  }

  async function openConfirm() {
    if (!selection.count) return
    setError('')
    try {
      const response = await client.bePurchasePreview(selection.items)
      if (!response?.ok) throw new Error(response?.error || '购买前校验失败')
      setConfirm(response.data)
    } catch (event) {
      setError(event.message || String(event))
    }
  }

  async function startPurchase() {
    if (!confirm?.affordable || purchasing) return
    setPurchasing(true)
    setResults([])
    setProgress({ status: 'checking', index: 0, total: selection.count })
    try {
      const response = await client.bePurchaseStart(selection.items)
      if (!response?.ok) throw new Error(response?.error || '购买失败')
      if (!response.data?.ok) {
        setResults(response.data?.results || [])
        setError(response.data?.error || '购买已停止')
      }
      setSelected(new Set())
      setConfirm(null)
      setCartOpen(false)
      setBottomCartOpen(false)
    } catch (event) {
      setError(event.message || String(event))
    } finally {
      setPurchasing(false)
      refresh()
    }
  }

  async function stopPurchase() {
    await client?.bePurchaseStop?.()
  }

  return (
    <div className="store-layout">
      <BlueEssenceFilterPanel items={items} categories={categories} priceOptions={prices} filters={filters} onChange={setFilters} champions={champions} />

      <div className="store-main">
        <div className="store-head">
          <span className="small dim">
            {loading ? '读取中…' : `共 ${totalCount} 件 · 余额 ${formatBlueEssence(balance)} 蓝色精粹`}
          </span>
          <div className="spacer" />
          <div className="be-cart">
            <button className={'btn be-cart-btn' + (selection.count ? ' has-items' : '')} onClick={() => { setBottomCartOpen(false); setCartOpen((value) => !value) }} disabled={!selection.count}>
              购物车 {selection.count}
            </button>
            {cartOpen && selection.count ? (
              <>
                <div className="be-cart-backdrop" onClick={() => setCartOpen(false)} />
                <div className="be-cart-panel card">
                  <CartList items={selection.items} total={selection.total} onRemove={toggle} />
                </div>
              </>
            ) : null}
          </div>
          <button className="btn" onClick={refresh} disabled={loading || purchasing}>刷新</button>
          <label className="row small dim" style={{ gap: 6 }}>
            排序
            <select className="select" style={{ width: 132 }} value={sort} onChange={(event) => setSort(event.target.value)}>
              {SORT_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <button className="btn" onClick={toggleAll} disabled={purchasing}>全选</button>
        </div>

        {error ? <div className="empty small">{error}</div> : null}

        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', paddingBottom: 6 }}>
          {shownSkins.length ? (
            <section className="be-section">
              <SectionHead title="皮肤" count={view.skins.length} />
              <div className="skin-grid">
                {shownSkins.map((entry) => (
                  <BlueEssenceCard
                    key={entry.key}
                    entry={entry}
                    selectedKeys={selected}
                    onToggle={toggle}
                    showCategoryTag={false}
                    hideDemo
                  />
                ))}
              </div>
              <ShowMore remaining={view.skins.length - shownSkins.length} onMore={() => setLimit((value) => value + PAGE_SIZE)} />
            </section>
          ) : null}

          {shownChromas.length ? (
            <section className="be-section">
              <SectionHead title="炫彩" count={view.chromas.length} />
              <div className="skin-grid">
                {shownChromas.map((card) => (
                  <BlueEssenceSkinCard
                    key={card.key}
                    card={card}
                    selectedKeys={selected}
                    onToggle={toggle}
                    open={openChromaKey === card.key}
                    onOpenChange={(next) => setOpenChromaKey(next ? card.key : null)}
                    onHoverOpen={() => setOpenChromaKey(card.key)}
                    onHoverLeave={() => setOpenChromaKey((current) => (current === card.key ? null : current))}
                  />
                ))}
              </div>
              <ShowMore remaining={view.chromas.length - shownChromas.length} onMore={() => setLimit((value) => value + PAGE_SIZE)} />
            </section>
          ) : null}

          {shownOthers.length ? (
            <section className="be-section">
              <SectionHead title="其他道具" count={view.others.length} />
              <div className="skin-grid">
                {shownOthers.map((entry) => (
                  <BlueEssenceCard key={entry.key} entry={entry} selectedKeys={selected} onToggle={toggle} />
                ))}
              </div>
              <ShowMore remaining={view.others.length - shownOthers.length} onMore={() => setLimit((value) => value + PAGE_SIZE)} />
            </section>
          ) : null}

          {!loading && !totalCount && !error ? (
            <div className="empty">
              <div className="empty-icon"><IconSearch size={40} /></div>
              <div>当前筛选下没有可购买商品</div>
            </div>
          ) : null}

          <p className="small dim" style={{ margin: '14px 0 0' }}>批量购买每笔间隔随机 0.5～1.5 秒，原皮肤先于其炫彩，失败或结果不明确会立即停止。</p>
        </div>

        {selection.count ? (
          <div className="be-bottom-cart">
            {bottomCartOpen ? (
              <div className="be-bottom-cart-panel card">
                <div className="be-bottom-cart-head">
                  <b>已选清单</b>
                  <span className="spacer" />
                  <span className="small dim">合计 {formatBlueEssence(selection.total)}</span>
                </div>
                <CartList items={selection.items} total={selection.total} onRemove={toggle} />
              </div>
            ) : null}
            <div className="card row" style={{ justifyContent: 'space-between', flexShrink: 0 }}>
              <div className="row" style={{ gap: 18 }}>
                <button className="be-selected-toggle" onClick={() => { setCartOpen(false); setBottomCartOpen((value) => !value) }}>
                  已选 {selection.count} 件 {bottomCartOpen ? '▾' : '▴'}
                </button>
                <span className="small dim">总价 {formatBlueEssence(selection.total)}</span>
                <span className="small dim">购买后剩余 {formatBlueEssence(selection.afterBalance)}</span>
              </div>
              <div className="row" style={{ gap: 9 }}>
                <button className="btn" disabled={purchasing} onClick={() => { setSelected(new Set()); setBottomCartOpen(false); setCartOpen(false) }}>清空已选</button>
                <button className="btn primary" disabled={!selection.affordable || purchasing} onClick={openConfirm}>确认购买</button>
              </div>
            </div>
          </div>
        ) : null}

        {purchasing || progress ? (
          <div className="card" style={{ marginTop: 12, flexShrink: 0 }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <b>购买进度</b>
              {purchasing ? <button className="btn" onClick={stopPurchase}>立即停止</button> : null}
            </div>
            {progress ? <p className="small dim" style={{ margin: '6px 0 0' }}>状态：{PROGRESS_LABELS[progress.status] || progress.status} {progress.index != null ? `· 第 ${progress.index + 1}/${progress.total} 件` : ''} {progress.error || ''}</p> : null}
            {results.length ? (
              <div style={{ maxHeight: 220, overflowY: 'auto' }}>
                {results.map((row) => (
                  <div key={row.index} className="row small" style={{ borderTop: '1px solid var(--line)', marginTop: 6, paddingTop: 6, gap: 10 }}>
                    <span>{row.item?.name || ''}</span>
                    <b className={row.status === 'sent' ? 'ok' : 'dim'} style={row.status === 'failed' ? { color: '#ff8f88' } : undefined}>{row.status === 'sent' ? '成功' : row.status === 'skipped' ? '已拥有' : '失败'}</b>
                    <span className="dim">{row.error || row.reason || ''}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {confirm ? (
          <div className="cf-mask" role="dialog" aria-modal="true" aria-label="确认批量购买" onMouseDown={(event) => { if (event.target === event.currentTarget) setConfirm(null) }}>
            <div className="cf-panel" onClick={(event) => event.stopPropagation()}>
              <div className="cf-title">确认批量购买</div>
              <div className="cf-text">
                本次购买 {selection.count} 件，合计 <b>{formatBlueEssence(confirm.total)}</b> 蓝色精粹。
                <br />
                当前余额 {formatBlueEssence(confirm.balance)}，购买后剩余 {formatBlueEssence(confirm.afterBalance)}。
                <br />
                将逐笔自动购买，每笔间隔随机 0.5～1.5 秒，原皮肤先于其炫彩；失败或结果不明确会立即停止。
              </div>
              <div className="cf-actions">
                <button className="btn" disabled={purchasing} onClick={() => setConfirm(null)}>取消</button>
                <button className="btn primary" disabled={!confirm.affordable || purchasing} onClick={startPurchase}>确认购买</button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
