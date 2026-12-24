import { useCallback, useEffect, useRef, useState } from 'react'

const LIMIT = 30

const CAPABILITY_LABELS = {
  'lobby.startMatchmaking': '开始匹配',
  'ready.accept': '接受对局',
  'champSelect.lockIn': '锁定英雄',
  'champSelect.setSummonerSpells': '设置召唤师技能',
  'champSelect.setRunes': '设置符文',
  'champSelect.setItemSet': '设置出装',
}

function capabilityLabel(capability) {
  const code = typeof capability === 'string' ? capability : ''
  return CAPABILITY_LABELS[code] || code || '—'
}

function formatActionTime(at) {
  if (at == null || at === '') return '—'
  let date
  if (typeof at === 'number' || /^\d+$/.test(String(at))) {
    const num = Number(at)
    if (!Number.isFinite(num) || num <= 0) return '—'
    date = new Date(num)
  } else {
    date = new Date(at)
  }
  if (Number.isNaN(date.getTime())) return '—'
  const pad = (n) => String(n).padStart(2, '0')
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function normalizeRecords(raw) {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((item) => item && typeof item === 'object')
    .slice(0, LIMIT)
    .map((item) => ({
      at: item.at,
      capability: typeof item.capability === 'string' ? item.capability : '',
      params: typeof item.params === 'string' ? item.params : (item.params == null ? '' : String(item.params)),
      ok: item.ok === true,
      error: typeof item.error === 'string' ? item.error : '',
      ruleId: typeof item.ruleId === 'string' ? item.ruleId : '',
    }))
}

export default function AiActionLog({ api }) {
  const client = api || (typeof window !== 'undefined' ? window.lol : null)
  const [records, setRecords] = useState([])
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)
  const mountedRef = useRef(true)

  const canRecent = !!(client && typeof client.aiRecentActions === 'function')
  const canGateGet = !!(client && typeof client.aiGateGet === 'function')
  const canClear = !!(client && typeof client.aiClearActions === 'function')
  const canLoad = canRecent || canGateGet

  const load = useCallback(async () => {
    if (!canLoad) {
      setRecords([])
      return
    }
    setBusy('load')
    setError('')
    try {
      if (canRecent) {
        const response = await client.aiRecentActions(LIMIT)
        if (!mountedRef.current) return
        if (response && response.ok && Array.isArray(response.data)) {
          setRecords(normalizeRecords(response.data))
        } else {
          setError((response && response.error) || '读取自动操作记录失败')
        }
        return
      }
      const response = await client.aiGateGet()
      if (!mountedRef.current) return
      if (response && response.ok && response.data) {
        setRecords(normalizeRecords(response.data.recentActions))
      } else {
        setError((response && response.error) || '读取自动操作记录失败')
      }
    } catch (event) {
      if (mountedRef.current) setError((event && event.message) || '读取自动操作记录失败')
    } finally {
      if (mountedRef.current) setBusy('')
    }
  }, [client, canRecent, canGateGet, canLoad])

  useEffect(() => {
    mountedRef.current = true
    load()
    return () => { mountedRef.current = false }
  }, [load])

  const handleClear = useCallback(async () => {
    if (busy) return
    if (!canClear) {
      setError('当前版本未接入清空操作记录接口（aiClearActions 不可用）')
      return
    }
    setBusy('clear')
    setError('')
    setNotice('')
    try {
      const response = await client.aiClearActions()
      if (!mountedRef.current) return
      if (response && response.ok) {
        setRecords([])
        setConfirmClear(false)
        setNotice('已清空自动操作记录')
      } else {
        setError((response && response.error) || '清空自动操作记录失败')
      }
    } catch (event) {
      if (mountedRef.current) setError((event && event.message) || '清空自动操作记录失败')
    } finally {
      if (mountedRef.current) setBusy('')
    }
  }, [busy, canClear, client])

  const missingText = canLoad
    ? (canClear ? '' : '当前版本未接入清空操作记录接口（aiClearActions 不可用），清空按钮已禁用。')
    : '当前版本未接入操作记录接口（aiRecentActions / aiGateGet 不可用），刷新与清空已禁用。'

  return (
    <div className="card ai-actions">
      <div className="ai-actions-head">
        <div>
          <h3>AI 自动操作记录</h3>
          <div className="hint">每次自动操作的时间、能力、参数摘要、结果与触发规则，最多显示最近 {LIMIT} 条。</div>
        </div>
        <div className="ai-actions-toolbar">
          <button
            type="button"
            className="btn ghost ai-actions-refresh"
            onClick={load}
            disabled={!canLoad || !!busy}
          >
            {busy === 'load' ? <span className="spin" /> : null} 刷新
          </button>
          {confirmClear ? (
            <>
              <button
                type="button"
                className="btn ai-actions-confirm"
                onClick={handleClear}
                disabled={!canClear || !!busy}
              >
                {busy === 'clear' ? <span className="spin" /> : null} 确认清空
              </button>
              <button
                type="button"
                className="btn ghost"
                onClick={() => setConfirmClear(false)}
                disabled={!!busy}
              >
                取消
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn ghost ai-actions-clear"
              onClick={() => { setNotice(''); setConfirmClear(true) }}
              disabled={!canClear || !!busy || records.length === 0}
            >
              清空
            </button>
          )}
        </div>
      </div>

      {missingText ? <div className="hint ai-actions-warn" role="status">{missingText}</div> : null}
      {error ? <div className="hint ai-actions-err" role="alert">{error}</div> : null}
      {notice ? <div className="hint ai-actions-ok" role="status">{notice}</div> : null}

      {records.length ? (
        <div className="ai-actions-list">
          {records.map((item, index) => (
            <div className={'ai-actions-row' + (item.ok ? '' : ' is-fail')} key={`${item.at || 0}-${index}`}>
              <span className="ai-actions-time mono">{formatActionTime(item.at)}</span>
              <span className="ai-actions-cap">
                <span className="ai-actions-cap-label">{capabilityLabel(item.capability)}</span>
                {item.capability && CAPABILITY_LABELS[item.capability] ? (
                  <span className="ai-actions-cap-code mono">{item.capability}</span>
                ) : null}
              </span>
              <span className="ai-actions-params mono" title={item.params || ''}>{item.params || '—'}</span>
              <span className="ai-actions-result">
                <span className={'ai-actions-badge ' + (item.ok ? 'is-ok' : 'is-fail')}>
                  {item.ok ? '成功' : '失败'}
                </span>
                {!item.ok && item.error ? (
                  <span className="ai-actions-error" title={item.error}>{item.error}</span>
                ) : null}
              </span>
              <span className="ai-actions-rule mono" title={item.ruleId || ''}>{item.ruleId || '—'}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="ai-actions-empty">暂无自动操作记录</div>
      )}
    </div>
  )
}
