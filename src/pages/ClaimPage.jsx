import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { PageHead } from '../components/deck/index.js'
import Panel from '../components/deck/Panel.jsx'
import StateView from '../components/deck/StateView.jsx'
import NotConnected from '../components/NotConnected.jsx'
import Overlay from '../components/deck/Overlay.jsx'
import ClaimQueueDock from '../components/claim/ClaimQueueDock.jsx'
import { IconCheck } from '../components/Icon.jsx'
import ActivityPage from './ActivityPage.jsx'
import { reportRefresh } from '../lib/refreshStatus.js'
import {
  accountLabel,
  buildAutoExchangeCost,
  buildShopCost,
  clampQuantity,
  countClaimable,
  currencyLabel,
  formatNumber,
  gameItemIcons,
  goodsQuantityLimit,
  moveListItem,
  splitTasksByCategory,
  taskDisplay,
} from '../lib/claim.js'

const FREE_ACTIONS = ['signin', 'tiers', 'chest']
const GAME_SECTIONS = [
  { key: 'grants', label: '奖励', hint: '待选奖励', empty: '没有待选择的奖励' },
  { key: 'missions', label: '任务', hint: '任务奖励', empty: '没有待领取的任务奖励' },
  { key: 'events', label: '事件中心', hint: '活动奖励', empty: '没有未领的活动奖励' },
]
const GAME_KEYS = ['missions', 'grants', 'events']

function emptyGameSelection() {
  return { missions: new Set(), grants: new Set(), events: new Set() }
}

function pruneGameSelection(prev, gameClaims) {
  const next = emptyGameSelection()
  for (const key of GAME_KEYS) {
    const valid = new Set(((gameClaims && gameClaims[key] && gameClaims[key].items) || []).map((item) => String(item.id)))
    next[key] = new Set([...(prev[key] || [])].filter((id) => valid.has(String(id))))
  }
  return next
}

function ClaimCheck({ checked, indeterminate = false, onChange, disabled = false, label, children }) {
  const ref = useRef(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = !!indeterminate
  }, [indeterminate])
  return (
    <label className="claim-check">
      <input
        ref={ref}
        type="checkbox"
        checked={!!checked}
        onChange={onChange}
        disabled={disabled}
        aria-label={label}
      />
      <span aria-hidden="true">{checked && !indeterminate ? <IconCheck size={11} /> : null}</span>
      {children}
    </label>
  )
}

function TaskMark({ task }) {
  if (!task.ok) return <span className="claim-mark is-fail">×</span>
  if (task.skipped) return <span className="claim-mark is-skip">－</span>
  return <span className="claim-mark is-ok">✓</span>
}

function GameIcon({ src }) {
  const [failed, setFailed] = useState(false)
  if (!src || failed) return null
  return (
    <img
      className="claim-game-icon"
      src={src}
      alt=""
      loading="lazy"
      draggable={false}
      onError={() => setFailed(true)}
    />
  )
}

function GoodsThumb({ src, type }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => { setFailed(false) }, [src])
  if (src && !failed) {
    return (
      <span className="claim-goods-thumb" aria-hidden="true">
        <img src={src} alt="" loading="lazy" draggable={false} onError={() => setFailed(true)} />
      </span>
    )
  }
  const kind = type === 'skin' ? 'is-skin' : type === 'champion' ? 'is-champion' : 'is-other'
  return (
    <span className={`claim-goods-thumb is-glyph ${kind}`} aria-hidden="true">
      <i />
    </span>
  )
}

function ResultDialog({ result, onClose }) {
  if (!result) return null
  const groups = splitTasksByCategory(result.tasks || [])
  const failed = result.failed || []
  const title = result.ok ? '领取完成' : `领取完成：${result.counts.succeeded} 项成功，${result.counts.failed} 项失败`
  const renderGroup = (label, tasks, shortLabel = false) => {
    if (!tasks.length) return null
    return (
      <section className="claim-result-group">
        <div className="claim-result-group-title">{label}<span>{tasks.length}</span></div>
        <div className="claim-result-list">
          {tasks.map((task, index) => {
            const text = taskDisplay(task)
            return (
              <div key={`${task.key}-${index}`} className={`claim-result-row ${task.ok ? 'is-ok' : 'is-fail'}`}>
                <TaskMark task={task} />
                <span className="claim-result-label">{shortLabel ? text.name : text.label}</span>
                <span className="claim-result-summary">{text.detail}</span>
              </div>
            )
          })}
        </div>
      </section>
    )
  }
  return (
    <Overlay code={result.ok ? 'CLAIM // DONE' : 'CLAIM // PARTIAL'} title={title} meta="逐项核对结果" onClose={onClose} className="claim-modal">
      <div className="claim-result-hero">
        <div><small>成功</small><b>{result.counts.succeeded}</b></div>
        <div className={failed.length ? 'is-fail' : ''}><small>失败</small><b>{result.counts.failed}</b></div>
        <span>失败项目不会影响其他项目；失败的可以稍后刷新再试。</span>
      </div>
      {renderGroup('每日领取', groups.free)}
      {renderGroup('游戏内奖励', groups.game)}
      {renderGroup('赏金魄罗商店', groups.shop, true)}
      <footer className="claim-modal-foot">
        <button type="button" className="claim-primary" onClick={onClose}>完成</button>
      </footer>
    </Overlay>
  )
}

function ShopConfirmDialog({ cost, wallet, busy, onClose, onConfirm }) {
  if (!cost || !cost.count) return null
  return (
    <Overlay code="SHOP // CONFIRM" title={`确认批量购买 ${cost.count} 件商品`} meta="整批只确认这一次" onClose={busy ? undefined : onClose} className="claim-modal">
      <div className="claim-confirm-list">
        {cost.selections.map((item) => (
          <div key={item.goodsId} className="claim-confirm-row">
            <span>{item.name}</span>
            <b>×{item.quantity}</b>
          </div>
        ))}
      </div>
      <div className="claim-confirm-total">
        <span>预计花费</span>
        <b>{cost.silver ? `赏银 ${formatNumber(cost.silver)}` : ''}{cost.silver && cost.gold ? ' + ' : ''}{cost.gold ? `赏金 ${formatNumber(cost.gold)}` : ''}</b>
        <small>当前余额：赏银 {formatNumber(wallet.silver)} · 赏金 {formatNumber(wallet.gold)}</small>
      </div>
      <p className="claim-note">会按列表顺序逐件提交并核对扣款；某件失败或余额不足时立即停止，后面的商品不再兑换。</p>
      <footer className="claim-modal-foot">
        <button type="button" className="btn" onClick={onClose} disabled={busy}>取消</button>
        <button type="button" className="claim-primary" onClick={onConfirm} disabled={busy}>{busy ? <span className="spin" /> : null} 确认购买</button>
      </footer>
    </Overlay>
  )
}

function AutoExchangeDialog({ mode, initialRows, shopItems, wallet, onClose, onSave, onLoadSelection }) {
  const [rows, setRows] = useState(() => (initialRows || []).map((row) => ({
    goodsId: Number(row.goodsId),
    name: row.name || '',
    quantity: Math.max(1, Math.floor(Number(row.quantity) || 1)),
  })))
  const [dragIndex, setDragIndex] = useState(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const editing = mode === 'edit'

  const detailOf = useCallback((row) => (shopItems || []).find((item) => Number(item.goodsId) === Number(row.goodsId)) || null, [shopItems])
  const limitOf = useCallback((row) => {
    const detail = detailOf(row)
    if (!detail) return 1
    const limit = goodsQuantityLimit(detail)
    return limit > 0 ? limit : 1
  }, [detailOf])
  const cleanRows = useCallback(() => rows.map((row) => {
    const detail = detailOf(row)
    return {
      goodsId: Number(row.goodsId),
      name: (detail && detail.name) || row.name || '',
      quantity: Math.min(limitOf(row), Math.max(1, Math.floor(Number(row.quantity) || 1))),
    }
  }), [rows, detailOf, limitOf])

  const changeQty = useCallback((row, delta) => {
    setRows((prev) => prev.map((item) => Number(item.goodsId) !== Number(row.goodsId) ? item : {
      ...item,
      quantity: Math.min(limitOf(item), Math.max(1, (Number(item.quantity) || 1) + delta)),
    }))
  }, [limitOf])
  const removeRow = useCallback((row) => {
    setRows((prev) => prev.filter((item) => Number(item.goodsId) !== Number(row.goodsId)))
  }, [])
  const onDragStart = useCallback((event, index) => {
    setDragIndex(index)
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData('text/plain', String(index))
    }
  }, [])
  const onDragOver = useCallback((event, index) => {
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
    if (dragIndex == null || dragIndex === index) return
    setRows((prev) => moveListItem(prev, dragIndex, index))
    setDragIndex(index)
  }, [dragIndex])
  const endDrag = useCallback(() => setDragIndex(null), [])
  const cost = useMemo(() => buildAutoExchangeCost(rows, shopItems), [rows, shopItems])

  const handleSave = async () => {
    if (saving || !rows.length) return
    setError('')
    setSaving(true)
    try {
      const result = await onSave(cleanRows())
      if (result && result.ok === false) setError(result.error || '保存失败')
    } catch (event) {
      setError((event && event.message) || '保存失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Overlay code="SHOP // AUTO CONFIG" title={editing ? '已保存的自动兑换配置' : '保存为启动自动兑换'} meta="拖动调整顺序 · 失败即停" onClose={saving ? undefined : onClose} className="claim-modal claim-auto-modal">
      <div className="claim-auto-head">
        <p className="claim-note is-strong">启动自动兑换时按下面的顺序从上往下逐件兑换；如果余额不足或某一件失败，就立即停止，后面的不再兑换。</p>
        <span>需要在每日签到下拉里勾选「赏金魄罗商店兑换」并开启自动签到才会生效。</span>
      </div>
      {rows.length ? (
        <div className="claim-auto-list">
          {rows.map((row, index) => {
            const detail = detailOf(row)
            const name = (detail && detail.name) || row.name || `商品 ${row.goodsId}`
            const sub = detail
              ? (detail.targetName ? `对应：${detail.targetName}` : (detail.desc || '商城道具'))
              : '当前商店目录中未找到'
            const limit = limitOf(row)
            const qty = Math.min(limit, Math.max(1, Number(row.quantity) || 1))
            const unavailable = !detail || !detail.exchangeable
            return (
              <div
                key={row.goodsId}
                className={`claim-auto-row${dragIndex === index ? ' is-dragging' : ''}${unavailable ? ' is-unavailable' : ''}`}
                draggable={!saving}
                onDragStart={(event) => onDragStart(event, index)}
                onDragOver={(event) => onDragOver(event, index)}
                onDrop={(event) => { event.preventDefault(); endDrag() }}
                onDragEnd={endDrag}
              >
                <span className="claim-auto-handle" title="拖动调整兑换顺序" aria-hidden="true">⋮⋮</span>
                <span className="claim-auto-index">{index + 1}</span>
                <GoodsThumb src={detail && detail.image} type={detail && detail.fragmentType} />
                <div className="claim-auto-info">
                  <b title={name}>{name}</b>
                  <span title={sub}>{sub}{unavailable ? (detail ? ` · ${detail.reason}` : '') : ''}</span>
                </div>
                <div className="claim-auto-price">
                  <b>{detail ? formatNumber(detail.price) : '—'}</b>
                  <small>{detail ? currencyLabel(detail.currency) : '单价'}</small>
                </div>
                <div className="claim-qty" aria-label="兑换数量">
                  <button type="button" onClick={() => changeQty(row, -1)} disabled={saving || qty <= 1 || limit <= 1} aria-label="减少数量">−</button>
                  <b>{qty}</b>
                  <button type="button" onClick={() => changeQty(row, 1)} disabled={saving || qty >= limit || limit <= 1} aria-label="增加数量">＋</button>
                </div>
                <button type="button" className="claim-auto-remove" onClick={() => removeRow(row)} disabled={saving} aria-label="移除该商品" title="移除">×</button>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="claim-unavailable">还没有选择要自动兑换的商品</div>
      )}
      <div className="claim-confirm-total">
        <span>共 {cost.count} 件</span>
        <b>{cost.silver ? `赏银 ${formatNumber(cost.silver)}` : ''}{cost.silver && cost.gold ? ' + ' : ''}{cost.gold ? `赏金 ${formatNumber(cost.gold)}` : ''}{!cost.silver && !cost.gold ? '—' : ''}</b>
        <small>当前余额：赏银 {formatNumber(wallet.silver)} · 赏金 {formatNumber(wallet.gold)}（实际执行时以当时余额为准）</small>
      </div>
      {error ? <div className="claim-bar is-error" role="alert"><span>{error}</span></div> : null}
      <footer className="claim-modal-foot">
        {editing && onLoadSelection ? (
          <button type="button" className="btn" onClick={() => onLoadSelection(cleanRows())} disabled={saving || !rows.length}>载入到本次勾选</button>
        ) : null}
        <div className="spacer" />
        <button type="button" className="btn" onClick={onClose} disabled={saving}>取消</button>
        <button type="button" className="claim-primary" onClick={handleSave} disabled={saving || !rows.length}>{saving ? <span className="spin" /> : null} {editing ? '保存修改' : '保存配置'}</button>
      </footer>
    </Overlay>
  )
}

export default function ClaimPage({ api, visible = true, connected = true, status, onRefresh, onElevate, refreshToken = 0 }) {
  const client = api || (typeof window !== 'undefined' ? window.lol : null)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState('')
  const [result, setResult] = useState(null)
  const [queue, setQueue] = useState({ active: false, activeJobId: null, jobs: [] })
  const [queueCollapsed, setQueueCollapsed] = useState(false)
  const [queueRefreshing, setQueueRefreshing] = useState(false)
  const [confirmShop, setConfirmShop] = useState(null)
  const [selectedGoods, setSelectedGoods] = useState(() => new Map())
  const [gameSelected, setGameSelected] = useState(emptyGameSelection)
  const [gameRefreshing, setGameRefreshing] = useState('')
  const [savedGoods, setSavedGoods] = useState([])
  const [autoDialog, setAutoDialog] = useState(null)
  const [showActivity, setShowActivity] = useState(false)

  const mountedRef = useRef(true)
  const loadingRef = useRef(false)
  const savedInitRef = useRef(false)
  const enteredRef = useRef(false)
  const seenFinishedRef = useRef(new Set())

  const load = useCallback(async (force = false) => {
    if (!client || !client.claimOverview || loadingRef.current) return
    loadingRef.current = true
    setLoading(true)
    setError('')
    try {
      const response = await client.claimOverview({ force: !!force })
      if (!mountedRef.current) return
      if (!response || !response.ok) {
        const message = (response && response.error) || '读取领取状态失败'
        setError(message)
        reportRefresh('claim', { ok: false, note: message })
        return
      }
      const next = response.data
      reportRefresh('claim', { ok: true, note: '领取状态已更新' })
      setData(next)
      setGameSelected((prev) => pruneGameSelection(prev, next.gameClaims || {}))
      if (!savedInitRef.current) {
        savedInitRef.current = true
        setSavedGoods(Array.isArray(next.exchangeConfig) ? next.exchangeConfig.map((item) => ({ ...item, quantity: Math.max(1, Number(item.quantity) || 1) })) : [])
      }
      const items = (next.shop && next.shop.items) || []
      setSelectedGoods((prev) => {
        if (!prev.size) return prev
        const map = new Map()
        for (const [id, qty] of prev) {
          const item = items.find((row) => Number(row.goodsId) === Number(id))
          const safeQty = clampQuantity(item, qty)
          if (safeQty) map.set(Number(id), safeQty)
        }
        return map
      })
    } catch (event) {
      const message = (event && event.message) || '读取领取状态失败'
      if (mountedRef.current) setError(message)
      reportRefresh('claim', { ok: false, note: message })
    } finally {
      loadingRef.current = false
      if (mountedRef.current) setLoading(false)
    }
  }, [client])

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  useEffect(() => {
    // 连接成功后就在后台预取；每次切到领取页且已有数据时静默刷新一次，不挡着看旧数据
    if (!visible) {
      enteredRef.current = false
      if (connected && !data && !loadingRef.current) load(false)
      return
    }
    if (!connected) return
    const entering = !enteredRef.current
    enteredRef.current = true
    if (!loadingRef.current && (entering || !data)) load(entering && !!data)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, connected])

  useEffect(() => {
    if (!notice) return undefined
    const timer = setTimeout(() => setNotice(''), 4500)
    return () => clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    if (!client) return undefined
    let alive = true
    const applyQueue = (next, initial = false) => {
      if (!alive || !next || !Array.isArray(next.jobs)) return
      setQueue(next)
      let finished = false
      for (const job of next.jobs) {
        if (!job || !job.finishedAt) continue
        if (!seenFinishedRef.current.has(job.id)) {
          seenFinishedRef.current.add(job.id)
          if (!initial) finished = true
        }
      }
      if (finished) {
        setQueueRefreshing(true)
        Promise.resolve(load(true)).finally(() => {
          if (alive) setQueueRefreshing(false)
        })
      }
    }
    if (client.claimQueueGet) {
      client.claimQueueGet().then((response) => {
        if (alive && response && response.ok && response.data) applyQueue(response.data, true)
      }).catch(() => {})
    }
    const off = client.onClaimQueueUpdate ? client.onClaimQueueUpdate((state) => applyQueue(state, false)) : null
    return () => {
      alive = false
      if (typeof off === 'function') off()
    }
  }, [client, load, visible])

  const run = useCallback(async (actions, extra = {}) => {
    if (!client || !client.claimRun) return
    setNotice('')
    try {
      const response = await client.claimRun({ actions, ...extra })
      if (!mountedRef.current) return
      if (!response || !response.ok) {
        setNotice((response && response.error) || '领取失败，请稍后重试')
        return
      }
      if (client.claimQueueGet) {
        const state = await client.claimQueueGet().catch(() => null)
        if (mountedRef.current && state && state.ok && state.data && Array.isArray(state.data.jobs)) setQueue(state.data)
      }
    } catch (event) {
      if (mountedRef.current) setNotice((event && event.message) || '领取失败，请稍后重试')
    }
  }, [client])

  const refresh = useCallback(() => {
    if (onRefresh) onRefresh()
    load(true)
  }, [onRefresh, load])

  const refreshGame = useCallback(async (section = '') => {
    if (!client || !client.claimGameList || gameRefreshing || busy) return
    setGameRefreshing(section || 'all')
    try {
      const response = await client.claimGameList()
      if (!mountedRef.current) return
      if (!response || !response.ok) {
        const message = (response && response.error) || '刷新游戏内奖励失败'
        setNotice(message)
        reportRefresh('claim', { ok: false, note: message })
        return
      }
      const nextClaims = response.data || {}
      setData((prev) => (prev ? { ...prev, gameClaims: nextClaims } : prev))
      setGameSelected((prev) => pruneGameSelection(prev, nextClaims))
      if (!section) reportRefresh('claim', { ok: true, note: '领取状态与游戏内奖励已更新' })
      if (section) {
        const meta = GAME_SECTIONS.find((item) => item.key === section)
        setNotice(`${meta ? meta.label : '游戏内奖励'}已刷新`)
      }
    } catch (event) {
      const message = (event && event.message) || '刷新游戏内奖励失败'
      if (mountedRef.current) setNotice(message)
      reportRefresh('claim', { ok: false, note: message })
    } finally {
      if (mountedRef.current) setGameRefreshing('')
    }
  }, [client, gameRefreshing, busy])

  // 顶栏全局刷新：重新读取领取总览与游戏内奖励（即使当前不在本页也刷新）
  useEffect(() => {
    if (!refreshToken || connected === false) return
    load(true)
    refreshGame('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshToken])

  const toggleGameItem = useCallback((section, id, checked) => {
    setGameSelected((prev) => {
      const next = new Set(prev[section] || [])
      if (checked) next.add(String(id))
      else next.delete(String(id))
      return { ...prev, [section]: next }
    })
  }, [])

  const toggleGameAll = useCallback((section, items, checked) => {
    setGameSelected((prev) => ({
      ...prev,
      [section]: checked ? new Set(items.map((item) => String(item.id))) : new Set(),
    }))
  }, [])

  const claimGameSection = useCallback((section) => {
    const ids = [...(gameSelected[section] || [])]
    if (!ids.length) return
    run([section], { selection: { [section]: ids } }, section)
  }, [gameSelected, run])

  const signin = data && data.signin && data.signin.ok ? data.signin : null
  const chest = data && data.chest && data.chest.ok ? data.chest : null
  const wallet = data && data.wallet && data.wallet.ok ? data.wallet : { ok: false, silver: 0, gold: 0, summonerLevel: 0 }
  const tasks = data && data.tasks && data.tasks.ok ? data.tasks.items || [] : []
  const shopItems = data && data.shop && data.shop.ok ? data.shop.items || [] : []
  const gameClaims = (data && data.gameClaims) || {}
  const claimableCount = countClaimable(data)

  const cost = useMemo(() => buildShopCost(shopItems, selectedGoods), [shopItems, selectedGoods])
  const activeJobs = (queue.jobs || []).filter((job) => job.status === 'queued' || job.status === 'running')
  const actionPending = useCallback(
    (action) => activeJobs.some((job) => (job.tasks || []).some((task) => task.action === action && (task.status === 'queued' || task.status === 'running'))),
    [activeJobs]
  )
  const freePending = FREE_ACTIONS.some((action) => actionPending(action))
  const giftPending = actionPending('signin') || actionPending('tiers')
  const chestPending = actionPending('chest')
  const queueOpen = (queue.jobs || []).length > 0 && !queueCollapsed
  const openQueueJob = useCallback((job) => {
    if (!job) return
    setResult({ ...job, tasks: (job.tasks || []).map((task) => ({ ...task, ok: task.ok !== false })) })
  }, [])
  const buyable = shopItems.filter((item) => item.exchangeable && goodsQuantityLimit(item) > 0)
  const allBuyableSelected = buyable.length > 0 && buyable.every((item) => selectedGoods.has(Number(item.goodsId)))

  const toggleGoods = useCallback((item, checked) => {
    const id = Number(item.goodsId)
    setSelectedGoods((prev) => {
      const next = new Map(prev)
      if (checked) next.set(id, clampQuantity(item, 1))
      else next.delete(id)
      return next
    })
  }, [])

  const changeQty = useCallback((item, delta) => {
    const id = Number(item.goodsId)
    setSelectedGoods((prev) => {
      if (!prev.has(id)) return prev
      const next = new Map(prev)
      const qty = clampQuantity(item, (prev.get(id) || 1) + delta)
      if (qty) next.set(id, qty)
      return next
    })
  }, [])

  const toggleAllBuyable = useCallback(() => {
    setSelectedGoods((prev) => {
      if (allBuyableSelected) return new Map()
      const next = new Map()
      for (const item of buyable) next.set(Number(item.goodsId), clampQuantity(item, 1))
      return next
    })
  }, [allBuyableSelected, buyable])

  const loadSavedSelection = useCallback((rows) => {
    const source = Array.isArray(rows) ? rows : savedGoods
    const next = new Map()
    for (const saved of source) {
      const item = shopItems.find((row) => Number(row.goodsId) === Number(saved.goodsId))
      const qty = clampQuantity(item, saved.quantity)
      if (item && item.exchangeable && qty) next.set(Number(item.goodsId), qty)
    }
    setSelectedGoods(next)
    setAutoDialog(null)
  }, [savedGoods, shopItems])

  const openSaveAuto = useCallback(() => {
    const rows = shopItems
      .filter((item) => selectedGoods.has(Number(item.goodsId)))
      .map((item) => ({
        goodsId: Number(item.goodsId),
        name: item.name,
        quantity: clampQuantity(item, selectedGoods.get(Number(item.goodsId))) || 1,
      }))
    if (!rows.length) return
    setAutoDialog({ mode: 'new', rows })
  }, [shopItems, selectedGoods])

  const openSavedConfig = useCallback(() => {
    if (!savedGoods.length) return
    const rows = savedGoods.map((saved) => {
      const detail = shopItems.find((item) => Number(item.goodsId) === Number(saved.goodsId))
      const rawQty = Math.max(1, Math.floor(Number(saved.quantity) || 1))
      const qty = detail && detail.exchangeable ? (clampQuantity(detail, rawQty) || rawQty) : rawQty
      return { goodsId: Number(saved.goodsId), name: saved.name || (detail && detail.name) || '', quantity: qty }
    })
    setAutoDialog({ mode: 'edit', rows })
  }, [savedGoods, shopItems])

  const saveAutoConfig = useCallback(async (rows) => {
    if (!client || !client.poroConfig || !Array.isArray(rows) || !rows.length) {
      return { ok: false, error: '没有要保存的商品' }
    }
    setBusy('save-config')
    try {
      const response = await client.poroConfig({
        op: 'save',
        items: rows.map((row) => ({
          goodsId: Number(row.goodsId),
          name: row.name || '',
          quantity: Math.max(1, Math.floor(Number(row.quantity) || 1)),
        })),
      })
      if (!mountedRef.current) return { ok: false, error: '页面已关闭' }
      if (!response || !response.ok) return { ok: false, error: (response && response.error) || '保存失败' }
      const items = response.data && Array.isArray(response.data.items) ? response.data.items : rows
      setSavedGoods(items.map((item) => ({ ...item, quantity: Math.max(1, Number(item.quantity) || 1) })))
      setAutoDialog(null)
      setNotice(`已保存 ${items.length} 件商品，用于启动自动兑换；需要在设置里勾选「魄罗商店自动兑换」才会生效`)
      return { ok: true }
    } catch (event) {
      return { ok: false, error: (event && event.message) || '保存失败' }
    } finally {
      if (mountedRef.current) setBusy('')
    }
  }, [client])

  const openShopConfirm = useCallback(() => {
    if (!cost.count) return
    setConfirmShop(cost)
  }, [cost])

  const confirmShopPurchase = useCallback(async () => {
    const payload = confirmShop
    if (!payload) return
    setConfirmShop(null)
    await run(['shop'], { shopItems: payload.selections }, 'shop')
  }, [confirmShop, run])

  const pageHead = (
    <PageHead
      code="DAILY CLAIMS"
      en="REWARD CENTER"
      title="领取"
      meta={<p>喜庆魄罗的礼物、商城免费宝箱、赏金魄罗任务和商店、游戏内可领奖励都集中在这里；每项独立执行，失败不会影响其他项。</p>}
      actions={
        <>
          <button type="button" className="btn" onClick={() => setShowActivity(true)}>活动</button>
          <button type="button" className="btn primary" onClick={() => run(FREE_ACTIONS, {}, 'free')} disabled={!!busy || !connected || claimableCount === 0 || freePending}>
            {busy === 'free' || freePending ? <span className="spin" /> : null} 一键领取免费项
          </button>
        </>
      }
      strip={[
        { label: '今日可领', value: claimableCount, after: '项' },
        { label: '魄罗赏银', value: wallet.ok === false ? '—' : formatNumber(wallet.silver) },
        { label: '魄罗赏金', value: wallet.ok === false ? '—' : formatNumber(wallet.gold) },
        { label: '账号', value: accountLabel(data) },
      ]}
    />
  )

  if (!connected && !data) {
    return (
      <div className={`claim-page${queueOpen ? ' has-queue' : ''}`}>
        {pageHead}
        <ClaimQueueDock queue={queue} collapsed={queueCollapsed} refreshing={queueRefreshing} onToggle={() => setQueueCollapsed((value) => !value)} onOpenJob={openQueueJob} />
        <div className="claim-offline">
          <NotConnected status={status} onRefresh={refresh} onElevate={onElevate} busy={loading} hint="启动客户端并登录后，这里会显示今天可以领取的内容。" />
        </div>
      </div>
    )
  }

  return (
    <div className={`claim-page${queueOpen ? ' has-queue' : ''}`}>
      {pageHead}
      <ClaimQueueDock queue={queue} collapsed={queueCollapsed} refreshing={queueRefreshing} onToggle={() => setQueueCollapsed((value) => !value)} onOpenJob={openQueueJob} />

      {error ? (
        <div className="claim-bar is-error" role="alert">
          <span>{error}</span>
          <button type="button" className="claim-link" onClick={() => load(true)} disabled={loading}>重试</button>
        </div>
      ) : null}
      {notice ? (
        <div className="claim-bar is-amber" role="status">
          <span>{notice}</span>
          <button type="button" className="claim-close" onClick={() => setNotice('')} aria-label="关闭提示">×</button>
        </div>
      ) : null}
      {data && !data.credential ? (
        <div className="claim-bar is-warn">
          <span>未取得腾讯登录态，喜庆魄罗、商城宝箱和商店暂时只能查看不可领取；游戏内奖励仍会尝试读取。</span>
        </div>
      ) : null}

      {!data && loading ? (
        <div className="claim-scroll"><div className="claim-loading">正在读取领取状态…</div></div>
      ) : !data && error ? (
        <div className="claim-empty">
          <StateView tone="error" title="读取领取状态失败" hint={error} action={<button type="button" className="btn" onClick={refresh}>重新读取</button>} />
        </div>
      ) : data ? (
        <div className="claim-scroll">
          <div className="claim-top-grid">
            <section className="claim-card claim-card-gift">
              <header className="claim-card-head">
                <div>
                  <span className="claim-card-code">GIFT // FESTIVE PORO</span>
                  <h3>喜庆魄罗的礼物</h3>
                </div>
                <span className={`claim-state-dot ${signin && signin.signedToday ? 'is-done' : 'is-ready'}`} />
              </header>
              {signin ? (
                <>
                  <div className="claim-gift-summary">
                    <div><small>本月已签</small><b>{signin.days}<em>天</em></b></div>
                    <span className={signin.signedToday ? 'is-done' : 'is-ready'}>{signin.signedToday ? '今日已签到' : '今日还未签到'}</span>
                  </div>
                  <div className="claim-tier-list">
                    {(signin.tiers || []).map((tier) => {
                      const state = tier.received ? 'done' : tier.claimable ? 'ready' : !tier.unlocked ? 'locked' : 'open'
                      const label = state === 'done' ? '已领' : state === 'locked' ? '未解锁' : '未领'
                      return (
                        <span key={tier.stage} className={`claim-tier is-${state}`} title={`第 ${tier.stage} 天：${tier.rewards}`}>
                          {tier.stage}天 · {label}
                        </span>
                      )
                    })}
                  </div>
                  <div className="claim-card-foot">
                    <span className="claim-hint">
                      {signin.initialReward ? `掌盟档：${signin.initialReward}${signin.initialFinished ? '（已领）' : ''}` : '累计登录解锁档位'}
                      {(signin.tiers || []).find((tier) => tier.claimable) ? ` · 当前档位：第 ${(signin.tiers || []).find((tier) => tier.claimable).stage} 天` : ''}
                    </span>
                    <div className="claim-card-actions">
                      {!signin.signedToday ? (
                        <button type="button" className="claim-primary" onClick={() => run(['signin', 'tiers'], {}, 'gift')} disabled={!!busy || giftPending}>
                          {busy === 'gift' || giftPending ? <span className="spin" /> : null} 签到并领档
                        </button>
                      ) : (signin.tiers || []).some((tier) => tier.claimable) ? (
                        <button type="button" className="claim-primary" onClick={() => run(['tiers'], {}, 'gift')} disabled={!!busy || giftPending}>
                          {busy === 'gift' || giftPending ? <span className="spin" /> : null} 领取可领档位
                        </button>
                      ) : (
                        <span className="claim-done-chip">今日已完成</span>
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <StateView title="喜庆魄罗礼物暂不可用" hint={(data.signin && data.signin.error) || '接口暂时没有返回数据'} />
              )}
            </section>

            <section className="claim-card claim-card-chest">
              <header className="claim-card-head">
                <div>
                  <span className="claim-card-code">SHOP // DAILY CHEST</span>
                  <h3>商城每日免费宝箱</h3>
                </div>
                <span className={`claim-state-dot ${chest && chest.claimable ? 'is-ready' : 'is-done'}`} />
              </header>
              {chest ? (
                <>
                  <div className="claim-chest-main">
                    <div><small>今日状态</small><b className={chest.claimable ? 'is-ready' : 'is-done'}>{chest.claimable ? '可以领取' : '今日已领取'}</b></div>
                    <span>必得 10~1000 蓝色精粹</span>
                  </div>
                  <div className="claim-chest-progress">
                    <span>今日剩余次数</span>
                    <b>{chest.claimable ? Math.max(0, Number(chest.userLeft) || 1) : 0} / 1</b>
                  </div>
                  <div className="claim-card-foot">
                    <span className="claim-hint">领取后会重新核对商城剩余次数。</span>
                    <div className="claim-card-actions">
                      {chest.claimable ? (
                        <button type="button" className="claim-primary" onClick={() => run(['chest'], {}, 'chest')} disabled={!!busy || chestPending}>
                          {busy === 'chest' || chestPending ? <span className="spin" /> : null} 立即领取
                        </button>
                      ) : (
                        <span className="claim-done-chip">今天已领完</span>
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <StateView title="每日宝箱暂不可用" hint={(data.chest && data.chest.error) || '接口暂时没有返回数据'} />
              )}
            </section>
          </div>

          <Panel
            code="SHOP"
            title="赏金魄罗商店"
            en="BOUNTY PORO SHOP"
            meta={`可兑换 ${shopItems.filter((item) => item.exchangeable).length} 件 · 赏金任务 ${tasks.length} 条`}
            className="claim-panel claim-panel-shop"
            bodyClassName="claim-panel-body"
          >
            <div className="claim-shop-layout">
              <div className="claim-shop-goods">
                <div className="claim-shop-tools">
                  <span className="claim-shop-tools-title">商店商品</span>
                  <button type="button" className="claim-small-btn" onClick={toggleAllBuyable} disabled={!buyable.length}>{allBuyableSelected ? '取消全选' : '全选可买'}</button>
                  {savedGoods.length ? (
                    <button type="button" className="claim-small-btn" onClick={openSavedConfig}>已保存的兑换配置（{savedGoods.length}）</button>
                  ) : null}
                </div>
                {data.shop && data.shop.ok ? (
                  shopItems.length ? (
                    <div className="claim-goods-list">
                      {shopItems.map((item) => {
                        const id = Number(item.goodsId)
                        const selected = selectedGoods.has(id)
                        const qty = selectedGoods.get(id) || 0
                        return (
                          <div key={id} className={`claim-goods-row ${item.exchangeable ? '' : 'is-disabled'} ${selected ? 'is-selected' : ''}`}>
                            <label className="claim-check">
                              <input
                                type="checkbox"
                                checked={selected}
                                disabled={!item.exchangeable || !goodsQuantityLimit(item)}
                                onChange={(event) => toggleGoods(item, event.target.checked)}
                                aria-label={`选择 ${item.name}`}
                              />
                              <span aria-hidden="true">{selected ? <IconCheck size={11} /> : null}</span>
                            </label>
                            <GoodsThumb src={item.image} type={item.fragmentType} />
                            <div className="claim-goods-main">
                              <b title={item.name}>{item.name}</b>
                              <span>
                                {item.targetName ? `对应：${item.targetName}` : (item.desc || (item.fragmentType ? '可兑换碎片' : '商城道具'))}
                              </span>
                              <div className="claim-goods-meta">
                                <span className="claim-goods-price">
                                  <b>{formatNumber(item.price)}</b>
                                  <small>{currencyLabel(item.currency)}</small>
                                </span>
                                <span className="claim-goods-limit">可购买 {item.limitLeft}</span>
                                {item.fragmentNeed > 0 && item.fragmentCount != null ? (
                                  <span className="claim-goods-count" title={`已拥有碎片 ${item.fragmentCount} / 升级需要 ${item.fragmentNeed}`}>
                                    {item.fragmentCount}/{item.fragmentNeed}
                                  </span>
                                ) : null}
                                {item.targetName ? (
                                  <span className={`claim-owned ${item.targetOwnedKnown ? (item.targetOwned ? 'is-owned' : 'is-unowned') : 'is-unknown'}`}>
                                    {item.targetOwnedKnown ? (item.targetOwned ? '已拥有' : '未拥有') : '归属未知'}
                                  </span>
                                ) : null}
                              </div>
                            </div>
                            <div className="claim-goods-state">
                              {item.exchangeable ? (
                                selected ? (
                                  <div className="claim-qty">
                                    <button type="button" onClick={() => changeQty(item, -1)} disabled={qty <= 1 || !!busy} aria-label="减少数量">−</button>
                                    <b>{qty}</b>
                                    <button type="button" onClick={() => changeQty(item, 1)} disabled={qty >= goodsQuantityLimit(item) || !!busy} aria-label="增加数量">＋</button>
                                  </div>
                                ) : (
                                  <span className="claim-goods-ok">可兑换</span>
                                )
                              ) : (
                                <span className="claim-goods-off" title={item.reason}>{item.reason}</span>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  ) : (
                    <div className="claim-unavailable">当前商店没有商品</div>
                  )
                ) : (
                  <div className="claim-unavailable">商店目录暂不可用：{(data.shop && data.shop.error) || '接口未返回数据'}</div>
                )}
              </div>

              <aside className="claim-shop-side">
                <section className="claim-tasks-strip">
                  <div className="claim-tasks-strip-head">
                    <b>赏金魄罗任务</b>
                    <span>完成后自动发放赏银 · 仅查看进度</span>
                  </div>
                  {data.tasks && data.tasks.ok ? (
                    tasks.length ? (
                      <div className="claim-task-strip-list">
                        {tasks.map((task) => {
                          const percent = Math.min(100, Math.round(((Number(task.progress) || 0) / Math.max(1, Number(task.target) || 1)) * 100))
                          return (
                            <div key={task.id} className={`claim-task-chip ${task.completed ? 'is-done' : ''}`}>
                              <div className="claim-task-chip-head">
                                <b title={task.title}>{task.title}</b>
                                <span className={task.completed ? 'is-done' : 'is-open'}>{task.completed ? '已完成' : '进行中'}</span>
                              </div>
                              <div className="claim-task-bar" aria-label={`进度 ${task.progress}/${task.target}`}>
                                <i style={{ width: `${percent}%` }} />
                              </div>
                              <div className="claim-task-chip-foot">
                                <span>{Math.min(Number(task.progress) || 0, Number(task.target) || 1)} / {task.target}</span>
                                <span className="claim-task-rewards">{(task.rewards || []).join('、') || '完成后自动发放'}</span>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    ) : (
                      <div className="claim-unavailable">当前没有赏金魄罗任务</div>
                    )
                  ) : (
                    <div className="claim-unavailable">任务状态暂不可用：{(data.tasks && data.tasks.error) || '接口未返回数据'}</div>
                  )}
                </section>

                <section className="claim-game-side">
                  <div className="claim-game-side-head">
                    <b>游戏内奖励</b>
                    <span>奖励 / 任务 / 事件中心 · 勾选后逐项领取，点顶栏「刷新」统一更新</span>
                  </div>
                  <div className="claim-game-grid">
                    {GAME_SECTIONS.map((section) => {
                      const info = gameClaims[section.key] || { available: false, items: [], reason: '尚未读取' }
                      const items = info.items || []
                      const selectedSet = gameSelected[section.key] || new Set()
                      const selectedCount = items.filter((item) => selectedSet.has(String(item.id))).length
                      const allSelected = items.length > 0 && selectedCount === items.length
                      const partial = selectedCount > 0 && !allSelected
                      return (
                        <div key={section.key} className="claim-game-col">
                          <div className="claim-game-head">
                            <div>
                              <b>{section.label}</b>
                              <em>{info.available ? `${items.length} 项` : '不可用'}</em>
                              <span className="claim-game-hint">{section.hint}</span>
                            </div>
                          </div>
                          <div className="claim-game-tools">
                            <ClaimCheck
                              checked={allSelected}
                              indeterminate={partial}
                              onChange={(event) => toggleGameAll(section.key, items, event.target.checked)}
                              disabled={!info.available || !items.length || !!busy || !!gameRefreshing}
                              label={`全选${section.label}`}
                            >
                              <span className="claim-game-selectall-text">{allSelected ? '取消全选' : '全选'}</span>
                            </ClaimCheck>
                            <div className="spacer" />
                            <button type="button" className="claim-primary claim-small-primary" onClick={() => claimGameSection(section.key)} disabled={!selectedCount || !!busy || !!gameRefreshing || actionPending(section.key)}>
                              {busy === section.key || actionPending(section.key) ? <span className="spin" /> : null} 领取{selectedCount ? ` (${selectedCount})` : ''}
                            </button>
                          </div>
                          {!info.available ? (
                            <div className="claim-unavailable">{info.reason || '当前客户端没有这个领取入口'}</div>
                          ) : items.length ? (
                            <div className="claim-game-list">
                              {items.map((item) => {
                                const id = String(item.id)
                                const checked = selectedSet.has(id)
                                const icons = gameItemIcons(item)
                                return (
                                  <div key={id} className={`claim-game-item ${checked ? 'is-selected' : ''}`}>
                                    <ClaimCheck
                                      checked={checked}
                                      onChange={(event) => toggleGameItem(section.key, id, event.target.checked)}
                                      disabled={!!busy || !!gameRefreshing}
                                      label={`选择 ${item.title}`}
                                    />
                                    {icons.length ? (
                                      <div className="claim-game-icons" aria-hidden="true">
                                        {icons.slice(0, 3).map((src, index) => <GameIcon key={`${src}-${index}`} src={src} />)}
                                        {icons.length > 3 ? <span className="claim-game-more">+{icons.length - 3}</span> : null}
                                      </div>
                                    ) : null}
                                    <div className="claim-game-item-body">
                                      <b title={item.title}>{item.title}</b>
                                      <span>
                                        {(item.rewards || []).map((reward) => reward.title || reward.name).filter(Boolean).join('、') || (item.unclaimedCount ? `${item.unclaimedCount} 项未领` : '可领取')}
                                      </span>
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                          ) : (
                            <div className="claim-unavailable">{section.empty}</div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </section>
              </aside>
            </div>
            <footer className="claim-shop-foot">
              <div className="claim-shop-cost">
                <span>已选 <b>{cost.count}</b> 件</span>
                <span className="claim-shop-sep" />
                <span>赏银 <b>{formatNumber(cost.silver)}</b></span>
                <span>赏金 <b>{formatNumber(cost.gold)}</b></span>
              </div>
              <div className="claim-shop-actions">
                <button type="button" className="btn" onClick={openSaveAuto} disabled={!cost.count || !!busy}>保存为启动自动兑换</button>
                <button type="button" className="claim-primary" onClick={openShopConfirm} disabled={!cost.count || !!busy || actionPending('shop')}>批量购买选中（{cost.count}）</button>
              </div>
            </footer>
          </Panel>
        </div>
      ) : null}

      {confirmShop ? (
        <ShopConfirmDialog cost={confirmShop} wallet={wallet} busy={busy === 'shop'} onClose={() => setConfirmShop(null)} onConfirm={confirmShopPurchase} />
      ) : null}
      {autoDialog ? (
        <AutoExchangeDialog
          mode={autoDialog.mode}
          initialRows={autoDialog.rows}
          shopItems={shopItems}
          wallet={wallet}
          onClose={() => setAutoDialog(null)}
          onSave={saveAutoConfig}
          onLoadSelection={autoDialog.mode === 'edit' ? loadSavedSelection : undefined}
        />
      ) : null}
      {result ? <ResultDialog result={result} onClose={() => setResult(null)} /> : null}
      {showActivity ? (
        <Overlay code="EVENTS" title="活动" meta="国服当前可参与的活动" onClose={() => setShowActivity(false)} className="claim-modal claim-activity-modal">
          <div className="claim-activity-wrap"><ActivityPage refreshToken={refreshToken} /></div>
        </Overlay>
      ) : null}
    </div>
  )
}
