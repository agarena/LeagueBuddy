import { useEffect, useState } from 'react'
import { IconRefresh, IconX } from '../components/Icon.jsx'

function tierState(t) {
  if (t.claimable) return { cls: 'ready', label: '可领' }
  if (t.used > 0) return { cls: 'done', label: '已领' }
  if (t.expired) return { cls: 'expired', label: '已过期' }
  if (t.unlocked) return { cls: 'undone', label: '未领取' }
  return { cls: 'locked', label: '未解锁' }
}

function stepMark(s) {
  if (!s.ok) return '✗'
  if (s.skip) return '－'
  return '✓'
}

export default function PoroPage({ visible, notify }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState(null)
  const [configIds, setConfigIds] = useState(new Set())
  const [runLog, setRunLog] = useState(null)
  const [confirmRun, setConfirmRun] = useState(null)
  const [busy, setBusy] = useState('')

  function load(force) {
    if (!window.lol || !window.lol.poroStatus) {
      setErr('魄罗接口不可用')
      return
    }
    setLoading(true)
    setErr(null)
    window.lol
      .poroStatus(!!force)
      .then((r) => {
        if (r && r.ok) {
          setData(r.data)
          setConfigIds(new Set((r.data.exchangeConfig || []).map((x) => x.goodsId)))
        } else {
          setErr((r && r.error) || '魄罗状态读取失败')
        }
        setLoading(false)
      })
      .catch((e) => {
        setErr(e.message || '魄罗状态读取失败')
        setLoading(false)
      })
  }

  useEffect(() => {
    if (visible && !data && !loading) load(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible])

  function applyResult(r) {
    const steps = r && r.steps ? r.steps : r ? [r] : []
    setRunLog({ steps, stoppedAt: (r && r.stoppedAt) || null, dry: !!(r && r.dry) })
    const fail = steps.filter((s) => !s.ok)
    if (fail.length) notify(`有 ${fail.length} 步未成功，见执行日志`)
    else notify('执行完成')
    load(true)
  }

  async function runAction(type, dry) {
    setBusy(type)
    try {
      const r = await window.lol.poroAction({ type, goodsIds: [...configIds], dry: !!dry })
      if (!r || !r.ok) {

        setRunLog({ steps: [{ ok: false, summary: (r && r.error) || '执行失败' }], stoppedAt: type, dry })
        notify((r && r.error) || '执行失败')
        return
      }
      applyResult(r)
    } catch (e) {
      notify(e.message || '执行失败')
    } finally {
      setBusy('')
    }
  }

  async function previewRun() {
    setBusy('preview')
    try {
      const r = await window.lol.poroAction({ type: 'runAll', goodsIds: [...configIds], dry: true })
      const steps = r && r.steps ? r.steps : []
      setConfirmRun(steps)
    } catch (e) {
      notify(e.message || '预览失败')
    } finally {
      setBusy('')
    }
  }

  async function saveConfig() {
    setBusy('config')
    try {
      const items = [...configIds].map((id) => {
        const it = (data && data.shop && data.shop.items.find((x) => x.goodsId === id)) || {}
        return { goodsId: id, name: it.name || '' }
      })
      const r = await window.lol.poroConfig({ op: 'save', items })
      if (r && !r.error) notify('兑换配置已保存')
      else notify((r && r.error) || '保存失败')
    } finally {
      setBusy('')
    }
  }

  async function clearConfig() {
    setBusy('config')
    try {
      await window.lol.poroConfig({ op: 'clear' })
      setConfigIds(new Set())
      notify('兑换配置已清空')
    } finally {
      setBusy('')
    }
  }

  const updated = data && data.fetchedAt ? new Date(data.fetchedAt) : null
  const writable = data && data.credential && data.credential.kind === 'wx'
  const shopItems = (data && data.shop && data.shop.items) || []
  const signin = (data && data.signin) || null
  const chest = (data && data.chest) || null
  const wallet = (data && data.wallet) || null
  const busyBtn = (key) => ({ disabled: !!busy || !writable, onClick: () => runAction(key, false) })

  return (
    <div className="poro-page">
      <header className="poro-head">
        <div>
          <h2>魄罗福利</h2>
          <p>自动签到、领取奖励与商店兑换；每一步都会核对前后状态，失败即停。</p>
        </div>
        <div className="poro-head-side">
          {updated ? (
            <span className="poro-updated">更新于 {updated.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</span>
          ) : null}
          <button className="poro-refresh" onClick={() => load(true)} disabled={loading}>
            <IconRefresh size={14} />
            {loading ? '读取中' : '刷新'}
          </button>
        </div>
      </header>

      {err ? (
        <div className="poro-state">
          <p>{err}</p>
          <button className="poro-refresh" onClick={() => load(true)}>
            重试
          </button>
        </div>
      ) : null}

      {!err && !data && loading ? <div className="poro-state">正在读取魄罗状态…</div> : null}

      {data && !writable ? (
        <div className="poro-banner-warn">QQ 登录态暂未验证自动领取，可查看状态；领取与兑换按钮已停用。</div>
      ) : null}
      {data && data.ambiguous ? (
        <div className="poro-banner-warn">检测到多个大区有钱包数据（当前取等级最高：{data.areaName}），请核对是否为你的大区。</div>
      ) : null}

      {data ? (
        <>
          <div className="poro-cards">
            {/* 签到卡 */}
            <div className="card poro-card">
              <h3>签到 · {signin.month}</h3>
              <div className="kv">
                <span className="k">本月已签</span>
                <span className="v">
                  {signin.days} 天{signin.signedToday ? '（今日已签 ✓）' : '（今日未签）'}
                </span>
              </div>
              <div className="poro-tiers">
                {signin.tiers.map((t) => {
                  const st = tierState(t)
                  return (
                    <span key={t.stage} className={`poro-tier-chip ${st.cls}`} title={`第 ${t.stage} 天：${t.rewards}`}>
                      {t.stage}天 {st.label}
                    </span>
                  )
                })}
                <span
                  className={`poro-tier-chip ${signin.initialFinished ? 'done' : 'locked'}`}
                  title={`掌盟档：${signin.initialReward}`}
                >
                  掌盟档 {signin.initialFinished ? '已领' : '请在掌盟 App 领取'}
                </span>
              </div>
              {!signin.signedToday ? (
                <button className="btn" {...busyBtn('signin')} onClick={() => runAction('signin', false)}>
                  {busy === 'signin' ? <span className="spin" /> : null} 去签到
                </button>
              ) : null}
              {signin.tiers.some((t) => t.claimable) ? (
                <button className="btn" {...busyBtn('claimTiers')} onClick={() => runAction('claimTiers', false)}>
                  {busy === 'claimTiers' ? <span className="spin" /> : null} 逐档领取
                </button>
              ) : null}
            </div>

            {/* 免费宝箱卡 */}
            <div className="card poro-card">
              <h3>每日免费宝箱</h3>
              <div className="poro-chest-line">
                <span className={`poro-dot ${chest.claimable ? 'ready' : 'done'}`} />
                {chest.claimedLocal ? '今日已领取（待商城数据刷新）' : chest.claimable ? '今日可领，必得 10~1000 蓝色精粹' : '今日已领完'}
              </div>
              {chest.claimable ? (
                <button className="btn primary" {...busyBtn('chest')} onClick={() => runAction('chest', false)}>
                  {busy === 'chest' ? <span className="spin" /> : null} 立即领取
                </button>
              ) : null}
            </div>

            {/* 钱包卡 */}
            <div className="card poro-card">
              <h3>钱包</h3>
              <div className="kv">
                <span className="k">魄罗赏银</span>
                <span className="v poro-silver">{wallet.silver}</span>
                <span className="k">魄罗赏金</span>
                <span className="v poro-gold">{wallet.gold}</span>
                <span className="k">召唤师</span>
                <span className="v">
                  Lv.{wallet.summonerLevel} · {data.areaName}
                </span>
              </div>
            </div>
          </div>

          {/* 一键领取 */}
          <div className="card poro-card poro-run">
            <h3>一键领取</h3>
            <p className="hint">签到 → 领取签到档位 → 免费宝箱 → 按下方配置兑换；每步独立核对，任一步失败即停止后续写操作。</p>
            <div className="poro-run-btns">
              <button className="btn" onClick={previewRun} disabled={!!busy}>
                {busy === 'preview' ? <span className="spin" /> : null} 预览将执行的步骤
              </button>
              <button
                className="btn primary"
                onClick={() => {
                  setConfirmRun(null)
                  runAction('runAll', false)
                }}
                disabled={!!busy || !writable}
                title={writable ? '' : 'QQ 登录态暂未验证'}
              >
                {busy === 'runAll' ? <span className="spin" /> : null} 一键领取
              </button>
            </div>
            {runLog ? (
              <div className="poro-runlog">
                <div className="poro-runlog-title">
                  {runLog.dry ? '演练结果（未真实执行）' : '执行日志'}
                  {runLog.stoppedAt ? ` · 在「${runLog.stoppedAt}」停止` : ''}
                </div>
                {runLog.steps.map((s, i) => (
                  <div key={i} className={`poro-runlog-line ${s.ok ? (s.skip ? 'skip' : 'ok') : 'fail'}`}>
                    <span className="poro-runlog-mark">{stepMark(s)}</span>
                    {s.summary}
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          {/* 魄罗商店 */}
          <div className="card poro-card poro-shop">
            <h3>
              魄罗商店
              <span className="dim">
                {' '}
                （{shopItems.length} 件 · 可兑换 {shopItems.filter((x) => x.exchangeable).length} 件 · 抽奖类商品不参与）
              </span>
            </h3>
            <div className="poro-goods-list">
              {shopItems.map((it) => {
                const checked = configIds.has(it.goodsId)
                return (
                  <label key={it.goodsId} className={'poro-goods-row' + (it.exchangeable ? '' : ' disabled')}>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!it.exchangeable}
                      onChange={(e) => {
                        const next = new Set(configIds)
                        if (e.target.checked) next.add(it.goodsId)
                        else next.delete(it.goodsId)
                        setConfigIds(next)
                      }}
                    />
                    <span className="poro-goods-name" title={it.desc}>
                      {it.name}
                    </span>
                    <span className={`poro-currency ${it.currency}`}>{it.price}</span>
                    <span className="poro-goods-left">剩 {it.limitLeft}</span>
                    <span className={'poro-goods-state' + (it.exchangeable ? ' ok' : '')}>{it.reason}</span>
                  </label>
                )
              })}
            </div>
            <div className="poro-shop-foot">
              <span className="hint">勾选的商品在一键领取时自动兑换到限购内最大次数；每次兑换前都会重新核对价格与余额。</span>
              <div className="spacer" />
              <button className="btn" onClick={saveConfig} disabled={!!busy}>
                {busy === 'config' ? <span className="spin" /> : null} 保存兑换配置（已选 {configIds.size} 件）
              </button>
              <button className="btn" onClick={clearConfig} disabled={!!busy || !configIds.size}>
                清除配置
              </button>
            </div>
          </div>
        </>
      ) : null}

      {/* dry 预览确认框 */}
      {confirmRun ? (
        <div className="cf-mask" onClick={() => setConfirmRun(null)}>
          <div className="cf-panel" onClick={(e) => e.stopPropagation()}>
            <div className="cf-title">将要执行以下步骤（未真实执行）</div>
            <div className="poro-runlog poro-preview">
              {confirmRun.map((s, i) => (
                <div key={i} className={`poro-runlog-line ${s.ok ? (s.skip ? 'skip' : 'ok') : 'fail'}`}>
                  <span className="poro-runlog-mark">{stepMark(s)}</span>
                  {s.summary}
                </div>
              ))}
            </div>
            <div className="cf-actions">
              <button className="btn" onClick={() => setConfirmRun(null)}>
                <IconX size={14} /> 取消
              </button>
              <button
                className="btn primary"
                onClick={() => {
                  setConfirmRun(null)
                  runAction('runAll', false)
                }}
              >
                确认执行
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
