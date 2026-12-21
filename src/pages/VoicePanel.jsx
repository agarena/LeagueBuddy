import { useVoice } from '../lib/voiceContext.jsx'

export default function VoicePanel({ hidden = false }) {
  const {
    status, text, setText, error, setError, busy, mic,
    provider, setProvider, online, setOnline, records,
    pressButton, releaseButton, cancel, send, saveProvider, retry,
  } = useVoice()

  const modelReady = provider === 'local' ? !!status?.modelAvailable : true
  return (
    <section className="voice-panel" role="tabpanel" aria-label="语音喊话" hidden={hidden} aria-hidden={hidden}>
      <div className="card voice-status-card">
        <h3>本地语音识别</h3>
        <div className="voice-status-grid">
          <span>模型</span><b className={provider === 'local' ? (status?.modelAvailable ? 'ok-text' : 'error-text') : 'ok-text'}>{provider === 'local' ? (status?.modelAvailable ? '已安装（X-ASR 中文流式）' : '缺失，请安装本地模型') : '在线语音识别'}</b>
          <span>麦克风</span><b>{mic === 'recording' ? '录音中' : mic === 'finalizing' ? '结束中' : mic === 'starting' ? '启动中' : '未录音'}</b>
          <span>处理位置</span><b>{provider === 'local' ? '本机 CPU，不上传录音或文本' : '在线服务，会发送本次录音'}</b>
        </div>
        <label className="chat-field">
          <span>识别方式</span>
          <select value={provider} disabled={mic === 'recording'} onChange={(event) => setProvider(event.target.value)}>
            <option value="local">本地 X-ASR 模型</option>
            <option value="openai">OpenAI 兼容接口</option>
            <option value="deepseek">DeepSeek 语音识别</option>
            <option value="volcano">火山引擎语音识别</option>
            <option value="iflytek">科大讯飞语音听写</option>
          </select>
        </label>
        {provider === 'openai' ? (
          <div className="voice-online-fields">
            <label className="chat-field"><span>接口地址</span><input value={online.baseUrl} disabled={mic === 'recording'} onChange={(event) => setOnline({ ...online, baseUrl: event.target.value })} placeholder="https://example.com/v1" /></label>
            <label className="chat-field"><span>API Key</span><input type="password" value={online.apiKey} disabled={mic === 'recording'} onChange={(event) => setOnline({ ...online, apiKey: event.target.value })} /></label>
            <label className="chat-field"><span>模型</span><input value={online.model} disabled={mic === 'recording'} onChange={(event) => setOnline({ ...online, model: event.target.value })} /></label>
            <label className="chat-field"><span>语言</span><input value={online.language} disabled={mic === 'recording'} onChange={(event) => setOnline({ ...online, language: event.target.value })} /></label>
          </div>
        ) : null}
        {provider === 'deepseek' ? (
          <div className="voice-online-fields">
            <label className="chat-field"><span>接口地址</span><input value={online.baseUrl} disabled={mic === 'recording'} onChange={(event) => setOnline({ ...online, baseUrl: event.target.value })} placeholder="https://api.deepseek.com" /></label>
            <label className="chat-field"><span>API Key</span><input type="password" value={online.apiKey} disabled={mic === 'recording'} onChange={(event) => setOnline({ ...online, apiKey: event.target.value })} /></label>
          </div>
        ) : null}
        {provider === 'volcano' ? (
          <div className="voice-online-fields">
            <label className="chat-field"><span>App ID</span><input value={online.appId} disabled={mic === 'recording'} onChange={(event) => setOnline({ ...online, appId: event.target.value })} /></label>
            <label className="chat-field"><span>Access Token</span><input type="password" value={online.accessToken} disabled={mic === 'recording'} onChange={(event) => setOnline({ ...online, accessToken: event.target.value })} /></label>
          </div>
        ) : null}
        {provider === 'iflytek' ? (
          <div className="voice-online-fields">
            <label className="chat-field"><span>App ID</span><input value={online.appId} disabled={mic === 'recording'} onChange={(event) => setOnline({ ...online, appId: event.target.value })} /></label>
            <label className="chat-field"><span>API Key</span><input type="password" value={online.apiKey} disabled={mic === 'recording'} onChange={(event) => setOnline({ ...online, apiKey: event.target.value })} /></label>
            <label className="chat-field"><span>API Secret</span><input type="password" value={online.apiSecret} disabled={mic === 'recording'} onChange={(event) => setOnline({ ...online, apiSecret: event.target.value })} /></label>
          </div>
        ) : null}
        {provider !== 'local' ? <button className="btn" disabled={mic === 'recording'} onClick={saveProvider}>保存在线配置</button> : null}
        {provider !== 'local' ? <p className="chat-hint">在线识别会把本次录音发送到所选服务；失败不会自动切回本地。API Key 使用系统加密保存。</p> : null}
        <p className="chat-hint">识别引擎启动后全局说话热键随处可用（在「对局 → 对局助手配置 → 喊话与语音」设置，默认 CapsLock），应用在后台或游戏里也能说话；也可以按住下方按钮（或聚焦后按空格 / 回车）。发送走游戏内发送时序与挡键保护。</p>
      </div>
      <div className="card voice-record-card">
        <button
          className={'btn primary voice-ptt' + (mic === 'recording' ? ' recording' : '')}
          disabled={!modelReady || mic === 'finalizing' || (busy && mic === 'idle')}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            pressButton()
          }}
          onPointerUp={() => releaseButton()}
          onPointerCancel={() => cancel()}
          onKeyDown={(e) => { if ((e.code === 'Space' || e.code === 'Enter') && !e.repeat) { e.preventDefault(); pressButton() } }}
          onKeyUp={(e) => { if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); releaseButton() } }}
        >{mic === 'recording' ? '正在录音，松开结束' : '按住说话'}</button>
        <label className="chat-field">
          <span>识别文本（可编辑）</span>
          <textarea rows={5} value={text} disabled={busy} onChange={(e) => setText(e.target.value)} placeholder="按住上方按钮或说话热键" />
        </label>
        <div className="chat-actions">
          <button className="btn primary" disabled={busy || mic === 'recording' || !text.trim()} onClick={send}>发送</button>
          <button className="btn" disabled={busy} onClick={cancel}>取消</button>
          <button className="btn" disabled={busy || !modelReady} onClick={retry}>重试识别</button>
        </div>
        {error ? <div className="chat-banner error" role="alert">{error}</div> : null}
        {text ? <p className="chat-hint">失败时保留原文，不会改为云端识别；识别记录按上方「识别记录」设置保存在本机。</p> : null}
        {records.length ? (
          <div className="voice-records">
            <b>最近识别记录</b>
            <ul>
              {records.slice(-6).reverse().map((row, idx) => (
                <li key={(row.ts || 0) + '-' + idx}>
                  <time>{new Date(row.ts || 0).toLocaleTimeString('zh-CN', { hour12: false })}</time>
                  <span>{row.text || row.raw || '（空）'}</span>
                  <em className={row.sent ? 'is-sent' : ''}>{row.sent ? '已发送' : (row.error ? '发送失败' : '未发送')}</em>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </section>
  )
}
