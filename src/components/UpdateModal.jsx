import { useEffect, useState } from 'react'
import { IconX } from './Icon.jsx'
import { buildUpdateDiagnostic, copyDiagnosticText, formatUpdateBytes } from '../lib/update.js'

export default function UpdateModal({
  info,
  state,
  actionError,
  appInfo,
  onClose,
  onIgnore,
  onDownload,
  onCancel,
  onApply,
  onManualDownload,
  onOpenUpdateLog,
}) {
  const [copied, setCopied] = useState(false)
  const [applying, setApplying] = useState(false)
  useEffect(() => {
    setApplying(false)
    setCopied(false)
  }, [actionError, state && state.status, info && info.latest && info.latest.version])

  if (!info || !info.latest) return null
  const { latest, currentVersion } = info
  const st = state || { status: 'idle' }
  const releases = Array.isArray(info.releases) && info.releases.length
    ? info.releases
    : (Array.isArray(latest.releases) && latest.releases.length ? latest.releases : [])
  const activeStatus = actionError ? 'error' : st.status
  const readyForThis = st.status === 'ready' && (!st.version || st.version === latest.version)
  const downloading = activeStatus === 'downloading' || activeStatus === 'verifying'
  const errorInfo = actionError || (st.status === 'error' ? {
    error: st.error,
    code: st.errorCode,
    known: st.known,
    diagnostic: '',
  } : null)
  const sizeText = latest.size > 0 ? formatUpdateBytes(latest.size) : ''
  const received = Number(st.received) || 0
  const total = Number(st.total) || Number(latest.size) || 0
  const percent = activeStatus === 'verifying'
    ? 100
    : Math.max(0, Math.min(100, Math.round(Number(st.progress) || (total > 0 ? (received / total) * 100 : 0))))

  const errorDiag = errorInfo
    ? buildUpdateDiagnostic({
        currentVersion,
        targetVersion: latest.version,
        downloadUrl: latest.downloadUrl,
        code: errorInfo.code || 'UPDATE_DOWNLOAD_FAILED',
        title: errorInfo.known && errorInfo.known.title,
        reason: errorInfo.known && errorInfo.known.reason,
        message: errorInfo.error || '更新失败',
        diagnostic: errorInfo.diagnostic,
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
        href: typeof location !== 'undefined' ? location.href : '',
        logFile: appInfo && appInfo.userData ? appInfo.userData + '\\update.log' : '',
      })
    : ''

  const copyError = async () => {
    if (!errorDiag) return
    const ok = await copyDiagnosticText(errorDiag)
    if (ok) {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }

  const applyNow = async () => {
    if (applying) return
    setApplying(true)
    try {
      await onApply?.()
    } finally {
      // 成功时窗口会退出；失败时保留按钮可重试
      setTimeout(() => setApplying(false), 1200)
    }
  }

  return (
    <div className="an-mask" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="an-panel upd-panel" onClick={(e) => e.stopPropagation()}>
        <div className="an-head">
          <div className="an-title">
            发现新版本
            <span className="an-count">v{latest.version}</span>
          </div>
          <button className="icon-btn" onClick={onClose} title="关闭">
            <IconX size={14} />
          </button>
        </div>

        <div className="upd-body">
          <div className="upd-ver">
            当前 v{currentVersion} → 最新 v{latest.version}
            {latest.publishedAt ? (
              <span className="upd-date"> · {String(latest.publishedAt).slice(0, 10)}</span>
            ) : null}
          </div>

          <div className="upd-label">更新内容</div>
          {releases.length ? (
            <div className="upd-releases">
              {releases.map((rel) => (
                <div className="upd-release" key={rel.version}>
                  <div className="upd-release-head">
                    <b>v{rel.version}</b>
                    {rel.publishedAt ? <span className="upd-date"> · {String(rel.publishedAt).slice(0, 10)}</span> : null}
                  </div>
                  <pre className="upd-notes">{rel.notes || '（该版本没有填写更新说明）'}</pre>
                </div>
              ))}
            </div>
          ) : (
            <pre className="upd-notes">{latest.notes || '（本次没有填写更新说明）'}</pre>
          )}

          {downloading ? (
            <div className="upd-progress-box">
              <div className="upd-progress-head">
                <span>{activeStatus === 'verifying' ? '正在校验更新包（大小与 SHA256）…' : '正在下载更新包…'}</span>
                <span>{percent}%</span>
              </div>
              <div className="upd-progress-track">
                <div className="upd-progress-bar" style={{ width: percent + '%' }} />
              </div>
              <div className="upd-progress-meta">
                {received > 0 ? `${formatUpdateBytes(received)} / ${formatUpdateBytes(total) || '未知大小'}` : '准备中…'}
              </div>
            </div>
          ) : null}

          {activeStatus === 'ready' && readyForThis ? (
            <div className="upd-ready-box">
              更新包已下载并通过大小与 SHA256 校验，可以重启并自动安装。安装会保留 <code>程序文件\userdata</code>。
            </div>
          ) : null}

          {st.status === 'canceled' && !errorInfo ? (
            <div className="upd-hint-box">已取消下载。需要时可以重新点击「立即更新」。</div>
          ) : null}

          {errorInfo ? (
            <div className="upd-error-box">
              {errorInfo.known ? (
                <>
                  <div className="upd-error-title">{errorInfo.known.title}</div>
                  <div className="upd-error-reason">{errorInfo.known.reason}</div>
                  {errorInfo.known.solutions && errorInfo.known.solutions.length ? (
                    <ol className="upd-error-solutions">
                      {errorInfo.known.solutions.map((s, i) => <li key={i}>{s}</li>)}
                    </ol>
                  ) : null}
                  <div className="upd-error-code mono">错误码 {errorInfo.code || 'UPDATE_DOWNLOAD_FAILED'}</div>
                </>
              ) : (
                <>
                  <div className="upd-error-title">更新遇到未知错误</div>
                  <div className="upd-error-reason">
                    {errorInfo.error || '未知错误'}。请复制完整错误信息发给开发者，或打开更新日志查看详情。
                  </div>
                  <div className="upd-error-code mono">错误码 {errorInfo.code || 'UPDATE_UNKNOWN'}</div>
                </>
              )}
              <div className="upd-error-actions">
                <button className="btn ghost" onClick={copyError}>
                  {copied ? '已复制错误信息' : '复制错误信息'}
                </button>
                <button className="btn ghost" onClick={() => onOpenUpdateLog && onOpenUpdateLog()}>
                  打开更新日志
                </button>
              </div>
            </div>
          ) : null}

          <div className="upd-label">下载信息</div>
          <div className="upd-url mono">{latest.downloadUrl}</div>
          {latest.sha256 ? <div className="upd-sha mono">SHA256 {latest.sha256}</div> : null}

          <div className="upd-tip">
            自动更新会先校验大小与 SHA256，再替换程序文件，并保留 <code>程序文件\userdata</code>；请勿在对局或选人阶段立即重启。
            也可以手动下载压缩包，关闭程序后解压覆盖到原目录。
          </div>
        </div>

        <div className="upd-actions">
          <button className="btn ghost" onClick={onIgnore} disabled={downloading}>
            忽略此版本
          </button>
          <button className="btn ghost" onClick={() => onManualDownload && onManualDownload()} disabled={downloading}>
            手动下载{sizeText ? '（' + sizeText + '）' : ''}
          </button>
          <div className="spacer" />
          {downloading ? (
            <button className="btn" onClick={() => onCancel && onCancel()}>
              取消下载
            </button>
          ) : activeStatus === 'ready' && readyForThis ? (
            <button className="btn primary" onClick={applyNow} disabled={applying}>
              {applying ? '正在启动更新…' : '重启并更新'}
            </button>
          ) : (
            <button className="btn primary" onClick={() => onDownload && onDownload()} disabled={applying}>
              {errorInfo ? '重试下载' : '立即更新'}
            </button>
          )}
          <button className="btn" onClick={onClose}>
            稍后
          </button>
        </div>
      </div>
    </div>
  )
}
