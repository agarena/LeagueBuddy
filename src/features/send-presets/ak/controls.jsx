import { useContext, useEffect, useRef, useState } from 'react'
import { IconCopy, IconDoc, IconDrag, IconPlus, IconTrash } from './icons.jsx'
import { SHORTCUT_TEXT } from '../akariI18n.js'
import { SendEnvContext } from '../sendEnv.js'

const MOD_ORDER = ['Ctrl', 'Shift', 'Alt', 'Win']

function normalizeKey(e) {
  const key = String(e.key || '')
  const code = String(e.code || '')
  if (/^F([1-9]|1[0-2])$/.test(code)) return `F${code.slice(1)}`
  if (/^Digit[0-9]$/.test(code)) return code.slice(5)
  if (/^Key[A-Z]$/.test(code)) return code.slice(3)
  if (/^Numpad[0-9]$/.test(code)) return code.slice(6)
  if (key === ' ') return 'Space'
  if (key === 'ArrowUp') return 'Up'
  if (key === 'ArrowDown') return 'Down'
  if (key === 'ArrowLeft') return 'Left'
  if (key === 'ArrowRight') return 'Right'
  if (/^F([1-9]|1[0-2])$/.test(key)) return key
  if (/^[a-zA-Z]$/.test(key)) return key.toUpperCase()
  if (/^[0-9]$/.test(key)) return key
  return null
}

function eventCombo(e) {
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return null
  const main = normalizeKey(e)
  if (!main) return ''
  const mods = []
  if (e.ctrlKey) mods.push('Ctrl')
  if (e.shiftKey) mods.push('Shift')
  if (e.altKey) mods.push('Alt')
  if (e.metaKey) mods.push('Win')
  return [...mods, main].join('+')
}

function Keycaps({ combo, unsetLabel }) {
  const keys = combo ? String(combo).split('+').filter(Boolean) : []
  if (!keys.length) return <span className="ak-unset-text">{unsetLabel}</span>
  return (
    <span className="ak-keycaps">
      {keys.map((k, i) => (
        <span key={`${k}-${i}`} className="ak-keycap-item">
          {i > 0 ? <em className="ak-key-plus">+</em> : null}
          <span className="ak-kbd">{k}</span>
        </span>
      ))}
    </span>
  )
}

export function ShortcutSelector({ shortcutId, targetId, occupiedMap = {}, onChange, disabled = false }) {
  const env = useContext(SendEnvContext)
  const nativeDisabled = !!env.shortcutUnavailableReason
  const isDisabled = disabled || nativeDisabled
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(null)
  const [reservedHit, setReservedHit] = useState(false)

  useEffect(() => {
    if (!open) return undefined
    function onKey(e) {
      e.preventDefault()
      e.stopPropagation()
      const { key, altKey, ctrlKey, shiftKey } = e
      const isBlocked = (key === 'F4' && altKey) || (key === 'R' && ctrlKey && shiftKey) || (key === 'I' && ctrlKey && shiftKey)
      if (isBlocked) {
        setReservedHit(true)
        return
      }
      const combo = eventCombo(e)
      if (combo) {
        setReservedHit(false)
        setDraft(combo)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open])

  const keys = draft ? draft.split('+') : []
  const occupant = draft && occupiedMap[draft] && (occupiedMap[draft].reserved || occupiedMap[draft].targetId !== targetId) ? occupiedMap[draft] : null
  const reservedCurrent = !!(occupant && occupant.reserved)

  function close() {
    setOpen(false)
    setReservedHit(false)
  }

  return (
    <span className="ak-shortcut-selector">
      {open ? (
        <div className="ak-modal-mask">
          <div className="ak-modal ak-shortcut-modal" role="dialog" aria-modal="true" aria-label={SHORTCUT_TEXT.title}>
            <div className="ak-modal-head"><span>{SHORTCUT_TEXT.title}</span></div>
            <div className="ak-modal-body">
              <div className="ak-key-record-box">
                <Keycaps combo={draft} unsetLabel={SHORTCUT_TEXT.hint} />
              </div>
              {(reservedCurrent || reservedHit) ? <p className="ak-shortcut-warn">{SHORTCUT_TEXT.reservedShortcut}</p> : null}
              {occupant && !occupant.reserved ? <p className="ak-shortcut-warn">{SHORTCUT_TEXT.beingOccupied}</p> : null}
              {keys.length > 4 ? <p className="ak-shortcut-warn">{SHORTCUT_TEXT.tooComplicated}</p> : null}
            </div>
            <div className="ak-modal-foot">
              <button type="button" className="ak-btn ak-btn-small" onClick={close}>{SHORTCUT_TEXT.cancel}</button>
              <button type="button" className="ak-btn ak-btn-small ak-btn-warning" onClick={() => { setReservedHit(false); setDraft(null) }}>{SHORTCUT_TEXT.clear}</button>
              <button
                type="button"
                className="ak-btn ak-btn-small ak-btn-primary"
                disabled={!!occupant || !!reservedCurrent || reservedHit}
                onClick={() => { onChange(draft || null); close() }}
              >{SHORTCUT_TEXT.ok}</button>
            </div>
          </div>
        </div>
      ) : null}
      <span className="ak-tip-wrap" title={nativeDisabled ? env.shortcutUnavailableReason : undefined}>
        <button
          type="button"
          className="ak-btn ak-btn-tiny ak-btn-primary"
          disabled={isDisabled}
          onClick={() => { if (isDisabled) return; setDraft(shortcutId || null); setReservedHit(false); setOpen(true) }}
        >{SHORTCUT_TEXT.select}</button>
      </span>
      <Keycaps combo={shortcutId} unsetLabel={SHORTCUT_TEXT.unset} />
    </span>
  )
}

export function SettingsRow({ label, labelDescription, labelWidth = 160, gap = 48, noXPadding = true, icon = null, children, className = '' }) {
  return (
    <div
      className={'ak-settings-row' + (noXPadding ? ' no-x' : '')}
      style={{ '--row-label-width': `${labelWidth}px`, '--row-gap': `${gap}px` }}
    >
      <div className="ak-row-label">
        <div className="ak-row-label-main">{icon ? <span className="ak-label-with-icon">{icon}<span>{label}</span></span> : label}</div>
        {labelDescription ? <div className="ak-row-label-desc">{labelDescription}</div> : null}
      </div>
      <div className={'ak-row-control ' + className}>{children}</div>
    </div>
  )
}

export function CodeEditor({ value, onChange, height = 230, ariaLabel = '代码编辑器' }) {
  const taRef = useRef(null)
  const gutterRef = useRef(null)
  const lineCount = String(value || '').split('\n').length

  function handleKeyDown(e) {
    if (e.key !== 'Tab') return
    e.preventDefault()
    const el = e.currentTarget
    const start = el.selectionStart
    const end = el.selectionEnd
    const next = `${value.slice(0, start)}  ${value.slice(end)}`
    onChange(next)
    requestAnimationFrame(() => {
      el.selectionStart = el.selectionEnd = start + 2
    })
  }

  return (
    <div className="ak-code-editor" style={{ height }}>
      <div className="ak-code-gutter" ref={gutterRef} aria-hidden="true">
        {Array.from({ length: lineCount }, (_, i) => <div key={i}>{i + 1}</div>)}
      </div>
      <textarea
        ref={taRef}
        className="ak-code-textarea"
        value={value}
        aria-label={ariaLabel}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        onScroll={(e) => { if (gutterRef.current) gutterRef.current.scrollTop = e.currentTarget.scrollTop }}
        onKeyDown={handleKeyDown}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  )
}

export function SortableListItem({
  id, title, unnamedLabel, deleteLabel, deleteConfirm, active, dirty, errorSlot = null, onSelect, onDelete, onDragStart, onDrop,
}) {
  const [confirmOpen, setConfirmOpen] = useState(false)
  return (
    <div
      className={'ak-sort-item' + (active ? ' is-active' : '')}
      draggable
      onDragStart={(e) => { e.dataTransfer.setData('text/plain', id); onDragStart?.(id) }}
      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move' }}
      onDrop={(e) => { e.preventDefault(); onDrop?.(id) }}
      data-item-id={id}
    >
      <span className="ak-drag-handle" title="拖动调整顺序"><IconDrag size={15} /></span>
      <button type="button" className="ak-sort-main" onClick={() => { setConfirmOpen(false); onSelect(id) }}>
        {errorSlot}
        {dirty ? <span className="ak-dirty-dot" title="有未保存的修改" /> : null}
        <span className={'ak-sort-title' + (title.trim() ? '' : ' is-empty')}>{title.trim() || unnamedLabel}</span>
      </button>
      <button
        type="button"
        className={'ak-icon-btn ak-delete-btn' + (confirmOpen ? ' is-shown' : '')}
        aria-label={deleteLabel}
        title={deleteLabel}
        onClick={(e) => { e.stopPropagation(); setConfirmOpen((v) => !v) }}
      ><IconTrash size={15} /></button>
      {confirmOpen ? (
        <div className="ak-popconfirm" role="dialog" aria-label="删除确认">
          <p>{deleteConfirm}</p>
          <div className="ak-inline-btns">
            <button type="button" className="ak-btn ak-btn-tiny" onClick={() => setConfirmOpen(false)}>取消</button>
            <button type="button" className="ak-btn ak-btn-tiny ak-btn-warning" onClick={() => { setConfirmOpen(false); onDelete(id) }}>确认</button>
          </div>
        </div>
      ) : null}
    </div>
  )
}

export function EmptyState({ description, actionLabel, icon = 'doc', onAction }) {
  return (
    <div className="ak-empty-box">
      <div className="ak-empty-icon">{icon === 'code' ? <span style={{ fontSize: 28 }}>&lt;/&gt;</span> : <IconDoc size={28} />}</div>
      <p>{description}</p>
      <button type="button" className="ak-btn ak-btn-primary" onClick={onAction}><IconPlus size={15} />{actionLabel}</button>
    </div>
  )
}

export function ExpandEditorModal({ title, value, onChange, height = 520, children, onClose }) {
  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="ak-modal-mask" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="ak-modal ak-expand-modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="ak-modal-head">
          <span>{title}</span>
          <button type="button" className="ak-icon-btn" aria-label="关闭" onClick={onClose}>✕</button>
        </div>
        <div className="ak-modal-body">
          <CodeEditor value={value} onChange={onChange} height={height} />
          {children}
        </div>
      </div>
    </div>
  )
}

export { IconCopy, IconTrash, MOD_ORDER }
