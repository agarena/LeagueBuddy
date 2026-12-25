import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { IconCheck, IconChevronDown } from '../Icon.jsx'
import Overlay from '../deck/Overlay.jsx'
import ActivityPage from '../../pages/ActivityPage.jsx'
import { formatNumber, currencyLabel, clampQuantity, goodsQuantityLimit } from '../../lib/claim.js'
import { reportRefresh } from '../../lib/refreshStatus.js'
import {
  GAME_CATEGORIES,
  categoryState,
  normalizeCheckinConfig,
  summarizeRun,
  toggleCategory,
  toggleCategoryItem,
} from '../../lib/dailyCheckin.js'

function Check({ checked, indeterminate = false, onChange, disabled = false, label }) {
  const ref = useRef(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = !!indeterminate
  }, [indeterminate])
  return (
    <span className="dc-check">
      <input ref={ref} type="checkbox" checked={!!checked} onChange={onChange} disabled={disabled} aria-label={label} />
      <span aria-hidden="true">{checked && !indeterminate ? <IconCheck size={10} /> : indeterminate ? <i className="dc-check-dash" /> : null}</span>
    </span>
  )
}

function ShopThumb({ item }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => { setFailed(false) }, [item && item.image])
  if (item && item.image && !failed) {
    return <img className="dc-shop-thumb" src={item.image} alt="" loading="lazy" draggable={false} onError={() => setFailed(true)} />
  }
  return <span className="dc-shop-thumb is-empty" aria-hidden="true" />
}

export default function DailyCheckin({ api, connected = false, notify, refreshToken = 0, openSignal = 0 }) {
  const client = api || (typeof window !== 'undefined' ? window.lol : null)
  const [open, setOpen] = useState(false)
  const [config, setConfig] = useState(() => normalizeCheckinConfig(null))
  const [overview, setOverview] = useState(null)
  const [overviewLoading, setOverviewLoading] = useState(false)
  const [overviewError, setOverviewError] = useState('')
  const [saving, setSaving] = useState(false)
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState(null)
  const [notice, setNotice] = useState('')
  const [exchangeRows, setExchangeRows] = useState([])
  const [activityOpen, setActivityOpen] = useState(false)
  const wrapRef = useRef(null)
  const pendingJobRef = useRef(null)
  const exchangeInitRef = useRef(false)
  const mountedRef = useRef(true)
  const overviewAtRef = useRef(0)

  const notifySafe = useCallback((text) => { if (text && typeof notify === 'function') notify(text) }, [notify])

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const loadConfig = useCallback(async () => {
    if (!client || typeof client.claimAutoGet !== 'function') return
    try {
      const response = await client.claimAutoGet()
      if (!mountedRef.current || !response || !response.ok) return
      const data = response.data || {}
      if (data.config) setConfig(normalizeCheckinConfig(data.config))
      if (data.last && Array.isArray(data.last.tasks) && data.last.tasks.length) {
        const at = new Date(data.last.at || data.last.finishedAt || data.last.startedAt || 0)
        const today = new Date()
        const isToday = !Number.isNaN(at.getTime())
          && at.getFullYear() === today.getFullYear()
          && at.getMonth() === today.getMonth()
          && at.getDate() === today.getDate()
        if (isToday) setResult((prev) => prev || summarizeRun(data.last.tasks))
      }
    } catch {
      /* 读取失败保留默认配置 */
    }
  }, [client])

  const loadOverview = useCallback(async (force = false) => {
    if (!client || typeof client.claimOverview !== 'function') return
    if (!connected && !overview) return
    setOverviewLoading(true)
    setOverviewError('')
    try {
      const response = await client.claimOverview({ force: !!force })
      if (!mountedRef.current) return
      if (!response || !response.ok) {
        setOverviewError((response && response.error) || '读取签到状态失败')
        return
      }
      const data = response.data || {}
      setOverview(data)
      overviewAtRef.current = Date.now()
      reportRefresh('claim', { ok: true, note: '签到状态已更新' })
      if (!exchangeInitRef.current) {
        exchangeInitRef.current = true
        const rows = Array.isArray(data.exchangeConfig) ? data.exchangeConfig : []
        setExchangeRows(rows.map((row) => ({ goodsId: Number(row.goodsId), quantity: Math.max(1, Number(row.quantity) || 1) })))
      }
    } catch (event) {
      if (mountedRef.current) setOverviewError((event && event.message) || '读取签到状态失败')
    } finally {
      if (mountedRef.current) setOverviewLoading(false)
    }
  }, [client, connected, overview])

  useEffect(() => {
    loadConfig()
    if (connected) loadOverview(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected])

  useEffect(() => {
    if (!refreshToken) return
    loadConfig()
    if (connected) loadOverview(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshToken])

  useEffect(() => {
    if (!notice) return undefined
    const timer = setTimeout(() => setNotice(''), 5000)
    return () => clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    if (!openSignal) return
    setOpen(true)
    if (connected) loadOverview(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openSignal])

  // 打开面板时刷新一次状态（超过 30 秒才重新拉）
  useEffect(() => {
    if (!open || !connected) return
    if (Date.now() - overviewAtRef.current > 30000) loadOverview(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const finishRun = useCallback((tasks) => {
    pendingJobRef.current = null
    setRunning(false)
    const summary = summarizeRun(tasks || [])
    setResult(summary)
    if (connected) loadOverview(true)
    if (summary.failed) {
      const first = summary.failures[0]
      const detail = first && first.summary ? `（${first.label}：${first.summary}）` : (first ? `（${first.label}）` : '')
      notifySafe(`每日签到有 ${summary.failed} 项失败${detail}`)
    } else if (summary.total) {
      notifySafe(`每日签到完成：共 ${summary.total} 项`)
    }
  }, [connected, loadOverview, notifySafe])

  // 监听领取队列：本次手动签到任务完成时收尾
  useEffect(() => {
    if (!client || typeof client.onClaimQueueUpdate !== 'function') return undefined
    const off = client.onClaimQueueUpdate((state) => {
      const jobId = pendingJobRef.current
      if (!jobId || !state || !Array.isArray(state.jobs)) return
      const job = state.jobs.find((row) => row.id === jobId)
      if (!job) return
      if (job.status === 'completed' || job.status === 'partial' || job.status === 'failed') {
        finishRun(job.tasks || [])
      }
    })
    return typeof off === 'function' ? off : undefined
  }, [client, finishRun])

  useEffect(() => {
    if (!client || typeof client.onClaimAutoResult !== 'function') return undefined
    const off = client.onClaimAutoResult((payload) => {
      if (!mountedRef.current || !payload) return
      if (pendingJobRef.current) {
        finishRun(payload.tasks || [])
        return
      }
      const summary = summarizeRun(payload.tasks || [])
      if (summary.total) {
        setResult(summary)
        if (connected) loadOverview(true)
      }
    })
    return typeof off === 'function' ? off : undefined
  }, [client, connected, finishRun, loadOverview])

  const saveConfig = useCallback(async (next) => {
    const normalized = normalizeCheckinConfig(next)
    setConfig(normalized)
    if (!client || typeof client.claimAutoSave !== 'function') return
    setSaving(true)
    try {
      const response = await client.claimAutoSave(normalized)
      if (!mountedRef.current) return
      if (response && response.ok && response.data && response.data.config) {
        setConfig(normalizeCheckinConfig(response.data.config))
      } else {
        setNotice((response && response.error) || '保存签到设置失败')
      }
    } catch (event) {
      if (mountedRef.current) setNotice((event && event.message) || '保存签到设置失败')
    } finally {
      if (mountedRef.current) setSaving(false)
    }
  }, [client])

  const shopItems = (overview && overview.shop && overview.shop.ok && overview.shop.items) || []
  const buyable = useMemo(() => shopItems.filter((item) => item.exchangeable && goodsQuantityLimit(item) > 0), [shopItems])
  const wallet = (overview && overview.wallet && overview.wallet.ok) ? overview.wallet : { silver: 0, gold: 0 }
  const fragments = (overview && overview.fragments && overview.fragments.ok && overview.fragments.items) || []
  const gameClaims = (overview && overview.gameClaims) || {}
  const shopRowsMap = useMemo(() => {
    const map = new Map()
    for (const row of exchangeRows) map.set(Number(row.goodsId), Math.max(1, Number(row.quantity) || 1))
    return map
  }, [exchangeRows])

  const cleanExchangeRows = useCallback((rows) => rows
    .map((row) => {
      const item = shopItems.find((x) => Number(x.goodsId) === Number(row.goodsId))
      const qty = clampQuantity(item, row.quantity)
      return qty ? { goodsId: Number(row.goodsId), name: (item && item.name) || row.name || '', quantity: qty } : null
    })
    .filter(Boolean), [shopItems])

  // 收起面板（点外面空白处 / 按 Esc / 再点下拉）：把当前勾选与兑换清单再保存一次，避免刚改完就收起时丢设置
  const closePanel = useCallback(() => {
    setOpen(false)
    if (!client) return
    const next = normalizeCheckinConfig(config)
    if (typeof client.claimAutoSave === 'function') {
      client.claimAutoSave(next).catch(() => {})
    }
    if (typeof client.poroConfig === 'function' && shopItems.length) {
      client.poroConfig({ op: 'save', items: cleanExchangeRows(exchangeRows) }).catch(() => {})
    }
  }, [client, config, exchangeRows, shopItems, cleanExchangeRows])

  useEffect(() => {
    if (!open) return undefined
    const onKey = (event) => {
      if (event.key === 'Escape') closePanel()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, closePanel])

  const saveExchangeRows = useCallback(async (rows, nextConfig) => {
    const clean = cleanExchangeRows(rows)
    setExchangeRows(clean)
    const base = nextConfig || config
    const withShop = normalizeCheckinConfig({ ...base, actions: { ...base.actions, shop: clean.length > 0 } })
    setConfig(withShop)
    if (!client) return
    try {
      if (typeof client.poroConfig === 'function') await client.poroConfig({ op: 'save', items: clean })
      if (typeof client.claimAutoSave === 'function') await client.claimAutoSave(withShop)
    } catch (event) {
      if (mountedRef.current) setNotice((event && event.message) || '保存兑换清单失败')
    }
  }, [client, config, cleanExchangeRows])

  const toggleExchange = useCallback((item, checked) => {
    const id = Number(item.goodsId)
    const current = exchangeRowsMapRef.current
    let next
    if (checked) {
      const qty = clampQuantity(item, (current.get(id) || 0) || 1)
      if (!qty) return
      next = [...exchangeRows.filter((row) => Number(row.goodsId) !== id), { goodsId: id, quantity: qty }]
    } else {
      next = exchangeRows.filter((row) => Number(row.goodsId) !== id)
    }
    saveExchangeRows(next)
  }, [exchangeRows, saveExchangeRows])

  const changeExchangeQty = useCallback((item, delta) => {
    const id = Number(item.goodsId)
    const next = exchangeRows.map((row) => {
      if (Number(row.goodsId) !== id) return row
      const qty = clampQuantity(item, (Number(row.quantity) || 1) + delta)
      return qty ? { ...row, quantity: qty } : row
    })
    saveExchangeRows(next)
  }, [exchangeRows, saveExchangeRows])

  const exchangeRowsMapRef = useRef(shopRowsMap)
  exchangeRowsMapRef.current = shopRowsMap

  const runNow = useCallback(async () => {
    if (!client || typeof client.claimAutoRun !== 'function') return
    if (!connected) {
      notifySafe('客户端未连接，暂时无法签到')
      return
    }
    if (running) return
    setRunning(true)
    setNotice('')
    try {
      const response = await client.claimAutoRun({})
      if (!mountedRef.current) return
      if (!response || !response.ok) {
        setRunning(false)
        notifySafe((response && response.error) || '每日签到失败，请稍后重试')
        return
      }
      const data = response.data || {}
      if (data.queued) {
        pendingJobRef.current = data.job ? data.job.id : null
        return
      }
      setRunning(false)
      if (data.empty) {
        notifySafe('请先在右侧下拉里勾选要签到的项目')
        return
      }
      finishRun(data.tasks || [])
    } catch (event) {
      if (!mountedRef.current) return
      setRunning(false)
      notifySafe((event && event.message) || '每日签到失败，请稍后重试')
    }
  }, [client, connected, running, notifySafe, finishRun])

  const toggleDaily = useCallback((key) => {
    saveConfig({ ...config, actions: { ...config.actions, [key]: !config.actions[key] } })
  }, [config, saveConfig])

  const resultRows = (result && result.rows) || []
  const autoState = !result ? 'pending' : (result.failed > 0 ? 'fail' : 'done')
  const autoStateLabel = autoState === 'fail' ? '失败' : autoState === 'done' ? '已签到' : '签到'
  const toggleAuto = useCallback(() => {
    saveConfig({ ...config, enabled: !config.enabled })
  }, [config, saveConfig])
  const accountKind = overview && overview.credential && overview.credential.kind
  const accountText = accountKind === 'wx' ? '微信登录' : accountKind === 'qq' ? 'QQ 登录' : (connected ? '未取得腾讯登录态' : '未连接客户端')

  return (
    <>
      {open ? <div className="dc-backdrop" aria-hidden="true" onPointerDown={closePanel} /> : null}
      <div className={'dc-wrap' + (open ? ' is-open' : '')} ref={wrapRef}>
      <div className="dc-split">
        <button
          type="button"
          className="dc-main"
          onClick={runNow}
          disabled={!connected || running}
          title={connected ? '按右侧下拉里的设置执行每日签到与领取' : '连接客户端后可以签到'}
        >
          {running ? <span className="spin" /> : <IconCheck size={14} />}
          <span className="dc-label">签到</span>
        </button>
        <button
          type="button"
          className="dc-caret"
          onClick={() => (open ? closePanel() : setOpen(true))}
          aria-expanded={open}
          aria-label="展开每日签到设置"
          title="签到设置：每日宝箱、魄罗签到、兑换清单、游戏内奖励"
        >
          <IconChevronDown size={13} />
        </button>
      </div>

      {open ? (
        <div className="dc-panel" role="dialog" aria-label="每日签到设置">
          <header className="dc-panel-head">
            <b>每日签到</b>
            <span>{accountText}</span>
            <div className="spacer" />
            <label className="switch dc-auto-switch" title="自动签到：每天首次连接客户端后自动执行一次；关闭后仍可手动签到">
              <input
                type="checkbox"
                checked={!!config.enabled}
                onChange={toggleAuto}
                disabled={saving}
                aria-label="自动签到"
              />
              <span className="track" />
              <span className="dc-auto-label">自动签到</span>
            </label>
            <span className={`dc-auto-status is-${autoState}`} title={autoState === 'fail' ? '今天自动签到有项目失败' : autoState === 'done' ? '今天已完成签到' : '今天还没有签到'}>
              {autoStateLabel}
            </span>
            <button type="button" className="dc-panel-link" onClick={() => setActivityOpen(true)}>活动</button>
          </header>
          {notice ? <div className="dc-panel-notice" role="status">{notice}</div> : null}
          <div className="dc-panel-scroll">
            {resultRows.length ? (
              <section className="dc-section">
                <h4>今日 <small>{result.done} 项完成{result.failed ? ` · ${result.failed} 项失败` : ''}</small></h4>
                <div className="dc-result-list">
                  {resultRows.map((row, index) => (
                    <div key={`${row.key || row.label}-${index}`} className={'dc-result-row ' + (row.failed ? 'is-fail' : row.skipped || row.benign ? 'is-skip' : 'is-ok')}>
                      <em>{row.failed ? '×' : row.skipped || row.benign ? '－' : '✓'}</em>
                      <span>{row.label}</span>
                      <small title={row.summary}>{row.summary}</small>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {!connected ? <div className="dc-empty">连接客户端并登录后可以签到。</div> : null}

            <section className="dc-section">
              <h4>每日领取</h4>
              <label className="dc-check-row">
                <Check checked={!!config.actions.signin} onChange={() => toggleDaily('signin')} label="喜庆魄罗签到" />
                <span><b>喜庆魄罗签到</b><small>签到并领取当前可领的累计档位</small></span>
              </label>
              <label className="dc-check-row">
                <Check checked={!!config.actions.chest} onChange={() => toggleDaily('chest')} label="商城每日免费宝箱" />
                <span><b>商城每日免费宝箱</b><small>每天一次，必得 10~1000 蓝色精粹</small></span>
              </label>
            </section>

            <section className="dc-section">
              <h4>游戏内奖励</h4>
              {GAME_CATEGORIES.map((cat) => {
                const info = gameClaims[cat.key] || { available: false, items: [], reason: overviewLoading ? '正在读取…' : '尚未读取' }
                const items = Array.isArray(info.items) ? info.items : []
                const state = categoryState(config, cat.key, items)
                return (
                  <div className="dc-cat" key={cat.key}>
                    <label className="dc-check-row dc-cat-head">
                      <Check
                        checked={state.checked}
                        indeterminate={state.indeterminate}
                        onChange={() => saveConfig(toggleCategory(config, cat.key, items))}
                        label={`整个${cat.label}大类`}
                      />
                      <span>
                        <b>{cat.label}</b>
                        <small>
                          {state.all
                            ? `已勾选整个大类：以后新增的${cat.label}也会自动领取`
                            : state.selectedPresent
                              ? `只领取勾选的 ${state.selectedPresent} 项，没有时直接忽略`
                              : cat.hint}
                        </small>
                      </span>
                      <em>{info.available ? `${items.length} 项` : '不可用'}</em>
                    </label>
                    {info.available && items.length ? (
                      <div className="dc-cat-items">
                        {items.map((item) => {
                          const id = String(item.id)
                          const checked = state.all || state.selectedIds.includes(id)
                          return (
                            <label key={id} className="dc-sub-row">
                              <Check
                                checked={checked}
                                onChange={(event) => saveConfig(toggleCategoryItem(config, cat.key, id, event.target.checked, items))}
                                label={`选择 ${item.title}`}
                              />
                              <span title={item.title}>{item.title}</span>
                              {item.unclaimedCount ? <em>{item.unclaimedCount}</em> : null}
                            </label>
                          )
                        })}
                      </div>
                    ) : (
                      <div className="dc-cat-empty">{info.available ? `当前没有待领取的${cat.label}` : (info.reason || '当前客户端没有这个领取入口')}</div>
                    )}
                  </div>
                )
              })}
            </section>

            <section className="dc-section">
              <h4>赏金魄罗商店兑换 <small>赏银 {formatNumber(wallet.silver)} · 赏金 {formatNumber(wallet.gold)}</small></h4>
              {overviewLoading && !overview ? (
                <div className="dc-cat-empty">正在读取商店与碎片…</div>
              ) : buyable.length ? (
                <div className="dc-shop-list">
                  {buyable.map((item) => {
                    const id = Number(item.goodsId)
                    const qty = shopRowsMap.get(id) || 0
                    const selected = qty > 0
                    const limit = goodsQuantityLimit(item)
                    return (
                      <div key={id} className={'dc-shop-row' + (selected ? ' is-selected' : '')}>
                        <Check checked={selected} onChange={(event) => toggleExchange(item, event.target.checked)} label={`选择兑换 ${item.name}`} />
                        <ShopThumb item={item} />
                        <span className="dc-shop-info">
                          <b title={item.name}>{item.name}</b>
                          <small>{formatNumber(item.price)} {currencyLabel(item.currency)} · 限购 {limit}</small>
                        </span>
                        {selected ? (
                          <span className="dc-qty">
                            <button type="button" onClick={() => changeExchangeQty(item, -1)} disabled={qty <= 1} aria-label="减少数量">−</button>
                            <b>{qty}</b>
                            <button type="button" onClick={() => changeExchangeQty(item, 1)} disabled={qty >= limit} aria-label="增加数量">＋</button>
                          </span>
                        ) : null}
                      </div>
                    )
                  })}
                  <p className="dc-hint">勾选后点「每日签到」会按数量兑换；余额不足或达到上限算完成，不报错。</p>
                </div>
              ) : (
                <div className="dc-cat-empty">{overviewError || '当前商店没有可兑换的商品'}</div>
              )}
            </section>

            <section className="dc-section">
              <h4>当前碎片拥有情况</h4>
              {fragments.length ? (
                <div className="dc-frag-list">
                  {fragments.map((fragment) => {
                    const count = Number(fragment.count) || 0
                    const need = Number(fragment.need) || 0
                    const ready = need > 0 && count >= need
                    return (
                      <div key={fragment.code} className={'dc-frag-row' + (ready ? ' is-ready' : '')}>
                        <span title={fragment.targetName || fragment.name}>{fragment.name}</span>
                        <b>{count} / {need}</b>
                        {fragment.targetOwnedKnown && fragment.targetOwned ? <em>已拥有</em> : ready ? <em>可兑换</em> : null}
                      </div>
                    )
                  })}
                </div>
              ) : (
                <div className="dc-cat-empty">{overviewLoading ? '正在读取碎片…' : (overviewError || '暂未读取到碎片拥有情况')}</div>
              )}
            </section>
          </div>
          {saving ? <div className="dc-panel-saving" role="status">正在保存设置…</div> : null}
        </div>
      ) : null}

      {activityOpen ? (
        <Overlay code="EVENTS" title="活动" meta="国服当前可参与的活动" onClose={() => setActivityOpen(false)} className="claim-modal claim-activity-modal">
          <div className="claim-activity-wrap"><ActivityPage refreshToken={refreshToken} /></div>
        </Overlay>
      ) : null}
      </div>
    </>
  )
}
