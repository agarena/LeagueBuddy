import { IconX } from './Icon.jsx'

export default function UpdateModal({ info, onClose, onIgnore }) {
  if (!info || !info.latest) return null
  const { latest, currentVersion } = info
  const sizeText = latest.size > 0 ? (latest.size / 1024 / 1024).toFixed(1) + ' MB' : ''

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
          <pre className="upd-notes">{latest.notes || '（本次没有填写更新说明）'}</pre>

          <div className="upd-label">下载地址</div>
          <div className="upd-url mono">{latest.downloadUrl}</div>
          {latest.sha256 ? <div className="upd-sha mono">SHA256 {latest.sha256}</div> : null}

          <div className="upd-tip">
            便携版更新：先关闭本程序，再把新压缩包解压覆盖到原目录即可。方案和缓存都在
            <code>程序文件\userdata</code>，不会被覆盖，不需要卸载重装。
          </div>
        </div>

        <div className="upd-actions">
          <button className="btn ghost" onClick={onIgnore}>
            忽略此版本
          </button>
          <div className="spacer" />
          <button className="btn" onClick={onClose}>
            稍后
          </button>
          <button className="btn primary" onClick={() => window.lol.openExternal(latest.downloadUrl)}>
            去下载{sizeText ? '（' + sizeText + '）' : ''}
          </button>
        </div>
      </div>
    </div>
  )
}
