import { createPortal } from 'react-dom'

export default function ModeSwitchConfirm({ label, busy, onCancel, onConfirm }) {
  return createPortal(
    <div className="lb-mask lb-mode-confirm" role="dialog" aria-modal="true" aria-label="切换模式确认">
      <div className="lb-dialog">
        <b>切换到{label || '这个模式'}？</b>
        <p>切换后会离开当前房间并重新创建，队友需要重新邀请。</p>
        <div className="acts">
          <button type="button" className="lb-btn" disabled={!!busy} onClick={onCancel}>取消</button>
          <button type="button" className="lb-btn lb-btn-danger" disabled={!!busy} onClick={onConfirm}>
            {busy ? '正在切换…' : '确认切换'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
