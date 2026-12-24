import { useCallback, useEffect, useRef, useState } from 'react'

export default function DiagnosticExport({ api }) {
  const client = api || (typeof window !== 'undefined' ? window.lol : null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const available = !!(client && typeof client.diagnosticExport === 'function')

  const run = useCallback(async () => {
    if (!available || busy) return
    setBusy(true)
    setNotice('')
    setError('')
    try {
      const response = await client.diagnosticExport()
      if (!mountedRef.current) return
      if (response && response.ok) {
        setNotice(`诊断包已导出：${response.path || response.fileName || ''}`)
        return
      }
      if (response && response.cancelled) {
        setNotice('已取消导出，未写入文件')
        return
      }
      setError((response && response.error) || '导出诊断包失败')
    } catch (event) {
      if (mountedRef.current) setError((event && event.message) || '导出诊断包失败')
    } finally {
      if (mountedRef.current) setBusy(false)
    }
  }, [available, busy, client])

  return (
    <div className="card">
      <h3>诊断包</h3>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
        <button type="button" className="btn" onClick={run} disabled={!available || busy}>
          {busy ? <span className="spin" /> : null} 导出诊断包
        </button>
        <span className="muted">
          打包环境信息、最近启动日志、启动器日志、错误归类、客户端日志尾部与状态摘要，方便排查双击没反应、黑屏、连不上等问题。
        </span>
      </div>
      <div className="hint" style={{ marginTop: 8 }}>
        所有内容都会先脱敏（Token、密码、Cookie 等替换为 &lt;redacted&gt;），不含账号信息；点击后选择保存位置，取消不会写入文件。
      </div>
      {notice ? <div className="hint" style={{ marginTop: 8, color: 'var(--green)' }}>{notice}</div> : null}
      {error ? <div className="hint" style={{ marginTop: 8, color: 'var(--red)' }}>{error}</div> : null}
    </div>
  )
}
