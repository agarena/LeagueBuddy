export default function StateView({ title, hint, tone = '', action, className = '' }) {
  return (
    <div className={`cd-state ${tone === 'error' ? 'is-error' : ''} ${className}`.trim()} role={tone === 'error' ? 'alert' : 'status'}>
      {title ? <div className="cd-state-title">{title}</div> : null}
      {hint ? <div className="cd-state-hint">{hint}</div> : null}
      {action || null}
    </div>
  )
}
