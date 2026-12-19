import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { PageHead } from '../components/deck/index.js'
import Panel from '../components/deck/Panel.jsx'
import StateView from '../components/deck/StateView.jsx'
import NotConnected from '../components/NotConnected.jsx'
import Overlay from '../components/deck/Overlay.jsx'
import { IconCheck, IconRefresh } from '../components/Icon.jsx'
import {
  accountLabel,
  buildShopCost,
  clampQuantity,
  countClaimable,
  currencyLabel,
  formatNumber,
  fragmentProgress,
  gameItemIcons,
  goodsQuantityLimit,
  sortFragments,
  splitTasksByCategory,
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
  const renderGroup = (label, tasks) => {
    if (!tasks.length) return null
    return (
      <section className="claim-result-group">
        <div className="claim-result-group-title">{label}<span>{tasks.length}</span></div>
        <div className="claim-result-list">
          {tasks.map((task, index) => (
            <div key={`${task.key}-${index}`} className={`claim-result-row ${task.ok ? 'is-ok' : 'is-fail'}`}>
              <TaskMark task={task} />
              <span className="claim-result-label">{task.label}</span>
              <span className="claim-result-summary">{task.summary}</span>
            </div>
          ))}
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
      {renderGroup('赏金魄罗商店', groups.shop)}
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
      <p className="claim-note">会逐件提交并核对扣款；某件失败时只停止这一件，其他商品继续。</p>
      <footer className="claim-modal-foot">
        <button type="button" className="btn" onClick={onClose} disabled={busy}>取消</button>
        <button type="button" className="claim-primary" onClick={onConfirm} disabled={busy}>{busy ? <span className="spin" /> : null} 确认购买</button>
      </footer>
    </Overlay>
  )
}

export default function ClaimPage({ api, visible = true, connected = true, status, onRefresh, onElevate }) {
  const client = api || (typeof window !== 'undefined' ? window.lol : null)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState('')
  const [result, setResult] = useState(null)
  const [confirmShop, setConfirmShop] = useState(null)
  const [selectedGoods, setSelectedGoods] = useState(() => new Map())
  const [gameSelected, setGameSelected] = useState(emptyGameSelection)
  const [gameRefreshing, setGameRefreshing] = useState('')
  const [savedGoods, setSavedGoods] = useState([])
  const [savedOpen, setSavedOpen] = useState(false)

  const mountedRef = useRef(true)
  const loadingRef = useRef(false)
  const savedInitRef = useRef(false)
  const enteredRef = useRef(false)

  const load = useCallback(async (force = false) => {
    if (!client || !client.claimOverview || loadingRef.current) return
    loadingRef.current = true
    setLoading(true)
    setError('')
    try {
      const response = await client.claimOverview({ force: !!force })
      if (!mountedRef.current) return
      if (!response || !response.ok) {
        setError((response && response.error) || '读取领取状态失败')
        return
      }
      const next = response.data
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
      if (mountedRef.current) setError((event && event.message) || '读取领取状态失败')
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

  const run = useCallback(async (actions, extra = {}, key = '') => {
    if (!client || !client.claimRun || busy) return
    setBusy(key || actions.join('+'))
    setNotice('')
    try {
      const response = await client.claimRun({ actions, ...extra })
      if (!mountedRef.current) return
      if (!response || !response.ok) {
        setNotice((response && response.error) || '领取失败，请稍后重试')
        return
      }
      setResult(response.data)
      await load(true)
    } catch (event) {
      if (mountedRef.current) setNotice((event && event.message) || '领取失败，请稍后重试')
    } finally {
      if (mountedRef.current) setBusy('')
    }
  }, [client, busy, load])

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
        setNotice((response && response.error) || '刷新游戏内奖励失败')
        return
      }
      const nextClaims = response.data || {}
      setData((prev) => (prev ? { ...prev, gameClaims: nextClaims } : prev))
      setGameSelected((prev) => pruneGameSelection(prev, nextClaims))
      if (section) {
        const meta = GAME_SECTIONS.find((item) => item.key === section)
        setNotice(`${meta ? meta.label : '游戏内奖励'}已刷新`)
      }
    } catch (event) {
      if (mountedRef.current) setNotice((event && event.message) || '刷新游戏内奖励失败')
    } finally {
      if (mountedRef.current) setGameRefreshing('')
    }
  }, [client, gameRefreshing, busy])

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
  const fragments = data && data.fragments && data.fragments.ok ? data.fragments.items || [] : []
  const gameClaims = (data && data.gameClaims) || {}
  const claimableCount = countClaimable(data)

  const cost = useMemo(() => buildShopCost(shopItems, selectedGoods), [shopItems, selectedGoods])
  const sortedFragments = useMemo(() => sortFragments(fragments), [fragments])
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

  const loadSavedSelection = useCallback(() => {
    const next = new Map()
    for (const saved of savedGoods) {
      const item = shopItems.find((row) => Number(row.goodsId) === Number(saved.goodsId))
      const qty = clampQuantity(item, saved.quantity)
      if (item && item.exchangeable && qty) next.set(Number(item.goodsId), qty)
    }
    setSelectedGoods(next)
    setSavedOpen(false)
  }, [savedGoods, shopItems])

  const saveAutoConfig = useCallback(async () => {
    if (!client || !client.poroConfig || !cost.count) return
    setBusy('save-config')
    try {
      const response = await client.poroConfig({ op: 'save', items: cost.selections })
      if (!mountedRef.current) return
      if (!response || !response.ok) {
        setNotice((response && response.error) || '保存失败')
        return
      }
      const items = response.data && Array.isArray(response.data.items) ? response.data.items : cost.selections
      setSavedGoods(items.map((item) => ({ ...item, quantity: Math.max(1, Number(item.quantity) || 1) })))
      setNotice(`已保存 ${items.length} 件商品，用于启动自动兑换；需要在设置里勾选「魄罗商店自动兑换」才会生效`)
    } catch (event) {
      if (mountedRef.current) setNotice((event && event.message) || '保存失败')
    } finally {
      if (mountedRef.current) setBusy('')
    }
  }, [client, cost])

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
          <button type="button" className="btn primary" onClick={() => run(FREE_ACTIONS, {}, 'free')} disabled={!!busy || !connected || claimableCount === 0}>
            {busy === 'free' ? <span className="spin" /> : null} 一键领取免费项
          </button>
          <button type="button" className="btn" onClick={refresh} disabled={loading || !!busy}>
            {loading ? <span className="spin" /> : <IconRefresh size={14} />} 刷新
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
      <div className="claim-page">
        {pageHead}
        <div className="claim-offline">
          <NotConnected status={status} onRefresh={refresh} onElevate={onElevate} busy={loading} hint="启动客户端并登录后，这里会显示今天可以领取的内容。" />
        </div>
      </div>
    )
  }

  return (
    <div className="claim-page">
      {pageHead}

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
                        <button type="button" className="claim-primary" onClick={() => run(['signin', 'tiers'], {}, 'gift')} disabled={!!busy}>
                          {busy === 'gift' ? <span className="spin" /> : null} 签到并领档
                        </button>
                      ) : (signin.tiers || []).some((tier) => tier.claimable) ? (
                        <button type="button" className="claim-primary" onClick={() => run(['tiers'], {}, 'gift')} disabled={!!busy}>
                          {busy === 'gift' ? <span className="spin" /> : null} 领取可领档位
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
                        <button type="button" className="claim-primary" onClick={() => run(['chest'], {}, 'chest')} disabled={!!busy}>
                          {busy === 'chest' ? <span className="spin" /> : null} 立即领取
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
            code="GAME"
            title="游戏内奖励"
            en="REWARDS · MISSIONS · EVENTS"
            meta="奖励、任务、事件中心，勾选后逐项领取，可单独刷新"
            className="claim-panel claim-panel-game"
            bodyClassName="claim-panel-body"
          >
            <div className="claim-game-grid">
              {GAME_SECTIONS.map((section) => {
                const info = gameClaims[section.key] || { available: false, items: [], reason: '尚未读取' }
                const items = info.items || []
                const selectedSet = gameSelected[section.key] || new Set()
                const selectedCount = items.filter((item) => selectedSet.has(String(item.id))).length
                const allSelected = items.length > 0 && selectedCount === items.length
                const partial = selectedCount > 0 && !allSelected
                const refreshing = gameRefreshing === section.key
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
                      <button type="button" className="claim-small-btn" onClick={() => refreshGame(section.key)} disabled={!!gameRefreshing || !!busy}>
                        {refreshing ? <span className="spin" /> : null} 刷新
                      </button>
                      <button type="button" className="claim-primary claim-small-primary" onClick={() => claimGameSection(section.key)} disabled={!selectedCount || !!busy || !!gameRefreshing}>
                        {busy === section.key ? <span className="spin" /> : null} 领取{selectedCount ? ` (${selectedCount})` : ''}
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
          </Panel>

          <Panel
            code="TASKS"
            title="赏金魄罗任务"
            en="BOUNTY PORO TASKS"
            meta="完成后自动发放赏银，这里只查看进度"
            className="claim-panel"
            bodyClassName="claim-panel-body"
          >
            {data.tasks && data.tasks.ok ? (
              tasks.length ? (
                <div className="claim-task-grid">
                  {tasks.map((task) => {
                    const percent = Math.min(100, Math.round(((Number(task.progress) || 0) / Math.max(1, Number(task.target) || 1)) * 100))
                    return (
                      <div key={task.id} className={`claim-task ${task.completed ? 'is-done' : ''}`}>
                        <div className="claim-task-head">
                          <b title={task.title}>{task.title}</b>
                          <span className={task.completed ? 'is-done' : 'is-open'}>{task.completed ? '已完成' : '进行中'}</span>
                        </div>
                        <div className="claim-task-bar" aria-label={`进度 ${task.progress}/${task.target}`}>
                          <i style={{ width: `${percent}%` }} />
                        </div>
                        <div className="claim-task-foot">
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
          </Panel>

          <Panel
            code="SHOP"
            title="赏金魄罗商店"
            en="BOUNTY PORO SHOP"
            meta={`可兑换 ${shopItems.filter((item) => item.exchangeable).length} 件 · 碎片背包 ${fragments.length} 种`}
            className="claim-panel claim-panel-shop"
            bodyClassName="claim-panel-body"
          >
            <div className="claim-shop-layout">
              <div className="claim-shop-goods">
                <div className="claim-shop-tools">
                  <span className="claim-shop-tools-title">商店商品</span>
                  <button type="button" className="claim-small-btn" onClick={toggleAllBuyable} disabled={!buyable.length}>{allBuyableSelected ? '取消全选' : '全选可买'}</button>
                  {savedGoods.length ? (
                    <div className="claim-saved-wrap">
                      <button type="button" className="claim-small-btn" onClick={() => setSavedOpen((v) => !v)}>已保存的兑换配置（{savedGoods.length}）</button>
                      {savedOpen ? (
                        <div className="claim-saved-pop">
                          <span>启动自动兑换会按这份配置执行。</span>
                          <button type="button" className="claim-link" onClick={loadSavedSelection}>载入到本次勾选</button>
                        </div>
                      ) : null}
                    </div>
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
                                <span className="claim-goods-limit">剩 {item.limitLeft}</span>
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

              <aside className="claim-fragments">
                <div className="claim-fragments-title">
                  <b>碎片背包</b>
                  <span>未拥有在前 · 数量从多到少 · 对应英雄或皮肤是否已拥有</span>
                </div>
                {data.fragments && data.fragments.ok ? (
                  fragments.length ? (
                    <div className="claim-fragment-grid">
                      {sortedFragments.map((fragment) => {
                        const progress = fragmentProgress(fragment.count, fragment.need)
                        return (
                          <div key={fragment.code} className={`claim-fragment ${progress.ready ? 'is-ready' : ''}`}>
                            <img src={fragment.image} alt={`${fragment.targetName} 碎片图标`} className="claim-fragment-img" draggable={false} />
                            <div className="claim-fragment-body">
                              <b title={fragment.name}>{fragment.name}</b>
                              <span className="claim-fragment-target">{fragment.targetName} · {fragment.type === 'skin' ? '皮肤' : '英雄'}</span>
                              <div className="claim-fragment-bar"><i style={{ width: `${progress.percent}%` }} /></div>
                              <div className="claim-fragment-foot">
                                <span><b>{progress.current}</b> / {progress.target}</span>
                                <span className={`claim-owned ${fragment.targetOwnedKnown ? (fragment.targetOwned ? 'is-owned' : 'is-unowned') : 'is-unknown'}`}>
                                  {fragment.targetOwnedKnown ? (fragment.targetOwned ? '已拥有' : '未拥有') : '归属未知'}
                                </span>
                              </div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  ) : (
                    <div className="claim-unavailable">碎片背包为空</div>
                  )
                ) : (
                  <div className="claim-unavailable">碎片背包暂不可用：{(data.fragments && data.fragments.error) || '接口未返回数据'}</div>
                )}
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
                <button type="button" className="btn" onClick={saveAutoConfig} disabled={!cost.count || !!busy}>保存为启动自动兑换</button>
                <button type="button" className="claim-primary" onClick={openShopConfirm} disabled={!cost.count || !!busy}>批量购买选中（{cost.count}）</button>
              </div>
            </footer>
          </Panel>
        </div>
      ) : null}

      {confirmShop ? (
        <ShopConfirmDialog cost={confirmShop} wallet={wallet} busy={busy === 'shop'} onClose={() => setConfirmShop(null)} onConfirm={confirmShopPurchase} />
      ) : null}
      {result ? <ResultDialog result={result} onClose={() => setResult(null)} /> : null}
    </div>
  )
}
