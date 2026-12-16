import { useMemo, useState } from 'react'
import { IconSearch, IconX, IconChevronDown, IconCheck } from '../../../../../src/components/Icon.jsx'
import { IconSync, IconArrowRight } from '../../redesign/components/Icons.jsx'
import { RARITY_META, RARITY_ORDER, skinsData } from '../data.js'
import PageHead from './PageHead.jsx'
import SkinCard from './SkinCard.jsx'
import SkinDrawer from './SkinDrawer.jsx'
import ScoreModal from './ScoreModal.jsx'

const VIEW_DEFS = [
  { key: 'all', label: '全部皮肤', test: () => true },
  { key: 'featured', label: '精品推荐', test: (item) => item.featured },
  { key: 'sale', label: '限时折扣', test: (item) => item.discountPct > 0 },
  { key: 'limited', label: '限时销售', test: (item) => item.limitedTime },
  { key: 'high', label: '高稀有', test: (item) => item.rarityRank >= 4 },
]

const OWN_DEFS = [
  { key: 'all', label: '全部' },
  { key: 'owned', label: '已拥有' },
  { key: 'unowned', label: '未拥有' },
]

const SORT_DEFS = [
  { key: 'featured', label: '默认推荐' },
  { key: 'discount', label: '折扣优先' },
  { key: 'priceAsc', label: '价格从低到高' },
  { key: 'newest', label: '时间从新到旧' },
]

function matchQuery(item, query) {
  if (!query) return true
  const hay = `${item.name} ${item.championName} ${item.rarityLabel} ${item.lines?.join(' ') || ''}`.toLowerCase()
  return hay.includes(query)
}

export default function SkinsView({ onAction }) {
  const items = skinsData.items
  const [view, setView] = useState('all')
  const [own, setOwn] = useState('all')
  const [rarity, setRarity] = useState('all')
  const [sort, setSort] = useState('featured')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(null)
  const [scoreItem, setScoreItem] = useState(null)

  const viewCounts = useMemo(
    () => Object.fromEntries(VIEW_DEFS.map((def) => [def.key, items.filter(def.test).length])),
    [items]
  )
  const ownCounts = useMemo(
    () => ({
      all: items.length,
      owned: items.filter((item) => item.owned).length,
      unowned: items.filter((item) => !item.owned).length,
    }),
    [items]
  )
  const rarityCounts = useMemo(() => {
    const map = { all: items.length }
    for (const item of items) map[item.rarity] = (map[item.rarity] || 0) + 1
    return map
  }, [items])

  const viewDef = VIEW_DEFS.find((def) => def.key === view) || VIEW_DEFS[0]
  const trimmedQuery = query.trim().toLowerCase()

  const filtered = useMemo(() => {
    const list = items.filter((item) => {
      if (!viewDef.test(item)) return false
      if (own === 'owned' && !item.owned) return false
      if (own === 'unowned' && item.owned) return false
      if (rarity !== 'all' && item.rarity !== rarity) return false
      return matchQuery(item, trimmedQuery)
    })
    const sorted = list.slice()
    if (sort === 'discount') {
      sorted.sort((a, b) => (b.discountPct || 0) - (a.discountPct || 0) || a.index - b.index)
    } else if (sort === 'priceAsc') {
      sorted.sort((a, b) => (a.rp == null ? Number.MAX_SAFE_INTEGER : a.rp) - (b.rp == null ? Number.MAX_SAFE_INTEGER : b.rp) || a.index - b.index)
    } else if (sort === 'newest') {
      sorted.sort((a, b) => (b.releaseDate || 0) - (a.releaseDate || 0) || a.index - b.index)
    } else {
      sorted.sort((a, b) => Number(!!b.featured) - Number(!!a.featured) || a.index - b.index)
    }
    return sorted
  }, [items, viewDef, own, rarity, trimmedQuery, sort])

  const activeChips = []
  if (view !== 'all') activeChips.push({ key: 'view', label: viewDef.label, clear: () => setView('all') })
  if (own !== 'all') activeChips.push({ key: 'own', label: OWN_DEFS.find((def) => def.key === own)?.label || own, clear: () => setOwn('all') })
  if (rarity !== 'all') activeChips.push({ key: 'rarity', label: RARITY_META[rarity]?.label || rarity, clear: () => setRarity('all') })
  if (trimmedQuery) activeChips.push({ key: 'query', label: `搜索：${query.trim()}`, clear: () => setQuery('') })
  const filterCount = activeChips.length + (sort !== 'featured' ? 1 : 0)

  const resetFilters = () => {
    setView('all')
    setOwn('all')
    setRarity('all')
    setSort('featured')
    setQuery('')
  }

  const counts = skinsData.counts

  return (
    <div className="cd-page cd-skins-page">
      <PageHead
        code="SKIN ARMORY"
        en="COLLECTION LOADOUT"
        title="皮肤图鉴"
        meta={<p>按视图、拥有状态与稀有度筛选皮肤；点击任意卡片查看原画、价格与收藏档案。</p>}
        actions={
          <button type="button" className="rd-action-btn is-primary" onClick={() => onAction('同步商城')}>
            <IconSync />
            <span>同步商城</span>
          </button>
        }
        strip={[
          { label: '图鉴条目', value: `${counts.all} 款示例皮肤` },
          { label: '已拥有', value: `${counts.owned} 款` },
          { label: '未拥有', value: `${counts.unowned} 款` },
          { label: '折扣中', value: `${counts.sale} 款` },
          { label: '限时销售', value: `${counts.limited} 款`, className: 'rd-strip-hide-md' },
          { label: '数据源', value: '示例快照 · 本地只读', className: 'rd-strip-hide-lg' },
        ]}
      />

      <div className="cd-skins-layout">
        <aside className="cd-filter-console" aria-label="筛选控制台">
          <div className="cd-filter-head">
            <span className="rd-code">F1</span>
            <h2>筛选控制台</h2>
            <span className="cd-filter-en">FILTER</span>
            <button type="button" className="cd-filter-reset" onClick={resetFilters} disabled={!filterCount}>
              重置{filterCount ? ` ${filterCount}` : ''}
            </button>
          </div>

          <div className="cd-filter-body">
            <label className="cd-search">
              <IconSearch size={15} />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索皮肤 / 英雄"
                aria-label="搜索皮肤或英雄"
              />
              {query ? (
                <button type="button" className="cd-search-clear" onClick={() => setQuery('')} aria-label="清空搜索">
                  <IconX size={12} />
                </button>
              ) : null}
            </label>

            <div className="cd-filter-group">
              <div className="cd-filter-title">
                <span>视图</span>
                <small>VIEW</small>
              </div>
              <div className="cd-view-list">
                {VIEW_DEFS.map((def) => (
                  <button
                    key={def.key}
                    type="button"
                    className={'cd-view-btn' + (view === def.key ? ' is-active' : '')}
                    aria-pressed={view === def.key}
                    onClick={() => setView(def.key)}
                  >
                    <span>{def.label}</span>
                    <b>{viewCounts[def.key]}</b>
                  </button>
                ))}
              </div>
            </div>

            <div className="cd-filter-group">
              <div className="cd-filter-title">
                <span>拥有状态</span>
                <small>OWNERSHIP</small>
              </div>
              <div className="cd-seg-grid">
                {OWN_DEFS.map((def) => (
                  <button
                    key={def.key}
                    type="button"
                    className={(own === def.key ? 'is-active' : '')}
                    aria-pressed={own === def.key}
                    onClick={() => setOwn(def.key)}
                  >
                    <span>{def.label}</span>
                    <b>{ownCounts[def.key]}</b>
                  </button>
                ))}
              </div>
            </div>

            <div className="cd-filter-group">
              <div className="cd-filter-title">
                <span>稀有度</span>
                <small>RARITY</small>
              </div>
              <div className="cd-rarity-chips">
                <button
                  type="button"
                  className={'cd-rarity-chip' + (rarity === 'all' ? ' is-active' : '')}
                  aria-pressed={rarity === 'all'}
                  onClick={() => setRarity('all')}
                >
                  全部<b>{rarityCounts.all}</b>
                </button>
                {RARITY_ORDER.filter((key) => rarityCounts[key]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    className={`cd-rarity-chip tone-${RARITY_META[key].tone}${rarity === key ? ' is-active' : ''}`}
                    aria-pressed={rarity === key}
                    onClick={() => setRarity(key)}
                  >
                    <i aria-hidden="true" />
                    {RARITY_META[key].label}
                    <b>{rarityCounts[key]}</b>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="cd-filter-foot">
            <IconCheck size={13} />
            <span>筛选实时作用于右侧图鉴；点击卡片查看皮肤档案。</span>
          </div>
        </aside>

        <section className="cd-armory-main" aria-label="皮肤图鉴列表">
          <div className="cd-armory-bar">
            <div className="cd-armory-title">
              <div>
                <span className="rd-eyebrow">RESULT SET <em>//</em> 筛选结果</span>
                <h2>
                  {viewDef.label} <b>{filtered.length}</b>
                  <small>款</small>
                </h2>
              </div>
              <div className="cd-active-filters">
                {activeChips.length ? (
                  activeChips.map((chip) => (
                    <button type="button" className="cd-active-chip" key={chip.key} onClick={chip.clear} title="移除该筛选">
                      {chip.label}
                      <IconX size={11} />
                    </button>
                  ))
                ) : (
                  <span className="cd-filter-hint">当前展示全部示例图鉴</span>
                )}
              </div>
            </div>

            <div className="cd-armory-tools">
              <label className="cd-sort-wrap">
                <span>排序</span>
                <span className="cd-select">
                  <select value={sort} onChange={(event) => setSort(event.target.value)} aria-label="排序方式">
                    {SORT_DEFS.map((def) => (
                      <option value={def.key} key={def.key}>
                        {def.label}
                      </option>
                    ))}
                  </select>
                  <IconChevronDown size={12} />
                </span>
              </label>
            </div>
          </div>

          {filtered.length ? (
            <div className="cd-skin-grid" key={`${view}|${own}|${rarity}|${sort}`}>
              {filtered.map((item, index) => (
                <SkinCard
                  key={item.skinId}
                  item={item}
                  index={index}
                  onClick={() => setSelected(item)}
                  onDemo={(skin) => onAction(`特效演示：${skin.name}`)}
                  onScore={(skin) => setScoreItem(skin)}
                />
              ))}
            </div>
          ) : (
            <div className="cd-empty-state">
              <span className="cd-empty-mark">∅</span>
              <b>没有符合当前筛选的皮肤</b>
              <span>试试清空关键词或重置筛选条件。</span>
              <button type="button" className="rd-action-btn is-primary" onClick={resetFilters}>
                清空全部筛选
                <IconArrowRight size={13} />
              </button>
            </div>
          )}
        </section>
      </div>

      <SkinDrawer item={selected} onClose={() => setSelected(null)} onAction={onAction} />
      <ScoreModal item={scoreItem} onClose={() => setScoreItem(null)} />
    </div>
  )
}
