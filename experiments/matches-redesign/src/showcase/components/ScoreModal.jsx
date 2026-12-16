import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { IconClose } from '../../redesign/components/Icons.jsx'

export default function ScoreModal({ item, onClose }) {
  const open = !!item
  const closeRef = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const timer = window.setTimeout(() => closeRef.current?.focus(), 60)
    const onKey = (event) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, onClose])

  return createPortal(
    <div className={'cd-modal-root' + (open ? ' is-open' : '')} aria-hidden={!open}>
      <button type="button" className="cd-modal-backdrop" tabIndex={-1} aria-label="关闭推荐值明细" onClick={onClose} />
      {item ? (
        <div className="cd-score-modal" role="dialog" aria-modal="true" aria-label={`${item.name} 推荐值明细`}>
          <header className="cd-score-head">
            <div>
              <div className="rd-eyebrow">
                <i className="rd-eyebrow-tick" aria-hidden="true" />
                SCORE BREAKDOWN <em>//</em> 推荐值明细
              </div>
              <h3>{item.name}</h3>
            </div>
            <div className="cd-score-total">
              <b>{item.score.total}</b>
              <span>分</span>
            </div>
            <button type="button" className="rd-drawer-close" onClick={onClose} ref={closeRef} aria-label="关闭">
              <IconClose size={16} />
            </button>
          </header>

          <div className="cd-score-list">
            {(item.score.parts || []).map((part) => {
              const rounded = Math.round(part.val * 10) / 10
              return (
                <div className={'cd-score-row' + (rounded === 0 ? ' is-zero' : '')} key={part.key}>
                  <span className="cd-score-k">{part.key}</span>
                  <span className="cd-score-note">{part.note}</span>
                  <span className={'cd-score-v' + (rounded > 0 ? ' is-plus' : rounded < 0 ? ' is-minus' : '')}>
                    {rounded > 0 ? '+' : ''}
                    {rounded}
                  </span>
                </div>
              )
            })}
          </div>

          <footer className="cd-score-foot">
            <span>稀有度已扣除该英雄已有皮肤的价值</span>
            <button type="button" className="rd-action-btn" onClick={onClose}>
              关闭
            </button>
          </footer>
        </div>
      ) : null}
    </div>,
    document.body
  )
}
