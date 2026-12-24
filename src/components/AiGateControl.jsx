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
  const canResume = !!(client && typeof client.aiResume === 'function')
  const enabled = state.writeEnabled === true && state.stopped !== true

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
      applyResult(response, '读取 AI 开关状态失败')
    } catch (event) {
      if (mountedRef.current) setError((event && event.message) || '读取 AI 开关状态失败')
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
    const next = !enabled
    setBusy('toggle')
    try {
      if (next && state.stopped) {
        if (!canResume) {
          setError('当前版本未接入恢复接口')
          return
        }
        const resumed = await client.aiResume()
        if (!mountedRef.current) return
        if (!applyResult(resumed, '恢复 AI 自动操作失败')) return
      }
      const response = await client.aiGateSetWrite(next)
      if (mountedRef.current) applyResult(response, next ? '开启 AI 自动操作失败' : '关闭 AI 自动操作失败')
    } catch (event) {
      if (mountedRef.current) setError((event && event.message) || (next ? '开启 AI 自动操作失败' : '关闭 AI 自动操作失败'))
    } finally {
      if (mountedRef.current) setBusy('')
    }
  }, [busy, canSetWrite, canResume, client, state.stopped, enabled, applyResult])

  const label = 'AI'
  const ariaLabel = `AI 操作总开关：${enabled ? '已开启' : '已关闭'}`
  const title = enabled
    ? 'AI 自动操作：当前已开启，AI 与规则可以执行会改动游戏的操作（写能力）。点击关闭并立即停止所有自动操作；不影响「自动接受」「自动开始匹配」等单独开关。'
    : state.stopped
      ? 'AI 自动操作：已停止。点击开启后恢复 AI 写能力；只读能力不受影响。'
      : 'AI 自动操作：当前已关闭，AI 与规则不能执行会改动游戏的操作（写能力），只读能力不受影响。点击开启。'

  return (
    <div className="ai-gate" role="group" aria-label="AI 操作总开关">
      <button
        type="button"
        className={'ai-gate-btn ai-gate-toggle ' + (enabled ? 'is-on' : 'is-off')}
        title={title}
        aria-label={ariaLabel}
        aria-pressed={enabled}
        disabled={!canSetWrite || busy === 'toggle'}
        onClick={toggleWrite}
      >
        <i className="ai-gate-dot" aria-hidden="true" />
        <span>{label}</span>
      </button>
      {error ? <span className="ai-gate-err" role="status" title={error}>{error}</span> : null}
    </div>
  )
}
