import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAppSettings } from '../lib/settings.js'

const PROVIDERS = [
  { key: '4png', label: '4png（yun.4png.com）', tokenHint: 'API Token' },
  { key: 'cseu', label: 'cseu（api.cseu.cn）', tokenHint: 'API Key' },
]

const STATUS_LABEL = { normal: '正常', banned: '封禁', frozen: '冻结', unknown: '未知' }

function parseQqInput(text) {
  const parts = String(text || '').split(/[\s,，;；、|/]+/).map((s) => s.trim()).filter(Boolean)
  const valid = []
  const invalid = []
  const seen = new Set()
  for (const part of parts) {
    if (!/^\d{5,12}$/.test(part)) { invalid.push(part); continue }
    if (seen.has(part)) continue
    seen.add(part)
    valid.push(part)
  }
  return { valid, invalid }
}

function formatTime(ts) {
  if (!ts) return '—'
  try {
    return new Date(ts).toLocaleString('zh-CN', { hour12: false })
  } catch {
    return '—'
  }
}

function StatusBadge({ status, text }) {
  const key = STATUS_LABEL[status] ? status : 'unknown'
  return <span className={'ban-status is-' + key}>{text || STATUS_LABEL[key]}</span>
}

function unwrap(res) {
  const data = res && res.data !== undefined ? res.data : res
  if (res && res.ok === false) throw new Error(res.error || '请求失败')
  return data
}

export default function BanQueryPage({ api, visible = true, notify, refreshToken = 0 }) {
  const { settings, updateSettings } = useAppSettings()
  const banCfg = (settings && settings.banQuery) || {}
  const [provider, setProvider] = useState(banCfg.provider === 'cseu' ? 'cseu' : '4png')
  const [token, setToken] = useState(banCfg.token || '')
  const [configNotice, setConfigNotice] = useState('')
  const [configSaving, setConfigSaving] = useState(false)

  const [qqInput, setQqInput] = useState('')
  const [singleBusy, setSingleBusy] = useState(false)
  const [singleError, setSingleError] = useState('')
  const [singleResult, setSingleResult] = useState(null)

  const [batchInput, setBatchInput] = useState('')
  const [batchBusy, setBatchBusy] = useState(false)
  const [batchError, setBatchError] = useState('')
  const [batchResults, setBatchResults] = useState([])
  const [batchProgress, setBatchProgress] = useState({ total: 0, done: 0 })
  const batchSeq = useRef(0)
  const favoritesAtRef = useRef(0)
  const favoritesBusyRef = useRef(false)

  const [favorites, setFavorites] = useState([])
  const [favoritesLoading, setFavoritesLoading] = useState(false)
  const [favoriteEdits, setFavoriteEdits] = useState({})
  const [notice, setNotice] = useState('')

  const tokenConfigured = !!(banCfg.token || '').trim()
  const providerMeta = PROVIDERS.find((item) => item.key === provider) || PROVIDERS[0]

  useEffect(() => {
    if (!visible) return
    const next = (settings && settings.banQuery) || {}
    setProvider(next.provider === 'cseu' ? 'cseu' : '4png')
    setToken(next.token || '')
  }, [visible, settings])

  const flash = useCallback((text) => {
    setNotice(text)
    if (typeof notify === 'function' && text) notify(text)
  }, [notify])

  const loadFavorites = useCallback(async () => {
    if (!api || typeof api.banFavoritesList !== 'function') return
    if (favoritesBusyRef.current) return
    favoritesBusyRef.current = true
    setFavoritesLoading(true)
    try {
      const res = await api.banFavoritesList()
      favoritesAtRef.current = Date.now()
      setFavorites(Array.isArray(unwrap(res)) ? unwrap(res) : [])
    } catch (error) {
      setNotice((error && error.message) || '读取收藏失败')
    } finally {
      favoritesBusyRef.current = false
      setFavoritesLoading(false)
    }
  }, [api])

  useEffect(() => {
    if (!visible) return
    if (Date.now() - favoritesAtRef.current > 60000) loadFavorites()
  }, [visible, loadFavorites])

  // 顶栏手动刷新：清掉收藏缓存并立即重读
  useEffect(() => {
    if (!refreshToken) return
    favoritesAtRef.current = 0
    if (visible) loadFavorites()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshToken])

  useEffect(() => {
    if (!api || typeof api.onBanBatchProgress !== 'function') return undefined
    const off = api.onBanBatchProgress((progress) => {
      if (!progress) return
      setBatchProgress({ total: Number(progress.total) || 0, done: Number(progress.done) || 0 })
    })
    return typeof off === 'function' ? off : undefined
  }, [api])

  const saveConfig = useCallback(async () => {
    if (typeof updateSettings !== 'function') return
    setConfigSaving(true)
    try {
      await updateSettings({ banQuery: { provider, token: token.trim() } })
      setConfigNotice('已保存，后续查询使用该配置')
    } catch (error) {
      setConfigNotice((error && error.message) || '保存失败')
    } finally {
      setConfigSaving(false)
    }
  }, [updateSettings, provider, token])

  const refreshFavorites = useCallback(async () => {
    if (!api || typeof api.banFavoritesList !== 'function') return
    try {
      const res = await api.banFavoritesList()
      setFavorites(Array.isArray(unwrap(res)) ? unwrap(res) : [])
    } catch {
      /* 保留旧列表 */
    }
  }, [api])

  const runSingle = useCallback(async (qqOverride) => {
    const qq = String(qqOverride == null ? qqInput : qqOverride).trim()
    if (!api || typeof api.banQuery !== 'function') {
      setSingleError('封号查询接口不可用')
      return null
    }
    if (!/^\d{5,12}$/.test(qq)) {
      setSingleError('请输入 5 到 12 位数字的 QQ 号')
      return null
    }
    if (!tokenConfigured) {
      setSingleError('请先在上方填写并保存接口 Token / Key')
      return null
    }
    setSingleBusy(true)
    setSingleError('')
    setSingleResult(null)
    try {
      const res = await api.banQuery({ qq })
      const data = unwrap(res)
      setSingleResult(data)
      await refreshFavorites()
      return data
    } catch (error) {
      setSingleError((error && error.message) || '封号查询失败')
      return null
    } finally {
      setSingleBusy(false)
    }
  }, [api, qqInput, tokenConfigured, refreshFavorites])

  const addFavorite = useCallback(async (qq, alias = '', note = '') => {
    if (!api || typeof api.banFavoriteAdd !== 'function') return
    try {
      await api.banFavoriteAdd({ qq, alias, note })
      await refreshFavorites()
      flash('已收藏 QQ ' + qq)
    } catch (error) {
      flash((error && error.message) || '收藏失败')
    }
  }, [api, refreshFavorites, flash])

  const removeFavorite = useCallback(async (qq) => {
    if (!api || typeof api.banFavoriteRemove !== 'function') return
    try {
      await api.banFavoriteRemove({ qq })
      await refreshFavorites()
    } catch (error) {
      flash((error && error.message) || '删除收藏失败')
    }
  }, [api, refreshFavorites, flash])

  const updateFavoriteField = useCallback(async (qq, patch) => {
    if (!api || typeof api.banFavoriteUpdate !== 'function') return
    try {
      await api.banFavoriteUpdate({ qq, patch })
      await refreshFavorites()
    } catch (error) {
      flash((error && error.message) || '保存备注失败')
    }
  }, [api, refreshFavorites, flash])

  const isFavorite = useMemo(() => new Set(favorites.map((item) => item.qq)), [favorites])

  const runBatch = useCallback(async (listOverride) => {
    if (!api || typeof api.banQueryBatch !== 'function') {
      setBatchError('批量查询接口不可用')
      return
    }
    const parsed = listOverride ? { valid: listOverride, invalid: [] } : parseQqInput(batchInput)
    if (!parsed.valid.length) {
      setBatchError(parsed.invalid.length ? '没有有效的 QQ 号（需为 5 到 12 位数字）' : '请输入要批量查询的 QQ 号')
      return
    }
    if (!tokenConfigured) {
      setBatchError('请先在上方填写并保存接口 Token / Key')
      return
    }
    const seq = ++batchSeq.current
    setBatchBusy(true)
    setBatchError('')
    setBatchResults([])
    setBatchProgress({ total: parsed.valid.length, done: 0 })
    try {
      const res = await api.banQueryBatch({ qqs: parsed.valid })
      if (seq !== batchSeq.current) return
      const data = unwrap(res)
      const results = Array.isArray(data?.results) ? data.results : []
      setBatchResults(results)
      if (parsed.invalid.length) setBatchError(`已忽略 ${parsed.invalid.length} 个无效输入：${parsed.invalid.slice(0, 5).join('、')}`)
      await refreshFavorites()
    } catch (error) {
      if (seq !== batchSeq.current) return
      setBatchError((error && error.message) || '批量查询失败')
    } finally {
      if (seq === batchSeq.current) setBatchBusy(false)
    }
  }, [api, batchInput, tokenConfigured, refreshFavorites])

  const cancelBatch = useCallback(async () => {
    batchSeq.current += 1
    setBatchBusy(false)
    if (api && typeof api.banBatchCancel === 'function') {
      try { await api.banBatchCancel() } catch { /* ignore */ }
    }
  }, [api])

  const refreshAllFavorites = useCallback(async () => {
    const qqs = favorites.map((item) => item.qq)
    if (!qqs.length) return
    await runBatch(qqs)
  }, [favorites, runBatch])

  const addAllBatchFavorites = useCallback(async () => {
    for (const item of batchResults) {
      if (!item || !item.qq) continue
      if (isFavorite.has(item.qq)) continue
      try { await api.banFavoriteAdd({ qq: item.qq }) } catch { /* ignore */ }
    }
    await refreshFavorites()
    flash('已把批量结果加入收藏')
  }, [api, batchResults, isFavorite, refreshFavorites, flash])

  return (
    <section className="ban-page" aria-label="封号查询" hidden={!visible}>
      <header className="ban-head">
        <div>
          <h2>封号查询</h2>
          <p>本地输入 QQ 号查询封禁状态；收藏与备注只保存在本机。数据来自第三方接口，仅供参考。</p>
        </div>
        <span className={'ban-provider-state' + (tokenConfigured ? ' is-ok' : '')}>{tokenConfigured ? '接口已配置' : '尚未配置 Token'}</span>
      </header>

      <div className="ban-grid">
        <div className="ban-card ban-config">
          <h3>接口配置</h3>
          <div className="ban-row">
            <label>服务商</label>
            <select className="input" value={provider} onChange={(event) => setProvider(event.target.value)}>
              {PROVIDERS.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
            </select>
          </div>
          <div className="ban-row">
            <label>{providerMeta.tokenHint}</label>
            <input className="input" type="password" value={token} onChange={(event) => setToken(event.target.value)} placeholder="粘贴申请到的 Token / Key" autoComplete="off" />
          </div>
          <div className="ban-actions">
            <button type="button" className="ban-btn primary" onClick={saveConfig} disabled={configSaving}>{configSaving ? '保存中…' : '保存配置'}</button>
            {configNotice ? <span className="ban-hint">{configNotice}</span> : null}
          </div>
        </div>

        <div className="ban-card">
          <h3>单个查询</h3>
          <div className="ban-query-line">
            <input
              className="input"
              type="text"
              inputMode="numeric"
              value={qqInput}
              onChange={(event) => setQqInput(event.target.value.replace(/[^\d]/g, '').slice(0, 12))}
              onKeyDown={(event) => { if (event.key === 'Enter') runSingle() }}
              placeholder="输入 QQ 号（5-12 位数字）"
            />
            <button type="button" className="ban-btn primary" onClick={() => runSingle()} disabled={singleBusy}>{singleBusy ? '查询中…' : '查询'}</button>
          </div>
          {singleError ? <div className="ban-error">{singleError}</div> : null}
          {singleResult ? (
            <div className="ban-result">
              <div className="ban-result-head">
                <b>QQ {singleResult.qq}</b>
                <StatusBadge status={singleResult.status} text={singleResult.statusText} />
              </div>
              {singleResult.reason ? <p>{singleResult.reason}</p> : null}
              <div className="ban-result-meta">
                {singleResult.remaining ? <span>剩余：{singleResult.remaining}</span> : null}
                {singleResult.endTime ? <span>解禁：{singleResult.endTime}</span> : null}
                <span>查询于 {formatTime(singleResult.checkedAt)}</span>
              </div>
              <div className="ban-actions">
                {isFavorite.has(singleResult.qq)
                  ? <span className="ban-hint">已收藏</span>
                  : <button type="button" className="ban-btn" onClick={() => addFavorite(singleResult.qq)}>收藏</button>}
              </div>
            </div>
          ) : null}
        </div>

        <div className="ban-card ban-batch">
          <h3>批量查询 / 管理</h3>
          <textarea
            className="input ban-textarea"
            value={batchInput}
            onChange={(event) => setBatchInput(event.target.value)}
            placeholder="粘贴多个 QQ 号，支持换行、逗号、空格分隔"
          />
          <div className="ban-actions">
            <button type="button" className="ban-btn primary" onClick={() => runBatch()} disabled={batchBusy}>{batchBusy ? `查询中 ${batchProgress.done}/${batchProgress.total || '?'}` : '批量查询'}</button>
            {batchBusy ? <button type="button" className="ban-btn" onClick={cancelBatch}>取消</button> : null}
            {batchResults.length && !batchBusy ? <button type="button" className="ban-btn" onClick={addAllBatchFavorites}>全部加入收藏</button> : null}
          </div>
          {batchError ? <div className="ban-error">{batchError}</div> : null}
          {batchBusy && batchProgress.total ? (
            <div className="ban-progress"><i style={{ width: `${Math.round((batchProgress.done / Math.max(1, batchProgress.total)) * 100)}%` }} /></div>
          ) : null}
          {batchResults.length ? (
            <div className="ban-batch-list">
              {batchResults.map((item) => (
                <div key={item.qq} className="ban-batch-row">
                  <span className="ban-qq">{item.qq}</span>
                  <StatusBadge status={item.status} text={item.statusText} />
                  <span className="ban-msg">{item.error || item.reason || item.remaining || ''}</span>
                  {isFavorite.has(item.qq)
                    ? <span className="ban-hint">已收藏</span>
                    : <button type="button" className="ban-btn small" onClick={() => addFavorite(item.qq)}>收藏</button>}
                </div>
              ))}
            </div>
          ) : null}
        </div>

        <div className="ban-card ban-favorites">
          <div className="ban-card-head">
            <h3>收藏 ({favorites.length})</h3>
            <div className="ban-actions">
              <button type="button" className="ban-btn small" onClick={loadFavorites} disabled={favoritesLoading}>{favoritesLoading ? '读取中…' : '刷新列表'}</button>
              <button type="button" className="ban-btn small" onClick={refreshAllFavorites} disabled={!favorites.length || batchBusy}>批量刷新收藏</button>
            </div>
          </div>
          {!favorites.length ? (
            <div className="ban-empty">{favoritesLoading ? '正在读取收藏…' : '还没有收藏的 QQ。查询后点收藏，或用批量查询加入。'}</div>
          ) : (
            <div className="ban-fav-list">
              {favorites.map((item) => {
                const edit = favoriteEdits[item.qq] || { alias: item.alias || '', note: item.note || '' }
                const setEdit = (patch) => setFavoriteEdits((prev) => ({ ...prev, [item.qq]: { ...edit, ...patch } }))
                return (
                  <div key={item.qq} className="ban-fav-row">
                    <div className="ban-fav-main">
                      <b className="ban-qq">{item.qq}</b>
                      <StatusBadge status={item.lastStatus} text={item.lastStatusText || (item.lastStatus ? undefined : '未查询')} />
                      {item.lastResult && item.lastResult.remaining ? <span className="ban-msg">{item.lastResult.remaining}</span> : null}
                      <span className="ban-time">{item.lastCheckedAt ? formatTime(item.lastCheckedAt) : '—'}</span>
                    </div>
                    <div className="ban-fav-edit">
                      <input className="input" value={edit.alias} onChange={(event) => setEdit({ alias: event.target.value })} onBlur={() => updateFavoriteField(item.qq, { alias: edit.alias })} placeholder="备注名（可选）" />
                      <input className="input" value={edit.note} onChange={(event) => setEdit({ note: event.target.value })} onBlur={() => updateFavoriteField(item.qq, { note: edit.note })} placeholder="备注说明（可选）" />
                      <button type="button" className="ban-btn small" onClick={() => runSingle(item.qq)} disabled={singleBusy}>查询</button>
                      <button type="button" className="ban-btn small danger" onClick={() => removeFavorite(item.qq)}>删除</button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
      {notice ? <div className="ban-toast" role="status">{notice}</div> : null}
    </section>
  )
}
