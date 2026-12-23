import { useCallback, useEffect, useRef, useState } from 'react'
import claimText from '../../../core/claim-text.js'

const ACTIONS = [
  { key: 'signin', label: '喜庆魄罗的礼物', hint: '签到并领取当前可领的累计档位' },
  { key: 'chest', label: '商城每日免费宝箱', hint: '每天一次，必得 10~1000 蓝色精粹' },
  { key: 'grants', label: '奖励', hint: '待选奖励：奖励中心里等待选择的奖励' },
  { key: 'missions', label: '任务', hint: '任务奖励：客户端任务里等待选择奖励的项目' },
  { key: 'events', label: '事件中心', hint: '活动奖励：活动通行证或活动里尚未领取的奖励' },
  { key: 'shop', label: '魄罗商店自动兑换', hint: '使用已保存的兑换配置，会自动消耗魄罗赏银或赏金', danger: true },
]

function defaultConfig() {
  return {
    enabled: false,
    actions: { signin: true, chest: true, missions: true, grants: true, events: true, shop: false },
  }
}

function formatTime(value) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
}

export default function AutoClaimPanel({ api }) {
  const client = api || (typeof window !== 'undefined' ? window.lol : null)
  const [config, setConfig] = useState(defaultConfig)
  const [last, setLast] = useState(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [running, setRunning] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [runResult, setRunResult] = useState(null)
  const mountedRef = useRef(true)
  const pendingJobRef = useRef(null)

  const load = useCallback(async () => {
    if (!client || !client.claimAutoGet) return
    setLoading(true)
    setError('')
    try {
      const response = await client.claimAutoGet()
      if (!mountedRef.current) return
      if (!response || !response.ok) {
        setError((response && response.error) || '读取自动领取设置失败')
        return
      }
      setConfig(response.data.config || defaultConfig())
      setLast(response.data.last || null)
    } catch (event) {
      if (mountedRef.current) setError((event && event.message) || '读取自动领取设置失败')
    } finally {
      if (mountedRef.current) setLoading(false)
    }
  }, [client])

  useEffect(() => {
    mountedRef.current = true
    load()
    return () => { mountedRef.current = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!client || !client.onClaimAutoResult) return undefined
    const off = client.onClaimAutoResult((result) => {
      if (!mountedRef.current || !result) return
      pendingJobRef.current = null
      setRunning(false)
      setLast(result.last || result)
      setRunResult(result)
      setNotice(result.counts ? `启动自动领取已执行：${result.counts.succeeded} 项成功，${result.counts.failed} 项失败` : '启动自动领取已执行，结果已更新')
    })
    return typeof off === 'function' ? off : undefined
  }, [client])

  useEffect(() => {
    if (!client || !client.onClaimQueueUpdate) return undefined
    const off = client.onClaimQueueUpdate((state) => {
      const jobId = pendingJobRef.current
      if (!jobId || !state || !Array.isArray(state.jobs)) return
      const job = state.jobs.find((row) => row.id === jobId)
      if (!job) return
      if (job.status === 'completed' || job.status === 'partial' || job.status === 'failed') {
        pendingJobRef.current = null
        setRunning(false)
        setRunResult({ ...job, counts: job.counts })
        setNotice(`本次完成：${job.counts.succeeded} 项成功，${job.counts.failed} 项失败`)
      }
    })
    return typeof off === 'function' ? off : undefined
  }, [client])

  useEffect(() => {
    if (!notice) return undefined
    const timer = setTimeout(() => setNotice(''), 5000)
    return () => clearTimeout(timer)
  }, [notice])

  const save = useCallback(async (next) => {
    setConfig(next)
    if (!client || !client.claimAutoSave) return
    setSaving(true)
    setError('')
    try {
      const response = await client.claimAutoSave(next)
      if (!mountedRef.current) return
      if (!response || !response.ok) {
        setError((response && response.error) || '保存自动领取设置失败')
        return
      }
      setConfig(response.data.config || next)
      if (response.data.last) setLast(response.data.last)
    } catch (event) {
      if (mountedRef.current) setError((event && event.message) || '保存自动领取设置失败')
    } finally {
      if (mountedRef.current) setSaving(false)
    }
  }, [client])

  const toggleEnabled = useCallback(() => {
    save({ ...config, enabled: !config.enabled })
  }, [config, save])

  const toggleAction = useCallback((key) => {
    const nextActions = { ...config.actions, [key]: !config.actions[key] }
    const nextIds = { ...(config.categoryIds || {}) }
    if (['grants', 'missions', 'events'].includes(key)) nextIds[key] = []
    save({ ...config, actions: nextActions, categoryIds: nextIds })
  }, [config, save])

  const runNow = useCallback(async () => {
    if (!client || !client.claimAutoRun || running) return
    setRunning(true)
    setNotice('')
    setError('')
    try {
      const response = await client.claimAutoRun({})
      if (!mountedRef.current) return
      if (!response || !response.ok) {
        setError((response && response.error) || '立即执行失败')
        setRunning(false)
        return
      }
      const result = response.data
      if (result && result.queued) {
        pendingJobRef.current = result.job ? result.job.id : null
        setNotice('已加入领取队列，后台正在逐项执行…')
        return
      }
      setRunResult(result)
      if (result.last) setLast(result.last)
      setNotice(result.empty ? '没有勾选任何领取项目' : `本次完成：${result.counts.succeeded} 项成功，${result.counts.failed} 项失败`)
      setRunning(false)
    } catch (event) {
      if (mountedRef.current) setError((event && event.message) || '立即执行失败')
      if (mountedRef.current) setRunning(false)
    }
  }, [client, running])

  const selectedCount = ACTIONS.filter((action) => config.actions[action.key]).length
  const log = (runResult && runResult.tasks) || (last && last.tasks) || []

  return (
    <div className="card claim-auto-card">
      <div className="claim-auto-head">
        <div>
          <h3>启动时自动领取</h3>
          <p>每天首次连接到客户端后自动执行一次；当天再次打开软件或重连客户端不会重复领取，也不会发通知。完成后只发自动领取的 Windows 通知（其它系统通知已关闭）。</p>
        </div>
        <label className="switch claim-auto-switch" title="启动软件时是否自动执行">
          <input type="checkbox" checked={!!config.enabled} onChange={toggleEnabled} disabled={loading || saving} />
          <span className="track" />
        </label>
      </div>

      {error ? <div className="claim-auto-error" role="alert">{error}</div> : null}
      {notice ? <div className="claim-auto-notice" role="status">{notice}</div> : null}

      <div className="claim-auto-options">
        {ACTIONS.map((action) => (
          <label key={action.key} className={`claim-auto-option${action.danger ? ' is-danger' : ''}${config.actions[action.key] ? ' is-checked' : ''}`}>
            <input
              type="checkbox"
              checked={!!config.actions[action.key]}
              onChange={() => toggleAction(action.key)}
              disabled={loading || saving}
            />
            <span className="claim-auto-option-body">
              <b>{action.label}</b>
              <small>{action.hint}</small>
            </span>
          </label>
        ))}
      </div>

      <div className="claim-auto-actions">
        <span className="claim-auto-count">已勾选 {selectedCount} 项{config.enabled ? ' · 启动时自动执行' : ' · 启动自动执行开关未开'}</span>
        <div className="spacer" />
        <button type="button" className="btn" onClick={load} disabled={loading || saving || running}>{loading ? '读取中…' : '重新读取'}</button>
        <button type="button" className="btn primary" onClick={runNow} disabled={loading || saving || running || selectedCount === 0}>
          {running ? <span className="spin" /> : null} 立即执行一次
        </button>
      </div>

      <div className="claim-auto-last">
        <div className="claim-auto-last-head">
          <b>最近一次结果</b>
          <span>{last && last.at ? formatTime(last.at) : '还没有执行过'}</span>
          {last && last.counts ? (
            <em className={last.ok ? 'is-ok' : 'is-fail'}>{last.counts.succeeded} 项成功 · {last.counts.failed} 项失败</em>
          ) : null}
        </div>
        {log.length ? (
          <div className="claim-auto-log">
            {log.map((task, index) => {
              const text = claimText.taskDisplay(task)
              return (
                <div key={`${task.key || task.label}-${index}`} className={`claim-auto-log-row ${task.ok ? 'is-ok' : 'is-fail'}`}>
                  <span>{!task.ok ? '×' : task.skipped ? '－' : '✓'}</span>
                  <b>{text.label}</b>
                  <em>{text.detail}</em>
                </div>
              )
            })}
          </div>
        ) : (
          <div className="claim-auto-empty">勾选项目后点「立即执行一次」可以先试跑，结果会显示在这里。</div>
        )}
      </div>
    </div>
  )
}
