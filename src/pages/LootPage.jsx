import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import config from '../../data/loot-ui.json'
import { PageHead } from '../components/deck/index.js'
import Panel from '../components/deck/Panel.jsx'
import StateView from '../components/deck/StateView.jsx'
import NotConnected from '../components/NotConnected.jsx'
import { IconCheck, IconSearch } from '../components/Icon.jsx'
import LootValueRail from '../components/loot/LootValueRail.jsx'
import LootShardCard from '../components/loot/LootShardCard.jsx'
import LootBatchBar from '../components/loot/LootBatchBar.jsx'
import {
  LootConfirmDialog,
  LootProgressDialog,
  LootResultDialog,
} from '../components/loot/LootDialogs.jsx'
import {
  buildValueTiers,
  canSelectItem,
  filterItems,
  formatEssence,
  pruneSelection,
  selectedTotals,
  sortItems,
  tierKeyOfItem,
  tierSelectionState,
  toggleTier,
  toggleVisibleAll,
  valueToneMap,
} from '../lib/loot/selection.js'
import { isLootSoundEnabled, playLootSound, setLootSoundEnabled } from '../audio/loot-sound.js'
import { reportRefresh } from '../lib/refreshStatus.js'

const REROLL_SIZE = Number(config.rules && config.rules.rerollSize) || 3
const EMPTY_SUMMARY = { championCount: 0, totalItems: 0, shardTotal: 0, totalBlueEssence: 0, totalOrangeEssence: 0, rerollGroups: 0, ownedShards: 0, unownedShards: 0 }
const OWNERSHIP_OPTIONS = [
  { value: 'all', label: '全部' },
  { value: 'owned', label: '已拥有' },
  { value: 'unowned', label: '未拥有' },
]

function SoundIcon({ on }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      {on ? (
        <>
          <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
          <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
        </>
      ) : (
        <line x1="23" y1="9" x2="17" y2="15" />
      )}
    </svg>
  )
}

function decoratePlan(plan, tones) {
  if (!plan) return plan
  const toneOf = (item) => tones.get(tierKeyOfItem(item)) || 'muted'
  const withTone = (item) => ({ ...item, tone: toneOf(item) })
  return {
    ...plan,
    selectedItems: (plan.selectedItems || []).map(withTone),
    leftoverItems: (plan.leftoverItems || []).map(withTone),
    groups: (plan.groups || []).map((group) => ({
      ...group,
      items: (group.items || []).map(withTone),
    })),
  }
}

export default function LootPage({
  api,
  visible = true,
  connected = true,
  status,
  onRefresh,
  onElevate,
  refreshToken = 0,
  onLootChanged,
}) {
  const client = api || (typeof window !== 'undefined' ? window.lol : null)
  const [items, setItems] = useState([])
  const [summary, setSummary] = useState(EMPTY_SUMMARY)
  const [wallet, setWallet] = useState({ ip: null })
  const [fetchedAt, setFetchedAt] = useState(0)
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [selected, setSelected] = useState(() => new Set())
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('all')
  const [ownership, setOwnership] = useState('all')
  const [sort, setSort] = useState(config.defaultSort || 'value-asc')
  const [soundOn, setSoundOn] = useState(() => isLootSoundEnabled())
  const [previewBusy, setPreviewBusy] = useState('')
  const [confirm, setConfirm] = useState(null)
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState(null)
  const [runningPlan, setRunningPlan] = useState(null)
  const [result, setResult] = useState(null)
  const [resultTones, setResultTones] = useState(null)

  const mountedRef = useRef(true)
  const loadingRef = useRef(false)
  const runningRef = useRef(false)
  const itemsRef = useRef([])
  const tonesRef = useRef(new Map())
  const visibleRef = useRef(visible)
  visibleRef.current = visible

  const applySnapshot = useCallback((snapshot) => {
    if (!snapshot) return
    const nextItems = snapshot.items || []
    itemsRef.current = nextItems
    setItems(nextItems)
    setSummary({ ...EMPTY_SUMMARY, ...(snapshot.summary || {}) })
    setWallet(snapshot.wallet || { ip: null })
    setFetchedAt(snapshot.fetchedAt || Date.now())
    setLoaded(true)
    setSelected((prev) => pruneSelection(prev, nextItems))
  }, [])

  const load = useCallback(async (force = false) => {
    if (!client || !client.lootList || loadingRef.current) return
    loadingRef.current = true
    setLoading(true)
    setError('')
    try {
      const response = await client.lootList({ force: !!force })
      if (!mountedRef.current) return
      if (!response || !response.ok) {
        const message = (response && response.error) || '读取战利品失败'
        setError(message)
        setLoaded(true)
        reportRefresh('loot', { ok: false, note: message })
        return
      }
      applySnapshot(response.data)
      const nextItems = (response.data && Array.isArray(response.data.items) ? response.data.items : [])
      reportRefresh('loot', { ok: true, note: `${nextItems.length} 项战利品` })
    } catch (event) {
      if (!mountedRef.current) return
      const message = (event && event.message) || '读取战利品失败'
      setError(message)
      setLoaded(true)
      reportRefresh('loot', { ok: false, note: message })
    } finally {
      loadingRef.current = false
      if (mountedRef.current) setLoading(false)
    }
  }, [client, applySnapshot])

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  useEffect(() => {
    if (visible && connected) {
      if (!loaded) load(false)
      else if (Date.now() - fetchedAt > 60000 && !loadingRef.current) load(false)
      return
    }
    if (!connected) {
      itemsRef.current = []
      setItems([])
      setSummary(EMPTY_SUMMARY)
      setWallet({ ip: null })
      setFetchedAt(0)
      setLoaded(false)
      setError('')
      setSelected(new Set())
      setConfirm(null)
      setResult(null)
      setResultTones(null)
      setProgress(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, connected, loaded])

  // 顶栏全局刷新：重新读取战利品（即使当前不在本页也刷新，切回来就是新数据）
  useEffect(() => {
    if (!refreshToken) return
    load(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshToken])

  useEffect(() => {
    if (!notice) return undefined
    const timer = setTimeout(() => setNotice(''), 4200)
    return () => clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    if (!client || !client.onLootProgress) return undefined
    const off = client.onLootProgress((event) => {
      if (!runningRef.current || !event) return
      let next = event
      if (event.unit === 'shard' && event.current) {
        const source = itemsRef.current.find((item) => item.lootId === event.current.lootId)
        const item = source
          ? { ...source, tone: tonesRef.current.get(source.disenchantValue) || 'blue' }
          : { ...event.current, name: event.current.name || '战利品', tone: 'blue' }
        next = { ...event, current: { ...event.current, item, tone: item.tone } }
      } else if (event.unit === 'group' && event.current && Array.isArray(event.current.items)) {
        next = {
          ...event,
          current: {
            ...event.current,
            items: event.current.items.map((item) => ({
              ...item,
              tone: tonesRef.current.get(item.disenchantValue) || 'muted',
            })),
          },
        }
      }
      setProgress(next)
    })
    return typeof off === 'function' ? off : undefined
  }, [client])

  const filtered = useMemo(
    () => sortItems(filterItems(items, { search, ownership, category }), sort),
    [items, search, ownership, category, sort]
  )
  const categoryOptions = useMemo(() => {
    const map = new Map()
    for (const item of items) {
      const key = item.category || 'other'
      if (!map.has(key)) map.set(key, { key, label: item.categoryLabel || '其他战利品', count: 0 })
      map.get(key).count += 1
    }
    return [...map.values()]
  }, [items])
  const groups = useMemo(() => {
    const out = []
    const index = new Map()
    for (const item of filtered) {
      const key = item.category || 'other'
      let group = index.get(key)
      if (!group) {
        group = { key, label: item.categoryLabel || '其他战利品', items: [] }
        index.set(key, group)
        out.push(group)
      }
      group.items.push(item)
    }
    return out
  }, [filtered])
  const selectableFiltered = useMemo(() => filtered.filter((item) => canSelectItem(item)), [filtered])
  const allTiers = useMemo(() => buildValueTiers(items.filter((item) => canSelectItem(item)), config.valueTones), [items])
  const tones = useMemo(() => valueToneMap(allTiers), [allTiers])
  tonesRef.current = tones
  const tiers = useMemo(
    () => buildValueTiers(selectableFiltered, config.valueTones).map((tier) => ({ ...tier, tone: tones.get(tier.key) || tier.tone })),
    [selectableFiltered, tones]
  )
  const selectedInfo = useMemo(() => selectedTotals(items, selected, REROLL_SIZE), [items, selected])
  const allVisibleSelected = selectableFiltered.length > 0 && selectableFiltered.every((item) => selected.has(item.lootId))
  const visibleSelectedUnits = useMemo(
    () => selectableFiltered.reduce((sum, item) => sum + (selected.has(item.lootId) ? Number(item.count || 0) : 0), 0),
    [selectableFiltered, selected]
  )

  const toggleItem = useCallback((lootId) => {
    const item = itemsRef.current.find((row) => row.lootId === lootId)
    if (item && !canSelectItem(item)) return
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(lootId)) next.delete(lootId)
      else next.add(lootId)
      return next
    })
    playLootSound('select')
  }, [])

  const onToggleTier = useCallback((tier) => {
    setSelected((prev) => toggleTier(prev, tier))
    playLootSound('select')
  }, [])

  const onToggleVisibleAll = useCallback(() => {
    setSelected((prev) => toggleVisibleAll(prev, selectableFiltered))
    playLootSound('select')
  }, [selectableFiltered])

  const clearSelection = useCallback(() => {
    setSelected(new Set())
  }, [])

  const toggleSound = useCallback(() => {
    const next = !soundOn
    setSoundOn(next)
    setLootSoundEnabled(next)
    if (next) playLootSound('select')
  }, [soundOn])

  const openConfirm = useCallback(async (mode) => {
    if (!client || !client.lootPreview || previewBusy || runningRef.current) return
    if (!selectedInfo.selectedCount) return
    if (mode === 'reroll' && selectedInfo.rerollUseCount < REROLL_SIZE) return
    setPreviewBusy(mode)
    setNotice('')
    try {
      const response = await client.lootPreview({ mode, picks: selectedInfo.picks })
      if (!mountedRef.current) return
      if (!response || !response.ok) {
        setNotice((response && response.error) || '生成确认信息失败，请刷新后重试')
        playLootSound('error')
        return
      }
      const plan = decoratePlan(response.data, tonesRef.current)
      if (!plan || !plan.ok) {
        setNotice((plan && plan.errors && plan.errors[0] && plan.errors[0].message) || '当前选择不能执行')
        playLootSound('error')
        return
      }
      setConfirm({ mode, plan })
      playLootSound('confirm')
    } catch (event) {
      setNotice((event && event.message) || '生成确认信息失败，请刷新后重试')
      playLootSound('error')
    } finally {
      if (mountedRef.current) setPreviewBusy('')
    }
  }, [client, previewBusy, selectedInfo])

  const closeConfirm = useCallback(() => {
    if (previewBusy) return
    setConfirm(null)
  }, [previewBusy])

  const runBatch = useCallback(async () => {
    if (!confirm || runningRef.current || !client || !client.lootStart) return
    const { mode, plan } = confirm
    setConfirm(null)
    setNotice('')
    setRunningPlan(plan)
    runningRef.current = true
    setRunning(true)
    if (mode === 'reroll') {
      const firstGroup = (plan.groups || [])[0]
      setProgress({
        mode,
        done: 0,
        total: (plan.groups || []).length,
        unit: 'group',
        current: firstGroup ? { index: firstGroup.index || 1, kind: firstGroup.kind || 'champion', kindLabel: firstGroup.kindLabel || '', items: firstGroup.items || [] } : null,
      })
    } else {
      const firstGroup = (plan.groups || [])[0]
      const firstItem = firstGroup && firstGroup.items && firstGroup.items[0]
      setProgress({
        mode,
        done: 0,
        total: plan.selectedCount || plan.useCount,
        unit: 'shard',
        current: firstItem ? { lootId: firstItem.lootId, name: firstItem.name, count: firstGroup.count, item: firstItem, tone: firstItem.tone || 'blue' } : null,
      })
    }
    try {
      const response = await client.lootStart({ mode, picks: plan.picks, expectedFingerprint: plan.fingerprint })
      if (!mountedRef.current) return
      if (!response || !response.ok) {
        setNotice((response && response.error) || '操作没有完成，请刷新后重试')
        playLootSound('error')
        await load(true)
        return
      }
      const nextResult = response.data
      setResultTones(new Map(tonesRef.current))
      if (nextResult && nextResult.snapshot) applySnapshot(nextResult.snapshot)
      setSelected(new Set())
      setResult(nextResult)
      playLootSound(nextResult && nextResult.status === 'completed' ? 'success' : 'error')
      if (onLootChanged) onLootChanged((nextResult && (nextResult.walletAfter || (nextResult.snapshot && nextResult.snapshot.wallet))) || null)
    } catch (event) {
      if (!mountedRef.current) return
      setNotice((event && event.message) || '操作没有完成，请刷新后重试')
      playLootSound('error')
      await load(true)
    } finally {
      runningRef.current = false
      if (mountedRef.current) {
        setRunning(false)
        setProgress(null)
        setRunningPlan(null)
      }
    }
  }, [confirm, client, applySnapshot, load, onLootChanged])

  const closeResult = useCallback(() => {
    setResult(null)
    setResultTones(null)
  }, [])

  const refreshAll = useCallback(() => {
    if (onRefresh) onRefresh()
    load(true)
  }, [onRefresh, load])

  const showNotConnected = !connected && connected !== undefined
  const pageHead = (
    <PageHead
      code={config.page.code}
      en={config.page.en}
      title={config.page.title}
      meta={<p>{config.copy.intro}</p>}
      actions={
        <>
          <button
            type="button"
            className={`loot-sound-toggle${soundOn ? ' is-on' : ''}`}
            onClick={toggleSound}
            aria-pressed={soundOn}
            title={soundOn ? '关闭操作音效' : '开启操作音效'}
          >
            <SoundIcon on={soundOn} />
            <span>音效{soundOn ? '开' : '关'}</span>
          </button>
        </>
      }
      strip={[
        { label: '战利品', value: summary.totalItems || items.length, after: '项' },
        { label: '英雄碎片', value: summary.shardTotal, after: '个' },
        ...(summary.skinShardTotal ? [{ label: '皮肤碎片', value: summary.skinShardTotal, after: '个' }] : []),
        ...(summary.wardShardTotal ? [{ label: '守卫皮肤碎片', value: summary.wardShardTotal, after: '个' }] : []),
        { label: '可分解蓝色精粹', value: `+${formatEssence(summary.totalBlueEssence)}`, className: 'is-blue' },
        { label: '可分解橙色精萃', value: `+${formatEssence(summary.totalOrangeEssence || 0)}` },
        { label: '可三合', value: summary.rerollGroups, after: '组' },
        { label: '当前蓝色精粹', value: wallet.ip != null ? formatEssence(wallet.ip) : '—' },
      ]}
    />
  )

  if (showNotConnected) {
    return (
      <div className="loot-page is-offline">
        {pageHead}
        <div className="loot-offline-wrap">
          <NotConnected status={status} onRefresh={refreshAll} onElevate={onElevate} busy={loading} hint="启动客户端并登录后，这里会列出你的全部战利品。" />
        </div>
      </div>
    )
  }

  const initialLoading = loading && !loaded
  const hasItems = items.length > 0
  const showEmpty = loaded && !hasItems && !error

  return (
    <div className="loot-page">
      {pageHead}

      {error ? (
        <div className="loot-inline-bar is-error" role="alert">
          <span>{error}</span>
          <button type="button" className="loot-text-btn" onClick={() => load(true)} disabled={loading}>重试</button>
        </div>
      ) : null}

      {notice ? (
        <div className="loot-inline-bar is-amber" role="status">
          <span>{notice}</span>
          <button type="button" className="loot-icon-close" onClick={() => setNotice('')} aria-label="关闭提示">×</button>
        </div>
      ) : null}

      {initialLoading ? (
        <div className="loot-body-scroll">
          <div className="loot-skeleton-layout" aria-label="正在读取战利品">
            <div className="loot-skeleton is-rail" />
            <div className="loot-skeleton-grid">
              {Array.from({ length: 8 }).map((_, index) => <div className="loot-skeleton is-card" key={index} />)}
            </div>
          </div>
        </div>
      ) : showEmpty ? (
        <div className="loot-empty-wrap">
          <StateView
            title={config.copy.emptyTitle}
            hint={config.copy.emptyHint}
            action={<span className="small dim">点顶栏「刷新」重新读取</span>}
          />
        </div>
      ) : error && !hasItems ? (
        <div className="loot-empty-wrap">
          <StateView
            tone="error"
            title={config.copy.unavailableTitle}
            hint={error || config.copy.unavailableHint}
            action={<span className="small dim">点顶栏「刷新」重新读取</span>}
          />
        </div>
      ) : (
        <div className="loot-body-scroll">
          <div className="loot-layout">
            <LootValueRail tiers={tiers} selected={selected} config={config} onToggle={onToggleTier} />
            <Panel
              code="LOOT"
              title="全部战利品"
              en="ALL LOOT"
              meta={`筛选后 ${filtered.length} 项 · 已选 ${selectedInfo.selectedCount} 个`}
              className="loot-main"
              bodyClassName="loot-main-body"
            >
              <div className="loot-toolbar">
                <label className="loot-search">
                  <IconSearch size={14} />
                  <input
                    type="search"
                    value={search}
                    placeholder="搜索名称或类型"
                    aria-label="搜索战利品"
                    onChange={(event) => setSearch(event.target.value)}
                  />
                </label>
                <label className="loot-sort">
                  <span>类型</span>
                  <select value={category} onChange={(event) => setCategory(event.target.value)} aria-label="按战利品类型筛选">
                    <option value="all">全部类型（{items.length}）</option>
                    {categoryOptions.map((option) => (
                      <option key={option.key} value={option.key}>{option.label}（{option.count}）</option>
                    ))}
                  </select>
                </label>
                <div className="cd-segmented loot-ownership" role="group" aria-label="按拥有状态筛选">
                  {OWNERSHIP_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className={`cd-seg-btn${ownership === option.value ? ' is-active' : ''}`}
                      aria-pressed={ownership === option.value}
                      onClick={() => setOwnership(option.value)}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <label className="loot-sort">
                  <span>排序</span>
                  <select value={sort} onChange={(event) => setSort(event.target.value)} aria-label="排序方式">
                    {(config.sortOptions || []).map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className={`loot-select-all${allVisibleSelected ? ' is-active' : ''}`}
                  onClick={onToggleVisibleAll}
                  disabled={!selectableFiltered.length}
                  aria-pressed={allVisibleSelected}
                >
                  <span className={`loot-mini-check${allVisibleSelected ? ' is-all' : ''}`} aria-hidden="true">
                    {allVisibleSelected ? <IconCheck size={11} /> : null}
                  </span>
                  {allVisibleSelected ? '取消当前' : '全选当前'}
                  {visibleSelectedUnits > 0 && !allVisibleSelected ? <em>{visibleSelectedUnits} 个</em> : null}
                </button>
              </div>

              {filtered.length ? (
                <div className="loot-cat-list">
                  {groups.map((group) => {
                    const totalCount = group.items.reduce((sum, item) => sum + Number(item.count || 0), 0)
                    return (
                      <section key={group.key} className="loot-cat-group">
                        <header className="loot-cat-head">
                          <b>{group.label}</b>
                          <span>{group.items.length} 项 · 共 {totalCount} 个</span>
                        </header>
                        <div className="loot-grid">
                          {group.items.map((item, index) => (
                            <LootShardCard
                              key={item.lootId}
                              item={item}
                              selected={selected.has(item.lootId)}
                              tone={tones.get(tierKeyOfItem(item)) || 'muted'}
                              index={index}
                              onToggle={toggleItem}
                            />
                          ))}
                        </div>
                      </section>
                    )
                  })}
                </div>
              ) : (
                <StateView
                  className="loot-filter-empty"
                  title="没有符合条件的战利品"
                  hint="换个关键词，或者把类型和筛选改回「全部」。"
                  action={
                    <button
                      type="button"
                      className="btn"
                      onClick={() => { setSearch(''); setCategory('all'); setOwnership('all') }}
                    >
                      清空筛选
                    </button>
                  }
                />
              )}
            </Panel>
          </div>
        </div>
      )}

      <LootBatchBar
        selectedCount={selectedInfo.selectedCount}
        disenchantTotal={selectedInfo.disenchantTotal}
        disenchantOrangeTotal={selectedInfo.disenchantOrangeTotal}
        rerollUseCount={selectedInfo.rerollUseCount}
        rerollLeftoverCount={selectedInfo.rerollLeftoverCount}
        rerollKinds={selectedInfo.rerollKinds || []}
        rerollSize={REROLL_SIZE}
        onClear={clearSelection}
        onDisenchant={() => openConfirm('disenchant')}
        onReroll={() => openConfirm('reroll')}
      />

      {confirm ? (
        <LootConfirmDialog
          mode={confirm.mode}
          plan={confirm.plan}
          wallet={confirm.plan.wallet || wallet}
          config={config}
          onClose={closeConfirm}
          onConfirm={runBatch}
        />
      ) : null}
      {running && progress ? (
        <LootProgressDialog mode={progress.mode} plan={runningPlan} progress={progress} />
      ) : null}
      {!running && result ? (
        <LootResultDialog result={result} config={config} toneMap={resultTones || tones} onClose={closeResult} />
      ) : null}
    </div>
  )
}
