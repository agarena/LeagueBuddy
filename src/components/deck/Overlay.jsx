import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { IconX } from '../Icon.jsx'

export default function Overlay({ open = true, variant = 'center', title, code, meta, onClose, children, className = '', labelledBy }) {
  useEffect(() => {
    if (!open || typeof document === 'undefined') return undefined
    const onKey = (event) => {
      if (event.key === 'Escape' && onClose) onClose()
    }
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = previous
      window.removeEventListener('keydown', onKey)
    }
  }, [open, onClose])

  if (!open || typeof document === 'undefined') return null

  const panelClass = variant === 'right' ? 'cd-drawer' : 'cd-modal'
  const body = (
    <div
      className={`cd-overlay is-${variant === 'right' ? 'right' : 'center'}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && onClose) onClose()
      }}
    >
      <div className={`${panelClass} ${className}`.trim()} role="dialog" aria-modal="true" aria-label={title || '弹层'} aria-labelledby={labelledBy}>
        <header className="cd-overlay-head">
          {code ? <span className="cd-overlay-code">{code}</span> : null}
          {title ? <h3 id={labelledBy}>{title}</h3> : null}
          {meta ? <span className="cd-panel-meta">{meta}</span> : null}
          <div className="spacer" />
          {onClose ? (
            <button type="button" className="icon-btn" onClick={onClose} title="关闭（Esc）" aria-label="关闭">
              <IconX size={14} />
            </button>
          ) : null}
        </header>
        <div className="cd-overlay-body">{children}</div>
      </div>
    </div>
  )
  return createPortal(body, document.body)
}
