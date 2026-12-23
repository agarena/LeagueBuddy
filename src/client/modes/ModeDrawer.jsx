import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { IconX } from '../../components/Icon.jsx'

export default function ModeDrawer({ onClose, children }) {
  const panelRef = useRef(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    const previous = document.activeElement
    panelRef.current?.focus()
    const onKey = (event) => {
      if (event.key === 'Escape') onCloseRef.current()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      if (previous && typeof previous.focus === 'function') previous.focus()
    }
  }, [])

  return createPortal(
    <div className="lb-mode-drawer-mask" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <aside ref={panelRef} className="lb-mode-drawer" role="dialog" aria-modal="true" aria-label="选择模式" tabIndex={-1}>
        <header className="lb-mode-drawer-head">
          <h2>选择模式</h2>
          <button type="button" className="lb-mode-drawer-close" onClick={onClose} aria-label="关闭模式选择"><IconX size={16} /></button>
        </header>
        <div className="lb-mode-drawer-body">{children}</div>
      </aside>
    </div>,
    document.body
  )
}
