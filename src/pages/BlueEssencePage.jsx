import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import BlueEssenceCard from '../components/BlueEssenceCard.jsx'
import BlueEssenceSkinCard from '../components/BlueEssenceSkinCard.jsx'
import BlueEssenceFilterPanel from '../components/BlueEssenceFilterPanel.jsx'
import ChromaHoverZoom from '../components/ChromaHoverZoom.jsx'
import LoadingState from '../components/LoadingState.jsx'
import NotConnected from '../components/NotConnected.jsx'
import { IconSearch } from '../components/Icon.jsx'
import { reportRefresh } from '../lib/refreshStatus.js'
import { PageHead } from '../components/deck/index.js'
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

export default function BlueEssencePage({ visible = true, api, collection, usage, stats, onPurchased, connected = true, status, onRefresh, refreshToken = 0 }) {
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
  const [summary, setSummary] = useState(null)
  const mounted = useRef(true)
  const fetchedAtRef = useRef(0)
  const loadingRef = useRef(false)

  const refresh = useCallback(async (force = true) => {
    if (!client?.beCatalog) return
    if (loadingRef.current) return
    loadingRef.current = true
    setLoading(true)
    setError('')
    try {
      const response = await client.beCatalog({ force })
      if (!response?.ok) throw new Error(response?.error || '读取蓝色精粹商品失败')
      if (!mounted.current) return
      const nextItems = response.data.items || []
      setItems(nextItems)
      setBalance(response.data.balance || 0)
      fetchedAtRef.current = Date.now()
      setSelected((current) => new Set([...current].filter((key) => nextItems.some((item) => item.key === key))))
      reportRefresh('blueEssence', { ok: true, note: `${nextItems.length} 件商品` })
    } catch (event) {
      const message = event.message || String(event)
      if (mounted.current) setError(message)
      reportRefresh('blueEssence', { ok: false, note: message })
    } finally {
      loadingRef.current = false
      if (mounted.current) setLoading(false)
    }
  }, [client])

  const onPurchaseSettled = useCallback(async (purchaseError = '') => {
    await refresh()
    if (purchaseError) setError(purchaseError)
    onPurchased?.()
  }, [refresh, onPurchased])

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    if (!visible) return
    const stale = !fetchedAtRef.current || Date.now() - fetchedAtRef.current > 60000
    if (stale) refresh(!fetchedAtRef.current)
  }, [visible, refresh])

  // 顶栏全局刷新：重新拉取蓝色精粹商城（即使当前不在本页也刷新）
  useEffect(() => {
    if (!refreshToken) return
    refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshToken])

  useEffect(() => {
    setLimit(PAGE_SIZE)
    setOpenChromaKey(null)
  }, [filters, sort])

  useEffect(() => {
    const off = client?.onBePurchaseProgress?.((event) => {
      setProgress(event)
      if (event?.status === 'sent' || event?.status === 'skipped' || event?.status === 'failed' || event?.status === 'pending') {
        setResults((current) => [...current.filter((row) => row.index !== event.index), event])
      }
      if (event?.status === 'done') setPurchasing(false)
    })
    return () => off?.()
  }, [client])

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

  function buildSummary(data) {
    const rows = Array.isArray(data?.results) ? data.results : []
    const sentRows = rows.filter((row) => row.status === 'sent')
    return {
      ok: !!data?.ok,
      error: data?.error || '',
      sentCount: data?.sent ?? sentRows.length,
      skipped: data?.skipped ?? 0,
      failed: data?.failed ?? 0,
      pending: data?.pending ?? 0,
      consumed: sentRows.reduce((sum, row) => sum + Number(row.item?.price || 0), 0),
      balance: data?.balance ?? null,
      rows,
    }
  }

  async function startPurchase() {
    if (!confirm?.affordable || purchasing) return
    // 立即关闭确认框并进入购买中状态，避免整页被遮罩挡住看起来像卡死。
    setConfirm(null)
    setCartOpen(false)
    setBottomCartOpen(false)
    setPurchasing(true)
    setResults([])
    setSummary(null)
    setProgress({ status: 'checking', index: 0, total: selection.count })
    let purchaseError = ''
    let data = null
    try {
      const response = await client.bePurchaseStart(selection.items)
      data = response?.data || null
      if (!response?.ok) throw new Error(response?.error || '购买失败')
      if (!data?.ok) purchaseError = data?.error || '购买已停止'
    } catch (event) {
      purchaseError = event.message || String(event)
    } finally {
      setPurchasing(false)
      setSelected(new Set())
      if (data) {
        setSummary(buildSummary(data))
        setProgress(null)
        setResults([])
      } else {
        setProgress(null)
        setResults([])
      }
      await onPurchaseSettled(purchaseError)
    }
  }

  async function stopPurchase() {
    await client?.bePurchaseStop?.()
  }

  if (!connected) {
    return <NotConnected status={status} onRefresh={onRefresh} hint="连接客户端后，这里会列出蓝色精粹商城可购买的皮肤、炫彩与道具" />
  }

  return (
    <div className="store-page be-page">
      <PageHead
        code="BLUE ESSENCE SHOP"
        en="PURCHASE CONSOLE"
        title="蓝色精粹购买"
        meta={<p>筛选蓝色精粹商城皮肤、炫彩与道具；勾选后统一核对并批量购买，每件商品都会在购买前重新校验价格与余额。</p>}
        strip={[
          { label: '当前余额', value: `${formatBlueEssence(balance)} 蓝色精粹` },
          { label: '可购买商品', value: `${totalCount} 件` },
          { label: '已选', value: `${selection.count} 件` },
          { label: '合计', value: `${formatBlueEssence(selection.total)} 蓝色精粹` },
          { label: '数据源', value: '本地 LCU 商城' }
        ]}
      />
      <div className="store-layout">
      <BlueEssenceFilterPanel items={items} categories={categories} priceOptions={prices} filters={filters} onChange={setFilters} champions={champions} />

      <div className="store-main">
        <div className="store-head cd-armory-bar">
          <div className="cd-armory-title">
            <div>
              <div className="cd-eyebrow"><i className="cd-eyebrow-tick" aria-hidden="true" /> RESULT SET <em>//</em> BLUE ESSENCE</div>
              <h2>
                {(categories.find((c) => c[0] === filters.category) || ['all', '全部'])[1]}
                <b>{loading ? '…' : totalCount}</b>
                <small>件 · 余额 {formatBlueEssence(balance)} 蓝色精粹</small>
              </h2>
            </div>
          </div>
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

          <p className="small dim" style={{ margin: '14px 0 0' }}>批量购买每笔间隔随机 0.5～1.5 秒，原皮肤先于其炫彩；单件失败自动跳过并继续，不影响其余商品。</p>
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

        {purchasing || (progress && !summary) ? (
          <div className="card" style={{ marginTop: 12, flexShrink: 0 }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <b className="row" style={{ gap: 9 }}>
                {purchasing ? <span className="be-spin" /> : null}
                {purchasing ? '购买中' : '购买进度'}
                {progress ? ` · 已成功 ${results.filter((row) => row.status === 'sent').length}/${progress.total} 件` : ''}
                {progress?.item?.name ? <span className="dim small">当前：{progress.item.name}</span> : null}
              </b>
              {purchasing ? <button className="btn" onClick={stopPurchase}>立即停止</button> : null}
            </div>
            {results.length ? (
              <div style={{ maxHeight: 220, overflowY: 'auto' }}>
                {[...results].sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).map((row) => (
                  <div key={row.index} className="row small" style={{ borderTop: '1px solid var(--line)', marginTop: 6, paddingTop: 6, gap: 10 }}>
                    <span>{row.item?.name || ''}</span>
                    <b className={row.status === 'sent' ? 'ok' : 'dim'} style={row.status === 'failed' ? { color: '#ff8f88' } : undefined}>{row.status === 'sent' ? '成功' : row.status === 'skipped' ? '已跳过' : row.status === 'pending' ? '未尝试' : '失败'}</b>
                    <span className="dim">{row.note || row.error || row.reason || ''}</span>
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
                将逐笔自动购买，每笔间隔随机 0.5～1.5 秒，原皮肤先于其炫彩；单件失败自动跳过并继续，不影响其余商品。
              </div>
              <div className="cf-actions">
                <button className="btn" disabled={purchasing} onClick={() => setConfirm(null)}>取消</button>
                <button className="btn primary" disabled={!confirm.affordable || purchasing} onClick={startPurchase}>确认购买</button>
              </div>
            </div>
          </div>
        ) : null}

        {summary ? (
          <div className="cf-mask" role="dialog" aria-modal="true" aria-label="购买结果" onMouseDown={(event) => { if (event.target === event.currentTarget) setSummary(null) }}>
            <div className="cf-panel" onClick={(event) => event.stopPropagation()}>
              <div className="cf-title">{!summary.ok ? '购买已停止' : summary.failed || summary.skipped || summary.pending ? '购买完成' : '购买成功'}</div>
              <div className="cf-text">
                成功 <b>{summary.sentCount}</b> 件
                {summary.skipped ? ` · 跳过 ${summary.skipped} 件` : ''}
                {summary.failed ? ` · 失败 ${summary.failed} 件` : ''}
                {summary.pending ? ` · 未尝试 ${summary.pending} 件` : ''}，
                消费 <b>{formatBlueEssence(summary.consumed)}</b> 蓝色精粹。
                <br />
                {summary.balance != null ? <>当前余额 {formatBlueEssence(summary.balance)}。<br /></> : null}
                {summary.error ? <span style={{ color: '#ff8f88' }}>{summary.error}</span> : null}
              </div>
              {summary.rows.filter((row) => row.status !== 'sent').length ? (
                <div className="be-summary-rows">
                  {summary.rows.filter((row) => row.status !== 'sent').map((row) => (
                    <div key={row.index} className="row small" style={{ gap: 10 }}>
                      <span>{row.item?.name || ''}</span>
                      <b style={row.status === 'failed' ? { color: '#ff8f88' } : undefined}>{row.status === 'skipped' ? '已跳过' : row.status === 'pending' ? '未尝试' : '失败'}</b>
                      <span className="dim">{row.note || row.error || row.reason || ''}</span>
                    </div>
                  ))}
                </div>
              ) : null}
              <div className="cf-actions">
                <button className="btn primary" onClick={() => setSummary(null)}>关闭</button>
              </div>
            </div>
          </div>
        ) : null}

        <ChromaHoverZoom />
      </div>
      </div>
    </div>
  )
}
