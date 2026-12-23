import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { IconChevronDown } from '../../components/Icon.jsx'

export default function ModeSelect({ title, hasMode, busy, renderModeMenu, triggerTitle = '切换模式' }) {
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState(null)
  const triggerRef = useRef(null)
  const panelRef = useRef(null)

  const close = useCallback(() => setOpen(false), [])

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current
    if (!trigger) return
    const rect = trigger.getBoundingClientRect()
    const width = Math.min(520, window.innerWidth - 24)
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12))
    const below = window.innerHeight - rect.bottom - 12
    const above = rect.top - 12
    const openUp = below < 360 && above > below
    const maxHeight = Math.max(240, Math.min(560, openUp ? above : below))
    setPosition({ left, width, maxHeight, ...(openUp ? { bottom: window.innerHeight - rect.top + 8 } : { top: rect.bottom + 8 }) })
  }, [])

  useEffect(() => {
    if (!open) return undefined
    updatePosition()
    const onResize = () => updatePosition()
    window.addEventListener('resize', onResize)
    window.addEventListener('scroll', onResize, true)
    return () => {
      window.removeEventListener('resize', onResize)
      window.removeEventListener('scroll', onResize, true)
    }
  }, [open, updatePosition])

  useEffect(() => {
    if (!open) return undefined
    const raf = requestAnimationFrame(() => panelRef.current?.querySelector('input')?.focus())
    const onMouseDown = (event) => {
      if (triggerRef.current?.contains(event.target) || panelRef.current?.contains(event.target)) return
      close()
    }
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      close()
      triggerRef.current?.focus()
    }
    document.addEventListener('mousedown', onMouseDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      cancelAnimationFrame(raf)
      document.removeEventListener('mousedown', onMouseDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open, close])

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={'lb-mode-select' + (hasMode ? '' : ' is-empty') + (open ? ' is-open' : '')}
        disabled={!!busy}
        onClick={() => setOpen((value) => !value)}
        title={triggerTitle}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <span>{title}</span>
        {hasMode ? <IconChevronDown size={14} /> : null}
      </button>
      {open && position ? createPortal(
        <div ref={panelRef} className="lb-mode-popover" style={position} role="dialog" aria-label="选择模式" tabIndex={-1}>
          {typeof renderModeMenu === 'function' ? renderModeMenu(close) : null}
        </div>,
        document.body
      ) : null}
    </>
  )
}
