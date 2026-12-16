export default function Panel({ code, title, en, meta, className = '', delay = 0, children, bodyClassName = '' }) {
  return (
    <section className={`rd-panel ${className}`} style={{ '--rd-delay': `${delay}ms` }}>
      <header className="rd-panel-head">
        <div className="rd-panel-id">
          <span className="rd-code">{code}</span>
          <h2>{title}</h2>
          {en ? <span className="rd-panel-en">{en}</span> : null}
        </div>
        {meta ? <div className="rd-panel-meta">{meta}</div> : null}
      </header>
      <div className={`rd-panel-body ${bodyClassName}`}>{children}</div>
    </section>
  )
}
