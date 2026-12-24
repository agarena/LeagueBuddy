import { useCallback, useEffect, useRef, useState } from 'react'

function normalizeState(data) {
  const source = data && typeof data === 'object' ? data : {}
  return {
    writeEnabled: source.writeEnabled === true,
    stopped: source.stopped === true,
    stoppedAt: source.stoppedAt == null ? null : source.stoppedAt,
    stopReason: typeof source.stopReason === 'string' ? source.stopReason : '',
    lastError: typeof source.lastError === 'string' ? source.lastError : '',
  }
}

const INITIAL_STATE = { writeEnabled: false, stopped: false, stoppedAt: null, stopReason: '', lastError: '' }

export default function AiGateControl({ api }) {
  const client = api || (typeof window !== 'undefined' ? window.lol : null)
  const [state, setState] = useState(INITIAL_STATE)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const mountedRef = useRef(true)

  const canGet = !!(client && typeof client.aiGateGet === 'function')
  const canSetWrite = !!(client && typeof client.aiGateSetWrite === 'function')
  const canStop = !!(client && typeof client.aiStopAll === 'function')
  const canResume = !!(client && typeof client.aiResume === 'function')

  const applyResult = useCallback((response, fallback) => {
    if (response && response.ok && response.data) {
      setState(normalizeState(response.data))
      setError('')
      return true
    }
    if (response && response.ok && !response.data) {
      setError('')
      return true
    }
    setError((response && response.error) || fallback)
    return false
  }, [])

  const load = useCallback(async () => {
    if (!canGet) return
    try {
      const response = await client.aiGateGet()
      if (!mountedRef.current) return
      applyResult(response, '读取 AI 护栏状态失败')
    } catch (event) {
      if (mountedRef.current) setError((event && event.message) || '读取 AI 护栏状态失败')
    }
  }, [client, canGet, applyResult])

  useEffect(() => {
    mountedRef.current = true
    load()
    const off = client && typeof client.onAiGateState === 'function'
      ? client.onAiGateState((payload) => {
        if (!mountedRef.current || !payload) return
        setState(normalizeState(payload.data || payload))
      })
      : null
    return () => {
      mountedRef.current = false
      if (typeof off === 'function') off()
    }
  }, [client, load])

  const toggleWrite = useCallback(async () => {
    if (busy) return
    if (!canSetWrite) {
      setError('当前版本未接入 AI 总开关')
      return
    }
    const next = !state.writeEnabled
    setBusy('toggle')
    try {
      const response = await client.aiGateSetWrite(next)
      if (mountedRef.current) applyResult(response, next ? '开启 AI 写操作失败' : '关闭 AI 写操作失败')
    } catch (event) {
      if (mountedRef.current) setError((event && event.message) || '切换 AI 总开关失败')
    } finally {
      if (mountedRef.current) setBusy('')
    }
  }, [busy, canSetWrite, client, state.writeEnabled, applyResult])

  const stopOrResume = useCallback(async () => {
    if (busy) return
    if (state.stopped) {
      if (!canResume) {
        setError('当前版本未接入恢复接口')
        return
      }
      setBusy('resume')
      try {
        const response = await client.aiResume()
        if (mountedRef.current) applyResult(response, '恢复 AI 自动操作失败')
      } catch (event) {
        if (mountedRef.current) setError((event && event.message) || '恢复 AI 自动操作失败')
      } finally {
        if (mountedRef.current) setBusy('')
      }
      return
    }
    if (!canStop) {
      setError('当前版本未接入一键停止接口')
      return
    }
    setBusy('stop')
    try {
      const response = await client.aiStopAll('顶栏一键停止')
      if (mountedRef.current) applyResult(response, '一键停止失败')
    } catch (event) {
      if (mountedRef.current) setError((event && event.message) || '一键停止失败')
    } finally {
      if (mountedRef.current) setBusy('')
    }
  }, [busy, canResume, canStop, client, state.stopped, applyResult])

  const toggleLabel = `AI 操作：${state.writeEnabled ? '已开启' : '已关闭'}`
  const toggleTitle = state.writeEnabled
    ? 'AI 操作总开关：当前已开启，AI 与规则可以执行会改动游戏的操作（写能力）。点击关闭；不影响「自动接受」「自动开始匹配」等单独开关。'
    : 'AI 操作总开关：当前已关闭，AI 与规则不能执行会改动游戏的操作（写能力），只读能力不受影响。点击开启；不影响「自动接受」「自动开始匹配」等单独开关。'
  const stopLabel = state.stopped ? '已停止 · 点击恢复' : '一键停止'
  const stopTitle = state.stopped
    ? `AI 自动操作已全部停止${state.stopReason ? `（${state.stopReason}）` : ''}，写能力会被拦住。点击恢复。`
    : '一键停止：立即停掉所有 AI 与规则的自动操作，写能力会被拦住，可随时点击恢复。'

  return (
    <div className={'ai-gate' + (state.stopped ? ' is-stopped' : '')} role="group" aria-label="AI 操作护栏">
      <button
        type="button"
        className={'ai-gate-btn ai-gate-toggle ' + (state.writeEnabled ? 'is-on' : 'is-off')}
        title={toggleTitle}
        aria-label={toggleLabel}
        aria-pressed={state.writeEnabled}
        disabled={!canSetWrite || busy === 'toggle'}
        onClick={toggleWrite}
      >
        <i className="ai-gate-dot" aria-hidden="true" />
        <span className="ai-gate-label-full">{toggleLabel}</span>
        <span className="ai-gate-label-short">AI {state.writeEnabled ? '已开启' : '已关闭'}</span>
      </button>
      {state.writeEnabled || state.stopped ? (
        <button
          type="button"
          className={'ai-gate-btn ai-gate-stop' + (state.stopped ? ' is-stopped' : '')}
          title={stopTitle}
          aria-label={stopLabel}
          aria-pressed={state.stopped}
          disabled={busy === 'stop' || busy === 'resume' || (state.stopped ? !canResume : !canStop)}
          onClick={stopOrResume}
        >
          <span>{stopLabel}</span>
        </button>
      ) : null}
      {error ? <span className="ai-gate-err" role="status" title={error}>{error}</span> : null}
    </div>
  )
}
