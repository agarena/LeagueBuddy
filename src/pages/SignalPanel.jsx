import { useCallback, useEffect, useRef, useState } from 'react'

const DEFAULT_CONFIG = { enabled: false, pingKey: 'G', text: '敌人消失，其他路注意安全', cooldownMs: 5000 }
const LIMITATION = '只能识别你自己按下的 Ping 键，不能识别队友信号'
const RESERVED_PING_KEY_CODES = new Set([81, 87, 69, 82])
const PING_KEY_ERROR = 'Ping 键必须是单个字母、VK 数字或 VK_字母，且不能使用 Q/W/E/R（81/87/69/82）'

function pingKeyCode(value) {
  let code = null
  if (typeof value === 'number') code = value
  else if (typeof value === 'string') {
    const input = value.trim()
    const numeric = input.match(/^(?:VK_?)?(\d+)$/i)
    const vkLetter = input.match(/^VK_([A-Z])$/i)
    if (numeric) code = Number(numeric[1])
    else if (vkLetter) code = vkLetter[1].toUpperCase().charCodeAt(0)
    else if (/^[a-z]$/i.test(input)) code = input.toUpperCase().charCodeAt(0)
  }
  if (!Number.isInteger(code) || code < 1 || code > 255) return null
  return code
}

export function keyLabel(value) {
  const code = pingKeyCode(value)
  if (code >= 65 && code <= 90) return String.fromCharCode(code)
  if (value === undefined || value === null || value === '') return 'G'
  return String(value).trim()
}

export function isValidPingKey(value) {
  const code = pingKeyCode(value)
  return code !== null && !RESERVED_PING_KEY_CODES.has(code)
}

export function signalConfigForForm(config) {
  return { ...config, pingKey: keyLabel(config.pingKey) }
}

export function signalConfigDraft(config) {
  return {
    ...config,
    enabled: false,
    text: config.text.trim(),
    cooldownMs: Number(config.cooldownMs),
  }
}

export default function SignalPanel({ visible, hidden }) {
  const [status, setStatus] = useState(null)
  const [config, setConfig] = useState(DEFAULT_CONFIG)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const mounted = useRef(true)

  const refresh = useCallback(async () => {
    if (!window.lol?.signalStatus) return
    try {
      const response = await window.lol.signalStatus()
      if (!response?.ok) throw new Error(response?.error || '信号状态读取失败')
      if (mounted.current) { setStatus(response.data); setError('') }
    } catch (e) {
      if (mounted.current) setError(e.message || '信号状态读取失败')
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    if (!visible) return
    refresh()
    const unsubscribe = window.lol?.onSignalStatus?.(setStatus)
    const timer = setInterval(refresh, 1500)
    return () => { unsubscribe?.(); clearInterval(timer) }
  }, [visible, refresh])

  useEffect(() => {
    if (status?.config) setConfig(signalConfigForForm(status.config))
  }, [status?.config])

  useEffect(() => () => { window.lol?.signalStop?.() }, [])

  async function request(action, success) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await action()
      if (!response?.ok) throw new Error(response?.error || '操作失败')
      if (response.data) setStatus(response.data)
      setNotice(success)
      return true
    } catch (e) {
      setError(e.message || '操作失败')
      return false
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    if (invalid) return
    await request(() => window.lol.signalConfig(signalConfigDraft(config)), '信号配置已保存')
  }

  async function toggle() {
    if (status?.running) {
      await request(() => window.lol.signalStop(), '信号观察已停止')
      return
    }
    if (invalid) return
    const saved = await request(() => window.lol.signalConfig(signalConfigDraft(config)), '')
    if (!saved) return
    await request(() => window.lol.signalStart(), '信号观察已启动')
  }

  const textLength = [...config.text].length
  const cooldownMs = Number(config.cooldownMs)
  const invalid = !config.text.trim() || textLength > 200 || /[\u0000-\u001f\u007f-\u009f]/.test(config.text)
    || !Number.isInteger(cooldownMs) || cooldownMs < 0 || cooldownMs > 600000
    || !isValidPingKey(config.pingKey)

  return (
    <section className="card signal-panel" hidden={hidden} aria-hidden={hidden}>
      <div className="signal-warning"><strong>被动观察，不吞键</strong><p>{LIMITATION}。只检测你按下的 Ping 键，不读取画面、声音或队友操作。</p></div>
      {error ? <div className="chat-banner error" role="alert">{error}</div> : null}
      {notice ? <div className="chat-banner ok" role="status">{notice}</div> : null}
      <div className="signal-grid">
        <label className="chat-field"><span>Ping 键</span>
          <input value={config.pingKey} disabled={busy || status?.running} placeholder="G、71 或 VK_G"
            onChange={(e) => setConfig({ ...config, pingKey: e.target.value })} />
          <small>{PING_KEY_ERROR}。默认 G（71）。</small>
        </label>
        <label className="chat-field"><span>冷却（毫秒）</span>
          <input type="number" min="0" max="600000" step="1" value={config.cooldownMs} disabled={busy || status?.running}
            onChange={(e) => setConfig({ ...config, cooldownMs: e.target.value })} />
          <small>默认 5000；冷却期间不排队、不自动重试。</small>
        </label>
      </div>
      <label className="chat-field"><span>固定发送文案 <em>{textLength}/200</em></span>
        <textarea rows={3} value={config.text} disabled={busy || status?.running}
          onChange={(e) => setConfig({ ...config, text: e.target.value })} />
      </label>
      <div className="chat-actions">
        <button className="btn primary" disabled={busy || invalid || status?.running} onClick={save}>保存配置</button>
        <button className="btn" disabled={busy || invalid} onClick={toggle}>{status?.running ? '停止观察' : '开始观察'}</button>
        <span className="chat-hint">状态：{status?.running ? '观察中' : '已停止'}{status?.nativeAttached ? '（native 已连接）' : ''}</span>
      </div>
      <h3>最近触发记录</h3>
      {!status?.recent?.length ? <p className="chat-hint">尚无记录。只有对局内且游戏在前台时才会尝试发送。</p> : null}
      <div className="chat-list signal-records">
        {status?.recent?.map((item, index) => (
          <div key={index} className="chat-result">
            <time>{new Date(item.timestamp).toLocaleString()}</time>
            <span className="chat-result-line">{item.text}</span>
            <b>{item.status === 'sent' ? '已发送' : item.status === 'failed' ? '失败' : '已跳过'}</b>
            <span className="chat-result-error">{item.reason}{item.error ? `：${item.error}` : ''}</span>
          </div>
        ))}
      </div>
    </section>
  )
}
